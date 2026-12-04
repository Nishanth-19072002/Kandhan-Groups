"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { uploadAttachment } from "@/lib/client/uploadAttachment";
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
  num,
  toPLines,
  toPayload,
  today,
  useSites,
  useVendors,
  type PLine,
} from "./shared";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Enter a vendor's bill. Quick on a phone: vendor, their bill no., date, photo, one line with the amount.
 * Works with or without a purchase order, with or without GST (labour / local purchases).
 */
export default function BillEditor({ billId, fromPoId, presetVendor, presetSite }: { billId?: string; fromPoId?: string | null; presetVendor?: string | null; presetSite?: string | null }) {
  const router = useRouter();
  const { vendors, setVendors } = useVendors();
  const sites = useSites();
  const [companyGstin, setCompanyGstin] = useState<string | null>(null);

  const [vendorId, setVendorId] = useState(presetVendor || "");
  const [vendorBillNo, setVendorBillNo] = useState("");
  const [billDate, setBillDate] = useState(today());
  const [siteId, setSiteId] = useState(presetSite || "");
  const [poId, setPoId] = useState<string | null>(fromPoId || null);
  const [poNumber, setPoNumber] = useState<string | null>(null);
  const [hasGst, setHasGst] = useState(true);
  const [itc, setItc] = useState(true);
  const [lines, setLines] = useState<PLine[]>([emptyLine()]);
  const [roundOff, setRoundOff] = useState("");
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [billNumber, setBillNumber] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!billId || !!fromPoId);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const [gstTouched, setGstTouched] = useState(!!billId);

  useEffect(() => {
    fetch("/api/admin/company")
      .then((r) => r.json())
      .then((d) => setCompanyGstin(d.company?.gstin || null))
      .catch(() => {});
  }, []);

  // Edit: load the bill. From a PO: copy its vendor, site and items.
  useEffect(() => {
    (async () => {
      try {
        if (billId) {
          const d = await fetch(`/api/admin/purchases/bills/${billId}`).then((r) => r.json());
          if (!d.bill) throw new Error(d.error || "Bill not found");
          const b = d.bill;
          setBillNumber(b.billNumber);
          setVendorId(b.vendorId);
          setVendorBillNo(b.vendorBillNo || "");
          setBillDate(b.billDate);
          setSiteId(b.orderConfirmationId || "");
          setPoId(b.purchaseOrderId);
          setPoNumber(d.po?.poNumber || null);
          setHasGst(!!b.hasGst);
          setItc(!!b.itcEligible);
          setLines(toPLines(d.items));
          setRoundOff(b.roundOff ? String(b.roundOff) : "");
          setNotes(b.notes || "");
        } else if (fromPoId) {
          const d = await fetch(`/api/admin/purchases/orders/${fromPoId}`).then((r) => r.json());
          if (!d.po) throw new Error(d.error || "Purchase order not found");
          setVendorId(d.po.vendorId);
          setSiteId(d.po.orderConfirmationId || "");
          setPoNumber(d.po.poNumber);
          setLines(toPLines(d.items));
          setHasGst(d.items.some((i: any) => Number(i.gstRate) > 0));
          setGstTouched(true);
        }
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    })();
  }, [billId, fromPoId]);

  const vendor = vendors.find((v) => v.id === vendorId) || null;
  // New bill: a vendor without GSTIN usually gives a plain bill
  useEffect(() => {
    if (!gstTouched && vendor) setHasGst(!!vendor.gstin);
  }, [vendor, gstTouched]);

  const c = useMemo(() => calcPurchase(lines, hasGst, companyGstin, vendor?.gstin, num(roundOff)), [lines, hasGst, companyGstin, vendor?.gstin, roundOff]);

  async function save() {
    setError("");
    if (!vendorId) return setError("Choose the vendor.");
    const items = toPayload(lines, hasGst);
    if (!items.length) return setError("Add what was bought, with its amount.");
    if (items.some((i) => i.quantity <= 0)) return setError("Every item needs a quantity.");
    if (c.taxable <= 0) return setError("Enter the amount.");
    setSaving("Saving…");
    try {
      const body = {
        vendorId,
        vendorBillNo: vendorBillNo.trim() || null,
        billDate,
        purchaseOrderId: poId,
        orderConfirmationId: siteId || null,
        hasGst,
        itcEligible: hasGst && itc,
        items,
        roundOff: num(roundOff),
        notes: notes.trim() || null,
      };
      const r = await fetch(billId ? `/api/admin/purchases/bills/${billId}` : "/api/admin/purchases/bills", {
        method: billId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Could not save the bill");
      const id = d.billId || billId;
      for (let i = 0; i < photos.length; i++) {
        setSaving(`Uploading photo ${i + 1} of ${photos.length}…`);
        await uploadAttachment(photos[i], { entityType: "PURCHASE_BILL", entityId: id, kind: "BILL" });
      }
      router.push(`/admin/purchases/bills/${id}`);
    } catch (e) {
      setError((e as Error).message);
      setSaving("");
    }
  }

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading…</div>;

  return (
    <div className="max-w-3xl mx-auto pb-28 space-y-4">
      <div>
        <Link href={billId ? `/admin/purchases/bills/${billId}` : "/admin/purchases/bills"} className="text-sm font-semibold text-slate-500 hover:text-slate-900">
          ← Back
        </Link>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">{billId ? `Edit bill ${billNumber || ""}` : "Add vendor bill"}</h1>
        <p className="text-sm text-slate-500">{poNumber ? `From purchase order ${poNumber}.` : "With or without a purchase order — just enter the vendor's bill."}</p>
      </div>

      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div>
          <label className={label}>Vendor *</label>
          <VendorPicker value={vendorId} onChange={setVendorId} vendors={vendors} onAdded={(v) => setVendors((vs) => [v, ...vs])} disabled={!!billId || !!poId} />
          {vendor && <div className="text-[11px] text-slate-500 mt-1">GSTIN: {vendor.gstin || "not registered"}</div>}
        </div>
        <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
          <div>
            <label className={label}>Vendor&apos;s bill no.</label>
            <input value={vendorBillNo} onChange={(e) => setVendorBillNo(e.target.value)} className={input} placeholder="As printed on the bill" />
          </div>
          <div>
            <label className={label}>Bill date *</label>
            <input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} className={input} />
          </div>
        </div>
        <div>
          <label className={label}>Site / sales order</label>
          <SitePicker value={siteId} onChange={setSiteId} sites={sites} />
        </div>
        {!billId && (
          <div>
            <label className={label}>Photo of the bill</label>
            <input
              type="file"
              accept="image/*,application/pdf"
              capture="environment"
              multiple
              onChange={(e) => setPhotos(Array.from(e.target.files || []))}
              className="block w-full text-sm text-slate-700 file:mr-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:bg-slate-100 file:font-semibold"
            />
            {photos.length > 0 && <div className="text-[11px] text-slate-500 mt-1">{photos.length} file(s) will be attached when you save</div>}
          </div>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={label}>What was bought / done</div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={hasGst}
              onChange={(e) => {
                setHasGst(e.target.checked);
                setGstTouched(true);
              }}
              className="h-4 w-4 accent-amber-500"
            />
            Bill has GST
          </label>
        </div>
        {!hasGst && <p className="text-[11px] text-slate-500">No GST bill — e.g. labour, helpers, small local purchases. Counted as site cost; no GST credit.</p>}
        <LinesEditor lines={lines} setLines={(fn) => setLines(fn)} hasGst={hasGst} amounts={c.amounts} />
        <div className="flex flex-col sm:flex-row justify-between gap-4 pt-2">
          <div className="space-y-3 sm:w-64">
            {hasGst && (
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={itc} onChange={(e) => setItc(e.target.checked)} className="h-4 w-4 mt-0.5 accent-amber-500" />
                <span>
                  Claim GST credit (ITC)
                  <span className="block text-[11px] text-slate-500">Untick for items GST law blocks (e.g. food, personal use).</span>
                </span>
              </label>
            )}
            <div>
              <label className={label}>Round off (₹)</label>
              <input value={roundOff} onChange={(e) => setRoundOff(e.target.value)} inputMode="decimal" className={input} placeholder="Only if the bill total differs, e.g. -0.40" />
            </div>
            <div>
              <label className={label}>Notes</label>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className={input} placeholder="Optional" />
            </div>
          </div>
          <Totals c={c} hasGst={hasGst} roundOff={num(roundOff)} />
        </div>
      </section>

      <div className="fixed bottom-0 inset-x-0 md:left-64 z-40 bg-white/95 border-t border-slate-200 backdrop-blur px-4 py-3">
        <div className="max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm">
            Total <span className="font-black text-lg">₹{c.total.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>
            {error && <span className="ml-3 text-rose-700 font-semibold">{error}</span>}
          </div>
          <div className="flex gap-2">
            <Link href={billId ? `/admin/purchases/bills/${billId}` : "/admin/purchases/bills"} className={btn}>
              Cancel
            </Link>
            <button type="button" onClick={save} disabled={!!saving} className={btnPrimary}>
              {saving || (billId ? "Save changes" : "Save bill")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
