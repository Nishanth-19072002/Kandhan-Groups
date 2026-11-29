import { handler, parseBody } from "@/lib/server/api";
import { cancelInvoice, getInvoice, invoiceUpdateSchema, updateInvoice } from "@/lib/server/services/invoices";

type P = { id: string };

export const GET = handler<P>({}, async ({ params }) => getInvoice(params.id));

export const PUT = handler<P>({ permission: "invoices.write" }, async ({ req, user, params }) =>
  updateInvoice(user, params.id, await parseBody(req, invoiceUpdateSchema))
);

/** Cancels a tax invoice (kept for GST records); an unpaid proforma is removed. */
export const DELETE = handler<P>({ permission: "invoices.cancel" }, async ({ req, user, params }) => {
  const reason = new URL(req.url).searchParams.get("reason");
  return cancelInvoice(user, params.id, reason);
});
