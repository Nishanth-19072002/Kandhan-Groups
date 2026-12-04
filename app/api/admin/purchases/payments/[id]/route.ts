import { handler } from "@/lib/server/api";
import { deleteVendorPayment } from "@/lib/server/services/purchases";

export const DELETE = handler<{ id: string }>({ permission: "payments.write" }, async ({ user, params }) => deleteVendorPayment(user, params.id));
