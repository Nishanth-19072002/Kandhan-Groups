"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import InvoiceDocument from "@/components/admin/invoices/InvoiceDocument";
import RecordPaymentDialog from "@/components/admin/invoices/RecordPaymentDialog";
import { useInvoice } from "@/components/admin/invoices/useInvoice";
import { printInPlace } from "@/components/admin/printInPlace";
import { fmtDocDate } from "@/components/admin/quotes/QuoteDocument";
import { inr } from "@/lib/format";

const btn = "whitespace-nowrap px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50";
const MODE: Record<string, string> = { NEFT_RTGS: "NEFT/RTGS", UPI: "UPI", CHEQUE: "Cheque", CASH: "Cash" };

export default function InvoiceViewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { data, error, reload } = useInvoice(id);
  const [paying, setPaying] = useState(false);
  const [printing, setPrinting] = useState(false);

  if (error) return <div className="p-8 text-sm text-rose-700">{error}</div>;
  if (!data) return <div className="p-8 text-sm text-slate-500">Loading invoice…</div>;

  const d = data.doc;
  const proforma = d.invoiceType === "PROFORMA";
  const cancelled = d.status === "CANCELLED";

  async function print() {
    setPrinting(true);
    try {
      await printInPlace(`/print/invoice/${id}`);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setPrinting(false);
    }
  }

  async function cancel() {
    const what = proforma ? "Delete this proforma?" : `Cancel tax invoice ${d.invoiceNumber}? It stays on record as CANCELLED (GST rule).`;
    const reason = proforma ? "" : prompt(`${what}\nReason:`, "");
    if (!proforma && reason === null) return;
    if (proforma && !confirm(what)) return;
    const r = await fetch(`/api/admin/invoices/${id}${reason ? `?reason=${encodeURIComponent(reason)}` : ""}`, { method: "DELETE" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return alert(j.error || "Could not cancel");
    if (proforma) router.push("/admin/invoices");
    else reload();
  }

  async function removePayment(paymentId: string) {
    if (!confirm("Remove this payment entry?")) return;
    const r = await fetch(`/api/admin/invoices/${id}/payments?paymentId=${paymentId}`, { method: "DELETE" });
    if (!r.ok) return alert((await r.json().catch(() => ({}))).error || "Could not remove");
    reload();
  }

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <Link href="/admin/invoices" className="text-sm font-semibold text-slate-500 hover:text-slate-900">
            ← All invoices
          </Link>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight font-mono">{d.invoiceNumber}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600 mt-1">
            <span className="px-2.5 py-0.5 rounded-full border border-slate-300 text-xs font-bold">{proforma ? "Proforma" : "Tax invoice"}</span>
            <span className={`px-2.5 py-0.5 rounded-full border text-xs font-bold ${cancelled ? "border-slate-300 text-slate-500" : data.paymentStatus === "PAID" ? "border-emerald-300 text-emerald-800 bg-emerald-50" : data.paymentStatus === "PARTIAL" ? "border-amber-300 text-amber-800 bg-amber-50" : "border-rose-300 text-rose-700 bg-rose-50"}`}>
              {cancelled ? "Cancelled" : data.paymentStatus === "PAID" ? "Paid" : data.paymentStatus === "PARTIAL" ? "Part paid" : "Unpaid"}
            </span>
            <span>{d.client?.companyName || d.client?.name}</span>
            {d.order && <span className="font-mono text-xs">Sales order {d.order.orderNumber}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={print} disabled={printing} className={btn}>
            {printing ? "Preparing…" : "Print / Save PDF"}
          </button>
          {!cancelled && data.paymentStatus !== "PAID" && (
            <button type="button" onClick={() => setPaying(true)} className="whitespace-nowrap px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white">
              Record payment
            </button>
          )}
          {!cancelled && (
            <Link href={`/admin/invoices/${id}/edit`} className={btn}>
              Edit
            </Link>
          )}
          {!cancelled && (
            <button type="button" onClick={cancel} className={`${btn} text-rose-700`}>
              {proforma ? "Delete proforma" : "Cancel invoice"}
            </button>
          )}
          {data.orderId && (
            <Link href={`/admin/file?type=INVOICE&id=${id}`} className="whitespace-nowrap px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-sm font-bold text-slate-950">
              View full details
            </Link>
          )}
        </div>
      </div>

      {/* Payments (internal — not printed) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Payments received</div>
            <Link href={`/admin/payments?invoice=${encodeURIComponent(d.invoiceNumber)}`} className="text-xs font-semibold text-slate-600 hover:underline">
              Open in Payments
            </Link>
          </div>
          <div className="text-sm">
            Total ₹{inr(d.totalInvoiceAmount)} · Received <b className="text-emerald-700">₹{inr(data.amountPaid)}</b> · Balance{" "}
            <b className={data.balanceAmount > 0 && !cancelled ? "text-rose-600" : ""}>₹{inr(cancelled ? 0 : data.balanceAmount)}</b>
          </div>
        </div>
        {data.payments.length === 0 ? (
          <p className="text-sm text-slate-500 mt-2">No payments yet.</p>
        ) : (
          <table className="w-full text-sm mt-2">
            <tbody>
              {data.payments.map((p) => (
                <tr key={p.id} className="border-t border-slate-100">
                  <td className="py-1.5">{fmtDocDate(p.paymentDate)}</td>
                  <td className="py-1.5">{MODE[p.paymentMode] || p.paymentMode}</td>
                  <td className="py-1.5 font-mono text-xs">{p.referenceNumber || "—"}</td>
                  <td className="py-1.5 text-right font-semibold">₹{inr(p.amount)}</td>
                  <td className="py-1.5 text-right">
                    <button type="button" onClick={() => removePayment(p.id)} className="text-xs font-semibold text-rose-600 hover:text-rose-800">
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <InvoiceDocument d={d} />
      </div>

      {paying && (
        <RecordPaymentDialog
          invoice={{ id, invoiceNumber: d.invoiceNumber, clientName: d.client?.companyName || d.client?.name || "", balanceAmount: data.balanceAmount }}
          onClose={() => setPaying(false)}
          onSaved={reload}
        />
      )}
    </div>
  );
}
