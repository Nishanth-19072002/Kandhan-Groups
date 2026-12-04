"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import RowMenu from "@/components/admin/RowMenu";
import PayVendorDialog from "@/components/admin/purchases/PayVendorDialog";
import { StatusPill, btnPrimary, fmtDate, useIsFinance } from "@/components/admin/purchases/shared";
import { inr } from "@/lib/format";

interface BillRow {
  id: string;
  billNumber: string;
  vendorId: string;
  vendorName: string;
  vendorBillNo: string | null;
  billDate: string;
  hasGst: boolean;
  totalAmount: number;
  amountPaid: number;
  balanceAmount: number;
  paymentStatus: string;
  status: string;
  orderNumber: string | null;
  orderConfirmationId: string | null;
  poNumber: string | null;
  photoCount: number;
}

const FILTERS: [string, string][] = [
  ["ALL", "All"],
  ["VERIFY", "To verify"],
  ["DUE", "To pay"],
  ["PAID", "Paid"],
  ["CANCELLED", "Cancelled"],
];

export default function BillsPage() {
  const finance = useIsFinance();
  const [rows, setRows] = useState<BillRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [paying, setPaying] = useState<BillRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fetch("/api/admin/purchases/bills").then((r) => r.json());
      setRows(d.bills || []);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter((r) => {
      if (filter === "VERIFY" && r.status !== "ENTERED") return false;
      if (filter === "DUE" && (r.status === "CANCELLED" || r.balanceAmount <= 0)) return false;
      if (filter === "PAID" && (r.status === "CANCELLED" || r.paymentStatus !== "PAID")) return false;
      if (filter === "CANCELLED" && r.status !== "CANCELLED") return false;
      if (filter === "ALL" && r.status === "CANCELLED") return false;
      const hay = `${r.billNumber} ${r.vendorName} ${r.vendorBillNo || ""} ${r.orderNumber || ""} ${r.poNumber || ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [rows, search, filter]);
  const active = rows.filter((r) => r.status !== "CANCELLED");
  const due = active.reduce((a, r) => a + r.balanceAmount, 0);
  const toVerify = rows.filter((r) => r.status === "ENTERED").length;

  async function verify(r: BillRow) {
    const res = await fetch(`/api/admin/purchases/bills/${r.id}/verify`, { method: "POST" });
    if (!res.ok) return alert((await res.json().catch(() => ({}))).error || "Could not verify");
    load();
  }
  async function cancel(r: BillRow) {
    const reason = prompt(`Cancel bill ${r.billNumber}? It stays on record as cancelled; money paid against it becomes advance.\nReason:`, "");
    if (reason === null) return;
    const res = await fetch(`/api/admin/purchases/bills/${r.id}?reason=${encodeURIComponent(reason)}`, { method: "DELETE" });
    if (!res.ok) return alert((await res.json().catch(() => ({}))).error || "Could not cancel");
    load();
  }

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Bills</h1>
          <p className="text-sm text-slate-500">Vendor bills — with or without a PO, with or without GST.</p>
        </div>
        <Link href="/admin/purchases/bills/new" className={btnPrimary}>
          Add bill
        </Link>
      </div>

      {finance && (
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">To pay vendors</div>
            <div className="text-2xl font-black text-rose-700">₹{inr(due)}</div>
          </div>
          <button type="button" onClick={() => setFilter("VERIFY")} className="text-left bg-white border border-slate-200 rounded-2xl p-4 hover:border-sky-300">
            <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Bills to verify</div>
            <div className="text-2xl font-black text-sky-700">{toVerify}</div>
          </button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search vendor, bill no., SO no.…" className="w-full sm:w-80 px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-amber-500" />
        <div className="flex flex-wrap gap-1">
          {FILTERS.map(([k, l]) => (
            <button key={k} type="button" onClick={() => setFilter(k)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${filter === k ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200"}`}>
              {l}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading…</div>
        ) : shown.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400 bg-white border border-slate-200 rounded-2xl">No bills here yet.</div>
        ) : (
          shown.map((r) => (
            <div key={r.id} className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 flex items-start gap-3">
              <Link href={`/admin/purchases/bills/${r.id}`} className="flex-1 min-w-0 grid sm:grid-cols-[1.4fr_1fr_1fr_auto] gap-x-4 gap-y-1 items-start">
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 truncate">{r.vendorName}</div>
                  <div className="text-[11px] text-slate-500 font-mono">
                    {r.billNumber}
                    {r.vendorBillNo ? ` · their ${r.vendorBillNo}` : ""}
                  </div>
                </div>
                <div className="text-xs text-slate-600">
                  {fmtDate(r.billDate)}
                  {r.orderNumber && <div className="font-mono text-[11px] text-slate-500">{r.orderNumber}</div>}
                  {!r.hasGst && <div className="text-[11px] text-slate-500">No GST bill</div>}
                </div>
                <div className="text-sm">
                  <div className="font-extrabold">₹{inr(r.totalAmount)}</div>
                  {r.status !== "CANCELLED" && r.balanceAmount > 0 && r.amountPaid > 0 && <div className="text-[11px] text-rose-700">₹{inr(r.balanceAmount)} due</div>}
                  {!r.photoCount && r.status !== "CANCELLED" && <div className="text-[11px] text-amber-700">No photo</div>}
                </div>
                <div>
                  <StatusPill status={r.status} payment={r.paymentStatus} />
                </div>
              </Link>
              <RowMenu
                items={[
                  { label: "Open", href: `/admin/purchases/bills/${r.id}` },
                  { label: "Edit", href: `/admin/purchases/bills/${r.id}/edit`, hidden: r.status === "CANCELLED" || (r.status === "VERIFIED" && !finance) },
                  { label: "Mark verified", onClick: () => verify(r), hidden: !finance || r.status !== "ENTERED" },
                  { label: "Pay", onClick: () => setPaying(r), hidden: !finance || r.status === "CANCELLED" || r.balanceAmount <= 0 },
                  { label: "Cancel bill", onClick: () => cancel(r), danger: true, separator: true, hidden: !finance || r.status === "CANCELLED" },
                ]}
              />
            </div>
          ))
        )}
      </div>

      {paying && <PayVendorDialog vendorId={paying.vendorId} billId={paying.id} onClose={() => setPaying(null)} onSaved={load} />}
    </div>
  );
}
