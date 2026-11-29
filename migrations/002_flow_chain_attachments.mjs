import crypto from "crypto";

export const id = "002_flow_chain_attachments";
export const description =
  "Unified attachments, client codes, enquiry numbers, document-level follow-ups, canonical phones, complete Client→Enquiry→Quote→WO→Invoice chain";

const newId = (p) => `${p}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

/** Same rule as lib/phone.ts */
function canonicalPhone(raw) {
  const t = String(raw || "").trim();
  const d = t.replace(/\D/g, "");
  if (d.length === 10) return `+91${d}`;
  if (d.length === 12 && d.startsWith("91")) return `+${d}`;
  if (d.length === 11 && d.startsWith("0")) return `+91${d.slice(1)}`;
  return t.startsWith("+") ? `+${d}` : t;
}

export async function up(client, h) {
  // ── New tables ──
  await h.run(`CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'OTHER',
    file_name TEXT NOT NULL,
    storage TEXT NOT NULL,
    storage_key TEXT NOT NULL,
    url TEXT NOT NULL,
    size_bytes INTEGER,
    mime_type TEXT,
    uploaded_by_user_id TEXT REFERENCES users(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  await h.index("idx_attachments_entity", "attachments(entity_type, entity_id)");
  await h.run(`CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT PRIMARY KEY,
    window_start INTEGER NOT NULL,
    count INTEGER NOT NULL DEFAULT 0
  )`);

  // ── New columns ──
  await h.addColumn("clients", "client_code", "TEXT");
  await h.addColumn("enquiries", "enquiry_number", "TEXT");
  await h.addColumn("followups", "entity_type", "TEXT");
  await h.addColumn("followups", "entity_id", "TEXT");

  // ── Canonical phone numbers (stops "+91 98…" and "98…" becoming two clients) ──
  let phoneFixes = 0;
  for (const c of await h.all("SELECT id, phone FROM clients")) {
    const canon = canonicalPhone(c.phone);
    if (canon && canon !== c.phone) {
      await h.run("UPDATE clients SET phone = ? WHERE id = ?", [canon, c.id]);
      phoneFixes++;
    }
  }
  if (phoneFixes) h.log(`☎ normalised ${phoneFixes} client phone numbers`);
  const dupPhones = await h.all(
    "SELECT phone, group_concat(name, ' | ') names, count(*) n FROM clients GROUP BY phone HAVING n > 1"
  );
  if (dupPhones.length) h.log("! clients sharing a phone (merge them manually):", JSON.stringify(dupPhones));

  // ── Client codes (KG/C/0001) in creation order ──
  for (const c of await h.all("SELECT id, created_at FROM clients WHERE client_code IS NULL ORDER BY created_at, id")) {
    await h.run("UPDATE clients SET client_code = ? WHERE id = ?", [await h.nextNumber("C"), c.id]);
  }

  // ── Every quotation belongs to an enquiry (creates one for "direct" quotes) ──
  const orphanQuotes = await h.all(`
    SELECT q.id, q.client_id, q.status, q.created_at, q.created_by_user_id, cl.site_address
    FROM quotations q JOIN clients cl ON cl.id = q.client_id
    WHERE q.enquiry_id IS NULL OR q.enquiry_id NOT IN (SELECT id FROM enquiries)`);
  for (const q of orphanQuotes) {
    const enqId = newId("enq");
    await h.run(
      `INSERT INTO enquiries (id, client_id, assigned_to_user_id, work_type, site_location, description, status, created_at, updated_at)
       VALUES (?, ?, ?, 'Direct quotation', ?, 'Auto-created so this quotation has a complete history.', ?, ?, ?)`,
      [enqId, q.client_id, q.created_by_user_id, q.site_address || "Not specified", q.status === "CONFIRMED" ? "CONFIRMED" : "QUOTATION_SENT", q.created_at, q.created_at]
    );
    await h.run("UPDATE quotations SET enquiry_id = ? WHERE id = ?", [enqId, q.id]);
  }
  if (orphanQuotes.length) h.log(`🔗 linked ${orphanQuotes.length} stand-alone quotation(s) to new enquiries`);

  // A quotation's client must be its enquiry's client
  const qMismatch = await h.all(`SELECT q.id FROM quotations q JOIN enquiries e ON e.id = q.enquiry_id WHERE q.client_id <> e.client_id`);
  if (qMismatch.length) {
    await h.run(`UPDATE quotations SET client_id = (SELECT client_id FROM enquiries e WHERE e.id = quotations.enquiry_id)
                 WHERE id IN (${qMismatch.map(() => "?").join(",")})`, qMismatch.map((r) => r.id));
    h.log(`⚒ aligned client on ${qMismatch.length} quotation(s) with their enquiry`);
  }

  // ── Enquiry numbers (KG/ENQ/26-27/001), by financial year of creation ──
  for (const e of await h.all("SELECT id, created_at FROM enquiries WHERE enquiry_number IS NULL ORDER BY created_at, id")) {
    await h.run("UPDATE enquiries SET enquiry_number = ? WHERE id = ?", [await h.nextNumber("ENQ", e.created_at), e.id]);
  }

  // ── Work orders: enquiry + client always come from the confirmed quotation ──
  const woFix = await h.run(`
    UPDATE order_confirmations SET
      enquiry_id = (SELECT enquiry_id FROM quotations q WHERE q.id = order_confirmations.quotation_id),
      client_id  = (SELECT client_id  FROM quotations q WHERE q.id = order_confirmations.quotation_id)
    WHERE enquiry_id IS NOT (SELECT enquiry_id FROM quotations q WHERE q.id = order_confirmations.quotation_id)
       OR client_id  IS NOT (SELECT client_id  FROM quotations q WHERE q.id = order_confirmations.quotation_id)`);
  if (woFix.rowsAffected) h.log(`⚒ aligned ${woFix.rowsAffected} work order(s) with their quotation`);

  // ── Invoices: quotation + client always come from the work order ──
  const invFix = await h.run(`
    UPDATE sales_invoices SET
      quotation_id = (SELECT quotation_id FROM order_confirmations o WHERE o.id = sales_invoices.order_confirmation_id),
      client_id    = (SELECT client_id    FROM order_confirmations o WHERE o.id = sales_invoices.order_confirmation_id)
    WHERE order_confirmation_id IS NOT NULL AND (
         quotation_id IS NOT (SELECT quotation_id FROM order_confirmations o WHERE o.id = sales_invoices.order_confirmation_id)
      OR client_id    IS NOT (SELECT client_id    FROM order_confirmations o WHERE o.id = sales_invoices.order_confirmation_id))`);
  if (invFix.rowsAffected) h.log(`⚒ aligned ${invFix.rowsAffected} invoice(s) with their work order`);
  const directInv = await h.all("SELECT invoice_number FROM sales_invoices WHERE order_confirmation_id IS NULL");
  if (directInv.length) h.log(`! ${directInv.length} legacy invoice(s) without a work order (kept as-is):`, directInv.map((r) => r.invoice_number).join(", "));

  // ── Follow-ups: existing ones are about the enquiry itself ──
  await h.run("UPDATE followups SET entity_type = 'ENQUIRY', entity_id = enquiry_id WHERE entity_type IS NULL");

  // ── Move files into the single attachments table ──
  if (await h.tableExists("bill_attachments")) {
    const r = await h.run(`
      INSERT INTO attachments (id, entity_type, entity_id, kind, file_name, storage, storage_key, url, size_bytes, mime_type, created_at)
      SELECT 'att_' || substr(ba.id, 1, 40), 'PURCHASE_BILL', ba.purchase_bill_id, 'BILL', ba.file_name, 'LOCAL', ba.file_url, ba.file_url,
             ba.file_size_bytes, ba.mime_type, ba.uploaded_at
      FROM bill_attachments ba
      WHERE NOT EXISTS (SELECT 1 FROM attachments a WHERE a.entity_type = 'PURCHASE_BILL' AND a.entity_id = ba.purchase_bill_id AND a.url = ba.file_url)`);
    if (r.rowsAffected) h.log(`📎 moved ${r.rowsAffected} bill attachment(s)`);
  }
  if ((await h.columns("order_confirmations")).has("signed_contract_url")) {
    const r = await h.run(`
      INSERT INTO attachments (id, entity_type, entity_id, kind, file_name, storage, storage_key, url, created_at)
      SELECT 'att_' || substr(o.id, 1, 40) || '_po', 'ORDER', o.id, 'CLIENT_PO', 'Signed PO / Contract', 'LOCAL', o.signed_contract_url, o.signed_contract_url, o.created_at
      FROM order_confirmations o
      WHERE o.signed_contract_url IS NOT NULL AND o.signed_contract_url <> ''
        AND NOT EXISTS (SELECT 1 FROM attachments a WHERE a.entity_type = 'ORDER' AND a.entity_id = o.id AND a.url = o.signed_contract_url)`);
    if (r.rowsAffected) h.log(`📎 moved ${r.rowsAffected} work-order PO/contract file(s)`);
  }

  // ── Bank details: one place only (company_bank_accounts) ──
  const cs = (await h.columns("company_settings")).has("account_number")
    ? (await h.all("SELECT bank_name, account_number, ifsc_code, branch, company_name FROM company_settings WHERE id='primary'"))[0]
    : null;
  if (cs?.account_number) {
    const exists = await h.all("SELECT 1 FROM company_bank_accounts WHERE account_number = ?", [cs.account_number]);
    if (!exists.length) {
      const hasDefault = (await h.all("SELECT 1 FROM company_bank_accounts WHERE is_default = 1")).length > 0;
      await h.run(
        `INSERT INTO company_bank_accounts (id, account_nickname, bank_name, account_holder_name, account_number, ifsc_code, branch, is_default)
         VALUES (?, 'Primary (from settings)', ?, ?, ?, ?, ?, ?)`,
        [newId("bank"), cs.bank_name || "Bank", cs.company_name || "Kandhan Groups", cs.account_number, cs.ifsc_code || "", cs.branch, hasDefault ? 0 : 1]
      );
      h.log("🏦 moved bank details from Company Settings into Bank Accounts");
    }
  }

  // ── Uniqueness guarantees ──
  await h.index("uq_clients_code", "clients(client_code)", true);
  await h.index("uq_enquiries_number", "enquiries(enquiry_number)", true);
  await h.index("uq_gst_period", "gst_monthly_reconciliations(filing_year, filing_month)", true);
  await h.index("idx_followups_entity", "followups(entity_type, entity_id)");
}
