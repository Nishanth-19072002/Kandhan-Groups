"use client";

import { todayLocal } from "@/lib/localDate";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { computeTax, resolveInterState } from "@/lib/tax";
import { inr, quoteLabel } from "@/lib/format";
import { Letterhead, type QuoteCompany } from "./QuoteDocument";
import SearchSelect from "@/components/admin/SearchSelect";
import ItemDescription from "@/components/admin/ItemDescription";

type Mode = "new" | "edit" | "revise";

interface Line {
  description: string;
  unit: string;
  quantity: string;
  costRate: string; // internal, never printed
  margin: string; // internal %, never printed
  unitRate: string; // what the client sees
  hsnSacCode?: string | null;
}

interface EnquiryOption {
  id: string;
  enquiryNumber: string | null;
  clientId: string;
  clientName: string;
  clientCode?: string | null;
  companyName: string | null;
  clientPhone: string;
  clientEmail?: string | null;
  gstin: string | null;
  billingAddress?: string | null;
  siteAddress?: string | null;
  description?: string | null;
  status?: string;
}

interface Bank {
  id: string;
  accountNickname: string;
  bankName: string;
  accountNumber: string;
  isDefault: boolean;
}

const emptyLine = (): Line => ({ description: "", unit: "", quantity: "", costRate: "", margin: "", unitRate: "" });
const num = (v: string | number | null | undefined) => {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const r2 = (n: number) => Math.round(n * 100) / 100;
const cell = "w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500";
const internalCell = "w-full px-2 py-1.5 bg-amber-50/60 border border-amber-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500";
const label = "block text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-1";

export default function QuoteEditor({ mode, quoteId, enquiryId: initialEnquiryId }: { mode: Mode; quoteId?: string; enquiryId?: string | null }) {
  const router = useRouter();
  const [company, setCompany] = useState<(QuoteCompany & { defaultGstRate?: number; defaultTerms?: string | null }) | null>(null);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [enquiryOptions, setEnquiryOptions] = useState<EnquiryOption[]>([]);
  const [enquiry, setEnquiry] = useState<EnquiryOption | null>(null);
  const [quote, setQuote] = useState<{ quoteNumber: string; currentRevision: number; status: string; createdAt: string } | null>(null);

  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [discountPct, setDiscountPct] = useState("");
  const [gstRate, setGstRate] = useState(18);
  const [scope, setScope] = useState<string | null>(null); // kept as-is for older quotes; not edited here
  const [terms, setTerms] = useState("");
  const [bankId, setBankId] = useState("");
  const [revisionNote, setRevisionNote] = useState("");
  const [quoteDate, setQuoteDate] = useState(todayLocal());

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [c, b, e] = await Promise.all([
          fetch("/api/admin/company").then((r) => r.json()),
          fetch("/api/admin/banks").then((r) => r.json()),
          fetch("/api/admin/enquiries").then((r) => r.json()),
        ]);
        if (!alive) return;
        setCompany(c.company || null);
        const bankList: Bank[] = b.banks || [];
        setBanks(bankList);
        const allEnq: EnquiryOption[] = e.enquiries || [];

        if (mode === "new") {
          setGstRate(Number(c.company?.defaultGstRate ?? 18));
          setTerms(c.company?.defaultTerms || "");
          setBankId(bankList.find((x) => x.isDefault)?.id || bankList[0]?.id || "");
          setEnquiryOptions(allEnq.filter((x) => x.status !== "CONFIRMED" && x.status !== "CANCELLED"));
          if (initialEnquiryId) {
            const d = await fetch(`/api/admin/enquiries/${initialEnquiryId}`).then((r) => r.json());
            if (d.enquiry) setEnquiry(d.enquiry);
          }
        } else if (quoteId) {
          const d = await fetch(`/api/admin/quotations/${quoteId}`).then((r) => r.json());
          if (!d.quotation) throw new Error(d.error || "Quotation not found");
          const q = d.quotation;
          setQuote({ quoteNumber: q.quoteNumber, currentRevision: q.currentRevision, status: q.status, createdAt: q.createdAt });
          const current: EnquiryOption = {
            id: q.enquiryId,
            enquiryNumber: q.enquiryNumber,
            clientId: q.clientId,
            clientName: q.clientName,
            clientCode: q.clientCode,
            companyName: q.companyName,
            clientPhone: q.clientPhone,
            clientEmail: q.clientEmail,
            gstin: q.gstin,
            billingAddress: q.billingAddress,
            siteAddress: q.siteAddress,
            description: q.enquiryDetails,
          };
          setEnquiry(current);
          setEnquiryOptions([current, ...allEnq.filter((x) => x.id !== q.enquiryId && x.status !== "CONFIRMED" && x.status !== "CANCELLED")]);
          const r = d.activeRevision || {};
          setLines(
            (d.items || []).length
              ? d.items.map((it: { description: string; unit: string; quantity: number; unitRate: number; costRate: number; marginPercent: number; hsnSacCode: string }) => ({
                  description: it.description,
                  unit: it.unit,
                  quantity: String(it.quantity),
                  unitRate: String(it.unitRate),
                  costRate: it.costRate ? String(it.costRate) : "",
                  margin: it.costRate ? String(it.marginPercent ?? "") : "",
                  hsnSacCode: it.hsnSacCode,
                }))
              : [emptyLine()]
          );
          setDiscountPct(r.discountPercent ? String(r.discountPercent) : r.discountAmount && r.subtotal ? String(r2((r.discountAmount / r.subtotal) * 100)) : "");
          setGstRate(Number(r.gstRate ?? 18));
          if (mode === "edit") setQuoteDate((r.quoteDate || r.createdAt || "").slice(0, 10) || new Date().toISOString().slice(0, 10));
          setScope(r.scopeOfWork || null);
          setTerms(r.termsAndConditions || "");
          setBankId(r.bankAccountId || bankList.find((x) => x.isDefault)?.id || "");
        }
      } catch (err) {
        setError((err as Error).message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [mode, quoteId, initialEnquiryId]);

  // Line maths: cost + margin → rate; editing the rate → recalculates the margin
  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const onCost = (i: number, v: string) =>
    setLines((ls) =>
      ls.map((l, j) => {
        if (j !== i) return l;
        const cost = num(v);
        if (cost > 0 && l.margin !== "") return { ...l, costRate: v, unitRate: String(r2(cost * (1 + num(l.margin) / 100))) };
        if (cost > 0 && l.unitRate !== "") return { ...l, costRate: v, margin: String(r2(((num(l.unitRate) - cost) / cost) * 100)) };
        return { ...l, costRate: v };
      })
    );
  const onMargin = (i: number, v: string) =>
    setLines((ls) =>
      ls.map((l, j) => {
        if (j !== i) return l;
        const cost = num(l.costRate);
        return cost > 0 && v !== "" ? { ...l, margin: v, unitRate: String(r2(cost * (1 + num(v) / 100))) } : { ...l, margin: v };
      })
    );
  const onRate = (i: number, v: string) =>
    setLines((ls) =>
      ls.map((l, j) => {
        if (j !== i) return l;
        const cost = num(l.costRate);
        return cost > 0 && v !== "" ? { ...l, unitRate: v, margin: String(r2(((num(v) - cost) / cost) * 100)) } : { ...l, unitRate: v };
      })
    );
  const removeLine = (i: number) => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [emptyLine()]));

  const calc = useMemo(() => {
    const subtotal = r2(lines.reduce((a, l) => a + r2(num(l.quantity) * num(l.unitRate)), 0));
    const totalCost = r2(lines.reduce((a, l) => a + r2(num(l.quantity) * num(l.costRate)), 0));
    const pct = Math.min(100, Math.max(0, num(discountPct)));
    const disc = r2((subtotal * pct) / 100);
    const inter = resolveInterState(company?.gstin, enquiry?.gstin, false);
    const tax = computeTax(subtotal - disc, gstRate, inter);
    const marginAmt = r2(subtotal - disc - totalCost);
    return { subtotal, totalCost, pct, disc, marginAmt, marginPct: totalCost > 0 ? r2((marginAmt / totalCost) * 100) : null, ...tax };
  }, [lines, discountPct, gstRate, company?.gstin, enquiry?.gstin]);

  async function save() {
    setError("");
    if (!enquiry) return setError("Choose the enquiry this quotation is for.");
    const items = lines
      .filter((l) => l.description.trim())
      .map((l) => ({
        description: l.description.trim(),
        unit: l.unit.trim(),
        quantity: num(l.quantity),
        unitRate: num(l.unitRate),
        costRate: l.costRate !== "" ? num(l.costRate) : 0,
        marginPercent: l.costRate !== "" && l.margin !== "" ? num(l.margin) : undefined,
        hsnSacCode: l.hsnSacCode?.trim() || null,
      }));
    if (!items.length) return setError("Add at least one item with a description.");
    if (items.some((it) => it.quantity <= 0)) return setError("Every item needs a quantity.");
    if (items.some((it) => it.unitRate <= 0)) return setError("Every item needs a rate.");

    const body = {
      clientId: enquiry.clientId,
      enquiryId: enquiry.id,
      items,
      gstRate,
      quoteDate,
      discountPercent: calc.pct,
      scopeOfWork: scope,
      termsAndConditions: terms || null,
      bankAccountId: bankId || null,
      negotiationNotes: mode === "revise" ? revisionNote || null : undefined,
    };
    const url = mode === "new" ? "/api/admin/quotations" : mode === "edit" ? `/api/admin/quotations/${quoteId}` : `/api/admin/quotations/${quoteId}/revise`;
    setSaving(true);
    try {
      const r = await fetch(url, { method: mode === "edit" ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Could not save quotation");
      router.push(`/admin/quotations/${d.quotationId || quoteId}`);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading…</div>;

  const numberLabel =
    mode === "new" ? "Number given on save" : mode === "edit" ? quoteLabel(quote!.quoteNumber, quote!.currentRevision) : quoteLabel(quote!.quoteNumber, quote!.currentRevision + 1);
  const title = mode === "new" ? "New quotation" : mode === "edit" ? `Edit ${numberLabel}` : `New revision ${numberLabel}`;
  const locked = quote?.status === "CONFIRMED";
  const canChangeEnquiry = mode !== "revise";

  return (
    <div className="max-w-6xl mx-auto pb-24">
      <div className="mb-4">
        <Link href={quoteId ? `/admin/quotations/${quoteId}` : "/admin/quotations"} className="text-sm font-semibold text-slate-500 hover:text-slate-900">
          ← Back
        </Link>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">{title}</h1>
        <p className="text-sm text-slate-500">
          {mode === "edit" && "Changes are saved into this same version — the number stays the same."}
          {mode === "revise" && `Saved as a new version. ${quoteLabel(quote!.quoteNumber, quote!.currentRevision)} stays unchanged in the history.`}
          {mode === "new" && "The quotation number is created when you save."}
        </p>
      </div>

      {locked && <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">This quotation is confirmed and can no longer be changed.</div>}

      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 sm:p-8 space-y-6">
        {/* Letterhead + number */}
        <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-slate-900 pb-5">
          <Letterhead company={company} />
          <div className="sm:text-right shrink-0">
            <div className="text-lg font-black tracking-widest text-amber-700">QUOTATION</div>
            <div className="font-mono font-bold">{numberLabel}</div>
            <label className="mt-1 flex sm:justify-end items-center gap-2 text-xs text-slate-600">
              Date
              <input type="date" value={quoteDate} onChange={(e) => setQuoteDate(e.target.value)} className="px-2 py-1 border border-slate-300 rounded-lg text-sm text-slate-900" />
            </label>
          </div>
        </header>

        {/* To */}
        <section className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-5">
          <div>
            <div className={label}>Enquiry</div>
            {canChangeEnquiry ? (
              <SearchSelect
                value={enquiry?.id || ""}
                placeholder="Search enquiry no., client, phone…"
                options={[...(enquiry && !enquiryOptions.some((o) => o.id === enquiry.id) ? [enquiry] : []), ...enquiryOptions].map((o) => ({
                  value: o.id,
                  label: `${o.enquiryNumber || "Enquiry"} · ${o.companyName || o.clientName}`,
                  sub: [o.companyName ? o.clientName : null, o.clientPhone, o.description?.slice(0, 60)].filter(Boolean).join(" · "),
                  keywords: `${o.clientCode || ""} ${o.clientEmail || ""}`,
                }))}
                onChange={(id) => setEnquiry(enquiryOptions.find((o) => o.id === id) || (enquiry?.id === id ? enquiry : null))}
              />
            ) : (
              <div className="font-mono text-sm">{enquiry?.enquiryNumber}</div>
            )}
          </div>
          <div>
            <div className={label}>To</div>
            {enquiry ? (
              <>
                <div className="font-bold">
                  {enquiry.companyName || enquiry.clientName}
                  {enquiry.clientCode && <span className="ml-2 text-xs font-mono text-slate-500">{enquiry.clientCode}</span>}
                </div>
                {enquiry.companyName && <div className="text-xs text-slate-700">Attn: {enquiry.clientName}</div>}
                {enquiry.billingAddress && <div className="text-xs text-slate-600 whitespace-pre-line">{enquiry.billingAddress}</div>}
                <div className="text-xs text-slate-600">{[enquiry.clientPhone, enquiry.clientEmail].filter(Boolean).join(" · ")}</div>
                {enquiry.gstin && <div className="text-xs text-slate-600">GSTIN: {enquiry.gstin}</div>}
              </>
            ) : (
              <div className="text-sm text-slate-400">Choose an enquiry to fill in the client.</div>
            )}
          </div>
        </section>

        {/* Items */}
        <section>
          <div className="flex items-end justify-between">
            <div className={label}>Items</div>
            <div className="text-[11px] text-amber-800 mb-1">Cost and margin (yellow) are for you only — they are never printed.</div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1060px] text-sm">
              <thead className="text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="text-left py-1.5 w-8">#</th>
                  <th className="text-left py-1.5">Description</th>
                  <th className="text-left py-1.5 w-24">HSN/SAC</th>
                  <th className="text-left py-1.5 w-24">Unit</th>
                  <th className="text-right py-1.5 w-20">Qty</th>
                  <th className="text-right py-1.5 w-28 text-amber-800">Cost rate (₹)</th>
                  <th className="text-right py-1.5 w-20 text-amber-800">Margin %</th>
                  <th className="text-right py-1.5 w-28">Rate (₹)</th>
                  <th className="text-right py-1.5 w-32">Amount (₹)</th>
                  <th className="w-16" />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i} className="align-top border-t border-slate-100">
                    <td className="py-2 pt-3.5 text-slate-400">{i + 1}</td>
                    <td className="py-2 pr-2">
                      <ItemDescription
                        value={l.description}
                        className={cell}
                        onChange={(v) => setLine(i, { description: v })}
                        onPick={(s) => {
                          const cost = s.costRate && s.costRate > 0 ? s.costRate : 0;
                          setLine(i, {
                            description: s.description,
                            unit: s.unit,
                            hsnSacCode: s.hsnSacCode,
                            unitRate: String(s.unitRate),
                            costRate: cost ? String(cost) : l.costRate,
                            margin: cost ? String(r2(((s.unitRate - cost) / cost) * 100)) : l.margin,
                          });
                        }}
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <input value={l.hsnSacCode || ""} onChange={(e) => setLine(i, { hsnSacCode: e.target.value })} className={`${cell} font-mono`} placeholder="Optional" />
                    </td>
                    <td className="py-2 pr-2">
                      <input value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })} className={cell} placeholder="sq.ft" />
                    </td>
                    <td className="py-2 pr-2">
                      <input value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} inputMode="decimal" className={`${cell} text-right`} placeholder="0" />
                    </td>
                    <td className="py-2 pr-2">
                      <input value={l.costRate} onChange={(e) => onCost(i, e.target.value)} inputMode="decimal" className={`${internalCell} text-right`} placeholder="0.00" />
                    </td>
                    <td className="py-2 pr-2">
                      <input value={l.margin} onChange={(e) => onMargin(i, e.target.value)} inputMode="decimal" className={`${internalCell} text-right`} placeholder="%" />
                    </td>
                    <td className="py-2 pr-2">
                      <input value={l.unitRate} onChange={(e) => onRate(i, e.target.value)} inputMode="decimal" className={`${cell} text-right font-semibold`} placeholder="0.00" />
                    </td>
                    <td className="py-2 pt-3.5 text-right font-semibold">{inr(num(l.quantity) * num(l.unitRate))}</td>
                    <td className="py-2 pt-3 pl-2 text-right">
                      <button type="button" onClick={() => removeLine(i)} className="text-xs font-semibold text-rose-600 hover:text-rose-800">
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" onClick={() => setLines((ls) => [...ls, emptyLine()])} className="mt-2 px-3 py-2 rounded-lg border border-dashed border-slate-300 text-sm font-semibold text-slate-700 hover:border-amber-500 hover:text-amber-800">
            Add item
          </button>
        </section>

        {/* Totals + internal margin */}
        <section className="flex flex-col md:flex-row justify-between gap-6">
          <div className="space-y-4 md:w-80">
            <div>
              <div className={label}>Discount %</div>
              <div className="flex items-center gap-2">
                <input value={discountPct} onChange={(e) => setDiscountPct(e.target.value)} inputMode="decimal" className={`${cell} w-28 text-right`} placeholder="0" />
                <span className="text-sm text-slate-600">% {calc.disc > 0 && <>= ₹{inr(calc.disc)}</>}</span>
              </div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-sm">
              <div className="text-[10px] font-extrabold uppercase tracking-widest text-amber-800 mb-1">Your margin (not printed)</div>
              <div className="flex justify-between"><span>Total cost</span><span>₹{inr(calc.totalCost)}</span></div>
              <div className="flex justify-between"><span>Margin after discount</span><span className={calc.marginAmt < 0 ? "text-rose-600 font-bold" : "font-bold"}>₹{inr(calc.marginAmt)}</span></div>
              <div className="flex justify-between"><span>Margin %</span><span className="font-bold">{calc.marginPct === null ? "—" : `${calc.marginPct}%`}</span></div>
            </div>
          </div>
          <dl className="w-full md:w-80 text-sm">
            <div className="flex justify-between py-1"><dt>Subtotal</dt><dd>₹{inr(calc.subtotal)}</dd></div>
            {calc.disc > 0 && <div className="flex justify-between py-1 text-emerald-700"><dt>Discount ({calc.pct}%)</dt><dd>−₹{inr(calc.disc)}</dd></div>}
            <div className="flex justify-between py-1"><dt>GST {gstRate}%</dt><dd>₹{inr(calc.totalTax)}</dd></div>
            {calc.roundOff !== 0 && <div className="flex justify-between py-1 text-slate-500"><dt>Round off</dt><dd>{calc.roundOff > 0 ? "+" : "−"}₹{inr(Math.abs(calc.roundOff))}</dd></div>}
            <div className="flex justify-between py-2 mt-1 border-t-2 border-slate-900 text-lg font-black"><dt>Total</dt><dd>₹{inr(calc.grandTotal)}</dd></div>
          </dl>
        </section>

        <section className="grid md:grid-cols-2 gap-5">
          <div>
            <div className={label}>Terms &amp; conditions</div>
            <textarea value={terms} onChange={(e) => setTerms(e.target.value)} rows={6} className={cell} />
          </div>
          <div className="space-y-4">
            <div>
              <div className={label}>Bank account shown on quotation</div>
              <select value={bankId} onChange={(e) => setBankId(e.target.value)} className={cell}>
                <option value="">None</option>
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.accountNickname} — {b.bankName} ····{String(b.accountNumber).slice(-4)}
                  </option>
                ))}
              </select>
            </div>
            {mode === "revise" && (
              <div>
                <div className={label}>Reason for this revision</div>
                <textarea value={revisionNote} onChange={(e) => setRevisionNote(e.target.value)} rows={3} className={cell} placeholder="e.g. Client asked to reduce rate to ₹82/sq.ft" />
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Save bar */}
      <div className="fixed bottom-0 inset-x-0 md:left-64 z-40 bg-white/95 border-t border-slate-200 backdrop-blur px-4 py-3">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm">
            Total <span className="font-black text-lg">₹{inr(calc.grandTotal)}</span>
            {error && <span className="ml-3 text-rose-700 font-semibold">{error}</span>}
          </div>
          <div className="flex gap-2">
            <Link href={quoteId ? `/admin/quotations/${quoteId}` : "/admin/quotations"} className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              Cancel
            </Link>
            <button type="button" onClick={save} disabled={saving || locked} className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold disabled:opacity-50">
              {saving ? "Saving…" : mode === "revise" ? "Save as new revision" : mode === "edit" ? "Save changes" : "Save quotation"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
