export const id = "014_vendors_separate";
export const description = "Vendors get their own table (separate from the Contacts Book); purchase orders, bills and payments point to vendors";

/**
 * Contacts already used in purchases are copied into vendors with the SAME id, so every bill / PO / payment
 * keeps pointing at the right vendor. The purchase tables are then rebuilt to reference vendors(id).
 */
export async function up(client, h) {
  await h.run(`CREATE TABLE IF NOT EXISTS vendors (
    id TEXT PRIMARY KEY NOT NULL,
    firm_name TEXT,
    contact_person TEXT NOT NULL,
    phone TEXT NOT NULL,
    alternate_phone TEXT,
    email TEXT,
    city TEXT NOT NULL DEFAULT '',
    full_address TEXT,
    gstin TEXT,
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  await h.index("idx_vendors_phone", "vendors(phone)");

  const purchaseTables = ["purchase_orders", "purchase_bills", "vendor_payments"];
  const used = [];
  for (const t of purchaseTables) if (await h.tableExists(t)) used.push(`SELECT vendor_id FROM ${t}`);
  if (used.length && (await h.tableExists("network_contacts"))) {
    const r = await h.run(`INSERT OR IGNORE INTO vendors (id, firm_name, contact_person, phone, alternate_phone, email, city, full_address, gstin, is_active, created_at, updated_at)
      SELECT id, firm_name, contact_person, phone, alternate_phone, email, coalesce(city, ''), full_address, gstin, coalesce(is_active, 1), created_at, updated_at
        FROM network_contacts WHERE id IN (${used.join(" UNION ")})`);
    if (r.rowsAffected) h.log(`${r.rowsAffected} contact(s) used in purchases copied to vendors (same ids)`);
  }

  // Rebuild each purchase table so its vendor link references vendors(id) instead of network_contacts(id)
  for (const t of purchaseTables) {
    if (!(await h.tableExists(t))) continue;
    const [{ sql: ddl }] = await h.all("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", [t]);
    if (!/REFERENCES\s+[`"]?network_contacts/i.test(ddl)) continue;
    const indexes = (await h.all("SELECT sql FROM sqlite_master WHERE type='index' AND tbl_name=? AND sql IS NOT NULL", [t])).map((r) => r.sql);
    const newDdl = ddl
      .replace(/REFERENCES\s+([`"]?)network_contacts\1/gi, "REFERENCES vendors")
      .replace(/^CREATE TABLE\s+(IF NOT EXISTS\s+)?[`"]?\w+[`"]?/i, `CREATE TABLE "${t}__new"`);
    const before = Number((await h.all(`SELECT count(*) n FROM "${t}"`))[0].n);
    await client.migrate([
      `DROP TABLE IF EXISTS "${t}__new"`,
      newDdl,
      `INSERT INTO "${t}__new" SELECT * FROM "${t}"`,
      `DROP TABLE "${t}"`,
      `ALTER TABLE "${t}__new" RENAME TO "${t}"`,
      ...indexes,
    ]);
    const after = Number((await h.all(`SELECT count(*) n FROM "${t}"`))[0].n);
    if (after !== before) throw new Error(`${t} row count changed ${before} → ${after}`);
    h.log(`${t}: now linked to vendors (${after} rows kept)`);
  }
}
