import { handler, parseBody } from "@/lib/server/api";
import { cancelPO, getPO, poSchema, updatePO } from "@/lib/server/services/purchases";

type P = { id: string };
export const GET = handler<P>({}, async ({ params }) => getPO(params.id));
export const PUT = handler<P>({}, async ({ req, user, params }) => updatePO(user, params.id, await parseBody(req, poSchema)));
export const DELETE = handler<P>({}, async ({ user, params }) => cancelPO(user, params.id));
