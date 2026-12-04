"use client";

import { Letterhead, type QuoteCompany } from "@/components/admin/quotes/QuoteDocument";
import { rupeesInWords } from "@/lib/amountInWords";
import { inr } from "@/lib/format";
import { fmtDate } from "./shared";

/* eslint-disable @typescript-eslint/no-explicit-any */
/** The purchase order as the vendor sees it (A4). */
export default function PODocument({ d }: { d: { po: any; items: any[]; vendor: any; order: any; company: QuoteCompany | null } }) {
  const { po, items, vendor, company } = d;
  const cellB = "border border-slate-300 px-2 py-1.5";
  const hasGst = items.some((i) => Number(i.gstRate) > 0);
  return (
    <article className="text-[13px] text-slate-900">
      <header className="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-3">
        <Letterhead company={company} />
        <div className="text-right shrink-0">
          <div className="text-lg font-black tracking-widest text-amber-700">PURCHASE ORDER</div>
          <div className="font-mono font-bold">{po.poNumber}</div>
          <div className="text-xs text-slate-600">Date: {fmtDate(po.poDate)}</div>
          {po.status === "CANCELLED" && <div className="text-xs font-bold text-rose-700">CANCELLED</div>}
        </div>
      </header>
      <section className="grid sm:grid-cols-2 gap-4 py-3">
        <div className="border border-slate-300 rounded-md p-3">
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-1">To (vendor)</div>
          <div className="font-bold">{po.vendorName || vendor?.firmName || vendor?.contactPerson}</div>
          {vendor?.firmName && <div className="text-xs">Attn: {vendor.contactPerson}</div>}
          {vendor?.fullAddress && <div className="text-xs text-slate-700 whitespace-pre-line">{vendor.fullAddress}</div>}
          <div className="text-xs text-slate-700">{[vendor?.phone, vendor?.city].filter(Boolean).join(" · ")}</div>
          <div className="text-xs font-semibold">GSTIN: {po.vendorGstin || "—"}</div>
        </div>
        <div className="border border-slate-300 rounded-md p-3">
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-1">Deliver to</div>
          <div className="text-xs text-slate-800 whitespace-pre-line">{po.deliveryAddress || company?.address || "—"}</div>
          {d.order && <div className="text-xs text-slate-600 mt-1">Site ref: {d.order.orderNumber}</div>}
        </div>
      </section>
      <table className="w-full border-collapse text-[12px]">
        <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-600">
          <tr>
            <th className={`${cellB} w-8`}>#</th>
            <th className={`${cellB} text-left`}>Item</th>
            <th className={`${cellB} text-right`}>Qty</th>
            <th className={`${cellB} text-center`}>Unit</th>
            <th className={`${cellB} text-right`}>Rate (₹)</th>
            {hasGst && <th className={`${cellB} text-right`}>GST</th>}
            <th className={`${cellB} text-right`}>Amount (₹)</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={i}>
              <td className={`${cellB} text-center text-slate-500`}>{i + 1}</td>
              <td className={`${cellB} whitespace-pre-line`}>{it.description}</td>
              <td className={`${cellB} text-right`}>{Number(it.quantity).toLocaleString("en-IN")}</td>
              <td className={`${cellB} text-center`}>{it.unit || ""}</td>
              <td className={`${cellB} text-right`}>{inr(it.unitRate)}</td>
              {hasGst && <td className={`${cellB} text-right`}>{it.gstRate}%</td>}
              <td className={`${cellB} text-right font-semibold`}>{inr(it.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <section className="grid sm:grid-cols-[1fr_auto] gap-4 mt-3">
        <div className="text-xs">
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Amount in words</div>
          <div className="font-semibold mt-0.5">{rupeesInWords(po.totalAmount)}</div>
        </div>
        <dl className="w-full sm:w-64">
          <div className="flex justify-between py-0.5"><dt>Taxable value</dt><dd>₹{inr(po.taxableValue)}</dd></div>
          {po.igstAmount > 0 ? (
            <div className="flex justify-between py-0.5"><dt>IGST</dt><dd>₹{inr(po.igstAmount)}</dd></div>
          ) : (
            hasGst && (
              <>
                <div className="flex justify-between py-0.5"><dt>CGST</dt><dd>₹{inr(po.cgstAmount)}</dd></div>
                <div className="flex justify-between py-0.5"><dt>SGST</dt><dd>₹{inr(po.sgstAmount)}</dd></div>
              </>
            )
          )}
          <div className="flex justify-between py-1.5 mt-1 border-t-2 border-slate-900 text-base font-black"><dt>Total</dt><dd>₹{inr(po.totalAmount)}</dd></div>
        </dl>
      </section>
      <section className="mt-5 pt-3 border-t border-slate-200 text-xs">
        <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-1">Terms</div>
        <p className="whitespace-pre-line text-slate-700">{po.terms || "Please quote our PO number on your bill."}</p>
      </section>
      <footer className="mt-10 flex justify-end text-xs">
        <div className="text-center">
          <div className="h-12" />
          <div className="border-t border-slate-400 pt-1 font-semibold">For {company?.companyName || "Kandhan Groups"}</div>
          <div className="text-slate-500">Authorised signatory</div>
        </div>
      </footer>
    </article>
  );
}
