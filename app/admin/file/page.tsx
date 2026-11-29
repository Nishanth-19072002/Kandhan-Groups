"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Building2,
  CalendarClock,
  FileCheck2,
  FileSpreadsheet,
  History,
  Loader2,
  MessageSquare,
  Paperclip,
  Phone,
  Receipt,
  ShoppingCart,
} from "lucide-react";
import AttachmentsPanel from "@/components/admin/AttachmentsPanel";
import { KIND_LABELS, type AttachmentItem, type AttachmentKind, type EntityType } from "@/lib/client/uploadAttachment";
import { inr, quoteLabel } from "@/lib/format";

/* eslint-disable @typescript-eslint/no-explicit-any */
type FileData = any;

const STATUS_TONE: Record<string, string> = {
  NEW: "bg-sky-50 text-sky-800 border-sky-200",
  CONTACTED: "bg-sky-50 text-sky-800 border-sky-200",
  OPEN: "bg-sky-50 text-sky-800 border-sky-200",
  QUOTATION_SENT: "bg-amber-50 text-amber-800 border-amber-200",
  REVISED: "bg-amber-50 text-amber-800 border-amber-200",
  DRAFT: "bg-slate-100 text-slate-700 border-slate-200",
  SENT_TO_CLIENT: "bg-amber-50 text-amber-800 border-amber-200",
  CONFIRMED: "bg-emerald-50 text-emerald-800 border-emerald-200",
  ACTIVE: "bg-emerald-50 text-emerald-800 border-emerald-200",
  IN_PROGRESS: "bg-cyan-50 text-cyan-800 border-cyan-200",
  COMPLETED: "bg-emerald-100 text-emerald-900 border-emerald-300",
  ON_HOLD: "bg-slate-100 text-slate-700 border-slate-300",
  PAID: "bg-emerald-50 text-emerald-800 border-emerald-200",
  PARTIAL: "bg-amber-50 text-amber-800 border-amber-200",
  UNPAID: "bg-rose-50 text-rose-800 border-rose-200",
  CANCELLED: "bg-slate-100 text-slate-500 border-slate-300 line-through",
  LOST: "bg-rose-50 text-rose-700 border-rose-200",
  DECLINED: "bg-rose-50 text-rose-700 border-rose-200",
};

function Pill({ s }: { s: string }) {
  return (
    <span className={`text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${STATUS_TONE[s] || "bg-slate-100 text-slate-700 border-slate-200"}`}>
      {s.replace(/_/g, " ")}
    </span>
  );
}

const fmtDate = (d?: string | null) => {
  if (!d) return "—";
  const iso = d.length <= 10 ? d : d.replace(" ", "T") + (d.includes("Z") ? "" : "Z");
  const dt = new Date(iso);
  return isNaN(dt.getTime()) ? d : dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

function Section({ icon: Icon, title, count, action, children }: { icon: any; title: string; count?: number; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-slate-200 rounded-2xl shadow-sm">
      <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-100">
        <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
          <Icon className="w-4 h-4 text-amber-600" /> {title}
          {count !== undefined && <span className="text-[10px] font-bold text-slate-500 bg-slate-100 rounded-full px-2 py-0.5">{count}</span>}
        </h2>
        {action}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

function ProjectFile() {
  const sp = useSearchParams();
  const type = sp.get("type") || "ENQUIRY";
  const id = sp.get("id") || "";
  const [data, setData] = useState<FileData | null>(null);
  const [error, setError] = useState("");
  const [fileTarget, setFileTarget] = useState<string>("");
  const [fu, setFu] = useState({ target: "", notes: "", nextReminderDate: "" });
  const [savingFu, setSavingFu] = useState(false);

  const load = useCallback(async () => {
    setError("");
    const r = await fetch(`/api/admin/file?type=${type}&id=${encodeURIComponent(id)}`);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setError(d.error || "Could not load project file");
    setData(d);
  }, [type, id]);

  useEffect(() => {
    if (id) load();
  }, [id, load]);

  // Every document in this file, for the file and follow-up pickers
  const docs = useMemo(() => {
    if (!data) return [] as { key: string; entityType: EntityType; entityId: string; label: string; kinds: AttachmentKind[] }[];
    const list: { key: string; entityType: EntityType; entityId: string; label: string; kinds: AttachmentKind[] }[] = [
      { key: `ENQUIRY:${data.enquiry.id}`, entityType: "ENQUIRY", entityId: data.enquiry.id, label: `Enquiry ${data.enquiry.enquiryNumber || ""}`, kinds: ["DRAWING", "SITE_PHOTO", "OTHER"] },
    ];
    for (const q of data.quotations) list.push({ key: `QUOTATION:${q.id}`, entityType: "QUOTATION", entityId: q.id, label: `Quotation ${q.quoteNumber}`, kinds: ["DRAWING", "OTHER"] });
    for (const o of data.orders) list.push({ key: `ORDER:${o.id}`, entityType: "ORDER", entityId: o.id, label: `Work order ${o.orderNumber}`, kinds: ["CLIENT_PO", "CONTRACT", "DRAWING", "SITE_PHOTO", "OTHER"] });
    for (const i of data.invoices) list.push({ key: `INVOICE:${i.id}`, entityType: "INVOICE", entityId: i.id, label: `Invoice ${i.invoiceNumber}`, kinds: ["PAYMENT_PROOF", "OTHER"] });
    list.push({ key: `CLIENT:${data.client.id}`, entityType: "CLIENT", entityId: data.client.id, label: `Client ${data.client.name}`, kinds: ["OTHER"] });
    return list;
  }, [data]);

  useEffect(() => {
    if (!docs.length) return;
    // Default the file picker to the most advanced document (WO > quote > enquiry)
    const order = docs.find((d) => d.entityType === "ORDER");
    setFileTarget((t) => t || (order || docs[0]).key);
    setFu((f) => (f.target ? f : { ...f, target: (order || docs[0]).key }));
  }, [docs]);

  const labelFor = useCallback(
    (entityType?: string | null, entityId?: string | null) => docs.find((d) => d.entityType === entityType && d.entityId === entityId)?.label || "Enquiry",
    [docs]
  );

  async function addFollowup(e: React.FormEvent) {
    e.preventDefault();
    if (!fu.notes.trim()) return;
    setSavingFu(true);
    const [entityType, entityId] = fu.target.split(":");
    const r = await fetch(`/api/admin/enquiries/${data.enquiry.id}/followups`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entityType, entityId, notes: fu.notes, nextReminderDate: fu.nextReminderDate || null }),
    });
    const d = await r.json().catch(() => ({}));
    setSavingFu(false);
    if (!r.ok) return alert(d.error || "Could not save follow-up");
    setFu({ ...fu, notes: "", nextReminderDate: "" });
    load();
  }

  if (!id) return <div className="p-8 text-sm text-slate-500">No document selected.</div>;
  if (error) return <div className="p-8 text-sm text-rose-700">{error}</div>;
  if (!data)
    return (
      <div className="p-8 flex items-center gap-2 text-sm text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading project file…
      </div>
    );

  const { client, enquiry, quotations, orders, invoices, purchaseBills, followups, attachments, audit, summary, canSeeFinance } = data;
  const activeDoc = docs.find((d) => d.key === fileTarget) || docs[0];
  const filesFor = (t: string, i: string) => attachments.filter((a: AttachmentItem) => a.entityType === t && a.entityId === i);
  const order = orders[0];

  const chain = [
    { label: enquiry.enquiryNumber || "Enquiry", done: true },
    { label: quotations.length ? `${quotations.length} quotation${quotations.length > 1 ? "s" : ""}` : "Quotation", done: quotations.length > 0 },
    { label: order ? order.orderNumber : "Work order", done: !!order },
    { label: order && filesFor("ORDER", order.id).some((a: AttachmentItem) => a.kind === "CLIENT_PO") ? "Client PO ✓" : "Client PO", done: !!order && filesFor("ORDER", order.id).some((a: AttachmentItem) => a.kind === "CLIENT_PO") },
    ...(canSeeFinance ? [{ label: invoices.length ? `${invoices.length} invoice${invoices.length > 1 ? "s" : ""}` : "Invoice", done: invoices.length > 0 }] : []),
    ...(canSeeFinance ? [{ label: summary.outstanding <= 0 && invoices.length ? "Paid" : "Payment", done: invoices.length > 0 && summary.outstanding <= 0 }] : []),
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0B192C] to-[#0f2744] text-white p-5 md:p-6">
        <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-[0.2em] text-amber-300 font-bold">Project file</div>
            <h1 className="text-xl md:text-2xl font-extrabold mt-1 truncate">
              {client.name}
              {client.companyName && <span className="text-slate-300 font-semibold"> · {client.companyName}</span>}
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-xs text-slate-300">
              <span className="font-mono text-amber-200">{client.clientCode}</span>
              <a href={`tel:${client.phone}`} className="inline-flex items-center gap-1 hover:text-white">
                 {client.phone}
              </a>
              <a href={`https://wa.me/${String(client.phone).replace(/\D/g, "")}`} target="_blank" rel="noopener" className="hover:text-white">
                WhatsApp
              </a>
              {client.gstin && <span className="font-mono">GSTIN {client.gstin}</span>}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono font-bold text-white">{enquiry.enquiryNumber}</span>
              <Pill s={enquiry.status} />
              <span className="text-slate-300">
                {enquiry.workType} · {enquiry.siteLocation}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            {!order && (
              <Link href={`/admin/quotations/new?enquiryId=${enquiry.id}`} className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold">
                + Quotation
              </Link>
            )}
            {order && canSeeFinance && (
              <Link href={`/admin/invoices?orderId=${order.id}&type=TAX_INVOICE`} className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold">
                + Invoice
              </Link>
            )}
            <Link href={`/admin/purchases`} className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold">
              + Site bill
            </Link>
          </div>
        </div>

        {/* Chain progress */}
        <ol className="mt-5 flex flex-wrap items-center gap-1.5">
          {chain.map((c, i) => (
            <li key={i} className="flex items-center gap-1.5">
              <span className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${c.done ? "bg-emerald-500/20 text-emerald-200 border border-emerald-400/30" : "bg-white/5 text-slate-400 border border-white/10"}`}>
                {c.label}
              </span>
              {i < chain.length - 1 && <ArrowRight className="w-3 h-3 text-slate-500" />}
            </li>
          ))}
        </ol>
      </div>

      {/* Money summary */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
        {[
          ["Contract (incl. GST)", summary.contractValue],
          ...(canSeeFinance
            ? [
                ["Invoiced", summary.invoiced],
                ["Received", summary.received],
                ["Outstanding", summary.outstanding],
                ["Left to invoice", summary.yetToInvoice],
              ]
            : []),
          ["Site purchases", summary.purchaseCost],
          ...(canSeeFinance ? [["Gross margin (ex-GST)", summary.grossMarginExGst]] : []),
        ].map(([label, v]) => (
          <div key={label as string} className="bg-white border border-slate-200 rounded-xl px-3 py-2.5">
            <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">{label}</div>
            <div className={`text-sm font-extrabold mt-0.5 ${label === "Outstanding" && Number(v) > 0 ? "text-rose-600" : "text-slate-900"}`}>₹{inr(Number(v))}</div>
          </div>
        ))}
      </div>

      <div className="grid xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 space-y-5">
          {/* Quotations */}
          <Section
            icon={FileSpreadsheet}
            title="Quotations & revisions"
            count={quotations.length}
            action={
              <Link href={`/admin/quotations/new?enquiryId=${enquiry.id}`} className="text-[11px] font-semibold text-amber-700 hover:text-amber-900">
                New quotation
              </Link>
            }
          >
            {quotations.length === 0 ? (
              <p className="text-xs text-slate-400">No quotation yet.</p>
            ) : (
              <div className="space-y-3">
                {quotations.map((q: any) => (
                  <div key={q.id} className="border border-slate-200 rounded-xl">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 rounded-t-xl">
                      <Link href={`/admin/quotations/${q.id}`} className="font-mono text-xs font-bold text-slate-900 hover:text-amber-700">
                        {quoteLabel(q.quoteNumber, q.currentRevision)}
                      </Link>
                      <div className="flex items-center gap-2">
                        <Pill s={q.status} />
                        <span className="text-xs font-extrabold text-slate-900">₹{inr(q.grandTotal)}</span>
                      </div>
                    </div>
                    <table className="w-full text-[11px]">
                      <tbody>
                        {q.revisions.map((r: any) => (
                          <tr key={r.id} className={`border-t border-slate-100 ${r.revisionNumber === q.currentRevision ? "bg-amber-50/40" : ""}`}>
                            <td className="px-3 py-1.5 font-mono font-bold w-44"><Link href={`/admin/quotations/${q.id}?revision=${r.revisionNumber}`} className="text-slate-900 hover:text-amber-700 underline decoration-dotted">{quoteLabel(q.quoteNumber, r.revisionNumber)}</Link></td>
                            <td className="px-2 py-1.5 text-slate-500 w-24">{fmtDate(r.createdAt)}</td>
                            <td className="px-2 py-1.5 text-slate-600 truncate max-w-[260px]">{r.negotiationNotes}</td>
                            {canSeeFinance && r.overallMarginPercent !== undefined && (
                              <td className="px-2 py-1.5 text-right text-emerald-700 w-20">{r.overallMarginPercent}% mgn</td>
                            )}
                            <td className="px-3 py-1.5 text-right font-semibold text-slate-900 w-28">₹{inr(r.grandTotal)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            )}
          </Section>

          {/* Work order */}
          <Section icon={FileCheck2} title="Work order" count={orders.length}>
            {orders.length === 0 ? (
              <p className="text-xs text-slate-400">Not confirmed yet. Confirm a quotation to issue the work order.</p>
            ) : (
              orders.map((o: any) => {
                const po = filesFor("ORDER", o.id).filter((a: AttachmentItem) => a.kind === "CLIENT_PO");
                return (
                  <div key={o.id} className="grid sm:grid-cols-2 gap-3 text-xs">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-emerald-700">{o.orderNumber}</span>
                        <Pill s={o.status} />
                      </div>
                      <div className="text-slate-600">Start {fmtDate(o.startDate)} · Target {fmtDate(o.expectedCompletionDate)}</div>
                      <div className="text-slate-600">Engineer: {o.engineerName || "—"}</div>
                      <div className="text-slate-900 font-extrabold">₹{inr(o.agreedContractValue)} <span className="text-slate-500 font-normal">· advance ₹{inr(o.advanceAgreed)}</span></div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Client PO</div>
                      <div className="text-slate-800">Ref: {o.clientPoReference || "—"}</div>
                      {po.length ? (
                        po.map((a: AttachmentItem) => (
                          <a key={a.id} href={a.fileUrl} target="_blank" rel="noopener" className="flex items-center gap-1 text-cyan-700 hover:text-cyan-900 font-semibold">
                             {a.fileName}
                          </a>
                        ))
                      ) : (
                        <button type="button" onClick={() => setFileTarget(`ORDER:${o.id}`)} className="text-amber-700 font-semibold hover:text-amber-900">
                          PO not attached — upload in Files →
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </Section>

          {/* Invoices */}
          {canSeeFinance && (
            <Section icon={Receipt} title="Invoices & payments" count={invoices.length}>
              {invoices.length === 0 ? (
                <p className="text-xs text-slate-400">No invoices yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px]">
                    <thead className="text-[10px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="text-left py-1.5">Number</th>
                        <th className="text-left">Date</th>
                        <th className="text-right">Taxable</th>
                        <th className="text-right">Total</th>
                        <th className="text-right">Paid</th>
                        <th className="text-right">Balance</th>
                        <th className="text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoices.map((i: any) => (
                        <tr key={i.id} className="border-t border-slate-100 align-top">
                          <td className="py-1.5 font-mono font-bold text-slate-900">
                            {i.invoiceNumber}
                            {i.invoiceType === "PROFORMA" && <span className="ml-1 text-[9px] text-amber-700">PI</span>}
                            {i.payments.map((p: any) => (
                              <div key={p.id} className="font-sans font-normal text-[10px] text-emerald-700">
                                {fmtDate(p.paymentDate)} · {p.paymentMode} · ₹{inr(p.amount)}
                                {p.referenceNumber ? ` · ${p.referenceNumber}` : ""}
                              </div>
                            ))}
                          </td>
                          <td className="text-slate-600">{fmtDate(i.invoiceDate)}</td>
                          <td className="text-right">₹{inr(i.taxableValue)}</td>
                          <td className="text-right font-semibold">₹{inr(i.totalInvoiceAmount)}</td>
                          <td className="text-right text-emerald-700">₹{inr(i.amountPaid)}</td>
                          <td className="text-right text-rose-600 font-semibold">₹{inr(i.status === "CANCELLED" ? 0 : i.balanceAmount)}</td>
                          <td className="text-right">
                            <Pill s={i.status === "CANCELLED" ? "CANCELLED" : i.paymentStatus} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>
          )}

          {/* Purchases */}
          <Section icon={ShoppingCart} title="Site purchases" count={purchaseBills.length}>
            {purchaseBills.length === 0 ? (
              <p className="text-xs text-slate-400">No vendor bills linked to this work order.</p>
            ) : (
              <table className="w-full text-[11px]">
                <tbody>
                  {purchaseBills.map((b: any) => (
                    <tr key={b.id} className="border-t border-slate-100 first:border-0">
                      <td className="py-1.5 font-semibold text-slate-900">{b.vendorName}</td>
                      <td className="font-mono text-slate-600">{b.vendorInvoiceNumber}</td>
                      <td className="text-slate-600">{b.category}</td>
                      <td className="text-slate-500">{fmtDate(b.billDate)}</td>
                      <td className="text-right font-semibold">₹{inr(b.totalBillAmount)}</td>
                      <td className="text-right">{filesFor("PURCHASE_BILL", b.id).length ? <Paperclip className="w-3 h-3 inline text-cyan-700" /> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>
        </div>

        {/* Right column */}
        <div className="space-y-5">
          {/* Files */}
          <Section icon={Paperclip} title="Files" count={attachments.length}>
            <select
              value={activeDoc?.key}
              onChange={(e) => setFileTarget(e.target.value)}
              className="w-full mb-3 px-2.5 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-amber-500"
              aria-label="Attach to document"
            >
              {docs.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label} ({filesFor(d.entityType, d.entityId).length})
                </option>
              ))}
            </select>
            {activeDoc && (
              <AttachmentsPanel
                key={activeDoc.key}
                entityType={activeDoc.entityType}
                entityId={activeDoc.entityId}
                kinds={activeDoc.kinds}
                initial={filesFor(activeDoc.entityType, activeDoc.entityId)}
                compact
                onChange={() => load()}
              />
            )}
          </Section>

          {/* Follow-ups */}
          <Section icon={MessageSquare} title="Follow-ups" count={followups.length}>
            <form onSubmit={addFollowup} className="space-y-2 mb-4">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">About</label>
                <select value={fu.target} onChange={(e) => setFu({ ...fu, target: e.target.value })} className="w-full px-2 py-1.5 border border-slate-300 rounded-lg text-xs bg-white" aria-label="About">
                  {docs
                    .filter((d) => d.entityType !== "CLIENT")
                    .map((d) => (
                      <option key={d.key} value={d.key}>
                        {d.label}
                      </option>
                    ))}
                </select>
              </div>
              <textarea
                value={fu.notes}
                onChange={(e) => setFu({ ...fu, notes: e.target.value })}
                placeholder="What was discussed / agreed…"
                rows={2}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:border-amber-500"
              />
              <div className="flex items-center gap-2">
                <label className="text-[10px] text-slate-500 flex items-center gap-1">
                  Next follow-up
                </label>
                <input type="date" value={fu.nextReminderDate} onChange={(e) => setFu({ ...fu, nextReminderDate: e.target.value })} className="px-2 py-1 border border-slate-300 rounded-lg text-[11px]" />
                <button type="submit" disabled={savingFu || !fu.notes.trim()} className="ml-auto px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold disabled:opacity-50">
                  {savingFu ? "Saving…" : "Add"}
                </button>
              </div>
            </form>
            <ol className="space-y-3">
              {followups.map((f: any) => (
                <li key={f.id} className="border-l-2 border-amber-300 pl-3">
                  <div className="flex flex-wrap items-center gap-x-2 text-[10px] text-slate-500">
                    <span className="font-bold text-slate-700">{fmtDate(f.followupDate)}</span>
                    <span>· {f.userName}</span>
                    <span className="font-semibold text-amber-800">· {labelFor(f.entityType, f.entityId)}</span>
                  </div>
                  <p className="text-xs text-slate-800 mt-0.5 whitespace-pre-line">{f.notes}</p>
                  {f.nextReminderDate && <div className="text-[10px] text-cyan-700 mt-0.5">Next: {fmtDate(f.nextReminderDate)}</div>}
                </li>
              ))}
            </ol>
          </Section>

          {/* Activity */}
          <Section icon={History} title="Activity log" count={audit.length}>
            {audit.length === 0 ? (
              <p className="text-xs text-slate-400">No recorded actions.</p>
            ) : (
              <ol className="space-y-2">
                {audit.slice(0, 25).map((a: any) => (
                  <li key={a.id} className="text-[11px]">
                    <div className="text-slate-500">
                      {fmtDate(a.createdAt)} · {a.userName || "System"}
                    </div>
                    <div className="text-slate-800">
                      <span className="font-semibold">{String(a.action).replace(/_/g, " ").toLowerCase()}</span> — {a.details}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Section>

          {/* Client */}
          <Section icon={Building2} title="Client">
            <dl className="text-xs space-y-1.5">
              <div className="flex gap-2"><dt className="w-20 text-slate-500">Code</dt><dd className="font-mono">{client.clientCode}</dd></div>
              <div className="flex gap-2"><dt className="w-20 text-slate-500">Email</dt><dd>{client.email || "—"}</dd></div>
              <div className="flex gap-2"><dt className="w-20 text-slate-500">Billing</dt><dd className="whitespace-pre-line">{client.billingAddress || "—"}</dd></div>
              <div className="flex gap-2"><dt className="w-20 text-slate-500">Site</dt><dd className="whitespace-pre-line">{client.siteAddress || enquiry.siteLocation}</dd></div>
            </dl>
            <Link href={`/admin/clients`} className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-700 hover:text-cyan-900">
               All of this client&apos;s work
            </Link>
          </Section>
        </div>
      </div>

      <p className="text-[10px] text-slate-400 text-center pb-4">
        Files are stored privately; links open only for signed-in staff. Document kinds: {Object.values(KIND_LABELS).join(" · ")}
      </p>
    </div>
  );
}

export default function ProjectFilePage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading…</div>}>
      <ProjectFile />
    </Suspense>
  );
}
