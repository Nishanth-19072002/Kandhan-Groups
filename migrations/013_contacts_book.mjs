export const id = "013_contacts_book";
export const description =
  "Contacts Book: free tags (search / pick / create) + dated notes for rates; old groups, categories and supplies become tags and notes (old tables copied to migration_archive, then removed)";

export async function up(client, h) {
  await h.run(`CREATE TABLE IF NOT EXISTS migration_archive (
    id INTEGER PRIMARY KEY AUTOINCREMENT, source_table TEXT NOT NULL, row_json TEXT NOT NULL, archived_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  const archive = async (table) => {
    if (!(await h.tableExists(table))) return 0;
    const cols = [...(await h.columns(table))];
    const r = await h.run(
      `INSERT INTO migration_archive (source_table, row_json) SELECT '${table}', json_object(${cols.map((c) => `'${c}', "${c}"`).join(", ")}) FROM "${table}"`
    );
    return r.rowsAffected;
  };

  // ── new tables ──
  await h.run(`CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  await h.run(`CREATE TABLE IF NOT EXISTS contact_tags (
    contact_id TEXT NOT NULL REFERENCES network_contacts(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (contact_id, tag_id)
  )`);
  await h.index("idx_contact_tags_tag", "contact_tags(tag_id)");
  await h.run(`CREATE TABLE IF NOT EXISTS contact_notes (
    id TEXT PRIMARY KEY NOT NULL,
    contact_id TEXT NOT NULL REFERENCES network_contacts(id) ON DELETE CASCADE,
    note TEXT NOT NULL,
    noted_on TEXT NOT NULL,
    created_by_user_id TEXT REFERENCES users(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  await h.index("idx_contact_notes_contact", "contact_notes(contact_id)");

  const rid = () => Math.random().toString(16).slice(2, 14).padEnd(12, "0");
  const tagId = async (name) => {
    const n = String(name || "").trim().replace(/\s+/g, " ").toLowerCase().slice(0, 60);
    if (!n) return null;
    const [ex] = await h.all("SELECT id FROM tags WHERE name = ?", [n]);
    if (ex) return ex.id;
    const id = `tag_${rid()}`;
    await h.run("INSERT INTO tags (id, name) VALUES (?, ?)", [id, n]);
    return id;
  };
  const attach = async (contactId, name) => {
    const t = await tagId(name);
    if (t) await h.run("INSERT OR IGNORE INTO contact_tags (contact_id, tag_id) VALUES (?, ?)", [contactId, t]);
  };
  const today = new Date().toISOString().slice(0, 10);
  const addNote = async (contactId, text, date) => {
    if (!String(text || "").trim()) return;
    await h.run("INSERT INTO contact_notes (id, contact_id, note, noted_on) VALUES (?, ?, ?, ?)", [`cn_${rid()}`, contactId, String(text).trim(), String(date || today).slice(0, 10)]);
  };

  const contactCols = await h.columns("network_contacts");
  const oldShape = contactCols.has("group_id") || contactCols.has("standard_rate");
  if (oldShape) {
    // 1. group → tag
    if (contactCols.has("group_id") && (await h.tableExists("network_groups"))) {
      for (const r of await h.all("SELECT c.id, g.name FROM network_contacts c JOIN network_groups g ON g.id = c.group_id")) await attach(r.id, r.name);
    }
    // 2. supplies → tag (+ brand / rate / notes as a note)
    if ((await h.tableExists("contact_supplies")) && (await h.tableExists("network_categories"))) {
      for (const s of await h.all(`SELECT s.contact_id, c.name, s.brand_or_specs, s.standard_rate, s.rate_unit, s.notes, s.created_at
          FROM contact_supplies s JOIN network_categories c ON c.id = s.category_id`)) {
        await attach(s.contact_id, s.name);
        const parts = [s.name, s.brand_or_specs, s.standard_rate ? `₹${s.standard_rate}${s.rate_unit ? `/${s.rate_unit}` : ""}` : null, s.notes].filter(Boolean);
        if (parts.length > 1) await addNote(s.contact_id, parts.join(" — "), s.created_at);
      }
    }
    // 3. description / rate / payment terms on the contact → a note
    for (const c of await h.all("SELECT * FROM network_contacts")) {
      const parts = [
        c.description,
        c.standard_rate ? `Rate ₹${c.standard_rate}${c.rate_unit ? `/${c.rate_unit}` : ""}` : null,
        c.payment_terms ? `Payment: ${c.payment_terms}` : null,
      ].filter(Boolean);
      if (parts.length) await addNote(c.id, parts.join(" · "), c.created_at);
    }
    const t = Number((await h.all("SELECT count(*) n FROM contact_tags"))[0].n);
    const n = Number((await h.all("SELECT count(*) n FROM contact_notes"))[0].n);
    h.log(`old groups / supplies → ${t} tag link(s), ${n} note(s)`);

    // 4. contacts table: drop group, rating, tier, rate columns (copied to the archive first)
    const a = await archive("network_contacts");
    const keep = ["id", "firm_name", "contact_person", "phone", "alternate_phone", "email", "city", "area_locality", "full_address", "gstin", "is_active", "created_at", "updated_at"].filter((c) => contactCols.has(c));
    const list = keep.join(", ");
    const before = Number((await h.all("SELECT count(*) n FROM network_contacts"))[0].n);
    await client.migrate([
      "DROP TABLE IF EXISTS network_contacts__new",
      `CREATE TABLE network_contacts__new (
        id TEXT PRIMARY KEY NOT NULL,
        firm_name TEXT,
        contact_person TEXT NOT NULL,
        phone TEXT NOT NULL,
        alternate_phone TEXT,
        email TEXT,
        city TEXT NOT NULL DEFAULT '',
        area_locality TEXT,
        full_address TEXT,
        gstin TEXT,
        is_active INTEGER DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`,
      `INSERT INTO network_contacts__new (${list}) SELECT ${list} FROM network_contacts`,
      "DROP TABLE network_contacts",
      "ALTER TABLE network_contacts__new RENAME TO network_contacts",
      "CREATE INDEX IF NOT EXISTS idx_contacts_phone ON network_contacts(phone)",
    ]);
    const after = Number((await h.all("SELECT count(*) n FROM network_contacts"))[0].n);
    if (after !== before) throw new Error(`network_contacts row count changed ${before} → ${after}`);
    h.log(`contacts: ${after} kept (${a} row(s) copied to migration_archive first)`);
  }

  // 5. old group / category / supply tables: archive, then drop
  let archived = 0;
  for (const t of ["contact_supplies", "network_categories", "network_groups"]) archived += await archive(t);
  await client.migrate(["DROP TABLE IF EXISTS contact_supplies", "DROP TABLE IF EXISTS network_categories", "DROP TABLE IF EXISTS network_groups"]);
  if (archived) h.log(`old groups / categories / supplies removed (${archived} row(s) copied to migration_archive)`);
}
