import { handler, parseBody } from "@/lib/server/api";
import { billSchema, createBill, listBills } from "@/lib/server/services/purchases";

export const GET = handler({}, async () => ({ bills: await listBills() }));
/** Anyone (incl. site engineers) can enter a bill; accounts verify it. */
export const POST = handler({}, async ({ req, user }) => createBill(user, await parseBody(req, billSchema)));
