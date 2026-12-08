import { z } from "zod";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import fs from "fs/promises";
import path from "path";
import { db } from "@/lib/db";
import {
  attachments,
  ATTACHMENT_ENTITIES,
  ATTACHMENT_KINDS,
  clients,
  enquiries,
  quotations,
  orderConfirmations,
  salesInvoices,
  invoicePayments,
  purchaseOrders,
  purchaseBills,
  vendorPayments,
  siteExpenseEntries,
} from "@/lib/db/schema";
import { ApiError, badRequest, newId, notFound, type AuthUser } from "@/lib/server/api";
import { can } from "@/lib/permissions";
import type { DbOrTx } from "@/lib/server/sequences";

export type EntityType = (typeof ATTACHMENT_ENTITIES)[number];
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB
export const ALLOWED_MIME = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
  "application/vnd.ms-excel",
  "application/dwg",
  "image/vnd.dwg",
];

/** "BLOB" in production (private Vercel Blob store), "LOCAL" disk in development. */
export function storageMode(): "BLOB" | "LOCAL" {
  if (process.env.BLOB_READ_WRITE_TOKEN) return "BLOB";
  if (process.env.NODE_ENV === "production") {
    throw new ApiError(503, "File storage is not configured. Connect a Vercel Blob store (BLOB_READ_WRITE_TOKEN).");
  }
  return "LOCAL";
}

export const attachmentTargetSchema = z.object({
  entityType: z.enum(ATTACHMENT_ENTITIES),
  entityId: z.string().min(1),
  kind: z.enum(ATTACHMENT_KINDS).default("OTHER"),
});

export const registerBlobSchema = attachmentTargetSchema.extend({
  pathname: z.string().min(1).max(500),
  fileName: z.string().trim().min(1).max(250),
});

const ENTITY_TABLE = {
  CLIENT: clients,
  ENQUIRY: enquiries,
  QUOTATION: quotations,
  ORDER: orderConfirmations,
  INVOICE: salesInvoices,
  PAYMENT: invoicePayments,
  PURCHASE_ORDER: purchaseOrders,
  PURCHASE_BILL: purchaseBills,
  VENDOR_PAYMENT: vendorPayments,
  SITE_EXPENSE: siteExpenseEntries,
} as const;

/** The document must exist, and finance-only documents need a finance role. */
/**
 * Who may see / add files on a document: invoice & payment files are for accounts only;
 * site-expense proofs are for accounts and the person whose wallet the entry is in.
 */
export async function assertFileAccess(tx: DbOrTx, user: AuthUser, entityType: string, entityId: string) {
  const finance = can(user.role, "invoices.write");
  if ((entityType === "INVOICE" || entityType === "PAYMENT" || entityType === "VENDOR_PAYMENT") && !finance) {
    throw new ApiError(403, "Only Super Admin or Accountant can manage these files.");
  }
  if (entityType === "SITE_EXPENSE" && !finance) {
    const [e] = await tx.select({ userId: siteExpenseEntries.userId }).from(siteExpenseEntries).where(eq(siteExpenseEntries.id, entityId));
    if (e && e.userId !== user.id) throw new ApiError(403, "You can only see proofs of your own entries.");
  }
}

export async function assertTarget(tx: DbOrTx, user: AuthUser, entityType: EntityType, entityId: string) {
  await assertFileAccess(tx, user, entityType, entityId);
  const table = ENTITY_TABLE[entityType];
  const [row] = await tx.select({ id: table.id }).from(table).where(eq(table.id, entityId));
  if (!row) throw notFound(entityType.toLowerCase().replace("_", " "));
}

export function safeFileName(name: string) {
  const base = path.basename(name).replace(/[^\w.\- ()]/g, "_").replace(/\s+/g, "_").slice(-120);
  return base || "file";
}

/** Server-chosen blob path; the client can only upload to exactly this path. */
export function blobPathFor(entityType: EntityType, entityId: string, fileName: string) {
  return `attachments/${entityType.toLowerCase()}/${entityId}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeFileName(fileName)}`;
}

export function pathBelongsTo(pathname: string, entityType: EntityType, entityId: string) {
  return pathname.startsWith(`attachments/${entityType.toLowerCase()}/${entityId}/`) && !pathname.includes("..");
}

export async function insertAttachment(
  tx: DbOrTx,
  user: AuthUser,
  v: {
    entityType: EntityType;
    entityId: string;
    kind: AttachmentKind;
    fileName: string;
    storage: "BLOB" | "LOCAL";
    storageKey: string;
    url: string;
    sizeBytes?: number | null;
    mimeType?: string | null;
  }
) {
  const id = newId("att");
  await tx.insert(attachments).values({ id, ...v, uploadedByUserId: user.id });
  return id;
}

export async function saveLocalFile(file: File, entityType: EntityType, entityId: string) {
  const rel = path.posix.join("uploads", entityType.toLowerCase(), entityId, `${Date.now()}-${safeFileName(file.name)}`);
  const abs = path.join(process.cwd(), "public", rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, Buffer.from(await file.arrayBuffer()));
  return { storageKey: rel, url: "/" + rel };
}

export function validateFile(file: { size: number; type: string; name: string }) {
  if (!file.size) throw badRequest("The file is empty.");
  if (file.size > MAX_UPLOAD_BYTES) throw badRequest("File is larger than 20 MB.");
  if (file.type && !ALLOWED_MIME.includes(file.type)) throw badRequest(`File type ${file.type} is not allowed (PDF, images, Office files).`);
}

const publicShape = (a: typeof attachments.$inferSelect & { uploadedByName?: string | null }) => ({
  id: a.id,
  entityType: a.entityType,
  entityId: a.entityId,
  kind: a.kind,
  fileName: a.fileName,
  sizeBytes: a.sizeBytes,
  mimeType: a.mimeType,
  createdAt: a.createdAt,
  uploadedByName: a.uploadedByName ?? null,
  // Always served through the authenticated proxy — private blob URLs never reach the browser
  fileUrl: `/api/admin/attachments/${a.id}/file`,
});
export type PublicAttachment = ReturnType<typeof publicShape>;

export async function listAttachments(entityType: EntityType, entityIds: string[]) {
  if (!entityIds.length) return [];
  const rows = await db
    .select()
    .from(attachments)
    .where(and(eq(attachments.entityType, entityType), inArray(attachments.entityId, entityIds)))
    .orderBy(desc(attachments.createdAt));
  return rows.map(publicShape);
}

/** Counts + latest file per entity, for list pages (one query). */
export async function attachmentSummary(entityType: EntityType, entityIds: string[], kinds?: AttachmentKind[]) {
  if (!entityIds.length) return new Map<string, { count: number; latestId: string | null }>();
  const rows = await db
    .select({ entityId: attachments.entityId, n: sql<number>`count(*)`, latestId: sql<string>`max(${attachments.id})` })
    .from(attachments)
    .where(
      and(
        eq(attachments.entityType, entityType),
        inArray(attachments.entityId, entityIds),
        kinds?.length ? inArray(attachments.kind, kinds) : undefined
      )
    )
    .groupBy(attachments.entityId);
  return new Map(rows.map((r) => [r.entityId, { count: Number(r.n), latestId: r.latestId }]));
}

export { publicShape as toPublicAttachment };

export async function getAttachmentRow(id: string) {
  const [a] = await db.select().from(attachments).where(eq(attachments.id, id));
  if (!a) throw notFound("File");
  return a;
}

export async function deleteStoredFile(a: typeof attachments.$inferSelect) {
  try {
    if (a.storage === "BLOB") {
      const { del } = await import("@vercel/blob");
      await del(a.url);
    } else if (a.storageKey.startsWith("uploads/")) {
      await fs.unlink(path.join(process.cwd(), "public", a.storageKey));
    }
  } catch (e) {
    console.warn("[attachments] could not remove stored file", a.id, e);
  }
}

/** Removes every file attached to the given documents (used when a document is deleted). */
export async function deleteAttachmentsFor(tx: DbOrTx, entityType: EntityType, entityIds: string[]) {
  if (!entityIds.length) return [];
  const rows = await tx
    .select()
    .from(attachments)
    .where(and(eq(attachments.entityType, entityType), inArray(attachments.entityId, entityIds)));
  if (rows.length) {
    await tx.delete(attachments).where(and(eq(attachments.entityType, entityType), inArray(attachments.entityId, entityIds)));
  }
  return rows; // caller removes stored files after the transaction commits
}
