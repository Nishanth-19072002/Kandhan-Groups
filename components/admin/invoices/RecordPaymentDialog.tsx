"use client";

import { todayLocal } from "@/lib/localDate";
import { useState } from "react";
import { inr } from "@/lib/format";
import SearchSelect from "@/components/admin/SearchSelect";
import { uploadAttachment } from "@/lib/client/uploadAttachment";

const input = "w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-sm focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500";
const label = "block text-xs font-bold text-slate-700 mb-1";

export interface PayableInvoice {
  id: string;
  invoiceNumber: string;
  clientName: string;
  balanceAmount: number;
  totalInvoiceAmount?: number;
}

/**
 * Record money received against an invoice — full, partial or an instalment (never more than the balance),
 * with optional proof files (bank slip, UPI screenshot, cheque photo).
 * Without `invoice`, the invoice is picked from `choices`.
 */
export default function RecordPaymentDialog({
  invoice,
  choices,
  onClose,
  onSaved,
}: {
  invoice?: PayableInvoice | null;
  choices?: PayableInvoice[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [picked, setPicked] = useState<PayableInvoice | null>(invoice || null);
  const [amount, setAmount] = useState(invoice ? String(invoice.balanceAmount) : "");
  const [mode, setMode] = useState("NEFT_RTGS");
  const [ref, setRef] = useState("");
  const [date, setDate] = useState(todayLocal());
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!picked) return setError("Choose the invoice.");
    setSaving("Saving…");
    setError("");
    try {
      const r = await fetch(`/api/admin/invoices/${picked.id}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: Number(amount), paymentMode: mode, referenceNumber: ref || null, paymentDate: date, notes: notes || null }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Could not record payment");
      for (let i = 0; i < files.length; i++) {
        setSaving(`Uploading proof ${i + 1} of ${files.length}…`);
        await uploadAttachment(files[i], { entityType: "PAYMENT", entityId: d.paymentId, kind: "PAYMENT_PROOF" });
      }
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving("");
    }
  }

  const bal = picked?.balanceAmount ?? 0;
  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 bg-slate-950/60 overflow-y-auto" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl my-8">
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-100">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">Record payment</h3>
            {picked && (
              <p className="text-xs text-slate-500 mt-0.5">
                <span className="font-mono font-bold">{picked.invoiceNumber}</span> · {picked.clientName} · balance ₹{inr(bal)}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="text-sm font-semibold text-slate-500 hover:text-slate-900">
            Close
          </button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-3">
          {!invoice && (
            <div>
              <label className={label}>Invoice *</label>
              <SearchSelect
                value={picked?.id || ""}
                placeholder="Search invoice no., client…"
                options={(choices || []).map((c) => ({ value: c.id, label: `${c.invoiceNumber} · ${c.clientName}`, sub: `Balance ₹${inr(c.balanceAmount)}${c.totalInvoiceAmount ? ` of ₹${inr(c.totalInvoiceAmount)}` : ""}` }))}
                onChange={(id) => {
                  const c = (choices || []).find((x) => x.id === id) || null;
                  setPicked(c);
                  setAmount(c ? String(c.balanceAmount) : "");
                }}
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
            <div>
              <label className={label}>Amount received (₹) *</label>
              <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className={input} required />
              {picked && Number(amount) > 0 && Number(amount) < bal - 0.005 && <div className="text-[11px] text-slate-500 mt-0.5">Part payment — ₹{inr(bal - Number(amount))} will remain</div>}
            </div>
            <div>
              <label className={label}>Date *</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} required />
            </div>
            <div>
              <label className={label}>Mode</label>
              <select value={mode} onChange={(e) => setMode(e.target.value)} className={input}>
                <option value="NEFT_RTGS">NEFT / RTGS</option>
                <option value="UPI">UPI</option>
                <option value="CHEQUE">Cheque</option>
                <option value="CASH">Cash</option>
              </select>
            </div>
            <div>
              <label className={label}>UTR / cheque no.</label>
              <input value={ref} onChange={(e) => setRef(e.target.value)} className={input} />
            </div>
          </div>
          <div>
            <label className={label}>Notes</label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className={input} placeholder="e.g. 2nd instalment" />
          </div>
          <div>
            <label className={label}>Proof (bank slip, UPI screenshot, cheque photo)</label>
            <input type="file" multiple accept="image/*,application/pdf" onChange={(e) => setFiles(Array.from(e.target.files || []))} className="block w-full text-sm text-slate-700 file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-slate-100 file:font-semibold" />
          </div>
          {error && <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{error}</div>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              Cancel
            </button>
            <button type="submit" disabled={!!saving} className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold disabled:opacity-50">
              {saving || "Save payment"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
