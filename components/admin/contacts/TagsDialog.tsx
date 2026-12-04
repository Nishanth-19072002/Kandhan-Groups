"use client";

import { useState } from "react";
import { btn, btnPrimary, input } from "@/components/admin/purchases/shared";

export interface TagItem {
  id: string;
  name: string;
  count: number;
}

/** Create tags (paints, plumbers, masons, electricians…), rename or delete them. */
export default function TagsDialog({ tags, onClose, onChanged }: { tags: TagItem[]; onClose: () => void; onChanged: () => void }) {
  const [name, setName] = useState("");
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Could not save");
      onChanged();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const parts = name.split(",").map((p) => p.trim()).filter(Boolean);
    for (const p of parts) if (!(await call("/api/admin/contacts/tags", "POST", { name: p }))) return;
    setName("");
  }
  async function rename() {
    if (!editing) return;
    if (await call(`/api/admin/contacts/tags/${editing.id}`, "PUT", { name: editing.name })) setEditing(null);
  }
  async function remove(t: TagItem) {
    if (!confirm(t.count ? `Delete tag “${t.name}”? It is removed from ${t.count} contact${t.count > 1 ? "s" : ""} (the contacts stay).` : `Delete tag “${t.name}”?`)) return;
    call(`/api/admin/contacts/tags/${t.id}`, "DELETE");
  }

  const q = filter.trim().toLowerCase();
  const shown = tags.filter((t) => !q || t.name.includes(q));
  return (
    <div className="fixed inset-0 z-[80] flex items-start sm:items-center justify-center p-4 bg-slate-950/60 overflow-y-auto" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-5 my-8">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">Tags</h2>
            <p className="text-xs text-slate-500">What people do or supply — e.g. paints, plumbers, masons, electricians.</p>
          </div>
          <button type="button" onClick={onClose} className="text-sm font-semibold text-slate-500 hover:text-slate-900">
            Close
          </button>
        </div>

        <form onSubmit={create} className="flex gap-2 mb-3">
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={`${input} min-w-0`} placeholder="New tag (or several, with commas)" />
          <button type="submit" disabled={busy || !name.trim()} className={`${btnPrimary} shrink-0`}>
            Create
          </button>
        </form>
        {error && <div className="text-sm font-semibold text-rose-700 mb-2">{error}</div>}

        {tags.length > 8 && <input value={filter} onChange={(e) => setFilter(e.target.value)} className={`${input} mb-2`} placeholder="Find a tag…" />}
        <ul className="divide-y divide-slate-100 max-h-[55vh] overflow-y-auto">
          {shown.length === 0 && <li className="py-6 text-center text-sm text-slate-400">No tags yet — create one above.</li>}
          {shown.map((t) => (
            <li key={t.id} className="py-2 flex items-center gap-2">
              {editing?.id === t.id ? (
                <>
                  <input
                    autoFocus
                    value={editing.name}
                    onChange={(e) => setEditing({ id: t.id, name: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        rename();
                      } else if (e.key === "Escape") setEditing(null);
                    }}
                    className={`${input} min-w-0`}
                  />
                  <button type="button" onClick={rename} disabled={busy} className="text-xs font-bold text-emerald-700">
                    Save
                  </button>
                  <button type="button" onClick={() => setEditing(null)} className="text-xs font-semibold text-slate-500">
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <span className="flex-1 min-w-0 break-words text-sm font-semibold text-slate-800">
                    {t.name} <span className="text-[11px] font-normal text-slate-400">{t.count ? `${t.count} contact${t.count > 1 ? "s" : ""}` : "not used yet"}</span>
                  </span>
                  <button type="button" onClick={() => setEditing({ id: t.id, name: t.name })} className="text-xs font-semibold text-slate-600 hover:text-slate-900">
                    Rename
                  </button>
                  <button type="button" onClick={() => remove(t)} className="text-xs font-semibold text-rose-600 hover:text-rose-800">
                    Delete
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        <p className="text-[11px] text-slate-400 mt-3">Renaming to a tag that already exists merges the two.</p>
        <div className="flex justify-end mt-3">
          <button type="button" onClick={onClose} className={btn}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
