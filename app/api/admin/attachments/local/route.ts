import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { attachments } from "@/lib/db/schema";
import { badRequest, handler } from "@/lib/server/api";
import {
  assertTarget,
  attachmentTargetSchema,
  insertAttachment,
  saveLocalFile,
  storageMode,
  toPublicAttachment,
  validateFile,
} from "@/lib/server/services/attachments";

export const runtime = "nodejs";

/** Development-only upload to public/uploads (production uses the private Blob store). */
export const POST = handler({}, async ({ req, user }) => {
  if (storageMode() !== "LOCAL") throw badRequest("Use the Blob upload flow.");
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("No file provided");
  const target = attachmentTargetSchema.parse({
    entityType: form.get("entityType"),
    entityId: form.get("entityId"),
    kind: form.get("kind") || undefined,
  });
  validateFile(file);
  await assertTarget(db, user, target.entityType, target.entityId);
  const stored = await saveLocalFile(file, target.entityType, target.entityId);
  const id = await insertAttachment(db, user, {
    ...target,
    fileName: file.name,
    storage: "LOCAL",
    storageKey: stored.storageKey,
    url: stored.url,
    sizeBytes: file.size,
    mimeType: file.type || null,
  });
  const [row] = await db.select().from(attachments).where(eq(attachments.id, id));
  return { success: true, attachment: toPublicAttachment({ ...row, uploadedByName: user.name }) };
});
