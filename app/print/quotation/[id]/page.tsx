"use client";

import { Suspense, use } from "react";
import { useSearchParams } from "next/navigation";
import PrintSheet from "@/components/admin/PrintSheet";
import QuoteDocument from "@/components/admin/quotes/QuoteDocument";
import { useQuote } from "@/components/admin/quotes/useQuote";
import { quoteLabel } from "@/lib/format";

function PrintQuote({ id }: { id: string }) {
  const sp = useSearchParams();
  const rev = sp.get("revision");
  const { data, error } = useQuote(id, rev !== null && rev !== "" ? Number(rev) : null);

  if (error) return <div className="p-8 text-sm text-rose-700">{error}. Please sign in to the admin first.</div>;
  if (!data) return <div className="p-8 text-sm text-slate-500">Preparing quotation…</div>;

  return (
    <PrintSheet ready title={quoteLabel(data.quoteNumber, data.revision).replace(/\//g, "-")} embedded={sp.get("embed") === "1"}>
      <QuoteDocument
        company={data.company}
        client={data.client}
        quoteNumber={data.quoteNumber}
        revision={data.revision}
        date={data.revisionDate}
        enquiryNumber={data.enquiryNumber}
        lines={data.lines}
        totals={data.totals}
        scopeOfWork={data.scopeOfWork}
        terms={data.terms}
        bank={data.bank}
      />
    </PrintSheet>
  );
}

export default function PrintQuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={null}>
      <PrintQuote id={id} />
    </Suspense>
  );
}
