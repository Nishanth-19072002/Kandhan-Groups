import { deleteAttachmentsFor, deleteStoredFile } from "@/lib/server/services/attachments";
import { z } from "zod";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { salesInvoices, invoicePayments, invoiceItems, clients, orderConfirmations, auditLogs, quotations, quotationRevisions, quotationItems, enquiries, companyBankAccounts } from "@/lib/db/schema";
import { netOfDiscount } from "@/components/admin/quotes/QuoteDocument";
import { quoteLabel } from "@/lib/format";
import { computeTax, money, resolveInterState } from "@/lib/tax";
import { ApiError, badRequest, newId, notFound, nowIso, type AuthUser } from "@/lib/server/api";
import { getCompany } from "@/lib/server/company";
import { nextDocumentNumber, todayIST, type Tx } from "@/lib/server/sequences";

const num = z.coerce.number().finite();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const INVOICE_TYPES = ["TAX_INVOICE", "PROFORMA", "BILL_OF_SUPPLY", "REVISED_INVOICE"] as const;
const PAYMENT_MODES = ["NEFT_RTGS", "UPI", "CHEQUE", "CASH"] as const;

export const invoiceLineSchema = z.object({
  description: z.string().trim().min(1, "Item description is required").max(2000),
  hsnSacCode: z.string().trim().max(10).optional().nullable(),
  unit: z.string().trim().max(30).optional().nullable(),
  quantity: num.positive("Quantity must be more than 0"),
  unitRate: num.min(0, "Rate cannot be negative"),
});
export type InvoiceLine = z.infer<typeof invoiceLineSchema>;

export const invoiceCreateSchema = z.object({
  clientId: z.string().optional().nullable(), // for a DIRECT invoice (no sales order); ignored when a sales order is given
  orderConfirmationId: z.string().optional().nullable(),
  orderId: z.string().optional().nullable(),
  quotationId: z.string().optional().nullable(),
  invoiceType: z.enum(INVOICE_TYPES).default("TAX_INVOICE"),
  invoiceDate: date,
  /** Item lines; the taxable value is their total. (taxableValue alone still works: one line.) */
  items: z.array(invoiceLineSchema).max(200).optional(),
  taxableValue: num.positive("Taxable value must be greater than 0").optional(),
  gstRate: num.min(0).max(28).optional(),
  isInterState: z.boolean().optional(),
  clientPoNumber: z.string().trim().max(120).optional().nullable(),
  buyerTin: z.string().trim().max(40).optional().nullable(),
  shipToSame: z.boolean().optional(),
  shipToName: z.string().trim().max(200).optional().nullable(),
  shipToAddress: z.string().trim().max(1000).optional().nullable(),
  termsAndConditions: z.string().max(20000).optional().nullable(),
});

export const invoiceUpdateSchema = z.object({
  invoiceDate: date.optional(),
  items: z.array(invoiceLineSchema).max(200).optional(),
  taxableValue: num.positive().optional(),
  gstRate: num.min(0).max(28).optional(),
  isInterState: z.boolean().optional(),
  clientPoNumber: z.string().trim().max(120).optional().nullable(),
  buyerTin: z.string().trim().max(40).optional().nullable(),
  shipToSame: z.boolean().optional(),
  shipToName: z.string().trim().max(200).optional().nullable(),
  shipToAddress: z.string().trim().max(1000).optional().nullable(),
  termsAndConditions: z.string().max(20000).optional().nullable(),
  paymentStatus: z.string().optional(), // ignored: always derived from payments
});

export const paymentSchema = z.object({
  amount: num.positive("Valid payment amount is required"),
  paymentMode: z.enum(PAYMENT_MODES).default("NEFT_RTGS"),
  referenceNumber: z.string().max(200).optional().nullable(),
  paymentDate: date.optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
});

/** Lines with paise-exact amounts; taxable value is their sum. */
function buildLines(items: InvoiceLine[] | undefined, fallbackTaxable: number | undefined, fallbackText: string, sac: string) {
  const src: InvoiceLine[] = items?.length
    ? items
    : fallbackTaxable
      ? [{ description: fallbackText, hsnSacCode: sac, unit: "lot", quantity: 1, unitRate: fallbackTaxable }]
      : [];
  if (!src.length) throw badRequest("Add at least one item to bill.");
  const lines = src.map((l, i) => ({
    itemOrder: i,
    description: l.description.trim(),
    hsnSacCode: l.hsnSacCode?.trim() || null, // optional
    unit: l.unit?.trim() || null,
    quantity: Number(l.quantity),
    unitRate: money(Number(l.unitRate)),
    amountP: Math.round(Number(l.quantity) * Number(l.unitRate) * 100),
  }));
  const taxableP = lines.reduce((a, l) => a + l.amountP, 0);
  if (taxableP <= 0) throw badRequest("The invoice total must be more than 0.");
  return { lines: lines.map(({ amountP, ...l }) => ({ ...l, amount: amountP / 100 })), taxable: taxableP / 100 };
}

/**
 * A sales-order invoice bills exactly what was confirmed: the confirmed quotation version's items
 * (discount built into the rates), its GST rate and its terms. None of this can be changed on the invoice.
 */
async function orderBill(tx: Tx, orderId: string) {
  const [r] = await tx
    .select({
      revisionId: quotationRevisions.id,
      subtotal: quotationRevisions.subtotal,
      discountAmount: quotationRevisions.discountAmount,
      discountPercent: quotationRevisions.discountPercent,
      gstRate: quotationRevisions.gstRate,
      terms: quotationRevisions.termsAndConditions,
    })
    .from(orderConfirmations)
    .innerJoin(quotationRevisions, eq(quotationRevisions.id, orderConfirmations.confirmedRevisionId))
    .where(eq(orderConfirmations.id, orderId));
  if (!r) throw notFound("Sales Order");
  const items = await tx.select().from(quotationItems).where(eq(quotationItems.revisionId, r.revisionId)).orderBy(quotationItems.itemOrder);
  if (!items.length) throw badRequest("This sales order has no items to bill.");
  const net = netOfDiscount(
    items.map((it) => ({ description: it.description, unit: it.unit, quantity: it.quantity, unitRate: it.unitRate, amount: it.amount, hsnSacCode: it.hsnSacCode })),
    { subtotal: r.subtotal, discountAmount: r.discountAmount || 0, discountPercent: r.discountPercent || 0, gstRate: r.gstRate, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, grandTotal: 0 }
  );
  const lines = net.map((l, i) => ({
    itemOrder: i,
    description: l.description,
    hsnSacCode: l.hsnSacCode?.trim() || null,
    unit: l.unit?.trim() || null,
    quantity: l.quantity,
    unitRate: l.unitRate,
    amount: l.amount,
  }));
  const taxable = lines.reduce((a, l) => a + Math.round(l.amount * 100), 0) / 100;
  return { lines, taxable, gstRate: r.gstRate, terms: r.terms || null };
}

async function insertLines(tx: Tx, invoiceId: string, lines: ReturnType<typeof buildLines>["lines"]) {
  if (!lines.length) return;
  await tx.insert(invoiceItems).values(lines.map((l) => ({ id: newId("ii"), invoiceId, ...l })));
}

/** Seller details printed on an invoice (saved with it). */
function sellerOf(c: Awaited<ReturnType<typeof getCompany>>) {
  return { companyName: c.companyName, address: c.address, phone: c.phone, email: c.email, gstin: c.gstin, pan: c.pan };
}
function bankOf(b: typeof companyBankAccounts.$inferSelect) {
  return { bankName: b.bankName, accountHolderName: b.accountHolderName, accountNumber: b.accountNumber, ifscCode: b.ifscCode, branch: b.branch, upiId: b.upiId };
}

/** A month whose GST return is filed is closed: its invoices cannot be added, changed or cancelled. */
export async function assertGstMonthOpen(tx: Tx, isoDate: string) {
  const [y, m] = isoDate.split("-").map(Number);
  const [row] = await tx.all<{ status: string }>(sql`
    SELECT status FROM gst_monthly_reconciliations WHERE filing_year = ${y} AND filing_month = ${m}`);
  if (row?.status === "FILED") {
    throw new ApiError(409, `GST for ${String(m).padStart(2, "0")}/${y} is already filed — invoices dated in that month cannot be added or changed.`);
  }
}

/** Tolerance for floating comparisons on stored REAL values (half a paisa). */
const EPS = 0.005;

async function audit(tx: Tx, user: AuthUser, action: string, entityId: string, details: string) {
  await tx.insert(auditLogs).values({ id: newId("aud"), userId: user.id, action, entityType: "sales_invoices", entityId, details });
}

/**
 * Recomputes amount_paid / balance / payment_status from the payments table in one
 * atomic statement, so stored totals can never drift from the actual receipts.
 */
async function syncPaymentTotals(tx: Tx, invoiceId: string) {
  await tx.run(sql`
    UPDATE sales_invoices SET
      amount_paid = ROUND((SELECT COALESCE(SUM(amount), 0) FROM invoice_payments WHERE invoice_id = ${invoiceId}), 2),
      balance_amount = MAX(0, ROUND(total_invoice_amount - (SELECT COALESCE(SUM(amount), 0) FROM invoice_payments WHERE invoice_id = ${invoiceId}), 2)),
      payment_status = CASE
        WHEN (SELECT COALESCE(SUM(amount), 0) FROM invoice_payments WHERE invoice_id = ${invoiceId}) <= 0 THEN 'UNPAID'
        WHEN (SELECT COALESCE(SUM(amount), 0) FROM invoice_payments WHERE invoice_id = ${invoiceId}) >= total_invoice_amount - 0.005 THEN 'PAID'
        ELSE 'PARTIAL'
      END
    WHERE id = ${invoiceId}
  `);
}

export async function listInvoices() {
  return db
    .select({
      id: salesInvoices.id,
      invoiceNumber: salesInvoices.invoiceNumber,
      invoiceType: salesInvoices.invoiceType,
      invoiceDate: salesInvoices.invoiceDate,
      taxableValue: salesInvoices.taxableValue,
      gstRate: salesInvoices.gstRate,
      cgstAmount: salesInvoices.cgstAmount,
      sgstAmount: salesInvoices.sgstAmount,
      igstAmount: salesInvoices.igstAmount,
      totalInvoiceAmount: salesInvoices.totalInvoiceAmount,
      amountPaid: salesInvoices.amountPaid,
      balanceAmount: salesInvoices.balanceAmount,
      paymentStatus: salesInvoices.paymentStatus,
      status: salesInvoices.status,
      cancelReason: salesInvoices.cancelReason,
      createdAt: salesInvoices.createdAt,
      clientId: clients.id,
      clientName: sql<string>`coalesce(${salesInvoices.buyerName}, ${clients.name})`,
      clientPhone: sql<string>`coalesce(${salesInvoices.buyerPhone}, ${clients.phone})`,
      companyName: sql<string | null>`coalesce(${salesInvoices.buyerCompany}, ${clients.companyName})`,
      gstin: sql<string | null>`coalesce(${salesInvoices.buyerGstin}, ${clients.gstin})`,
      orderNumber: orderConfirmations.orderNumber,
      orderId: orderConfirmations.id,
    })
    .from(salesInvoices)
    .innerJoin(clients, eq(salesInvoices.clientId, clients.id))
    .leftJoin(orderConfirmations, eq(salesInvoices.orderConfirmationId, orderConfirmations.id))
    .orderBy(desc(salesInvoices.createdAt));
}

export async function createInvoice(user: AuthUser, input: z.infer<typeof invoiceCreateSchema>) {
  return db.transaction(async (tx) => {
    const company = await getCompany(tx);
    // New documents are tax invoices only (proformas are no longer issued; old ones stay on record)
    if (input.invoiceType === "PROFORMA") throw badRequest("Proforma invoices are no longer used — raise a tax invoice.");

    // Either against a Sales Order (client + quotation come from it) or DIRECT for a client
    const orderId = input.orderConfirmationId || input.orderId || null;
    let order: { id: string; clientId: string; po: string | null } | null = null;
    if (orderId) {
      const [o] = await tx
        .select({ id: orderConfirmations.id, clientId: enquiries.clientId, po: orderConfirmations.clientPoReference })
        .from(orderConfirmations)
        .innerJoin(quotations, eq(quotations.id, orderConfirmations.quotationId))
        .innerJoin(enquiries, eq(enquiries.id, quotations.enquiryId))
        .where(eq(orderConfirmations.id, orderId));
      if (!o) throw notFound("Sales Order");
      order = o;
    } else if (!input.clientId) {
      throw badRequest("Choose a sales order, or a client for a direct invoice.");
    }
    const clientId = order ? order.clientId : input.clientId!;
    const [client] = await tx.select().from(clients).where(eq(clients.id, clientId));
    if (!client) throw notFound("Client");

    await assertGstMonthOpen(tx, input.invoiceDate);
    // Sales-order invoice = the confirmed items as they are; direct invoice = the lines typed in
    const fromOrder = orderId ? await orderBill(tx, orderId) : null;
    if (orderId) {
      const [prev] = await tx
        .select({ n: salesInvoices.invoiceNumber })
        .from(salesInvoices)
        .where(sql`${salesInvoices.orderConfirmationId} = ${orderId} AND ${salesInvoices.status} = 'ACTIVE' AND ${salesInvoices.invoiceType} <> 'PROFORMA'`);
      if (prev) throw new ApiError(409, `This sales order is already invoiced (${prev.n}). Open that invoice instead.`);
    }
    const built = fromOrder || buildLines(input.items, input.taxableValue, "Construction services", company.defaultSacCode);
    // Seller details + bank as they are today — saved on the invoice so it never changes later
    const banks = await tx.select().from(companyBankAccounts);
    const orderBank = orderId ? (await tx.select({ b: orderConfirmations.bankAccountId }).from(orderConfirmations).where(eq(orderConfirmations.id, orderId)))[0]?.b : null;
    const bank = banks.find((b) => b.id === orderBank) || banks.find((b) => b.isDefault) || banks[0] || null;
    const sellerSnapshot = JSON.stringify({ company: sellerOf(company), bank: bank ? bankOf(bank) : null });
    const interState = resolveInterState(company.gstin, client.gstin, input.isInterState);
    const tax = computeTax(built.taxable, fromOrder ? fromOrder.gstRate : input.gstRate ?? company.defaultGstRate, interState);
    const terms = fromOrder ? fromOrder.terms : input.termsAndConditions !== undefined ? input.termsAndConditions || null : company.defaultTerms || null;

    // One gap-free tax-invoice series per financial year
    const invoiceNumber = await nextDocumentNumber(tx, "INV", { date: input.invoiceDate, prefix: company.docPrefix });
    const invoiceId = newId("inv");

    await tx.insert(salesInvoices).values({
      id: invoiceId,
      orderConfirmationId: orderId,
      clientId,
      invoiceNumber,
      invoiceType: input.invoiceType,
      invoiceDate: input.invoiceDate,
      taxableValue: tax.taxableValue,
      gstRate: tax.gstRate,
      cgstAmount: tax.cgstAmount,
      sgstAmount: tax.sgstAmount,
      igstAmount: tax.igstAmount,
      totalInvoiceAmount: tax.grandTotal,
      amountPaid: 0,
      balanceAmount: tax.grandTotal,
      paymentStatus: "UNPAID",
      status: "ACTIVE",
      buyerName: client.name,
      buyerCompany: client.companyName,
      buyerPhone: client.phone,
      buyerEmail: client.email,
      buyerAddress: client.billingAddress,
      buyerGstin: client.gstin,
      sellerSnapshot,
      clientPoNumber: input.clientPoNumber ?? order?.po ?? null,
      buyerTin: input.buyerTin || null,
      shipToSame: input.shipToSame ?? true,
      shipToName: input.shipToSame === false ? input.shipToName || null : client.companyName || client.name,
      shipToAddress: input.shipToSame === false ? input.shipToAddress || null : client.billingAddress || null,
      termsAndConditions: terms,
    });
    await insertLines(tx, invoiceId, built.lines);
    await audit(tx, user, "CREATE_INVOICE", invoiceId, `${invoiceNumber} issued for ₹${tax.grandTotal}`);

    return { success: true, invoiceId, invoiceNumber, totalInvoiceAmount: tax.grandTotal };
  });
}

export async function getInvoice(id: string) {
  const [[inv], payments, items] = await Promise.all([
    db.select().from(salesInvoices).where(eq(salesInvoices.id, id)),
    db.select().from(invoicePayments).where(eq(invoicePayments.invoiceId, id)).orderBy(desc(invoicePayments.paymentDate)),
    db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, id)).orderBy(invoiceItems.itemOrder),
  ]);
  if (!inv) throw notFound("Invoice");

  // Everything a GST invoice must show: buyer, sales order, client PO, quotation, bank
  const [[client], [order], company] = await Promise.all([
    db.select().from(clients).where(eq(clients.id, inv.clientId)),
    inv.orderConfirmationId
      ? db
          .select({
            id: orderConfirmations.id,
            orderNumber: orderConfirmations.orderNumber,
            confirmedOn: orderConfirmations.confirmedOn,
            clientPoReference: orderConfirmations.clientPoReference,
            bankAccountId: orderConfirmations.bankAccountId,
            quoteNumber: quotations.quoteNumber,
            quoteRevision: quotationRevisions.revisionNumber,
            enquiryId: quotations.enquiryId,
            enquiryNumber: enquiries.enquiryNumber,
          })
          .from(orderConfirmations)
          .innerJoin(quotations, eq(quotations.id, orderConfirmations.quotationId))
          .innerJoin(enquiries, eq(enquiries.id, quotations.enquiryId))
          .innerJoin(quotationRevisions, eq(quotationRevisions.id, orderConfirmations.confirmedRevisionId))
          .where(eq(orderConfirmations.id, inv.orderConfirmationId))
      : Promise.resolve([]),
    getCompany(),
  ]);
  // Issued invoices show the details saved when they were issued (old rows fall back to the live records)
  const saved = inv.sellerSnapshot ? (JSON.parse(inv.sellerSnapshot) as { company?: Record<string, unknown>; bank?: Record<string, unknown> | null }) : null;
  let bank: Record<string, unknown> | null = saved ? saved.bank ?? null : null;
  if (!saved) {
    const banks = await db.select().from(companyBankAccounts);
    const b = banks.find((x) => x.id === order?.bankAccountId) || banks.find((x) => x.isDefault) || banks[0];
    bank = b ? bankOf(b) : null;
  }
  const billTo = client
    ? {
        ...client,
        name: inv.buyerName ?? client.name,
        companyName: inv.buyerName != null ? inv.buyerCompany : client.companyName,
        phone: inv.buyerName != null ? inv.buyerPhone ?? "" : client.phone,
        email: inv.buyerName != null ? inv.buyerEmail : client.email,
        billingAddress: inv.buyerName != null ? inv.buyerAddress : client.billingAddress,
        gstin: inv.buyerName != null ? inv.buyerGstin : client.gstin,
      }
    : null;

  return {
    invoice: inv,
    items,
    payments,
    client: billTo,
    order: order ? { ...order, quoteLabel: quoteLabel(order.quoteNumber, order.quoteRevision) } : null,
    company: saved?.company ? { ...company, ...saved.company } : company,
    bank,
  };
}

export async function updateInvoice(user: AuthUser, id: string, input: z.infer<typeof invoiceUpdateSchema>) {
  return db.transaction(async (tx) => {
    const [inv] = await tx.select().from(salesInvoices).where(eq(salesInvoices.id, id));
    if (!inv) throw notFound("Invoice");
    if (inv.status === "CANCELLED") throw new ApiError(409, "Cancelled invoices cannot be edited.");
    await assertGstMonthOpen(tx, inv.invoiceDate);
    if (input.invoiceDate && input.invoiceDate !== inv.invoiceDate) await assertGstMonthOpen(tx, input.invoiceDate);

    const company = await getCompany(tx);
    const [live] = await tx.select({ gstin: clients.gstin, name: clients.name, companyName: clients.companyName, billingAddress: clients.billingAddress }).from(clients).where(eq(clients.id, inv.clientId));
    const client = inv.buyerName != null ? { gstin: inv.buyerGstin, name: inv.buyerName, companyName: inv.buyerCompany, billingAddress: inv.buyerAddress } : live;
    const interState = resolveInterState(
      company.gstin,
      client?.gstin,
      input.isInterState ?? inv.igstAmount > 0
    );
    // Sales-order invoices: items, GST rate and terms stay as confirmed — only date, PO, TIN, ship-to change
    if (inv.orderConfirmationId) {
      input = { ...input, items: undefined, taxableValue: undefined, gstRate: undefined, termsAndConditions: undefined };
    }
    const built = input.items || input.taxableValue !== undefined ? buildLines(input.items, input.taxableValue, "Construction services", company.defaultSacCode) : null;
    const tax = computeTax(built ? built.taxable : inv.taxableValue, input.gstRate ?? inv.gstRate, interState);
    if (tax.grandTotal + EPS < inv.amountPaid) {
      throw badRequest(
        `New total ₹${tax.grandTotal} is less than the ₹${inv.amountPaid} already received. Remove a payment first.`
      );
    }

    await tx
      .update(salesInvoices)
      .set({
        invoiceDate: input.invoiceDate || inv.invoiceDate,
        taxableValue: tax.taxableValue,
        gstRate: tax.gstRate,
        cgstAmount: tax.cgstAmount,
        sgstAmount: tax.sgstAmount,
        igstAmount: tax.igstAmount,
        totalInvoiceAmount: tax.grandTotal,
        clientPoNumber: input.clientPoNumber !== undefined ? input.clientPoNumber || null : inv.clientPoNumber,
        buyerTin: input.buyerTin !== undefined ? input.buyerTin || null : inv.buyerTin,
        shipToSame: input.shipToSame ?? inv.shipToSame,
        shipToName: (input.shipToSame ?? inv.shipToSame) ? client?.companyName || client?.name || null : input.shipToName !== undefined ? input.shipToName || null : inv.shipToName,
        shipToAddress: (input.shipToSame ?? inv.shipToSame) ? client?.billingAddress || null : input.shipToAddress !== undefined ? input.shipToAddress || null : inv.shipToAddress,
        termsAndConditions: input.termsAndConditions !== undefined ? input.termsAndConditions || null : inv.termsAndConditions,
      })
      .where(eq(salesInvoices.id, id));
    if (built) {
      await tx.delete(invoiceItems).where(eq(invoiceItems.invoiceId, id));
      await insertLines(tx, id, built.lines);
    }
    await syncPaymentTotals(tx, id);
    await audit(tx, user, "EDIT_INVOICE", id, `${inv.invoiceNumber}: ₹${inv.totalInvoiceAmount} → ₹${tax.grandTotal}`);
    return { success: true };
  });
}

/**
 * Tax invoices are never deleted — they are cancelled (kept for GST records, excluded from totals).
 * An unpaid proforma (not a tax document) may be removed outright.
 */
export async function cancelInvoice(user: AuthUser, id: string, reason?: string | null) {
  let removed: Awaited<ReturnType<typeof deleteAttachmentsFor>> = [];
  const result = await db.transaction(async (tx) => {
    const [inv] = await tx.select().from(salesInvoices).where(eq(salesInvoices.id, id));
    if (!inv) throw notFound("Invoice");
    if (inv.status === "CANCELLED") return { success: true, message: "Invoice already cancelled" };
    await assertGstMonthOpen(tx, inv.invoiceDate);

    const [paid] = await tx
      .select({ n: sql<number>`count(*)` })
      .from(invoicePayments)
      .where(eq(invoicePayments.invoiceId, id));
    if (Number(paid?.n) > 0) {
      throw badRequest("This invoice has payments recorded. Remove the payments first, then cancel it.");
    }

    if (inv.invoiceType === "PROFORMA") {
      removed = await deleteAttachmentsFor(tx, "INVOICE", [id]);
      await tx.delete(salesInvoices).where(eq(salesInvoices.id, id));
      await audit(tx, user, "DELETE_PROFORMA", id, `${inv.invoiceNumber} removed`);
      return { success: true, message: "Proforma invoice removed" };
    }

    await tx
      .update(salesInvoices)
      .set({ status: "CANCELLED", cancelledAt: nowIso(), cancelReason: reason || "Cancelled by user", balanceAmount: 0 })
      .where(eq(salesInvoices.id, id));
    await audit(tx, user, "CANCEL_INVOICE", id, `${inv.invoiceNumber} cancelled. ${reason || ""}`.trim());
    return { success: true, message: `Invoice ${inv.invoiceNumber} cancelled (kept for GST records)` };
  });
  await Promise.all(removed.map(deleteStoredFile)); // only after the database change is saved
  return result;
}

export async function recordPayment(user: AuthUser, invoiceId: string, input: z.infer<typeof paymentSchema>) {
  return db.transaction(async (tx) => {
    const [inv] = await tx.select().from(salesInvoices).where(eq(salesInvoices.id, invoiceId));
    if (!inv) throw notFound("Invoice");
    if (inv.status === "CANCELLED") throw badRequest("Cannot record a payment against a cancelled invoice.");

    const [agg] = await tx
      .select({ paid: sql<number>`coalesce(sum(${invoicePayments.amount}), 0)` })
      .from(invoicePayments)
      .where(eq(invoicePayments.invoiceId, invoiceId));
    const balance = money(inv.totalInvoiceAmount - Number(agg?.paid || 0));
    const amount = money(input.amount);
    if (amount > balance + EPS) {
      throw badRequest(`Payment ₹${amount} is more than the balance due ₹${balance}.`);
    }

    const paymentId = newId("pay");
    await tx.insert(invoicePayments).values({
      id: paymentId,
      invoiceId,
      amount,
      paymentMode: input.paymentMode,
      referenceNumber: input.referenceNumber || null,
      paymentDate: input.paymentDate || todayIST(),
      notes: input.notes || null,
    });
    await syncPaymentTotals(tx, invoiceId);
    await audit(tx, user, "RECORD_PAYMENT", invoiceId, `₹${amount} via ${input.paymentMode} on ${inv.invoiceNumber}`);

    const [after] = await tx
      .select({ amountPaid: salesInvoices.amountPaid, balanceAmount: salesInvoices.balanceAmount, paymentStatus: salesInvoices.paymentStatus })
      .from(salesInvoices)
      .where(eq(salesInvoices.id, invoiceId));
    return { success: true, paymentId, ...after };
  });
}

export async function deletePayment(user: AuthUser, invoiceId: string, paymentId: string) {
  let removed: Awaited<ReturnType<typeof deleteAttachmentsFor>> = [];
  const result = await db.transaction(async (tx) => {
    const [p] = await tx.select().from(invoicePayments).where(eq(invoicePayments.id, paymentId));
    if (!p || p.invoiceId !== invoiceId) throw notFound("Payment");
    removed = await deleteAttachmentsFor(tx, "PAYMENT", [paymentId]);
    await tx.delete(invoicePayments).where(eq(invoicePayments.id, paymentId));
    await syncPaymentTotals(tx, invoiceId);
    await audit(tx, user, "DELETE_PAYMENT", invoiceId, `Removed payment ₹${p.amount} (${p.paymentMode}, ${p.paymentDate})`);
    return { success: true };
  });
  await Promise.all(removed.map(deleteStoredFile)); // proof files go too, once the payment is gone
  return result;
}
