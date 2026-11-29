import { z } from "zod";
import { db } from "@/lib/db";
import { handler, parseBody } from "@/lib/server/api";
import {
  ALLOWED_MIME,
  MAX_UPLOAD_BYTES,
  assertTarget,
  attachmentTargetSchema,
  blobPathFor,
  storageMode,
  validateFile,
} from "@/lib/server/services/attachments";

const schema = attachmentTargetSchema.extend({
  fileName: z.string().trim().min(1).max(250),
  contentType: z.string().max(120),
  size: z.number().int().positive(),
});

/**
 * Issues a short-lived token that lets the browser upload ONE file, of an allowed type
 * and size, to ONE server-chosen path in the private Blob store (avoids the 4.5 MB
 * serverless request limit, so full-size phone photos and PDFs work).
 */
export const POST = handler({}, async ({ req, user }) => {
  const b = await parseBody(req, schema);
  // Development without a Blob store: tell the browser to use the local upload route
  if (storageMode() === "LOCAL") return { mode: "LOCAL" as const };
  validateFile({ size: b.size, type: b.contentType, name: b.fileName });
  await assertTarget(db, user, b.entityType, b.entityId);

  const pathname = blobPathFor(b.entityType, b.entityId, b.fileName);
  const { generateClientTokenFromReadWriteToken } = await import("@vercel/blob/client");
  const clientToken = await generateClientTokenFromReadWriteToken({
    pathname,
    allowedContentTypes: ALLOWED_MIME,
    maximumSizeInBytes: MAX_UPLOAD_BYTES,
    validUntil: Date.now() + 10 * 60 * 1000,
    addRandomSuffix: false,
    allowOverwrite: false,
  });
  return { mode: "BLOB" as const, pathname, clientToken };
});
