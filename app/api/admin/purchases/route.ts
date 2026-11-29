import { badRequest, handler, newId, parseBody } from "@/lib/server/api";
import { assertNotDuplicate, billSchema, billTax } from "@/lib/server/services/purchases";
import { can } from "@/lib/permissions";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { purchaseBills, vendors, orderConfirmations } from "@/lib/db/schema";
import { listAttachments } from "@/lib/server/services/attachments";
import { getAuthenticatedUser } from "@/lib/auth";
import { eq, desc } from "drizzle-orm";

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const list = await db
      .select({
        id: purchaseBills.id,
        vendorId: purchaseBills.vendorId,
        orderConfirmationId: purchaseBills.orderConfirmationId,
        vendorInvoiceNumber: purchaseBills.vendorInvoiceNumber,
        billDate: purchaseBills.billDate,
        category: purchaseBills.category,
        taxableValue: purchaseBills.taxableValue,
        cgstAmount: purchaseBills.cgstAmount,
        sgstAmount: purchaseBills.sgstAmount,
        igstAmount: purchaseBills.igstAmount,
        totalBillAmount: purchaseBills.totalBillAmount,
        itcEligibility: purchaseBills.itcEligibility,
        paymentStatus: purchaseBills.paymentStatus,
        verifiedByAccountant: purchaseBills.verifiedByAccountant,
        createdAt: purchaseBills.createdAt,
        vendorName: vendors.name,
        vendorGstin: vendors.gstin,
        vendorPhone: vendors.phone,
        orderNumber: orderConfirmations.orderNumber,
      })
      .from(purchaseBills)
      .innerJoin(vendors, eq(purchaseBills.vendorId, vendors.id))
      .leftJoin(orderConfirmations, eq(purchaseBills.orderConfirmationId, orderConfirmations.id))
      .orderBy(desc(purchaseBills.createdAt));

    // All bill files in ONE query (was one query per bill)
    const files = await listAttachments("PURCHASE_BILL", list.map((b) => b.id));
    const byBill = new Map<string, typeof files>();
    for (const f of files) byBill.set(f.entityId, [...(byBill.get(f.entityId) || []), f]);
    const billsWithAttachments = list.map((b) => ({ ...b, attachments: byBill.get(b.id) || [] }));

    return NextResponse.json({ purchases: billsWithAttachments });
  } catch (error) {
    console.error("Fetch purchases error:", error);
    return NextResponse.json({ error: "Failed to fetch purchases" }, { status: 500 });
  }
}



export const POST = handler({}, async ({ req, user }) => {
  const b = await parseBody(req, billSchema);
  const taxable = b.taxableValue ?? b.taxableAmount;
  if (!taxable) throw badRequest("Taxable value is required");

  return db.transaction(async (tx) => {
    await assertNotDuplicate(tx, b.vendorId, b.vendorInvoiceNumber);
    const tax = await billTax(tx, b.vendorId, taxable, b.gstRate, b.isInterState);
    const itcEligibility = b.itcEligibility || "ELIGIBLE";
    const billId = newId("pb");
    await tx.insert(purchaseBills).values({
      id: billId,
      vendorId: b.vendorId,
      orderConfirmationId: b.orderConfirmationId || null,
      vendorInvoiceNumber: b.vendorInvoiceNumber,
      billDate: b.billDate,
      category: b.category,
      taxableValue: tax.taxableValue,
      cgstAmount: tax.cgstAmount,
      sgstAmount: tax.sgstAmount,
      igstAmount: tax.igstAmount,
      totalBillAmount: tax.grandTotal,
      itcEligibility,
      paymentStatus: "UNPAID",
      verifiedByAccountant: can(user.role, "purchases.verify") ? 1 : 0,
      createdByUserId: user.id,
    });
    return {
      success: true,
      billId,
      totalBillAmount: tax.grandTotal,
      itcClaimable: itcEligibility === "ELIGIBLE" ? tax.totalTax : 0,
    };
  });
});
