"use client";

import { useEffect, useState } from "react";
import { inr } from "@/lib/format";
import { uploadAttachment } from "@/lib/client/uploadAttachment";
import SearchSelect from "@/components/admin/SearchSelect";
import { SitePicker, btn, input, label, num, today, useSites, useVendors, vendorLabel, fmtDate } from "./shared";

interface OpenBill {
  id: string;
  billNumber: string;
  vendorBillNo: string | null;
  billDate: string;
  totalAmount: number;
  balanceAmount: number;
}

/**
 * Pay a vendor — advance, part payment or full settlement.
 * Against: oldest bills first (default) or one chosen bill. Anything more than what is due stays as advance.
 */
export default function PayVendorDialog({ vendorId: fixedVendor, billId: fixedBill, onClose, onSaved }: { vendorId?: string | null; billId?: string | null; onClose: () => void; onSaved: () => void }) {
  const { vendors } = useVendors();
  const sites = useSites();
  const [vendorId, setVendorId] = useState(fixedVendor || "");
  const [bills, setBills] = useState<OpenBill[]>([]);
  const [totals, setTotals] = useState<{ due: number; advance: number } | null>(null);
  const [against, setAgainst] = useState(fixedBill || "");
  const [amount, setAmount] = useState("");
  const [tds, setTds] = useState("");
  const [mode, setMode] = useState("NEFT_RTGS");
  const [ref, setRef] = useState("");
  const [date, setDate] = useState(today());
  const [siteId, setSiteId] = useState("");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!vendorId) {
      setBills([]);
      setTotals(null);
      return;
    }
    fetch(`/api/admin/purchases/vendors/${vendorId}`)
      .then((r) => r.json())
      .then((d) => {
        setBills(d.openBills || []);
        setTotals(d.totals ? { due: d.totals.due, advance: d.totals.advance } : null);
        if (fixedBill) {
          const b = (d.openBills || []).find((x: OpenBill) => x.id === fixedBill);
          if (b) setAmount(String(b.balanceAmount));
        }
      })
      .catch(() => {});
  }, [vendorId, fixedBill]);

  const chosen = bills.find((b) => b.id === against) || null;
  const settles = num(amount) + num(tds);
  const due = chosen ? chosen.balanceAmount : totals?.due || 0;
  const extra = Math.max(0, Math.round((settles - due) * 100) / 100);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!vendorId) return setError("Choose the vendor.");
    if (settles <= 0) return setError("Enter the amount paid.");
    setSaving("Saving…");
    setError("");
    try {
      const r = await fetch("/api/admin/purchases/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendorId,
          paymentDate: date,
          amount: num(amount),
          tdsAmount: num(tds),
          paymentMode: mode,
          referenceNumber: ref.trim() || null,
          notes: notes.trim() || null,
          purchaseBillId: against || null,
          orderConfirmationId: siteId || null,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Could not save the payment");
      for (let i = 0; i < files.length; i++) {
        setSaving(`Uploading proof ${i + 1} of ${files.length}…`);
        await uploadAttachment(files[i], { entityType: "VENDOR_PAYMENT", entityId: d.paymentId, kind: "PAYMENT_PROOF" });
      }
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setSaving("");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 bg-slate-950/60 overflow-y-auto" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl my-8">
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-100">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">Pay vendor</h3>
            {totals && (
              <p className="text-xs text-slate-500 mt-0.5">
                Due ₹{inr(totals.due)}
                {totals.advance > 0 ? ` · advance with them ₹${inr(totals.advance)}` : ""}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="text-sm font-semibold text-slate-500 hover:text-slate-900">
            Close
          </button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-3">
          {!fixedVendor && (
            <div>
              <label className={label}>Vendor *</label>
              <SearchSelect
                value={vendorId}
                onChange={(id) => {
                  setVendorId(id);
                  setAgainst("");
                }}
                placeholder="Search vendor…"
                options={vendors.map((v) => ({ value: v.id, label: vendorLabel(v), sub: [v.phone, v.city].filter(Boolean).join(" · ") || null, keywords: v.gstin || "" }))}
              />
            </div>
          )}
          {vendorId && (
            <div>
              <label className={label}>Against</label>
              <select
                value={against}
                onChange={(e) => {
                  setAgainst(e.target.value);
                  const b = bills.find((x) => x.id === e.target.value);
                  if (b) setAmount(String(b.balanceAmount));
                }}
                className={input}
              >
                <option value="">Oldest bills first (or advance if nothing is due)</option>
                {bills.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.billNumber}
                    {b.vendorBillNo ? ` (their ${b.vendorBillNo})` : ""} · {fmtDate(b.billDate)} · due ₹{inr(b.balanceAmount)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
            <div>
              <label className={label}>Amount paid (₹) *</label>
              <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className={input} required />
            </div>
            <div>
              <label className={label}>TDS deducted (₹)</label>
              <input value={tds} onChange={(e) => setTds(e.target.value)} inputMode="decimal" className={input} placeholder="If any" />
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
            <div className="col-span-2">
              <label className={label}>UTR / cheque no.</label>
              <input value={ref} onChange={(e) => setRef(e.target.value)} className={input} />
            </div>
          </div>
          {vendorId && settles > 0 && (
            <div className="text-xs rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
              {settles < due - 0.005
                ? `Part payment — ₹${inr(due - settles)} will still be due${chosen ? " on this bill" : ""}.`
                : extra > 0
                  ? `Settles ${chosen ? "this bill" : "everything due"}; ₹${inr(extra)} stays as advance with the vendor.`
                  : `Settles ${chosen ? "this bill" : "everything due"} in full.`}
            </div>
          )}
          <div>
            <label className={label}>Site / sales order</label>
            <SitePicker value={siteId} onChange={setSiteId} sites={sites} />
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
            <button type="button" onClick={onClose} className={btn}>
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
