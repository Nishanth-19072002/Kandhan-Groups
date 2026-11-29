import { deleteAttachmentsFor } from "@/lib/server/services/attachments";
import { z } from "zod";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { salesInvoices, invoicePayments, clients, orderConfirmations, auditLogs, quotations, enquiries } from "@/lib/db/schema";
import { computeTax, money, resolveInterState } from "@/lib/tax";
import { ApiError, badRequest, newId, notFound, nowIso, type AuthUser } from "@/lib/server/api";
import { getCompany } from "@/lib/server/company";
import { nextDocumentNumber, todayIST, type Tx } from "@/lib/server/sequences";

const num = z.coerce.number().finite();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const INVOICE_TYPES = ["TAX_INVOICE", "PROFORMA", "BILL_OF_SUPPLY", "REVISED_INVOICE"] as const;
const PAYMENT_MODES = ["NEFT_RTGS", "UPI", "CHEQUE", "CASH"] as const;

export const invoiceCreateSchema = z.object({
  clientId: z.string().optional().nullable(), // ignored — always taken from the work order
  orderConfirmationId: z.string().optional().nullable(),
  orderId: z.string().optional().nullable(),
  quotationId: z.string().optional().nullable(),
  invoiceType: z.enum(INVOICE_TYPES).default("TAX_INVOICE"),
  invoiceDate: date,
  dueDate: z.string().optional().nullable(),
  taxableValue: num.positive("Taxable value must be greater than 0"),
  gstRate: num.min(0).max(28).optional(),
  isInterState: z.boolean().optional(),
  notes: z.string().max(5000).optional().nullable(),
});

export const invoiceUpdateSchema = z.object({
  invoiceDate: date.optional(),
  dueDate: z.string().optional().nullable(),
  taxableValue: num.positive().optional(),
  gstRate: num.min(0).max(28).optional(),
  isInterState: z.boolean().optional(),
  notes: z.string().max(5000).optional().nullable(),
  paymentStatus: z.string().optional(), // ignored: always derived from payments
});

export const paymentSchema = z.object({
  amount: num.positive("Valid payment amount is required"),
  paymentMode: z.enum(PAYMENT_MODES).default("NEFT_RTGS"),
  referenceNumber: z.string().max(200).optional().nullable(),
  paymentDate: date.optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
});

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
      dueDate: salesInvoices.dueDate,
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
      notes: salesInvoices.notes,
      createdAt: salesInvoices.createdAt,
      clientId: clients.id,
      clientName: clients.name,
      clientPhone: clients.phone,
      companyName: clients.companyName,
      gstin: clients.gstin,
      orderNumber: orderConfirmations.orderNumber,
    })
    .from(salesInvoices)
    .innerJoin(clients, eq(salesInvoices.clientId, clients.id))
    .leftJoin(orderConfirmations, eq(salesInvoices.orderConfirmationId, orderConfirmations.id))
    .orderBy(desc(salesInvoices.createdAt));
}

export async function createInvoice(user: AuthUser, input: z.infer<typeof invoiceCreateSchema>) {
  return db.transaction(async (tx) => {
    const company = await getCompany(tx);
    // Every invoice is raised against a confirmed Work Order; client + quotation come from it
    const orderId = input.orderConfirmationId || input.orderId || null;
    if (!orderId) throw badRequest("Select the Work Order this invoice is for.");
    const [order] = await tx
      .select({ id: orderConfirmations.id, clientId: enquiries.clientId, quotationId: orderConfirmations.quotationId })
      .from(orderConfirmations)
      .innerJoin(quotations, eq(quotations.id, orderConfirmations.quotationId))
      .innerJoin(enquiries, eq(enquiries.id, quotations.enquiryId))
      .where(eq(orderConfirmations.id, orderId));
    if (!order) throw notFound("Work Order");
    const [client] = await tx.select({ gstin: clients.gstin }).from(clients).where(eq(clients.id, order.clientId));
    if (!client) throw notFound("Client");

    const interState = resolveInterState(company.gstin, client.gstin, input.isInterState);
    const tax = computeTax(input.taxableValue, input.gstRate ?? company.defaultGstRate, interState);

    // Never bill more than the work order is worth (ex-GST). Extra work = a new/revised order.
    if (input.invoiceType !== "PROFORMA") {
      const [agg] = await tx.all<{ contract: number; billed: number }>(sql`
        SELECT
          round(o.agreed_contract_value / (1 + coalesce(r.gst_rate, 18) / 100.0), 2) AS contract,
          (SELECT coalesce(sum(i.taxable_value), 0) FROM sales_invoices i
            WHERE i.order_confirmation_id = o.id AND i.status = 'ACTIVE' AND i.invoice_type <> 'PROFORMA') AS billed
        FROM order_confirmations o LEFT JOIN quotation_revisions r ON r.id = o.confirmed_revision_id
        WHERE o.id = ${orderId}`);
      const left = money(Number(agg?.contract || 0) - Number(agg?.billed || 0));
      if (tax.taxableValue > left + 1) {
        throw badRequest(
          `This would bill ₹${tax.taxableValue} but only ₹${Math.max(0, left)} (ex-GST) is left on this work order. For extra work, revise the work order value first.`
        );
      }
    }

    // Proformas get their own series so the tax-invoice series stays gap-free
    const series = input.invoiceType === "PROFORMA" ? "PI" : "INV";
    const invoiceNumber = await nextDocumentNumber(tx, series, { date: input.invoiceDate, prefix: company.docPrefix });
    const invoiceId = newId("inv");

    await tx.insert(salesInvoices).values({
      id: invoiceId,
      orderConfirmationId: orderId,
      quotationId: order.quotationId,
      clientId: order.clientId,
      invoiceNumber,
      invoiceType: input.invoiceType,
      invoiceDate: input.invoiceDate,
      dueDate: input.dueDate || null,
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
      notes: input.notes || null,
    });
    await audit(tx, user, "CREATE_INVOICE", invoiceId, `${invoiceNumber} issued for ₹${tax.grandTotal}`);

    return { success: true, invoiceId, invoiceNumber, totalInvoiceAmount: tax.grandTotal };
  });
}

export async function getInvoice(id: string) {
  const [[inv], payments] = await Promise.all([
    db.select().from(salesInvoices).where(eq(salesInvoices.id, id)),
    db.select().from(invoicePayments).where(eq(invoicePayments.invoiceId, id)).orderBy(desc(invoicePayments.paymentDate)),
  ]);
  if (!inv) throw notFound("Invoice");
  return { invoice: inv, payments };
}

export async function updateInvoice(user: AuthUser, id: string, input: z.infer<typeof invoiceUpdateSchema>) {
  return db.transaction(async (tx) => {
    const [inv] = await tx.select().from(salesInvoices).where(eq(salesInvoices.id, id));
    if (!inv) throw notFound("Invoice");
    if (inv.status === "CANCELLED") throw new ApiError(409, "Cancelled invoices cannot be edited.");

    const company = await getCompany(tx);
    const [client] = await tx.select({ gstin: clients.gstin }).from(clients).where(eq(clients.id, inv.clientId));
    const interState = resolveInterState(
      company.gstin,
      client?.gstin,
      input.isInterState ?? inv.igstAmount > 0
    );
    const tax = computeTax(input.taxableValue ?? inv.taxableValue, input.gstRate ?? inv.gstRate, interState);
    if (tax.grandTotal + EPS < inv.amountPaid) {
      throw badRequest(
        `New total ₹${tax.grandTotal} is less than the ₹${inv.amountPaid} already received. Remove a payment first.`
      );
    }

    await tx
      .update(salesInvoices)
      .set({
        invoiceDate: input.invoiceDate || inv.invoiceDate,
        dueDate: input.dueDate !== undefined ? input.dueDate : inv.dueDate,
        taxableValue: tax.taxableValue,
        gstRate: tax.gstRate,
        cgstAmount: tax.cgstAmount,
        sgstAmount: tax.sgstAmount,
        igstAmount: tax.igstAmount,
        totalInvoiceAmount: tax.grandTotal,
        notes: input.notes !== undefined ? input.notes : inv.notes,
      })
      .where(eq(salesInvoices.id, id));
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
  return db.transaction(async (tx) => {
    const [inv] = await tx.select().from(salesInvoices).where(eq(salesInvoices.id, id));
    if (!inv) throw notFound("Invoice");
    if (inv.status === "CANCELLED") return { success: true, message: "Invoice already cancelled" };

    const [paid] = await tx
      .select({ n: sql<number>`count(*)` })
      .from(invoicePayments)
      .where(eq(invoicePayments.invoiceId, id));
    if (Number(paid?.n) > 0) {
      throw badRequest("This invoice has payments recorded. Remove the payments first, then cancel it.");
    }

    if (inv.invoiceType === "PROFORMA") {
      await deleteAttachmentsFor(tx, "INVOICE", [id]); // DB rows; proforma files are small and kept in storage history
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
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(invoicePayments).where(eq(invoicePayments.id, paymentId));
    if (!p || p.invoiceId !== invoiceId) throw notFound("Payment");
    await tx.delete(invoicePayments).where(eq(invoicePayments.id, paymentId));
    await syncPaymentTotals(tx, invoiceId);
    await audit(tx, user, "DELETE_PAYMENT", invoiceId, `Removed payment ₹${p.amount} (${p.paymentMode}, ${p.paymentDate})`);
    return { success: true };
  });
}
