import { handler, parseBody } from "@/lib/server/api";
import { deleteEntry, entryEditSchema, updateEntry } from "@/lib/server/services/siteExpenses";

type P = { entryId: string };
export const PUT = handler<P>({}, async ({ req, user, params }) => updateEntry(user, params.entryId, await parseBody(req, entryEditSchema)));
export const DELETE = handler<P>({}, async ({ user, params }) => deleteEntry(user, params.entryId));
