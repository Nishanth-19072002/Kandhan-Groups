export const id = "012_purchases";
export const description =
  "Purchases: purchase orders (optional), purchase bills with items, vendor payments with advances / part payments (allocated to bills), TDS";

/**
 * Vendors are the business contacts (network_contacts).
 * Bill → paid / balance / status are worked out from vendor_payment_allocations, which the app
 * recalculates per vendor after every change (payments settle the oldest bills first unless a bill is chosen).
 */
export async function up(client, h) {
  // ── Contacts become vendors: group optional (a group delete must never delete a vendor with bills) ──
  if (await h.tableExists("network_contacts")) {
    const [{ sql: ddl }] = await h.all("SELECT sql FROM sqlite_master WHERE type='table' AND name='network_contacts'");
    if (/group_id\s+TEXT\s+NOT\s+NULL/i.test(ddl) || /ON DELETE CASCADE/i.test(ddl)) {
      const target = [
        "id", "group_id", "firm_name", "contact_person", "phone", "alternate_phone", "email", "city", "area_locality", "full_address",
        "standard_rate", "rate_unit", "payment_terms", "description", "rating", "tier_level", "gstin", "is_active", "created_at", "updated_at",
      ];
      const have = await h.columns("network_contacts");
      const cols = target.filter((c) => have.has(c)).join(", ");
      const before = Number((await h.all("SELECT count(*) n FROM network_contacts"))[0].n);
      await client.migrate([
        "DROP TABLE IF EXISTS network_contacts__new",
        `CREATE TABLE network_contacts__new (
          id TEXT PRIMARY KEY NOT NULL,
          group_id TEXT REFERENCES network_groups(id) ON DELETE SET NULL,
          firm_name TEXT,
          contact_person TEXT NOT NULL,
          phone TEXT NOT NULL,
          alternate_phone TEXT,
          email TEXT,
          city TEXT NOT NULL DEFAULT '',
          area_locality TEXT,
          full_address TEXT,
          standard_rate TEXT,
          rate_unit TEXT,
          payment_terms TEXT,
          description TEXT,
          rating INTEGER DEFAULT 5,
          tier_level TEXT DEFAULT 'TIER_1',
          gstin TEXT,
          is_active INTEGER DEFAULT 1,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )`,
        `INSERT INTO network_contacts__new (${cols}) SELECT ${cols} FROM network_contacts`,
        "DROP TABLE network_contacts",
        "ALTER TABLE network_contacts__new RENAME TO network_contacts",
        "CREATE INDEX IF NOT EXISTS idx_contacts_group ON network_contacts(group_id)",
      ]);
      const after = Number((await h.all("SELECT count(*) n FROM network_contacts"))[0].n);
      if (after !== before) throw new Error(`network_contacts row count changed ${before} → ${after}`);
      h.log(`network_contacts: group now optional (${after} contacts kept)`);
    }
  } else {
    await h.run(`CREATE TABLE network_contacts (
      id TEXT PRIMARY KEY NOT NULL, group_id TEXT, firm_name TEXT, contact_person TEXT NOT NULL, phone TEXT NOT NULL,
      alternate_phone TEXT, email TEXT, city TEXT NOT NULL DEFAULT '', area_locality TEXT, full_address TEXT, standard_rate TEXT,
      rate_unit TEXT, payment_terms TEXT, description TEXT, rating INTEGER DEFAULT 5, tier_level TEXT DEFAULT 'TIER_1', gstin TEXT,
      is_active INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  }
  // The Trade Network's item tables, if this database never got them
  await h.run(`CREATE TABLE IF NOT EXISTS network_categories (
    id TEXT PRIMARY KEY NOT NULL,
    department TEXT NOT NULL DEFAULT 'MATERIALS',
    name TEXT NOT NULL UNIQUE,
    aliases TEXT,
    default_unit TEXT DEFAULT 'per bag',
    description TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  await h.run(`CREATE TABLE IF NOT EXISTS contact_supplies (
    id TEXT PRIMARY KEY NOT NULL,
    contact_id TEXT NOT NULL REFERENCES network_contacts(id) ON DELETE CASCADE,
    category_id TEXT NOT NULL REFERENCES network_categories(id) ON DELETE CASCADE,
    brand_or_specs TEXT,
    standard_rate TEXT,
    rate_unit TEXT,
    notes TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);

  await h.run(`CREATE TABLE IF NOT EXISTS purchase_orders (
    id TEXT PRIMARY KEY NOT NULL,
    po_number TEXT NOT NULL UNIQUE,
    vendor_id TEXT NOT NULL REFERENCES network_contacts(id),
    order_confirmation_id TEXT REFERENCES order_confirmations(id),
    po_date TEXT NOT NULL,
    delivery_address TEXT,
    terms TEXT,
    taxable_value REAL NOT NULL DEFAULT 0,
    cgst_amount REAL NOT NULL DEFAULT 0,
    sgst_amount REAL NOT NULL DEFAULT 0,
    igst_amount REAL NOT NULL DEFAULT 0,
    total_amount REAL NOT NULL DEFAULT 0,
    vendor_name TEXT,
    vendor_gstin TEXT,
    status TEXT NOT NULL DEFAULT 'OPEN',
    created_by_user_id TEXT REFERENCES users(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  await h.run(`CREATE TABLE IF NOT EXISTS purchase_order_items (
    id TEXT PRIMARY KEY NOT NULL,
    purchase_order_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    item_order INTEGER NOT NULL DEFAULT 0,
    description TEXT NOT NULL,
    hsn_sac_code TEXT,
    unit TEXT,
    quantity REAL NOT NULL DEFAULT 1,
    unit_rate REAL NOT NULL,
    gst_rate REAL NOT NULL DEFAULT 0,
    amount REAL NOT NULL
  )`);
  await h.run(`CREATE TABLE IF NOT EXISTS purchase_bills (
    id TEXT PRIMARY KEY NOT NULL,
    bill_number TEXT NOT NULL UNIQUE,
    vendor_id TEXT NOT NULL REFERENCES network_contacts(id),
    vendor_bill_no TEXT,
    bill_date TEXT NOT NULL,
    purchase_order_id TEXT REFERENCES purchase_orders(id),
    order_confirmation_id TEXT REFERENCES order_confirmations(id),
    has_gst INTEGER NOT NULL DEFAULT 1,
    itc_eligible INTEGER NOT NULL DEFAULT 1,
    taxable_value REAL NOT NULL DEFAULT 0,
    cgst_amount REAL NOT NULL DEFAULT 0,
    sgst_amount REAL NOT NULL DEFAULT 0,
    igst_amount REAL NOT NULL DEFAULT 0,
    round_off REAL NOT NULL DEFAULT 0,
    total_amount REAL NOT NULL,
    amount_paid REAL NOT NULL DEFAULT 0,
    balance_amount REAL NOT NULL DEFAULT 0,
    payment_status TEXT NOT NULL DEFAULT 'UNPAID',
    vendor_name TEXT,
    vendor_gstin TEXT,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'ENTERED',
    created_by_user_id TEXT REFERENCES users(id),
    verified_by_user_id TEXT REFERENCES users(id),
    verified_at TEXT,
    cancelled_at TEXT,
    cancel_reason TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  await h.run(`CREATE TABLE IF NOT EXISTS purchase_bill_items (
    id TEXT PRIMARY KEY NOT NULL,
    purchase_bill_id TEXT NOT NULL REFERENCES purchase_bills(id) ON DELETE CASCADE,
    item_order INTEGER NOT NULL DEFAULT 0,
    description TEXT NOT NULL,
    hsn_sac_code TEXT,
    unit TEXT,
    quantity REAL NOT NULL DEFAULT 1,
    unit_rate REAL NOT NULL,
    gst_rate REAL NOT NULL DEFAULT 0,
    amount REAL NOT NULL
  )`);
  await h.run(`CREATE TABLE IF NOT EXISTS vendor_payments (
    id TEXT PRIMARY KEY NOT NULL,
    voucher_number TEXT NOT NULL UNIQUE,
    vendor_id TEXT NOT NULL REFERENCES network_contacts(id),
    payment_date TEXT NOT NULL,
    amount REAL NOT NULL,
    tds_amount REAL NOT NULL DEFAULT 0,
    payment_mode TEXT NOT NULL DEFAULT 'NEFT_RTGS',
    reference_number TEXT,
    notes TEXT,
    purchase_bill_id TEXT REFERENCES purchase_bills(id),
    order_confirmation_id TEXT REFERENCES order_confirmations(id),
    created_by_user_id TEXT REFERENCES users(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  await h.run(`CREATE TABLE IF NOT EXISTS vendor_payment_allocations (
    id TEXT PRIMARY KEY NOT NULL,
    vendor_payment_id TEXT NOT NULL REFERENCES vendor_payments(id) ON DELETE CASCADE,
    purchase_bill_id TEXT NOT NULL REFERENCES purchase_bills(id) ON DELETE CASCADE,
    amount REAL NOT NULL
  )`);

  await h.index("idx_po_vendor", "purchase_orders(vendor_id)");
  await h.index("idx_po_order", "purchase_orders(order_confirmation_id)");
  await h.index("idx_po_items", "purchase_order_items(purchase_order_id)");
  await h.index("idx_pb_vendor", "purchase_bills(vendor_id)");
  await h.index("idx_pb_order", "purchase_bills(order_confirmation_id)");
  await h.index("idx_pb_date", "purchase_bills(bill_date)");
  await h.index("idx_pb_items", "purchase_bill_items(purchase_bill_id)");
  await h.index("idx_vp_vendor", "vendor_payments(vendor_id)");
  await h.index("idx_vpa_payment", "vendor_payment_allocations(vendor_payment_id)");
  await h.index("idx_vpa_bill", "vendor_payment_allocations(purchase_bill_id)");
  // The same vendor bill can't be entered twice (cancelled ones don't count)
  await h.run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_bill_no ON purchase_bills(vendor_id, vendor_bill_no)
    WHERE vendor_bill_no IS NOT NULL AND vendor_bill_no <> '' AND status <> 'CANCELLED'`);
}
