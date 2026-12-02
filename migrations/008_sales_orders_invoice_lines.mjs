export const id = "008_sales_orders_invoice_lines";
export const description =
  "Work orders become Sales Orders (KG/SO/…, confirmation date + client PO; start/advance optional); invoices get item lines";

export async function up(client, h) {
  // ── order_confirmations: add confirmed_on, make start_date / advance_agreed optional ──
  const cols = await h.columns("order_confirmations");
  if (!cols.has("confirmed_on")) {
    const before = Number((await h.all("SELECT count(*) n FROM order_confirmations"))[0].n);
    const keep = [
      "id", "order_number", "quotation_id", "confirmed_revision_id", "client_po_reference", "contract_terms", "bank_account_id",
      "agreed_contract_value", "advance_agreed", "start_date", "expected_completion_date", "assigned_engineer_id", "status", "created_at",
    ].filter((c) => cols.has(c));
    const list = keep.join(", ");
    await client.migrate([
      "DROP TABLE IF EXISTS order_confirmations__new",
      `CREATE TABLE order_confirmations__new (
        id TEXT PRIMARY KEY NOT NULL,
        order_number TEXT NOT NULL UNIQUE,
        quotation_id TEXT NOT NULL REFERENCES quotations(id),
        confirmed_revision_id TEXT NOT NULL REFERENCES quotation_revisions(id),
        confirmed_on TEXT NOT NULL,
        client_po_reference TEXT,
        contract_terms TEXT,
        bank_account_id TEXT,
        agreed_contract_value REAL NOT NULL,
        advance_agreed REAL,
        start_date TEXT,
        expected_completion_date TEXT,
        assigned_engineer_id TEXT REFERENCES users(id),
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`,
      `INSERT INTO order_confirmations__new (${list}, confirmed_on)
       SELECT ${list}, COALESCE(start_date, date(created_at, '+5 hours', '+30 minutes')) FROM order_confirmations`,
      "DROP TABLE order_confirmations",
      "ALTER TABLE order_confirmations__new RENAME TO order_confirmations",
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_quotation ON order_confirmations(quotation_id)",
    ]);
    const after = Number((await h.all("SELECT count(*) n FROM order_confirmations"))[0].n);
    if (after !== before) throw new Error(`order_confirmations row count changed ${before} → ${after}`);
    h.log(`sales orders: confirmed_on added, start date & advance now optional (${after} rows kept)`);
  }

  // ── Renumber work orders → sales orders and move the counters ──
  const ren = await h.run(
    "UPDATE order_confirmations SET order_number = replace(replace(order_number, '/WO/', '/SO/'), '-WO-', '-SO-') WHERE order_number LIKE '%/WO/%' OR order_number LIKE '%-WO-%'"
  );
  if (ren.rowsAffected) h.log(`${ren.rowsAffected} order number(s) renamed WO → SO`);
  for (const r of await h.all("SELECT key, last_value FROM document_sequences WHERE key LIKE 'WO:%'")) {
    const soKey = "SO:" + String(r.key).slice(3);
    await h.run(
      `INSERT INTO document_sequences (key, last_value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET last_value = max(last_value, excluded.last_value)`,
      [soKey, r.last_value]
    );
  }

  // ── Invoice item lines (description / SAC / qty / rate) ──
  await h.run(`CREATE TABLE IF NOT EXISTS invoice_items (
    id TEXT PRIMARY KEY NOT NULL,
    invoice_id TEXT NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
    item_order INTEGER NOT NULL DEFAULT 0,
    description TEXT NOT NULL,
    hsn_sac_code TEXT,
    unit TEXT,
    quantity REAL NOT NULL DEFAULT 1,
    unit_rate REAL NOT NULL,
    amount REAL NOT NULL
  )`);
  await h.index("idx_invoice_items_invoice", "invoice_items(invoice_id)");
  // Existing invoices had no lines: give each one line equal to its taxable value
  const backfill = await h.run(`
    INSERT INTO invoice_items (id, invoice_id, item_order, description, hsn_sac_code, unit, quantity, unit_rate, amount)
    SELECT 'ii_' || substr(i.id, 1, 40), i.id, 0, COALESCE(NULLIF(i.notes, ''), 'Construction services'), '9954', 'lot', 1, i.taxable_value, i.taxable_value
    FROM sales_invoices i WHERE NOT EXISTS (SELECT 1 FROM invoice_items x WHERE x.invoice_id = i.id)`);
  if (backfill.rowsAffected) h.log(`${backfill.rowsAffected} existing invoice(s) given one item line`);
}
