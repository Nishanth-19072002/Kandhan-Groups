"use client";

import { use, useState } from "react";
import Link from "next/link";
import AttachmentsPanel from "@/components/admin/AttachmentsPanel";
import QuoteDocument, { fmtDocDate } from "@/components/admin/quotes/QuoteDocument";
import { useSalesOrder } from "@/components/admin/orders/useSalesOrder";
import SiteCosts from "@/components/admin/purchases/SiteCosts";
import { printInPlace } from "@/components/admin/printInPlace";
import { inr, quoteLabel } from "@/lib/format";

const btn = "whitespace-nowrap px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50";

/** Sales order = the confirmed quotation version, under its own SO number, linked back to that quote. */
export default function SalesOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error, reload } = useSalesOrder(id);
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState(false);

  if (error) return <div className="p-8 text-sm text-rose-700">{error}</div>;
  if (!data) return <div className="p-8 text-sm text-slate-500">Loading sales order…</div>;

  const confirmedQuote = quoteLabel(data.quoteNumber, data.quoteRevision);
  const quoteHref = `/admin/quotations/${data.quotationId}?revision=${data.quoteRevision}`;

  async function setConfirmed(on: boolean) {
    if (!data) return;
    if (!confirm(on ? `Confirm sales order ${data.orderNumber}? It will also be listed under Confirmed Orders.` : `Undo the confirmation of ${data.orderNumber}?`)) return;
    setBusy(true);
    const r = await fetch(`/api/admin/orders/${id}/confirm`, { method: on ? "POST" : "DELETE", headers: { "Content-Type": "application/json" }, body: on ? "{}" : undefined });
    setBusy(false);
    if (!r.ok) return alert((await r.json().catch(() => ({}))).error || "Could not update");
    reload();
  }

  async function print() {
    setPrinting(true);
    try {
      await printInPlace(`/print/sales-order/${id}`);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setPrinting(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <Link href="/admin/orders" className="text-sm font-semibold text-slate-500 hover:text-slate-900">
            ← All sales orders
          </Link>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight font-mono">{data.orderNumber}</h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600 mt-1">
            <span>{data.client.companyName || data.client.clientName}</span>
            <span>Confirmed {fmtDocDate(data.confirmedOn)}</span>
            <span>
              Confirmed quotation{" "}
              <Link href={quoteHref} className="font-mono font-bold text-amber-700 underline decoration-dotted hover:text-amber-900">
                {confirmedQuote}
              </Link>
            </span>
            {data.clientPoReference && <span>Client PO {data.clientPoReference}</span>}
            <span className="font-bold text-slate-900">₹{inr(data.totals.grandTotal)}</span>
            {data.orderConfirmedAt ? (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full border border-emerald-200 bg-emerald-50 text-emerald-800">
                Order confirmed {fmtDocDate(data.orderConfirmedAt)}
              </span>
            ) : (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-amber-800">Awaiting confirmation</span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {data.orderConfirmedAt ? (
            <button type="button" onClick={() => setConfirmed(false)} disabled={busy} className={btn}>
              Undo confirmation
            </button>
          ) : (
            <button type="button" onClick={() => setConfirmed(true)} disabled={busy} className="whitespace-nowrap px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white disabled:opacity-50">
              {busy ? "Saving…" : "Confirm order"}
            </button>
          )}
          <button type="button" onClick={print} disabled={printing} className={btn}>
            {printing ? "Preparing…" : "Download PDF"}
          </button>
          <Link href={`/admin/invoices/new?orderId=${id}`} className="whitespace-nowrap px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-sm font-bold text-slate-950">
            Raise invoice
          </Link>
          <Link href={`/admin/file?type=ORDER&id=${id}`} className={btn}>
            View full details
          </Link>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4">
        <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-2">Client PO &amp; files</div>
        <AttachmentsPanel entityType="ORDER" entityId={id} kinds={["CLIENT_PO"]} initial={data.attachments} compact />
      </div>

      <SiteCosts orderId={id} />

      <div className="border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <QuoteDocument
          title="SALES ORDER"
          numberLabel={data.orderNumber}
          refs={[
            { label: "Quotation", value: confirmedQuote },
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
      </div>
    </div>
  );
}
