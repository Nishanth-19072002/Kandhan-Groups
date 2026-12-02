export const id = "009_invoice_po_tin_shipto";
export const description = "Invoices: client PO number, TIN, and ship-to (same as billing or a separate address)";

export async function up(client, h) {
  await h.addColumn("sales_invoices", "client_po_number", "TEXT");
  await h.addColumn("sales_invoices", "buyer_tin", "TEXT");
  await h.addColumn("sales_invoices", "ship_to_same", "INTEGER NOT NULL DEFAULT 1");
  await h.addColumn("sales_invoices", "ship_to_name", "TEXT");
  await h.addColumn("sales_invoices", "ship_to_address", "TEXT");
  // Existing invoices: take the PO number from their sales order
  const r = await h.run(`UPDATE sales_invoices SET client_po_number =
      (SELECT o.client_po_reference FROM order_confirmations o WHERE o.id = sales_invoices.order_confirmation_id)
    WHERE client_po_number IS NULL AND order_confirmation_id IS NOT NULL`);
  if (r.rowsAffected) h.log(`${r.rowsAffected} invoice(s) given their sales order's PO number`);
}
