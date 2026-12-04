import { handler } from "@/lib/server/api";
import { siteCostReport } from "@/lib/server/services/purchases";

/** Site costs and margin for one sales order (accounts only). */
export const GET = handler<{ orderId: string }>({}, async ({ params }) => siteCostReport(params.orderId));
