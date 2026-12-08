import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLogs, orderConfirmations } from "@/lib/db/schema";
import { badRequest, handler, newId, notFound, parseBody } from "@/lib/server/api";
import { todayIST } from "@/lib/server/sequences";

type P = { id: string };
const schema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable() });

/** Confirm a sales order (moves it to Confirmed Orders). */
export const POST = handler<P>({ permission: "quotes.confirm" }, async ({ req, user, params }) => {
  const b = await parseBody(req, schema).catch(() => ({ date: null }));
  const [o] = await db.select().from(orderConfirmations).where(eq(orderConfirmations.id, params.id));
  if (!o) throw notFound("Sales Order");
  if (o.orderConfirmedAt) throw badRequest(`${o.orderNumber} is already confirmed.`);
  const date = b.date || todayIST();
  await db.update(orderConfirmations).set({ orderConfirmedAt: date, orderConfirmedByUserId: user.id }).where(eq(orderConfirmations.id, params.id));
  await db.insert(auditLogs).values({ id: newId("aud"), userId: user.id, action: "CONFIRM_SALES_ORDER", entityType: "order_confirmations", entityId: o.id, details: `${o.orderNumber} confirmed on ${date}` });
  return { success: true, orderConfirmedAt: date };
});

/** Undo the confirmation (back to Sales Orders) — for a mistake. */
export const DELETE = handler<P>({ permission: "quotes.confirm" }, async ({ user, params }) => {
  const [o] = await db.select().from(orderConfirmations).where(eq(orderConfirmations.id, params.id));
  if (!o) throw notFound("Sales Order");
  if (!o.orderConfirmedAt) return { success: true };
  await db.update(orderConfirmations).set({ orderConfirmedAt: null, orderConfirmedByUserId: null }).where(eq(orderConfirmations.id, params.id));
  await db.insert(auditLogs).values({ id: newId("aud"), userId: user.id, action: "UNCONFIRM_SALES_ORDER", entityType: "order_confirmations", entityId: o.id, details: `${o.orderNumber} confirmation undone (was ${o.orderConfirmedAt})` });
  return { success: true };
});
