import { z } from "zod";
import { badRequest, handler } from "@/lib/server/api";
import { getProjectFile, resolveEnquiryOf } from "@/lib/server/services/projectFile";

const q = z.object({
  type: z.enum(["ENQUIRY", "QUOTATION", "ORDER", "INVOICE", "PURCHASE_BILL"]),
  id: z.string().min(1),
});

/** GET /api/admin/file?type=INVOICE&id=inv_… → the whole project file that document belongs to. */
export const GET = handler({}, async ({ req, user }) => {
  const sp = new URL(req.url).searchParams;
  const { type, id } = q.parse({ type: sp.get("type"), id: sp.get("id") });
  const enquiryId = await resolveEnquiryOf(type, id);
  if (!enquiryId) throw badRequest("This document is not linked to an enquiry (legacy record).");
  return getProjectFile(enquiryId, user);
});
