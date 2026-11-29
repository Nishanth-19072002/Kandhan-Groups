import { handler, parseBody, badRequest } from "@/lib/server/api";
import { deletePayment, getInvoice, paymentSchema, recordPayment } from "@/lib/server/services/invoices";

type P = { id: string };

export const GET = handler<P>({}, async ({ params }) => {
  const { payments } = await getInvoice(params.id);
  return { payments };
});

export const POST = handler<P>({ permission: "payments.write" }, async ({ req, user, params }) =>
  recordPayment(user, params.id, await parseBody(req, paymentSchema))
);

/** DELETE /api/admin/invoices/:id/payments?paymentId=... — undo a wrongly entered receipt. */
export const DELETE = handler<P>({ permission: "payments.write" }, async ({ req, user, params }) => {
  const paymentId = new URL(req.url).searchParams.get("paymentId");
  if (!paymentId) throw badRequest("paymentId is required");
  return deletePayment(user, params.id, paymentId);
});
