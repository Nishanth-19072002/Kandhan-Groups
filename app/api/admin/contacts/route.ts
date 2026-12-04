import { handler, parseBody } from "@/lib/server/api";
import { contactSchema, createContact, listContacts } from "@/lib/server/services/contacts";

/** Search contacts: ?q=paint asian&tag=paint&inactive=1 */
export const GET = handler({}, async ({ req }) => {
  const sp = new URL(req.url).searchParams;
  return { contacts: await listContacts({ q: sp.get("q"), tag: sp.get("tag"), inactive: sp.get("inactive") === "1" }) };
});
export const POST = handler({}, async ({ req, user }) => createContact(user, await parseBody(req, contactSchema)));
