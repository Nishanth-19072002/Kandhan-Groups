"use client";

import { todayLocal } from "@/lib/localDate";
import { useState } from "react";
import Link from "next/link";
import { inr, quoteLabel } from "@/lib/format";

const input = "w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-sm focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500";
const label = "block text-xs font-bold text-slate-700 mb-1";

/**
 * Confirm the version the client accepted → creates the Sales Order (KG/SO/…),
 * and the enquiry becomes Confirmed. Any version can be confirmed (e.g. R3 even after R5).
 */
export default function ConfirmQuoteDialog({
  quote,
  onClose,
  onConfirmed,
}: {
  quote: { id: string; quoteNumber: string; revision: number; grandTotal: number; clientName: string; enquiryNumber?: string | null };
  onClose: () => void;
  onConfirmed?: (r: { orderId: string; orderNumber: string }) => void;
}) {
  const [confirmedOn, setConfirmedOn] = useState(todayLocal());
  const [poRef, setPoRef] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ orderId: string; orderNumber: string } | null>(null);
  const version = quoteLabel(quote.quoteNumber, quote.revision);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const r = await fetch(`/api/admin/quotations/${quote.id}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revisionNumber: quote.revision, confirmedOn, clientPoReference: poRef || null }),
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
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl my-8" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-100">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">{done ? "Quotation confirmed" : "Confirm quotation"}</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              <span className="font-mono font-bold text-slate-700">{version}</span> · {quote.clientName} · ₹{inr(quote.grandTotal)}
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-sm font-semibold text-slate-500 hover:text-slate-900">
            Close
          </button>
        </div>

        {done ? (
          <div className="p-5 space-y-4">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-900">
              Sales order <span className="font-mono font-black">{done.orderNumber}</span> is created from <span className="font-mono">{version}</span>.
              {quote.enquiryNumber && (
                <>
                  {" "}
                  Enquiry <span className="font-mono font-bold">{quote.enquiryNumber}</span> is now <b>Confirmed</b>.
                </>
              )}
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              <Link href={`/admin/orders/${done.orderId}`} className="text-center px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold">
                Open sales order
              </Link>
              <Link href={`/admin/invoices/new?orderId=${done.orderId}`} className="text-center px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                Raise invoice
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="p-5 space-y-4">
            <p className="text-sm text-slate-600">
              Confirms <b className="font-mono">{version}</b>, creates the sales order and marks the enquiry as confirmed. The quotation is then locked.
            </p>
            <div>
              <label className={label}>Date of confirmation *</label>
              <input type="date" value={confirmedOn} onChange={(e) => setConfirmedOn(e.target.value)} className={input} required />
            </div>
            <div>
              <label className={label}>Client PO / work order number</label>
              <input value={poRef} onChange={(e) => setPoRef(e.target.value)} className={input} placeholder="e.g. MI/PO/2026/1187 (optional)" />
            </div>
            {error && <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{error}</div>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold disabled:opacity-50">
                {saving ? "Confirming…" : "Confirm & create sales order"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
