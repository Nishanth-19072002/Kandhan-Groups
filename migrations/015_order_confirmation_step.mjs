export const id = "015_order_confirmation_step";
export const description = "Sales orders: a separate 'Confirm order' step (date + who), so confirmed orders can be listed on their own";

export async function up(client, h) {
  await h.addColumn("order_confirmations", "order_confirmed_at", "TEXT");
  await h.addColumn("order_confirmations", "order_confirmed_by_user_id", "TEXT REFERENCES users(id)");
}
