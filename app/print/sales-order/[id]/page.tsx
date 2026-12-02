"use client";

import { Suspense, use } from "react";
import { useSearchParams } from "next/navigation";
import PrintSheet from "@/components/admin/PrintSheet";
import QuoteDocument from "@/components/admin/quotes/QuoteDocument";
import { useSalesOrder } from "@/components/admin/orders/useSalesOrder";
import { quoteLabel } from "@/lib/format";

function PrintSalesOrder({ id }: { id: string }) {
  const embedded = useSearchParams().get("embed") === "1";
  const { data, error } = useSalesOrder(id);
  if (error) return <div className="p-8 text-sm text-rose-700">{error}. Please sign in to the admin first.</div>;
  if (!data) return <div className="p-8 text-sm text-slate-500">Preparing sales order…</div>;
  return (
    <PrintSheet ready title={data.orderNumber.replace(/\//g, "-")} embedded={embedded}>
      <QuoteDocument
        title="SALES ORDER"
        numberLabel={data.orderNumber}
        refs={[
          { label: "Quotation", value: quoteLabel(data.quoteNumber, data.quoteRevision) },
          ...(data.clientPoReference ? [{ label: "Client PO", value: data.clientPoReference }] : []),
        ]}
        company={data.company}
        client={data.client}
        quoteNumber={data.quoteNumber}
        revision={data.quoteRevision}
        date={data.confirmedOn}
        lines={data.lines}
        totals={data.totals}
        terms={data.terms}
        bank={data.bank}
      />
    </PrintSheet>
  );
}

export default function PrintSalesOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={null}>
      <PrintSalesOrder id={id} />
    </Suspense>
  );
}
