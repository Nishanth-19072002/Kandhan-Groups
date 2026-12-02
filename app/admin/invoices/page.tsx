"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import RowMenu from "@/components/admin/RowMenu";
import RecordPaymentDialog from "@/components/admin/invoices/RecordPaymentDialog";
import { printInPlace } from "@/components/admin/printInPlace";
import { inr } from "@/lib/format";

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  invoiceType: string;
  invoiceDate: string;
  taxableValue: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalInvoiceAmount: number;
  amountPaid: number;
  balanceAmount: number;
  paymentStatus: string;
  status: string;
  clientName: string;
  companyName: string | null;
  orderNumber: string | null;
  orderId: string | null;
}

const FILTERS = [
  ["ALL", "All"],
  ["UNPAID", "Unpaid"],
  ["PARTIAL", "Part paid"],
  ["PAID", "Paid"],
  ["PROFORMA", "Proforma"],
  ["CANCELLED", "Cancelled"],
] as const;
type Filter = (typeof FILTERS)[number][0];

const fmtDate = (d?: string | null) => {
  if (!d) return "—";
  const dt = new Date(d.length <= 10 ? d : d.replace(" ", "T") + "Z");
  return isNaN(dt.getTime()) ? d : dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

function statusPill(r: InvoiceRow) {
  if (r.status === "CANCELLED") return <span className="text-[11px] font-bold px-2.5 py-1 rounded-full border border-slate-300 text-slate-500 line-through">Cancelled</span>;
  const map: Record<string, [string, string]> = {
    PAID: ["Paid", "bg-emerald-50 text-emerald-800 border-emerald-200"],
    PARTIAL: ["Part paid", "bg-amber-50 text-amber-800 border-amber-200"],
    UNPAID: ["Unpaid", "bg-rose-50 text-rose-700 border-rose-200"],
  };
  const [label, cls] = map[r.paymentStatus] || map.UNPAID;
  return (
    <>
      <span className={`inline-block text-[11px] font-bold px-2.5 py-1 rounded-full border ${cls}`}>{label}</span>
    </>
  );
}

function InvoicesInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [paying, setPaying] = useState<InvoiceRow | null>(null);

  // Old links (?orderId=&type=) open the new invoice page
  useEffect(() => {
    const orderId = sp.get("orderId");
    if (orderId) router.replace(`/admin/invoices/new?orderId=${orderId}${sp.get("type") ? `&type=${sp.get("type")}` : ""}`);
  }, [sp, router]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fetch("/api/admin/invoices").then((r) => r.json());
      if (d.invoices) setRows(d.invoices);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function cancel(r: InvoiceRow) {
    const proforma = r.invoiceType === "PROFORMA";
    let reason: string | null = "";
    if (proforma) {
      if (!confirm(`Delete proforma ${r.invoiceNumber}?`)) return;
    } else {
      reason = prompt(`Cancel tax invoice ${r.invoiceNumber}? It stays on record as CANCELLED (GST rule).\nReason:`, "");
      if (reason === null) return;
    }
    const res = await fetch(`/api/admin/invoices/${r.id}${reason ? `?reason=${encodeURIComponent(reason)}` : ""}`, { method: "DELETE" });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return alert(j.error || "Could not cancel");
    load();
  }

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === "PROFORMA" && r.invoiceType !== "PROFORMA") return false;
      if (filter === "CANCELLED" && r.status !== "CANCELLED") return false;
      if (["UNPAID", "PARTIAL", "PAID"].includes(filter) && (r.paymentStatus !== filter || r.status === "CANCELLED")) return false;
      if (!s) return true;
      return [r.invoiceNumber, r.clientName, r.companyName, r.orderNumber].filter(Boolean).some((v) => String(v).toLowerCase().includes(s));
    });
  }, [rows, search, filter]);

  // Headline figures: active tax invoices only (proformas are requests, cancelled carry no value)
  const totals = useMemo(() => {
    const live = rows.filter((r) => r.status === "ACTIVE" && r.invoiceType !== "PROFORMA");
    return {
      invoiced: live.reduce((a, r) => a + r.totalInvoiceAmount, 0),
      received: live.reduce((a, r) => a + r.amountPaid, 0),
      outstanding: live.reduce((a, r) => a + r.balanceAmount, 0),
    };
  }, [rows]);

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Invoices</h1>
          <p className="text-sm text-slate-500 mt-0.5">GST tax invoices — raised from a sales order or directly for a client.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={load} className="whitespace-nowrap px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold text-sm">
            Refresh
          </button>
          <Link href="/admin/invoices/new" className="whitespace-nowrap px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm">
            New invoice
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          ["Invoiced (incl. GST)", totals.invoiced, "text-slate-900"],
          ["Received", totals.received, "text-emerald-700"],
          ["Outstanding", totals.outstanding, totals.outstanding > 0 ? "text-rose-600" : "text-slate-900"],
        ].map(([l, v, cls]) => (
          <div key={l as string} className="bg-white border border-slate-200 rounded-2xl px-4 py-3">
            <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">{l}</div>
            <div className={`text-xl font-extrabold ${cls}`}>₹{inr(v as number)}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search invoice no., client, sales order…"
          className="w-full md:max-w-md px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-sm focus:outline-none focus:border-amber-500"
        />
        <div className="flex gap-1.5 overflow-x-auto">
          {FILTERS.filter(([f]) => f !== "PROFORMA" || rows.some((r) => r.invoiceType === "PROFORMA")).map(([f, l]) => (
            <button key={f} type="button" onClick={() => setFilter(f)} className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${filter === f ? "bg-[#0B192C] text-white" : "bg-slate-100 text-slate-600 hover:text-slate-900"}`}>
              {l}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-sm text-slate-500">Loading invoices…</div>
        ) : filtered.length === 0 ? (
          <div className="py-16 text-center">
            <div className="text-sm font-bold text-slate-800">No invoices found</div>
            <p className="text-xs text-slate-500 mt-1">Raise one from a sales order.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-sm">
              <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider border-b border-slate-200 text-[10px] font-bold">
                <tr>
                  <th className="py-3 px-4">Invoice</th>
                  <th className="py-3 px-4">Client</th>
                  <th className="py-3 px-4">Sales order</th>
                  <th className="py-3 px-4 text-right">Taxable</th>
                  <th className="py-3 px-4 text-right">GST</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4 text-right">Balance</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 w-16 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((r) => {
                  const cancelled = r.status === "CANCELLED";
                  const proforma = r.invoiceType === "PROFORMA";
                  return (
                    <tr key={r.id} className={`align-top ${cancelled ? "text-slate-400" : "hover:bg-slate-50/70"}`}>
                      <td className="py-3 px-4">
                        <Link href={`/admin/invoices/${r.id}`} className="font-mono font-bold text-slate-900 hover:text-amber-700">
                          {r.invoiceNumber}
                        </Link>
                        <div className="text-xs text-slate-500">
                          {proforma ? "Proforma" : "Tax invoice"} · {fmtDate(r.invoiceDate)}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-semibold">{r.companyName || r.clientName}</td>
                      <td className="py-3 px-4 font-mono text-xs">{r.orderNumber || "—"}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">₹{inr(r.taxableValue)}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">₹{inr(r.cgstAmount + r.sgstAmount + r.igstAmount)}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap font-bold">₹{inr(r.totalInvoiceAmount)}</td>
                      <td className={`py-3 px-4 text-right whitespace-nowrap font-bold ${!cancelled && r.balanceAmount > 0 ? "text-rose-600" : ""}`}>₹{inr(cancelled ? 0 : r.balanceAmount)}</td>
                      <td className="py-3 px-4">{statusPill(r)}</td>
                      <td className="py-3 px-4 text-right">
                        <RowMenu
                          items={[
                            { label: "View", href: `/admin/invoices/${r.id}` },
                            { label: "Print / Save PDF", onClick: () => printInPlace(`/print/invoice/${r.id}`).catch((e) => alert(e.message)) },
                            { label: "Record payment", onClick: () => setPaying(r), hidden: cancelled || r.paymentStatus === "PAID" },
                            { label: "Edit", href: `/admin/invoices/${r.id}/edit`, hidden: cancelled },
                            { label: "View full details", href: `/admin/file?type=INVOICE&id=${r.id}`, hidden: !r.orderId, separator: true },
                            { label: proforma ? "Delete proforma" : "Cancel invoice", onClick: () => cancel(r), danger: true, hidden: cancelled },
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {paying && (
        <RecordPaymentDialog
          invoice={{ id: paying.id, invoiceNumber: paying.invoiceNumber, clientName: paying.companyName || paying.clientName, balanceAmount: paying.balanceAmount }}
          onClose={() => setPaying(null)}
          onSaved={load}
        />
      )}
    </div>
  );
}

export default function InvoicesPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading…</div>}>
      <InvoicesInner />
    </Suspense>
  );
}
