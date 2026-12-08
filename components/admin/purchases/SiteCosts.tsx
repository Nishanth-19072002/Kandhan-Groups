"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { inr } from "@/lib/format";
import { StatusPill, fmtDate } from "./shared";

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Site cost & margin on a sales order (shown to accounts only — others get nothing). */
export default function SiteCosts({ orderId }: { orderId: string }) {
  const [d, setD] = useState<any>(null);
  useEffect(() => {
    fetch(`/api/admin/purchases/site/${orderId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setD)
      .catch(() => {});
  }, [orderId]);
  if (!d) return null;
  const stat = (labelText: string, v: number, cls = "text-slate-900") => (
    <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">{labelText}</div>
      <div className={`text-sm font-extrabold ${cls}`}>₹{inr(v)}</div>
    </div>
  );
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Site costs &amp; margin (ex-GST, not printed)</div>
        <div className="flex gap-2">
          <Link href={`/admin/purchases/bills/new?site=${orderId}`} className="text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50">
            Add bill for this site
          </Link>
          <Link href={`/admin/purchases/orders/new?site=${orderId}`} className="text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50">
            New PO for this site
          </Link>
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {stat("Order value", d.contractTaxable)}
        {stat("Site cost", d.cost, "text-rose-700")}
        {stat("Expected margin", d.expectedMargin, d.expectedMargin < 0 ? "text-rose-700" : "text-emerald-700")}
        {stat("Due to vendors", d.dueToVendors, d.dueToVendors > 0 ? "text-amber-700" : "text-slate-900")}
      </div>
      {d.bills.length > 0 ? (
        <ul className="divide-y divide-slate-100 text-sm">
          {d.bills.map((b: any) => (
            <li key={b.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
              <Link href={`/admin/purchases/bills/${b.id}`} className="hover:underline">
                <span className="font-semibold">{b.vendorName}</span> <span className="font-mono text-[11px] text-slate-500">{b.billNumber}</span>
                <span className="text-[11px] text-slate-500"> · {fmtDate(b.billDate)}</span>
              </Link>
              <span className="flex items-center gap-2">
                <StatusPill status={b.status} payment={b.paymentStatus} />
                <span className="font-semibold">₹{inr(b.totalAmount)}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-400">No bills tagged to this site yet.</p>
      )}
      <p className="text-[11px] text-slate-500">
        Site cost = purchase bills{d.siteExpenses ? ` + ₹${inr(d.siteExpenses)} site expenses` : ""}. Bills with claimable GST count without GST; others count in full.
      </p>
    </div>
  );
}
