"use client";

import OrdersList from "@/components/admin/orders/OrdersList";

/** Every sales order — confirmed ones stay here too (status "Confirmed"). */
export default function SalesOrdersPage() {
  return <OrdersList />;
}
