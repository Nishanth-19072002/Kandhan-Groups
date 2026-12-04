import { handler, parseBody } from "@/lib/server/api";
import { listVendorPayments, recordVendorPayment, vendorPaymentSchema } from "@/lib/server/services/purchases";

export const GET = handler({}, async () => ({ payments: await listVendorPayments() }));
export const POST = handler({ permission: "payments.write" }, async ({ req, user }) => recordVendorPayment(user, await parseBody(req, vendorPaymentSchema)));
