"use client";

import { use } from "react";
import QuoteEditor from "@/components/admin/quotes/QuoteEditor";

/** Edit = change the current version in place (same number). */
export default function EditQuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <QuoteEditor mode="edit" quoteId={id} />;
}
