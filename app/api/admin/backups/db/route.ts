import { NextResponse } from "next/server";
import { client } from "@/lib/db";
import { handler } from "@/lib/server/api";

const SKIP = new Set(["rate_limits"]);

function sqlValue(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number" || typeof v === "bigint") return String(v);
  if (typeof v === "boolean") return v ? "1" : "0";
  if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) {
    const bytes = new Uint8Array(v instanceof ArrayBuffer ? v : v.buffer);
    return `X'${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}'`;
  }
  return `'${String(v).replace(/'/g, "''")}'`;
}

/**
 * Restorable SQL dump of the LIVE database (works on Turso in production, not just the
 * local file). Restore with:  sqlite3 restored.db < kandhan_groups_backup.sql
 */
export const GET = handler({ permission: "backups.access" }, async () => {
  const objects = (
    await client.execute(
      "SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, name"
    )
  ).rows.map((r) => ({ type: String(r.type), name: String(r.name), sql: String(r.sql) }));

  const out: string[] = [
    `-- Kandhan Groups database backup — ${new Date().toISOString()}`,
    "PRAGMA foreign_keys=OFF;",
    "BEGIN TRANSACTION;",
  ];
  const tables = objects.filter((o) => o.type === "table" && !SKIP.has(o.name));
  for (const t of tables) {
    out.push(`\n${t.sql};`);
    const rows = await client.execute(`SELECT * FROM "${t.name}"`);
    if (!rows.rows.length) continue;
    const cols = rows.columns.map((c) => `"${c}"`).join(", ");
    for (const row of rows.rows) {
      out.push(`INSERT INTO "${t.name}" (${cols}) VALUES (${rows.columns.map((c) => sqlValue(row[c])).join(", ")});`);
    }
  }
  for (const o of objects.filter((x) => x.type !== "table")) out.push(`${o.sql};`);
  out.push("COMMIT;", "PRAGMA foreign_keys=ON;", "");

  const today = new Date().toISOString().split("T")[0];
  return new NextResponse(out.join("\n"), {
    headers: {
      "Content-Type": "application/sql; charset=utf-8",
      "Content-Disposition": `attachment; filename="kandhan_groups_backup_${today}.sql"`,
      "Cache-Control": "no-store",
    },
  });
});
