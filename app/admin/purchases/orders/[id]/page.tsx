"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import PODocument from "@/components/admin/purchases/PODocument";
import { btn, btnPrimary } from "@/components/admin/purchases/shared";
import AttachmentsPanel from "@/components/admin/AttachmentsPanel";
import { printInPlace } from "@/components/admin/printInPlace";
import { inr } from "@/lib/format";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function POViewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState("");
  const [printing, setPrinting] = useState(false);
  const load = useCallback(async () => {
    const r = await fetch(`/api/admin/purchases/orders/${id}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setError(j.error || "Could not load");
    setD(j);
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);
  if (error) return <div className="p-8 text-sm text-rose-700">{error}</div>;
  if (!d) return <div className="p-8 text-sm text-slate-500">Loading purchase order…</div>;
  const po = d.po;

  async function print() {
    setPrinting(true);
    try {
      await printInPlace(`/print/purchase-order/${id}`);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setPrinting(false);
    }
  }
  async function cancel() {
    if (!confirm(`Cancel purchase order ${po.poNumber}?`)) return;
    const r = await fetch(`/api/admin/purchases/orders/${id}`, { method: "DELETE" });
    if (!r.ok) return alert((await r.json().catch(() => ({}))).error || "Could not cancel");
    load();
  }
  const phone = String(d.vendor?.phone || "").replace(/\D/g, "");
  const wa = `https://wa.me/${phone.length === 10 ? "91" + phone : phone}?text=${encodeURIComponent(
    `*${d.company?.companyName || "Kandhan Groups"} — Purchase Order*\nPO No: ${po.poNumber}\nAmount: ₹${inr(po.totalAmount)}\nPlease quote this PO number on your bill.`
  )}`;

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/admin/purchases/orders" className="text-sm font-semibold text-slate-500 hover:text-slate-900">
            ← Purchase Orders
          </Link>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">{po.poNumber}</h1>
          {d.bill && (
            <div className="text-sm text-slate-600">
              Billed as{" "}
              <Link href={`/admin/purchases/bills/${d.bill.id}`} className="font-mono font-semibold hover:underline">
                {d.bill.billNumber}
              </Link>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={print} disabled={printing} className={btn}>
            {printing ? "Preparing…" : "Print / PDF"}
          </button>
          {phone && (
            <a href={wa} target="_blank" rel="noreferrer" className={btn}>
              WhatsApp
            </a>
          )}
          {po.status === "OPEN" && (
            <>
              <Link href={`/admin/purchases/orders/${id}/edit`} className={btn}>
                Edit
              </Link>
              <Link href={`/admin/purchases/bills/new?po=${id}`} className={btnPrimary}>
                Make bill
              </Link>
              <button type="button" onClick={cancel} className="whitespace-nowrap px-3.5 py-2 rounded-xl border border-rose-200 bg-white text-sm font-semibold text-rose-700 hover:bg-rose-50">
                Cancel PO
              </button>
            </>
          )}
        </div>
      </div>
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-8 overflow-x-auto">
        <PODocument d={d} />
      </div>
      <div className="bg-white border border-slate-200 rounded-2xl p-4">
        <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-2">Files (quotes from vendor, drawings…)</div>
        <AttachmentsPanel entityType="PURCHASE_ORDER" entityId={id} kinds={["OTHER"]} compact />
      </div>
    </div>
  );
}
