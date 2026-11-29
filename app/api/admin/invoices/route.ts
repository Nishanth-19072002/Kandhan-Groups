import { handler, parseBody } from "@/lib/server/api";
import { createInvoice, invoiceCreateSchema, listInvoices } from "@/lib/server/services/invoices";

export const GET = handler({}, async () => ({ invoices: await listInvoices() }));

export const POST = handler({ permission: "invoices.write" }, async ({ req, user }) =>
  createInvoice(user, await parseBody(req, invoiceCreateSchema))
);
