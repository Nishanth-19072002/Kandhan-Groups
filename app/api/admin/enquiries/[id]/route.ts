import { z } from "zod";
import { and, ne, sql } from "drizzle-orm";
import { ApiError, badRequest, handler, newId, notFound, nowIso, parseBody } from "@/lib/server/api";
import { canonicalPhone } from "@/lib/phone";
import { cleanGstin } from "@/lib/server/services/clients";
import { deleteAttachmentsFor, deleteStoredFile } from "@/lib/server/services/attachments";
import { auditLogs } from "@/lib/db/schema";
import { syncEnquiryStatus } from "@/lib/server/services/enquiries";
import { todayIST } from "@/lib/server/sequences";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { enquiries, followups, clients, quotations } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth";
import { eq } from "drizzle-orm";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  try {
    const [enq] = await db
      .select({
        id: enquiries.id,
        enquiryNumber: enquiries.enquiryNumber,
        clientCode: clients.clientCode,
        siteAddress: clients.siteAddress,
        workType: enquiries.workType,
        siteLocation: enquiries.siteLocation,
        description: enquiries.description,
        estimatedBudget: enquiries.estimatedBudget,
        status: enquiries.status,
        createdAt: enquiries.createdAt,
        clientId: clients.id,
        clientName: clients.name,
        clientPhone: clients.phone,
        clientEmail: clients.email,
        companyName: clients.companyName,
        gstin: clients.gstin,
        billingAddress: clients.billingAddress,
      })
      .from(enquiries)
      .innerJoin(clients, eq(enquiries.clientId, clients.id))
      .where(eq(enquiries.id, id));

    if (!enq) {
      return NextResponse.json({ error: "Enquiry not found" }, { status: 404 });
    }

    return NextResponse.json({ enquiry: enq });
  } catch (error) {
    console.error("Fetch enquiry error:", error);
    return NextResponse.json({ error: "Failed to fetch enquiry" }, { status: 500 });
  }
}

/** PATCH { action: "cancel" | "reopen" } — the only manual status changes. Everything else is automatic. */
export const PATCH = handler<{ id: string }>({}, async ({ req, user, params }) => {
  const { action, reason } = await parseBody(req, z.object({ action: z.enum(["cancel", "reopen"]), reason: z.string().max(1000).optional() }));
  return db.transaction(async (tx) => {
    const [enq] = await tx.select().from(enquiries).where(eq(enquiries.id, params.id));
    if (!enq) throw notFound("Enquiry");
    if (action === "cancel") {
      if (enq.status === "CONFIRMED") throw badRequest("This enquiry has a sales order. Delete or complete the sales order instead of cancelling.");
      await tx.update(enquiries).set({ status: "CANCELLED", updatedAt: nowIso() }).where(eq(enquiries.id, params.id));
      await tx.insert(followups).values({
        id: newId("fu"), enquiryId: params.id, entityType: "ENQUIRY", entityId: params.id, userId: user.id,
        channel: "PHONE_CALL", notes: `Enquiry cancelled${reason ? ": " + reason : "."}`, followupDate: todayIST(),
      });
    } else {
      await syncEnquiryStatus(tx, params.id, { reopen: true });
    }
    const [after] = await tx.select({ status: enquiries.status }).from(enquiries).where(eq(enquiries.id, params.id));
    return { success: true, status: after.status };
  });
});

const editSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().min(8).max(20).optional(),
  email: z.string().trim().max(120).optional().nullable(),
  companyName: z.string().trim().max(160).optional().nullable(),
  gstin: z.string().trim().max(15).optional().nullable(),
  workType: z.string().trim().min(2).max(120).optional(),
  siteLocation: z.string().trim().min(1).max(500).optional(),
  description: z.string().max(5000).optional().nullable(),
  estimatedBudget: z.coerce.number().min(0).optional().nullable(),
});

export const PUT = handler<{ id: string }>({}, async ({ req, params }) => {
  const b = await parseBody(req, editSchema);
  return db.transaction(async (tx) => {
    const [existing] = await tx.select({ clientId: enquiries.clientId }).from(enquiries).where(eq(enquiries.id, params.id));
    if (!existing) throw notFound("Enquiry");

    if (b.name || b.phone || b.email !== undefined || b.companyName !== undefined || b.gstin !== undefined) {
      const phone = b.phone ? canonicalPhone(b.phone) : undefined;
      if (phone) {
        const [other] = await tx.select().from(clients).where(and(eq(clients.phone, phone), ne(clients.id, existing.clientId)));
        if (other) throw new ApiError(409, `Another client already uses this phone: ${other.name} (${other.clientCode || other.id}).`);
      }
      await tx
        .update(clients)
        .set({
          name: b.name || undefined,
          phone,
          email: b.email !== undefined ? b.email || null : undefined,
          companyName: b.companyName !== undefined ? b.companyName || null : undefined,
          gstin: b.gstin !== undefined ? cleanGstin(b.gstin) : undefined,
        })
        .where(eq(clients.id, existing.clientId));
    }

    await tx
      .update(enquiries)
      .set({
        workType: b.workType || undefined,
        siteLocation: b.siteLocation || undefined,
        description: b.description !== undefined ? b.description : undefined,
        estimatedBudget: b.estimatedBudget !== undefined ? b.estimatedBudget : undefined,
        updatedAt: nowIso(),
      })
      .where(eq(enquiries.id, params.id));
    return { success: true };
  });
});

/** An enquiry is the root of its documents: it can only be deleted once it has no quotations. */
export const DELETE = handler<{ id: string }>({}, async ({ user, params }) => {
  let files: Awaited<ReturnType<typeof deleteAttachmentsFor>> = [];
  const result = await db.transaction(async (tx) => {
    const [enq] = await tx.select().from(enquiries).where(eq(enquiries.id, params.id));
    if (!enq) throw notFound("Enquiry");
    const [q] = await tx.select({ n: sql<number>`count(*)` }).from(quotations).where(eq(quotations.enquiryId, params.id));
    if (Number(q?.n) > 0) {
      throw badRequest(`This enquiry has ${q.n} quotation(s). Delete them first, or cancel the enquiry instead.`);
    }
    await tx.delete(followups).where(eq(followups.enquiryId, params.id));
    files = await deleteAttachmentsFor(tx, "ENQUIRY", [params.id]);
    await tx.delete(enquiries).where(eq(enquiries.id, params.id));
    await tx.insert(auditLogs).values({
      id: newId("aud"), userId: user.id, action: "DELETE_ENQUIRY", entityType: "enquiries", entityId: params.id,
      details: `${enq.enquiryNumber || params.id} deleted`,
    });
    return { success: true, message: "Enquiry deleted successfully" };
  });
  await Promise.all(files.map(deleteStoredFile));
  return result;
});
