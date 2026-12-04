"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import RowMenu from "@/components/admin/RowMenu";
import { btnPrimary, fmtDate } from "@/components/admin/purchases/shared";
import { printInPlace } from "@/components/admin/printInPlace";
import { inr } from "@/lib/format";

interface Row {
  id: string;
  poNumber: string;
  vendorId: string;
  vendorName: string;
  poDate: string;
  totalAmount: number;
  status: string;
  orderNumber: string | null;
  billId: string | null;
  billNumber: string | null;
}

const PILL: Record<string, [string, string]> = {
  OPEN: ["Open", "bg-sky-50 text-sky-800 border-sky-200"],
  BILLED: ["Billed", "bg-emerald-50 text-emerald-800 border-emerald-200"],
  CANCELLED: ["Cancelled", "border-slate-300 text-slate-500 line-through"],
};

export default function PurchaseOrdersPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fetch("/api/admin/purchases/orders").then((r) => r.json());
      setRows(d.orders || []);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const shown = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter((r) => words.every((w) => `${r.poNumber} ${r.vendorName} ${r.orderNumber || ""} ${r.billNumber || ""}`.toLowerCase().includes(w)));
  }, [rows, search]);

  async function cancel(r: Row) {
    if (!confirm(`Cancel purchase order ${r.poNumber}?`)) return;
    const res = await fetch(`/api/admin/purchases/orders/${r.id}`, { method: "DELETE" });
    if (!res.ok) return alert((await res.json().catch(() => ({}))).error || "Could not cancel");
    load();
  }

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Purchase Orders</h1>
          <p className="text-sm text-slate-500">Optional — for vendors who work on a PO. Others can be billed directly.</p>
        </div>
        <Link href="/admin/purchases/orders/new" className={btnPrimary}>
          New PO
        </Link>
      </div>
      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search PO no., vendor, SO no.…" className="w-full sm:w-80 px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-amber-500" />
      <div className="space-y-2">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading…</div>
        ) : shown.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400 bg-white border border-slate-200 rounded-2xl">No purchase orders yet.</div>
        ) : (
          shown.map((r) => {
            const [pl, pc] = PILL[r.status] || PILL.OPEN;
            return (
              <div key={r.id} className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 flex items-start gap-3">
                <Link href={`/admin/purchases/orders/${r.id}`} className="flex-1 min-w-0 grid sm:grid-cols-[1.4fr_1fr_1fr_auto] gap-x-4 gap-y-1">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">{r.vendorName}</div>
                    <div className="text-[11px] font-mono text-slate-500">{r.poNumber}</div>
                  </div>
                  <div className="text-xs text-slate-600">
                    {fmtDate(r.poDate)}
                    {r.orderNumber && <div className="font-mono text-[11px] text-slate-500">{r.orderNumber}</div>}
                  </div>
                  <div className="font-extrabold text-sm">
                    ₹{inr(r.totalAmount)}
                    {r.billNumber && <div className="text-[11px] font-mono font-normal text-slate-500">Bill {r.billNumber}</div>}
                  </div>
                  <span className={`self-start text-[11px] font-bold px-2 py-0.5 rounded-full border ${pc}`}>{pl}</span>
                </Link>
                <RowMenu
                  items={[
                    { label: "Open", href: `/admin/purchases/orders/${r.id}` },
                    { label: "Print / PDF", onClick: () => printInPlace(`/print/purchase-order/${r.id}`).catch((e) => alert(e.message)) },
                    { label: "Edit", href: `/admin/purchases/orders/${r.id}/edit`, hidden: r.status !== "OPEN" },
                    { label: "Make bill", href: `/admin/purchases/bills/new?po=${r.id}`, hidden: r.status !== "OPEN" },
                    { label: "Open bill", href: `/admin/purchases/bills/${r.billId}`, hidden: !r.billId },
                    { label: "Cancel PO", onClick: () => cancel(r), danger: true, separator: true, hidden: r.status !== "OPEN" },
                  ]}
                />
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
