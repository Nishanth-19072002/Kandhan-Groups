export const id = "006_discount_percent";
export const description = "Quotation discount is entered as a percentage (amount is derived from it)";

export async function up(client, h) {
  await h.addColumn("quotation_revisions", "discount_percent", "REAL NOT NULL DEFAULT 0");
  // Existing discounts were typed as amounts: store the equivalent % so editing shows the right value
  const r = await h.run(`UPDATE quotation_revisions
    SET discount_percent = ROUND(discount_amount * 100.0 / subtotal, 2)
    WHERE discount_amount > 0 AND subtotal > 0 AND discount_percent = 0`);
  h.log(`${r.rowsAffected} existing discount(s) converted to %`);
}
