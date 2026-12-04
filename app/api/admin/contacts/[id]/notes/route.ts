import { badRequest, handler, parseBody } from "@/lib/server/api";
import { addNote, deleteNote, noteSchema } from "@/lib/server/services/contacts";

type P = { id: string };
export const POST = handler<P>({}, async ({ req, user, params }) => addNote(user, params.id, await parseBody(req, noteSchema)));
/** DELETE ?noteId=… */
export const DELETE = handler<P>({}, async ({ req, params }) => {
  const noteId = new URL(req.url).searchParams.get("noteId");
  if (!noteId) throw badRequest("noteId is required");
  return deleteNote(params.id, noteId);
});
