"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import RowMenu from "@/components/admin/RowMenu";
import AttachmentsPanel from "@/components/admin/AttachmentsPanel";
import PayVendorDialog from "@/components/admin/purchases/PayVendorDialog";
import { MODE, fmtDate } from "@/components/admin/purchases/shared";
import { inr } from "@/lib/format";

interface Row {
  id: string;
  voucherNumber: string;
  vendorId: string;
  vendorName: string;
  paymentDate: string;
  amount: number;
  tdsAmount: number;
  paymentMode: string;
  referenceNumber: string | null;
  notes: string | null;
  orderNumber: string | null;
  settles: string | null;
  advance: number;
  proofCount: number;
}

export default function VendorPaymentsPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [paying, setPaying] = useState(false);
  const [proofFor, setProofFor] = useState<Row | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fetch("/api/admin/purchases/payments").then((r) => r.json());
      setRows((d.payments || []).map((p: Row) => ({ ...p, proofCount: Number(p.proofCount), advance: Number(p.advance) })));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter((r) => words.every((w) => `${r.voucherNumber} ${r.vendorName} ${r.referenceNumber || ""} ${r.settles || ""} ${r.orderNumber || ""} ${r.notes || ""}`.toLowerCase().includes(w)));
  }, [rows, search]);
  const total = shown.reduce((a, r) => a + r.amount, 0);

  async function remove(r: Row) {
    if (!confirm(`Delete payment ${r.voucherNumber} of ₹${inr(r.amount)} to ${r.vendorName}? Its proof files are removed too and the bills it settled become due again.`)) return;
    const res = await fetch(`/api/admin/purchases/payments/${r.id}`, { method: "DELETE" });
    if (!res.ok) return alert((await res.json().catch(() => ({}))).error || "Could not delete");
    load();
  }

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Vendor Payments</h1>
          <p className="text-sm text-slate-500">Advances, part payments and settlements — with proof.</p>
        </div>
        <button type="button" onClick={() => setPaying(true)} className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold">
          Pay vendor
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search vendor, voucher, bill, UTR…" className="w-full sm:w-80 px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-amber-500" />
        <div className="text-sm">
          Paid{search ? " (filtered)" : ""}: <b className="text-emerald-700">₹{inr(total)}</b>
        </div>
      </div>

      <div className="space-y-2">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading…</div>
        ) : shown.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400 bg-white border border-slate-200 rounded-2xl">No vendor payments yet.</div>
        ) : (
          shown.map((r) => (
            <div key={r.id} className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 flex items-start gap-3">
              <div className="flex-1 min-w-0 grid sm:grid-cols-[1.3fr_1fr_1.2fr_auto] gap-x-4 gap-y-1">
                <div className="min-w-0">
                  <Link href={`/admin/purchases/vendors/${r.vendorId}`} className="font-bold text-slate-900 hover:underline truncate block">
                    {r.vendorName}
                  </Link>
                  <div className="text-[11px] font-mono text-slate-500">{r.voucherNumber}</div>
                </div>
                <div className="text-xs text-slate-600">
                  {fmtDate(r.paymentDate)}
                  <div>
                    {MODE[r.paymentMode] || r.paymentMode}
                    {r.referenceNumber ? ` · ${r.referenceNumber}` : ""}
                  </div>
                  {r.orderNumber && <div className="font-mono text-[11px] text-slate-500">{r.orderNumber}</div>}
                </div>
                <div className="text-[11px] text-slate-600">
                  {r.settles ? <div>Settles {r.settles}</div> : null}
                  {r.advance > 0 && <div className="text-amber-700 font-semibold">₹{inr(r.advance)} advance</div>}
                  {r.notes && <div className="text-slate-500">{r.notes}</div>}
                  <button type="button" onClick={() => setProofFor(r)} className="font-semibold text-slate-700 hover:underline">
                    {r.proofCount ? `${r.proofCount} proof file${r.proofCount > 1 ? "s" : ""}` : "Add proof"}
                  </button>
                </div>
                <div className="text-right">
                  <div className="font-extrabold text-emerald-700">₹{inr(r.amount)}</div>
                  {r.tdsAmount > 0 && <div className="text-[11px] text-slate-500">+ TDS ₹{inr(r.tdsAmount)}</div>}
                </div>
              </div>
              <RowMenu
                items={[
                  { label: "Proof files", onClick: () => setProofFor(r) },
                  { label: "Vendor statement", href: `/admin/purchases/vendors/${r.vendorId}` },
                  { label: "Delete payment", onClick: () => remove(r), danger: true, separator: true },
                ]}
              />
            </div>
          ))
        )}
      </div>

      {paying && <PayVendorDialog onClose={() => setPaying(false)} onSaved={load} />}
      {proofFor && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 bg-slate-950/60 overflow-y-auto" onMouseDown={(e) => e.target === e.currentTarget && (setProofFor(null), load())}>
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl my-8">
            <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Payment proof</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {proofFor.voucherNumber} · ₹{inr(proofFor.amount)} to {proofFor.vendorName}
                </p>
              </div>
              <button type="button" onClick={() => { setProofFor(null); load(); }} className="text-sm font-semibold text-slate-500 hover:text-slate-900">
                Close
              </button>
            </div>
            <div className="p-5">
              <AttachmentsPanel entityType="VENDOR_PAYMENT" entityId={proofFor.id} kinds={["PAYMENT_PROOF"]} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
