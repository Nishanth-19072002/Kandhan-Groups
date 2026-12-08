import { z } from "zod";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLogs, expenseSiteMembers, expenseSites, orderConfirmations, siteExpenseEntries, users } from "@/lib/db/schema";
import { ApiError, badRequest, newId, notFound, nowIso, type AuthUser } from "@/lib/server/api";
import { getCompany } from "@/lib/server/company";
import { deleteAttachmentsFor, deleteStoredFile } from "@/lib/server/services/attachments";
import { nextDocumentNumber, todayIST } from "@/lib/server/sequences";
import { can } from "@/lib/permissions";

/*
 * Site Expenses ledger. One row per money movement for one person on one site:
 *   ADVANCE    we give them cash            → their balance goes up
 *   EXPENSE    they spend it (with proof)   → their balance goes down
 *   SETTLEMENT we pay them back (overspent) → their balance goes up
 *   RETURN     they give unused cash back   → their balance goes down
 * Balance = advances + settlements − expenses − returns. Rejected entries never count.
 * + balance = cash still with them · − balance = they spent their own money, we owe them.
 */

const P = (r: number) => Math.round(Number(r || 0) * 100);
const R = (p: number) => p / 100;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date");
const optText = (max: number) => z.string().trim().max(max).optional().nullable();
const isFinance = (u: AuthUser) => can(u.role, "invoices.write");

/** SQL: signed amount of an entry for the person's balance (0 when rejected). */
const signed = sql`CASE WHEN e.status = 'REJECTED' THEN 0 WHEN e.entry_type IN ('ADVANCE', 'SETTLEMENT') THEN e.amount ELSE -e.amount END`;

async function audit(user: AuthUser, action: string, entityId: string, details: string) {
  await db.insert(auditLogs).values({ id: newId("aud"), userId: user.id, action, entityType: "site_expenses", entityId, details });
}

async function siteRow(id: string) {
  const [s] = await db.select().from(expenseSites).where(eq(expenseSites.id, id));
  if (!s) throw notFound("Site");
  return s;
}
async function isMember(siteId: string, userId: string) {
  const [m] = await db.select({ u: expenseSiteMembers.userId }).from(expenseSiteMembers).where(and(eq(expenseSiteMembers.siteId, siteId), eq(expenseSiteMembers.userId, userId)));
  return !!m;
}
/** Accounts see every site; others only sites they are assigned to. */
async function assertSiteAccess(user: AuthUser, siteId: string) {
  const s = await siteRow(siteId);
  if (!isFinance(user) && !(await isMember(siteId, user.id))) throw new ApiError(403, "You are not assigned to this site.");
  return s;
}

// ───────────────────────── people ─────────────────────────

/** Staff who can be assigned to a site (accounts only). */
export async function peopleOptions() {
  return db.select({ id: users.id, name: users.name, role: users.role }).from(users).where(eq(users.isActive, 1)).orderBy(asc(users.name));
}

// ───────────────────────── sites ─────────────────────────

export const siteSchema = z.object({
  name: z.string().trim().min(1, "Give the site a name").max(200),
  location: optText(300),
  orderConfirmationId: z.string().optional().nullable(),
  notes: optText(2000),
  memberIds: z.array(z.string()).max(50).default([]),
});

async function assertOrder(id?: string | null) {
  if (!id) return null;
  const [o] = await db.select({ id: orderConfirmations.id }).from(orderConfirmations).where(eq(orderConfirmations.id, id));
  if (!o) throw notFound("Sales Order");
  return o.id;
}

export async function createSite(user: AuthUser, input: z.infer<typeof siteSchema>) {
  const orderId = await assertOrder(input.orderConfirmationId);
  const company = await getCompany();
  return db.transaction(async (tx) => {
    const siteCode = await nextDocumentNumber(tx, "ST", { date: todayIST(), prefix: company.docPrefix });
    const id = newId("st");
    await tx.insert(expenseSites).values({ id, siteCode, name: input.name, location: input.location || null, orderConfirmationId: orderId, notes: input.notes || null, createdByUserId: user.id });
    const members = [...new Set(input.memberIds)];
    if (members.length) await tx.insert(expenseSiteMembers).values(members.map((u) => ({ siteId: id, userId: u })));
    await tx.insert(auditLogs).values({ id: newId("aud"), userId: user.id, action: "CREATE_SITE", entityType: "site_expenses", entityId: id, details: `${siteCode} ${input.name}` });
    return { success: true, siteId: id, siteCode };
  });
}

/** Edit name / location / linked order / people. A person who already has entries stays on the site. */
export async function updateSite(user: AuthUser, id: string, input: z.infer<typeof siteSchema>) {
  const s = await siteRow(id);
  const orderId = await assertOrder(input.orderConfirmationId);
  const wanted = new Set(input.memberIds);
  const current = (await db.select({ u: expenseSiteMembers.userId }).from(expenseSiteMembers).where(eq(expenseSiteMembers.siteId, id))).map((r) => r.u);
  const removing = current.filter((u) => !wanted.has(u));
  if (removing.length) {
    const [used] = await db.all<{ n: number }>(sql`SELECT count(*) n FROM site_expense_entries WHERE site_id = ${id} AND user_id IN (${sql.join(removing.map((u) => sql`${u}`), sql`, `)})`);
    if (Number(used?.n) > 0) throw badRequest("Someone you removed already has entries on this site — they must stay so their wallet still adds up.");
  }
  await db.transaction(async (tx) => {
    await tx.update(expenseSites).set({ name: input.name, location: input.location || null, orderConfirmationId: orderId, notes: input.notes || null }).where(eq(expenseSites.id, id));
    if (removing.length) await tx.delete(expenseSiteMembers).where(and(eq(expenseSiteMembers.siteId, id), inArray(expenseSiteMembers.userId, removing)));
    const adding = [...wanted].filter((u) => !current.includes(u));
    if (adding.length) await tx.insert(expenseSiteMembers).values(adding.map((u) => ({ siteId: id, userId: u })));
  });
  await audit(user, "EDIT_SITE", id, `${s.siteCode} ${input.name}`);
  return { success: true };
}

export async function setSiteStatus(user: AuthUser, id: string, status: "ACTIVE" | "CLOSED") {
  const s = await siteRow(id);
  await db.update(expenseSites).set({ status, closedAt: status === "CLOSED" ? nowIso() : null }).where(eq(expenseSites.id, id));
  await audit(user, status === "CLOSED" ? "CLOSE_SITE" : "REOPEN_SITE", id, s.siteCode);
  return { success: true };
}

/** Sites with money totals. Accounts: every site. Others: their sites, with their own balance. */
export async function listSites(user: AuthUser) {
  const finance = isFinance(user);
  const rows = await db.all<Record<string, unknown>>(sql`
    SELECT s.id, s.site_code AS siteCode, s.name, s.location, s.status, s.created_at AS createdAt,
           s.order_confirmation_id AS orderId, o.order_number AS orderNumber,
           (SELECT count(*) FROM expense_site_members m WHERE m.site_id = s.id) AS memberCount,
           coalesce((SELECT sum(e.amount) FROM site_expense_entries e WHERE e.site_id = s.id AND e.status <> 'REJECTED' AND e.entry_type = 'ADVANCE'), 0) AS advanced,
           coalesce((SELECT sum(e.amount) FROM site_expense_entries e WHERE e.site_id = s.id AND e.status <> 'REJECTED' AND e.entry_type = 'EXPENSE'), 0) AS spent,
           coalesce((SELECT sum(e.amount) FROM site_expense_entries e WHERE e.site_id = s.id AND e.status <> 'REJECTED' AND e.entry_type = 'SETTLEMENT'), 0) AS settled,
           coalesce((SELECT sum(e.amount) FROM site_expense_entries e WHERE e.site_id = s.id AND e.status <> 'REJECTED' AND e.entry_type = 'RETURN'), 0) AS returned,
           coalesce((SELECT sum(b) FROM (SELECT sum(${signed}) b FROM site_expense_entries e WHERE e.site_id = s.id GROUP BY e.user_id) WHERE b > 0), 0) AS withPeople,
           coalesce((SELECT -sum(b) FROM (SELECT sum(${signed}) b FROM site_expense_entries e WHERE e.site_id = s.id GROUP BY e.user_id) WHERE b < 0), 0) AS owedToPeople,
           (SELECT count(*) FROM site_expense_entries e WHERE e.site_id = s.id AND e.entry_type = 'EXPENSE' AND e.status <> 'REJECTED' AND e.verified = 0) AS toVerify,
           coalesce((SELECT sum(${signed}) FROM site_expense_entries e WHERE e.site_id = s.id AND e.user_id = ${user.id}), 0) AS myBalance
      FROM expense_sites s
      LEFT JOIN order_confirmations o ON o.id = s.order_confirmation_id
     WHERE ${finance ? sql`1 = 1` : sql`EXISTS (SELECT 1 FROM expense_site_members m WHERE m.site_id = s.id AND m.user_id = ${user.id})`}
     ORDER BY CASE s.status WHEN 'ACTIVE' THEN 0 ELSE 1 END, s.created_at DESC`);
  return rows.map((r) => {
    const n = (k: string) => R(P(Number(r[k] || 0)));
    const base = { id: r.id, siteCode: r.siteCode, name: r.name, location: r.location, status: r.status, orderId: r.orderId, orderNumber: r.orderNumber, memberCount: Number(r.memberCount), myBalance: n("myBalance") };
    return finance
      ? { ...base, advanced: n("advanced"), spent: n("spent"), settled: n("settled"), returned: n("returned"), withPeople: n("withPeople"), owedToPeople: n("owedToPeople"), toVerify: Number(r.toVerify) }
      : base;
  });
}

/** One site: people with their wallets, the entries (accounts: all; others: their own), purchase costs if linked. */
export async function getSite(user: AuthUser, id: string) {
  const s = await assertSiteAccess(user, id);
  const finance = isFinance(user);
  const [order] = s.orderConfirmationId
    ? await db.select({ id: orderConfirmations.id, orderNumber: orderConfirmations.orderNumber }).from(orderConfirmations).where(eq(orderConfirmations.id, s.orderConfirmationId))
    : [];
  const members = await db.all<Record<string, unknown>>(sql`
    SELECT u.id AS userId, u.name, u.role,
           coalesce(sum(CASE WHEN e.status <> 'REJECTED' AND e.entry_type = 'ADVANCE' THEN e.amount END), 0) AS advanced,
           coalesce(sum(CASE WHEN e.status <> 'REJECTED' AND e.entry_type = 'EXPENSE' THEN e.amount END), 0) AS spent,
           coalesce(sum(CASE WHEN e.status <> 'REJECTED' AND e.entry_type = 'SETTLEMENT' THEN e.amount END), 0) AS settled,
           coalesce(sum(CASE WHEN e.status <> 'REJECTED' AND e.entry_type = 'RETURN' THEN e.amount END), 0) AS returned,
           coalesce(sum(CASE WHEN e.id IS NULL THEN 0 ELSE ${signed} END), 0) AS balance,
           count(CASE WHEN e.entry_type = 'EXPENSE' AND e.status <> 'REJECTED' AND e.verified = 0 THEN 1 END) AS toVerify
      FROM expense_site_members m
      JOIN users u ON u.id = m.user_id
      LEFT JOIN site_expense_entries e ON e.site_id = m.site_id AND e.user_id = m.user_id
     WHERE m.site_id = ${id} ${finance ? sql`` : sql`AND m.user_id = ${user.id}`}
     GROUP BY u.id ORDER BY u.name`);
  const entries = await db.all<Record<string, unknown>>(sql`
    SELECT e.id, e.voucher_number AS voucherNumber, e.user_id AS userId, u.name AS userName, e.entry_type AS entryType, e.amount,
           e.entry_date AS entryDate, e.description, e.category, e.payment_mode AS paymentMode, e.reference_number AS referenceNumber,
           e.status, e.verified, e.reject_reason AS rejectReason, e.created_at AS createdAt, cb.name AS enteredBy,
           (SELECT count(*) FROM attachments a WHERE a.entity_type = 'SITE_EXPENSE' AND a.entity_id = e.id) AS proofCount
      FROM site_expense_entries e
      JOIN users u ON u.id = e.user_id
      LEFT JOIN users cb ON cb.id = e.created_by_user_id
     WHERE e.site_id = ${id} ${finance ? sql`` : sql`AND e.user_id = ${user.id}`}
     ORDER BY e.entry_date ASC, e.created_at ASC`);
  // Running balance per person, then newest first for display
  const run = new Map<string, number>();
  const withRun = entries.map((e) => {
    const sign = e.status === "REJECTED" ? 0 : e.entryType === "ADVANCE" || e.entryType === "SETTLEMENT" ? 1 : -1;
    const b = (run.get(String(e.userId)) || 0) + sign * P(Number(e.amount));
    run.set(String(e.userId), b);
    return { ...e, amount: Number(e.amount), verified: Number(e.verified) === 1, proofCount: Number(e.proofCount), balanceAfter: R(b) };
  });
  const n = (r: Record<string, unknown>, k: string) => R(P(Number(r[k] || 0)));
  const people = members.map((m) => ({ userId: m.userId, name: m.name, role: m.role, advanced: n(m, "advanced"), spent: n(m, "spent"), settled: n(m, "settled"), returned: n(m, "returned"), balance: n(m, "balance"), toVerify: Number(m.toVerify) }));
  const sum = (k: "advanced" | "spent" | "settled" | "returned") => R(people.reduce((a, p) => a + P(p[k]), 0));

  // Linked sales order: purchase bills for the same site, so the total project spend is in one place
  let bills = { billed: 0, paid: 0, count: 0 };
  if (finance && s.orderConfirmationId) {
    const [b] = await db.all<{ billed: number; paid: number; n: number }>(sql`
      SELECT coalesce(sum(total_amount), 0) billed, coalesce(sum(amount_paid), 0) paid, count(*) n
        FROM purchase_bills WHERE order_confirmation_id = ${s.orderConfirmationId} AND status <> 'CANCELLED'`);
    bills = { billed: Number(b?.billed || 0), paid: Number(b?.paid || 0), count: Number(b?.n || 0) };
  }
  return {
    site: { ...s, orderNumber: order?.orderNumber || null },
    isFinance: finance,
    people,
    entries: withRun.reverse(),
    totals: finance
      ? {
          advanced: sum("advanced"),
          spent: sum("spent"),
          settled: sum("settled"),
          returned: sum("returned"),
          withPeople: R(people.filter((p) => p.balance > 0).reduce((a, p) => a + P(p.balance), 0)),
          owedToPeople: R(people.filter((p) => p.balance < 0).reduce((a, p) => a - P(p.balance), 0)),
          // Money out of the business for this site: cash given + paid back − cash returned (= spent + cash still with people)
          cashOut: R(P(sum("advanced")) + P(sum("settled")) - P(sum("returned"))),
          bills,
          projectSpend: R(P(sum("spent")) + P(bills.billed)),
        }
      : null,
  };
}

// ───────────────────────── entries ─────────────────────────

export const entrySchema = z.object({
  userId: z.string().min(1, "Choose the person"),
  entryType: z.enum(["ADVANCE", "EXPENSE", "SETTLEMENT", "RETURN"]),
  amount: z.coerce.number().positive("Enter the amount").max(100000000),
  entryDate: date.optional().nullable(),
  description: z.string().trim().min(1, "Write what it was for").max(2000),
  category: optText(80),
  paymentMode: z.enum(["CASH", "UPI", "NEFT_RTGS", "CHEQUE"]).optional().nullable(),
  referenceNumber: optText(120),
});

const LABEL: Record<string, string> = { ADVANCE: "Advance", EXPENSE: "Expense", SETTLEMENT: "Settlement", RETURN: "Return" };

export async function addEntry(user: AuthUser, siteId: string, input: z.infer<typeof entrySchema>) {
  const s = await assertSiteAccess(user, siteId);
  if (s.status !== "ACTIVE") throw badRequest("This site is closed. Reopen it to add entries.");
  if (!isFinance(user)) {
    if (input.entryType !== "EXPENSE") throw new ApiError(403, "Only accounts can record advances, settlements and returns.");
    if (input.userId !== user.id) throw new ApiError(403, "You can only add your own expenses.");
  }
  if (!(await isMember(siteId, input.userId))) throw badRequest("That person is not assigned to this site.");
  const company = await getCompany();
  const entryDate = input.entryDate || todayIST();
  return db.transaction(async (tx) => {
    const voucherNumber = await nextDocumentNumber(tx, "SE", { date: entryDate, prefix: company.docPrefix });
    const id = newId("se");
    await tx.insert(siteExpenseEntries).values({
      id,
      voucherNumber,
      siteId,
      userId: input.userId,
      entryType: input.entryType,
      amount: R(P(input.amount)),
      entryDate,
      description: input.description,
      category: input.category ? input.category.trim().toLowerCase() : null,
      paymentMode: input.entryType === "EXPENSE" ? null : input.paymentMode || "CASH",
      referenceNumber: input.referenceNumber || null,
      createdByUserId: user.id,
    });
    await tx.insert(auditLogs).values({ id: newId("aud"), userId: user.id, action: `SITE_${input.entryType}`, entityType: "site_expenses", entityId: id, details: `${voucherNumber} ${s.siteCode}: ${LABEL[input.entryType]} ₹${input.amount} — ${input.description}` });
    return { success: true, entryId: id, voucherNumber };
  });
}

export const entryEditSchema = entrySchema.omit({ userId: true, entryType: true });

/** Edit an entry: the person themself while it isn't verified; accounts any time. */
export async function updateEntry(user: AuthUser, entryId: string, input: z.infer<typeof entryEditSchema>) {
  const [e] = await db.select().from(siteExpenseEntries).where(eq(siteExpenseEntries.id, entryId));
  if (!e) throw notFound("Entry");
  const s = await assertSiteAccess(user, e.siteId);
  if (!isFinance(user) && (e.userId !== user.id || e.entryType !== "EXPENSE")) throw new ApiError(403, "You can only change your own expenses.");
  if (!isFinance(user) && e.verified) throw new ApiError(409, "This expense is already verified — ask accounts to change it.");
  if (s.status !== "ACTIVE") throw badRequest("This site is closed.");
  await db
    .update(siteExpenseEntries)
    .set({
      amount: R(P(input.amount)),
      entryDate: input.entryDate || e.entryDate,
      description: input.description,
      category: input.category ? input.category.trim().toLowerCase() : null,
      paymentMode: e.entryType === "EXPENSE" ? null : input.paymentMode || e.paymentMode,
      referenceNumber: input.referenceNumber || null,
    })
    .where(eq(siteExpenseEntries.id, entryId));
  await audit(user, "EDIT_SITE_ENTRY", entryId, `${e.voucherNumber}: ₹${e.amount} → ₹${input.amount}`);
  return { success: true };
}

/** Delete: the person's own unverified expense, or accounts (anything not verified). Proofs go too. */
export async function deleteEntry(user: AuthUser, entryId: string) {
  const [e] = await db.select().from(siteExpenseEntries).where(eq(siteExpenseEntries.id, entryId));
  if (!e) throw notFound("Entry");
  await assertSiteAccess(user, e.siteId);
  if (!isFinance(user) && (e.userId !== user.id || e.entryType !== "EXPENSE")) throw new ApiError(403, "You can only delete your own expenses.");
  if (e.verified) throw new ApiError(409, "A verified entry can't be deleted — reject it instead, or record a correcting entry.");
  let removed: Awaited<ReturnType<typeof deleteAttachmentsFor>> = [];
  await db.transaction(async (tx) => {
    removed = await deleteAttachmentsFor(tx, "SITE_EXPENSE", [entryId]);
    await tx.delete(siteExpenseEntries).where(eq(siteExpenseEntries.id, entryId));
    await tx.insert(auditLogs).values({ id: newId("aud"), userId: user.id, action: "DELETE_SITE_ENTRY", entityType: "site_expenses", entityId: entryId, details: `${e.voucherNumber} ${LABEL[e.entryType]} ₹${e.amount} — ${e.description}` });
  });
  await Promise.all(removed.map(deleteStoredFile));
  return { success: true };
}

export const reviewSchema = z.object({
  action: z.enum(["VERIFY", "UNVERIFY", "REJECT", "RESTORE"]),
  reason: optText(500),
});

/** Accounts: verify (checked against the proof), reject (doesn't count), or undo either. */
export async function reviewEntry(user: AuthUser, entryId: string, input: z.infer<typeof reviewSchema>) {
  const [e] = await db.select().from(siteExpenseEntries).where(eq(siteExpenseEntries.id, entryId));
  if (!e) throw notFound("Entry");
  const set =
    input.action === "VERIFY"
      ? { verified: true, verifiedByUserId: user.id, verifiedAt: nowIso(), status: "ACTIVE" as const, rejectReason: null }
      : input.action === "UNVERIFY"
        ? { verified: false, verifiedByUserId: null, verifiedAt: null }
        : input.action === "REJECT"
          ? { status: "REJECTED" as const, verified: false, rejectReason: input.reason || "Rejected" }
          : { status: "ACTIVE" as const, rejectReason: null };
  if (input.action === "REJECT" && !input.reason?.trim()) throw badRequest("Say why it is rejected — the person will see it.");
  await db.update(siteExpenseEntries).set(set).where(eq(siteExpenseEntries.id, entryId));
  await audit(user, `SITE_ENTRY_${input.action}`, entryId, `${e.voucherNumber}${input.reason ? ` — ${input.reason}` : ""}`);
  return { success: true };
}

/** Suggestions for "what for" (categories already used). */
export async function categoryOptions() {
  const rows = await db.all<{ category: string; n: number }>(sql`
    SELECT category, count(*) n FROM site_expense_entries WHERE category IS NOT NULL AND category <> '' GROUP BY category ORDER BY n DESC LIMIT 40`);
  return rows.map((r) => r.category);
}

/** Expense totals per sales order (for site cost on the sales order / project file). */
export async function siteExpenseCosts(orderIds: string[]) {
  if (!orderIds.length) return new Map<string, number>();
  const rows = await db.all<{ order_id: string; spent: number }>(sql`
    SELECT s.order_confirmation_id AS order_id, coalesce(sum(e.amount), 0) AS spent
      FROM site_expense_entries e JOIN expense_sites s ON s.id = e.site_id
     WHERE e.entry_type = 'EXPENSE' AND e.status <> 'REJECTED'
       AND s.order_confirmation_id IN (${sql.join(orderIds.map((i) => sql`${i}`), sql`, `)})
     GROUP BY s.order_confirmation_id`);
  return new Map(rows.map((r) => [r.order_id, R(P(r.spent))]));
}

