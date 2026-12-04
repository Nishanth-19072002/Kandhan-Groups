import { handler, parseBody } from "@/lib/server/api";
import { contactSchema, deleteContact, getContact, updateContact } from "@/lib/server/services/contacts";

type P = { id: string };
export const GET = handler<P>({}, async ({ params }) => getContact(params.id));
export const PUT = handler<P>({}, async ({ req, user, params }) => updateContact(user, params.id, await parseBody(req, contactSchema)));
export const DELETE = handler<P>({}, async ({ user, params }) => deleteContact(user, params.id));
