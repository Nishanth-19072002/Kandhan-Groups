import { handler } from "@/lib/server/api";
import { verifyBill } from "@/lib/server/services/purchases";

export const POST = handler<{ id: string }>({ permission: "purchases.verify" }, async ({ user, params }) => verifyBill(user, params.id));
