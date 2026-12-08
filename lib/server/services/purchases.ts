import { z } from "zod";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  auditLogs,
  vendors,
  orderConfirmations,
  purchaseBillItems,
  purchaseBills,
  purchaseOrderItems,
  purchaseOrders,
  vendorPaymentAllocations,
  vendorPayments,
} from "@/lib/db/schema";
import { ApiError, badRequest, newId, notFound, nowIso, type AuthUser } from "@/lib/server/api";
import { getCompany } from "@/lib/server/company";
import { deleteAttachmentsFor, deleteStoredFile } from "@/lib/server/services/attachments";
import { assertGstMonthOpen } from "@/lib/server/services/invoices";
import { siteExpenseCosts } from "@/lib/server/services/siteExpenses";
import { nextDocumentNumber, type DbOrTx, type Tx } from "@/lib/server/sequences";
import { resolveInterState } from "@/lib/tax";
import { can } from "@/lib/permissions";

const num = z.coerce.number().finite();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date");
const optText = (max: number) => z.string().trim().max(max).optional().nullable();
const P = (r: number) => Math.round(Number(r || 0) * 100); // rupees → paise
const R = (p: number) => p / 100;

// ─────────────────────────── vendors (business contacts) ───────────────────────────

export const vendorSchema = z.object({
  firmName: optText(200),
  contactPerson: z.string().trim().min(1, "Name is required").max(200),
  phone: z.string().trim().min(6, "Phone is required").max(30),
  gstin: optText(15),
  city: optText(120),
  fullAddress: optText(1000),
  email: optText(200),
});

export async function createVendor(user: AuthUser, input: z.infer<typeof vendorSchema>) {
  const phone = input.phone.replace(/\s+/g, "");
  const [dup] = await db.select({ id: vendors.id, name: vendors.contactPerson, firm: vendors.firmName }).from(vendors).where(eq(vendors.phone, phone));
  if (dup) throw new ApiError(409, `This phone is already saved as ${dup.firm || dup.name}.`);
  const id = newId("ven");
  await db.insert(vendors).values({
    id,
    firmName: input.firmName || null,
    contactPerson: input.contactPerson,
    phone,
    gstin: input.gstin ? input.gstin.toUpperCase() : null,
    city: input.city || "",
    fullAddress: input.fullAddress || null,
    email: input.email || null,
  });
  await db.insert(auditLogs).values({ id: newId("aud"), userId: user.id, action: "CREATE_VENDOR", entityType: "vendors", entityId: id, details: `${input.firmName || input.contactPerson} (${phone})` });
  return { success: true, vendorId: id };
}

/** Edit a vendor. Bills already entered keep the name / GSTIN they were entered with. */
export async function updateVendor(user: AuthUser, id: string, input: z.infer<typeof vendorSchema>) {
  const phone = input.phone.replace(/s+/g, "");
  await vendorRow(db, id);
  const [dup] = await db
    .select({ id: vendors.id, name: vendors.contactPerson, firm: vendors.firmName })
    .from(vendors)
    .where(and(eq(vendors.phone, phone), ne(vendors.id, id)));
  if (dup) throw new ApiError(409, `This phone is already saved as ${dup.firm || dup.name}.`);
  await db
    .update(vendors)
    .set({
      firmName: input.firmName || null,
      contactPerson: input.contactPerson,
      phone,
      gstin: input.gstin ? input.gstin.toUpperCase() : null,
      city: input.city || "",
      fullAddress: input.fullAddress || null,
      email: input.email || null,
      updatedAt: nowIso(),
    })
    .where(eq(vendors.id, id));
  await db.insert(auditLogs).values({ id: newId("aud"), userId: user.id, action: "EDIT_VENDOR", entityType: "vendors", entityId: id, details: `${input.firmName || input.contactPerson} (${phone})` });
  return { success: true };
}

/** Delete a vendor — only if it has no bills, POs or payments (those are accounts / GST records). */
export async function deleteVendor(user: AuthUser, id: string) {
  const v = await vendorRow(db, id);
  const [used] = await db.all<{ n: number }>(sql`
    SELECT (SELECT count(*) FROM purchase_bills WHERE vendor_id = ${id})
         + (SELECT count(*) FROM vendor_payments WHERE vendor_id = ${id})
         + (SELECT count(*) FROM purchase_orders WHERE vendor_id = ${id}) AS n`);
  if (Number(used?.n) > 0) throw new ApiError(409, "This vendor has bills, POs or payments, so it can't be deleted.");
  await db.transaction(async (tx) => {
    await tx.delete(vendors).where(eq(vendors.id, id));
    await tx.insert(auditLogs).values({ id: newId("aud"), userId: user.id, action: "DELETE_VENDOR", entityType: "vendors", entityId: id, details: `${vendorName(v)} (${v.phone})` });
  });
  return { success: true };
}

/** Vendors for pickers: name, phone, GSTIN. */
export async function vendorOptions() {
  return db
    .select({ id: vendors.id, firmName: vendors.firmName, contactPerson: vendors.contactPerson, phone: vendors.phone, gstin: vendors.gstin, city: vendors.city, fullAddress: vendors.fullAddress, email: vendors.email })
    .from(vendors)
    .orderBy(asc(vendors.firmName), asc(vendors.contactPerson));
}

async function vendorRow(tx: DbOrTx, vendorId: string) {
  const [v] = await tx.select().from(vendors).where(eq(vendors.id, vendorId));
  if (!v) throw notFound("Vendor");
  return v;
}
const vendorName = (v: { firmName: string | null; contactPerson: string }) => v.firmName || v.contactPerson;

// ─────────────────────────── item lines + GST ───────────────────────────

export const purchaseLineSchema = z.object({
  description: z.string().trim().min(1, "Item description is required").max(2000),
  hsnSacCode: optText(10),
  unit: optText(30),
  quantity: num.positive("Quantity must be more than 0"),
  unitRate: num.min(0, "Rate cannot be negative"),
  gstRate: num.min(0).max(28).default(0),
});
type Line = z.infer<typeof purchaseLineSchema>;

/** Lines + taxes in paise. Each line carries its own GST % (cement, steel, sand differ). */
function computeLines(items: Line[], hasGst: boolean, interState: boolean) {
  if (!items.length) throw badRequest("Add at least one item.");
  let taxableP = 0;
  let taxP = 0;
  const lines = items.map((l, i) => {
    const amountP = Math.round(Number(l.quantity) * Number(l.unitRate) * 100);
    const rate = hasGst ? Number(l.gstRate || 0) : 0;
    taxableP += amountP;
    taxP += Math.round((amountP * rate) / 100);
    return {
      itemOrder: i,
      description: l.description.trim(),
      hsnSacCode: l.hsnSacCode?.trim() || null,
      unit: l.unit?.trim() || null,
      quantity: Number(l.quantity),
      unitRate: Math.round(Number(l.unitRate) * 100) / 100,
      gstRate: rate,
      amount: R(amountP),
    };
  });
  if (taxableP <= 0) throw badRequest("The total must be more than 0.");
  const igstP = interState ? taxP : 0;
  const cgstP = interState ? 0 : Math.floor(taxP / 2);
  const sgstP = interState ? 0 : taxP - cgstP;
  return { lines, taxableP, cgstP, sgstP, igstP, taxP };
}

// ─────────────────────────── settlement (advances, part payments) ───────────────────────────

/**
 * Recalculates which payment settles which bill for one vendor, then each bill's paid / balance / status.
 * A payment made against a chosen bill goes there first; everything else settles the oldest bills first.
 * Whatever is left over is the vendor's advance. Called after every bill / payment change.
 */
export async function reallocateVendor(tx: Tx, vendorId: string) {
  const bills = await tx
    .select({ id: purchaseBills.id, total: purchaseBills.totalAmount })
    .from(purchaseBills)
    .where(and(eq(purchaseBills.vendorId, vendorId), ne(purchaseBills.status, "CANCELLED")))
    .orderBy(asc(purchaseBills.billDate), asc(purchaseBills.createdAt));
  const pays = await tx
    .select({ id: vendorPayments.id, amount: vendorPayments.amount, tds: vendorPayments.tdsAmount, billId: vendorPayments.purchaseBillId })
    .from(vendorPayments)
    .where(eq(vendorPayments.vendorId, vendorId))
    .orderBy(asc(vendorPayments.paymentDate), asc(vendorPayments.createdAt));

  const due = new Map(bills.map((b) => [b.id, P(b.total)]));
  const left = new Map(pays.map((p) => [p.id, P(p.amount) + P(p.tds)]));
  const alloc: { paymentId: string; billId: string; p: number }[] = [];
  const give = (paymentId: string, billId: string) => {
    const a = Math.min(left.get(paymentId) || 0, due.get(billId) || 0);
    if (a <= 0) return;
    alloc.push({ paymentId, billId, p: a });
    left.set(paymentId, (left.get(paymentId) || 0) - a);
    due.set(billId, (due.get(billId) || 0) - a);
  };
  for (const p of pays) if (p.billId && due.has(p.billId)) give(p.id, p.billId);
  for (const p of pays) for (const b of bills) if ((left.get(p.id) || 0) > 0) give(p.id, b.id);

  if (pays.length) {
    await tx.delete(vendorPaymentAllocations).where(inArray(vendorPaymentAllocations.vendorPaymentId, pays.map((p) => p.id)));
  }
  if (alloc.length) {
    await tx.insert(vendorPaymentAllocations).values(alloc.map((a) => ({ id: newId("vpa"), vendorPaymentId: a.paymentId, purchaseBillId: a.billId, amount: R(a.p) })));
  }
  for (const b of bills) {
    const balP = Math.max(0, due.get(b.id) || 0);
    const paidP = P(b.total) - balP;
    await tx
      .update(purchaseBills)
      .set({ amountPaid: R(paidP), balanceAmount: R(balP), paymentStatus: balP <= 0 ? "PAID" : paidP > 0 ? "PARTIAL" : "UNPAID" })
      .where(eq(purchaseBills.id, b.id));
  }
  // Cancelled bills carry nothing
  await tx
    .update(purchaseBills)
    .set({ amountPaid: 0, balanceAmount: 0, paymentStatus: "UNPAID" })
    .where(and(eq(purchaseBills.vendorId, vendorId), eq(purchaseBills.status, "CANCELLED")));
}

async function audit(tx: Tx, user: AuthUser, action: string, entityType: string, entityId: string, details: string) {
  await tx.insert(auditLogs).values({ id: newId("aud"), userId: user.id, action, entityType, entityId, details });
}

async function assertOrder(tx: Tx, orderId?: string | null) {
  if (!orderId) return null;
  const [o] = await tx.select({ id: orderConfirmations.id }).from(orderConfirmations).where(eq(orderConfirmations.id, orderId));
  if (!o) throw notFound("Sales Order");
  return o.id;
}

// ─────────────────────────── purchase bills ───────────────────────────

export const billSchema = z.object({
  vendorId: z.string().min(1, "Choose the vendor"),
  vendorBillNo: optText(60),
  billDate: date,
  purchaseOrderId: z.string().optional().nullable(),
  orderConfirmationId: z.string().optional().nullable(),
  hasGst: z.boolean().default(true),
  itcEligible: z.boolean().default(true),
  items: z.array(purchaseLineSchema).min(1, "Add at least one item").max(200),
  roundOff: num.min(-100).max(100).optional(),
  notes: optText(2000),
});

async function billTotals(tx: Tx, input: z.infer<typeof billSchema>) {
  const [company, vendor] = await Promise.all([getCompany(tx), vendorRow(tx, input.vendorId)]);
  const inter = resolveInterState(company.gstin, vendor.gstin, false);
  const c = computeLines(input.items, input.hasGst, inter);
  const roundOffP = P(input.roundOff || 0);
  return { vendor, c, roundOffP, totalP: c.taxableP + c.taxP + roundOffP };
}

export async function createBill(user: AuthUser, input: z.infer<typeof billSchema>) {
  return db.transaction(async (tx) => {
    await assertGstMonthOpen(tx, input.billDate);
    const orderId = await assertOrder(tx, input.orderConfirmationId);
    const { vendor, c, roundOffP, totalP } = await billTotals(tx, input);
    if (input.purchaseOrderId) {
      const [po] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, input.purchaseOrderId));
      if (!po || po.vendorId !== input.vendorId) throw badRequest("That purchase order is for another vendor.");
    }
    const company = await getCompany(tx);
    const billNumber = await nextDocumentNumber(tx, "PB", { date: input.billDate, prefix: company.docPrefix });
    const id = newId("pb");
    await tx.insert(purchaseBills).values({
      id,
      billNumber,
      vendorId: input.vendorId,
      vendorBillNo: input.vendorBillNo || null,
      billDate: input.billDate,
      purchaseOrderId: input.purchaseOrderId || null,
      orderConfirmationId: orderId,
      hasGst: input.hasGst,
      itcEligible: input.hasGst && input.itcEligible,
      taxableValue: R(c.taxableP),
      cgstAmount: R(c.cgstP),
      sgstAmount: R(c.sgstP),
      igstAmount: R(c.igstP),
      roundOff: R(roundOffP),
      totalAmount: R(totalP),
      amountPaid: 0,
      balanceAmount: R(totalP),
      vendorName: vendorName(vendor),
      vendorGstin: vendor.gstin,
      notes: input.notes || null,
      status: "ENTERED",
      createdByUserId: user.id,
    });
    await tx.insert(purchaseBillItems).values(c.lines.map((l) => ({ id: newId("pbi"), purchaseBillId: id, ...l })));
    if (input.purchaseOrderId) await tx.update(purchaseOrders).set({ status: "BILLED" }).where(eq(purchaseOrders.id, input.purchaseOrderId));
    await reallocateVendor(tx, input.vendorId);
    await audit(tx, user, "CREATE_PURCHASE_BILL", "purchase_bills", id, `${billNumber} — ${vendorName(vendor)} bill ${input.vendorBillNo || "(no no.)"} ₹${R(totalP)}`);
    return { success: true, billId: id, billNumber, totalAmount: R(totalP) };
  }).catch(dupBill);
}

/** The same vendor bill number twice → a clear message (database rule uq_vendor_bill_no). */
function dupBill(err: unknown): never {
  const msg = String((err as { cause?: { message?: string } })?.cause?.message || (err as Error)?.message || "");
  if (msg.includes("UNIQUE constraint failed: purchase_bills.vendor_id")) throw new ApiError(409, "This vendor's bill number is already entered.");
  throw err;
}

export async function updateBill(user: AuthUser, id: string, input: z.infer<typeof billSchema>) {
  return db.transaction(async (tx) => {
    const [bill] = await tx.select().from(purchaseBills).where(eq(purchaseBills.id, id));
    if (!bill) throw notFound("Bill");
    if (bill.status === "CANCELLED") throw new ApiError(409, "A cancelled bill cannot be edited.");
    if (bill.status === "VERIFIED" && !can(user.role, "purchases.verify")) throw new ApiError(403, "This bill is verified — only accounts can change it.");
    if (input.vendorId !== bill.vendorId) throw badRequest("The vendor of a bill cannot be changed — cancel it and enter it again.");
    await assertGstMonthOpen(tx, bill.billDate);
    if (input.billDate !== bill.billDate) await assertGstMonthOpen(tx, input.billDate);
    const orderId = await assertOrder(tx, input.orderConfirmationId);
    const { c, roundOffP, totalP } = await billTotals(tx, input);
    await tx
      .update(purchaseBills)
      .set({
        vendorBillNo: input.vendorBillNo || null,
        billDate: input.billDate,
        orderConfirmationId: orderId,
        hasGst: input.hasGst,
        itcEligible: input.hasGst && input.itcEligible,
        taxableValue: R(c.taxableP),
        cgstAmount: R(c.cgstP),
        sgstAmount: R(c.sgstP),
        igstAmount: R(c.igstP),
        roundOff: R(roundOffP),
        totalAmount: R(totalP),
        notes: input.notes || null,
      })
      .where(eq(purchaseBills.id, id));
    await tx.delete(purchaseBillItems).where(eq(purchaseBillItems.purchaseBillId, id));
    await tx.insert(purchaseBillItems).values(c.lines.map((l) => ({ id: newId("pbi"), purchaseBillId: id, ...l })));
    await reallocateVendor(tx, bill.vendorId);
    await audit(tx, user, "EDIT_PURCHASE_BILL", "purchase_bills", id, `${bill.billNumber}: ₹${bill.totalAmount} → ₹${R(totalP)}`);
    return { success: true, billId: id };
  }).catch(dupBill);
}

export async function verifyBill(user: AuthUser, id: string) {
  return db.transaction(async (tx) => {
    const [bill] = await tx.select().from(purchaseBills).where(eq(purchaseBills.id, id));
    if (!bill) throw notFound("Bill");
    if (bill.status !== "ENTERED") throw badRequest(bill.status === "VERIFIED" ? "Already verified." : "A cancelled bill cannot be verified.");
    await assertGstMonthOpen(tx, bill.billDate);
    await tx.update(purchaseBills).set({ status: "VERIFIED", verifiedByUserId: user.id, verifiedAt: nowIso() }).where(eq(purchaseBills.id, id));
    await audit(tx, user, "VERIFY_PURCHASE_BILL", "purchase_bills", id, `${bill.billNumber} verified`);
    return { success: true };
  });
}

/** Bills are cancelled, never deleted (GST record). Money already paid against it becomes advance. */
export async function cancelBill(user: AuthUser, id: string, reason?: string | null) {
  return db.transaction(async (tx) => {
    const [bill] = await tx.select().from(purchaseBills).where(eq(purchaseBills.id, id));
    if (!bill) throw notFound("Bill");
    if (bill.status === "CANCELLED") return { success: true };
    await assertGstMonthOpen(tx, bill.billDate);
    await tx.update(purchaseBills).set({ status: "CANCELLED", cancelledAt: nowIso(), cancelReason: reason || "Cancelled" }).where(eq(purchaseBills.id, id));
    await reallocateVendor(tx, bill.vendorId);
    await audit(tx, user, "CANCEL_PURCHASE_BILL", "purchase_bills", id, `${bill.billNumber} cancelled. ${reason || ""}`.trim());
    return { success: true };
  });
}

export async function listBills() {
  return db
    .select({
      id: purchaseBills.id,
      billNumber: purchaseBills.billNumber,
      vendorId: purchaseBills.vendorId,
      vendorName: purchaseBills.vendorName,
      vendorBillNo: purchaseBills.vendorBillNo,
      billDate: purchaseBills.billDate,
      hasGst: purchaseBills.hasGst,
      taxableValue: purchaseBills.taxableValue,
      totalAmount: purchaseBills.totalAmount,
      amountPaid: purchaseBills.amountPaid,
      balanceAmount: purchaseBills.balanceAmount,
      paymentStatus: purchaseBills.paymentStatus,
      status: purchaseBills.status,
      orderConfirmationId: purchaseBills.orderConfirmationId,
      orderNumber: orderConfirmations.orderNumber,
      purchaseOrderId: purchaseBills.purchaseOrderId,
      poNumber: purchaseOrders.poNumber,
      createdAt: purchaseBills.createdAt,
      photoCount: sql<number>`(SELECT count(*) FROM attachments a WHERE a.entity_type = 'PURCHASE_BILL' AND a.entity_id = ${purchaseBills.id})`,
    })
    .from(purchaseBills)
    .leftJoin(orderConfirmations, eq(orderConfirmations.id, purchaseBills.orderConfirmationId))
    .leftJoin(purchaseOrders, eq(purchaseOrders.id, purchaseBills.purchaseOrderId))
    .orderBy(desc(purchaseBills.billDate), desc(purchaseBills.createdAt));
}

export async function getBill(id: string) {
  const [bill] = await db.select().from(purchaseBills).where(eq(purchaseBills.id, id));
  if (!bill) throw notFound("Bill");
  const [items, vendor, allocations, order, po] = await Promise.all([
    db.select().from(purchaseBillItems).where(eq(purchaseBillItems.purchaseBillId, id)).orderBy(purchaseBillItems.itemOrder),
    db.select().from(vendors).where(eq(vendors.id, bill.vendorId)).then((r) => r[0] || null),
    db
      .select({ amount: vendorPaymentAllocations.amount, paymentId: vendorPayments.id, voucherNumber: vendorPayments.voucherNumber, paymentDate: vendorPayments.paymentDate, paymentMode: vendorPayments.paymentMode, referenceNumber: vendorPayments.referenceNumber })
      .from(vendorPaymentAllocations)
      .innerJoin(vendorPayments, eq(vendorPayments.id, vendorPaymentAllocations.vendorPaymentId))
      .where(eq(vendorPaymentAllocations.purchaseBillId, id))
      .orderBy(asc(vendorPayments.paymentDate)),
    bill.orderConfirmationId
      ? db.select({ id: orderConfirmations.id, orderNumber: orderConfirmations.orderNumber }).from(orderConfirmations).where(eq(orderConfirmations.id, bill.orderConfirmationId)).then((r) => r[0] || null)
      : null,
    bill.purchaseOrderId
      ? db.select({ id: purchaseOrders.id, poNumber: purchaseOrders.poNumber }).from(purchaseOrders).where(eq(purchaseOrders.id, bill.purchaseOrderId)).then((r) => r[0] || null)
      : null,
  ]);
  return { bill, items, vendor, allocations, order, po };
}

// ─────────────────────────── vendor payments ───────────────────────────

export const vendorPaymentSchema = z.object({
  vendorId: z.string().min(1, "Choose the vendor"),
  paymentDate: date,
  amount: num.min(0, "Amount cannot be negative"),
  tdsAmount: num.min(0).default(0),
  paymentMode: z.enum(["NEFT_RTGS", "UPI", "CHEQUE", "CASH"]).default("NEFT_RTGS"),
  referenceNumber: optText(200),
  notes: optText(2000),
  purchaseBillId: z.string().optional().nullable(),
  orderConfirmationId: z.string().optional().nullable(),
});

export async function recordVendorPayment(user: AuthUser, input: z.infer<typeof vendorPaymentSchema>) {
  return db.transaction(async (tx) => {
    if (P(input.amount) + P(input.tdsAmount) <= 0) throw badRequest("Enter the amount paid.");
    const vendor = await vendorRow(tx, input.vendorId);
    if (input.purchaseBillId) {
      const [b] = await tx.select().from(purchaseBills).where(eq(purchaseBills.id, input.purchaseBillId));
      if (!b || b.vendorId !== input.vendorId) throw badRequest("That bill is from another vendor.");
      if (b.status === "CANCELLED") throw badRequest("That bill is cancelled.");
    }
    const orderId = await assertOrder(tx, input.orderConfirmationId);
    const company = await getCompany(tx);
    const voucherNumber = await nextDocumentNumber(tx, "VP", { date: input.paymentDate, prefix: company.docPrefix });
    const id = newId("vp");
    await tx.insert(vendorPayments).values({
      id,
      voucherNumber,
      vendorId: input.vendorId,
      paymentDate: input.paymentDate,
      amount: R(P(input.amount)),
      tdsAmount: R(P(input.tdsAmount)),
      paymentMode: input.paymentMode,
      referenceNumber: input.referenceNumber || null,
      notes: input.notes || null,
      purchaseBillId: input.purchaseBillId || null,
      orderConfirmationId: orderId,
      createdByUserId: user.id,
    });
    await reallocateVendor(tx, input.vendorId);
    await audit(tx, user, "VENDOR_PAYMENT", "vendor_payments", id, `${voucherNumber} — ₹${input.amount}${input.tdsAmount ? ` + TDS ₹${input.tdsAmount}` : ""} to ${vendorName(vendor)}`);
    return { success: true, paymentId: id, voucherNumber };
  });
}

export async function deleteVendorPayment(user: AuthUser, id: string) {
  let removed: Awaited<ReturnType<typeof deleteAttachmentsFor>> = [];
  const result = await db.transaction(async (tx) => {
    const [p] = await tx.select().from(vendorPayments).where(eq(vendorPayments.id, id));
    if (!p) throw notFound("Payment");
    removed = await deleteAttachmentsFor(tx, "VENDOR_PAYMENT", [id]);
    await tx.delete(vendorPayments).where(eq(vendorPayments.id, id));
    await reallocateVendor(tx, p.vendorId);
    await audit(tx, user, "DELETE_VENDOR_PAYMENT", "vendor_payments", id, `${p.voucherNumber} ₹${p.amount} removed`);
    return { success: true };
  });
  await Promise.all(removed.map(deleteStoredFile));
  return result;
}

export async function listVendorPayments() {
  return db.all<Record<string, unknown>>(sql`
    SELECT p.id, p.voucher_number AS voucherNumber, p.vendor_id AS vendorId, p.payment_date AS paymentDate, p.amount, p.tds_amount AS tdsAmount,
           p.payment_mode AS paymentMode, p.reference_number AS referenceNumber, p.notes, p.purchase_bill_id AS purchaseBillId,
           coalesce(c.firm_name, c.contact_person) AS vendorName, o.order_number AS orderNumber,
           (SELECT group_concat(b.bill_number, ', ') FROM vendor_payment_allocations a JOIN purchase_bills b ON b.id = a.purchase_bill_id WHERE a.vendor_payment_id = p.id) AS settles,
           round(p.amount + p.tds_amount - coalesce((SELECT sum(a.amount) FROM vendor_payment_allocations a WHERE a.vendor_payment_id = p.id), 0), 2) AS advance,
           (SELECT count(*) FROM attachments f WHERE f.entity_type = 'VENDOR_PAYMENT' AND f.entity_id = p.id) AS proofCount
      FROM vendor_payments p
      JOIN vendors c ON c.id = p.vendor_id
      LEFT JOIN order_confirmations o ON o.id = p.order_confirmation_id
     ORDER BY p.payment_date DESC, p.created_at DESC`);
}

// ─────────────────────────── vendors: balances + statement ───────────────────────────

/** Every vendor (business contact) with billed, paid, balance due and advance — those with money owed first. */
export async function vendorBalances() {
  const rows = await db.all<Record<string, number | string | null>>(sql`
    SELECT c.id, coalesce(c.firm_name, c.contact_person) AS name, c.firm_name AS firmName, c.contact_person AS contactPerson, c.phone, c.gstin, c.city, c.full_address AS fullAddress, c.email,
           coalesce((SELECT sum(b.total_amount) FROM purchase_bills b WHERE b.vendor_id = c.id AND b.status <> 'CANCELLED'), 0) AS billed,
           coalesce((SELECT sum(b.balance_amount) FROM purchase_bills b WHERE b.vendor_id = c.id AND b.status <> 'CANCELLED'), 0) AS due,
           coalesce((SELECT sum(p.amount + p.tds_amount) FROM vendor_payments p WHERE p.vendor_id = c.id), 0) AS paid,
           (SELECT count(*) FROM purchase_bills b WHERE b.vendor_id = c.id AND b.status <> 'CANCELLED') AS billCount
      FROM vendors c
     ORDER BY due DESC, billCount DESC, name COLLATE NOCASE`);
  return rows.map((r) => {
    const billed = Number(r.billed), paid = Number(r.paid), due = Number(r.due);
    return { ...r, billed, paid, due, advance: Math.max(0, R(P(paid) - (P(billed) - P(due)))), billCount: Number(r.billCount) };
  });
}

/** One vendor: bills and payments in date order with a running balance (+ = we owe them). */
export async function vendorStatement(vendorId: string) {
  const vendor = await vendorRow(db, vendorId);
  const [bills, pays] = await Promise.all([
    db.select().from(purchaseBills).where(eq(purchaseBills.vendorId, vendorId)).orderBy(asc(purchaseBills.billDate), asc(purchaseBills.createdAt)),
    db.select().from(vendorPayments).where(eq(vendorPayments.vendorId, vendorId)).orderBy(asc(vendorPayments.paymentDate), asc(vendorPayments.createdAt)),
  ]);
  const entries = [
    ...bills.filter((b) => b.status !== "CANCELLED").map((b) => ({ date: b.billDate, kind: "BILL" as const, id: b.id, ref: b.billNumber, detail: `Bill ${b.vendorBillNo || ""}`.trim(), debit: b.totalAmount, credit: 0, status: b.paymentStatus })),
    ...pays.map((p) => ({ date: p.paymentDate, kind: "PAYMENT" as const, id: p.id, ref: p.voucherNumber, detail: `${p.paymentMode.replace("_", "/")}${p.referenceNumber ? ` ${p.referenceNumber}` : ""}${p.tdsAmount ? ` (incl. TDS ₹${p.tdsAmount})` : ""}`, debit: 0, credit: R(P(p.amount) + P(p.tdsAmount)), status: null })),
  ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === "BILL" ? -1 : 1));
  let runP = 0;
  const lines = entries.map((e) => {
    runP += P(e.debit) - P(e.credit);
    return { ...e, balance: R(runP) };
  });
  const billedP = bills.filter((b) => b.status !== "CANCELLED").reduce((a, b) => a + P(b.totalAmount), 0);
  const dueP = bills.filter((b) => b.status !== "CANCELLED").reduce((a, b) => a + P(b.balanceAmount), 0);
  const paidP = pays.reduce((a, p) => a + P(p.amount) + P(p.tdsAmount), 0);
  const tdsP = pays.reduce((a, p) => a + P(p.tdsAmount), 0);
  return {
    vendor,
    lines,
    totals: { billed: R(billedP), paid: R(paidP), tds: R(tdsP), due: R(dueP), advance: R(Math.max(0, paidP - (billedP - dueP))) },
    openBills: bills.filter((b) => b.status !== "CANCELLED" && b.balanceAmount > 0).map((b) => ({ id: b.id, billNumber: b.billNumber, vendorBillNo: b.vendorBillNo, billDate: b.billDate, totalAmount: b.totalAmount, balanceAmount: b.balanceAmount })),
  };
}

// ─────────────────────────── purchase orders (optional) ───────────────────────────

export const poSchema = z.object({
  vendorId: z.string().min(1, "Choose the vendor"),
  poDate: date,
  orderConfirmationId: z.string().optional().nullable(),
  deliveryAddress: optText(1000),
  terms: optText(5000),
  items: z.array(purchaseLineSchema).min(1, "Add at least one item").max(200),
});

async function poTotals(tx: Tx, input: z.infer<typeof poSchema>) {
  const [company, vendor] = await Promise.all([getCompany(tx), vendorRow(tx, input.vendorId)]);
  const inter = resolveInterState(company.gstin, vendor.gstin, false);
  const hasGst = input.items.some((i) => Number(i.gstRate) > 0);
  return { company, vendor, c: computeLines(input.items, hasGst, inter) };
}

export async function createPO(user: AuthUser, input: z.infer<typeof poSchema>) {
  return db.transaction(async (tx) => {
    const orderId = await assertOrder(tx, input.orderConfirmationId);
    const { company, vendor, c } = await poTotals(tx, input);
    const poNumber = await nextDocumentNumber(tx, "PO", { date: input.poDate, prefix: company.docPrefix });
    const id = newId("po");
    await tx.insert(purchaseOrders).values({
      id,
      poNumber,
      vendorId: input.vendorId,
      orderConfirmationId: orderId,
      poDate: input.poDate,
      deliveryAddress: input.deliveryAddress || null,
      terms: input.terms || null,
      taxableValue: R(c.taxableP),
      cgstAmount: R(c.cgstP),
      sgstAmount: R(c.sgstP),
      igstAmount: R(c.igstP),
      totalAmount: R(c.taxableP + c.taxP),
      vendorName: vendorName(vendor),
      vendorGstin: vendor.gstin,
      status: "OPEN",
      createdByUserId: user.id,
    });
    await tx.insert(purchaseOrderItems).values(c.lines.map((l) => ({ id: newId("poi"), purchaseOrderId: id, ...l })));
    await audit(tx, user, "CREATE_PURCHASE_ORDER", "purchase_orders", id, `${poNumber} — ${vendorName(vendor)} ₹${R(c.taxableP + c.taxP)}`);
    return { success: true, poId: id, poNumber };
  });
}

export async function updatePO(user: AuthUser, id: string, input: z.infer<typeof poSchema>) {
  return db.transaction(async (tx) => {
    const [po] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, id));
    if (!po) throw notFound("Purchase order");
    if (po.status !== "OPEN") throw new ApiError(409, po.status === "BILLED" ? "This PO is already billed." : "This PO is cancelled.");
    if (input.vendorId !== po.vendorId) throw badRequest("The vendor of a PO cannot be changed — cancel it and make a new one.");
    const orderId = await assertOrder(tx, input.orderConfirmationId);
    const { c } = await poTotals(tx, input);
    await tx
      .update(purchaseOrders)
      .set({
        poDate: input.poDate,
        orderConfirmationId: orderId,
        deliveryAddress: input.deliveryAddress || null,
        terms: input.terms || null,
        taxableValue: R(c.taxableP),
        cgstAmount: R(c.cgstP),
        sgstAmount: R(c.sgstP),
        igstAmount: R(c.igstP),
        totalAmount: R(c.taxableP + c.taxP),
      })
      .where(eq(purchaseOrders.id, id));
    await tx.delete(purchaseOrderItems).where(eq(purchaseOrderItems.purchaseOrderId, id));
    await tx.insert(purchaseOrderItems).values(c.lines.map((l) => ({ id: newId("poi"), purchaseOrderId: id, ...l })));
    await audit(tx, user, "EDIT_PURCHASE_ORDER", "purchase_orders", id, `${po.poNumber} edited`);
    return { success: true, poId: id };
  });
}

export async function cancelPO(user: AuthUser, id: string) {
  return db.transaction(async (tx) => {
    const [po] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, id));
    if (!po) throw notFound("Purchase order");
    const [bill] = await tx.select({ n: purchaseBills.billNumber }).from(purchaseBills).where(and(eq(purchaseBills.purchaseOrderId, id), ne(purchaseBills.status, "CANCELLED")));
    if (bill) throw badRequest(`Bill ${bill.n} is made from this PO — cancel that bill first.`);
    await tx.update(purchaseOrders).set({ status: "CANCELLED" }).where(eq(purchaseOrders.id, id));
    await audit(tx, user, "CANCEL_PURCHASE_ORDER", "purchase_orders", id, `${po.poNumber} cancelled`);
    return { success: true };
  });
}

export async function listPOs() {
  return db
    .select({
      id: purchaseOrders.id,
      poNumber: purchaseOrders.poNumber,
      vendorId: purchaseOrders.vendorId,
      vendorName: purchaseOrders.vendorName,
      poDate: purchaseOrders.poDate,
      totalAmount: purchaseOrders.totalAmount,
      status: purchaseOrders.status,
      orderNumber: orderConfirmations.orderNumber,
      orderConfirmationId: purchaseOrders.orderConfirmationId,
      billId: sql<string | null>`(SELECT b.id FROM purchase_bills b WHERE b.purchase_order_id = ${purchaseOrders.id} AND b.status <> 'CANCELLED' LIMIT 1)`,
      billNumber: sql<string | null>`(SELECT b.bill_number FROM purchase_bills b WHERE b.purchase_order_id = ${purchaseOrders.id} AND b.status <> 'CANCELLED' LIMIT 1)`,
    })
    .from(purchaseOrders)
    .leftJoin(orderConfirmations, eq(orderConfirmations.id, purchaseOrders.orderConfirmationId))
    .orderBy(desc(purchaseOrders.poDate), desc(purchaseOrders.createdAt));
}

export async function getPO(id: string) {
  const [po] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id));
  if (!po) throw notFound("Purchase order");
  const [items, vendor, order, company, bill] = await Promise.all([
    db.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.purchaseOrderId, id)).orderBy(purchaseOrderItems.itemOrder),
    db.select().from(vendors).where(eq(vendors.id, po.vendorId)).then((r) => r[0] || null),
    po.orderConfirmationId
      ? db.select({ id: orderConfirmations.id, orderNumber: orderConfirmations.orderNumber }).from(orderConfirmations).where(eq(orderConfirmations.id, po.orderConfirmationId)).then((r) => r[0] || null)
      : null,
    getCompany(),
    db.select({ id: purchaseBills.id, billNumber: purchaseBills.billNumber }).from(purchaseBills).where(and(eq(purchaseBills.purchaseOrderId, id), ne(purchaseBills.status, "CANCELLED"))).then((r) => r[0] || null),
  ]);
  return { po, items, vendor, order, company, bill };
}

// ─────────────────────────── per-site cost (sales order) ───────────────────────────

/**
 * Purchase cost of a site. GST that can be claimed back (ITC) is not a cost, so those bills count ex-GST;
 * bills without claimable GST count at their full amount.
 */
export async function siteCosts(orderIds: string[]) {
  if (!orderIds.length) return new Map<string, { cost: number; billed: number; paid: number; bills: number; siteExpenses: number }>();
  const rows = await db.all<{ order_id: string; cost: number; billed: number; paid: number; bills: number }>(sql`
    SELECT b.order_confirmation_id AS order_id,
           round(sum(CASE WHEN b.has_gst = 1 AND b.itc_eligible = 1 AND b.vendor_gstin IS NOT NULL THEN b.taxable_value ELSE b.total_amount END), 2) AS cost,
           round(sum(b.total_amount), 2) AS billed,
           round(sum(b.amount_paid), 2) AS paid,
           count(*) AS bills
      FROM purchase_bills b
     WHERE b.status <> 'CANCELLED' AND b.order_confirmation_id IN (${sql.join(orderIds.map((i) => sql`${i}`), sql`, `)})
     GROUP BY b.order_confirmation_id`);
  const map = new Map(rows.map((r) => [r.order_id, { cost: Number(r.cost), billed: Number(r.billed), paid: Number(r.paid), bills: Number(r.bills), siteExpenses: 0 }]));
  // Site Expenses recorded on sites linked to these orders are site cost too
  const exp = await siteExpenseCosts(orderIds);
  for (const [orderId, spent] of exp) {
    const c = map.get(orderId) || { cost: 0, billed: 0, paid: 0, bills: 0, siteExpenses: 0 };
    map.set(orderId, { ...c, cost: R(P(c.cost) + P(spent)), siteExpenses: spent });
  }
  return map;
}

// ─────────────────────────── GST input credit ───────────────────────────

/**
 * Input Tax Credit for a month (by bill date): verified bills with GST, marked ITC-eligible, from a vendor with a GSTIN.
 * Also how many GST bills in the month are still waiting to be verified (they are not counted yet).
 */
export async function itcBills(startDate: string, endDate: string) {
  const rows = await db
    .select({
      id: purchaseBills.id,
      billNumber: purchaseBills.billNumber,
      vendorBillNo: purchaseBills.vendorBillNo,
      billDate: purchaseBills.billDate,
      vendorName: purchaseBills.vendorName,
      vendorGstin: purchaseBills.vendorGstin,
      taxableValue: purchaseBills.taxableValue,
      cgstAmount: purchaseBills.cgstAmount,
      sgstAmount: purchaseBills.sgstAmount,
      igstAmount: purchaseBills.igstAmount,
      totalAmount: purchaseBills.totalAmount,
      status: purchaseBills.status,
      itcEligible: purchaseBills.itcEligible,
    })
    .from(purchaseBills)
    .where(
      sql`${purchaseBills.billDate} >= ${startDate} AND ${purchaseBills.billDate} <= ${endDate} AND ${purchaseBills.status} <> 'CANCELLED' AND ${purchaseBills.hasGst} = 1`
    )
    .orderBy(asc(purchaseBills.billDate));
  const eligible = rows.filter((r) => r.status === "VERIFIED" && r.itcEligible && r.vendorGstin);
  const pending = rows.filter((r) => r.status === "ENTERED").length;
  return { bills: rows, eligible, pending };
}

/** One site (sales order): value, invoiced, purchase cost, margin and its bills. */
export async function siteCostReport(orderId: string) {
  const [o] = await db.all<{ order_number: string; contract_taxable: number; invoiced_taxable: number }>(sql`
    SELECT o.order_number,
           round(r.subtotal - coalesce(r.discount_amount, 0), 2) AS contract_taxable,
           coalesce((SELECT sum(i.taxable_value) FROM sales_invoices i WHERE i.order_confirmation_id = o.id AND i.status = 'ACTIVE' AND i.invoice_type <> 'PROFORMA'), 0) AS invoiced_taxable
      FROM order_confirmations o JOIN quotation_revisions r ON r.id = o.confirmed_revision_id
     WHERE o.id = ${orderId}`);
  if (!o) throw notFound("Sales Order");
  const bills = await db
    .select({
      id: purchaseBills.id,
      billNumber: purchaseBills.billNumber,
      vendorName: purchaseBills.vendorName,
      billDate: purchaseBills.billDate,
      totalAmount: purchaseBills.totalAmount,
      balanceAmount: purchaseBills.balanceAmount,
      paymentStatus: purchaseBills.paymentStatus,
      status: purchaseBills.status,
    })
    .from(purchaseBills)
    .where(and(eq(purchaseBills.orderConfirmationId, orderId), ne(purchaseBills.status, "CANCELLED")))
    .orderBy(desc(purchaseBills.billDate));
  const c = (await siteCosts([orderId])).get(orderId) || { cost: 0, billed: 0, paid: 0, bills: 0, siteExpenses: 0 };
  const contract = Number(o.contract_taxable);
  const invoiced = Number(o.invoiced_taxable);
  return {
    orderNumber: o.order_number,
    contractTaxable: contract,
    invoicedTaxable: invoiced,
    cost: c.cost,
    siteExpenses: c.siteExpenses,
    billed: c.billed,
    paidToVendors: c.paid,
    dueToVendors: R(P(c.billed) - P(c.paid)),
    expectedMargin: R(P(contract) - P(c.cost)),
    marginOnInvoiced: R(P(invoiced) - P(c.cost)),
    bills,
  };
}
