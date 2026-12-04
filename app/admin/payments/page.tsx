"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import RowMenu from "@/components/admin/RowMenu";
import AttachmentsPanel from "@/components/admin/AttachmentsPanel";
import RecordPaymentDialog, { type PayableInvoice } from "@/components/admin/invoices/RecordPaymentDialog";
import { inr } from "@/lib/format";

interface PaymentRow {
  id: string;
  invoiceId: string;
  paymentDate: string;
  amount: number;
  paymentMode: string;
  referenceNumber: string | null;
  notes: string | null;
  invoiceNumber: string;
  invoiceTotal: number;
  invoiceBalance: number;
  invoicePaymentStatus: string;
  clientName: string;
  companyName: string | null;
  clientCode: string | null;
  orderNumber: string | null;
  proofCount: number;
}

interface OpenInvoice {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  totalInvoiceAmount: number;
  amountPaid: number;
  balanceAmount: number;
  clientName: string;
  companyName: string | null;
}

const MODE: Record<string, string> = { NEFT_RTGS: "NEFT / RTGS", UPI: "UPI", CHEQUE: "Cheque", CASH: "Cash" };
const fmt = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

function PaymentsInner() {
  const sp = useSearchParams();
  const [rows, setRows] = useState<PaymentRow[]>([]);
  const [open, setOpen] = useState<OpenInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(sp.get("invoice") || "");
  const [recording, setRecording] = useState(false);
  const [proofFor, setProofFor] = useState<PaymentRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fetch("/api/admin/payments").then((r) => r.json());
      setRows(d.payments || []);
      setOpen(d.openInvoices || []);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return rows;
    return rows.filter((r) => {
      const hay = `${r.invoiceNumber} ${r.clientName} ${r.companyName || ""} ${r.clientCode || ""} ${r.orderNumber || ""} ${r.referenceNumber || ""} ${r.notes || ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [rows, search]);
  const total = shown.reduce((a, r) => a + r.amount, 0);
  const outstanding = open.reduce((a, r) => a + r.balanceAmount, 0);

  async function remove(p: PaymentRow) {
    if (!confirm(`Delete the payment of ₹${inr(p.amount)} on ${p.invoiceNumber}? Its proof files are removed too.`)) return;
    const r = await fetch(`/api/admin/invoices/${p.invoiceId}/payments?paymentId=${p.id}`, { method: "DELETE" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return alert(d.error || "Could not delete");
    load();
  }

  const choices: PayableInvoice[] = open.map((o) => ({
    id: o.id,
    invoiceNumber: o.invoiceNumber,
    clientName: o.companyName || o.clientName,
    balanceAmount: o.balanceAmount,
    totalInvoiceAmount: o.totalInvoiceAmount,
  }));

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Payments Received</h1>
          <p className="text-sm text-slate-500 mt-0.5">Money received against invoices — full, part or instalments, with proof.</p>
        </div>
        <button type="button" onClick={() => setRecording(true)} className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold">
          Record payment
        </button>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Received{search ? " (filtered)" : ""}</div>
          <div className="text-2xl font-black text-emerald-700">₹{inr(total)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Still to receive · {open.length} invoice{open.length === 1 ? "" : "s"}</div>
          <div className="text-2xl font-black text-amber-700">₹{inr(outstanding)}</div>
        </div>
      </div>

      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search invoice no., client, SO no., UTR…"
        className="w-full sm:w-96 px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-amber-500"
      />

      <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="text-left px-4 py-2.5">Date</th>
              <th className="text-left px-4 py-2.5">Invoice</th>
              <th className="text-left px-4 py-2.5">Client</th>
              <th className="text-right px-4 py-2.5">Amount</th>
              <th className="text-left px-4 py-2.5">Mode / ref.</th>
              <th className="text-left px-4 py-2.5">Invoice status</th>
              <th className="text-left px-4 py-2.5">Proof</th>
              <th className="w-12" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
            ) : shown.length === 0 ? (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">No payments yet.</td></tr>
            ) : (
              shown.map((p) => (
                <tr key={p.id} className="align-top hover:bg-slate-50">
                  <td className="px-4 py-3 whitespace-nowrap">{fmt(p.paymentDate)}</td>
                  <td className="px-4 py-3">
                    <Link href={`/admin/invoices/${p.invoiceId}`} className="font-mono font-bold text-slate-900 hover:underline">{p.invoiceNumber}</Link>
                    {p.orderNumber && <div className="text-[11px] text-slate-500 font-mono">{p.orderNumber}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{p.companyName || p.clientName}</div>
                    {p.clientCode && <div className="text-[11px] text-slate-500 font-mono">{p.clientCode}</div>}
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-emerald-700">₹{inr(p.amount)}</td>
                  <td className="px-4 py-3">
                    <div>{MODE[p.paymentMode] || p.paymentMode}</div>
                    {p.referenceNumber && <div className="text-[11px] text-slate-500 font-mono">{p.referenceNumber}</div>}
                    {p.notes && <div className="text-[11px] text-slate-500">{p.notes}</div>}
                  </td>
                  <td className="px-4 py-3">
                    {p.invoicePaymentStatus === "PAID" ? (
                      <span className="text-xs font-bold text-emerald-700">Fully paid</span>
                    ) : (
                      <span className="text-xs font-bold text-amber-700">₹{inr(p.invoiceBalance)} due</span>
                    )}
                    <div className="text-[11px] text-slate-500">of ₹{inr(p.invoiceTotal)}</div>
                  </td>
                  <td className="px-4 py-3">
                    <button type="button" onClick={() => setProofFor(p)} className="text-xs font-semibold text-slate-700 hover:underline">
                      {p.proofCount ? `${p.proofCount} file${p.proofCount > 1 ? "s" : ""}` : "Add proof"}
                    </button>
                  </td>
                  <td className="px-2 py-2 text-right">
                    <RowMenu
                      items={[
                        { label: "Proof files", onClick: () => setProofFor(p) },
                        { label: "Open invoice", href: `/admin/invoices/${p.invoiceId}` },
                        { label: "Delete payment", onClick: () => remove(p), danger: true, separator: true },
                      ]}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {recording && <RecordPaymentDialog choices={choices} onClose={() => setRecording(false)} onSaved={load} />}

      {proofFor && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 bg-slate-950/60 overflow-y-auto" onMouseDown={(e) => e.target === e.currentTarget && (setProofFor(null), load())}>
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl my-8">
            <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Payment proof</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  ₹{inr(proofFor.amount)} on {fmt(proofFor.paymentDate)} · <span className="font-mono">{proofFor.invoiceNumber}</span>
                </p>
              </div>
              <button type="button" onClick={() => { setProofFor(null); load(); }} className="text-sm font-semibold text-slate-500 hover:text-slate-900">
                Close
              </button>
            </div>
            <div className="p-5">
              <AttachmentsPanel entityType="PAYMENT" entityId={proofFor.id} kinds={["PAYMENT_PROOF"]} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PaymentsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading…</div>}>
      <PaymentsInner />
    </Suspense>
  );
}
