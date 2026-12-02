"use client";

import { Suspense, use } from "react";
import { useSearchParams } from "next/navigation";
import PrintSheet from "@/components/admin/PrintSheet";
import InvoiceDocument from "@/components/admin/invoices/InvoiceDocument";
import { useInvoice } from "@/components/admin/invoices/useInvoice";

function PrintInvoice({ id }: { id: string }) {
  const embedded = useSearchParams().get("embed") === "1";
  const { data, error } = useInvoice(id);
  if (error) return <div className="p-8 text-sm text-rose-700">{error}. Please sign in to the admin first.</div>;
  if (!data) return <div className="p-8 text-sm text-slate-500">Preparing invoice…</div>;
  return (
    <PrintSheet ready title={data.doc.invoiceNumber.replace(/\//g, "-")} embedded={embedded}>
      <InvoiceDocument d={data.doc} />
    </PrintSheet>
  );
}

export default function PrintInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={null}>
      <PrintInvoice id={id} />
    </Suspense>
  );
}
