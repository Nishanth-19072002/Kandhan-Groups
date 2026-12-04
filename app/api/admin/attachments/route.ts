import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { attachments } from "@/lib/db/schema";
import { ApiError, badRequest, handler, parseBody } from "@/lib/server/api";
import { can } from "@/lib/permissions";
import {
  ALLOWED_MIME,
  assertTarget,
  attachmentTargetSchema,
  insertAttachment,
  listAttachments,
  pathBelongsTo,
  registerBlobSchema,
  storageMode,
  toPublicAttachment,
  validateFile,
} from "@/lib/server/services/attachments";

/** GET /api/admin/attachments?entityType=ORDER&entityId=wo_… */
export const GET = handler({}, async ({ req, user }) => {
  const sp = new URL(req.url).searchParams;
  const { entityType, entityId } = attachmentTargetSchema.pick({ entityType: true, entityId: true }).parse({
    entityType: sp.get("entityType"),
    entityId: sp.get("entityId"),
  });
  if ((entityType === "INVOICE" || entityType === "PAYMENT" || entityType === "VENDOR_PAYMENT") && !can(user.role, "invoices.write")) throw new ApiError(403, "Not allowed");
  let storage: "BLOB" | "LOCAL" | "NONE" = "NONE";
  try {
    storage = storageMode();
  } catch {}
  return { attachments: await listAttachments(entityType, [entityId]), storage, allowedTypes: ALLOWED_MIME };
});

/** POST — register a file the browser has just uploaded straight to the private Blob store. */
export const POST = handler({}, async ({ req, user }) => {
  const b = await parseBody(req, registerBlobSchema);
  if (storageMode() !== "BLOB") throw badRequest("Blob storage is not configured.");
  if (!pathBelongsTo(b.pathname, b.entityType, b.entityId)) throw badRequest("Upload path does not match the document.");

  const { head } = await import("@vercel/blob");
  const meta = await head(b.pathname).catch(() => null);
  if (!meta) throw badRequest("Upload not found in storage. Please try again.");
  validateFile({ size: meta.size, type: meta.contentType, name: b.fileName });

  return db.transaction(async (tx) => {
    await assertTarget(tx, user, b.entityType, b.entityId);
    const id = await insertAttachment(tx, user, {
      entityType: b.entityType,
      entityId: b.entityId,
      kind: b.kind,
      fileName: b.fileName,
      storage: "BLOB",
      storageKey: meta.pathname,
      url: meta.url,
      sizeBytes: meta.size,
      mimeType: meta.contentType,
    });
    const [row] = await tx.select().from(attachments).where(eq(attachments.id, id));
    return { success: true, attachment: toPublicAttachment({ ...row, uploadedByName: user.name }) };
  });
});
