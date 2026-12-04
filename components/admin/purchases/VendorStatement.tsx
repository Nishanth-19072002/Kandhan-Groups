"use client";

import { todayLocal } from "@/lib/localDate";
import { useEffect, useState } from "react";
import { Letterhead, type QuoteCompany } from "@/components/admin/quotes/QuoteDocument";
import { inr } from "@/lib/format";
import { fmtDate } from "./shared";

/* eslint-disable @typescript-eslint/no-explicit-any */
export function useVendorStatement(id: string) {
  const [data, setData] = useState<any>(null);
  const [company, setCompany] = useState<QuoteCompany | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    Promise.all([fetch(`/api/admin/purchases/vendors/${id}`).then(async (r) => ({ ok: r.ok, j: await r.json() })), fetch("/api/admin/company").then((r) => r.json())])
      .then(([s, c]) => {
        if (!s.ok) throw new Error(s.j.error || "Could not load the statement");
        setData(s.j);
        setCompany(c.company || null);
      })
      .catch((e) => setError(e.message));
  }, [id, tick]);
  return { data, company, error, reload: () => setTick((t) => t + 1) };
}

/** Vendor ledger: bills (we owe) and payments (we paid) by date, with a running balance. */
export default function VendorStatementDocument({ data, company, printable }: { data: any; company: QuoteCompany | null; printable?: boolean }) {
  const v = data.vendor;
  const t = data.totals;
  const cellB = "border border-slate-300 px-2 py-1.5";
  return (
    <article className="text-[13px] text-slate-900">
      {printable && (
        <header className="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-3 mb-3">
          <Letterhead company={company} />
          <div className="text-right shrink-0">
            <div className="text-lg font-black tracking-widest text-amber-700">VENDOR STATEMENT</div>
            <div className="text-[11px] text-slate-500">As on {fmtDate(todayLocal())}</div>
          </div>
        </header>
      )}
      <section className="grid sm:grid-cols-2 gap-4 mb-3">
        <div>
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Vendor</div>
          <div className="font-bold text-base">{v.firmName || v.contactPerson}</div>
          {v.firmName && <div className="text-xs">Contact: {v.contactPerson}</div>}
          <div className="text-xs text-slate-600">{[v.phone, v.city].filter(Boolean).join(" · ")}</div>
          {v.fullAddress && <div className="text-xs text-slate-600 whitespace-pre-line">{v.fullAddress}</div>}
          <div className="text-xs font-semibold">GSTIN: {v.gstin || "—"}</div>
        </div>
        <dl className="text-sm sm:justify-self-end w-full sm:w-64">
          <div className="flex justify-between py-0.5"><dt>Total billed</dt><dd>₹{inr(t.billed)}</dd></div>
          <div className="flex justify-between py-0.5"><dt>Total paid{t.tds ? " (incl. TDS)" : ""}</dt><dd>₹{inr(t.paid)}</dd></div>
          {t.tds > 0 && <div className="flex justify-between py-0.5 text-slate-500"><dt>of which TDS</dt><dd>₹{inr(t.tds)}</dd></div>}
          <div className="flex justify-between py-1 border-t-2 border-slate-900 font-black"><dt>{t.advance > 0 ? "Advance with vendor" : "Balance due"}</dt><dd>₹{inr(t.advance > 0 ? t.advance : t.due)}</dd></div>
        </dl>
      </section>
      <table className="w-full border-collapse text-[12px]">
        <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-600">
          <tr>
            <th className={`${cellB} text-left`}>Date</th>
            <th className={`${cellB} text-left`}>Ref.</th>
            <th className={`${cellB} text-left`}>Details</th>
            <th className={`${cellB} text-right`}>Bill (₹)</th>
            <th className={`${cellB} text-right`}>Paid (₹)</th>
            <th className={`${cellB} text-right`}>Balance (₹)</th>
          </tr>
        </thead>
        <tbody>
          {data.lines.length === 0 ? (
            <tr>
              <td colSpan={6} className={`${cellB} text-center text-slate-400`}>No bills or payments yet.</td>
            </tr>
          ) : (
            data.lines.map((l: any, i: number) => (
              <tr key={i}>
                <td className={`${cellB} whitespace-nowrap`}>{fmtDate(l.date)}</td>
                <td className={`${cellB} font-mono text-[11px]`}>
                  {printable ? l.ref : <a href={l.kind === "BILL" ? `/admin/purchases/bills/${l.id}` : "/admin/purchases/payments"} className="hover:underline">{l.ref}</a>}
                </td>
                <td className={cellB}>{l.detail}</td>
                <td className={`${cellB} text-right`}>{l.debit ? inr(l.debit) : ""}</td>
                <td className={`${cellB} text-right`}>{l.credit ? inr(l.credit) : ""}</td>
                <td className={`${cellB} text-right font-semibold`}>
                  {inr(Math.abs(l.balance))}
                  {l.balance < 0 ? " adv" : ""}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
      <p className="text-[11px] text-slate-500 mt-2">Balance = what we owe the vendor; &quot;adv&quot; = advance we have paid ahead of bills.</p>
    </article>
  );
}
