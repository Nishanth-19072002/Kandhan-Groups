import { NextResponse } from "next/server";
import { client } from "@/lib/db";
import { handler } from "@/lib/server/api";

// Throw-away / secret data that a business backup should not contain
const SKIP_TABLES = new Set(["rate_limits", "sqlite_sequence", "_litestream_seq", "_litestream_lock", "libsql_wasm_func_table"]);
const SECRET_COLUMNS: Record<string, string[]> = { users: ["password_hash"] };

/**
 * Full JSON export of EVERY table (discovered from the schema, so new tables are never
 * missed). File contents live in Blob storage and are listed in `attachments`.
 */
export const GET = handler({ permission: "backups.access" }, async () => {
  const tables = (
    await client.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  ).rows
    .map((r) => String(r.name))
    .filter((t) => !SKIP_TABLES.has(t));

  const results = await Promise.all(tables.map((t) => client.execute(`SELECT * FROM "${t}"`)));
  const dump: Record<string, unknown> = { exportedAt: new Date().toISOString(), format: "kandhan-groups-backup/v2", tables: {} };
  const counts: Record<string, number> = {};
  tables.forEach((t, i) => {
    const hide = SECRET_COLUMNS[t] || [];
    const rows = results[i].rows.map((row) => {
      const o: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(row)) if (!hide.includes(k)) o[k] = typeof v === "bigint" ? Number(v) : v;
      return o;
    });
    (dump.tables as Record<string, unknown>)[t] = rows;
    counts[t] = rows.length;
  });
  dump.rowCounts = counts;

  const today = new Date().toISOString().split("T")[0];
  return new NextResponse(JSON.stringify(dump, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="kandhan_groups_backup_${today}.json"`,
    },
  });
});
