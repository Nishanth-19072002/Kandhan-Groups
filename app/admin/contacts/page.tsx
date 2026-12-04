"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import RowMenu from "@/components/admin/RowMenu";
import { ContactDialog, NotesDialog, type ContactRow } from "@/components/admin/contacts/ContactDialogs";
import TagsDialog, { type TagItem } from "@/components/admin/contacts/TagsDialog";
import { btn, btnPrimary, fmtDate } from "@/components/admin/purchases/shared";

const waLink = (phone: string) => {
  const d = phone.replace(/\D/g, "");
  return `https://wa.me/${d.length === 10 ? "91" + d : d}`;
};

/** Contacts Book: workers, suppliers, contractors, services. Search anything; tags say what they do / supply. */
export default function ContactsBookPage() {
  const [rows, setRows] = useState<ContactRow[]>([]);
  const [allTags, setAllTags] = useState<TagItem[]>([]);
  const [managingTags, setManagingTags] = useState(false);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [inactive, setInactive] = useState(false);
  const [editing, setEditing] = useState<ContactRow | "new" | null>(null);
  const [notesFor, setNotesFor] = useState<ContactRow | null>(null);
  const seq = useRef(0);

  const loadTags = useCallback(() => {
    fetch("/api/admin/contacts/tags")
      .then((r) => r.json())
      .then((d) => setAllTags(d.tags || []))
      .catch(() => {});
  }, []);
  const load = useCallback(async () => {
    const my = ++seq.current;
    const sp = new URLSearchParams();
    if (q.trim()) sp.set("q", q.trim());
    if (tag) sp.set("tag", tag);
    if (inactive) sp.set("inactive", "1");
    const d = await fetch(`/api/admin/contacts?${sp}`).then((r) => r.json());
    if (my !== seq.current) return; // a newer search is on its way
    setRows(d.contacts || []);
    setLoading(false);
  }, [q, tag, inactive]);

  useEffect(() => {
    loadTags();
  }, [loadTags]);
  useEffect(() => {
    const t = setTimeout(load, 220);
    return () => clearTimeout(t);
  }, [load]);

  const refresh = () => {
    load();
    loadTags();
  };

  async function toggleActive(c: ContactRow) {
    const r = await fetch(`/api/admin/contacts/${c.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ firmName: c.firmName, contactPerson: c.contactPerson, phone: c.phone, alternatePhone: c.alternatePhone, email: c.email, city: c.city, fullAddress: c.fullAddress, gstin: c.gstin, tags: c.tags, isActive: !c.isActive }),
    });
    if (!r.ok) return alert((await r.json().catch(() => ({}))).error || "Could not change");
    refresh();
  }
  async function remove(c: ContactRow) {
    if (!confirm(`Delete ${c.firmName || c.contactPerson}? Their notes go too. This can't be undone.`)) return;
    const r = await fetch(`/api/admin/contacts/${c.id}`, { method: "DELETE" });
    if (!r.ok) return alert((await r.json().catch(() => ({}))).error || "Could not delete");
    refresh();
  }

  const chips = allTags.filter((t) => t.count > 0).slice(0, 24);
  return (
    <div className="max-w-6xl mx-auto space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Contacts Book</h1>
          <p className="text-sm text-slate-500">Workers, suppliers, contractors — search a name, item, brand, rate or area.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setManagingTags(true)} className={btn}>
            Tags
          </button>
          <button type="button" onClick={() => setEditing("new")} className={btnPrimary}>
            Add contact
          </button>
        </div>
      </div>

      <div className="space-y-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search: paint, asian, 310, mason, perundurai, 98765…"
          className="w-full px-4 py-3 bg-white border border-slate-300 rounded-2xl text-base focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
        />
        <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
          {tag && !chips.some((c) => c.name === tag) && (
            <button type="button" onClick={() => setTag(null)} className="shrink-0 px-3 py-1.5 rounded-full text-xs font-bold bg-slate-900 text-white">
              {tag} ×
            </button>
          )}
          {chips.map((c) => (
            <button
              key={c.name}
              type="button"
              onClick={() => setTag(tag === c.name ? null : c.name)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold border ${tag === c.name ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:border-amber-400"}`}
            >
              {c.name}
              {tag === c.name ? " ×" : <span className="ml-1 text-[10px] font-semibold text-slate-400">{c.count}</span>}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>{loading ? "Searching…" : `${rows.length} contact${rows.length === 1 ? "" : "s"}${tag ? ` tagged “${tag}”` : ""}`}</span>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} className="accent-amber-500" />
            Show inactive
          </label>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-3">
        {!loading && rows.length === 0 && (
          <div className="md:col-span-2 p-8 text-center text-sm text-slate-400 bg-white border border-slate-200 rounded-2xl">
            {q || tag ? "Nobody matches. Try another word, or add the contact." : "No contacts yet — tap Add contact."}
          </div>
        )}
        {rows.map((c) => (
          <div key={c.id} className={`bg-white border border-slate-200 rounded-2xl p-4 space-y-2 ${c.isActive ? "" : "opacity-60"}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-extrabold text-slate-900 truncate">{c.firmName || c.contactPerson}</div>
                <div className="text-xs text-slate-500">
                  {[c.firmName && c.contactPerson !== c.firmName ? c.contactPerson : null, c.city, c.phone].filter(Boolean).join(" · ")}
                  {!c.isActive && <span className="ml-1 font-bold text-slate-600">· inactive</span>}
                </div>
              </div>
              <RowMenu
                items={[
                  { label: "Notes" + (c.noteCount ? ` (${c.noteCount})` : ""), onClick: () => setNotesFor(c) },
                  { label: "Edit", onClick: () => setEditing(c) },
                  { label: c.isActive ? "Mark inactive" : "Mark active", onClick: () => toggleActive(c), separator: true },
                  { label: "Delete", onClick: () => remove(c), danger: true },
                ]}
              />
            </div>
            {c.tags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {c.tags.map((t) => (
                  <button key={t} type="button" onClick={() => setTag(t)} className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${tag === t ? "bg-amber-500 border-amber-500 text-slate-950" : "bg-amber-50 border-amber-200 text-amber-900"}`}>
                    {t}
                  </button>
                ))}
              </div>
            )}
            {c.lastNote && (
              <button type="button" onClick={() => setNotesFor(c)} className="block w-full text-left text-sm text-slate-700 bg-slate-50 border border-slate-100 rounded-lg px-2.5 py-1.5">
                <span className="text-[11px] font-bold text-slate-500 mr-1">{fmtDate(c.lastNoteOn)}:</span>
                <span className="line-clamp-2">{c.lastNote}</span>
                {c.noteCount > 1 && <span className="text-[11px] text-slate-400"> +{c.noteCount - 1} more</span>}
              </button>
            )}
            <div className="flex gap-2 pt-1">
              <a href={`tel:${c.phone}`} className="flex-1 text-center px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold">
                Call
              </a>
              <a href={waLink(c.phone)} target="_blank" rel="noreferrer" className="flex-1 text-center px-3 py-2 rounded-xl border border-emerald-300 text-emerald-800 text-sm font-bold hover:bg-emerald-50">
                WhatsApp
              </a>
              <button type="button" onClick={() => setNotesFor(c)} className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-slate-800 text-sm font-semibold hover:bg-slate-50">
                Add note
              </button>
            </div>
          </div>
        ))}
      </div>

      {editing && (
        <ContactDialog
          contact={editing === "new" ? null : editing}
          allTags={allTags}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      {managingTags && (
        <TagsDialog
          tags={allTags}
          onClose={() => setManagingTags(false)}
          onChanged={() => {
            loadTags();
            load();
          }}
        />
      )}
      {notesFor && (
        <NotesDialog
          contact={notesFor}
          onClose={() => {
            setNotesFor(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}
