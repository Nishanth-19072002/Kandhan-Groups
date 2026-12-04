import { handler, parseBody } from "@/lib/server/api";
import { createPO, listPOs, poSchema } from "@/lib/server/services/purchases";

export const GET = handler({}, async () => ({ orders: await listPOs() }));
export const POST = handler({}, async ({ req, user }) => createPO(user, await parseBody(req, poSchema)));
