import { handler, parseBody } from "@/lib/server/api";
import { createTag, listTags, tagSchema } from "@/lib/server/services/contacts";

export const GET = handler({}, async () => ({ tags: await listTags() }));
export const POST = handler({}, async ({ req }) => createTag(await parseBody(req, tagSchema)));
