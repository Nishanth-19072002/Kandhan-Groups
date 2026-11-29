export const id = "007_single_chain";
export const description =
  "Single chain of links: quotation → enquiry only, work order → quotation only (client/enquiry no longer stored twice); editable quote date per version";

/**
 * Run BEFORE deploying the matching code (the new code no longer writes the removed columns).
 * Tables are rebuilt with foreign keys off; every row is kept and counts are verified.
 */
export async function up(client, h) {
  // ── Safety checks: every link we are about to rely on must already be there ──
  const orphanQ = await h.all("SELECT quote_number FROM quotations WHERE enquiry_id IS NULL OR enquiry_id NOT IN (SELECT id FROM enquiries)");
  if (orphanQ.length) throw new Error(`Quotations without an enquiry: ${orphanQ.map((r) => r.quote_number).join(", ")} — run 002 first`);
  const mismatchQ = await h.all(`
    SELECT q.quote_number FROM quotations q JOIN enquiries e ON e.id = q.enquiry_id
    WHERE q.client_id IS NOT NULL AND q.client_id <> e.client_id`);
  if (mismatchQ.length) h.log("! quotations whose stored client differed from their enquiry (enquiry wins):", mismatchQ.map((r) => r.quote_number).join(", "));

  const qCols = await h.columns("quotations");
  const oCols = await h.columns("order_confirmations");

  // ── quotations: drop client_id, make enquiry_id required ──
  if (qCols.has("client_id")) {
    const before = Number((await h.all("SELECT count(*) n FROM quotations"))[0].n);
    await client.migrate([
      "DROP TABLE IF EXISTS quotations__new",
      `CREATE TABLE quotations__new (
        id TEXT PRIMARY KEY NOT NULL,
        enquiry_id TEXT NOT NULL REFERENCES enquiries(id),
        quote_number TEXT NOT NULL UNIQUE,
        current_revision INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'DRAFT',
        created_by_user_id TEXT REFERENCES users(id),
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`,
      `INSERT INTO quotations__new (id, enquiry_id, quote_number, current_revision, status, created_by_user_id, created_at, updated_at)
       SELECT id, enquiry_id, quote_number, current_revision, status, created_by_user_id, created_at, updated_at FROM quotations`,
      "DROP TABLE quotations",
      "ALTER TABLE quotations__new RENAME TO quotations",
      "CREATE INDEX IF NOT EXISTS idx_quotations_enquiry ON quotations(enquiry_id)",
      "CREATE INDEX IF NOT EXISTS idx_quotations_created ON quotations(created_at)",
    ]);
    const after = Number((await h.all("SELECT count(*) n FROM quotations"))[0].n);
    if (after !== before) throw new Error(`quotations row count changed ${before} → ${after}`);
    h.log(`quotations: client_id removed, enquiry_id required (${after} rows kept)`);
  }

  // ── order_confirmations: drop client_id + enquiry_id (reached via the quotation) ──
  if (oCols.has("client_id") || oCols.has("enquiry_id")) {
    const keep = [
      "id", "order_number", "quotation_id", "confirmed_revision_id", "client_po_reference", "contract_terms", "bank_account_id",
      "agreed_contract_value", "advance_agreed", "start_date", "expected_completion_date", "assigned_engineer_id", "status", "created_at",
    ];
    const extra = oCols.has("signed_contract_url") ? ["signed_contract_url"] : []; // removed later by 003 if still present
    const cols = [...keep, ...extra].join(", ");
    const before = Number((await h.all("SELECT count(*) n FROM order_confirmations"))[0].n);
    await client.migrate([
      "DROP TABLE IF EXISTS order_confirmations__new",
      `CREATE TABLE order_confirmations__new (
        id TEXT PRIMARY KEY NOT NULL,
        order_number TEXT NOT NULL UNIQUE,
        quotation_id TEXT NOT NULL REFERENCES quotations(id),
        confirmed_revision_id TEXT NOT NULL REFERENCES quotation_revisions(id),
        client_po_reference TEXT,
        contract_terms TEXT,
        bank_account_id TEXT,
        agreed_contract_value REAL NOT NULL,
        advance_agreed REAL NOT NULL,
        start_date TEXT NOT NULL,
        expected_completion_date TEXT,
        assigned_engineer_id TEXT REFERENCES users(id),
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP${extra.length ? ",\n        signed_contract_url TEXT" : ""}
      )`,
      `INSERT INTO order_confirmations__new (${cols}) SELECT ${cols} FROM order_confirmations`,
      "DROP TABLE order_confirmations",
      "ALTER TABLE order_confirmations__new RENAME TO order_confirmations",
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_quotation ON order_confirmations(quotation_id)",
    ]);
    const after = Number((await h.all("SELECT count(*) n FROM order_confirmations"))[0].n);
    if (after !== before) throw new Error(`order_confirmations row count changed ${before} → ${after}`);
    h.log(`order_confirmations: client_id + enquiry_id removed (${after} rows kept)`);
  }

  // ── Editable date on each quotation version ──
  await h.addColumn("quotation_revisions", "quote_date", "TEXT");
  const d = await h.run("UPDATE quotation_revisions SET quote_date = date(created_at, '+5 hours', '+30 minutes') WHERE quote_date IS NULL");
  if (d.rowsAffected) h.log(`${d.rowsAffected} version date(s) filled from when they were created`);
}
