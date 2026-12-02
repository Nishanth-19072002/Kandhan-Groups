"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import InvoiceEditor from "@/components/admin/invoices/InvoiceEditor";

function NewInvoice() {
  const sp = useSearchParams();
  return <InvoiceEditor mode="new" initialOrderId={sp.get("orderId")} initialType={sp.get("type")} />;
}

export default function NewInvoicePage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading…</div>}>
      <NewInvoice />
    </Suspense>
  );
}
