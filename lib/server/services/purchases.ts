import { z } from "zod";
import { and, eq, sql } from "drizzle-orm";
import { purchaseBills, vendors } from "@/lib/db/schema";
import { badRequest, notFound } from "@/lib/server/api";
import { getCompany } from "@/lib/server/company";
import { computeTax, resolveInterState } from "@/lib/tax";
import type { DbOrTx } from "@/lib/server/sequences";

export const billSchema = z.object({
  vendorId: z.string().min(1, "Vendor is required"),
  orderConfirmationId: z.string().optional().nullable(),
  vendorInvoiceNumber: z.string().trim().min(1, "Bill number is required").max(60),
  billDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Bill date is required"),
  category: z.string().trim().min(1, "Category is required").max(120),
  taxableValue: z.coerce.number().positive("Taxable value must be greater than 0").optional(),
  taxableAmount: z.coerce.number().positive().optional(),
  gstRate: z.coerce.number().min(0).max(28).optional(),
  isInterState: z.boolean().optional(),
  itcEligibility: z.enum(["ELIGIBLE", "INELIGIBLE", "BLOCKED"]).optional(),
});

export async function billTax(tx: DbOrTx, vendorId: string, taxable: number, gstRate: number | undefined, override: boolean | undefined) {
  const [vendor] = await tx.select({ gstin: vendors.gstin }).from(vendors).where(eq(vendors.id, vendorId));
  if (!vendor) throw notFound("Vendor");
  const company = await getCompany(tx);
  const interState = resolveInterState(company.gstin, vendor.gstin, override);
  return computeTax(taxable, gstRate ?? company.defaultGstRate, interState);
}

export async function assertNotDuplicate(tx: DbOrTx, vendorId: string, billNo: string, exceptId?: string) {
  const rows = await tx
    .select({ id: purchaseBills.id })
    .from(purchaseBills)
    .where(and(eq(purchaseBills.vendorId, vendorId), sql`lower(trim(${purchaseBills.vendorInvoiceNumber})) = lower(${billNo.trim()})`));
  if (rows.some((r) => r.id !== exceptId)) {
    throw badRequest(`Bill ${billNo} from this vendor is already entered. Duplicate bills would double-claim ITC.`);
  }
}
