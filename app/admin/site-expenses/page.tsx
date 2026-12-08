"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { SiteDialog } from "@/components/admin/siteExpenses/dialogs";
import { btnPrimary, useIsFinance } from "@/components/admin/purchases/shared";
import { inr } from "@/lib/format";

interface SiteRow {
  id: string;
  siteCode: string;
  name: string;
  location: string | null;
  status: "ACTIVE" | "CLOSED";
  orderId: string | null;
  orderNumber: string | null;
  memberCount: number;
  myBalance: number;
  advanced?: number;
  spent?: number;
  withPeople?: number;
  owedToPeople?: number;
  toVerify?: number;
}

/** Site Expenses: every site with the cash given to people and what they have spent. */
export default function SiteExpensesPage() {
  const finance = useIsFinance();
  const [rows, setRows] = useState<SiteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const load = useCallback(async () => {
    const d = await fetch("/api/admin/site-expenses").then((r) => r.json());
    setRows(d.sites || []);
    setLoading(false);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const shown = rows.filter((r) => showClosed || r.status === "ACTIVE");
  const tot = (k: "advanced" | "spent" | "withPeople" | "owedToPeople") => rows.filter((r) => r.status === "ACTIVE").reduce((a, r) => a + (r[k] || 0), 0);
  const toVerify = rows.reduce((a, r) => a + (r.toVerify || 0), 0);

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Site Expenses</h1>
          <p className="text-sm text-slate-500">{finance ? "Advances given to people for each site, what they spent, and who holds or is owed how much." : "Your sites — add what you spend, with the bill."}</p>
        </div>
        {finance && (
          <button type="button" onClick={() => setCreating(true)} className={btnPrimary}>
            New site
          </button>
        )}
      </div>

      {finance && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            ["Given to people", tot("advanced"), "text-sky-700"],
            ["Spent on sites", tot("spent"), "text-slate-900"],
            ["Cash with people", tot("withPeople"), "text-amber-700"],
            ["We owe people", tot("owedToPeople"), "text-rose-700"],
          ].map(([l, v, c]) => (
            <div key={l as string} className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">{l}</div>
              <div className={`text-xl font-black ${c}`}>₹{inr(v as number)}</div>
            </div>
          ))}
        </div>
      )}
      {finance && toVerify > 0 && <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-2 text-sm text-sky-900">{toVerify} expense{toVerify > 1 ? "s" : ""} waiting for you to check against the bill.</div>}

      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>{loading ? "Loading…" : `${shown.length} site${shown.length === 1 ? "" : "s"}`}</span>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} className="accent-amber-500" />
          Show closed sites
        </label>
      </div>

      <div className="grid md:grid-cols-2 gap-3">
        {!loading && shown.length === 0 && (
          <div className="md:col-span-2 p-8 text-center text-sm text-slate-400 bg-white border border-slate-200 rounded-2xl">
            {finance ? "No sites yet — tap New site." : "You are not on any site yet. Accounts will add you."}
          </div>
        )}
        {shown.map((s) => (
          <Link key={s.id} href={`/admin/site-expenses/${s.id}`} className={`block bg-white border border-slate-200 rounded-2xl p-4 hover:border-amber-300 ${s.status === "CLOSED" ? "opacity-60" : ""}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-extrabold text-slate-900 truncate">{s.name}</div>
                <div className="text-[11px] text-slate-500">
                  <span className="font-mono">{s.siteCode}</span>
                  {s.orderNumber && <span className="font-mono"> · {s.orderNumber}</span>}
                  {s.location && ` · ${s.location}`} · {s.memberCount} {s.memberCount === 1 ? "person" : "people"}
                  {s.status === "CLOSED" && " · closed"}
                </div>
              </div>
              {finance && !!s.toVerify && <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full border border-sky-200 bg-sky-50 text-sky-800">{s.toVerify} to check</span>}
            </div>
            {finance ? (
              <div className="grid grid-cols-4 gap-2 mt-3 text-xs">
                <div>
                  <div className="text-slate-500">Given</div>
                  <div className="font-bold">₹{inr(s.advanced || 0)}</div>
                </div>
                <div>
                  <div className="text-slate-500">Spent</div>
                  <div className="font-bold">₹{inr(s.spent || 0)}</div>
                </div>
                <div>
                  <div className="text-slate-500">With people</div>
                  <div className="font-bold text-amber-700">₹{inr(s.withPeople || 0)}</div>
                </div>
                <div>
                  <div className="text-slate-500">We owe</div>
                  <div className={`font-bold ${(s.owedToPeople || 0) > 0 ? "text-rose-700" : ""}`}>₹{inr(s.owedToPeople || 0)}</div>
                </div>
              </div>
            ) : (
              <div className="mt-3">
                <div className="text-xs text-slate-500">{s.myBalance >= 0 ? "Cash with you" : "Owed to you"}</div>
                <div className={`text-2xl font-black ${s.myBalance >= 0 ? "text-emerald-700" : "text-rose-700"}`}>₹{inr(Math.abs(s.myBalance))}</div>
              </div>
            )}
          </Link>
        ))}
      </div>

      {creating && (
        <SiteDialog
          onClose={() => setCreating(false)}
          onSaved={(id) => {
            setCreating(false);
            window.location.href = `/admin/site-expenses/${id}`;
          }}
        />
      )}
    </div>
  );
}
