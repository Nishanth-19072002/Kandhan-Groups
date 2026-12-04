"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import BillEditor from "@/components/admin/purchases/BillEditor";

function NewBill() {
  const sp = useSearchParams();
  return <BillEditor fromPoId={sp.get("po")} presetVendor={sp.get("vendor")} presetSite={sp.get("site")} />;
}

export default function NewBillPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading…</div>}>
      <NewBill />
    </Suspense>
  );
}
