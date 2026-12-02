/**
 * Versioned database migrations (replaces the one-off scripts in scratch/).
 *
 *   npm run db:migrate                 local kandhan_dev.db
 *   npm run db:migrate -- --db file:x  a specific local file
 *   npm run db:migrate:prod            Turso (TURSO_DATABASE_URL in .env.local) — BEFORE deploying code
 *   npm run db:migrate:prod:post       Turso clean-up steps — AFTER the new code is live
 *   add --status to only list what is applied / pending
 *
 * Each file in /migrations exports { id, description, postDeploy?, up(client, h) }.
 * "Expand" migrations only add things, so the old and new code both keep working while
 * you deploy. "Contract" (postDeploy) migrations remove what the new code no longer uses.
 * Applied ids are recorded in the schema_migrations table; every migration is also written
 * to be idempotent, so re-running is always safe.
 */
import { createClient } from "@libsql/client";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";

const args = process.argv.slice(2);
const isCi = args.includes("--ci");
const isProd = args.includes("--prod") || isCi;
const runPost = args.includes("--post-deploy");
const statusOnly = args.includes("--status");
const dbIdx = args.indexOf("--db");

/*
 * --ci = automatic run inside the Vercel build (package.json "build").
 * Runs ONLY for production deploys, using the TURSO_* variables set in Vercel.
 * Preview/branch deploys and local `npm run build` skip it, so unfinished code
 * can never change the live database. Post-deploy (clean-up) steps are never run here.
 */
if (isCi) {
  if (process.env.VERCEL_ENV !== "production") {
    console.log(`▶ Migrations skipped (${process.env.VERCEL ? `Vercel ${process.env.VERCEL_ENV} deploy` : "not a Vercel production build"}).`);
    process.exit(0);
  }
  if (!process.env.TURSO_DATABASE_URL) {
    console.error("✖ TURSO_DATABASE_URL is not set in Vercel → Settings → Environment Variables (Production).");
    process.exit(1);
  }
}

let url = "file:kandhan_dev.db";
let authToken;
if (isCi) {
  url = process.env.TURSO_DATABASE_URL;
  authToken = process.env.TURSO_AUTH_TOKEN;
} else if (isProd) {
  dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
  // PROD_* keys let .env.local keep local dev on kandhan_dev.db while still migrating production
  url = process.env.PROD_TURSO_DATABASE_URL || process.env.TURSO_DATABASE_URL;
  authToken = process.env.PROD_TURSO_AUTH_TOKEN || process.env.TURSO_AUTH_TOKEN;
  if (!url) throw new Error("Set PROD_TURSO_DATABASE_URL (or TURSO_DATABASE_URL) in .env.local");
} else if (dbIdx >= 0) {
  url = args[dbIdx + 1];
}

const client = createClient({ url, authToken });

// ── helpers shared with migration files ──
const h = {
  log: (...a) => console.log("   ", ...a),
  async tableExists(t) {
    const r = await client.execute({ sql: "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", args: [t] });
    return r.rows.length > 0;
  },
  async columns(t) {
    const r = await client.execute(`PRAGMA table_info("${t}")`);
    return new Set(r.rows.map((x) => x.name));
  },
  async addColumn(t, name, ddl) {
    if (!(await h.tableExists(t))) return h.log(`- skip ${t}.${name} (no table)`);
    if ((await h.columns(t)).has(name)) return;
    await client.execute(`ALTER TABLE "${t}" ADD COLUMN ${name} ${ddl}`);
    h.log(`+ ${t}.${name}`);
  },
  async dropColumn(t, name) {
    if (!(await h.tableExists(t)) || !(await h.columns(t)).has(name)) return;
    await client.execute(`ALTER TABLE "${t}" DROP COLUMN ${name}`);
    h.log(`- ${t}.${name}`);
  },
  async index(name, on, unique = false) {
    const table = on.split("(")[0].trim();
    if (!(await h.tableExists(table))) return h.log(`- skip ${name} (no ${table})`);
    if (unique) {
      const cols = on.slice(on.indexOf("(") + 1, on.lastIndexOf(")"));
      const dup = await client.execute(
        `SELECT ${cols}, count(*) n FROM ${table} WHERE ${cols.split(",").map((c) => `${c.trim()} IS NOT NULL`).join(" AND ")} GROUP BY ${cols} HAVING n > 1 LIMIT 5`
      );
      if (dup.rows.length) {
        h.log(`! ${name} NOT created — duplicates in ${table}:`, JSON.stringify(dup.rows));
        return;
      }
    }
    await client.execute(`CREATE ${unique ? "UNIQUE " : ""}INDEX IF NOT EXISTS ${name} ON ${on}`);
  },
  async all(sql, args = []) {
    return (await client.execute({ sql, args })).rows;
  },
  async run(sql, args = []) {
    return client.execute({ sql, args });
  },
  /** Financial year label "26-27" for a YYYY-MM-DD (or ISO / "YYYY-MM-DD HH:MM:SS") date. */
  fy(dateStr) {
    const d = String(dateStr || new Date().toISOString()).slice(0, 10);
    const y = Number(d.slice(0, 4));
    const m = Number(d.slice(5, 7));
    const start = m >= 4 ? y : y - 1;
    return `${String(start % 100).padStart(2, "0")}-${String((start + 1) % 100).padStart(2, "0")}`;
  },
  async docPrefix() {
    try {
      const r = await h.all("SELECT doc_prefix FROM company_settings WHERE id='primary'");
      return String(r[0]?.doc_prefix || "KG").replace(/[^A-Za-z0-9]/g, "").slice(0, 4) || "KG";
    } catch {
      return "KG";
    }
  },
  /** Same logic as lib/server/sequences.ts nextDocumentNumber, for backfills. */
  async nextNumber(type, dateStr) {
    const prefix = await h.docPrefix();
    const global = type === "C";
    const key = global ? "C" : `${type}:${h.fy(dateStr)}`;
    const r = await h.all(
      `INSERT INTO document_sequences (key, last_value) VALUES (?, 1)
       ON CONFLICT(key) DO UPDATE SET last_value = last_value + 1 RETURNING last_value`,
      [key]
    );
    const seq = Number(r[0].last_value);
    return global ? `${prefix}/C/${String(seq).padStart(4, "0")}` : `${prefix}/${type}/${h.fy(dateStr)}/${String(seq).padStart(3, "0")}`;
  },
  client,
};

// ── runner ──
await client.execute(`CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  description TEXT,
  applied_at TEXT DEFAULT CURRENT_TIMESTAMP
)`);
const applied = new Set((await h.all("SELECT id FROM schema_migrations")).map((r) => r.id));

const dir = path.resolve(process.cwd(), "migrations");
const files = fs.readdirSync(dir).filter((f) => /^\d+_.+\.mjs$/.test(f)).sort();
const migrations = [];
for (const f of files) migrations.push({ file: f, ...(await import(pathToFileURL(path.join(dir, f)).href)) });

console.log(`\n▶ Database: ${isProd ? "PRODUCTION (Turso)" : url}${runPost ? "  [post-deploy]" : ""}\n`);

if (statusOnly) {
  for (const m of migrations) console.log(`  ${applied.has(m.id) ? "✓" : "·"} ${m.id}${m.postDeploy ? " (post-deploy)" : ""} — ${m.description}`);
  process.exit(0);
}

let ran = 0;
for (const m of migrations) {
  if (applied.has(m.id)) continue;
  if (m.postDeploy && !runPost) {
    console.log(`  ⏸ ${m.id} is a post-deploy step — run with --post-deploy after the new code is live`);
    continue;
  }
  console.log(`  ▶ ${m.id} — ${m.description}`);
  await m.up(client, h);
  await h.run("INSERT INTO schema_migrations (id, description) VALUES (?, ?)", [m.id, m.description]);
  console.log(`  ✓ ${m.id}\n`);
  ran++;
}

const fk = (await client.execute("PRAGMA foreign_key_check")).rows;
console.log(fk.length ? `  ! foreign key problems: ${JSON.stringify(fk.slice(0, 10))}` : "  ✓ foreign key check clean");
console.log(ran ? `\n✅ Applied ${ran} migration(s).\n` : "\n✅ Already up to date.\n");
client.close();
