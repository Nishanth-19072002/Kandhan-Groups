import { attachmentSummary } from "@/lib/server/services/attachments";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { orderConfirmations, clients, quotations, enquiries } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth";
import { eq, desc, sql } from "drizzle-orm";

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const list = await db
      .select({
        id: orderConfirmations.id,
        orderNumber: orderConfirmations.orderNumber,
        clientPoReference: orderConfirmations.clientPoReference,
        // Value = the confirmed quotation version's total (never stored twice)
        orderValue: sql<number>`(SELECT r.grand_total FROM quotation_revisions r WHERE r.id = ${orderConfirmations.confirmedRevisionId})`,
        bankAccountId: orderConfirmations.bankAccountId,
        confirmedOn: orderConfirmations.confirmedOn,
        orderConfirmedAt: orderConfirmations.orderConfirmedAt,
        status: orderConfirmations.status,
        createdAt: orderConfirmations.createdAt,
        clientId: clients.id,
        clientName: clients.name,
        clientPhone: clients.phone,
        companyName: clients.companyName,
        quotationId: quotations.id,
        quoteNumber: quotations.quoteNumber,
        quoteRevision: sql<number>`(SELECT r.revision_number FROM quotation_revisions r WHERE r.id = ${orderConfirmations.confirmedRevisionId})`,
        enquiryId: quotations.enquiryId,
        clientCode: clients.clientCode,
        // Ex-GST value of the agreed contract (what tax invoices are raised against)
        contractTaxable: sql<number>`(SELECT round(r.subtotal - coalesce(r.discount_amount, 0), 2) FROM quotation_revisions r WHERE r.id = ${orderConfirmations.confirmedRevisionId})`,
        gstRate: sql<number>`(SELECT r.gst_rate FROM quotation_revisions r WHERE r.id = ${orderConfirmations.confirmedRevisionId})`,
        invoicedTaxable: sql<number>`(SELECT coalesce(sum(i.taxable_value), 0) FROM sales_invoices i WHERE i.order_confirmation_id = ${orderConfirmations.id} AND i.status = 'ACTIVE' AND i.invoice_type <> 'PROFORMA')`,
      })
      .from(orderConfirmations)
      .innerJoin(quotations, eq(orderConfirmations.quotationId, quotations.id))
      .innerJoin(enquiries, eq(quotations.enquiryId, enquiries.id))
      .innerJoin(clients, eq(enquiries.clientId, clients.id))
      .orderBy(desc(orderConfirmations.createdAt));

    const files = await attachmentSummary("ORDER", list.map((o) => o.id));
    const pos = await attachmentSummary("ORDER", list.map((o) => o.id), ["CLIENT_PO", "CONTRACT"]);
    return NextResponse.json({
      orders: list.map((o) => {
        const po = pos.get(o.id);
        return {
          ...o,
          attachmentCount: files.get(o.id)?.count || 0,
          poFileUrl: po?.latestId ? `/api/admin/attachments/${po.latestId}/file` : null,
        };
      }),
    });
  } catch (error) {
    console.error("Fetch orders error:", error);
    return NextResponse.json({ error: "Failed to fetch orders" }, { status: 500 });
  }
}

