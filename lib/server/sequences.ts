import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type DbOrTx = typeof db | Tx;

/** FY-based series, plus "C" (client codes) which never resets. */
export type DocType = "ENQ" | "Q" | "SO" | "INV" | "PI" | "PO" | "PB" | "VP" | "ST" | "SE" | "C";

/** Today's date (YYYY-MM-DD) in India Standard Time. */
export function todayIST(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

/** Indian financial year label for a date, e.g. 2026-11-30 -> "26-27", 2027-02-10 -> "26-27". */
export function financialYear(dateStr?: string | null): string {
  const d = dateStr && /^\d{4}-\d{2}-\d{2}/.test(dateStr) ? dateStr : todayIST();
  const year = Number(d.slice(0, 4));
  const month = Number(d.slice(5, 7));
  const start = month >= 4 ? year : year - 1;
  return `${String(start % 100).padStart(2, "0")}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/**
 * Atomically allocates the next number for a document series, e.g. "KG/INV/26-27/001".
 * Must be called inside the same transaction that inserts the document, so a failed
 * insert rolls the counter back and the series stays gap-free (required for GST invoices).
 * Format stays within the 16-character GST invoice-number limit.
 */
export async function nextDocumentNumber(
  tx: DbOrTx,
  type: DocType,
  opts: { date?: string | null; prefix?: string | null } = {}
): Promise<string> {
  const fy = financialYear(opts.date);
  const global = type === "C";
  const key = global ? "C" : `${type}:${fy}`;
  const rows = await tx.all<{ last_value: number }>(sql`
    INSERT INTO document_sequences (key, last_value) VALUES (${key}, 1)
    ON CONFLICT(key) DO UPDATE SET last_value = last_value + 1
    RETURNING last_value
  `);
  const seq = Number(rows[0]?.last_value);
  if (!seq) throw new Error(`Could not allocate number for ${key}`);
  const prefix = (opts.prefix || "KG").replace(/[^A-Za-z0-9]/g, "").slice(0, 4) || "KG";
  return global
    ? `${prefix}/C/${String(seq).padStart(4, "0")}`
    : `${prefix}/${type}/${fy}/${String(seq).padStart(3, "0")}`;
}
