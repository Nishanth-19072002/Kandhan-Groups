import { handler, parseBody } from "@/lib/server/api";
import { reviewEntry, reviewSchema } from "@/lib/server/services/siteExpenses";

/** Accounts: VERIFY / UNVERIFY / REJECT (with reason) / RESTORE */
export const POST = handler<{ entryId: string }>({ permission: "siteExpenses.manage" }, async ({ req, user, params }) =>
  reviewEntry(user, params.entryId, await parseBody(req, reviewSchema))
);
