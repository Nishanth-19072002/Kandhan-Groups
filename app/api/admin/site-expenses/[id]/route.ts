import { z } from "zod";
import { handler, parseBody } from "@/lib/server/api";
import { getSite, setSiteStatus, siteSchema, updateSite } from "@/lib/server/services/siteExpenses";

type P = { id: string };
export const GET = handler<P>({}, async ({ user, params }) => getSite(user, params.id));
export const PUT = handler<P>({ permission: "siteExpenses.manage" }, async ({ req, user, params }) => updateSite(user, params.id, await parseBody(req, siteSchema)));
/** PATCH { status: "CLOSED" | "ACTIVE" } */
export const PATCH = handler<P>({ permission: "siteExpenses.manage" }, async ({ req, user, params }) => {
  const b = await parseBody(req, z.object({ status: z.enum(["ACTIVE", "CLOSED"]) }));
  return setSiteStatus(user, params.id, b.status);
});
