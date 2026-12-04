"use client";

import { todayLocal } from "@/lib/localDate";
import { useCallback, useEffect, useState } from "react";
import SearchSelect from "@/components/admin/SearchSelect";
import ItemDescription from "@/components/admin/ItemDescription";
import { inr } from "@/lib/format";
import { resolveInterState } from "@/lib/tax";

/* eslint-disable @typescript-eslint/no-explicit-any */
export const input =
  "w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500";
export const label = "block text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-1";
export const btn = "whitespace-nowrap px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50";
export const btnPrimary = "whitespace-nowrap px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold disabled:opacity-50";
export const GST_RATES = [0, 5, 12, 18, 28];
export const MODE: Record<string, string> = { NEFT_RTGS: "NEFT / RTGS", UPI: "UPI", CHEQUE: "Cheque", CASH: "Cash" };
export const num = (v: string | number | null | undefined) => {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
export const today = todayLocal;
export const fmtDate = (d?: string | null) =>
  d ? new Date(d.length <= 10 ? d : d.replace(" ", "T") + "Z").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";

// ───────── vendors ─────────

export interface Vendor {
  id: string;
  firmName: string | null;
  contactPerson: string;
  phone: string;
  gstin: string | null;
  city: string | null;
  fullAddress?: string | null;
  email?: string | null;
}
export const vendorLabel = (v: Pick<Vendor, "firmName" | "contactPerson">) => v.firmName || v.contactPerson;

export function useVendors() {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const load = useCallback(async () => {
    const d = await fetch("/api/admin/purchases/vendor-options").then((r) => r.json());
    setVendors(d.vendors || []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return { vendors, setVendors, reload: load };
}

/** Search a vendor; "Add new vendor" opens a short form and selects the new one. */
export function VendorPicker({ value, onChange, vendors, onAdded, disabled }: { value: string; onChange: (id: string) => void; vendors: Vendor[]; onAdded: (v: Vendor) => void; disabled?: boolean }) {
  const [adding, setAdding] = useState<string | null>(null);
  return (
    <>
      <SearchSelect
        value={value}
        onChange={onChange}
        disabled={disabled}
        placeholder="Search vendor name, phone, GSTIN…"
        addNewLabel="Add new vendor"
        onAddNew={(t) => setAdding(t)}
        options={vendors.map((v) => ({
          value: v.id,
          label: vendorLabel(v),
          sub: [v.firmName ? v.contactPerson : null, v.phone, v.city].filter(Boolean).join(" · ") || null,
          keywords: v.gstin || "",
        }))}
      />
      {adding !== null && (
        <VendorDialog
          initial={adding}
          onClose={() => setAdding(null)}
          onCreated={(v) => {
            onAdded(v);
            onChange(v.id);
            setAdding(null);
          }}
        />
      )}
    </>
  );
}

/** Add a vendor — or, with `vendor`, edit one. */
export function VendorDialog({ initial = "", vendor, onClose, onCreated }: { initial?: string; vendor?: Vendor | null; onClose: () => void; onCreated: (v: Vendor) => void }) {
  const isPhone = !vendor && /^[+\d][\d\s-]{5,}$/.test(initial.trim());
  const [f, setF] = useState(
    vendor
      ? { firmName: vendor.firmName || "", contactPerson: vendor.contactPerson || "", phone: vendor.phone || "", gstin: vendor.gstin || "", city: vendor.city || "", fullAddress: vendor.fullAddress || "" }
      : { firmName: isPhone ? "" : initial, contactPerson: "", phone: isPhone ? initial : "", gstin: "", city: "", fullAddress: "" }
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setSaving(true);
    setError("");
    try {
      const body = {
        firmName: f.firmName.trim() || null,
        contactPerson: f.contactPerson.trim() || f.firmName.trim(),
        phone: f.phone.trim(),
        gstin: f.gstin.trim() || null,
        city: f.city.trim() || null,
        fullAddress: f.fullAddress.trim() || null,
      };
      const r = await fetch(vendor ? `/api/admin/purchases/vendors/${vendor.id}` : "/api/admin/purchases/vendor-options", {
        method: vendor ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(vendor ? { ...body, email: vendor.email || null } : body),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Could not save the vendor");
      onCreated({ id: vendor ? vendor.id : d.vendorId, ...body });
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }
  return (
    <div className="fixed inset-0 z-[80] flex items-start sm:items-center justify-center p-4 bg-slate-950/60 overflow-y-auto" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-5 my-8">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-extrabold text-slate-900">{vendor ? "Edit vendor" : "Add new vendor"}</h2>
          <button type="button" onClick={onClose} className="text-sm font-semibold text-slate-500 hover:text-slate-900">
            Close
          </button>
        </div>
        <form onSubmit={save} className="space-y-3">
          <div>
            <label className={label}>Shop / firm name</label>
            <input autoFocus={!isPhone} value={f.firmName} onChange={(e) => setF({ ...f, firmName: e.target.value })} className={input} placeholder="e.g. Sri Balaji Traders" />
          </div>
          <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
            <div>
              <label className={label}>Person name {f.firmName ? "" : "*"}</label>
              <input value={f.contactPerson} required={!f.firmName.trim()} onChange={(e) => setF({ ...f, contactPerson: e.target.value })} className={input} placeholder="e.g. Ravi" />
            </div>
            <div>
              <label className={label}>Phone *</label>
              <input autoFocus={isPhone} required inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} className={input} />
            </div>
            <div>
              <label className={label}>GSTIN</label>
              <input value={f.gstin} maxLength={15} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} className={`${input} font-mono`} placeholder="If on their bill" />
            </div>
            <div>
              <label className={label}>Area / city</label>
              <input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} className={input} />
            </div>
          </div>
          <div>
            <label className={label}>Address</label>
            <textarea value={f.fullAddress} rows={2} onChange={(e) => setF({ ...f, fullAddress: e.target.value })} className={input} placeholder="Optional — printed on purchase orders" />
          </div>
          {vendor && <p className="text-[11px] text-slate-500">Bills already entered keep the name and GSTIN they were entered with.</p>}
          {error &&<div className="text-sm font-semibold text-rose-700">{error}</div>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className={btn}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? "Saving…" : "Save vendor"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ───────── sites (sales orders) ─────────

export interface SiteOption {
  id: string;
  orderNumber: string;
  clientName: string;
  companyName: string | null;
}
export function useSites() {
  const [sites, setSites] = useState<SiteOption[]>([]);
  useEffect(() => {
    fetch("/api/admin/orders")
      .then((r) => r.json())
      .then((d) => setSites(d.orders || []))
      .catch(() => {});
  }, []);
  return sites;
}
export function SitePicker({ value, onChange, sites }: { value: string; onChange: (id: string) => void; sites: SiteOption[] }) {
  return (
    <div className="flex gap-2 items-start">
      <SearchSelect
        className="flex-1"
        value={value}
        onChange={onChange}
        placeholder="Optional — search SO no., client…"
        options={sites.map((s) => ({ value: s.id, label: `${s.orderNumber} · ${s.companyName || s.clientName}`, sub: s.companyName ? s.clientName : null }))}
      />
      {value && (
        <button type="button" onClick={() => onChange("")} className="text-xs font-semibold text-slate-500 hover:text-slate-900 pt-2">
          Clear
        </button>
      )}
    </div>
  );
}

// ───────── item lines (each with its own GST %) ─────────

export interface PLine {
  description: string;
  hsnSacCode: string;
  unit: string;
  quantity: string;
  unitRate: string;
  gstRate: number;
}
export const emptyLine = (gstRate = 18): PLine => ({ description: "", hsnSacCode: "", unit: "", quantity: "1", unitRate: "", gstRate });
export const toPLines = (items: any[]): PLine[] =>
  items.map((it) => ({ description: it.description, hsnSacCode: it.hsnSacCode || "", unit: it.unit || "", quantity: String(it.quantity), unitRate: String(it.unitRate), gstRate: Number(it.gstRate || 0) }));
export const toPayload = (lines: PLine[], hasGst: boolean) =>
  lines
    .filter((l) => l.description.trim())
    .map((l) => ({ description: l.description.trim(), hsnSacCode: l.hsnSacCode.trim() || null, unit: l.unit.trim() || null, quantity: num(l.quantity), unitRate: num(l.unitRate), gstRate: hasGst ? l.gstRate : 0 }));

/** Same maths as the server: per-line paise, tax per line, CGST/SGST split or IGST. */
export function calcPurchase(lines: PLine[], hasGst: boolean, companyGstin?: string | null, vendorGstin?: string | null, roundOff = 0) {
  const inter = resolveInterState(companyGstin, vendorGstin, false);
  let taxableP = 0;
  let taxP = 0;
  const amounts = lines.map((l) => {
    const a = Math.round(num(l.quantity) * num(l.unitRate) * 100);
    taxableP += a;
    taxP += hasGst ? Math.round((a * l.gstRate) / 100) : 0;
    return a / 100;
  });
  const cgstP = inter ? 0 : Math.floor(taxP / 2);
  return {
    inter,
    amounts,
    taxable: taxableP / 100,
    cgst: cgstP / 100,
    sgst: inter ? 0 : (taxP - cgstP) / 100,
    igst: inter ? taxP / 100 : 0,
    tax: taxP / 100,
    total: (taxableP + taxP + Math.round(roundOff * 100)) / 100,
  };
}

export function LinesEditor({ lines, setLines, hasGst, amounts }: { lines: PLine[]; setLines: (fn: (ls: PLine[]) => PLine[]) => void; hasGst: boolean; amounts: number[] }) {
  const set = (i: number, patch: Partial<PLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const cell = "w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-amber-500";
  return (
    <div className="space-y-2">
      {lines.map((l, i) => (
        <div key={i} className="rounded-xl border border-slate-200 p-3 space-y-2">
          <div className="flex items-start gap-2">
            <span className="text-xs text-slate-400 pt-2 w-4">{i + 1}</span>
            <div className="flex-1">
              <ItemDescription
                source="purchase"
                value={l.description}
                className={cell}
                placeholder="What was bought / done — e.g. Cement 50 bags, JCB 6 hrs, Helpers 3 days"
                onChange={(v) => set(i, { description: v })}
                onPick={(s) => set(i, { description: s.description, unit: s.unit, unitRate: String(s.unitRate), hsnSacCode: s.hsnSacCode, ...(s.gstRate != null ? { gstRate: Number(s.gstRate) } : {}) })}
              />
            </div>
            {lines.length > 1 && (
              <button type="button" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="text-xs font-semibold text-rose-600 pt-2">
                Remove
              </button>
            )}
          </div>
          <div className={`grid gap-2 pl-6 ${hasGst ? "grid-cols-2 sm:grid-cols-5" : "grid-cols-2 sm:grid-cols-4"}`}>
            <div>
              <div className="text-[10px] text-slate-500">Qty</div>
              <input value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value })} inputMode="decimal" className={`${cell} text-right`} />
            </div>
            <div>
              <div className="text-[10px] text-slate-500">Unit</div>
              <input value={l.unit} onChange={(e) => set(i, { unit: e.target.value })} className={cell} placeholder="bag, hr, load" />
            </div>
            <div>
              <div className="text-[10px] text-slate-500">Rate (₹, before GST)</div>
              <input value={l.unitRate} onChange={(e) => set(i, { unitRate: e.target.value })} inputMode="decimal" className={`${cell} text-right`} />
            </div>
            {hasGst && (
              <div>
                <div className="text-[10px] text-slate-500">GST %</div>
                <select value={l.gstRate} onChange={(e) => set(i, { gstRate: Number(e.target.value) })} className={cell}>
                  {GST_RATES.map((r) => (
                    <option key={r} value={r}>
                      {r}%
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="text-right">
              <div className="text-[10px] text-slate-500">Amount</div>
              <div className="pt-1.5 text-sm font-bold">₹{inr(amounts[i] || 0)}</div>
            </div>
          </div>
        </div>
      ))}
      <button type="button" onClick={() => setLines((ls) => [...ls, emptyLine(ls.at(-1)?.gstRate ?? 18)])} className="px-3 py-2 rounded-lg border border-dashed border-slate-300 text-sm font-semibold text-slate-700 hover:border-amber-500">
        Add item
      </button>
    </div>
  );
}

export function Totals({ c, hasGst, roundOff }: { c: ReturnType<typeof calcPurchase>; hasGst: boolean; roundOff?: number }) {
  return (
    <dl className="w-full sm:w-72 text-sm">
      <div className="flex justify-between py-0.5">
        <dt>{hasGst ? "Taxable value" : "Amount"}</dt>
        <dd>₹{inr(c.taxable)}</dd>
      </div>
      {hasGst &&
        (c.inter ? (
          <div className="flex justify-between py-0.5">
            <dt>IGST</dt>
            <dd>₹{inr(c.igst)}</dd>
          </div>
        ) : (
          <>
            <div className="flex justify-between py-0.5">
              <dt>CGST</dt>
              <dd>₹{inr(c.cgst)}</dd>
            </div>
            <div className="flex justify-between py-0.5">
              <dt>SGST</dt>
              <dd>₹{inr(c.sgst)}</dd>
            </div>
          </>
        ))}
      {!!roundOff && (
        <div className="flex justify-between py-0.5 text-slate-500">
          <dt>Round off</dt>
          <dd>{roundOff > 0 ? "+" : "−"}₹{inr(Math.abs(roundOff))}</dd>
        </div>
      )}
      <div className="flex justify-between py-1.5 mt-1 border-t-2 border-slate-900 text-base font-black">
        <dt>Total</dt>
        <dd>₹{inr(c.total)}</dd>
      </div>
    </dl>
  );
}

export function StatusPill({ status, payment }: { status: string; payment?: string }) {
  if (status === "CANCELLED") return <span className="text-[11px] font-bold px-2 py-0.5 rounded-full border border-slate-300 text-slate-500 line-through">Cancelled</span>;
  const pay: Record<string, [string, string]> = {
    PAID: ["Paid", "bg-emerald-50 text-emerald-800 border-emerald-200"],
    PARTIAL: ["Part paid", "bg-amber-50 text-amber-800 border-amber-200"],
    UNPAID: ["Unpaid", "bg-rose-50 text-rose-700 border-rose-200"],
  };
  const [pl, pc] = pay[payment || "UNPAID"] || pay.UNPAID;
  return (
    <span className="inline-flex flex-wrap gap-1">
      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${pc}`}>{pl}</span>
      {status === "ENTERED" && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full border border-sky-200 bg-sky-50 text-sky-800">To verify</span>}
    </span>
  );
}

/** Signed-in user's role, to show accounts-only buttons (verify, pay, cancel). */
export function useIsFinance() {
  const [finance, setFinance] = useState(false);
  useEffect(() => {
    fetch("/api/admin/auth/me")
      .then((r) => r.json())
      .then((d) => setFinance(d.user?.role === "SUPER_ADMIN" || d.user?.role === "ACCOUNTANT"))
      .catch(() => {});
  }, []);
  return finance;
}
