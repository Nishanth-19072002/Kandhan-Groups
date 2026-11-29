import { z } from "zod";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { quotations, quotationRevisions, quotationItems, clients, enquiries } from "@/lib/db/schema";
import { handler, notFound, parseBody } from "@/lib/server/api";
import { getBankAccount, getCompany } from "@/lib/server/company";
import { can } from "@/lib/permissions";
import { ApiError } from "@/lib/server/api";
import {
  deleteQuotation,
  quoteInputSchema,
  setQuotationStatus,
  updateQuotation,
} from "@/lib/server/services/quotations";

export const GET = handler<{ id: string }>({}, async ({ req, params }) => {
  const { id } = params;
  const revParam = new URL(req.url).searchParams.get("revision");

  // Independent reads in parallel (was 5 sequential round-trips)
  const [[quote], allRevisions, company] = await Promise.all([
    db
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
        gstin: clients.gstin,
        billingAddress: clients.billingAddress,
        siteAddress: clients.siteAddress,
        enquiryId: enquiries.id,
        enquiryNumber: enquiries.enquiryNumber,
        enquiryDetails: enquiries.description,
        clientCode: clients.clientCode,
        orderId: sql<string | null>`(SELECT o.id FROM order_confirmations o WHERE o.quotation_id = ${quotations.id})`,
        orderNumber: sql<string | null>`(SELECT o.order_number FROM order_confirmations o WHERE o.quotation_id = ${quotations.id})`,
        workType: enquiries.workType,
        siteLocation: enquiries.siteLocation,
      })
      .from(quotations)
      .innerJoin(enquiries, eq(quotations.enquiryId, enquiries.id))
      .innerJoin(clients, eq(enquiries.clientId, clients.id))
      .where(eq(quotations.id, id)),
    db
      .select()
      .from(quotationRevisions)
      .where(eq(quotationRevisions.quotationId, id))
      .orderBy(desc(quotationRevisions.revisionNumber)),
    getCompany(),
  ]);
  if (!quote) throw notFound("Quotation");

  const targetRev = revParam ? parseInt(revParam, 10) : quote.currentRevision;
  const activeRevision = allRevisions.find((r) => r.revisionNumber === targetRev) || allRevisions[0];

  const [items, bankAccount] = await Promise.all([
    activeRevision
      ? db
          .select()
          .from(quotationItems)
          .where(eq(quotationItems.revisionId, activeRevision.id))
          .orderBy(quotationItems.itemOrder)
      : Promise.resolve([]),
    getBankAccount(activeRevision?.bankAccountId),
  ]);

  return { quotation: quote, allRevisions, activeRevision, items, company, bankAccount };
});

export const PATCH = handler<{ id: string }>({}, async ({ req, user, params }) => {
  const { status } = await parseBody(req, z.object({ status: z.string() }));
  if (status === "CONFIRMED" && !can(user.role, "quotes.confirm")) {
    throw new ApiError(403, "Only Super Admin or Accountant can confirm quotations.");
  }
  return setQuotationStatus(user, params.id, status);
});

export const PUT = handler<{ id: string }>({}, async ({ req, user, params }) => {
  const input = await parseBody(req, quoteInputSchema);
  if (input.status === "CONFIRMED" && !can(user.role, "quotes.confirm")) {
    throw new ApiError(403, "Only Super Admin or Accountant can confirm quotations.");
  }
  return updateQuotation(user, params.id, input);
});

export const DELETE = handler<{ id: string }>({ permission: "quotes.delete" }, async ({ user, params }) =>
  deleteQuotation(user, params.id)
);
