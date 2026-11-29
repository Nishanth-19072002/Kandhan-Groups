export const id = "004_simple_enquiry_status";
export const description = "Enquiry status becomes automatic: OPEN → QUOTATION_SENT → CONFIRMED, or CANCELLED";

export async function up(client, h) {
  // Old manual "lost" leads become CANCELLED
  const lost = await h.run(`UPDATE enquiries SET status = 'CANCELLED' WHERE status = 'LOST'`);
  // Everything else is recalculated from the documents that actually exist
  const derived = await h.run(`
    UPDATE enquiries SET status = CASE
      WHEN EXISTS (SELECT 1 FROM order_confirmations o WHERE o.enquiry_id = enquiries.id) THEN 'CONFIRMED'
      WHEN EXISTS (SELECT 1 FROM quotations q WHERE q.enquiry_id = enquiries.id AND q.status <> 'DECLINED') THEN 'QUOTATION_SENT'
      ELSE 'OPEN'
    END
    WHERE status <> 'CANCELLED'`);
  h.log(`${lost.rowsAffected} lost → CANCELLED, ${derived.rowsAffected} recalculated from their quotations / work orders`);
  const left = await h.all(`SELECT status, count(*) n FROM enquiries GROUP BY status`);
  h.log("now:", left.map((r) => `${r.status}=${r.n}`).join(", "));
}
