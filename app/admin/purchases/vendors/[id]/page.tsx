"use client";

import { use, useState } from "react";
import Link from "next/link";
import PayVendorDialog from "@/components/admin/purchases/PayVendorDialog";
import VendorStatementDocument, { useVendorStatement } from "@/components/admin/purchases/VendorStatement";
import { VendorDialog, btn, btnPrimary } from "@/components/admin/purchases/shared";
import { printInPlace } from "@/components/admin/printInPlace";

export default function VendorStatementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, company, error, reload } = useVendorStatement(id);
  const [paying, setPaying] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [editing, setEditing] = useState(false);
  if (error) return <div className="p-8 text-sm text-rose-700">{error}</div>;
  if (!data) return <div className="p-8 text-sm text-slate-500">Loading statement…</div>;
  async function print() {
    setPrinting(true);
    try {
      await printInPlace(`/print/vendor-statement/${id}`);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setPrinting(false);
    }
  }
  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/admin/purchases/vendors" className="text-sm font-semibold text-slate-500 hover:text-slate-900">
            ← Vendors
          </Link>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Vendor statement</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={print} disabled={printing} className={btn}>
            {printing ? "Preparing…" : "Print / PDF"}
          </button>
          <button type="button" onClick={() => setEditing(true)} className={btn}>
            Edit vendor
          </button>
          <Link href={`/admin/purchases/bills/new?vendor=${id}`} className={btn}>
            Add bill
          </Link>
          <button type="button" onClick={() => setPaying(true)} className={btnPrimary}>
            Pay vendor
          </button>
        </div>
      </div>
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 overflow-x-auto">
        <VendorStatementDocument data={data} company={company} />
      </div>
      {editing && (
        <VendorDialog
          vendor={data.vendor}
          onClose={() => setEditing(false)}
          onCreated={() => {
            setEditing(false);
            reload();
          }}
        />
      )}
      {paying && <PayVendorDialog vendorId={id} onClose={() => setPaying(false)} onSaved={reload} />}
    </div>
  );
}
