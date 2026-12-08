"use client";

import OrdersList from "@/components/admin/orders/OrdersList";

/** Confirmed Orders — its own menu item; only sales orders that have been confirmed. */
export default function ConfirmedOrdersPage() {
  return <OrdersList confirmedOnly />;
}
