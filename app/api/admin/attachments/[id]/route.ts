import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { attachments, auditLogs } from "@/lib/db/schema";
import { ApiError, handler, newId } from "@/lib/server/api";
import { can } from "@/lib/permissions";
import { deleteStoredFile, getAttachmentRow } from "@/lib/server/services/attachments";

/** Uploader, Super Admin or Accountant can remove a file. */
export const DELETE = handler<{ id: string }>({}, async ({ user, params }) => {
  const a = await getAttachmentRow(params.id);
  const isOwner = a.uploadedByUserId === user.id;
  if (!isOwner && !can(user.role, "invoices.write")) throw new ApiError(403, "Only the uploader or accounts can remove this file.");
  if ((a.entityType === "INVOICE" || a.entityType === "PAYMENT" || a.entityType === "VENDOR_PAYMENT") && !can(user.role, "invoices.write")) throw new ApiError(403, "Not allowed");
  await db.transaction(async (tx) => {
    await tx.delete(attachments).where(eq(attachments.id, a.id));
    await tx.insert(auditLogs).values({
      id: newId("aud"),
      userId: user.id,
      action: "DELETE_FILE",
      entityType: a.entityType.toLowerCase(),
      entityId: a.entityId,
      details: `${a.kind}: ${a.fileName}`,
    });
  });
  await deleteStoredFile(a);
  return { success: true };
});
