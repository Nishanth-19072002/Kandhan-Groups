import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * Fixed-window limiter stored in the database, so it holds across every serverless
 * instance (an in-memory Map resets on each cold start and is per-instance).
 * Returns { ok, retryAfterSec }. Fails open if the DB is unreachable.
 */
export async function rateLimit(key: string, limit: number, windowSec: number) {
  const now = Math.floor(Date.now() / 1000);
  const windowStart = now - (now % windowSec);
  try {
    const rows = await db.all<{ count: number }>(sql`
      INSERT INTO rate_limits (key, window_start, count) VALUES (${key}, ${windowStart}, 1)
      ON CONFLICT(key) DO UPDATE SET
        count = CASE WHEN rate_limits.window_start = excluded.window_start THEN rate_limits.count + 1 ELSE 1 END,
        window_start = excluded.window_start
      RETURNING count
    `);
    const count = Number(rows[0]?.count || 0);
    return { ok: count <= limit, retryAfterSec: windowStart + windowSec - now };
  } catch (e) {
    console.warn("[rateLimit] skipped:", e);
    return { ok: true, retryAfterSec: 0 };
  }
}

export function clientIp(req: Request) {
  return (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
}
