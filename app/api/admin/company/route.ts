import { handler } from "@/lib/server/api";
import { getBankAccount, getCompany } from "@/lib/server/company";

/** Read-only letterhead data (company profile + default bank) for any logged-in user. */
export const GET = handler({}, async () => {
  const [c, bank] = await Promise.all([getCompany(), getBankAccount(null)]);
  return {
    company: {
      companyName: c.companyName || "Kandhan Groups",
      address: c.address || null,
      phone: c.phone || null,
      email: c.email || null,
      gstin: c.gstin || null,
      pan: c.pan || null,
      defaultSacCode: c.defaultSacCode,
      defaultGstRate: c.defaultGstRate,
      defaultTerms: c.defaultTerms || null,
    },
    bank,
  };
});
