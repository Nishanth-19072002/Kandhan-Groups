"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { inr } from "@/lib/format";
import RowMenu from "@/components/admin/RowMenu";
import { VendorDialog, btnPrimary, type Vendor } from "@/components/admin/purchases/shared";

interface Row {
  id: string;
  name: string;
  firmName: string | null;
  contactPerson: string;
  fullAddress: string | null;
  email: string | null;
  phone: string;
  gstin: string | null;
  city: string | null;
  billed: number;
  paid: number;
  due: number;
  advance: number;
  billCount: number;
}

/** All vendors (the business contacts): how much is due, or how much advance they hold. */
export default function VendorsPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Vendor | null>(null);
  const load = useCallback(() => {
    fetch("/api/admin/purchases/vendors")
      .then((r) => r.json())
      .then((d) => setRows(d.vendors || []))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const shown = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter((r) => words.every((w) => `${r.name} ${r.contactPerson} ${r.phone} ${r.gstin || ""} ${r.city || ""}`.toLowerCase().includes(w)));
  }, [rows, search]);
  const due = rows.reduce((a, r) => a + r.due, 0);
  const adv = rows.reduce((a, r) => a + r.advance, 0);

  async function remove(r: Row) {
    if (!confirm(`Delete vendor ${r.name}? This removes the contact from Trade Network too. This can't be undone.`)) return;
    const res = await fetch(`/api/admin/purchases/vendors/${r.id}`, { method: "DELETE" });
    if (!res.ok) return alert((await res.json().catch(() => ({}))).error || "Could not delete");
    load();
  }

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Vendors</h1>
          <p className="text-sm text-slate-500">Everyone you buy from or pay. Open one for the full statement.</p>
        </div>
        <button type="button" onClick={() => setAdding(true)} className={btnPrimary}>
          Add vendor
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">We owe vendors</div>
          <div className="text-2xl font-black text-rose-700">₹{inr(due)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Advances with vendors</div>
          <div className="text-2xl font-black text-amber-700">₹{inr(adv)}</div>
        </div>
      </div>
      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search vendor, phone, GSTIN…" className="w-full sm:w-80 px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-amber-500" />
      <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="text-left px-4 py-2.5">Vendor</th>
              <th className="text-right px-4 py-2.5">Billed</th>
              <th className="text-right px-4 py-2.5">Paid</th>
              <th className="text-right px-4 py-2.5">Due</th>
              <th className="text-right px-4 py-2.5">Advance</th>
              <th className="w-12" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
            ) : shown.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">{search ? "No vendor matches." : "No vendors yet — tap Add vendor."}</td></tr>
            ) : (
              shown.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <Link href={`/admin/purchases/vendors/${r.id}`} className="font-bold text-slate-900 hover:underline">
                      {r.name}
                    </Link>
                    <div className="text-[11px] text-slate-500">
                      {[r.phone, r.city, r.gstin].filter(Boolean).join(" · ")}
                      {r.billCount ? ` · ${r.billCount} bill${r.billCount === 1 ? "" : "s"}` : " · no bills yet"}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">₹{inr(r.billed)}</td>
                  <td className="px-4 py-3 text-right text-emerald-700">₹{inr(r.paid)}</td>
                  <td className={`px-4 py-3 text-right font-bold ${r.due > 0 ? "text-rose-700" : ""}`}>₹{inr(r.due)}</td>
                  <td className={`px-4 py-3 text-right ${r.advance > 0 ? "text-amber-700 font-semibold" : "text-slate-400"}`}>₹{inr(r.advance)}</td>
                  <td className="px-2 py-2 text-right">
                    <RowMenu
                      items={[
                        { label: "Statement", href: `/admin/purchases/vendors/${r.id}` },
                        { label: "Add bill", href: `/admin/purchases/bills/new?vendor=${r.id}` },
                        { label: "Edit", onClick: () => setEditing({ id: r.id, firmName: r.firmName, contactPerson: r.contactPerson, phone: r.phone, gstin: r.gstin, city: r.city, fullAddress: r.fullAddress, email: r.email }) },
                        { label: "Delete", onClick: () => remove(r), danger: true, separator: true, hidden: r.billCount > 0 || r.paid > 0 },
                      ]}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {editing && (
        <VendorDialog
          vendor={editing}
          onClose={() => setEditing(null)}
          onCreated={() => {
            setEditing(null);
            load();
          }}
        />
      )}
      {adding && (
        <VendorDialog
          onClose={() => setAdding(false)}
          onCreated={() => {
            setAdding(false);
            load();
          }}
        />
      )}
    </div>
  );
}
