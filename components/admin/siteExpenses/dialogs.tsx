"use client";

import { useEffect, useState } from "react";
import AttachmentsPanel from "@/components/admin/AttachmentsPanel";
import { uploadAttachment } from "@/lib/client/uploadAttachment";
import { SitePicker, btn, btnPrimary, input, label, num, today, useSites } from "@/components/admin/purchases/shared";
import { inr } from "@/lib/format";

export type EntryType = "ADVANCE" | "EXPENSE" | "SETTLEMENT" | "RETURN";
export const TYPE: Record<EntryType, { label: string; verb: string; sign: 1 | -1; cls: string }> = {
  ADVANCE: { label: "Advance", verb: "Give advance", sign: 1, cls: "bg-sky-50 text-sky-800 border-sky-200" },
  EXPENSE: { label: "Expense", verb: "Add expense", sign: -1, cls: "bg-amber-50 text-amber-800 border-amber-200" },
  SETTLEMENT: { label: "Paid to them", verb: "Pay them", sign: 1, cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  RETURN: { label: "Returned", verb: "Collect back", sign: -1, cls: "bg-slate-50 text-slate-700 border-slate-200" },
};
export const MODES: [string, string][] = [
  ["CASH", "Cash"],
  ["UPI", "UPI"],
  ["NEFT_RTGS", "NEFT / RTGS"],
  ["CHEQUE", "Cheque"],
];

export function Shell({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[80] flex items-start sm:items-center justify-center p-4 bg-slate-950/60 overflow-y-auto" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-5 my-8">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-slate-900">{title}</h2>
            {sub && <p className="text-xs text-slate-500 mt-0.5">{sub}</p>}
          </div>
          <button type="button" onClick={onClose} className="text-sm font-semibold text-slate-500 hover:text-slate-900 shrink-0">
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ───────── new / edit site ─────────

interface Person {
  id: string;
  name: string;
  role: string;
}
export interface SiteForm {
  id?: string;
  name: string;
  location: string | null;
  orderConfirmationId: string | null;
  notes: string | null;
  memberIds: string[];
}

export function SiteDialog({ site, onClose, onSaved }: { site?: SiteForm | null; onClose: () => void; onSaved: (id: string) => void }) {
  const sites = useSites();
  const [people, setPeople] = useState<Person[]>([]);
  const [f, setF] = useState({ name: site?.name || "", location: site?.location || "", orderId: site?.orderConfirmationId || "", notes: site?.notes || "" });
  const [members, setMembers] = useState<string[]>(site?.memberIds || []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch("/api/admin/site-expenses/people")
      .then((r) => r.json())
      .then((d) => setPeople(d.people || []))
      .catch(() => {});
  }, []);
  // Linking a sales order fills an empty name with it
  useEffect(() => {
    if (!f.orderId || f.name.trim()) return;
    const o = sites.find((s) => s.id === f.orderId);
    if (o) setF((x) => ({ ...x, name: `${o.companyName || o.clientName} — ${o.orderNumber}` }));
  }, [f.orderId, f.name, sites]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const body = { name: f.name.trim(), location: f.location.trim() || null, orderConfirmationId: f.orderId || null, notes: f.notes.trim() || null, memberIds: members };
      const r = await fetch(site?.id ? `/api/admin/site-expenses/${site.id}` : "/api/admin/site-expenses", {
        method: site?.id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Could not save");
      onSaved(site?.id || d.siteId);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }
  return (
    <Shell title={site?.id ? "Edit site" : "New site"} sub="A sales order is optional — direct sites work too." onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <div>
          <label className={label}>Sales order (optional)</label>
          <SitePicker value={f.orderId} onChange={(id) => setF({ ...f, orderId: id })} sites={sites} />
        </div>
        <div>
          <label className={label}>Site name *</label>
          <input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={input} placeholder="e.g. Murugan Mills — compound wall" />
        </div>
        <div>
          <label className={label}>Location</label>
          <input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} className={input} placeholder="e.g. Perundurai" />
        </div>
        <div>
          <label className={label}>People on this site (they get a wallet here)</label>
          <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
            {people.length === 0 && <div className="p-3 text-sm text-slate-400">Loading staff…</div>}
            {people.map((p) => (
              <label key={p.id} className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={members.includes(p.id)}
                  onChange={(e) => setMembers((m) => (e.target.checked ? [...m, p.id] : m.filter((x) => x !== p.id)))}
                  className="h-4 w-4 accent-amber-500"
                />
                <span className="flex-1">{p.name}</span>
                <span className="text-[10px] text-slate-400">{p.role.replace("_", " ").toLowerCase()}</span>
              </label>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">People come from Admin → Team &amp; Staff.</p>
        </div>
        <div>
          <label className={label}>Notes</label>
          <input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} className={input} placeholder="Optional" />
        </div>
        {error && <div className="text-sm font-semibold text-rose-700">{error}</div>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={btn}>
            Cancel
          </button>
          <button type="submit" disabled={saving} className={btnPrimary}>
            {saving ? "Saving…" : site?.id ? "Save" : "Create site"}
          </button>
        </div>
      </form>
    </Shell>
  );
}

// ───────── add / edit an entry ─────────

export interface EntryRow {
  id: string;
  voucherNumber: string;
  userId: string;
  userName: string;
  entryType: EntryType;
  amount: number;
  entryDate: string;
  description: string;
  category: string | null;
  paymentMode: string | null;
  referenceNumber: string | null;
  status: "ACTIVE" | "REJECTED";
  verified: boolean;
  rejectReason: string | null;
  enteredBy: string | null;
  proofCount: number;
  balanceAfter: number;
}

export function EntryDialog({
  siteId,
  type,
  person,
  presetAmount,
  entry,
  categories,
  onClose,
  onSaved,
}: {
  siteId: string;
  type: EntryType;
  person: { id: string; name: string; balance?: number };
  presetAmount?: number;
  entry?: EntryRow | null;
  categories: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = TYPE[type];
  const [amount, setAmount] = useState(entry ? String(entry.amount) : presetAmount ? String(presetAmount) : "");
  const [d, setD] = useState(entry?.entryDate || today());
  const [desc, setDesc] = useState(entry?.description || (type === "SETTLEMENT" ? "Paid back what they spent from their own money" : type === "RETURN" ? "Unused cash returned" : ""));
  const [cat, setCat] = useState(entry?.category || "");
  const [mode, setMode] = useState(entry?.paymentMode || "CASH");
  const [ref, setRef] = useState(entry?.referenceNumber || "");
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const isExpense = type === "EXPENSE";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (num(amount) <= 0) return setError("Enter the amount.");
    setSaving("Saving…");
    setError("");
    try {
      const body = { amount: num(amount), entryDate: d, description: desc.trim(), category: isExpense ? cat.trim() || null : null, paymentMode: isExpense ? null : mode, referenceNumber: ref.trim() || null };
      const r = await fetch(entry ? `/api/admin/site-expenses/entries/${entry.id}` : `/api/admin/site-expenses/${siteId}/entries`, {
        method: entry ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(entry ? body : { ...body, userId: person.id, entryType: type }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Could not save");
      const id = entry?.id || j.entryId;
      for (let i = 0; i < files.length; i++) {
        setSaving(`Uploading ${i + 1} of ${files.length}…`);
        await uploadAttachment(files[i], { entityType: "SITE_EXPENSE", entityId: id, kind: isExpense ? "BILL" : "PAYMENT_PROOF" });
      }
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setSaving("");
    }
  }

  const bal = person.balance;
  return (
    <Shell
      title={entry ? `Edit ${t.label.toLowerCase()}` : t.verb}
      sub={`${person.name}${bal !== undefined ? ` · ${bal >= 0 ? `cash with ${person.name === "You" ? "you" : "them"} ₹${inr(bal)}` : person.name === "You" ? `owed to you ₹${inr(-bal)}` : `we owe them ₹${inr(-bal)}`}` : ""}`}
      onClose={onClose}
    >
      <form onSubmit={save} className="space-y-3">
        <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
          <div>
            <label className={label}>Amount (₹) *</label>
            <input autoFocus required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${input} text-lg font-bold`} />
          </div>
          <div>
            <label className={label}>Date *</label>
            <input type="date" value={d} onChange={(e) => setD(e.target.value)} className={input} />
          </div>
        </div>
        <div>
          <label className={label}>{isExpense ? "What was it for? *" : "Note *"}</label>
          <textarea required rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} className={input} placeholder={isExpense ? "e.g. 5 bags cement + auto to site" : ""} />
        </div>
        {isExpense ? (
          <div>
            <label className={label}>Type of expense</label>
            <input list="site-exp-cats" value={cat} onChange={(e) => setCat(e.target.value)} className={input} placeholder="cement, transport, food, labour…" />
            <datalist id="site-exp-cats">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
            <div>
              <label className={label}>Paid by</label>
              <select value={mode} onChange={(e) => setMode(e.target.value)} className={input}>
                {MODES.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={label}>UTR / ref.</label>
              <input value={ref} onChange={(e) => setRef(e.target.value)} className={input} />
            </div>
          </div>
        )}
        {!entry && (
          <div>
            <label className={label}>{isExpense ? "Bill / proof photo" : "Proof (optional)"}</label>
            <input
              type="file"
              multiple
              accept="image/*,application/pdf"
              onChange={(e) => setFiles(Array.from(e.target.files || []))}
              className="block w-full text-sm text-slate-700 file:mr-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:bg-slate-100 file:font-semibold"
            />
            {isExpense && <p className="text-[11px] text-slate-500 mt-1">No bill? Say why in “What was it for”.</p>}
          </div>
        )}
        {error && <div className="text-sm font-semibold text-rose-700">{error}</div>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={btn}>
            Cancel
          </button>
          <button type="submit" disabled={!!saving} className={btnPrimary}>
            {saving || "Save"}
          </button>
        </div>
      </form>
    </Shell>
  );
}

/** Proofs of one entry — view / add / remove. */
export function ProofsDialog({ entry, onClose }: { entry: EntryRow; onClose: () => void }) {
  return (
    <Shell title="Proofs" sub={`${entry.voucherNumber} · ${TYPE[entry.entryType].label} ₹${inr(entry.amount)} · ${entry.userName}`} onClose={onClose}>
      <AttachmentsPanel entityType="SITE_EXPENSE" entityId={entry.id} kinds={[entry.entryType === "EXPENSE" ? "BILL" : "PAYMENT_PROOF"]} />
    </Shell>
  );
}
