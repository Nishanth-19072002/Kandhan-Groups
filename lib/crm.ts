import { db } from "./db";
import type { Enquiry } from "./validation";
import { findOrCreateClient } from "./server/services/clients";
import { createEnquiry } from "./server/services/enquiries";

/** Website enquiry → (existing or new) client + numbered enquiry, atomically. */
export async function saveEnquiryToCRM(d: Enquiry) {
  try {
    const result = await db.transaction(async (tx) => {
      const client = await findOrCreateClient(tx, {
        name: d.name,
        phone: d.phone,
        email: d.email || null,
      });
      return createEnquiry(tx, {
        clientId: client.id,
        workType: d.workType,
        siteLocation: "Website",
        description: [`Website enquiry — ${d.workType}`, d.message?.trim()].filter(Boolean).join(". "),
      });
    });
    console.log(`[CRM] Website enquiry saved: ${result.enquiryNumber}`);
    return result.id;
  } catch (err) {
    console.error("[CRM Error] Failed to auto-save enquiry to database:", err);
    return null;
  }
}
