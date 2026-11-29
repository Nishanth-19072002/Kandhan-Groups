import fs from "fs";
import path from "path";

export const id = "001_integrity_numbering_indexes";
export const description = "Repair dangling *_old FKs, document sequences, invoice cancel fields, settings defaults, indexes, retire master_items";

export async function up(client, h) {
  // 1. Repair child tables whose FKs point at a dropped "*_old" table (left by an old rename script).
  const broken = (await h.all(`SELECT name, sql FROM sqlite_master WHERE type='table' AND sql LIKE '%_old%'`)).filter((r) =>
    /REFERENCES\s+[`"]?\w+_old[`"]?/i.test(r.sql)
  );
  for (const { name, sql } of broken) {
    const fixedSql = sql
      .replace(/REFERENCES\s+([`"]?)(\w+)_old\1/gi, (_m, q, base) => `REFERENCES ${q}${base}${q}`)
      .replace(/^CREATE TABLE\s+[`"]?\w+[`"]?/i, `CREATE TABLE "${name}__fixed"`);
    const before = Number((await h.all(`SELECT count(*) n FROM "${name}"`))[0].n);
    await client.migrate([
      `DROP TABLE IF EXISTS "${name}__fixed"`,
      fixedSql,
      `INSERT INTO "${name}__fixed" SELECT * FROM "${name}"`,
      `DROP TABLE "${name}"`,
      `ALTER TABLE "${name}__fixed" RENAME TO "${name}"`,
    ]);
    const after = Number((await h.all(`SELECT count(*) n FROM "${name}"`))[0].n);
    if (after !== before) throw new Error(`Row count changed repairing ${name}: ${before} -> ${after}`);
    h.log(`⚒ repaired ${name} (${after} rows kept)`);
  }

  // 2. Gap-free document numbering
  await h.run(`CREATE TABLE IF NOT EXISTS document_sequences (key TEXT PRIMARY KEY, last_value INTEGER NOT NULL DEFAULT 0)`);

  // 3. Columns
  await h.addColumn("sales_invoices", "status", "TEXT NOT NULL DEFAULT 'ACTIVE'");
  await h.addColumn("sales_invoices", "cancelled_at", "TEXT");
  await h.addColumn("sales_invoices", "cancel_reason", "TEXT");
  await h.addColumn("company_settings", "doc_prefix", "TEXT NOT NULL DEFAULT 'KG'");
  await h.addColumn("company_settings", "default_gst_rate", "REAL NOT NULL DEFAULT 18");
  await h.addColumn("company_settings", "default_sac_code", "TEXT NOT NULL DEFAULT '9954'");

  // 4. Indexes
  for (const [name, on] of [
    ["idx_clients_phone", "clients(phone)"],
    ["idx_enquiries_client", "enquiries(client_id)"],
    ["idx_enquiries_status", "enquiries(status)"],
    ["idx_enquiries_created", "enquiries(created_at)"],
    ["idx_followups_enquiry", "followups(enquiry_id)"],
    ["idx_followups_reminder", "followups(next_reminder_date)"],
    ["idx_quotations_client", "quotations(client_id)"],
    ["idx_quotations_enquiry", "quotations(enquiry_id)"],
    ["idx_quotations_created", "quotations(created_at)"],
    ["idx_quote_items_revision", "quotation_items(revision_id)"],
    ["idx_orders_client", "order_confirmations(client_id)"],
    ["idx_invoices_client", "sales_invoices(client_id)"],
    ["idx_invoices_order", "sales_invoices(order_confirmation_id)"],
    ["idx_invoices_date", "sales_invoices(invoice_date)"],
    ["idx_payments_invoice", "invoice_payments(invoice_id)"],
    ["idx_bills_vendor", "purchase_bills(vendor_id)"],
    ["idx_bills_order", "purchase_bills(order_confirmation_id)"],
    ["idx_bills_date", "purchase_bills(bill_date)"],
    ["idx_audit_entity", "audit_logs(entity_type, entity_id)"],
    ["idx_contacts_group", "network_contacts(group_id)"],
    ["idx_supplies_contact", "contact_supplies(contact_id)"],
    ["idx_supplies_category", "contact_supplies(category_id)"],
  ]) {
    await h.index(name, on);
  }
  await h.index("uq_orders_quotation", "order_confirmations(quotation_id)", true);
  await h.index("uq_revisions_quote_rev", "quotation_revisions(quotation_id, revision_number)", true);

  // 5. Retire master_items (backup first)
  if (await h.tableExists("master_items")) {
    const rows = await h.all("SELECT * FROM master_items");
    fs.mkdirSync("backups", { recursive: true });
    const file = path.join("backups", `master_items_${Date.now()}.json`);
    fs.writeFileSync(file, JSON.stringify(rows, null, 2));
    await h.run("DROP TABLE master_items");
    h.log(`- master_items dropped (${rows.length} rows saved to ${file})`);
  }
}
