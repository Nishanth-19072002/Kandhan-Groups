import { handler, parseBody } from "@/lib/server/api";
import { quoteInputSchema, reviseQuotation } from "@/lib/server/services/quotations";

export const POST = handler<{ id: string }>({}, async ({ req, user, params }) => {
  const input = await parseBody(req, quoteInputSchema);
  return reviseQuotation(user, params.id, input);
});
