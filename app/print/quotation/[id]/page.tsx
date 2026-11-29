"use client";

import { Suspense, use, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import QuoteDocument from "@/components/admin/quotes/QuoteDocument";
import { useQuote } from "@/components/admin/quotes/useQuote";
import { quoteLabel } from "@/lib/format";

/** Clean, sidebar-free page for printing / saving the quotation as PDF. Data needs an admin login. */
function PrintQuote({ id }: { id: string }) {
  const rev = useSearchParams().get("revision");
  const { data, error } = useQuote(id, rev !== null ? Number(rev) : null);

  useEffect(() => {
    if (!data) return;
    document.title = quoteLabel(data.quoteNumber, data.revision).replace(/\//g, "-");
    const t = setTimeout(() => window.print(), 400); // let the logo load first
    return () => clearTimeout(t);
  }, [data]);

  if (error) return <div className="p-8 text-sm text-rose-700">{error}. Please sign in to the admin first.</div>;
  if (!data) return <div className="p-8 text-sm text-slate-500">Preparing quotation…</div>;

  return (
    <div className="min-h-screen bg-white">
      <div className="max-w-[210mm] mx-auto">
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
      </div>
      <style>{`@page { size: A4; margin: 12mm; } @media print { body { background: #fff !important; } }`}</style>
    </div>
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
