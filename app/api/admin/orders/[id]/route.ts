import { deleteAttachmentsFor, deleteStoredFile, listAttachments } from "@/lib/server/services/attachments";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  orderConfirmations,
  salesInvoices,
  purchaseBills,
  clients,
  quotations,
  quotationItems,
  enquiries,
  auditLogs,
} from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth";
import { eq } from "drizzle-orm";
import { badRequest, handler, newId, notFound, nowIso, parseBody } from "@/lib/server/api";
import { getBankAccount, getCompany } from "@/lib/server/company";
import { syncEnquiryStatus } from "@/lib/server/services/enquiries";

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
    const [order] = await db
      .select({
        id: orderConfirmations.id,
        orderNumber: orderConfirmations.orderNumber,
        clientPoReference: orderConfirmations.clientPoReference,
        contractTerms: orderConfirmations.contractTerms,
        agreedContractValue: orderConfirmations.agreedContractValue,
        advanceAgreed: orderConfirmations.advanceAgreed,
        startDate: orderConfirmations.startDate,
        expectedCompletionDate: orderConfirmations.expectedCompletionDate,
        bankAccountId: orderConfirmations.bankAccountId,
        status: orderConfirmations.status,
        createdAt: orderConfirmations.createdAt,
        clientId: clients.id,
        clientName: clients.name,
        clientPhone: clients.phone,
        clientEmail: clients.email,
        companyName: clients.companyName,
        gstin: clients.gstin,
        billingAddress: clients.billingAddress,
        siteAddress: clients.siteAddress,
        quotationId: quotations.id,
        quoteNumber: quotations.quoteNumber,
        confirmedRevisionId: orderConfirmations.confirmedRevisionId,
      })
      .from(orderConfirmations)
      .innerJoin(quotations, eq(orderConfirmations.quotationId, quotations.id))
      .innerJoin(enquiries, eq(quotations.enquiryId, enquiries.id))
      .innerJoin(clients, eq(enquiries.clientId, clients.id))
      .where(eq(orderConfirmations.id, id));

    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    const [items, company, bankAccount] = await Promise.all([
      db
        .select()
        .from(quotationItems)
        .where(eq(quotationItems.revisionId, order.confirmedRevisionId))
        .orderBy(quotationItems.itemOrder),
      getCompany(),
      getBankAccount(order.bankAccountId),
    ]);

    const files = await listAttachments("ORDER", [order.id]);
    return NextResponse.json({ order, items, company, bankAccount, attachments: files });
  } catch (error) {
    console.error("Fetch order error:", error);
    return NextResponse.json({ error: "Failed to fetch order" }, { status: 500 });
  }
}

const orderUpdateSchema = z.object({
  startDate: z.string().optional(),
  expectedCompletionDate: z.string().optional().nullable(),
  agreedContractValue: z.coerce.number().min(0).optional(),
  advanceAgreed: z.coerce.number().min(0).optional(),
  clientPoReference: z.string().max(200).optional().nullable(),
  contractTerms: z.string().max(20000).optional().nullable(),
  bankAccountId: z.string().optional().nullable(),
  status: z.enum(["ACTIVE", "IN_PROGRESS", "COMPLETED", "ON_HOLD"]).optional(),
  assignedEngineerId: z.string().optional().nullable(),
});

export const PUT = handler<{ id: string }>({}, async ({ req, user, params }) => {
  const b = await parseBody(req, orderUpdateSchema);
  return db.transaction(async (tx) => {
    const [order] = await tx.select().from(orderConfirmations).where(eq(orderConfirmations.id, params.id));
    if (!order) throw notFound("Work Order");
    await tx
      .update(orderConfirmations)
      .set({
        startDate: b.startDate || undefined,
        expectedCompletionDate: b.expectedCompletionDate,
        agreedContractValue: b.agreedContractValue,
        advanceAgreed: b.advanceAgreed,
        clientPoReference: b.clientPoReference,
        contractTerms: b.contractTerms,
        bankAccountId: b.bankAccountId,
        status: b.status,
        assignedEngineerId: b.assignedEngineerId,
      })
      .where(eq(orderConfirmations.id, params.id));
    if (b.agreedContractValue !== undefined && b.agreedContractValue !== order.agreedContractValue) {
      await tx.insert(auditLogs).values({
        id: newId("aud"),
        userId: user.id,
        action: "EDIT_CONTRACT_VALUE",
        entityType: "order_confirmations",
        entityId: order.id,
        details: `${order.orderNumber}: ₹${order.agreedContractValue} → ₹${b.agreedContractValue}`,
      });
    }
    return { success: true };
  });
});

/** Deletes a work order and unlocks its quotation + enquiry so the pipeline stays consistent. */
export const DELETE = handler<{ id: string }>({ permission: "orders.delete" }, async ({ user, params }) => {
  let removedFiles: Awaited<ReturnType<typeof deleteAttachmentsFor>> = [];
  const result = await db.transaction(async (tx) => {
    const [order] = await tx.select().from(orderConfirmations).where(eq(orderConfirmations.id, params.id));
    if (!order) throw notFound("Work Order");

    const [invoice] = await tx
      .select({ invoiceNumber: salesInvoices.invoiceNumber })
      .from(salesInvoices)
      .where(eq(salesInvoices.orderConfirmationId, params.id));
    if (invoice) {
      throw badRequest(`Cannot delete order: Invoice ${invoice.invoiceNumber} is linked. Cancel or unlink the invoice first.`);
    }

    await tx.update(purchaseBills).set({ orderConfirmationId: null }).where(eq(purchaseBills.orderConfirmationId, params.id));
    removedFiles = await deleteAttachmentsFor(tx, "ORDER", [params.id]);
    await tx.delete(orderConfirmations).where(eq(orderConfirmations.id, params.id));
    await tx
      .update(quotations)
      .set({ status: "SENT_TO_CLIENT", updatedAt: nowIso() })
      .where(eq(quotations.id, order.quotationId));
    const [q] = await tx.select({ enquiryId: quotations.enquiryId }).from(quotations).where(eq(quotations.id, order.quotationId));
    await syncEnquiryStatus(tx, q?.enquiryId);
    await tx.insert(auditLogs).values({
      id: newId("aud"),
      userId: user.id,
      action: "DELETE_WORK_ORDER",
      entityType: "order_confirmations",
      entityId: order.id,
      details: `${order.orderNumber} deleted; quotation reopened`,
    });
    return { success: true, message: "Order deleted. The quotation is unlocked again." };
  });
  // Only remove stored files once the database change has committed
  await Promise.all(removedFiles.map(deleteStoredFile));
  return result;
});
