export const id = "016_site_expenses";
export const description =
  "Site Expenses: sites (optionally linked to a sales order), people assigned to each site, and one ledger of advances / expenses / settlements / returns with proofs";

/**
 * A person's balance on a site = advances + settlements − expenses − returns (rejected entries don't count).
 * Positive = cash still with them; negative = they spent their own money and are owed. Never stored — always summed.
 */
export async function up(client, h) {
  await h.run(`CREATE TABLE IF NOT EXISTS expense_sites (
    id TEXT PRIMARY KEY NOT NULL,
    site_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    location TEXT,
    order_confirmation_id TEXT REFERENCES order_confirmations(id),
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    created_by_user_id TEXT REFERENCES users(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    closed_at TEXT
  )`);
  await h.index("idx_expense_sites_order", "expense_sites(order_confirmation_id)");
  await h.run(`CREATE TABLE IF NOT EXISTS expense_site_members (
    site_id TEXT NOT NULL REFERENCES expense_sites(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id),
    added_at TEXT DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (site_id, user_id)
  )`);
  await h.index("idx_expense_members_user", "expense_site_members(user_id)");
  await h.run(`CREATE TABLE IF NOT EXISTS site_expense_entries (
    id TEXT PRIMARY KEY NOT NULL,
    voucher_number TEXT NOT NULL UNIQUE,
    site_id TEXT NOT NULL REFERENCES expense_sites(id),
    user_id TEXT NOT NULL REFERENCES users(id),
    entry_type TEXT NOT NULL,
    amount REAL NOT NULL,
    entry_date TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT,
    payment_mode TEXT,
    reference_number TEXT,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    verified INTEGER NOT NULL DEFAULT 0,
    verified_by_user_id TEXT REFERENCES users(id),
    verified_at TEXT,
    reject_reason TEXT,
    created_by_user_id TEXT REFERENCES users(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  await h.index("idx_site_entries_site", "site_expense_entries(site_id)");
  await h.index("idx_site_entries_user", "site_expense_entries(user_id)");
  await h.index("idx_site_entries_date", "site_expense_entries(entry_date)");
}
