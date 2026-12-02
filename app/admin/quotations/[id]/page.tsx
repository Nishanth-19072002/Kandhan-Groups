"use client";

import { Suspense, use, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import QuoteDocument from "@/components/admin/quotes/QuoteDocument";
import ConfirmQuoteDialog from "@/components/admin/quotes/ConfirmQuoteDialog";
import { useQuote } from "@/components/admin/quotes/useQuote";
import { printInPlace } from "@/components/admin/printInPlace";
import { inr, quoteLabel } from "@/lib/format";

const STATUS: Record<string, string> = {
  DRAFT: "Draft",
  PENDING_APPROVAL: "Pending approval",
  SENT_TO_CLIENT: "Sent to client",
  REVISED: "Revised",
  CONFIRMED: "Confirmed",
  DECLINED: "Declined",
};
const btn = "whitespace-nowrap px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50";
const btnPrimary = "whitespace-nowrap px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-sm font-bold text-slate-950";

export default function QuotationViewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading quotation…</div>}>
      <QuotationView id={id} />
    </Suspense>
  );
}

function QuotationView({ id }: { id: string }) {
  const router = useRouter();
  const initialRev = useSearchParams().get("revision");
  const [revision, setRevision] = useState<number | null>(initialRev !== null && initialRev !== "" ? Number(initialRev) : null);
  const { data, error, loading, reload } = useQuote(id, revision);
  const [confirming, setConfirming] = useState(false);
  const [printing, setPrinting] = useState(false);

  async function printQuote() {
    setPrinting(true);
    try {
      await printInPlace(`/print/quotation/${id}${revision !== null ? `?revision=${revision}` : ""}`);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setPrinting(false);
    }
  }

  if (error) return <div className="p-8 text-sm text-rose-700">{error}</div>;
  if (loading && !data) return <div className="p-8 text-sm text-slate-500">Loading quotation…</div>;
  if (!data) return null;

  const isCurrent = data.revision === data.currentRevision;
  const confirmed = data.status === "CONFIRMED";
  const label = quoteLabel(data.quoteNumber, data.revision);

  function shareWhatsApp() {
    if (!data) return;
    const phone = String(data.client.clientPhone || "").replace(/\D/g, "");
    const msg = `Dear ${data.client.clientName},\n\nPlease find our quotation ${label} for ₹${inr(data.totals.grandTotal)} (incl. GST).\n\nRegards,\n${data.company?.companyName || "Kandhan Groups"}`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, "_blank");
  }

  async function markSent() {
    const r = await fetch(`/api/admin/quotations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "SENT_TO_CLIENT" }) });
    if (!r.ok) alert((await r.json().catch(() => ({}))).error || "Could not update");
    reload();
  }

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <Link href="/admin/quotations" className="text-sm font-semibold text-slate-500 hover:text-slate-900">
            ← All quotations
          </Link>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight font-mono">{label}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600 mt-1">
            <span className="px-2.5 py-0.5 rounded-full border border-slate-300 text-xs font-bold">{STATUS[data.status] || data.status}</span>
            <span>
              {data.client.companyName || data.client.clientName} <span className="font-mono text-xs text-slate-500">{data.client.clientCode}</span>
            </span>
            {data.enquiryNumber && <span className="font-mono text-xs">Enquiry {data.enquiryNumber}</span>}
            {data.orderNumber && <span className="font-mono text-xs font-bold text-emerald-700">Sales order {data.orderNumber}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={printQuote} disabled={printing} className={btn}>
            {printing ? "Preparing…" : "Print / Save PDF"}
          </button>
          <button type="button" onClick={shareWhatsApp} className={btn}>
            Send on WhatsApp
          </button>
          {!confirmed && isCurrent && (
            <>
              {data.status !== "SENT_TO_CLIENT" && (
                <button type="button" onClick={markSent} className={btn}>
                  Mark as sent
                </button>
              )}
              <button type="button" onClick={() => router.push(`/admin/quotations/${id}/edit`)} className={btn}>
                Edit
              </button>
              <button type="button" onClick={() => router.push(`/admin/quotations/${id}/revise`)} className={btn}>
                Make revision {quoteLabel("", data.currentRevision + 1).replace(/^-/, "")}
              </button>
            </>
          )}
          {/* Any version the client accepted can be confirmed — not only the latest */}
          {!confirmed && (
            <button type="button" onClick={() => setConfirming(true)} className="whitespace-nowrap px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white">
              {isCurrent ? "Confirm quotation" : `Confirm this version (${data.revision === 0 ? "original" : `R${data.revision}`})`}
            </button>
          )}
          {confirmed && data.orderId && (
            <>
              <Link href={`/admin/orders/${data.orderId}`} className={btn}>
                View sales order {data.orderNumber}
              </Link>
              <Link href={`/admin/invoices/new?orderId=${data.orderId}`} className={btn}>
                Raise invoice
              </Link>
            </>
          )}
          <Link href={`/admin/file?type=QUOTATION&id=${id}`} className={btnPrimary}>
            View full details
          </Link>
        </div>
      </div>

      {/* Versions */}
      {data.revisions.length >= 1 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-3">
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-2">Versions</div>
          <div className="flex flex-wrap gap-2">
            {[...data.revisions]
              .sort((a, b) => a.revisionNumber - b.revisionNumber)
              .map((r) => (
                <button
                  key={r.revisionNumber}
                  type="button"
                  onClick={() => {
                    const next = r.revisionNumber === data.currentRevision ? null : r.revisionNumber;
                    setRevision(next);
                    router.replace(`/admin/quotations/${id}${next === null ? "" : `?revision=${next}`}`, { scroll: false });
                  }}
                  className={`text-left px-3 py-2 rounded-xl border text-sm ${
                    r.revisionNumber === data.revision ? "border-amber-400 bg-amber-50" : "border-slate-200 hover:bg-slate-50"
                  }`}
                  title={r.negotiationNotes || ""}
                >
                  <div className="font-mono font-bold">{quoteLabel(data.quoteNumber, r.revisionNumber)}</div>
                  <div className="text-xs text-slate-600">
                    ₹{inr(r.grandTotal)}
                    {r.revisionNumber === data.currentRevision ? " · current" : ""}
                  </div>
                </button>
              ))}
          </div>
          {!isCurrent && (
            <p className="text-xs text-amber-800 mt-2">
              You are viewing an older version{data.revisionNote ? ` — ${data.revisionNote}` : ""}. Older versions can&apos;t be edited.
            </p>
          )}
        </div>
      )}

      {data.totals.discountAmount > 0 && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          Discount {data.totals.discountPercent ? `${data.totals.discountPercent}%` : ""} (₹{inr(data.totals.discountAmount)}) is already included in the rates below — the client does not see a separate discount line.
        </div>
      )}

      <div className="border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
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

      {confirming && (
        <ConfirmQuoteDialog
          quote={{ id, quoteNumber: data.quoteNumber, revision: data.revision, grandTotal: data.totals.grandTotal, clientName: data.client.clientName, enquiryNumber: data.enquiryNumber }}
          onClose={() => {
            setConfirming(false);
            reload();
          }}
        />
      )}
    </div>
  );
}
