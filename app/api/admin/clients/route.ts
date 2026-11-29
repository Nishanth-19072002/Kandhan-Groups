import { desc, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { clients } from "@/lib/db/schema";
import { handler, parseBody } from "@/lib/server/api";
import { clientInputSchema, createClient } from "@/lib/server/services/clients";

/** All clients with pipeline stats — 2 queries total (was 4+ per client). */
export const GET = handler({}, async () => {
  const [all, stats] = await Promise.all([
    db.select().from(clients).orderBy(desc(clients.createdAt)),
    db.all<{ client_id: string; enq: number; quotes: number; orders: number; pipeline: number }>(sql`
      SELECT c.id AS client_id,
        (SELECT count(*) FROM enquiries e WHERE e.client_id = c.id) AS enq,
        (SELECT count(*) FROM quotations q JOIN enquiries e ON e.id = q.enquiry_id WHERE e.client_id = c.id) AS quotes,
        (SELECT count(*) FROM order_confirmations o JOIN quotations q ON q.id = o.quotation_id JOIN enquiries e ON e.id = q.enquiry_id WHERE e.client_id = c.id) AS orders,
        (SELECT coalesce(sum(r.grand_total), 0) FROM quotations q
           JOIN quotation_revisions r ON r.quotation_id = q.id AND r.revision_number = q.current_revision
           JOIN enquiries e ON e.id = q.enquiry_id
          WHERE e.client_id = c.id) AS pipeline
      FROM clients c`),
  ]);
  const byId = new Map(stats.map((s) => [s.client_id, s]));
  return {
    clients: all.map((c) => {
      const s = byId.get(c.id);
      return {
        ...c,
        totalEnquiries: Number(s?.enq || 0),
        totalQuotations: Number(s?.quotes || 0),
        totalWorkOrders: Number(s?.orders || 0),
        totalPipelineValue: Number(s?.pipeline || 0),
      };
    }),
  };
});

export const POST = handler({}, async ({ req, user }) => {
  const input = await parseBody(req, clientInputSchema);
  const client = await db.transaction((tx) => createClient(tx, input, user.id));
  return { success: true, clientId: client.id, clientCode: client.clientCode };
});
