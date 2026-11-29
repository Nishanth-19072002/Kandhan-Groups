import { z } from "zod";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  quotations,
  quotationRevisions,
  quotationItems,
  clients,
  enquiries,
  orderConfirmations,
  auditLogs,
} from "@/lib/db/schema";
import { computeQuote, resolveInterState } from "@/lib/tax";
import { quoteLabel } from "@/lib/format";
import { ApiError, badRequest, newId, notFound, nowIso, type AuthUser } from "@/lib/server/api";
import { getCompany } from "@/lib/server/company";
import { nextDocumentNumber, todayIST, type Tx } from "@/lib/server/sequences";
import { createEnquiry, syncEnquiryStatus } from "@/lib/server/services/enquiries";
import { deleteAttachmentsFor, deleteStoredFile } from "@/lib/server/services/attachments";

// ─── Validation ────────────────────────────────────────────────────────────
const num = z.coerce.number().finite();
const optText = z.string().trim().max(20000).optional().nullable();

export const lineSchema = z.object({
  category: z.string().trim().max(120).optional().nullable(),
  description: z.string().trim().min(1, "Item description is required").max(4000),
  unit: z.string().trim().max(30).optional().nullable(),
  quantity: num.min(0, "Quantity cannot be negative"),
  unitRate: num.min(0, "Rate cannot be negative"),
  costRate: num.min(0).optional().nullable(),
  marginPercent: num.optional().nullable(),
  hsnSacCode: z.string().trim().max(10).optional().nullable(),
});

export const quoteInputSchema = z.object({
  enquiryId: z.string().optional().nullable(), // the quotation's parent; the client comes from it
  clientId: z.string().min(1).optional(), // only used to open an enquiry for a "direct" quote
  quoteDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date").optional().nullable(),
  scopeOfWork: optText,
  termsAndConditions: optText,
  negotiationNotes: optText,
  bankAccountId: z.string().optional().nullable(),
  gstRate: num.min(0).max(28).optional(),
  discountAmount: num.min(0).optional(),
  discountPercent: num.min(0).max(100).optional().nullable(),
  isInterState: z.boolean().optional(),
  status: z.string().optional(),
  items: z.array(lineSchema).min(1, "At least one line item is required").max(500),
});
export type QuoteInput = z.infer<typeof quoteInputSchema>;

export const confirmSchema = z.object({
  clientPoReference: z.string().trim().max(200).optional().nullable(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Agreed project start date is required"),
  expectedCompletionDate: z.string().optional().nullable(),
  advanceAgreed: num.min(0).optional().nullable(),
  assignedEngineerId: z.string().optional().nullable(),
  contractTerms: optText,
  bankAccountId: z.string().optional().nullable(),
});
export type ConfirmInput = z.infer<typeof confirmSchema>;

export const QUOTE_STATUSES = ["DRAFT", "PENDING_APPROVAL", "SENT_TO_CLIENT", "REVISED", "CONFIRMED", "DECLINED"] as const;

// ─── Helpers ───────────────────────────────────────────────────────────────
async function loadQuote(tx: Tx | typeof db, id: string) {
  const [q] = await tx.select().from(quotations).where(eq(quotations.id, id));
  if (!q) throw notFound("Quotation");
  return q;
}

function assertEditable(q: { status: string }) {
  if (q.status === "CONFIRMED") {
    throw new ApiError(409, "This quotation is confirmed and locked. Changes must go through the Work Order.");
  }
}

async function pricing(tx: Tx, enquiryId: string, input: QuoteInput) {
  const company = await getCompany(tx);
  const [client] = await tx
    .select({ gstin: clients.gstin })
    .from(enquiries)
    .innerJoin(clients, eq(clients.id, enquiries.clientId))
    .where(eq(enquiries.id, enquiryId));
  if (!client) throw notFound("Enquiry");
  const interState = resolveInterState(company.gstin, client.gstin, input.isInterState);
  const calc = computeQuote(input.items, {
    discountAmount: input.discountAmount,
    discountPercent: input.discountPercent,
    gstRate: input.gstRate ?? company.defaultGstRate,
    interState,
    defaultSac: company.defaultSacCode,
  });
  return { company, calc };
}

function revisionValues(calc: ReturnType<typeof computeQuote>) {
  return {
    subtotal: calc.subtotal,
    totalCost: calc.totalCost,
    totalMargin: calc.totalMargin,
    overallMarginPercent: calc.overallMarginPercent,
    gstRate: calc.gstRate,
    cgstAmount: calc.cgstAmount,
    sgstAmount: calc.sgstAmount,
    igstAmount: calc.igstAmount,
    discountAmount: calc.discountAmount,
    discountPercent: calc.discountPercent,
    grandTotal: calc.grandTotal,
  };
}

async function insertItems(tx: Tx, revisionId: string, calc: ReturnType<typeof computeQuote>) {
  if (!calc.lines.length) return;
  // One multi-row INSERT instead of one round-trip per line
  await tx.insert(quotationItems).values(
    calc.lines.map((l) => ({ id: newId("qi"), revisionId, ...l }))
  );
}

async function audit(tx: Tx, user: AuthUser, action: string, entityType: string, entityId: string, details: string) {
  await tx.insert(auditLogs).values({ id: newId("aud"), userId: user.id, action, entityType, entityId, details });
}

/**
 * Every quotation belongs to an enquiry (the root of its history).
 * Uses the given enquiry, or — for a "direct" quote with only a client — opens one.
 */
async function resolveEnquiry(tx: Tx, user: AuthUser, input: QuoteInput, fallbackEnquiryId?: string | null) {
  const enquiryId = input.enquiryId || fallbackEnquiryId;
  if (enquiryId) {
    const [e] = await tx.select({ id: enquiries.id }).from(enquiries).where(eq(enquiries.id, enquiryId));
    if (!e) throw notFound("Enquiry");
    return e.id;
  }
  if (!input.clientId) throw badRequest("Choose the enquiry this quotation is for.");
  const [client] = await tx.select({ id: clients.id, siteAddress: clients.siteAddress }).from(clients).where(eq(clients.id, input.clientId));
  if (!client) throw notFound("Client");
  const enq = await createEnquiry(tx, {
    clientId: client.id,
    assignedToUserId: user.id,
    siteLocation: client.siteAddress || "",
    description: "Opened automatically for a direct quotation.",
    status: "QUOTATION_SENT",
  });
  return enq.id;
}

// ─── Queries ───────────────────────────────────────────────────────────────
/** All quotations with their active revision + revision history in 2 queries (was 2N+1). */
export async function listQuotations() {
  const rows = await db
    .select({
      id: quotations.id,
      quoteNumber: quotations.quoteNumber,
      currentRevision: quotations.currentRevision,
      status: quotations.status,
      createdAt: quotations.createdAt,
      clientId: clients.id,
      clientName: clients.name,
      clientPhone: clients.phone,
      clientEmail: clients.email,
      companyName: clients.companyName,
      enquiryId: enquiries.id,
      enquiryNumber: enquiries.enquiryNumber,
      clientCode: clients.clientCode,
      workType: enquiries.workType,
      siteLocation: enquiries.siteLocation,
      orderId: orderConfirmations.id,
      orderNumber: orderConfirmations.orderNumber,
      orderStatus: orderConfirmations.status,
    })
    .from(quotations)
    .innerJoin(enquiries, eq(quotations.enquiryId, enquiries.id))
    .innerJoin(clients, eq(enquiries.clientId, clients.id))
    .leftJoin(orderConfirmations, eq(quotations.id, orderConfirmations.quotationId))
    .orderBy(desc(quotations.createdAt));

  if (!rows.length) return [];

  const revs = await db
    .select()
    .from(quotationRevisions)
    .where(inArray(quotationRevisions.quotationId, rows.map((r) => r.id)))
    .orderBy(desc(quotationRevisions.revisionNumber));

  const byQuote = new Map<string, typeof revs>();
  for (const r of revs) {
    const list = byQuote.get(r.quotationId) || [];
    list.push(r);
    byQuote.set(r.quotationId, list);
  }

  return rows.map((q) => {
    const all = byQuote.get(q.id) || [];
    const active = all.find((r) => r.revisionNumber === q.currentRevision) || all[0];
    return {
      ...q,
      subtotal: active?.subtotal || 0,
      totalCost: active?.totalCost || 0,
      totalMargin: active?.totalMargin || 0,
      overallMarginPercent: active?.overallMarginPercent || 0,
      negotiationNotes: active?.negotiationNotes || null,
      gstRate: active?.gstRate ?? 18,
      cgstAmount: active?.cgstAmount || 0,
      sgstAmount: active?.sgstAmount || 0,
      igstAmount: active?.igstAmount || 0,
      discountAmount: active?.discountAmount || 0,
      discountPercent: active?.discountPercent || 0,
      grandTotal: active?.grandTotal || 0,
      scopeOfWork: active?.scopeOfWork || null,
      termsAndConditions: active?.termsAndConditions || null,
      allRevisions: all.map((r) => ({
        id: r.id,
        revisionNumber: r.revisionNumber,
        grandTotal: r.grandTotal,
        subtotal: r.subtotal,
        totalCost: r.totalCost,
        totalMargin: r.totalMargin,
        overallMarginPercent: r.overallMarginPercent,
        negotiationNotes: r.negotiationNotes,
        quoteDate: r.quoteDate || (r.createdAt || "").slice(0, 10),
        createdAt: r.createdAt,
      })),
    };
  });
}

// ─── Commands ──────────────────────────────────────────────────────────────
export async function createQuotation(user: AuthUser, input: QuoteInput) {
  return db.transaction(async (tx) => {
    const enquiryId = await resolveEnquiry(tx, user, input);
    const { company, calc } = await pricing(tx, enquiryId, input);
    const quoteNumber = await nextDocumentNumber(tx, "Q", { prefix: company.docPrefix });
    const quoteId = newId("quo");
    const revisionId = newId("rev");

    await tx.insert(quotations).values({
      id: quoteId,
      enquiryId,
      quoteNumber,
      currentRevision: 0, // the original = just the number; revisions are R1, R2…
      status: "DRAFT",
      createdByUserId: user.id,
    });
    await tx.insert(quotationRevisions).values({
      id: revisionId,
      quotationId: quoteId,
      revisionNumber: 0,
      ...revisionValues(calc),
      quoteDate: input.quoteDate || todayIST(),
      negotiationNotes: input.negotiationNotes || "Initial commercial quotation prepared.",
      scopeOfWork: input.scopeOfWork || null,
      termsAndConditions: input.termsAndConditions || company.defaultTerms || "Standard terms apply.",
      bankAccountId: input.bankAccountId || null,
    });
    await insertItems(tx, revisionId, calc);

    await syncEnquiryStatus(tx, enquiryId, { reopen: true });
    await audit(tx, user, "CREATE_QUOTE", "quotations", quoteId, `${quoteNumber} created for ₹${calc.grandTotal}`);

    return { success: true, quotationId: quoteId, quoteNumber, grandTotal: calc.grandTotal };
  });
}

/** Edits the current revision in place (drafting). Confirmed quotes are locked. */
export async function updateQuotation(user: AuthUser, id: string, input: QuoteInput) {
  return db.transaction(async (tx) => {
    const quote = await loadQuote(tx, id);
    assertEditable(quote);
    // The enquiry may be corrected while drafting (e.g. picked the wrong one by mistake)
    const enquiryId = await resolveEnquiry(tx, user, input, quote.enquiryId);
    const { calc } = await pricing(tx, enquiryId, input);

    const [rev] = await tx
      .select()
      .from(quotationRevisions)
      .where(and(eq(quotationRevisions.quotationId, id), eq(quotationRevisions.revisionNumber, quote.currentRevision)));

    const wantsConfirm = input.status === "CONFIRMED";
    const nextStatus =
      input.status && input.status !== "CONFIRMED" && (QUOTE_STATUSES as readonly string[]).includes(input.status)
        ? (input.status as (typeof QUOTE_STATUSES)[number])
        : quote.status;

    await tx
      .update(quotations)
      .set({
        enquiryId,
        status: nextStatus,
        updatedAt: nowIso(),
      })
      .where(eq(quotations.id, id));

    let revisionId: string;
    if (rev) {
      revisionId = rev.id;
      await tx
        .update(quotationRevisions)
        .set({
          ...revisionValues(calc),
          bankAccountId: input.bankAccountId || rev.bankAccountId,
          quoteDate: input.quoteDate || rev.quoteDate || todayIST(),
          scopeOfWork: input.scopeOfWork ?? null,
          termsAndConditions: input.termsAndConditions || rev.termsAndConditions,
        })
        .where(eq(quotationRevisions.id, rev.id));
      await tx.delete(quotationItems).where(eq(quotationItems.revisionId, rev.id));
    } else {
      revisionId = newId("rev");
      await tx.insert(quotationRevisions).values({
        id: revisionId,
        quotationId: id,
        revisionNumber: quote.currentRevision ?? 0,
        ...revisionValues(calc),
        quoteDate: input.quoteDate || todayIST(),
        bankAccountId: input.bankAccountId || null,
        scopeOfWork: input.scopeOfWork || null,
        termsAndConditions: input.termsAndConditions || null,
      });
    }
    await insertItems(tx, revisionId, calc);

    if (wantsConfirm) {
      await confirmInTx(tx, user, { ...quote, enquiryId }, { startDate: todayIST() });
    }
    if (enquiryId !== quote.enquiryId) {
      await syncEnquiryStatus(tx, quote.enquiryId); // the old enquiry may go back to Open
      await syncEnquiryStatus(tx, enquiryId, { reopen: true });
    }
    return { success: true, quotationId: id, grandTotal: calc.grandTotal };
  });
}

/** Creates a new frozen revision (history preserved). */
export async function reviseQuotation(user: AuthUser, id: string, input: QuoteInput) {
  return db.transaction(async (tx) => {
    const quote = await loadQuote(tx, id);
    assertEditable(quote);
    const { calc } = await pricing(tx, quote.enquiryId, input);

    const [latest] = await tx
      .select({ n: sql<number>`coalesce(max(${quotationRevisions.revisionNumber}), -1)` })
      .from(quotationRevisions)
      .where(eq(quotationRevisions.quotationId, id));
    const nextRev = Math.max(Number(latest?.n ?? -1), quote.currentRevision ?? 0) + 1;

    const revisionId = newId("rev");
    await tx.insert(quotationRevisions).values({
      id: revisionId,
      quotationId: id,
      revisionNumber: nextRev,
      ...revisionValues(calc),
      quoteDate: input.quoteDate || todayIST(),
      negotiationNotes: input.negotiationNotes || `R${nextRev} issued after commercial discussion.`,
      scopeOfWork: input.scopeOfWork || null,
      termsAndConditions: input.termsAndConditions || null,
      bankAccountId: input.bankAccountId || null,
    });
    await insertItems(tx, revisionId, calc);
    await tx
      .update(quotations)
      .set({ currentRevision: nextRev, status: "REVISED", updatedAt: nowIso() })
      .where(eq(quotations.id, id));
    await audit(tx, user, "REVISE_QUOTE", "quotations", id, `${quoteLabel(quote.quoteNumber, nextRev)} (₹${calc.grandTotal})`);

    return { success: true, revisionId, revisionNumber: nextRev, grandTotal: calc.grandTotal };
  });
}

async function confirmInTx(
  tx: Tx,
  user: AuthUser,
  quote: typeof quotations.$inferSelect,
  input: Partial<ConfirmInput> & { startDate: string }
) {
  const [existing] = await tx.select().from(orderConfirmations).where(eq(orderConfirmations.quotationId, quote.id));
  if (existing) {
    return {
      success: true,
      alreadyConfirmed: true,
      orderNumber: existing.orderNumber,
      orderId: existing.id,
      contractValue: existing.agreedContractValue,
    };
  }

  const [rev] = await tx
    .select()
    .from(quotationRevisions)
    .where(and(eq(quotationRevisions.quotationId, quote.id), eq(quotationRevisions.revisionNumber, quote.currentRevision)));
  if (!rev) throw notFound("Active revision");

  const company = await getCompany(tx);
  const orderNumber = await nextDocumentNumber(tx, "WO", { prefix: company.docPrefix });
  const orderId = newId("wo");

  await tx.insert(orderConfirmations).values({
    id: orderId,
    orderNumber,
    quotationId: quote.id,
    confirmedRevisionId: rev.id,
    clientPoReference: input.clientPoReference || null,
    contractTerms: input.contractTerms || rev.termsAndConditions || null,
    bankAccountId: input.bankAccountId || rev.bankAccountId || null,
    agreedContractValue: rev.grandTotal,
    advanceAgreed: Number(input.advanceAgreed) || 0,
    startDate: input.startDate,
    expectedCompletionDate: input.expectedCompletionDate || null,
    assignedEngineerId: input.assignedEngineerId || null,
    status: "ACTIVE",
  });
  await tx.update(quotations).set({ status: "CONFIRMED", updatedAt: nowIso() }).where(eq(quotations.id, quote.id));
  await syncEnquiryStatus(tx, quote.enquiryId);
  await audit(
    tx,
    user,
    "CONFIRM_QUOTE_ISSUE_WORK_ORDER",
    "order_confirmations",
    orderId,
    `Quote ${quoteLabel(quote.quoteNumber, quote.currentRevision)} confirmed. Work Order ${orderNumber} for ₹${rev.grandTotal.toLocaleString("en-IN")}.`
  );
  return { success: true, orderNumber, orderId, contractValue: rev.grandTotal };
}

export async function confirmQuotation(user: AuthUser, id: string, input: ConfirmInput) {
  return db.transaction(async (tx) => {
    const quote = await loadQuote(tx, id);
    return confirmInTx(tx, user, quote, input);
  });
}

export async function setQuotationStatus(user: AuthUser, id: string, status: string) {
  if (!(QUOTE_STATUSES as readonly string[]).includes(status)) throw badRequest("Invalid status");
  return db.transaction(async (tx) => {
    const quote = await loadQuote(tx, id);
    if (status === "CONFIRMED") return confirmInTx(tx, user, quote, { startDate: todayIST() });
    assertEditable(quote);
    await tx
      .update(quotations)
      .set({ status: status as (typeof QUOTE_STATUSES)[number], updatedAt: nowIso() })
      .where(eq(quotations.id, id));
    await syncEnquiryStatus(tx, quote.enquiryId);
    return { success: true };
  });
}

export async function deleteQuotation(user: AuthUser, id: string) {
  let removed: Awaited<ReturnType<typeof deleteAttachmentsFor>> = [];
  const result = await db.transaction(async (tx) => {
    const quote = await loadQuote(tx, id);
    const [order] = await tx.select().from(orderConfirmations).where(eq(orderConfirmations.quotationId, id));
    if (order) {
      throw badRequest(
        `Cannot delete quotation: Work Order ${order.orderNumber} is active against this quote. Delete the Work Order first.`
      );
    }
    const revs = await tx
      .select({ id: quotationRevisions.id })
      .from(quotationRevisions)
      .where(eq(quotationRevisions.quotationId, id));
    if (revs.length) {
      await tx.delete(quotationItems).where(inArray(quotationItems.revisionId, revs.map((r) => r.id)));
    }
    await tx.delete(quotationRevisions).where(eq(quotationRevisions.quotationId, id));
    removed = await deleteAttachmentsFor(tx, "QUOTATION", [id]);
    await tx.delete(quotations).where(eq(quotations.id, id));
    await syncEnquiryStatus(tx, quote.enquiryId);
    await audit(tx, user, "DELETE_QUOTE", "quotations", id, `${quote.quoteNumber} deleted`);
    return { success: true, message: "Quotation deleted successfully" };
  });
  await Promise.all(removed.map(deleteStoredFile));
  return result;
}
