import { handler } from "@/lib/server/api";
import { categoryOptions } from "@/lib/server/services/siteExpenses";

export const GET = handler({}, async () => ({ categories: await categoryOptions() }));
