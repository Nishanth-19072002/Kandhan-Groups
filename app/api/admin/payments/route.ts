import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { handler } from "@/lib/server/api";

/**
 * Every payment received, with the invoice it settles (number, client, totals) and how many proof files it has.
 * Also the invoices that still have a balance, for "Record payment".
 */
export const GET = handler({}, async () => {
  const [payments, open] = await Promise.all([
    db.all<Record<string, unknown>>(sql`
      SELECT p.id, p.invoice_id AS invoiceId, p.payment_date AS paymentDate, p.amount, p.payment_mode AS paymentMode,
             p.reference_number AS referenceNumber, p.notes, p.created_at AS createdAt,
             i.invoice_number AS invoiceNumber, i.total_invoice_amount AS invoiceTotal, i.balance_amount AS invoiceBalance,
             i.payment_status AS invoicePaymentStatus,
             c.name AS clientName, c.company_name AS companyName, c.client_code AS clientCode,
             o.order_number AS orderNumber,
             (SELECT count(*) FROM attachments a WHERE a.entity_type = 'PAYMENT' AND a.entity_id = p.id) AS proofCount
        FROM invoice_payments p
        JOIN sales_invoices i ON i.id = p.invoice_id
        JOIN clients c ON c.id = i.client_id
        LEFT JOIN order_confirmations o ON o.id = i.order_confirmation_id
       ORDER BY p.payment_date DESC, p.created_at DESC`),
    db.all<Record<string, unknown>>(sql`
      SELECT i.id, i.invoice_number AS invoiceNumber, i.invoice_date AS invoiceDate, i.total_invoice_amount AS totalInvoiceAmount,
             i.amount_paid AS amountPaid, i.balance_amount AS balanceAmount,
             c.name AS clientName, c.company_name AS companyName, o.order_number AS orderNumber
        FROM sales_invoices i
        JOIN clients c ON c.id = i.client_id
        LEFT JOIN order_confirmations o ON o.id = i.order_confirmation_id
       WHERE i.status = 'ACTIVE' AND i.invoice_type <> 'PROFORMA' AND i.balance_amount > 0.005
       ORDER BY i.invoice_date DESC`),
  ]);
  return { payments: payments.map((p) => ({ ...p, proofCount: Number(p.proofCount) })), openInvoices: open };
});
