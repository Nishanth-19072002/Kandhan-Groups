import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { companySettings, companyBankAccounts } from "@/lib/db/schema";
import { DEFAULT_GST_RATE, DEFAULT_SAC_CODE } from "@/lib/tax";
import type { DbOrTx } from "./sequences";

export async function getCompany(tx: DbOrTx = db) {
  const [c] = await tx.select().from(companySettings).where(eq(companySettings.id, "primary"));
  return {
    ...c,
    gstin: c?.gstin ?? null,
    defaultTerms: c?.defaultTerms ?? null,
    docPrefix: c?.docPrefix || "KG",
    defaultGstRate: c?.defaultGstRate ?? DEFAULT_GST_RATE,
    defaultSacCode: c?.defaultSacCode || DEFAULT_SAC_CODE,
  };
}

/** The chosen bank account, else the default one. Single query. */
export async function getBankAccount(bankAccountId?: string | null) {
  const banks = await db.select().from(companyBankAccounts);
  return banks.find((b) => b.id === bankAccountId) || banks.find((b) => b.isDefault) || banks[0] || null;
}
