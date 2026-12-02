export const id = "010_invoice_terms";
export const description = "Invoices: terms & conditions (from the confirmed quotation for sales-order invoices)";

export async function up(client, h) {
  await h.addColumn("sales_invoices", "terms_and_conditions", "TEXT");
  // Existing sales-order invoices: take the terms of the confirmed quotation version
  const r = await h.run(`UPDATE sales_invoices SET terms_and_conditions =
      (SELECT r.terms_and_conditions FROM order_confirmations o
         JOIN quotation_revisions r ON r.id = o.confirmed_revision_id
        WHERE o.id = sales_invoices.order_confirmation_id)
    WHERE terms_and_conditions IS NULL AND order_confirmation_id IS NOT NULL`);
  if (r.rowsAffected) h.log(`${r.rowsAffected} invoice(s) given their quotation's terms`);
}
