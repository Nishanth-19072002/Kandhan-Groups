import { z } from "zod";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLogs, contactNotes, contactTags, networkContacts, tags } from "@/lib/db/schema";
import { ApiError, badRequest, newId, notFound, nowIso, type AuthUser } from "@/lib/server/api";
import { todayIST, type Tx } from "@/lib/server/sequences";

const optText = (max: number) => z.string().trim().max(max).optional().nullable();

export const contactSchema = z.object({
  firmName: optText(200),
  contactPerson: z.string().trim().max(200).optional().nullable(),
  phone: z.string().trim().min(6, "Phone is required").max(30),
  alternatePhone: optText(30),
  email: optText(200),
  city: optText(120),
  fullAddress: optText(1000),
  gstin: optText(15),
  isActive: z.boolean().optional(),
  tags: z.array(z.string().max(60)).max(40).default([]),
});

export const noteSchema = z.object({
  note: z.string().trim().min(1, "Write the note").max(4000),
  notedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
});

/** "  Asian  Paints " → "asian paints" — one spelling per tag. */
export const tagName = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase().slice(0, 60);

/** Replaces a contact's tags; tags that don't exist yet are created. */
async function setTags(tx: Tx, contactId: string, names: string[]) {
  const wanted = [...new Set(names.map(tagName).filter(Boolean))];
  await tx.delete(contactTags).where(eq(contactTags.contactId, contactId));
  if (!wanted.length) return;
  for (const n of wanted) await tx.run(sql`INSERT OR IGNORE INTO tags (id, name) VALUES (${newId("tag")}, ${n})`);
  const rows = await tx.select({ id: tags.id }).from(tags).where(inArray(tags.name, wanted));
  await tx.insert(contactTags).values(rows.map((r) => ({ contactId, tagId: r.id })));
}

const clean = (input: z.infer<typeof contactSchema>) => {
  const name = input.contactPerson?.trim() || input.firmName?.trim();
  if (!name) throw badRequest("Enter the person's name or the shop / firm name.");
  return {
    firmName: input.firmName?.trim() || null,
    contactPerson: name,
    phone: input.phone.replace(/\s+/g, ""),
    alternatePhone: input.alternatePhone?.replace(/\s+/g, "") || null,
    email: input.email || null,
    city: input.city?.trim() || "",
    fullAddress: input.fullAddress || null,
    gstin: input.gstin ? input.gstin.toUpperCase() : null,
  };
};

async function phoneTaken(phone: string, exceptId?: string) {
  const [dup] = await db
    .select({ id: networkContacts.id, name: networkContacts.contactPerson, firm: networkContacts.firmName })
    .from(networkContacts)
    .where(exceptId ? and(eq(networkContacts.phone, phone), ne(networkContacts.id, exceptId)) : eq(networkContacts.phone, phone));
  return dup || null;
}

export async function createContact(user: AuthUser, input: z.infer<typeof contactSchema>) {
  const c = clean(input);
  const dup = await phoneTaken(c.phone);
  if (dup) throw new ApiError(409, `This phone is already saved as ${dup.firm || dup.name} — open that contact and add the tags there.`);
  const id = newId("con");
  await db.transaction(async (tx) => {
    await tx.insert(networkContacts).values({ id, ...c, isActive: input.isActive ?? true });
    await setTags(tx, id, input.tags);
    await tx.insert(auditLogs).values({ id: newId("aud"), userId: user.id, action: "CREATE_CONTACT", entityType: "network_contacts", entityId: id, details: `${c.firmName || c.contactPerson} (${c.phone})` });
  });
  return { success: true, contactId: id };
}

export async function updateContact(user: AuthUser, id: string, input: z.infer<typeof contactSchema>) {
  const c = clean(input);
  const [existing] = await db.select({ id: networkContacts.id }).from(networkContacts).where(eq(networkContacts.id, id));
  if (!existing) throw notFound("Contact");
  const dup = await phoneTaken(c.phone, id);
  if (dup) throw new ApiError(409, `This phone is already saved as ${dup.firm || dup.name}.`);
  await db.transaction(async (tx) => {
    await tx.update(networkContacts).set({ ...c, ...(input.isActive !== undefined ? { isActive: input.isActive } : {}), updatedAt: nowIso() }).where(eq(networkContacts.id, id));
    await setTags(tx, id, input.tags);
    await tx.insert(auditLogs).values({ id: newId("aud"), userId: user.id, action: "EDIT_CONTACT", entityType: "network_contacts", entityId: id, details: `${c.firmName || c.contactPerson} (${c.phone})` });
  });
  return { success: true };
}

/** Deletes a contact with its tags and notes. */
export async function deleteContact(user: AuthUser, id: string) {
  const [c] = await db.select().from(networkContacts).where(eq(networkContacts.id, id));
  if (!c) throw notFound("Contact");
  await db.transaction(async (tx) => {
    await tx.delete(contactTags).where(eq(contactTags.contactId, id));
    await tx.delete(contactNotes).where(eq(contactNotes.contactId, id));
    await tx.delete(networkContacts).where(eq(networkContacts.id, id));
    await tx.insert(auditLogs).values({ id: newId("aud"), userId: user.id, action: "DELETE_CONTACT", entityType: "network_contacts", entityId: id, details: `${c.firmName || c.contactPerson} (${c.phone})` });
  });
  return { success: true };
}

/**
 * Search: every word must match somewhere — name, shop, phone, area, GSTIN, a tag or any note.
 * `tag` narrows to contacts carrying that tag. Inactive contacts only when asked.
 */
export async function listContacts(opts: { q?: string | null; tag?: string | null; inactive?: boolean }) {
  const words = (opts.q || "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  const conds = [sql`1 = 1`];
  if (!opts.inactive) conds.push(sql`coalesce(c.is_active, 1) = 1`);
  if (opts.tag) conds.push(sql`EXISTS (SELECT 1 FROM contact_tags ct JOIN tags t ON t.id = ct.tag_id WHERE ct.contact_id = c.id AND t.name = ${tagName(opts.tag)})`);
  for (const w of words) {
    const like = `%${w.replace(/[%_]/g, "")}%`;
    conds.push(sql`(
      lower(coalesce(c.contact_person, '') || ' ' || coalesce(c.firm_name, '') || ' ' || c.phone || ' ' || coalesce(c.alternate_phone, '') || ' ' || coalesce(c.city, '') || ' ' || coalesce(c.full_address, '') || ' ' || coalesce(c.gstin, '')) LIKE ${like}
      OR EXISTS (SELECT 1 FROM contact_tags ct JOIN tags t ON t.id = ct.tag_id WHERE ct.contact_id = c.id AND t.name LIKE ${like})
      OR EXISTS (SELECT 1 FROM contact_notes n WHERE n.contact_id = c.id AND lower(n.note) LIKE ${like})
    )`);
  }
  const rows = await db.all<Record<string, unknown>>(sql`
    SELECT c.id, c.firm_name AS firmName, c.contact_person AS contactPerson, c.phone, c.alternate_phone AS alternatePhone, c.email,
           c.city, c.full_address AS fullAddress, c.gstin, coalesce(c.is_active, 1) AS isActive, c.updated_at AS updatedAt,
           (SELECT group_concat(t.name, '|') FROM (SELECT t.name FROM contact_tags ct JOIN tags t ON t.id = ct.tag_id WHERE ct.contact_id = c.id ORDER BY t.name) t) AS tagList,
           (SELECT n.note FROM contact_notes n WHERE n.contact_id = c.id ORDER BY n.noted_on DESC, n.created_at DESC LIMIT 1) AS lastNote,
           (SELECT n.noted_on FROM contact_notes n WHERE n.contact_id = c.id ORDER BY n.noted_on DESC, n.created_at DESC LIMIT 1) AS lastNoteOn,
           (SELECT count(*) FROM contact_notes n WHERE n.contact_id = c.id) AS noteCount
      FROM network_contacts c
     WHERE ${sql.join(conds, sql` AND `)}
     ORDER BY coalesce(lastNoteOn, substr(c.updated_at, 1, 10), '') DESC, lower(coalesce(c.firm_name, c.contact_person))
     LIMIT 500`);
  return rows.map(({ tagList, ...r }) => ({
    ...r,
    isActive: Number(r.isActive) === 1,
    noteCount: Number(r.noteCount),
    tags: tagList ? String(tagList).split("|") : [],
  }));
}

/** All tags (created ones too, even before anyone uses them), most used first. */
export async function listTags() {
  const rows = await db.all<{ id: string; name: string; count: number }>(sql`
    SELECT t.id, t.name,
           (SELECT count(*) FROM contact_tags ct JOIN network_contacts c ON c.id = ct.contact_id
             WHERE ct.tag_id = t.id AND coalesce(c.is_active, 1) = 1) AS count
      FROM tags t ORDER BY count DESC, t.name`);
  return rows.map((r) => ({ ...r, count: Number(r.count) }));
}

export const tagSchema = z.object({ name: z.string().min(1, "Type the tag").max(60) });

export async function createTag(input: z.infer<typeof tagSchema>) {
  const name = tagName(input.name);
  if (!name) throw badRequest("Type the tag");
  const [ex] = await db.select({ id: tags.id }).from(tags).where(eq(tags.name, name));
  if (ex) throw new ApiError(409, `The tag “${name}” already exists.`);
  const id = newId("tag");
  await db.insert(tags).values({ id, name });
  return { success: true, tagId: id, name };
}

/** Rename a tag. If the new name already exists, the two are merged (contacts keep one tag). */
export async function renameTag(id: string, input: z.infer<typeof tagSchema>) {
  const name = tagName(input.name);
  if (!name) throw badRequest("Type the tag");
  const [t] = await db.select().from(tags).where(eq(tags.id, id));
  if (!t) throw notFound("Tag");
  if (t.name === name) return { success: true };
  const [other] = await db.select({ id: tags.id }).from(tags).where(eq(tags.name, name));
  await db.transaction(async (tx) => {
    if (other) {
      await tx.run(sql`INSERT OR IGNORE INTO contact_tags (contact_id, tag_id) SELECT contact_id, ${other.id} FROM contact_tags WHERE tag_id = ${id}`);
      await tx.delete(contactTags).where(eq(contactTags.tagId, id));
      await tx.delete(tags).where(eq(tags.id, id));
    } else {
      await tx.update(tags).set({ name }).where(eq(tags.id, id));
    }
  });
  return { success: true, merged: !!other };
}

/** Delete a tag — it is removed from every contact that had it (the contacts stay). */
export async function deleteTag(id: string) {
  const [t] = await db.select().from(tags).where(eq(tags.id, id));
  if (!t) throw notFound("Tag");
  await db.transaction(async (tx) => {
    await tx.delete(contactTags).where(eq(contactTags.tagId, id));
    await tx.delete(tags).where(eq(tags.id, id));
  });
  return { success: true };
}

export async function getContact(id: string) {
  const [c] = await db.select().from(networkContacts).where(eq(networkContacts.id, id));
  if (!c) throw notFound("Contact");
  const [tagRows, notes] = await Promise.all([
    db.select({ name: tags.name }).from(contactTags).innerJoin(tags, eq(tags.id, contactTags.tagId)).where(eq(contactTags.contactId, id)).orderBy(tags.name),
    db.all<Record<string, unknown>>(sql`
      SELECT n.id, n.note, n.noted_on AS notedOn, n.created_at AS createdAt, u.name AS addedBy
        FROM contact_notes n LEFT JOIN users u ON u.id = n.created_by_user_id
       WHERE n.contact_id = ${id} ORDER BY n.noted_on DESC, n.created_at DESC`),
  ]);
  return { contact: { ...c, tags: tagRows.map((t) => t.name) }, notes };
}

export async function addNote(user: AuthUser, contactId: string, input: z.infer<typeof noteSchema>) {
  const [c] = await db.select({ id: networkContacts.id }).from(networkContacts).where(eq(networkContacts.id, contactId));
  if (!c) throw notFound("Contact");
  const id = newId("cn");
  await db.insert(contactNotes).values({ id, contactId, note: input.note, notedOn: input.notedOn || todayIST(), createdByUserId: user.id });
  await db.update(networkContacts).set({ updatedAt: nowIso() }).where(eq(networkContacts.id, contactId));
  return { success: true, noteId: id };
}

export async function deleteNote(contactId: string, noteId: string) {
  const [n] = await db.select({ id: contactNotes.id }).from(contactNotes).where(and(eq(contactNotes.id, noteId), eq(contactNotes.contactId, contactId)));
  if (!n) throw notFound("Note");
  await db.delete(contactNotes).where(eq(contactNotes.id, noteId));
  return { success: true };
}

