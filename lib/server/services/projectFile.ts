import { and, desc, eq, inArray, or } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  attachments,
  auditLogs,
  clients,
  enquiries,
  followups,
  invoicePayments,
  orderConfirmations,
  quotationRevisions,
  quotations,
  salesInvoices,
  users,
} from "@/lib/db/schema";
import { notFound, type AuthUser } from "@/lib/server/api";
import { can } from "@/lib/permissions";
import { money } from "@/lib/tax";
import { toPublicAttachment, type EntityType } from "./attachments";
import { siteCosts } from "./purchases";

export type TraceType = "CLIENT" | "ENQUIRY" | "QUOTATION" | "ORDER" | "INVOICE";

/** Walks up the chain: invoice → sales order → quotation → enquiry. */
export async function resolveEnquiryOf(type: TraceType, id: string): Promise<string | null> {
  switch (type) {
    case "ENQUIRY":
      return id;
    case "QUOTATION": {
      const [q] = await db.select({ e: quotations.enquiryId }).from(quotations).where(eq(quotations.id, id));
      return q?.e ?? null;
    }
    case "ORDER": {
      const [o] = await db
        .select({ e: quotations.enquiryId })
        .from(orderConfirmations)
        .innerJoin(quotations, eq(quotations.id, orderConfirmations.quotationId))
        .where(eq(orderConfirmations.id, id));
      return o?.e ?? null;
    }
    case "INVOICE": {
      const [i] = await db.select({ o: salesInvoices.orderConfirmationId }).from(salesInvoices).where(eq(salesInvoices.id, id));
      return i?.o ? resolveEnquiryOf("ORDER", i.o) : null;
    }
    default:
      return null;
  }
}

/**
 * The complete file for one enquiry: client, follow-ups, every quotation + revision,
 * the sales order, invoices + payments, all attachments and the audit trail.
 */
export async function getProjectFile(enquiryId: string, user: AuthUser) {
  const finance = can(user.role, "invoices.write");

  const [row] = await db
    .select({ enquiry: enquiries, client: clients, assignedTo: users.name })
    .from(enquiries)
    .innerJoin(clients, eq(clients.id, enquiries.clientId))
    .leftJoin(users, eq(users.id, enquiries.assignedToUserId))
    .where(eq(enquiries.id, enquiryId));
  if (!row) throw notFound("Enquiry");

  const [quoteRows, fuRows] = await Promise.all([
    db.select().from(quotations).where(eq(quotations.enquiryId, enquiryId)).orderBy(desc(quotations.createdAt)),
    db
      .select({ f: followups, userName: users.name })
      .from(followups)
      .innerJoin(users, eq(users.id, followups.userId))
      .where(eq(followups.enquiryId, enquiryId))
      .orderBy(desc(followups.followupDate), desc(followups.createdAt)),
  ]);
  const quoteIds = quoteRows.map((q) => q.id);

  const [revRows, orderRows] = await Promise.all([
    quoteIds.length
      ? db.select().from(quotationRevisions).where(inArray(quotationRevisions.quotationId, quoteIds)).orderBy(desc(quotationRevisions.revisionNumber))
      : Promise.resolve([]),
    quoteIds.length
      ? db
          .select({ o: orderConfirmations, orderValue: quotationRevisions.grandTotal })
          .from(orderConfirmations)
          .innerJoin(quotationRevisions, eq(quotationRevisions.id, orderConfirmations.confirmedRevisionId))
          .where(inArray(orderConfirmations.quotationId, quoteIds))
      : Promise.resolve([]),
  ]);
  const orderIds = orderRows.map((r) => r.o.id);

  const invRows =
    orderIds.length && finance
      ? await db.select().from(salesInvoices).where(inArray(salesInvoices.orderConfirmationId, orderIds)).orderBy(desc(salesInvoices.invoiceDate))
      : [];
  const invoiceIds = invRows.map((i) => i.id);

  const targets: [EntityType, string[]][] = [
    ["CLIENT", [row.client.id]],
    ["ENQUIRY", [enquiryId]],
    ["QUOTATION", quoteIds],
    ["ORDER", orderIds],
    ["INVOICE", invoiceIds],
  ];
  const fileConds = targets
    .filter(([, ids]) => ids.length)
    .map(([t, ids]) => and(eq(attachments.entityType, t), inArray(attachments.entityId, ids)));
  const allIds = [enquiryId, ...quoteIds, ...orderIds, ...invoiceIds];

  const [payRows, fileRows, auditRows] = await Promise.all([
    invoiceIds.length ? db.select().from(invoicePayments).where(inArray(invoicePayments.invoiceId, invoiceIds)).orderBy(desc(invoicePayments.paymentDate)) : Promise.resolve([]),
    db
      .select({ a: attachments, uploadedByName: users.name })
      .from(attachments)
      .leftJoin(users, eq(users.id, attachments.uploadedByUserId))
      .where(or(...fileConds))
      .orderBy(desc(attachments.createdAt)),
    db
      .select({ a: auditLogs, userName: users.name })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.userId))
      .where(inArray(auditLogs.entityId, allIds))
      .orderBy(desc(auditLogs.createdAt))
      .limit(100),
  ]);

  const revsByQuote = new Map<string, typeof revRows>();
  for (const r of revRows) revsByQuote.set(r.quotationId, [...(revsByQuote.get(r.quotationId) || []), r]);
  const showCost = finance; // internal cost/margin only for finance roles

  const quotationsOut = quoteRows.map((q) => {
    const revs = revsByQuote.get(q.id) || [];
    const active = revs.find((r) => r.revisionNumber === q.currentRevision) || revs[0];
    return {
      id: q.id,
      quoteNumber: q.quoteNumber,
      status: q.status,
      currentRevision: q.currentRevision,
      createdAt: q.createdAt,
      grandTotal: active?.grandTotal ?? 0,
      revisions: revs.map((r) => ({
        id: r.id,
        revisionNumber: r.revisionNumber,
        subtotal: r.subtotal,
        discountAmount: r.discountAmount,
        grandTotal: r.grandTotal,
        negotiationNotes: r.negotiationNotes,
        createdAt: r.createdAt,
        ...(showCost ? { totalCost: r.totalCost, overallMarginPercent: r.overallMarginPercent } : {}),
      })),
    };
  });

  const paysByInvoice = new Map<string, typeof payRows>();
  for (const p of payRows) paysByInvoice.set(p.invoiceId, [...(paysByInvoice.get(p.invoiceId) || []), p]);

  const activeTax = invRows.filter((i) => i.status === "ACTIVE" && i.invoiceType !== "PROFORMA");
  const contractValue = orderRows.reduce((a, r) => a + r.orderValue, 0);
  const invoiced = activeTax.reduce((a, i) => a + i.totalInvoiceAmount, 0);
  const received = invRows.filter((i) => i.status === "ACTIVE").reduce((a, i) => a + i.amountPaid, 0);
  // Purchase cost of these sites (claimable GST excluded) and margin on what is invoiced (ex-GST)
  const costs = finance ? await siteCosts(orderIds) : new Map();
  const purchaseCost = [...costs.values()].reduce((a, c) => a + c.cost, 0);
  const invoicedTaxable = activeTax.reduce((a, i) => a + i.taxableValue, 0);

  return {
    client: row.client,
    enquiry: { ...row.enquiry, assignedToName: row.assignedTo },
    followups: fuRows.map((r) => ({ ...r.f, userName: r.userName })),
    quotations: quotationsOut,
    orders: orderRows.map((r) => ({ ...r.o, orderValue: r.orderValue })),
    invoices: invRows.map((i) => ({ ...i, payments: paysByInvoice.get(i.id) || [] })),
    attachments: fileRows.map((r) => toPublicAttachment({ ...r.a, uploadedByName: r.uploadedByName })),
    audit: auditRows.map((r) => ({ ...r.a, userName: r.userName })),
    canSeeFinance: finance,
    summary: {
      contractValue: money(contractValue),
      ...(finance
        ? {
            invoiced: money(invoiced),
            received: money(received),
            outstanding: money(invoiced - received),
            yetToInvoice: money(contractValue - invoiced),
            purchaseCost: money(purchaseCost),
            marginExGst: money(invoicedTaxable - purchaseCost),
          }
        : {}),
    },
  };
}
