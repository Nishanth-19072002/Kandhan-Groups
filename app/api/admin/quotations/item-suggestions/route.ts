import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { handler } from "@/lib/server/api";

/**
 * Items used before (on quotations and invoices) whose description contains the typed text.
 * Most civil items are new each time, so this only suggests — typing a new item always works.
 */
export const GET = handler({}, async ({ req }) => {
  const sp = new URL(req.url).searchParams;
  const q = (sp.get("q") || "").trim();
  const purchase = sp.get("src") === "purchase";
  if (q.length < 2) return { items: [] };
  const like = `%${q.replace(/[%_]/g, "")}%`;
  // Purchases suggest from earlier bills / POs (with their GST %); sales from quotations / invoices
  const rows = purchase
    ? await db.all<{ description: string; unit: string | null; unit_rate: number; hsn_sac_code: string | null; cost_rate: number | null; gst_rate: number | null; at: string | null }>(sql`
    SELECT description, unit, unit_rate, hsn_sac_code, NULL AS cost_rate, gst_rate, at FROM (
      SELECT bi.description, bi.unit, bi.unit_rate, bi.hsn_sac_code, bi.gst_rate, b.created_at AS at
        FROM purchase_bill_items bi JOIN purchase_bills b ON b.id = bi.purchase_bill_id
       WHERE bi.description LIKE ${like}
      UNION ALL
      SELECT oi.description, oi.unit, oi.unit_rate, oi.hsn_sac_code, oi.gst_rate, o.created_at AS at
        FROM purchase_order_items oi JOIN purchase_orders o ON o.id = oi.purchase_order_id
       WHERE oi.description LIKE ${like}
    ) ORDER BY at DESC LIMIT 40`)
    : await db.all<{ description: string; unit: string | null; unit_rate: number; hsn_sac_code: string | null; cost_rate: number | null; gst_rate: number | null; at: string | null }>(sql`
    SELECT description, unit, unit_rate, hsn_sac_code, cost_rate, NULL AS gst_rate, at FROM (
      SELECT qi.description, qi.unit, qi.unit_rate, qi.hsn_sac_code, qi.cost_rate, r.created_at AS at
        FROM quotation_items qi JOIN quotation_revisions r ON r.id = qi.revision_id
       WHERE qi.description LIKE ${like}
      UNION ALL
      SELECT ii.description, ii.unit, ii.unit_rate, ii.hsn_sac_code, NULL AS cost_rate, i.created_at AS at
        FROM invoice_items ii JOIN sales_invoices i ON i.id = ii.invoice_id
       WHERE ii.description LIKE ${like}
    ) ORDER BY at DESC LIMIT 40`);
  const seen = new Set<string>();
  const items = [];
  for (const r of rows) {
    const key = r.description.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ description: r.description, unit: r.unit || "", unitRate: Number(r.unit_rate) || 0, hsnSacCode: r.hsn_sac_code || "", costRate: r.cost_rate ?? null, gstRate: r.gst_rate ?? null });
    if (items.length >= 8) break;
  }
  return { items };
});
