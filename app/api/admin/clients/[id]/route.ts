import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  clients,
  enquiries,
  followups,
  quotations,
  quotationRevisions,
  quotationItems,
  orderConfirmations,
  salesInvoices,
  auditLogs,
  attachments,
} from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth";
import { and, eq, desc, inArray, ne, sql } from "drizzle-orm";
import { ApiError, badRequest, handler, newId, notFound, parseBody } from "@/lib/server/api";
import { canonicalPhone } from "@/lib/phone";
import { cleanGstin, clientInputSchema } from "@/lib/server/services/clients";

// GET /api/admin/clients/[id] - Client 360° Profile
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
    const [client] = await db.select().from(clients).where(eq(clients.id, id));
    if (!client) {
      return NextResponse.json({ error: "Client not found" }, { status: 404 });
    }

    // 1. Enquiries
    const clientEnquiries = await db
      .select()
      .from(enquiries)
      .where(eq(enquiries.clientId, id))
      .orderBy(desc(enquiries.createdAt));

    // 2. Quotations with active revision totals
    const rawQuotes = (
      await db
        .select({ q: quotations })
        .from(quotations)
        .innerJoin(enquiries, eq(enquiries.id, quotations.enquiryId))
        .where(eq(enquiries.clientId, id))
        .orderBy(desc(quotations.createdAt))
    ).map((r) => r.q);

    const clientQuotations = await Promise.all(
      rawQuotes.map(async (q) => {
        const [rev] = await db
          .select()
          .from(quotationRevisions)
          .where(
            sql`${quotationRevisions.quotationId} = ${q.id} AND ${quotationRevisions.revisionNumber} = ${q.currentRevision}`
          );
        return {
          ...q,
          grandTotal: rev?.grandTotal || 0,
          subtotal: rev?.subtotal || 0,
        };
      })
    );

    // 3. Sales Orders
    const clientOrders = (
      await db
        .select({ o: orderConfirmations, orderValue: quotationRevisions.grandTotal })
        .from(orderConfirmations)
        .innerJoin(quotations, eq(quotations.id, orderConfirmations.quotationId))
        .innerJoin(enquiries, eq(enquiries.id, quotations.enquiryId))
        .innerJoin(quotationRevisions, eq(quotationRevisions.id, orderConfirmations.confirmedRevisionId))
        .where(eq(enquiries.clientId, id))
        .orderBy(desc(orderConfirmations.createdAt))
    ).map((r) => ({ ...r.o, orderValue: r.orderValue }));

    // 4. Invoices
    const clientInvoices = await db
      .select()
      .from(salesInvoices)
      .where(eq(salesInvoices.clientId, id))
      .orderBy(desc(salesInvoices.createdAt));

    return NextResponse.json({
      client,
      enquiries: clientEnquiries,
      quotations: clientQuotations,
      orders: clientOrders,
      invoices: clientInvoices,
    });
  } catch (err: unknown) {
    console.error("Fetch client 360 error:", err);
    return NextResponse.json({ error: "Failed to fetch client profile" }, { status: 500 });
  }
}


export const PUT = handler<{ id: string }>({}, async ({ req, user, params }) => {
  const input = await parseBody(req, clientInputSchema);
  const phone = canonicalPhone(input.phone);
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(clients).where(eq(clients.id, params.id));
    if (!existing) throw notFound("Client");
    const [samePhone] = await tx.select().from(clients).where(and(eq(clients.phone, phone), ne(clients.id, params.id)));
    if (samePhone) throw new ApiError(409, `Another client already uses this phone: ${samePhone.name} (${samePhone.clientCode || samePhone.id}).`);
    await tx
      .update(clients)
      .set({
        name: input.name.trim(),
        phone,
        email: input.email ? input.email.trim().toLowerCase() : null,
        companyName: input.companyName?.trim() || null,
        gstin: cleanGstin(input.gstin),
        billingAddress: input.billingAddress || null,
        siteAddress: input.siteAddress || null,
      })
      .where(eq(clients.id, params.id));
    await tx.insert(auditLogs).values({
      id: newId("aud"), userId: user.id, action: "UPDATE_CLIENT", entityType: "clients", entityId: params.id,
      details: `Updated ${existing.clientCode || ""} ${input.name}`,
    });
    return { success: true };
  });
});

/** Deletes a client with no sales orders/invoices, plus their enquiries, quotes, follow-ups and files — atomically. */
export const DELETE = handler<{ id: string }>({ permission: "clients.delete" }, async ({ user, params }) => {
  const id = params.id;
  return db.transaction(async (tx) => {
    const [client] = await tx.select().from(clients).where(eq(clients.id, id));
    if (!client) throw notFound("Client");
    const [[o], [inv]] = await Promise.all([
      tx
        .select({ n: sql<number>`count(*)` })
        .from(orderConfirmations)
        .innerJoin(quotations, eq(quotations.id, orderConfirmations.quotationId))
        .innerJoin(enquiries, eq(enquiries.id, quotations.enquiryId))
        .where(eq(enquiries.clientId, id)),
      tx.select({ n: sql<number>`count(*)` }).from(salesInvoices).where(eq(salesInvoices.clientId, id)),
    ]);
    if (Number(o?.n) > 0) throw badRequest("Cannot delete a client with Sales Orders. Delete or complete the orders first.");
    if (Number(inv?.n) > 0) throw badRequest("Cannot delete a client with invoices on record (GST).");

    const quoteIds = (
      await tx
        .select({ id: quotations.id })
        .from(quotations)
        .innerJoin(enquiries, eq(enquiries.id, quotations.enquiryId))
        .where(eq(enquiries.clientId, id))
    ).map((q) => q.id);
    const enqIds = (await tx.select({ id: enquiries.id }).from(enquiries).where(eq(enquiries.clientId, id))).map((e) => e.id);
    if (quoteIds.length) {
      const revIds = (await tx.select({ id: quotationRevisions.id }).from(quotationRevisions).where(inArray(quotationRevisions.quotationId, quoteIds))).map((r) => r.id);
      if (revIds.length) await tx.delete(quotationItems).where(inArray(quotationItems.revisionId, revIds));
      await tx.delete(quotationRevisions).where(inArray(quotationRevisions.quotationId, quoteIds));
      await tx.delete(attachments).where(and(eq(attachments.entityType, "QUOTATION"), inArray(attachments.entityId, quoteIds)));
      await tx.delete(quotations).where(inArray(quotations.id, quoteIds));
    }
    if (enqIds.length) {
      await tx.delete(followups).where(inArray(followups.enquiryId, enqIds));
      await tx.delete(attachments).where(and(eq(attachments.entityType, "ENQUIRY"), inArray(attachments.entityId, enqIds)));
      await tx.delete(enquiries).where(inArray(enquiries.id, enqIds));
    }
    await tx.delete(attachments).where(and(eq(attachments.entityType, "CLIENT"), eq(attachments.entityId, id)));
    await tx.delete(clients).where(eq(clients.id, id));
    await tx.insert(auditLogs).values({
      id: newId("aud"), userId: user.id, action: "DELETE_CLIENT", entityType: "clients", entityId: id,
      details: `Deleted ${client.clientCode || ""} ${client.name} with ${enqIds.length} enquiries, ${quoteIds.length} quotations`,
    });
    return { success: true, message: `Client ${client.name} deleted` };
  });
});
