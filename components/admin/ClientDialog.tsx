"use client";

import { useState } from "react";

export interface NewClient {
  id: string;
  clientCode: string | null;
  name: string;
  phone: string;
  email: string | null;
  companyName: string | null;
  gstin: string | null;
  billingAddress: string | null;
  siteAddress: string | null;
}

const input =
  "w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-sm focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500";
const label = "block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1";

/** The one "Add new client" dialog — used on the Clients page and inside every client search. */
export default function ClientDialog({ initial = "", onClose, onCreated }: { initial?: string; onClose: () => void; onCreated: (c: NewClient) => void }) {
  const typedPhone = /^[+\d][\d\s-]{5,}$/.test(initial.trim());
  const [f, setF] = useState({
    name: typedPhone ? "" : initial,
    phone: typedPhone ? initial : "",
    email: "",
    companyName: "",
    gstin: "",
    billingAddress: "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setSaving(true);
    setError("");
    try {
      const body = {
        name: f.name.trim(),
        phone: f.phone.trim(),
        email: f.email.trim() || null,
        companyName: f.companyName.trim() || null,
        gstin: f.gstin.trim() || null,
        billingAddress: f.billingAddress.trim() || null,
      };
      const r = await fetch("/api/admin/clients", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Could not save the client");
      onCreated({ id: d.clientId, clientCode: d.clientCode || null, ...body, siteAddress: null });
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/60" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-2xl p-6 text-slate-900 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">Add new client</h2>
            <p className="text-xs text-slate-500">A client code is given automatically.</p>
          </div>
          <button type="button" onClick={onClose} className="text-sm font-semibold text-slate-500 hover:text-slate-900">
            Close
          </button>
        </div>
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={label}>Client name *</label>
              <input required autoFocus={!typedPhone} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. S. Murugan" className={input} />
            </div>
            <div>
              <label className={label}>Contact phone *</label>
              <input required autoFocus={typedPhone} inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="+91 98410 99887" className={input} />
            </div>
            <div>
              <label className={label}>Company / firm name</label>
              <input value={f.companyName} onChange={(e) => setF({ ...f, companyName: e.target.value })} placeholder="e.g. Murugan Spinning Mills Pvt Ltd" className={input} />
            </div>
            <div>
              <label className={label}>Client GSTIN</label>
              <input value={f.gstin} maxLength={15} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} placeholder="33AAAAA0000A1Z5" className={`${input} font-mono`} />
            </div>
          </div>
          <div>
            <label className={label}>Email address</label>
            <input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="contact@example.com" className={input} />
          </div>
          <div>
            <label className={label}>Billing address</label>
            <textarea rows={2} value={f.billingAddress} onChange={(e) => setF({ ...f, billingAddress: e.target.value })} placeholder="Registered / GST address" className={input} />
          </div>
          {error && <div className="text-sm font-semibold text-rose-700">{error}</div>}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm disabled:opacity-50">
              {saving ? "Saving…" : "Save client"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Label/second line used wherever a client is picked. */
export function clientOption(c: { id: string; clientCode?: string | null; name: string; companyName?: string | null; phone?: string | null; email?: string | null; gstin?: string | null }) {
  return {
    value: c.id,
    label: `${c.clientCode ? `${c.clientCode} · ` : ""}${c.companyName || c.name}`,
    sub: [c.companyName ? c.name : null, c.phone].filter(Boolean).join(" · ") || null,
    keywords: `${c.email || ""} ${c.gstin || ""}`,
  };
}
