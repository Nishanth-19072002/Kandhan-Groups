import { ApiError, handler, notFound, parseBody } from "@/lib/server/api";
import { assertNotDuplicate, billSchema, billTax } from "@/lib/server/services/purchases";
import { can } from "@/lib/permissions";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { purchaseBills } from "@/lib/db/schema";
import { deleteAttachmentsFor, deleteStoredFile, listAttachments } from "@/lib/server/services/attachments";
import { getAuthenticatedUser } from "@/lib/auth";
import { eq } from "drizzle-orm";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  try {
    const [bill] = await db
      .select()
      .from(purchaseBills)
      .where(eq(purchaseBills.id, id));

    if (!bill) {
      return NextResponse.json({ error: "Purchase bill not found" }, { status: 404 });
    }

    const attachments = await listAttachments("PURCHASE_BILL", [id]);

    return NextResponse.json({ bill, attachments });
  } catch (error) {
    console.error("Fetch purchase bill error:", error);
    return NextResponse.json({ error: "Failed to fetch purchase bill" }, { status: 500 });
  }
}



export const PUT = handler<{ id: string }>({}, async ({ req, user, params }) => {
  const b = await parseBody(req, billSchema.partial());
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(purchaseBills).where(eq(purchaseBills.id, params.id));
    if (!existing) throw notFound("Purchase bill");
    const isFinance = can(user.role, "purchases.verify");
    if (existing.verifiedByAccountant && !isFinance) {
      throw new ApiError(403, "This bill is verified by accounts. Ask the accountant to change it.");
    }

    const vendorId = b.vendorId || existing.vendorId;
    const billNo = b.vendorInvoiceNumber || existing.vendorInvoiceNumber;
    await assertNotDuplicate(tx, vendorId, billNo, existing.id);

    const taxable = b.taxableValue ?? b.taxableAmount ?? existing.taxableValue;
    const tax = await billTax(tx, vendorId, taxable, b.gstRate, b.isInterState ?? existing.igstAmount > 0);

    await tx
      .update(purchaseBills)
      .set({
        vendorId,
        orderConfirmationId: b.orderConfirmationId !== undefined ? b.orderConfirmationId : existing.orderConfirmationId,
        vendorInvoiceNumber: billNo,
        billDate: b.billDate || existing.billDate,
        category: b.category || existing.category,
        taxableValue: tax.taxableValue,
        cgstAmount: tax.cgstAmount,
        sgstAmount: tax.sgstAmount,
        igstAmount: tax.igstAmount,
        totalBillAmount: tax.grandTotal,
        itcEligibility: b.itcEligibility || existing.itcEligibility,
        // An edit by site staff needs fresh verification
        verifiedByAccountant: isFinance ? existing.verifiedByAccountant : 0,
      })
      .where(eq(purchaseBills.id, params.id));
    return { success: true };
  });
});

export const DELETE = handler<{ id: string }>({ permission: "purchases.delete" }, async ({ params }) =>
  {
    const removed = await db.transaction(async (tx) => {
      const files = await deleteAttachmentsFor(tx, "PURCHASE_BILL", [params.id]);
      await tx.delete(purchaseBills).where(eq(purchaseBills.id, params.id));
      return files;
    });
    await Promise.all(removed.map(deleteStoredFile));
    return { success: true, message: "Purchase bill deleted successfully" };
  }
);
