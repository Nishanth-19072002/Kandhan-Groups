import { z } from "zod";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { enquiries, clients, followups, quotations } from "@/lib/db/schema";
import { badRequest, handler, notFound, parseBody } from "@/lib/server/api";
import { findOrCreateClient } from "@/lib/server/services/clients";
import { createEnquiry } from "@/lib/server/services/enquiries";

export const GET = handler({}, async () => {
  const [list, fuStats, quoteCounts] = await Promise.all([
    db
      .select({
        id: enquiries.id,
        enquiryNumber: enquiries.enquiryNumber,
        workType: enquiries.workType,
        siteLocation: enquiries.siteLocation,
        description: enquiries.description,
        estimatedBudget: enquiries.estimatedBudget,
        status: enquiries.status,
        createdAt: enquiries.createdAt,
        clientId: clients.id,
        clientCode: clients.clientCode,
        clientName: clients.name,
        clientPhone: clients.phone,
        clientEmail: clients.email,
        companyName: clients.companyName,
        gstin: clients.gstin,
        billingAddress: clients.billingAddress,
        // Latest quotation (number + revision) and the sales order, for quick back-tracking
        quoteId: sql<string | null>`(SELECT q.id FROM quotations q WHERE q.enquiry_id = ${enquiries.id} ORDER BY q.created_at DESC LIMIT 1)`,
        quoteNumber: sql<string | null>`(SELECT q.quote_number FROM quotations q WHERE q.enquiry_id = ${enquiries.id} ORDER BY q.created_at DESC LIMIT 1)`,
        quoteRevision: sql<number | null>`(SELECT q.current_revision FROM quotations q WHERE q.enquiry_id = ${enquiries.id} ORDER BY q.created_at DESC LIMIT 1)`,
        orderNumber: sql<string | null>`(SELECT o.order_number FROM order_confirmations o JOIN quotations q ON q.id = o.quotation_id WHERE q.enquiry_id = ${enquiries.id} LIMIT 1)`,
        lastFollowupNote: sql<string | null>`(SELECT f.notes FROM followups f WHERE f.enquiry_id = ${enquiries.id} ORDER BY f.followup_date DESC, f.created_at DESC, f.rowid DESC LIMIT 1)`,
        lastFollowupDate: sql<string | null>`(SELECT f.followup_date FROM followups f WHERE f.enquiry_id = ${enquiries.id} ORDER BY f.followup_date DESC, f.created_at DESC, f.rowid DESC LIMIT 1)`,
      })
      .from(enquiries)
      .innerJoin(clients, eq(enquiries.clientId, clients.id))
      .orderBy(desc(enquiries.createdAt)),
    db
      .select({
        enquiryId: followups.enquiryId,
        count: sql<number>`count(*)`,
        nextReminder: sql<string | null>`min(case when ${followups.nextReminderDate} >= date('now') then ${followups.nextReminderDate} end)`,
      })
      .from(followups)
      .groupBy(followups.enquiryId),
    db.select({ enquiryId: quotations.enquiryId, count: sql<number>`count(*)` }).from(quotations).groupBy(quotations.enquiryId),
  ]);
  const fu = new Map(fuStats.map((f) => [f.enquiryId, f]));
  const qc = new Map(quoteCounts.map((q) => [q.enquiryId, Number(q.count)]));
  return {
    enquiries: list.map((e) => ({
      ...e,
      followupCount: Number(fu.get(e.id)?.count || 0),
      nextReminderDate: fu.get(e.id)?.nextReminder || null,
      quotationCount: qc.get(e.id) || 0,
    })),
  };
});

const createSchema = z.object({
  clientId: z.string().optional().nullable(),
  name: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(20).optional(),
  email: z.string().trim().max(120).optional().nullable(),
  companyName: z.string().trim().max(160).optional().nullable(),
  gstin: z.string().trim().max(15).optional().nullable(),
  billingAddress: z.string().max(1000).optional().nullable(),
  workType: z.string().trim().max(120).optional().nullable(),
  siteLocation: z.string().trim().max(500).optional().nullable(),
  description: z.string().max(5000).optional().nullable(),
  estimatedBudget: z.coerce.number().min(0).optional().nullable(),
  followupChannel: z.string().optional().nullable(),
  followupNotes: z.string().max(5000).optional().nullable(),
  nextReminderDate: z.string().optional().nullable(),
});

/** New enquiry for an existing client, or for a new/returning client matched by phone. */
export const POST = handler({}, async ({ req, user }) => {
  const b = await parseBody(req, createSchema);
  return db.transaction(async (tx) => {
    let clientId = b.clientId || null;
    if (clientId) {
      const [c] = await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, clientId));
      if (!c) throw notFound("Client");
    } else {
      if (!b.name || !b.phone) throw badRequest("Client name and phone are required");
      const client = await findOrCreateClient(
        tx,
        {
          name: b.name,
          phone: b.phone,
          email: b.email || null,
          companyName: b.companyName || null,
          gstin: b.gstin || null,
          billingAddress: b.billingAddress || null,
          siteAddress: b.siteLocation || null,
        },
        user.id
      );
      clientId = client.id;
    }

    // A first follow-up is only logged when there is something to follow up on
    const notes = b.followupNotes?.trim() || (b.nextReminderDate ? "Enquiry received — follow up." : "");

    const enq = await createEnquiry(tx, {
      clientId,
      assignedToUserId: user.id,
      workType: b.workType,
      siteLocation: b.siteLocation,
      description: b.description || null,
      estimatedBudget: b.estimatedBudget ?? null,
      initialNote: notes ? { userId: user.id, notes, nextReminderDate: b.nextReminderDate } : null,
    });
    return { success: true, enquiryId: enq.id, enquiryNumber: enq.enquiryNumber, clientId };
  });
});
