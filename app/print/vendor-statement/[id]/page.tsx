"use client";

import { Suspense, use } from "react";
import { useSearchParams } from "next/navigation";
import PrintSheet from "@/components/admin/PrintSheet";
import VendorStatementDocument, { useVendorStatement } from "@/components/admin/purchases/VendorStatement";

function PrintStatement({ id }: { id: string }) {
  const embedded = useSearchParams().get("embed") === "1";
  const { data, company, error } = useVendorStatement(id);
  if (error) return <div className="p-8 text-sm text-rose-700">{error}. Please sign in to the admin first.</div>;
  if (!data) return <div className="p-8 text-sm text-slate-500">Preparing statement…</div>;
  const name = (data.vendor.firmName || data.vendor.contactPerson || "Vendor").replace(/[^\w ]+/g, "").trim();
  return (
    <PrintSheet ready title={`Statement - ${name}`} embedded={embedded}>
      <VendorStatementDocument data={data} company={company} printable />
    </PrintSheet>
  );
}

export default function PrintVendorStatementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={null}>
      <PrintStatement id={id} />
    </Suspense>
  );
}
