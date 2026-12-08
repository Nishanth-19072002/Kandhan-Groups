import { handler } from "@/lib/server/api";
import { peopleOptions } from "@/lib/server/services/siteExpenses";

export const GET = handler({ permission: "siteExpenses.manage" }, async () => ({ people: await peopleOptions() }));
