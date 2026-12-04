import { handler, parseBody } from "@/lib/server/api";
import { deleteTag, renameTag, tagSchema } from "@/lib/server/services/contacts";

type P = { id: string };
export const PUT = handler<P>({}, async ({ req, params }) => renameTag(params.id, await parseBody(req, tagSchema)));
export const DELETE = handler<P>({}, async ({ params }) => deleteTag(params.id));
