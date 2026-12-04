import { handler } from "@/lib/server/api";
import { vendorBalances } from "@/lib/server/services/purchases";

export const GET = handler({}, async () => ({ vendors: await vendorBalances() }));
