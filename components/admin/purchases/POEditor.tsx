"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  LinesEditor,
  SitePicker,
  Totals,
  VendorPicker,
  btn,
  btnPrimary,
  calcPurchase,
  emptyLine,
  input,
  label,
  toPLines,
  toPayload,
  today,
  useSites,
  useVendors,
  type PLine,
} from "./shared";

/** Create / edit a purchase order (optional — local vendors can be billed without one). */
export default function POEditor({ poId, presetSite }: { poId?: string; presetSite?: string | null }) {
  const router = useRouter();
  const { vendors, setVendors } = useVendors();
  const sites = useSites();
  const [companyGstin, setCompanyGstin] = useState<string | null>(null);
  const [vendorId, setVendorId] = useState("");
  const [poDate, setPoDate] = useState(today());
  const [siteId, setSiteId] = useState(presetSite || "");
  const [delivery, setDelivery] = useState("");
  const [terms, setTerms] = useState("");
  const [lines, setLines] = useState<PLine[]>([emptyLine()]);
  const [poNumber, setPoNumber] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!poId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/admin/company")
      .then((r) => r.json())
      .then((d) => setCompanyGstin(d.company?.gstin || null))
      .catch(() => {});
    if (!poId) return;
    fetch(`/api/admin/purchases/orders/${poId}`)
      .then((r) => r.json())
      .then((d) => {
        if (!d.po) throw new Error(d.error || "Purchase order not found");
        setPoNumber(d.po.poNumber);
        setVendorId(d.po.vendorId);
        setPoDate(d.po.poDate);
        setSiteId(d.po.orderConfirmationId || "");
        setDelivery(d.po.deliveryAddress || "");
        setTerms(d.po.terms || "");
        setLines(toPLines(d.items));
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [poId]);

  const vendor = vendors.find((v) => v.id === vendorId) || null;
  const c = useMemo(() => calcPurchase(lines, true, companyGstin, vendor?.gstin), [lines, companyGstin, vendor?.gstin]);

  async function save() {
    setError("");
    if (!vendorId) return setError("Choose the vendor.");
    const items = toPayload(lines, true);
    if (!items.length) return setError("Add at least one item.");
    setSaving(true);
    try {
      const r = await fetch(poId ? `/api/admin/purchases/orders/${poId}` : "/api/admin/purchases/orders", {
        method: poId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendorId, poDate, orderConfirmationId: siteId || null, deliveryAddress: delivery.trim() || null, terms: terms.trim() || null, items }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Could not save the purchase order");
      router.push(`/admin/purchases/orders/${d.poId || poId}`);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading…</div>;
  return (
    <div className="max-w-3xl mx-auto pb-28 space-y-4">
      <div>
        <Link href={poId ? `/admin/purchases/orders/${poId}` : "/admin/purchases/orders"} className="text-sm font-semibold text-slate-500 hover:text-slate-900">
          ← Back
        </Link>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">{poId ? `Edit ${poNumber || "purchase order"}` : "New purchase order"}</h1>
        <p className="text-sm text-slate-500">The PO number is given when you save.</p>
      </div>
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div>
          <label className={label}>Vendor *</label>
          <VendorPicker value={vendorId} onChange={setVendorId} vendors={vendors} onAdded={(v) => setVendors((vs) => [v, ...vs])} disabled={!!poId} />
        </div>
        <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
          <div>
            <label className={label}>PO date *</label>
            <input type="date" value={poDate} onChange={(e) => setPoDate(e.target.value)} className={input} />
          </div>
          <div>
            <label className={label}>Site / sales order</label>
            <SitePicker value={siteId} onChange={setSiteId} sites={sites} />
          </div>
        </div>
        <div>
          <label className={label}>Deliver to</label>
          <textarea value={delivery} onChange={(e) => setDelivery(e.target.value)} rows={2} className={input} placeholder="Site address (leave empty for our office address)" />
        </div>
      </section>
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className={label}>Items</div>
        <LinesEditor lines={lines} setLines={(fn) => setLines(fn)} hasGst amounts={c.amounts} />
        <div className="flex flex-col sm:flex-row justify-between gap-4 pt-2">
          <div className="sm:w-80">
            <label className={label}>Terms</label>
            <textarea value={terms} onChange={(e) => setTerms(e.target.value)} rows={4} className={input} placeholder="Delivery time, payment terms…" />
          </div>
          <Totals c={c} hasGst />
        </div>
      </section>
      <div className="fixed bottom-0 inset-x-0 md:left-64 z-40 bg-white/95 border-t border-slate-200 backdrop-blur px-4 py-3">
        <div className="max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm">{error && <span className="text-rose-700 font-semibold">{error}</span>}</div>
          <div className="flex gap-2">
            <Link href={poId ? `/admin/purchases/orders/${poId}` : "/admin/purchases/orders"} className={btn}>
              Cancel
            </Link>
            <button type="button" onClick={save} disabled={saving} className={btnPrimary}>
              {saving ? "Saving…" : poId ? "Save changes" : "Create PO"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
