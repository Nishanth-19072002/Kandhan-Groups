import { handler, parseBody } from "@/lib/server/api";
import { createQuotation, listQuotations, quoteInputSchema } from "@/lib/server/services/quotations";

export const GET = handler({}, async () => ({ quotations: await listQuotations() }));

export const POST = handler({}, async ({ req, user }) => {
  const input = await parseBody(req, quoteInputSchema);
  return createQuotation(user, input);
});
