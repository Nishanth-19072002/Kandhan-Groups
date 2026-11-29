"use client";

import { use } from "react";
import QuoteEditor from "@/components/admin/quotes/QuoteEditor";

/** Revise = save as the next version (R1, R2 …); earlier versions stay unchanged. */
export default function ReviseQuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <QuoteEditor mode="revise" quoteId={id} />;
}
