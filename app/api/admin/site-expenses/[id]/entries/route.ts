import { handler, parseBody } from "@/lib/server/api";
import { addEntry, entrySchema } from "@/lib/server/services/siteExpenses";

/** Add an advance / expense / settlement / return (the service checks who may add what). */
export const POST = handler<{ id: string }>({}, async ({ req, user, params }) => addEntry(user, params.id, await parseBody(req, entrySchema)));
