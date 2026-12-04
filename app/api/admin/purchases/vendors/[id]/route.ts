import { handler, parseBody } from "@/lib/server/api";
import { deleteVendor, updateVendor, vendorSchema, vendorStatement } from "@/lib/server/services/purchases";

type P = { id: string };
export const GET = handler<P>({}, async ({ params }) => vendorStatement(params.id));
export const PUT = handler<P>({}, async ({ req, user, params }) => updateVendor(user, params.id, await parseBody(req, vendorSchema)));
export const DELETE = handler<P>({}, async ({ user, params }) => deleteVendor(user, params.id));
