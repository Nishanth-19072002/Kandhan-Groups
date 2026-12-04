"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import AttachmentsPanel from "@/components/admin/AttachmentsPanel";
import PayVendorDialog from "@/components/admin/purchases/PayVendorDialog";
import { MODE, StatusPill, btn, fmtDate, useIsFinance } from "@/components/admin/purchases/shared";
import { inr } from "@/lib/format";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function BillViewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const finance = useIsFinance();
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState("");
  const [paying, setPaying] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch(`/api/admin/purchases/bills/${id}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setError(j.error || "Could not load the bill");
    setD(j);
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  if (error) return <div className="p-8 text-sm text-rose-700">{error}</div>;
  if (!d) return <div className="p-8 text-sm text-slate-500">Loading bill…</div>;
  const b = d.bill;
  const cancelled = b.status === "CANCELLED";

  async function verify() {
    const r = await fetch(`/api/admin/purchases/bills/${id}/verify`, { method: "POST" });
    if (!r.ok) return alert((await r.json().catch(() => ({}))).error || "Could not verify");
    load();
  }
  async function cancel() {
    const reason = prompt(`Cancel bill ${b.billNumber}? It stays on record as cancelled; money paid against it becomes advance.\nReason:`, "");
    if (reason === null) return;
    const r = await fetch(`/api/admin/purchases/bills/${id}?reason=${encodeURIComponent(reason)}`, { method: "DELETE" });
    if (!r.ok) return alert((await r.json().catch(() => ({}))).error || "Could not cancel");
    load();
  }

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/admin/purchases/bills" className="text-sm font-semibold text-slate-500 hover:text-slate-900">
            ← Bills
          </Link>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">{b.vendorName}</h1>
          <div className="text-sm text-slate-600 flex flex-wrap items-center gap-2">
            <span className="font-mono font-bold">{b.billNumber}</span>
            {b.vendorBillNo && <span>· their bill {b.vendorBillNo}</span>}
            <span>· {fmtDate(b.billDate)}</span>
            <StatusPill status={b.status} payment={b.paymentStatus} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!cancelled && (b.status !== "VERIFIED" || finance) && (
            <Link href={`/admin/purchases/bills/${id}/edit`} className={btn}>
              Edit
            </Link>
          )}
          {finance && b.status === "ENTERED" && (
            <button type="button" onClick={verify} className="whitespace-nowrap px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-bold">
              Mark verified
            </button>
          )}
          {finance && !cancelled && b.balanceAmount > 0 && (
            <button type="button" onClick={() => setPaying(true)} className="whitespace-nowrap px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold">
              Pay
            </button>
          )}
          {finance && !cancelled && (
            <button type="button" onClick={cancel} className="whitespace-nowrap px-3.5 py-2 rounded-xl border border-rose-200 bg-white text-sm font-semibold text-rose-700 hover:bg-rose-50">
              Cancel bill
            </button>
          )}
        </div>
      </div>
      {cancelled && <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-600">Cancelled{b.cancelReason ? ` — ${b.cancelReason}` : ""}.</div>}

      <div className="grid md:grid-cols-3 gap-4">
        <div className="md:col-span-2 min-w-0 bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="grid sm:grid-cols-3 gap-3 text-sm">
            <div>
              <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Vendor</div>
              <div className="font-semibold">{b.vendorName}</div>
              <div className="text-[11px] text-slate-500">{d.vendor?.phone}</div>
              <div className="text-[11px] text-slate-500 font-mono">GSTIN {b.vendorGstin || "—"}</div>
            </div>
            <div>
              <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Site</div>
              {d.order ? (
                <Link href={`/admin/orders/${d.order.id}`} className="font-mono font-semibold hover:underline">
                  {d.order.orderNumber}
                </Link>
              ) : (
                <div className="text-slate-400">—</div>
              )}
            </div>
            <div>
              <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Purchase order</div>
              {d.po ? (
                <Link href={`/admin/purchases/orders/${d.po.id}`} className="font-mono font-semibold hover:underline">
                  {d.po.poNumber}
                </Link>
              ) : (
                <div className="text-slate-400">Direct (no PO)</div>
              )}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[440px]">
              <thead className="text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="text-left py-1.5">Item</th>
                  <th className="text-right py-1.5">Qty</th>
                  <th className="text-right py-1.5">Rate</th>
                  {b.hasGst && <th className="text-right py-1.5">GST</th>}
                  <th className="text-right py-1.5">Amount</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((it: any) => (
                  <tr key={it.id} className="border-t border-slate-100">
                    <td className="py-1.5 whitespace-pre-line">{it.description}</td>
                    <td className="py-1.5 text-right whitespace-nowrap">
                      {Number(it.quantity).toLocaleString("en-IN")} {it.unit || ""}
                    </td>
                    <td className="py-1.5 text-right">₹{inr(it.unitRate)}</td>
                    {b.hasGst && <td className="py-1.5 text-right">{it.gstRate}%</td>}
                    <td className="py-1.5 text-right font-semibold">₹{inr(it.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="ml-auto w-full sm:w-64 text-sm">
            <div className="flex justify-between py-0.5"><dt>{b.hasGst ? "Taxable value" : "Amount"}</dt><dd>₹{inr(b.taxableValue)}</dd></div>
            {b.hasGst && b.igstAmount > 0 && <div className="flex justify-between py-0.5"><dt>IGST</dt><dd>₹{inr(b.igstAmount)}</dd></div>}
            {b.hasGst && b.igstAmount === 0 && (
              <>
                <div className="flex justify-between py-0.5"><dt>CGST</dt><dd>₹{inr(b.cgstAmount)}</dd></div>
                <div className="flex justify-between py-0.5"><dt>SGST</dt><dd>₹{inr(b.sgstAmount)}</dd></div>
              </>
            )}
            {!!b.roundOff && <div className="flex justify-between py-0.5 text-slate-500"><dt>Round off</dt><dd>₹{inr(b.roundOff)}</dd></div>}
            <div className="flex justify-between py-1.5 mt-1 border-t-2 border-slate-900 font-black"><dt>Total</dt><dd>₹{inr(b.totalAmount)}</dd></div>
            {!cancelled && (
              <>
                <div className="flex justify-between py-0.5 text-emerald-700"><dt>Paid</dt><dd>₹{inr(b.amountPaid)}</dd></div>
                <div className="flex justify-between py-0.5 font-bold"><dt>Balance due</dt><dd className={b.balanceAmount > 0 ? "text-rose-700" : ""}>₹{inr(b.balanceAmount)}</dd></div>
              </>
            )}
          </dl>
          {b.hasGst && <div className="text-[11px] text-slate-500">GST credit (ITC): {b.itcEligible && b.vendorGstin ? (b.status === "VERIFIED" ? "counted in GST" : "counted once verified") : "not claimed"}</div>}
          {b.notes && <div className="text-sm text-slate-600">Notes: {b.notes}</div>}
        </div>

        <div className="space-y-4 min-w-0">
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-2">Bill photo / PDF</div>
            <AttachmentsPanel entityType="PURCHASE_BILL" entityId={id} kinds={["BILL"]} compact />
          </div>
          {finance && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-2">Paid against this bill</div>
              {d.allocations.length === 0 ? (
                <p className="text-sm text-slate-400">Nothing yet.</p>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {d.allocations.map((a: any, i: number) => (
                    <li key={i} className="flex justify-between gap-2">
                      <span>
                        <span className="font-mono text-xs">{a.voucherNumber}</span>
                        <span className="block text-[11px] text-slate-500">
                          {fmtDate(a.paymentDate)} · {MODE[a.paymentMode] || a.paymentMode}
                        </span>
                      </span>
                      <span className="font-semibold">₹{inr(a.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <Link href={`/admin/purchases/vendors/${b.vendorId}`} className="block mt-3 text-xs font-semibold text-slate-600 hover:underline">
                Vendor statement
              </Link>
            </div>
          )}
        </div>
      </div>

      {paying && <PayVendorDialog vendorId={b.vendorId} billId={id} onClose={() => setPaying(false)} onSaved={load} />}
    </div>
  );
}
