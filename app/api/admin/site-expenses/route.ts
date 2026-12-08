import { handler, parseBody } from "@/lib/server/api";
import { createSite, listSites, siteSchema } from "@/lib/server/services/siteExpenses";

/** Sites (accounts: all; others: the sites they are assigned to). */
export const GET = handler({}, async ({ user }) => ({ sites: await listSites(user) }));
export const POST = handler({ permission: "siteExpenses.manage" }, async ({ req, user }) => createSite(user, await parseBody(req, siteSchema)));
