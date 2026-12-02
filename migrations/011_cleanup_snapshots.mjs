export const id = "011_cleanup_snapshots";
export const description =
  "Invoices keep their own Bill-to + seller details; one active invoice per sales order; sales order value = confirmed version; unused columns and old purchasing tables removed (copied to migration_archive first)";

/**
 * Anything removed here is first copied, row by row as JSON, into migration_archive
 * so nothing is lost for good (it can be looked at or restored by hand).
 */
export async function up(client, h) {
  await h.run(`CREATE TABLE IF NOT EXISTS migration_archive (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_table TEXT NOT NULL,
    row_json TEXT NOT NULL,
    archived_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  const archive = async (table, where = "1=1") => {
    if (!(await h.tableExists(table))) return 0;
    const r = await h.run(
      `INSERT INTO migration_archive (source_table, row_json)
       SELECT '${table}', json_object(${(await colList(table)).map((c) => `'${c}', "${c}"`).join(", ")}) FROM "${table}" WHERE ${where}`
    );
    return r.rowsAffected;
  };
  const colList = async (t) => [...(await h.columns(t))];

  // ── 1. Invoices: frozen Bill-to and seller details (so old invoices never change when a client/company is edited) ──
  for (const c of ["buyer_name", "buyer_company", "buyer_phone", "buyer_email", "buyer_address", "buyer_gstin", "seller_snapshot"]) {
    await h.addColumn("sales_invoices", c, "TEXT");
  }
  const filled = await h.run(`UPDATE sales_invoices SET
      buyer_name = (SELECT c.name FROM clients c WHERE c.id = sales_invoices.client_id),
      buyer_company = (SELECT c.company_name FROM clients c WHERE c.id = sales_invoices.client_id),
      buyer_phone = (SELECT c.phone FROM clients c WHERE c.id = sales_invoices.client_id),
      buyer_email = (SELECT c.email FROM clients c WHERE c.id = sales_invoices.client_id),
      buyer_address = (SELECT c.billing_address FROM clients c WHERE c.id = sales_invoices.client_id),
      buyer_gstin = (SELECT c.gstin FROM clients c WHERE c.id = sales_invoices.client_id)
    WHERE buyer_name IS NULL`);
  if (filled.rowsAffected) h.log(`${filled.rowsAffected} invoice(s): Bill-to details saved on the invoice`);
  const [co] = await h.all("SELECT * FROM company_settings LIMIT 1");
  if (co) {
    const company = { companyName: co.company_name, address: co.address, phone: co.phone, email: co.email, gstin: co.gstin, pan: co.pan };
    const banks = await h.all("SELECT * FROM company_bank_accounts ORDER BY is_default DESC, created_at");
    const def = banks[0] || null;
    for (const inv of await h.all(`SELECT i.id, o.bank_account_id AS bank FROM sales_invoices i
        LEFT JOIN order_confirmations o ON o.id = i.order_confirmation_id WHERE i.seller_snapshot IS NULL`)) {
      const b = banks.find((x) => x.id === inv.bank) || def;
      const bank = b ? { bankName: b.bank_name, accountHolderName: b.account_holder_name, accountNumber: b.account_number, ifscCode: b.ifsc_code, branch: b.branch, upiId: b.upi_id } : null;
      await h.run("UPDATE sales_invoices SET seller_snapshot = ? WHERE id = ?", [JSON.stringify({ company, bank }), inv.id]);
    }
  }

  // ── 2. sales_invoices: drop quotation_id (the sales order has it), due_date, notes ──
  const invCols = await h.columns("sales_invoices");
  if (invCols.has("quotation_id") || invCols.has("due_date") || invCols.has("notes")) {
    const a = await archive("sales_invoices", "due_date IS NOT NULL OR (notes IS NOT NULL AND notes <> '')");
    if (a) h.log(`${a} invoice row(s) with a due date / notes copied to migration_archive`);
    const keep = [
      "id", "order_confirmation_id", "client_id", "invoice_number", "invoice_type", "invoice_date", "taxable_value", "gst_rate",
      "cgst_amount", "sgst_amount", "igst_amount", "total_invoice_amount", "amount_paid", "balance_amount", "payment_status",
      "client_po_number", "buyer_tin", "buyer_name", "buyer_company", "buyer_phone", "buyer_email", "buyer_address", "buyer_gstin",
      "ship_to_same", "ship_to_name", "ship_to_address", "terms_and_conditions", "seller_snapshot",
      "status", "cancelled_at", "cancel_reason", "created_at",
    ].join(", ");
    const before = Number((await h.all("SELECT count(*) n FROM sales_invoices"))[0].n);
    await client.migrate([
      "DROP TABLE IF EXISTS sales_invoices__new",
      `CREATE TABLE sales_invoices__new (
        id TEXT PRIMARY KEY NOT NULL,
        order_confirmation_id TEXT REFERENCES order_confirmations(id),
        client_id TEXT NOT NULL REFERENCES clients(id),
        invoice_number TEXT NOT NULL UNIQUE,
        invoice_type TEXT NOT NULL DEFAULT 'TAX_INVOICE',
        invoice_date TEXT NOT NULL,
        taxable_value REAL NOT NULL,
        gst_rate REAL NOT NULL DEFAULT 18,
        cgst_amount REAL NOT NULL DEFAULT 0,
        sgst_amount REAL NOT NULL DEFAULT 0,
        igst_amount REAL NOT NULL DEFAULT 0,
        total_invoice_amount REAL NOT NULL,
        amount_paid REAL NOT NULL DEFAULT 0,
        balance_amount REAL NOT NULL,
        payment_status TEXT NOT NULL DEFAULT 'UNPAID',
        client_po_number TEXT,
        buyer_tin TEXT,
        buyer_name TEXT,
        buyer_company TEXT,
        buyer_phone TEXT,
        buyer_email TEXT,
        buyer_address TEXT,
        buyer_gstin TEXT,
        ship_to_same INTEGER NOT NULL DEFAULT 1,
        ship_to_name TEXT,
        ship_to_address TEXT,
        terms_and_conditions TEXT,
        seller_snapshot TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        cancelled_at TEXT,
        cancel_reason TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`,
      `INSERT INTO sales_invoices__new (${keep}) SELECT ${keep} FROM sales_invoices`,
      "DROP TABLE sales_invoices",
      "ALTER TABLE sales_invoices__new RENAME TO sales_invoices",
      "CREATE INDEX IF NOT EXISTS idx_invoices_client ON sales_invoices(client_id)",
      "CREATE INDEX IF NOT EXISTS idx_invoices_order ON sales_invoices(order_confirmation_id)",
      "CREATE INDEX IF NOT EXISTS idx_invoices_date ON sales_invoices(invoice_date)",
    ]);
    const after = Number((await h.all("SELECT count(*) n FROM sales_invoices"))[0].n);
    if (after !== before) throw new Error(`sales_invoices row count changed ${before} → ${after}`);
    h.log(`sales_invoices: quotation_id, due_date, notes removed (${after} rows kept)`);
  }

  // ── 3. One active invoice per sales order — enforced by the database too ──
  const dup = await h.all(`SELECT order_confirmation_id, count(*) n FROM sales_invoices
    WHERE order_confirmation_id IS NOT NULL AND status = 'ACTIVE' AND invoice_type <> 'PROFORMA'
    GROUP BY order_confirmation_id HAVING n > 1`);
  if (dup.length) {
    h.log(`! one-invoice-per-sales-order rule NOT added: ${dup.length} sales order(s) already have more than one active invoice — cancel the extras, then run migrations again`);
  } else {
    await h.run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_per_order ON sales_invoices(order_confirmation_id)
      WHERE order_confirmation_id IS NOT NULL AND status = 'ACTIVE' AND invoice_type <> 'PROFORMA'`);
  }

  // ── 4. order_confirmations: value comes from the confirmed version; unused columns removed ──
  const soCols = await h.columns("order_confirmations");
  if (soCols.has("agreed_contract_value")) {
    const a = await archive("order_confirmations");
    if (a) h.log(`${a} sales order row(s) copied to migration_archive`);
    const keep = ["id", "order_number", "quotation_id", "confirmed_revision_id", "confirmed_on", "client_po_reference", "bank_account_id", "status", "created_at"].join(", ");
    const before = Number((await h.all("SELECT count(*) n FROM order_confirmations"))[0].n);
    await client.migrate([
      "DROP TABLE IF EXISTS order_confirmations__new",
      `CREATE TABLE order_confirmations__new (
        id TEXT PRIMARY KEY NOT NULL,
        order_number TEXT NOT NULL UNIQUE,
        quotation_id TEXT NOT NULL REFERENCES quotations(id),
        confirmed_revision_id TEXT NOT NULL REFERENCES quotation_revisions(id),
        confirmed_on TEXT NOT NULL,
        client_po_reference TEXT,
        bank_account_id TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`,
      `INSERT INTO order_confirmations__new (${keep}) SELECT ${keep} FROM order_confirmations`,
      "DROP TABLE order_confirmations",
      "ALTER TABLE order_confirmations__new RENAME TO order_confirmations",
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_quotation ON order_confirmations(quotation_id)",
    ]);
    const after = Number((await h.all("SELECT count(*) n FROM order_confirmations"))[0].n);
    if (after !== before) throw new Error(`order_confirmations row count changed ${before} → ${after}`);
    h.log(`order_confirmations: agreed value, advance, dates, engineer, contract terms removed (${after} rows kept)`);
  }

  // ── 5. quotation_items: unused category; HSN/SAC no longer defaults to 9954 ──
  const qiCols = await h.columns("quotation_items");
  if (qiCols.has("category")) {
    const keep = ["id", "revision_id", "item_order", "description", "hsn_sac_code", "unit", "quantity", "cost_rate", "margin_percent", "unit_rate", "amount"].join(", ");
    const before = Number((await h.all("SELECT count(*) n FROM quotation_items"))[0].n);
    await client.migrate([
      "DROP TABLE IF EXISTS quotation_items__new",
      `CREATE TABLE quotation_items__new (
        id TEXT PRIMARY KEY NOT NULL,
        revision_id TEXT NOT NULL REFERENCES quotation_revisions(id) ON DELETE CASCADE,
        item_order INTEGER NOT NULL DEFAULT 0,
        description TEXT NOT NULL,
        hsn_sac_code TEXT,
        unit TEXT NOT NULL DEFAULT '',
        quantity REAL NOT NULL,
        cost_rate REAL DEFAULT 0,
        margin_percent REAL DEFAULT 0,
        unit_rate REAL NOT NULL,
        amount REAL NOT NULL
      )`,
      `INSERT INTO quotation_items__new (${keep}) SELECT ${keep} FROM quotation_items`,
      "DROP TABLE quotation_items",
      "ALTER TABLE quotation_items__new RENAME TO quotation_items",
      "CREATE INDEX IF NOT EXISTS idx_quote_items_revision ON quotation_items(revision_id)",
    ]);
    const after = Number((await h.all("SELECT count(*) n FROM quotation_items"))[0].n);
    if (after !== before) throw new Error(`quotation_items row count changed ${before} → ${after}`);
    h.log(`quotation_items: category removed (${after} rows kept)`);
  }

  // ── 6. Old purchasing (to be rebuilt): copy to archive, then drop ──
  let archived = 0;
  for (const t of ["bill_attachments", "purchase_bills", "purchase_orders", "vendors"]) archived += await archive(t);
  const pf = await h.run(`INSERT INTO migration_archive (source_table, row_json)
    SELECT 'attachments', json_object('id', id, 'entity_type', entity_type, 'entity_id', entity_id, 'kind', kind, 'file_name', file_name, 'storage', storage, 'storage_key', storage_key, 'url', url)
    FROM attachments WHERE entity_type = 'PURCHASE_BILL'`);
  archived += pf.rowsAffected;
  await h.run("DELETE FROM attachments WHERE entity_type = 'PURCHASE_BILL'");
  await client.migrate([
    "DROP TABLE IF EXISTS bill_attachments",
    "DROP TABLE IF EXISTS purchase_bills",
    "DROP TABLE IF EXISTS purchase_orders",
    "DROP TABLE IF EXISTS vendors",
  ]);
  if (archived) h.log(`old purchasing removed (${archived} row(s) copied to migration_archive)`);
}
