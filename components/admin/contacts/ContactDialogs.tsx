"use client";

import { useCallback, useEffect, useState } from "react";
import TagInput from "./TagInput";
import { btn, btnPrimary, fmtDate, input, label, today } from "@/components/admin/purchases/shared";

export interface ContactRow {
  id: string;
  firmName: string | null;
  contactPerson: string;
  phone: string;
  alternatePhone: string | null;
  email: string | null;
  city: string | null;
  fullAddress: string | null;
  gstin: string | null;
  isActive: boolean;
  tags: string[];
  lastNote: string | null;
  lastNoteOn: string | null;
  noteCount: number;
}

function Shell({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-[80] flex items-start sm:items-center justify-center p-4 bg-slate-950/60 overflow-y-auto" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`w-full ${wide ? "max-w-xl" : "max-w-md"} bg-white rounded-2xl shadow-2xl p-5 my-8`}>
        <div className="flex items-center justify-between mb-4 gap-3">
          <h2 className="text-base font-extrabold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} className="text-sm font-semibold text-slate-500 hover:text-slate-900">
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Add or edit a contact: name, phone, tags (search / pick / create), area; the rest under "More details". */
export function ContactDialog({ contact, allTags, onClose, onSaved }: { contact?: ContactRow | null; allTags: { name: string; count: number }[]; onClose: () => void; onSaved: (id: string) => void }) {
  const [f, setF] = useState({
    firmName: contact?.firmName || "",
    contactPerson: contact && contact.contactPerson !== contact.firmName ? contact.contactPerson : contact?.firmName ? "" : contact?.contactPerson || "",
    phone: contact?.phone || "",
    alternatePhone: contact?.alternatePhone || "",
    email: contact?.email || "",
    city: contact?.city || "",
    fullAddress: contact?.fullAddress || "",
    gstin: contact?.gstin || "",
  });
  const [tagList, setTagList] = useState<string[]>(contact?.tags || []);
  const [more, setMore] = useState(!!(contact?.gstin || contact?.fullAddress || contact?.email || contact?.alternatePhone));
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const body = {
        firmName: f.firmName.trim() || null,
        contactPerson: f.contactPerson.trim() || f.firmName.trim() || null,
        phone: f.phone.trim(),
        alternatePhone: f.alternatePhone.trim() || null,
        email: f.email.trim() || null,
        city: f.city.trim() || null,
        fullAddress: f.fullAddress.trim() || null,
        gstin: f.gstin.trim() || null,
        tags: tagList,
        ...(contact ? { isActive: contact.isActive } : {}),
      };
      const r = await fetch(contact ? `/api/admin/contacts/${contact.id}` : "/api/admin/contacts", {
        method: contact ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Could not save");
      const id = contact?.id || d.contactId;
      if (!contact && note.trim()) {
        await fetch(`/api/admin/contacts/${id}/notes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note: note.trim() }) });
      }
      onSaved(id);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <Shell title={contact ? "Edit contact" : "Add contact"} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
          <div className="col-span-2">
            <label className={label}>Shop / firm name</label>
            <input autoFocus value={f.firmName} onChange={(e) => setF({ ...f, firmName: e.target.value })} className={input} placeholder="e.g. Sri Murugan Paints" />
          </div>
          <div>
            <label className={label}>Person name {f.firmName.trim() ? "" : "*"}</label>
            <input value={f.contactPerson} required={!f.firmName.trim()} onChange={(e) => setF({ ...f, contactPerson: e.target.value })} className={input} placeholder="e.g. Murugan" />
          </div>
          <div>
            <label className={label}>Phone *</label>
            <input required inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} className={input} />
          </div>
        </div>
        <div>
          <label className={label}>Tags — what they do / supply</label>
          <TagInput value={tagList} onChange={setTagList} suggestions={allTags} />
        </div>
        <div>
          <label className={label}>Area / city</label>
          <input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} className={input} placeholder="e.g. Perundurai" />
        </div>
        {!contact && (
          <div>
            <label className={label}>Note (rate, brand, anything)</label>
            <textarea value={note} rows={2} onChange={(e) => setNote(e.target.value)} className={input} placeholder="e.g. Asian Royale ₹310/L, Berger ₹295/L, delivery 2 days" />
          </div>
        )}
        <button type="button" onClick={() => setMore((m) => !m)} className="text-xs font-bold text-slate-600 hover:text-slate-900">
          {more ? "Hide more details" : "More details (GSTIN, address, 2nd phone, email)"}
        </button>
        {more && (
          <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
            <div>
              <label className={label}>2nd phone</label>
              <input inputMode="tel" value={f.alternatePhone} onChange={(e) => setF({ ...f, alternatePhone: e.target.value })} className={input} />
            </div>
            <div>
              <label className={label}>GSTIN</label>
              <input maxLength={15} value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} className={`${input} font-mono`} />
            </div>
            <div className="col-span-2">
              <label className={label}>Email</label>
              <input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className={input} />
            </div>
            <div className="col-span-2">
              <label className={label}>Address</label>
              <textarea rows={2} value={f.fullAddress} onChange={(e) => setF({ ...f, fullAddress: e.target.value })} className={input} />
            </div>
          </div>
        )}
        {error && <div className="text-sm font-semibold text-rose-700">{error}</div>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={btn}>
            Cancel
          </button>
          <button type="submit" disabled={saving} className={btnPrimary}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Shell>
  );
}

interface Note {
  id: string;
  note: string;
  notedOn: string;
  addedBy: string | null;
}

/** Dated notes for one contact — rates, brands, what was discussed. Newest first. */
export function NotesDialog({ contact, onClose }: { contact: ContactRow; onClose: () => void }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [text, setText] = useState("");
  const [date, setDate] = useState(today());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const d = await fetch(`/api/admin/contacts/${contact.id}`).then((r) => r.json());
    setNotes(d.notes || []);
  }, [contact.id]);
  useEffect(() => {
    load();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setSaving(true);
    setError("");
    const r = await fetch(`/api/admin/contacts/${contact.id}/notes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note: text.trim(), notedOn: date }) });
    setSaving(false);
    if (!r.ok) return setError((await r.json().catch(() => ({}))).error || "Could not save");
    setText("");
    load();
  }
  async function remove(n: Note) {
    if (!confirm("Delete this note?")) return;
    await fetch(`/api/admin/contacts/${contact.id}/notes?noteId=${n.id}`, { method: "DELETE" });
    load();
  }

  return (
    <Shell title={`Notes — ${contact.firmName || contact.contactPerson}`} onClose={onClose} wide>
      <form onSubmit={add} className="space-y-2 mb-4">
        <textarea autoFocus value={text} rows={3} onChange={(e) => setText(e.target.value)} className={input} placeholder="e.g. Asian Royale ₹310/L, Berger Silk ₹295/L, 20L bucket, delivery 2 days" />
        <div className="flex items-center justify-between gap-2">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="px-2 py-1.5 border border-slate-300 rounded-lg text-sm" />
          <button type="submit" disabled={saving || !text.trim()} className={btnPrimary}>
            {saving ? "Saving…" : "Add note"}
          </button>
        </div>
        {error && <div className="text-sm font-semibold text-rose-700">{error}</div>}
      </form>
      {notes === null ? (
        <p className="text-sm text-slate-400">Loading…</p>
      ) : notes.length === 0 ? (
        <p className="text-sm text-slate-400">No notes yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {notes.map((n) => (
            <li key={n.id} className="py-2 flex items-start gap-3">
              <div className="w-20 shrink-0 text-[11px] font-bold text-slate-500 pt-0.5">{fmtDate(n.notedOn)}</div>
              <div className="flex-1 text-sm text-slate-800 whitespace-pre-line">
                {n.note}
                {n.addedBy && <div className="text-[10px] text-slate-400 mt-0.5">by {n.addedBy}</div>}
              </div>
              <button type="button" onClick={() => remove(n)} className="text-xs font-semibold text-rose-600 hover:text-rose-800">
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}
