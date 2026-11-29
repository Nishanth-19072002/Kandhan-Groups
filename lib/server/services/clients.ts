import { z } from "zod";
import { eq } from "drizzle-orm";
import { clients, auditLogs } from "@/lib/db/schema";
import { canonicalPhone } from "@/lib/phone";
import { isValidGstin } from "@/lib/tax";
import { ApiError, badRequest, newId } from "@/lib/server/api";
import { getCompany } from "@/lib/server/company";
import { nextDocumentNumber, type DbOrTx } from "@/lib/server/sequences";

export const clientInputSchema = z.object({
  name: z.string().trim().min(2, "Client name is required").max(120),
  phone: z.string().trim().min(8, "Valid phone number is required").max(20),
  email: z.string().trim().email("Invalid email").max(120).optional().nullable().or(z.literal("")),
  companyName: z.string().trim().max(160).optional().nullable(),
  gstin: z.string().trim().max(15).optional().nullable(),
  billingAddress: z.string().trim().max(1000).optional().nullable(),
  siteAddress: z.string().trim().max(1000).optional().nullable(),
});
export type ClientInput = z.infer<typeof clientInputSchema>;

export function cleanGstin(gstin?: string | null) {
  const g = (gstin || "").trim().toUpperCase();
  if (!g) return null;
  if (!isValidGstin(g)) throw badRequest("GSTIN must be 15 characters starting with the 2-digit state code.");
  return g;
}

export async function findClientByPhone(tx: DbOrTx, phone: string) {
  const [c] = await tx.select().from(clients).where(eq(clients.phone, canonicalPhone(phone)));
  return c || null;
}

/** Creates a client with a KG/C/0001 code. Refuses a second client with the same phone. */
export async function createClient(tx: DbOrTx, input: ClientInput, userId?: string | null) {
  const phone = canonicalPhone(input.phone);
  const existing = await findClientByPhone(tx, phone);
  if (existing) {
    throw new ApiError(409, `A client with this phone already exists: ${existing.name} (${existing.clientCode || existing.id}).`);
  }
  const company = await getCompany(tx);
  const id = newId("cl");
  const clientCode = await nextDocumentNumber(tx, "C", { prefix: company.docPrefix });
  await tx.insert(clients).values({
    id,
    clientCode,
    name: input.name.trim(),
    phone,
    email: input.email ? input.email.trim().toLowerCase() : null,
    companyName: input.companyName?.trim() || null,
    gstin: cleanGstin(input.gstin),
    billingAddress: input.billingAddress || null,
    siteAddress: input.siteAddress || null,
  });
  await tx.insert(auditLogs).values({
    id: newId("aud"),
    userId: userId || null,
    action: "CREATE_CLIENT",
    entityType: "clients",
    entityId: id,
    details: `${clientCode} ${input.name} (${input.companyName || "Direct"}) - ${phone}`,
  });
  const [created] = await tx.select().from(clients).where(eq(clients.id, id));
  return created;
}

/** Returns the client with this phone, or creates one. Used by enquiry intake (website + admin). */
export async function findOrCreateClient(tx: DbOrTx, input: ClientInput, userId?: string | null) {
  return (await findClientByPhone(tx, input.phone)) || createClient(tx, input, userId);
}
