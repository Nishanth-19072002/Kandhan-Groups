"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import RowMenu from "@/components/admin/RowMenu";
import ConfirmQuoteDialog from "@/components/admin/quotes/ConfirmQuoteDialog";
import { inr, quoteLabel } from "@/lib/format";

interface QuoteRow {
  id: string;
  quoteNumber: string;
  currentRevision: number;
  status: string;
  createdAt: string;
  clientId: string;
  clientName: string;
  clientCode: string | null;
  clientPhone: string;
  companyName: string | null;
  enquiryId: string | null;
  enquiryNumber: string | null;
  orderId: string | null;
  orderNumber: string | null;
  grandTotal: number;
  allRevisions: { revisionNumber: number; grandTotal: number; quoteDate: string; createdAt: string }[];
}

/** One line in the table = one version of a quotation (original, R1, R2 …). */
interface VersionRow {
  key: string;
  quote: QuoteRow;
  revision: number;
  isCurrent: boolean;
  date: string;
  amount: number;
}

const STATUS: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: "Draft", cls: "bg-slate-100 text-slate-700 border-slate-200" },
  PENDING_APPROVAL: { label: "Pending approval", cls: "bg-violet-50 text-violet-800 border-violet-200" },
  SENT_TO_CLIENT: { label: "Sent to client", cls: "bg-sky-50 text-sky-800 border-sky-200" },
  REVISED: { label: "Revised", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  CONFIRMED: { label: "Confirmed", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  DECLINED: { label: "Declined", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};
const FILTERS = ["ALL", "DRAFT", "SENT_TO_CLIENT", "REVISED", "CONFIRMED"] as const;

const fmtDate = (d?: string | null) => {
  if (!d) return "—";
  const iso = d.length <= 10 ? d : d.replace(" ", "T") + (d.includes("Z") ? "" : "Z");
  const dt = new Date(iso);
  return isNaN(dt.getTime()) ? d : dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

function QuotationsInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const [rows, setRows] = useState<QuoteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("ALL");
  const [confirming, setConfirming] = useState<VersionRow | null>(null);

  // Old links (?enquiryId= / ?quoteId=) go to the new pages
  useEffect(() => {
    const e = sp.get("enquiryId");
    const q = sp.get("quoteId");
    if (e) router.replace(`/admin/quotations/new?enquiryId=${e}`);
    else if (q) router.replace(`/admin/quotations/${q}`);
  }, [sp, router]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fetch("/api/admin/quotations").then((r) => r.json());
      if (d.quotations) setRows(d.quotations);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function remove(q: QuoteRow) {
    if (!confirm(`Delete ${q.quoteNumber} and all its versions? This cannot be undone.`)) return;
    const r = await fetch(`/api/admin/quotations/${q.id}`, { method: "DELETE" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return alert(d.error || "Could not delete");
    load();
  }

  const versions = useMemo(() => {
    const s = search.trim().toLowerCase();
    const out: VersionRow[] = [];
    for (const q of rows) {
      if (filter !== "ALL" && q.status !== filter) continue;
      if (s && ![q.quoteNumber, q.enquiryNumber, q.orderNumber, q.clientName, q.clientCode, q.companyName, q.clientPhone].filter(Boolean).some((v) => String(v).toLowerCase().includes(s))) continue;
      const revs = q.allRevisions.length ? [...q.allRevisions].sort((a, b) => b.revisionNumber - a.revisionNumber) : [{ revisionNumber: q.currentRevision, grandTotal: q.grandTotal, quoteDate: q.createdAt, createdAt: q.createdAt }];
      for (const r of revs) {
        out.push({
          key: `${q.id}:${r.revisionNumber}`,
          quote: q,
          revision: r.revisionNumber,
          isCurrent: r.revisionNumber === q.currentRevision,
          date: r.quoteDate || r.createdAt,
          amount: r.grandTotal,
        });
      }
    }
    return out;
  }, [rows, search, filter]);

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Quotations</h1>
          <p className="text-sm text-slate-500 mt-0.5">Every version is listed: the first is just the number, then R1, R2… Only the latest can be edited; any version the client accepts can be confirmed.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={load} className="whitespace-nowrap px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold text-sm">
            Refresh
          </button>
          <Link href="/admin/quotations/new" className="whitespace-nowrap px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm">
            New quotation
          </Link>
        </div>
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search quotation, enquiry, sales order, client…"
          className="w-full md:max-w-md px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-sm focus:outline-none focus:border-amber-500"
        />
        <div className="flex gap-1.5 overflow-x-auto">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${filter === f ? "bg-[#0B192C] text-white" : "bg-slate-100 text-slate-600 hover:text-slate-900"}`}
            >
              {f === "ALL" ? "All" : STATUS[f].label} ({f === "ALL" ? rows.length : rows.filter((r) => r.status === f).length})
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-sm text-slate-500">Loading quotations…</div>
        ) : versions.length === 0 ? (
          <div className="py-16 text-center">
            <div className="text-sm font-bold text-slate-800">No quotations found</div>
            <p className="text-xs text-slate-500 mt-1">Create one from an enquiry.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider border-b border-slate-200 text-[10px] font-bold">
                <tr>
                  <th className="py-3 px-4">Quotation</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Client</th>
                  <th className="py-3 px-4">Enquiry</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 w-16 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {versions.map((v) => {
                  const q = v.quote;
                  const confirmed = q.status === "CONFIRMED";
                  const href = `/admin/quotations/${q.id}?revision=${v.revision}`;
                  return (
                    <tr key={v.key} className={`align-top ${v.isCurrent ? "hover:bg-slate-50/70" : "bg-slate-50/40 text-slate-500 hover:bg-slate-50"}`}>
                      <td className="py-3 px-4">
                        <Link href={href} className={`font-mono font-bold hover:text-amber-700 ${v.isCurrent ? "text-slate-900" : "text-slate-500"}`}>
                          {quoteLabel(q.quoteNumber, v.revision)}
                        </Link>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-xs">{fmtDate(v.date)}</td>
                      <td className="py-3 px-4">
                        <div className={`font-bold ${v.isCurrent ? "text-slate-900" : "text-slate-500"}`}>{q.companyName || q.clientName}</div>
                        <div className="text-xs text-slate-500">
                          <span className="font-mono">{q.clientCode}</span>
                          {q.companyName ? ` · ${q.clientName}` : ""}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs">{q.enquiryNumber || "—"}</td>
                      <td className={`py-3 px-4 text-right font-bold whitespace-nowrap ${v.isCurrent ? "text-slate-900" : "text-slate-500"}`}>₹{inr(v.amount)}</td>
                      <td className="py-3 px-4">
                        {v.isCurrent ? (
                          <>
                            <span className={`inline-block text-[11px] font-bold px-2.5 py-1 rounded-full border ${STATUS[q.status]?.cls || STATUS.DRAFT.cls}`}>{STATUS[q.status]?.label || q.status}</span>
                            {q.orderNumber && <div className="text-[11px] font-mono font-bold text-emerald-700 mt-1">{q.orderNumber}</div>}
                          </>
                        ) : (
                          <span className="text-xs">Superseded by {q.currentRevision > 0 ? `R${q.currentRevision}` : "the latest version"}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <RowMenu
                          items={[
                            { label: "View / print", href },
                            { label: "View sales order", href: `/admin/orders/${q.orderId}`, hidden: !confirmed || !q.orderId },
                            { label: "Edit", href: `/admin/quotations/${q.id}/edit`, hidden: confirmed || !v.isCurrent },
                            { label: `Make revision R${q.currentRevision + 1}`, href: `/admin/quotations/${q.id}/revise`, hidden: confirmed || !v.isCurrent },
                            { label: v.isCurrent ? "Confirm quotation" : "Confirm this version", onClick: () => setConfirming(v), hidden: confirmed },
                            { label: "Raise invoice", href: `/admin/invoices/new?orderId=${q.orderId}`, hidden: !confirmed || !q.orderId || !v.isCurrent },
                            { label: "View full details", href: `/admin/file?type=QUOTATION&id=${q.id}`, separator: true },
                            { label: "Delete quotation", onClick: () => remove(q), danger: true, hidden: confirmed || !v.isCurrent },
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

      {confirming && (
        <ConfirmQuoteDialog
          quote={{
            id: confirming.quote.id,
            quoteNumber: confirming.quote.quoteNumber,
            revision: confirming.revision,
            grandTotal: confirming.amount,
            clientName: confirming.quote.clientName,
            enquiryNumber: confirming.quote.enquiryNumber,
          }}
          onClose={() => {
            setConfirming(null);
            load();
          }}
        />
      )}
    </div>
  );
}

export default function QuotationsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading…</div>}>
      <QuotationsInner />
    </Suspense>
  );
}
