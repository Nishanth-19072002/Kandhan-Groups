import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ApiError, handler } from "@/lib/server/api";
import { can } from "@/lib/permissions";
import { assertFileAccess, getAttachmentRow } from "@/lib/server/services/attachments";

export const runtime = "nodejs";

/** Streams a file to a logged-in user. Private blob URLs are never exposed to the browser. */
export const GET = handler<{ id: string }>({}, async ({ req, user, params }) => {
  const a = await getAttachmentRow(params.id);
  await assertFileAccess(db, user, a.entityType, a.entityId);
  const download = new URL(req.url).searchParams.get("download") === "1";
  const disposition = `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(a.fileName)}`;

  if (a.storage === "LOCAL") {
    return NextResponse.redirect(new URL(a.url, req.url));
  }
  const { get } = await import("@vercel/blob");
  const blob = await get(a.url, { access: "private" });
  if (!blob || blob.statusCode !== 200) throw new ApiError(404, "File missing from storage");
  return new Response(blob.stream, {
    headers: {
      "Content-Type": a.mimeType || blob.blob.contentType || "application/octet-stream",
      "Content-Disposition": disposition,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
