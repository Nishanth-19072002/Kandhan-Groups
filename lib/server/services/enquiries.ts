import { and, eq, ne, sql } from "drizzle-orm";
import { enquiries, followups, clients, quotations, orderConfirmations } from "@/lib/db/schema";
import { nowIso } from "@/lib/server/api";
import { newId, notFound } from "@/lib/server/api";
import { getCompany } from "@/lib/server/company";
import { nextDocumentNumber, todayIST, type DbOrTx } from "@/lib/server/sequences";

export interface EnquiryInput {
  clientId: string;
  workType?: string | null;
  siteLocation?: string | null;
  description?: string | null;
  estimatedBudget?: number | null;
  assignedToUserId?: string | null;
  status?: (typeof enquiries.$inferInsert)["status"];
  initialNote?: { userId: string; channel?: string | null; notes: string; nextReminderDate?: string | null } | null;
}

/** Creates an enquiry with its KG/ENQ/26-27/001 number (+ optional first follow-up). */
export async function createEnquiry(tx: DbOrTx, input: EnquiryInput) {
  const [client] = await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, input.clientId));
  if (!client) throw notFound("Client");
  const company = await getCompany(tx);
  const id = newId("enq");
  const enquiryNumber = await nextDocumentNumber(tx, "ENQ", { prefix: company.docPrefix });

  await tx.insert(enquiries).values({
    id,
    enquiryNumber,
    clientId: input.clientId,
    assignedToUserId: input.assignedToUserId || null,
    workType: input.workType?.trim() || "",
    siteLocation: input.siteLocation?.trim() || "",
    description: input.description || null,
    estimatedBudget: input.estimatedBudget ?? null,
    status: input.status || "OPEN",
  });

  if (input.initialNote) {
    await tx.insert(followups).values({
      id: newId("fu"),
      enquiryId: id,
      entityType: "ENQUIRY",
      entityId: id,
      userId: input.initialNote.userId,
      channel: (input.initialNote.channel as "PHONE_CALL") || "PHONE_CALL",
      notes: input.initialNote.notes,
      followupDate: todayIST(),
      nextReminderDate: input.initialNote.nextReminderDate || null,
    });
  }
  return { id, enquiryNumber };
}

export type EnquiryStatus = "OPEN" | "QUOTATION_SENT" | "CONFIRMED" | "CANCELLED";

/**
 * Enquiry status is never picked by hand (except Cancel / Reopen). It follows the documents:
 * sales order exists → CONFIRMED, any quotation → QUOTATION_SENT, otherwise OPEN.
 * A CANCELLED enquiry stays cancelled unless `reopen` is set or a new quote/order is made.
 */
export async function syncEnquiryStatus(tx: DbOrTx, enquiryId: string | null | undefined, opts: { reopen?: boolean } = {}) {
  if (!enquiryId) return null;
  const [enq] = await tx.select({ status: enquiries.status }).from(enquiries).where(eq(enquiries.id, enquiryId));
  if (!enq) return null;
  const [[o], [q]] = await Promise.all([
    tx
      .select({ n: sql<number>`count(*)` })
      .from(orderConfirmations)
      .innerJoin(quotations, eq(quotations.id, orderConfirmations.quotationId))
      .where(eq(quotations.enquiryId, enquiryId)),
    tx.select({ n: sql<number>`count(*)` }).from(quotations).where(and(eq(quotations.enquiryId, enquiryId), ne(quotations.status, "DECLINED"))),
  ]);
  const derived: EnquiryStatus = Number(o?.n) > 0 ? "CONFIRMED" : Number(q?.n) > 0 ? "QUOTATION_SENT" : "OPEN";
  const next = enq.status === "CANCELLED" && !opts.reopen && derived !== "CONFIRMED" ? "CANCELLED" : derived;
  if (next !== enq.status) {
    await tx.update(enquiries).set({ status: next, updatedAt: nowIso() }).where(eq(enquiries.id, enquiryId));
  }
  return next;
}
