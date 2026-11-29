"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import QuoteEditor from "@/components/admin/quotes/QuoteEditor";

function NewQuote() {
  const enquiryId = useSearchParams().get("enquiryId");
  return <QuoteEditor mode="new" enquiryId={enquiryId} />;
}

export default function NewQuotationPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading…</div>}>
      <NewQuote />
    </Suspense>
  );
}
