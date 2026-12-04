import { handler, parseBody } from "@/lib/server/api";
import { billSchema, cancelBill, getBill, updateBill } from "@/lib/server/services/purchases";

type P = { id: string };
export const GET = handler<P>({}, async ({ params }) => getBill(params.id));
export const PUT = handler<P>({}, async ({ req, user, params }) => updateBill(user, params.id, await parseBody(req, billSchema)));
/** Cancel (bills are never deleted — GST record). */
export const DELETE = handler<P>({ permission: "purchases.cancel" }, async ({ req, user, params }) =>
  cancelBill(user, params.id, new URL(req.url).searchParams.get("reason"))
);
