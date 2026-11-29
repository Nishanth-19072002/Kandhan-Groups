"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import RowMenu from "@/components/admin/RowMenu";
import { quoteLabel } from "@/lib/format";

interface EnquiryItem {
  id: string;
  enquiryNumber: string | null;
  description: string | null;
  status: "OPEN" | "QUOTATION_SENT" | "CONFIRMED" | "CANCELLED";
  createdAt: string;
  clientId: string;
  clientCode: string | null;
  clientName: string;
  clientPhone: string;
  clientEmail: string | null;
  companyName: string | null;
  gstin: string | null;
  followupCount: number;
  nextReminderDate: string | null;
  quotationCount: number;
  quoteId: string | null;
  quoteNumber: string | null;
  quoteRevision: number | null;
  orderNumber: string | null;
  lastFollowupNote: string | null;
  lastFollowupDate: string | null;
}

interface FollowupItem {
  id: string;
  notes: string;
  followupDate: string;
  nextReminderDate: string | null;
  userName: string;
}

interface ClientOption {
  id: string;
  clientCode: string | null;
  name: string;
  phone: string;
  companyName: string | null;
}

const STATUS: Record<EnquiryItem["status"], { label: string; cls: string }> = {
  OPEN: { label: "Open", cls: "bg-sky-50 text-sky-800 border-sky-200" },
  QUOTATION_SENT: { label: "Quotation sent", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  CONFIRMED: { label: "Confirmed", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  CANCELLED: { label: "Cancelled", cls: "bg-slate-100 text-slate-500 border-slate-300" },
};

const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (d?: string | null) => {
  if (!d) return "—";
  const iso = d.length <= 10 ? d : d.replace(" ", "T") + (d.includes("Z") ? "" : "Z");
  const dt = new Date(iso);
  return isNaN(dt.getTime()) ? d : dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

const input =
  "w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-sm focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500";
const label = "block text-xs font-bold text-slate-700 mb-1";
const btnPrimary = "whitespace-nowrap px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm disabled:opacity-50";
const btnGhost = "whitespace-nowrap px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold text-sm";

function Modal({ title, subtitle, onClose, children, wide }: { title: string; subtitle?: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 bg-slate-950/60 overflow-y-auto" onClick={onClose}>
      <div className={`w-full ${wide ? "max-w-2xl" : "max-w-lg"} bg-white rounded-2xl shadow-2xl my-8`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-100">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">{title}</h3>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="text-sm font-semibold text-slate-500 hover:text-slate-900">
            Close
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

function EnquiriesInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const preselectedClientId = sp.get("clientId");

  const [rows, setRows] = useState<EnquiryItem[]>([]);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"ALL" | EnquiryItem["status"]>("ALL");

  // New enquiry
  const [createOpen, setCreateOpen] = useState(!!preselectedClientId);
  const [mode, setMode] = useState<"EXISTING" | "NEW">("EXISTING");
  const [form, setForm] = useState({ clientId: preselectedClientId || "", name: "", phone: "", email: "", companyName: "", gstin: "", remarks: "", followupNote: "", nextReminderDate: "" });
  const [saving, setSaving] = useState(false);

  // Edit
  const [editing, setEditing] = useState<EnquiryItem | null>(null);
  const [edit, setEdit] = useState({ name: "", phone: "", email: "", companyName: "", gstin: "", remarks: "" });

  // Follow-ups
  const [fuFor, setFuFor] = useState<EnquiryItem | null>(null);
  const [fuList, setFuList] = useState<FollowupItem[]>([]);
  const [fuLoading, setFuLoading] = useState(false);
  const [fu, setFu] = useState({ notes: "", nextReminderDate: "" });

  // Details view
  const [viewing, setViewing] = useState<EnquiryItem | null>(null);

  // Delete
  const [deleting, setDeleting] = useState<EnquiryItem | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [e, c] = await Promise.all([fetch("/api/admin/enquiries").then((r) => r.json()), fetch("/api/admin/clients").then((r) => r.json())]);
      if (e.enquiries) setRows(e.enquiries);
      if (c.clients) setClients(c.clients);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (preselectedClientId) {
      setForm((f) => ({ ...f, clientId: preselectedClientId }));
      setMode("EXISTING");
      setCreateOpen(true);
    }
  }, [preselectedClientId]);

  async function call(url: string, method: string, body?: unknown) {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Something went wrong");
    return d;
  }

  async function createEnquiry(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "EXISTING" && !form.clientId) return alert("Choose a client, or switch to New client.");
    setSaving(true);
    try {
      const base = { description: form.remarks, followupNotes: form.followupNote || null, nextReminderDate: form.nextReminderDate || null };
      await call(
        "/api/admin/enquiries",
        "POST",
        mode === "EXISTING"
          ? { ...base, clientId: form.clientId }
          : { ...base, name: form.name, phone: form.phone, email: form.email || null, companyName: form.companyName || null, gstin: form.gstin || null }
      );
      setCreateOpen(false);
      setForm({ clientId: "", name: "", phone: "", email: "", companyName: "", gstin: "", remarks: "", followupNote: "", nextReminderDate: "" });
      if (preselectedClientId) router.replace("/admin/enquiries");
      load();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function openEdit(r: EnquiryItem) {
    setEditing(r);
    setEdit({ name: r.clientName, phone: r.clientPhone, email: r.clientEmail || "", companyName: r.companyName || "", gstin: r.gstin || "", remarks: r.description || "" });
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      await call(`/api/admin/enquiries/${editing.id}`, "PUT", {
        name: edit.name,
        phone: edit.phone,
        email: edit.email || null,
        companyName: edit.companyName || null,
        gstin: edit.gstin || null,
        description: edit.remarks,
      });
      setEditing(null);
      load();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function loadFollowups(r: EnquiryItem) {
    setFuLoading(true);
    try {
      const d = await call(`/api/admin/enquiries/${r.id}/followups`, "GET");
      setFuList(d.followups || []);
    } finally {
      setFuLoading(false);
    }
  }

  function openDetails(r: EnquiryItem) {
    setViewing(r);
    setFuList([]);
    loadFollowups(r);
  }

  async function openFollowups(r: EnquiryItem) {
    setViewing(null);
    setFuFor(r);
    setFu({ notes: "", nextReminderDate: "" });
    await loadFollowups(r);
  }

  async function addFollowup(e: React.FormEvent) {
    e.preventDefault();
    if (!fuFor || !fu.notes.trim()) return;
    setSaving(true);
    try {
      await call(`/api/admin/enquiries/${fuFor.id}/followups`, "POST", { notes: fu.notes, nextReminderDate: fu.nextReminderDate || null });
      await openFollowups(fuFor);
      load();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setSaving(true);
    try {
      await call(`/api/admin/enquiries/${deleting.id}`, "DELETE");
      setDeleting(null);
      load();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter !== "ALL" && r.status !== filter) return false;
      if (!q) return true;
      return [r.enquiryNumber, r.clientCode, r.clientName, r.clientPhone, r.companyName, r.description]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [rows, search, filter]);

  const isOverdue = (d: string | null) => !!d && d <= today();

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Enquiries</h1>
          <p className="text-sm text-slate-500 mt-0.5">Every lead, its remarks and follow-ups. Status updates itself when a quotation or work order is made.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={load} className={btnGhost}>
            Refresh
          </button>
          <button type="button" onClick={() => setCreateOpen(true)} className={btnPrimary}>
            New enquiry
          </button>
        </div>
      </div>

      {/* Search + status tabs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search number, client, phone, company, remarks…"
          className={`${input} md:max-w-md`}
        />
        <div className="flex gap-1.5 overflow-x-auto">
          {(["ALL", "OPEN", "QUOTATION_SENT", "CONFIRMED", "CANCELLED"] as const).filter((s) => s !== "CANCELLED" || rows.some((r) => r.status === "CANCELLED")).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setFilter(s)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${filter === s ? "bg-[#0B192C] text-white" : "bg-slate-100 text-slate-600 hover:text-slate-900"}`}
            >
              {s === "ALL" ? "All" : STATUS[s].label} ({s === "ALL" ? rows.length : rows.filter((r) => r.status === s).length})
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-sm text-slate-500">Loading enquiries…</div>
        ) : filtered.length === 0 ? (
          <div className="py-16 text-center">
            <div className="text-sm font-bold text-slate-800">No enquiries found</div>
            <p className="text-xs text-slate-500 mt-1">{search || filter !== "ALL" ? "Try another search or status." : "Add your first enquiry."}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider border-b border-slate-200 text-[10px] font-bold">
                <tr>
                  <th className="py-3 px-4 w-40">Enquiry</th>
                  <th className="py-3 px-4">Client</th>
                  <th className="py-3 px-4">Enquiry details</th>
                  <th className="py-3 px-4 w-64">Latest follow-up</th>
                  <th className="py-3 px-4 w-32">Status</th>
                  <th className="py-3 px-4 w-16 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-3 px-4">
                      <div className="font-mono font-bold text-slate-900 text-xs">{r.enquiryNumber || "—"}</div>
                      <div className="text-xs text-slate-500 mt-0.5">{fmtDate(r.createdAt)}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">{r.clientName}</div>
                      <div className="text-xs text-slate-500">
                        <span className="font-mono">{r.clientCode}</span>
                        {r.companyName ? ` · ${r.companyName}` : ""}
                      </div>
                      <a href={`tel:${r.clientPhone}`} className="text-xs text-slate-600 hover:text-amber-700">
                        {r.clientPhone}
                      </a>
                    </td>
                    <td className="py-3 px-4 max-w-sm">
                      {r.description ? (
                        <p className="text-sm text-slate-700 line-clamp-2" title={r.description}>
                          {r.description}
                        </p>
                      ) : (
                        <span className="text-xs text-slate-400">No remarks</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <button type="button" onClick={() => openFollowups(r)} className="text-left w-full group" title="Click to see the full follow-up history">
                        {r.lastFollowupNote ? (
                          <>
                            <div className="text-[11px] text-slate-500">{fmtDate(r.lastFollowupDate)}</div>
                            <p className="text-sm text-slate-800 line-clamp-2 group-hover:text-amber-800">{r.lastFollowupNote}</p>
                          </>
                        ) : (
                          <div className="text-xs text-slate-400">No follow-up yet</div>
                        )}
                        {r.nextReminderDate && (
                          <div className={`text-xs font-bold ${isOverdue(r.nextReminderDate) ? "text-rose-600" : "text-cyan-700"}`}>Next: {fmtDate(r.nextReminderDate)}</div>
                        )}
                        <div className="text-[11px] font-semibold text-amber-700 group-hover:underline">
                          {r.followupCount > 1 ? `View all ${r.followupCount} follow-ups` : r.followupCount === 1 ? "View history" : "Add follow-up"}
                        </div>
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      <span className={`inline-block text-[11px] font-bold px-2.5 py-1 rounded-full border ${STATUS[r.status]?.cls || STATUS.OPEN.cls}`}>
                        {STATUS[r.status]?.label || r.status}
                      </span>
                      {r.quoteNumber && <div className="text-[11px] font-mono text-slate-600 mt-1">{quoteLabel(r.quoteNumber, r.quoteRevision)}</div>}
                      {r.orderNumber && <div className="text-[11px] font-mono font-bold text-emerald-700">{r.orderNumber}</div>}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <RowMenu
                        items={[
                          { label: "View details", onClick: () => openDetails(r) },
                          { label: "Add follow-up", onClick: () => openFollowups(r) },
                          { label: "Create quotation", href: `/admin/quotations/new?enquiryId=${r.id}`, hidden: r.status === "CONFIRMED" },
                          { label: "View full details", href: `/admin/file?type=ENQUIRY&id=${r.id}` },
                          { label: "Open quotation", href: r.quoteId ? `/admin/quotations/${r.quoteId}` : undefined, hidden: !r.quoteId },
                          { label: "Edit enquiry", onClick: () => openEdit(r), separator: true },
                          { label: "Delete", onClick: () => setDeleting(r), danger: true, hidden: r.quotationCount > 0 },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* New enquiry */}
      {createOpen && (
        <Modal title="New enquiry" subtitle="An enquiry number is given automatically." onClose={() => setCreateOpen(false)}>
          <form onSubmit={createEnquiry} className="space-y-4">
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
              {(["EXISTING", "NEW"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`py-2 rounded-lg text-sm font-bold ${mode === m ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}
                >
                  {m === "EXISTING" ? "Existing client" : "New client"}
                </button>
              ))}
            </div>

            {mode === "EXISTING" ? (
              <div>
                <label className={label}>Client *</label>
                <select value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} className={input} required>
                  <option value="">Choose a client…</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.clientCode ? `${c.clientCode} · ` : ""}
                      {c.name}
                      {c.companyName ? ` (${c.companyName})` : ""} · {c.phone}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className={label}>Name *</label>
                  <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={input} required />
                </div>
                <div>
                  <label className={label}>Phone *</label>
                  <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={input} inputMode="tel" required />
                </div>
                <div>
                  <label className={label}>Company</label>
                  <input value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} className={input} />
                </div>
                <div>
                  <label className={label}>Email</label>
                  <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={input} />
                </div>
                <div className="sm:col-span-2">
                  <label className={label}>GSTIN</label>
                  <input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} className={`${input} font-mono`} maxLength={15} />
                </div>
                <p className="sm:col-span-2 text-xs text-slate-500">If this phone number is already saved, the enquiry is added to that client — no duplicate is created.</p>
              </div>
            )}

            <div>
              <label className={label}>Enquiry details *</label>
              <textarea
                value={form.remarks}
                onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                rows={3}
                required
                placeholder="What is the enquiry? e.g. Laying of interlocking pavers, 2,000 sq.ft at factory entrance"
                className={input}
              />
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-3">
              <div className="text-xs font-extrabold uppercase tracking-wider text-slate-600">Follow-up</div>
              <div>
                <label className={label}>Follow-up note</label>
                <textarea
                  value={form.followupNote}
                  onChange={(e) => setForm({ ...form, followupNote: e.target.value })}
                  rows={2}
                  placeholder="What was discussed, or what to do next? e.g. Site visit Monday, send rates by Friday"
                  className={input}
                />
              </div>
              <div>
                <label className={label}>Next follow-up date</label>
                <input type="date" value={form.nextReminderDate} onChange={(e) => setForm({ ...form, nextReminderDate: e.target.value })} className={`${input} sm:w-56`} />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreateOpen(false)} className={btnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={saving} className={btnPrimary}>
                {saving ? "Saving…" : "Save enquiry"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Edit */}
      {editing && (
        <Modal title={`Edit enquiry ${editing.enquiryNumber || ""}`} subtitle="Client details are shared by all of this client's enquiries." onClose={() => setEditing(null)}>
          <form onSubmit={saveEdit} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className={label}>Client name *</label>
                <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} className={input} required />
              </div>
              <div>
                <label className={label}>Phone *</label>
                <input value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} className={input} required />
              </div>
              <div>
                <label className={label}>Company</label>
                <input value={edit.companyName} onChange={(e) => setEdit({ ...edit, companyName: e.target.value })} className={input} />
              </div>
              <div>
                <label className={label}>Email</label>
                <input type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} className={input} />
              </div>
              <div className="sm:col-span-2">
                <label className={label}>GSTIN</label>
                <input value={edit.gstin} onChange={(e) => setEdit({ ...edit, gstin: e.target.value.toUpperCase() })} className={`${input} font-mono`} maxLength={15} />
              </div>
            </div>
            <div>
              <label className={label}>Enquiry details</label>
              <textarea value={edit.remarks} onChange={(e) => setEdit({ ...edit, remarks: e.target.value })} rows={4} className={input} />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className={btnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={saving} className={btnPrimary}>
                {saving ? "Saving…" : "Save changes"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Follow-ups */}
      {fuFor && (
        <Modal title="Follow-up history" subtitle={`${fuFor.enquiryNumber || ""} · ${fuFor.clientName}`} onClose={() => setFuFor(null)} wide>
          <form onSubmit={addFollowup} className="space-y-3 mb-5 p-4 bg-slate-50 rounded-xl border border-slate-200">
            <div>
              <label className={label}>Follow-up note * <span className="font-normal text-slate-500">(what was discussed / what to do next)</span></label>
              <textarea
                value={fu.notes}
                onChange={(e) => setFu({ ...fu, notes: e.target.value })}
                rows={3}
                placeholder="What was discussed or agreed?"
                className={input}
                required
              />
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className={label}>Next follow-up</label>
                <input type="date" value={fu.nextReminderDate} onChange={(e) => setFu({ ...fu, nextReminderDate: e.target.value })} className={input} />
              </div>
              <button type="submit" disabled={saving || !fu.notes.trim()} className={`${btnPrimary} ml-auto`}>
                {saving ? "Saving…" : "Add follow-up"}
              </button>
            </div>
          </form>

          {fuLoading ? (
            <p className="text-sm text-slate-500">Loading…</p>
          ) : fuList.length === 0 ? (
            <p className="text-sm text-slate-500">No follow-ups yet.</p>
          ) : (
            <ol className="space-y-3 max-h-[45vh] overflow-y-auto pr-1">
              {fuList.map((f) => (
                <li key={f.id} className="border-l-4 border-amber-300 pl-3">
                  <div className="text-xs text-slate-500">
                    <span className="font-bold text-slate-800">{fmtDate(f.followupDate)}</span> · {f.userName}
                  </div>
                  <p className="text-sm text-slate-800 whitespace-pre-line mt-0.5">{f.notes}</p>
                  {f.nextReminderDate && <div className="text-xs font-semibold text-cyan-700 mt-0.5">Next follow-up: {fmtDate(f.nextReminderDate)}</div>}
                </li>
              ))}
            </ol>
          )}
        </Modal>
      )}

      {/* Details: enquiry + client + follow-up history */}
      {viewing && (
        <Modal title={`Enquiry ${viewing.enquiryNumber || ""}`} subtitle={`Received ${fmtDate(viewing.createdAt)}`} onClose={() => setViewing(null)} wide>
          <div className="grid sm:grid-cols-2 gap-4">
            <section className="rounded-xl border border-slate-200 p-4">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">Enquiry</h4>
              <dl className="space-y-1.5 text-sm">
                <div className="flex gap-2"><dt className="w-24 shrink-0 text-slate-500">Number</dt><dd className="font-mono font-bold">{viewing.enquiryNumber}</dd></div>
                <div className="flex gap-2"><dt className="w-24 shrink-0 text-slate-500">Status</dt><dd>{STATUS[viewing.status]?.label || viewing.status}</dd></div>
                {viewing.quoteNumber && (
                  <div className="flex gap-2"><dt className="w-24 shrink-0 text-slate-500">Quotation</dt><dd className="font-mono">{quoteLabel(viewing.quoteNumber, viewing.quoteRevision)}</dd></div>
                )}
                {viewing.orderNumber && (
                  <div className="flex gap-2"><dt className="w-24 shrink-0 text-slate-500">Work order</dt><dd className="font-mono font-bold text-emerald-700">{viewing.orderNumber}</dd></div>
                )}
                <div>
                  <dt className="text-slate-500">Details</dt>
                  <dd className="mt-0.5 whitespace-pre-line text-slate-900">{viewing.description || "—"}</dd>
                </div>
              </dl>
            </section>
            <section className="rounded-xl border border-slate-200 p-4">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">Client</h4>
              <dl className="space-y-1.5 text-sm">
                <div className="flex gap-2"><dt className="w-24 shrink-0 text-slate-500">Client ID</dt><dd className="font-mono font-bold">{viewing.clientCode || "—"}</dd></div>
                <div className="flex gap-2"><dt className="w-24 shrink-0 text-slate-500">Name</dt><dd className="font-semibold">{viewing.clientName}</dd></div>
                {viewing.companyName && <div className="flex gap-2"><dt className="w-24 shrink-0 text-slate-500">Company</dt><dd>{viewing.companyName}</dd></div>}
                <div className="flex gap-2">
                  <dt className="w-24 shrink-0 text-slate-500">Phone</dt>
                  <dd><a href={`tel:${viewing.clientPhone}`} className="hover:text-amber-700">{viewing.clientPhone}</a></dd>
                </div>
                {viewing.clientEmail && <div className="flex gap-2"><dt className="w-24 shrink-0 text-slate-500">Email</dt><dd className="break-all">{viewing.clientEmail}</dd></div>}
                {viewing.gstin && <div className="flex gap-2"><dt className="w-24 shrink-0 text-slate-500">GSTIN</dt><dd className="font-mono">{viewing.gstin}</dd></div>}
              </dl>
            </section>
          </div>

          <div className="flex items-center justify-between mt-5 mb-2">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Follow-up history</h4>
            <button type="button" onClick={() => openFollowups(viewing)} className="text-sm font-bold text-amber-700 hover:text-amber-900">
              Add follow-up
            </button>
          </div>
          {fuLoading ? (
            <p className="text-sm text-slate-500">Loading…</p>
          ) : fuList.length === 0 ? (
            <p className="text-sm text-slate-500">No follow-ups yet.</p>
          ) : (
            <ol className="space-y-3 max-h-[40vh] overflow-y-auto pr-1">
              {fuList.map((f) => (
                <li key={f.id} className="border-l-4 border-amber-300 pl-3">
                  <div className="text-xs text-slate-500">
                    <span className="font-bold text-slate-800">{fmtDate(f.followupDate)}</span> · {f.userName}
                  </div>
                  <p className="text-sm text-slate-800 whitespace-pre-line mt-0.5">{f.notes}</p>
                  {f.nextReminderDate && <div className="text-xs font-semibold text-cyan-700 mt-0.5">Next follow-up: {fmtDate(f.nextReminderDate)}</div>}
                </li>
              ))}
            </ol>
          )}
        </Modal>
      )}

      {/* Delete */}
      {deleting && (
        <Modal title="Delete enquiry?" onClose={() => setDeleting(null)}>
          <p className="text-sm text-slate-700">
            Delete <span className="font-mono font-bold">{deleting.enquiryNumber}</span> for <span className="font-bold">{deleting.clientName}</span> and its follow-ups? This
            cannot be undone.
          </p>
          <div className="flex justify-end gap-2 mt-5">
            <button type="button" onClick={() => setDeleting(null)} className={btnGhost}>
              Keep it
            </button>
            <button type="button" onClick={confirmDelete} disabled={saving} className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-sm disabled:opacity-50">
              {saving ? "Deleting…" : "Delete"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default function EnquiriesPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading…</div>}>
      <EnquiriesInner />
    </Suspense>
  );
}
