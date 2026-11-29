"use client";

import { useState } from "react";
import Link from "next/link";
import { inr, quoteLabel } from "@/lib/format";

const input = "w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-sm focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500";
const label = "block text-xs font-bold text-slate-700 mb-1";

/** Confirm a quotation → creates the Work Order, and the enquiry becomes Confirmed. */
export default function ConfirmQuoteDialog({
  quote,
  onClose,
  onConfirmed,
}: {
  quote: { id: string; quoteNumber: string; currentRevision: number; grandTotal: number; clientName: string; enquiryNumber?: string | null };
  onClose: () => void;
  onConfirmed?: (r: { orderId: string; orderNumber: string }) => void;
}) {
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState("");
  const [advance, setAdvance] = useState(String(Math.round(quote.grandTotal * 0.25)));
  const [poRef, setPoRef] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ orderId: string; orderNumber: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const r = await fetch(`/api/admin/quotations/${quote.id}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startDate,
          expectedCompletionDate: endDate || null,
          advanceAgreed: Number(advance) || 0,
          clientPoReference: poRef || null,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Could not confirm");
      const res = { orderId: d.orderId, orderNumber: d.orderNumber };
      setDone(res);
      onConfirmed?.(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 bg-slate-950/60 overflow-y-auto" onClick={onClose}>
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl my-8" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-100">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">{done ? "Quotation confirmed" : "Confirm quotation"}</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {quoteLabel(quote.quoteNumber, quote.currentRevision)} · {quote.clientName} · ₹{inr(quote.grandTotal)}
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-sm font-semibold text-slate-500 hover:text-slate-900">
            Close
          </button>
        </div>

        {done ? (
          <div className="p-5 space-y-4">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-900">
              Work order <span className="font-mono font-black">{done.orderNumber}</span> is created.
              {quote.enquiryNumber && (
                <>
                  {" "}
                  Enquiry <span className="font-mono font-bold">{quote.enquiryNumber}</span> is now <b>Confirmed</b>.
                </>
              )}
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              <Link href={`/admin/file?type=ORDER&id=${done.orderId}`} className="text-center px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold">
                Upload client PO
              </Link>
              <Link href={`/admin/invoices?orderId=${done.orderId}&type=PROFORMA`} className="text-center px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                Raise advance proforma
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="p-5 space-y-4">
            <p className="text-sm text-slate-600">
              This locks the quotation, creates the work order and marks the enquiry as confirmed.
            </p>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className={label}>Work start date *</label>
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={input} required />
              </div>
              <div>
                <label className={label}>Expected completion</label>
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={input} />
              </div>
              <div>
                <label className={label}>Advance agreed (₹, incl. GST)</label>
                <input value={advance} onChange={(e) => setAdvance(e.target.value)} inputMode="decimal" className={input} />
              </div>
              <div>
                <label className={label}>Client PO number</label>
                <input value={poRef} onChange={(e) => setPoRef(e.target.value)} className={input} placeholder="Optional — upload the PO after" />
              </div>
            </div>
            {error && <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{error}</div>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold disabled:opacity-50">
                {saving ? "Confirming…" : "Confirm & create work order"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
