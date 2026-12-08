"use client";

export type EntityType = "CLIENT" | "ENQUIRY" | "QUOTATION" | "ORDER" | "INVOICE" | "PAYMENT" | "PURCHASE_ORDER" | "PURCHASE_BILL" | "VENDOR_PAYMENT" | "SITE_EXPENSE";
export type AttachmentKind = "CLIENT_PO" | "CONTRACT" | "DRAWING" | "SITE_PHOTO" | "BILL" | "PAYMENT_PROOF" | "OTHER";

export interface AttachmentItem {
  id: string;
  entityType: EntityType;
  entityId: string;
  kind: AttachmentKind;
  fileName: string;
  sizeBytes: number | null;
  mimeType: string | null;
  createdAt: string | null;
  uploadedByName: string | null;
  fileUrl: string;
}

export const KIND_LABELS: Record<AttachmentKind, string> = {
  CLIENT_PO: "Client PO",
  CONTRACT: "Signed contract",
  DRAWING: "Drawing / plan",
  SITE_PHOTO: "Site photo",
  BILL: "Vendor bill",
  PAYMENT_PROOF: "Payment proof",
  OTHER: "Other",
};

/**
 * Uploads one file to a document. Production: straight from the browser to the private
 * Vercel Blob store (any size up to 20 MB), then registered. Development: local disk.
 */
export async function uploadAttachment(
  file: File,
  target: { entityType: EntityType; entityId: string; kind: AttachmentKind },
  onProgress?: (pct: number) => void
): Promise<AttachmentItem> {
  const tokenRes = await fetch("/api/admin/attachments/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...target, fileName: file.name, contentType: file.type || "application/octet-stream", size: file.size }),
  });
  const tokenData = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok) throw new Error(tokenData.error || "Could not start upload");

  if (tokenData.mode === "LOCAL") {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("entityType", target.entityType);
    fd.append("entityId", target.entityId);
    fd.append("kind", target.kind);
    const r = await fetch("/api/admin/attachments/local", { method: "POST", body: fd });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Upload failed");
    onProgress?.(100);
    return d.attachment;
  }

  const { put } = await import("@vercel/blob/client");
  await put(tokenData.pathname, file, {
    access: "private",
    token: tokenData.clientToken,
    contentType: file.type || undefined,
    multipart: file.size > 8 * 1024 * 1024,
    onUploadProgress: (e: { percentage: number }) => onProgress?.(Math.round(e.percentage)),
  });

  const reg = await fetch("/api/admin/attachments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...target, pathname: tokenData.pathname, fileName: file.name }),
  });
  const regData = await reg.json().catch(() => ({}));
  if (!reg.ok) throw new Error(regData.error || "Upload could not be saved");
  return regData.attachment;
}

export function formatBytes(n: number | null | undefined) {
  if (!n) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
