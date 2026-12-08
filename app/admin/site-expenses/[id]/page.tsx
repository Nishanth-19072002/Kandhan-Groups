"use client";

import { use, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import RowMenu from "@/components/admin/RowMenu";
import { EntryDialog, ProofsDialog, SiteDialog, TYPE, type EntryRow, type EntryType } from "@/components/admin/siteExpenses/dialogs";
import { btn, btnPrimary, fmtDate } from "@/components/admin/purchases/shared";
import { inr } from "@/lib/format";

interface Person {
  userId: string;
  name: string;
  role: string;
  advanced: number;
  spent: number;
  settled: number;
  returned: number;
  balance: number;
  toVerify: number;
}
interface SiteData {
  site: { id: string; siteCode: string; name: string; location: string | null; status: "ACTIVE" | "CLOSED"; orderConfirmationId: string | null; orderNumber: string | null; notes: string | null };
  isFinance: boolean;
  people: Person[];
  entries: EntryRow[];
  totals: null | {
    advanced: number;
    spent: number;
    settled: number;
    returned: number;
    withPeople: number;
    owedToPeople: number;
    cashOut: number;
    bills: { billed: number; paid: number; count: number };
    projectSpend: number;
  };
}

const MODE: Record<string, string> = { CASH: "Cash", UPI: "UPI", NEFT_RTGS: "NEFT", CHEQUE: "Cheque" };

function balanceText(b: number, self = false) {
  if (Math.abs(b) < 0.005) return { text: "Settled", cls: "text-slate-500" };
  if (b > 0) return { text: `₹${inr(b)} cash with ${self ? "you" : "them"}`, cls: "text-amber-700" };
  return { text: self ? `₹${inr(-b)} owed to you` : `We owe ₹${inr(-b)}`, cls: "text-rose-700" };
}

export default function SitePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [d, setD] = useState<SiteData | null>(null);
  const [error, setError] = useState("");
  const [categories, setCategories] = useState<string[]>([]);
  const [editingSite, setEditingSite] = useState(false);
  const [dialog, setDialog] = useState<{ type: EntryType; person: Person; amount?: number; entry?: EntryRow } | null>(null);
  const [proofs, setProofs] = useState<EntryRow | null>(null);
  const [personFilter, setPersonFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");

  const load = useCallback(async () => {
    const r = await fetch(`/api/admin/site-expenses/${id}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setError(j.error || "Could not load the site");
    setD(j);
  }, [id]);
  useEffect(() => {
    load();
    fetch("/api/admin/site-expenses/categories")
      .then((r) => r.json())
      .then((j) => setCategories(j.categories || []))
      .catch(() => {});
  }, [load]);

  const entries = useMemo(
    () => (d?.entries || []).filter((e) => (!personFilter || e.userId === personFilter) && (!typeFilter || e.entryType === typeFilter)),
    [d, personFilter, typeFilter]
  );

  if (error) return <div className="p-8 text-sm text-rose-700">{error}</div>;
  if (!d) return <div className="p-8 text-sm text-slate-500">Loading site…</div>;
  const s = d.site;
  const fin = d.isFinance;
  const open = s.status === "ACTIVE";

  async function review(e: EntryRow, action: "VERIFY" | "UNVERIFY" | "REJECT" | "RESTORE") {
    let reason: string | null = null;
    if (action === "REJECT") {
      reason = prompt(`Reject ${e.voucherNumber} (₹${inr(e.amount)})? It will not count. Reason (they will see it):`, "");
      if (!reason) return;
    }
    const r = await fetch(`/api/admin/site-expenses/entries/${e.id}/review`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, reason }) });
    if (!r.ok) return alert((await r.json().catch(() => ({}))).error || "Could not update");
    load();
  }
  async function remove(e: EntryRow) {
    if (!confirm(`Delete ${e.voucherNumber} — ${TYPE[e.entryType].label} ₹${inr(e.amount)}? Its proofs go too.`)) return;
    const r = await fetch(`/api/admin/site-expenses/entries/${e.id}`, { method: "DELETE" });
    if (!r.ok) return alert((await r.json().catch(() => ({}))).error || "Could not delete");
    load();
  }
  async function setStatus(status: "ACTIVE" | "CLOSED") {
    if (status === "CLOSED" && d && d.people.some((p) => Math.abs(p.balance) >= 0.005) && !confirm("Some people still hold cash or are owed money. Close the site anyway?")) return;
    const r = await fetch(`/api/admin/site-expenses/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
    if (!r.ok) return alert((await r.json().catch(() => ({}))).error || "Could not update");
    load();
  }
  function downloadCsv() {
    const rows = [["Date", "Voucher", "Person", "Type", "What for", "Category", "Mode", "Ref", "In (₹)", "Out (₹)", "Balance after (₹)", "Status", "Proofs"]];
    for (const e of [...entries].reverse()) {
      const inflow = TYPE[e.entryType].sign > 0;
      rows.push([e.entryDate, e.voucherNumber, e.userName, TYPE[e.entryType].label, e.description, e.category || "", e.paymentMode ? MODE[e.paymentMode] || e.paymentMode : "", e.referenceNumber || "", inflow ? String(e.amount) : "", inflow ? "" : String(e.amount), String(e.balanceAfter), e.status === "REJECTED" ? `Rejected: ${e.rejectReason || ""}` : e.verified ? "Verified" : e.entryType === "EXPENSE" ? "To check" : "", String(e.proofCount)]);
    }
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `${s.siteCode.replace(/\//g, "-")} ${s.name.replace(/[^\w ]+/g, "").slice(0, 40)}.csv`;
    a.click();
  }

  const me = !fin ? d.people[0] : null;
  return (
    <div className="max-w-6xl mx-auto space-y-4 pb-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <Link href="/admin/site-expenses" className="text-sm font-semibold text-slate-500 hover:text-slate-900">
            ← Site Expenses
          </Link>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">{s.name}</h1>
          <div className="text-sm text-slate-600 flex flex-wrap gap-x-3">
            <span className="font-mono">{s.siteCode}</span>
            {s.orderNumber && (
              <Link href={`/admin/orders/${s.orderConfirmationId}`} className="font-mono font-semibold text-amber-700 hover:underline">
                {s.orderNumber}
              </Link>
            )}
            {s.location && <span>{s.location}</span>}
            {!open && <span className="font-bold text-slate-500">Closed</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={downloadCsv} className={btn}>
            Download (Excel)
          </button>
          {fin && (
            <>
              <button type="button" onClick={() => setEditingSite(true)} className={btn}>
                Edit site / people
              </button>
              <button type="button" onClick={() => setStatus(open ? "CLOSED" : "ACTIVE")} className={btn}>
                {open ? "Close site" : "Reopen"}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Totals (accounts) */}
      {fin && d.totals && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {[
            ["Given (advances)", d.totals.advanced, "text-sky-700"],
            ["Spent (expenses)", d.totals.spent, "text-slate-900"],
            ["Cash with people", d.totals.withPeople, "text-amber-700"],
            ["We owe people", d.totals.owedToPeople, "text-rose-700"],
            ["Purchase bills", d.totals.bills.billed, "text-slate-900"],
            ["Total site spend", d.totals.projectSpend, "text-slate-900"],
          ].map(([l, v, c]) => (
            <div key={l as string} className="bg-white border border-slate-200 rounded-xl px-3 py-2.5">
              <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">{l}</div>
              <div className={`text-base font-black ${c}`}>₹{inr(v as number)}</div>
            </div>
          ))}
        </div>
      )}
      {fin && d.totals && (
        <p className="text-[11px] text-slate-500">
          Total site spend = expenses{s.orderNumber ? ` + purchase bills on ${s.orderNumber} (${d.totals.bills.count})` : ""}. Money paid out so far: ₹{inr(d.totals.cashOut)} (advances + paid back − returned).
        </p>
      )}

      {/* Wallets */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {d.people.length === 0 && (
          <div className="sm:col-span-2 lg:col-span-3 p-6 text-center text-sm text-slate-400 bg-white border border-slate-200 rounded-2xl">
            No people on this site yet{fin ? " — tap Edit site / people." : "."}
          </div>
        )}
        {d.people.map((p) => {
          const b = balanceText(p.balance, !fin);
          return (
            <div key={p.userId} className={`bg-white border rounded-2xl p-4 space-y-2 ${personFilter === p.userId ? "border-amber-400" : "border-slate-200"}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-extrabold text-slate-900">{fin ? p.name : "Your wallet"}</div>
                  <div className={`text-lg font-black ${b.cls}`}>{b.text}</div>
                </div>
                {p.toVerify > 0 && fin && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border border-sky-200 bg-sky-50 text-sky-800">{p.toVerify} to check</span>}
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] [&>*]:flex [&>*]:justify-between [&>*]:gap-2">
                <div>
                  <div className="text-slate-500">Given</div>
                  <div className="font-bold">₹{inr(p.advanced)}</div>
                </div>
                <div>
                  <div className="text-slate-500">Spent</div>
                  <div className="font-bold">₹{inr(p.spent)}</div>
                </div>
                <div>
                  <div className="text-slate-500">Paid back</div>
                  <div className="font-bold">₹{inr(p.settled)}</div>
                </div>
                <div>
                  <div className="text-slate-500">Returned</div>
                  <div className="font-bold">₹{inr(p.returned)}</div>
                </div>
              </div>
              {open && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button type="button" onClick={() => setDialog({ type: "EXPENSE", person: p })} className="flex-1 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold">
                    Add expense
                  </button>
                  {fin && (
                    <button type="button" onClick={() => setDialog({ type: "ADVANCE", person: p })} className="flex-1 px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-bold">
                      Give advance
                    </button>
                  )}
                  {fin && p.balance < -0.004 && (
                    <button type="button" onClick={() => setDialog({ type: "SETTLEMENT", person: p, amount: -p.balance })} className="flex-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold">
                      Pay ₹{inr(-p.balance)}
                    </button>
                  )}
                  {fin && p.balance > 0.004 && (
                    <button type="button" onClick={() => setDialog({ type: "RETURN", person: p, amount: p.balance })} className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-slate-800 text-sm font-semibold hover:bg-slate-50">
                      Collect back
                    </button>
                  )}
                </div>
              )}
              {fin && (
                <button type="button" onClick={() => setPersonFilter(personFilter === p.userId ? "" : p.userId)} className="text-xs font-semibold text-slate-600 hover:underline">
                  {personFilter === p.userId ? "Show everyone's entries" : "Show only their entries"}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Ledger */}
      <div className="bg-white border border-slate-200 rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-100">
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">
            {fin ? "All entries" : "Your entries"} · {entries.length}
          </div>
          <div className="flex flex-wrap gap-1">
            {["", "ADVANCE", "EXPENSE", "SETTLEMENT", "RETURN"].map((t) => (
              <button key={t || "all"} type="button" onClick={() => setTypeFilter(t)} className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${typeFilter === t ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200"}`}>
                {t ? TYPE[t as EntryType].label : "All"}
              </button>
            ))}
          </div>
        </div>
        {entries.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-400">No entries yet.</div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {entries.map((e) => {
              const t = TYPE[e.entryType];
              const rejected = e.status === "REJECTED";
              const mine = !fin;
              return (
                <li key={e.id} className={`px-4 py-3 flex items-start gap-3 ${rejected ? "opacity-60" : ""}`}>
                  <div className="w-16 shrink-0 text-[11px] text-slate-500">
                    {fmtDate(e.entryDate)}
                    <div className="font-mono text-[10px]">{e.voucherNumber.split("/").slice(-1)}</div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${t.cls}`}>{t.label}</span>
                      {fin && <span className="text-xs font-semibold text-slate-700">{e.userName}</span>}
                      {e.category && <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{e.category}</span>}
                      {e.entryType === "EXPENSE" && !rejected && (e.verified ? <span className="text-[10px] font-bold text-emerald-700">✓ checked</span> : <span className="text-[10px] font-bold text-sky-700">to check</span>)}
                      {rejected && <span className="text-[10px] font-bold text-rose-700">rejected{e.rejectReason ? `: ${e.rejectReason}` : ""}</span>}
                    </div>
                    <div className={`text-sm text-slate-800 ${rejected ? "line-through" : ""}`}>{e.description}</div>
                    <div className="text-[11px] text-slate-500">
                      {e.paymentMode && `${MODE[e.paymentMode] || e.paymentMode}${e.referenceNumber ? ` · ${e.referenceNumber}` : ""} · `}
                      <button type="button" onClick={() => setProofs(e)} className={`font-semibold hover:underline ${e.proofCount ? "text-slate-700" : e.entryType === "EXPENSE" ? "text-amber-700" : "text-slate-500"}`}>
                        {e.proofCount ? `${e.proofCount} proof${e.proofCount > 1 ? "s" : ""}` : e.entryType === "EXPENSE" ? "No bill — add" : "Add proof"}
                      </button>
                      {e.enteredBy && fin && ` · by ${e.enteredBy}`}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className={`font-extrabold ${t.sign > 0 ? "text-sky-700" : "text-slate-900"}`}>
                      {t.sign > 0 ? "+" : "−"}₹{inr(e.amount)}
                    </div>
                    <div className="text-[10px] text-slate-400">bal ₹{inr(e.balanceAfter)}</div>
                  </div>
                  <RowMenu
                    items={[
                      { label: "Proofs", onClick: () => setProofs(e) },
                      { label: "Edit", onClick: () => { const p = d.people.find((x) => x.userId === e.userId); if (p) setDialog({ type: e.entryType, person: p, entry: e }); }, hidden: !open || (mine && e.verified) },
                      { label: "Mark checked", onClick: () => review(e, "VERIFY"), hidden: !fin || e.entryType !== "EXPENSE" || e.verified || rejected },
                      { label: "Undo checked", onClick: () => review(e, "UNVERIFY"), hidden: !fin || !e.verified },
                      { label: "Reject", onClick: () => review(e, "REJECT"), hidden: !fin || rejected, danger: true, separator: true },
                      { label: "Restore", onClick: () => review(e, "RESTORE"), hidden: !fin || !rejected },
                      { label: "Delete", onClick: () => remove(e), hidden: e.verified || (mine && e.entryType !== "EXPENSE"), danger: true },
                    ]}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {me && open && (
        <div className="fixed bottom-4 inset-x-4 md:hidden">
          <button type="button" onClick={() => setDialog({ type: "EXPENSE", person: me })} className={`${btnPrimary} w-full py-3 text-base shadow-xl`}>
            Add expense
          </button>
        </div>
      )}

      {dialog && (
        <EntryDialog
          siteId={id}
          type={dialog.type}
          person={{ id: dialog.person.userId, name: fin ? dialog.person.name : "You", balance: dialog.person.balance }}
          presetAmount={dialog.amount}
          entry={dialog.entry || null}
          categories={categories}
          onClose={() => setDialog(null)}
          onSaved={load}
        />
      )}
      {proofs && (
        <ProofsDialog
          entry={proofs}
          onClose={() => {
            setProofs(null);
            load();
          }}
        />
      )}
      {editingSite && (
        <SiteDialog
          site={{ id: s.id, name: s.name, location: s.location, orderConfirmationId: s.orderConfirmationId, notes: s.notes, memberIds: d.people.map((p) => p.userId) }}
          onClose={() => setEditingSite(false)}
          onSaved={() => {
            setEditingSite(false);
            load();
          }}
        />
      )}
    </div>
  );
}
