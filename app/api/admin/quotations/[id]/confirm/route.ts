import { handler, parseBody } from "@/lib/server/api";
import { confirmQuotation, confirmSchema } from "@/lib/server/services/quotations";

// Only Super Admin / Accountant can confirm quotes and issue Sales Orders
export const POST = handler<{ id: string }>({ permission: "quotes.confirm" }, async ({ req, user, params }) => {
  const input = await parseBody(req, confirmSchema);
  return confirmQuotation(user, params.id, input);
});
