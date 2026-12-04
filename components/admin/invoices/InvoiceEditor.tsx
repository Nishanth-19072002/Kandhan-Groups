"use client";

import { todayLocal } from "@/lib/localDate";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { computeTax, resolveInterState } from "@/lib/tax";
import { inr } from "@/lib/format";
import { rupeesInWords } from "@/lib/amountInWords";
import { Letterhead, netOfDiscount, type QuoteCompany } from "@/components/admin/quotes/QuoteDocument";
import SearchSelect from "@/components/admin/SearchSelect";
import ClientDialog, { clientOption } from "@/components/admin/ClientDialog";
import ItemDescription from "@/components/admin/ItemDescription";

/* eslint-disable @typescript-eslint/no-explicit-any */
type InvType = "TAX_INVOICE" | "PROFORMA";

interface Line {
  description: string;
  hsnSacCode: string;
  unit: string;
  quantity: string;
  unitRate: string;
  /** Fixed amount (sales-order lines: the confirmed amount, discount built in) */
  amount?: number;
}

interface OrderOption {
  id: string;
  orderNumber: string;
  clientName: string;
  companyName: string | null;
  orderValue: number;
  contractTaxable: number;
  invoicedTaxable: number;
  gstRate: number;
  confirmedOn: string | null;
  clientPoReference: string | null;
}

const num = (v: string | number | null | undefined) => {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const r2 = (n: number) => Math.round(n * 100) / 100;
const cell = "w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500";
const label = "block text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-1";
const today = todayLocal;

export default function InvoiceEditor({
  mode,
  invoiceId,
  initialOrderId,
  initialType,
}: {
  mode: "new" | "edit";
  invoiceId?: string;
  initialOrderId?: string | null;
  initialType?: string | null;
}) {
  const router = useRouter();
  const [company, setCompany] = useState<(QuoteCompany & { defaultSacCode?: string }) | null>(null);
  const [orders, setOrders] = useState<OrderOption[]>([]);
  const [orderId, setOrderId] = useState(initialOrderId || "");
  const [orderDetail, setOrderDetail] = useState<any>(null);
  // New invoices are tax invoices only; "type" just keeps old proformas editable
  const [type, setType] = useState<InvType>("TAX_INVOICE");
  void initialType;
  const [source, setSource] = useState<"ORDER" | "DIRECT">("ORDER");
  const [clients, setClients] = useState<any[]>([]);
  const [clientId, setClientId] = useState("");
  const [addClient, setAddClient] = useState<string | null>(null);
  // Editing: the Bill-to saved on the invoice when it was issued (it does not follow later client edits)
  const [savedClient, setSavedClient] = useState<any>(null);
  const [invoiceNumber, setInvoiceNumber] = useState<string | null>(null);

  const [invoiceDate, setInvoiceDate] = useState(today());
  const [poNumber, setPoNumber] = useState("");
  const [buyerTin, setBuyerTin] = useState("");
  const [shipSame, setShipSame] = useState(true);
  const [shipName, setShipName] = useState("");
  const [shipAddress, setShipAddress] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [terms, setTerms] = useState("");
  const [gstRate, setGstRate] = useState(18);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const order = orders.find((o) => o.id === orderId) || null;
  // From a sales order everything is as confirmed; only date, PO, TIN and ship-to can be set
  const locked = source === "ORDER";
  const alreadyInvoiced = mode === "new" && locked && !!order && num(order.invoicedTaxable) > 0;

  // Load company + orders (+ the invoice when editing)
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [c, o, cl] = await Promise.all([
          fetch("/api/admin/company").then((r) => r.json()),
          fetch("/api/admin/orders").then((r) => r.json()),
          fetch("/api/admin/clients").then((r) => r.json()),
        ]);
        if (!alive) return;
        setCompany(c.company || null);
        setOrders(o.orders || []);
        setClients(cl.clients || []);
        if (mode === "new") {
          setGstRate(Number(c.company?.defaultGstRate ?? 18));
          setTerms(c.company?.defaultTerms || "");
        }
        if (mode === "edit" && invoiceId) {
          const d = await fetch(`/api/admin/invoices/${invoiceId}`).then((r) => r.json());
          if (!d.invoice) throw new Error(d.error || "Invoice not found");
          const inv = d.invoice;
          setInvoiceNumber(inv.invoiceNumber);
          if (d.client) setSavedClient({ clientName: d.client.name, clientCode: d.client.clientCode, clientPhone: d.client.phone, clientEmail: d.client.email, companyName: d.client.companyName, gstin: d.client.gstin, billingAddress: d.client.billingAddress });
          setType(inv.invoiceType === "PROFORMA" ? "PROFORMA" : "TAX_INVOICE");
          setOrderId(inv.orderConfirmationId || "");
          setSource(inv.orderConfirmationId ? "ORDER" : "DIRECT");
          setClientId(inv.clientId || "");
          setInvoiceDate(inv.invoiceDate);
          setPoNumber(inv.clientPoNumber || "");
          setBuyerTin(inv.buyerTin || "");
          setShipSame(inv.shipToSame !== false);
          setShipName(inv.shipToName || "");
          setShipAddress(inv.shipToAddress || "");
          setTerms(inv.termsAndConditions || "");
          setGstRate(inv.gstRate);
          setLines(
            (d.items || []).map((it: any) => ({
              description: it.description,
              hsnSacCode: it.hsnSacCode || "",
              unit: it.unit || "",
              quantity: String(it.quantity),
              unitRate: String(it.unitRate),
              amount: inv.orderConfirmationId ? Number(it.amount) : undefined,
            }))
          );
        }
      } catch (e) {
        setError((e as Error).message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [mode, invoiceId]);

  // Sales order details (client + confirmed items)
  useEffect(() => {
    if (!orderId) return setOrderDetail(null);
    let alive = true;
    fetch(`/api/admin/orders/${orderId}`)
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        setOrderDetail(d);
        if (mode === "new") setPoNumber(d?.order?.clientPoReference || "");
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [orderId, mode]);

  // New invoice from a sales order: exactly the confirmed items (discount built into the rates), GST and terms
  useEffect(() => {
    if (mode !== "new" || source !== "ORDER" || !orderDetail?.order || !orderDetail.items) return;
    const o = orderDetail.order;
    setGstRate(num(o.gstRate) || 18);
    setTerms(o.terms || "");
    const net = netOfDiscount(
      (orderDetail.items as any[]).map((it) => ({ description: it.description, unit: it.unit, quantity: num(it.quantity), unitRate: num(it.unitRate), amount: num(it.amount), hsnSacCode: it.hsnSacCode })),
      { subtotal: num(o.subtotal), discountAmount: num(o.discountAmount), discountPercent: num(o.discountPercent), gstRate: num(o.gstRate), cgstAmount: 0, sgstAmount: 0, igstAmount: 0, grandTotal: 0 }
    );
    setLines(net.map((l) => ({ description: l.description, hsnSacCode: l.hsnSacCode || "", unit: l.unit || "", quantity: String(l.quantity), unitRate: String(l.unitRate), amount: l.amount })));
  }, [mode, source, orderDetail]);

  const directClient = clients.find((c) => c.id === clientId) || null;
  const client =
    mode === "edit" && savedClient
      ? savedClient
      : source === "DIRECT"
      ? directClient && { clientName: directClient.name, clientCode: directClient.clientCode, clientPhone: directClient.phone, clientEmail: directClient.email, companyName: directClient.companyName, gstin: directClient.gstin, billingAddress: directClient.billingAddress }
      : orderDetail?.order || null;
  const calc = useMemo(() => {
    const amounts = lines.map((l) => (l.amount !== undefined ? l.amount : r2(num(l.quantity) * num(l.unitRate))));
    const taxable = r2(amounts.reduce((a, b) => a + b, 0));
    const inter = resolveInterState(company?.gstin, client?.gstin, false);
    return { amounts, inter, ...computeTax(taxable, gstRate, inter) };
  }, [lines, gstRate, company?.gstin, client?.gstin]);

  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function save() {
    setError("");
    if (source === "ORDER" && !orderId) return setError("Choose the sales order.");
    if (source === "DIRECT" && !clientId) return setError("Choose the client.");
    if (alreadyInvoiced) return setError("This sales order is already invoiced.");
    const items = lines
      .filter((l) => l.description.trim())
      .map((l) => ({ description: l.description.trim(), hsnSacCode: l.hsnSacCode.trim() || null, unit: l.unit || null, quantity: num(l.quantity), unitRate: num(l.unitRate) }));
    if (!items.length) return setError("Add at least one item.");
    if (items.some((it) => it.quantity <= 0)) return setError("Every item needs a quantity.");
    const body = {
      ...(source === "ORDER" ? { orderConfirmationId: orderId } : { clientId }),
      invoiceType: type,
      invoiceDate,
      clientPoNumber: poNumber.trim() || null,
      buyerTin: buyerTin.trim() || null,
      shipToSame: shipSame,
      shipToName: shipSame ? null : shipName.trim() || null,
      shipToAddress: shipSame ? null : shipAddress.trim() || null,
      // Locked (sales order): the server bills the confirmed items, GST and terms itself
      ...(locked ? {} : { items, gstRate, termsAndConditions: terms.trim() || null }),
    };
    setSaving(true);
    try {
      const r = await fetch(mode === "new" ? "/api/admin/invoices" : `/api/admin/invoices/${invoiceId}`, {
        method: mode === "new" ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Could not save invoice");
      router.push(`/admin/invoices/${d.invoiceId || invoiceId}`);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading…</div>;

  const proforma = type === "PROFORMA";
  return (
    <div className="max-w-6xl mx-auto pb-24">
      <div className="mb-4">
        <Link href={invoiceId ? `/admin/invoices/${invoiceId}` : "/admin/invoices"} className="text-sm font-semibold text-slate-500 hover:text-slate-900">
          ← Back
        </Link>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
          {mode === "edit" ? `Edit ${invoiceNumber}` : "New tax invoice"}
        </h1>
        <p className="text-sm text-slate-500">The invoice number is created when you save. Raise it from a confirmed sales order, or directly for a client.</p>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 sm:p-8 space-y-6">
        <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-slate-900 pb-5">
          <Letterhead company={company} />
          <div className="sm:text-right shrink-0">
            <div className="text-lg font-black tracking-widest text-amber-700">{proforma ? "PROFORMA INVOICE" : "TAX INVOICE"}</div>
            <div className="font-mono font-bold">{invoiceNumber || "Number given on save"}</div>
          </div>
        </header>

        {/* Type + order + dates */}
        <section className="grid md:grid-cols-5 gap-4">
          {mode === "new" && (
            <div>
              <div className={label}>Bill</div>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
                {(["ORDER", "DIRECT"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setSource(t);
                      setLines(t === "DIRECT" ? [{ description: "", hsnSacCode: "", unit: "", quantity: "1", unitRate: "" }] : []);
                    }}
                    className={`py-1.5 rounded-lg text-xs font-bold ${source === t ? "bg-white shadow-sm text-slate-900" : "text-slate-500"}`}
                  >
                    {t === "ORDER" ? "From sales order" : "Direct"}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className={mode === "new" ? "md:col-span-1" : "md:col-span-2"}>
            <div className={label}>{source === "DIRECT" ? "Client *" : "Sales order *"}</div>
            {source === "DIRECT" ? (
              mode === "new" ? (
                <SearchSelect
                  value={clientId}
                  onChange={setClientId}
                  options={clients.map(clientOption)}
                  placeholder="Search name, company, phone…"
                  addNewLabel="Add new client"
                  onAddNew={(typed) => setAddClient(typed)}
                />
              ) : (
                <div className="text-sm pt-1.5">{directClient?.companyName || directClient?.name || "—"}</div>
              )
            ) : mode === "new" ? (
              <SearchSelect
                value={orderId}
                onChange={setOrderId}
                placeholder="Search SO no., client, PO no.…"
                options={orders.map((o) => ({
                  value: o.id,
                  label: `${o.orderNumber} · ${o.companyName || o.clientName}`,
                  sub: [o.companyName ? o.clientName : null, o.clientPoReference ? `PO ${o.clientPoReference}` : null].filter(Boolean).join(" · ") || null,
                }))}
              />
            ) : (
              <div className="font-mono text-sm pt-1.5">{order?.orderNumber || "—"}</div>
            )}
          </div>
          <div>
            <div className={label}>{proforma ? "Proforma date" : "Invoice date"} *</div>
            <input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className={cell} />
          </div>
          <div>
            <div className={label}>Client PO no.</div>
            <input value={poNumber} onChange={(e) => setPoNumber(e.target.value)} className={cell} placeholder="Optional" />
          </div>
          <div>
            <div className={label}>Client TIN</div>
            <input value={buyerTin} onChange={(e) => setBuyerTin(e.target.value)} className={cell} placeholder="Optional" />
          </div>
        </section>

        {/* Bill to + Ship to */}
        {(order || (source === "DIRECT" && client)) && (
          <section className="grid md:grid-cols-2 gap-5">
            <div className="rounded-xl border border-slate-200 p-3">
              <div className={label}>Bill to</div>
              {client ? (
                <div className="text-sm space-y-0.5">
                  <div className="font-bold">
                    {client.companyName || client.clientName}
                    {client.clientCode && <span className="ml-2 text-xs font-mono text-slate-500">{client.clientCode}</span>}
                  </div>
                  {client.companyName && <div className="text-xs">Contact: {client.clientName}</div>}
                  {client.billingAddress && <div className="text-xs text-slate-600 whitespace-pre-line">{client.billingAddress}</div>}
                  {client.clientPhone && <div className="text-xs text-slate-600">Phone: {client.clientPhone}</div>}
                  {client.clientEmail && <div className="text-xs text-slate-600">Email: {client.clientEmail}</div>}
                  <div className="text-xs font-semibold">GSTIN: {client.gstin || "Unregistered"}</div>
                  <div className="text-[11px] text-slate-500 pt-1">{calc.inter ? "Client in another state → IGST" : "Same state → CGST + SGST"}</div>
                </div>
              ) : (
                <div className="text-sm text-slate-400">Loading client…</div>
              )}
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <div className={label}>Ship to</div>
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-2">
                <input type="checkbox" checked={shipSame} onChange={(e) => setShipSame(e.target.checked)} className="h-4 w-4 accent-amber-500" />
                Same as billing
              </label>
              {shipSame && client && (
                <div className="text-sm space-y-0.5">
                  <div className="font-bold">{client.companyName || client.clientName}</div>
                  {client.companyName && <div className="text-xs">Contact: {client.clientName}</div>}
                  {client.billingAddress && <div className="text-xs text-slate-600 whitespace-pre-line">{client.billingAddress}</div>}
                  {client.clientPhone && <div className="text-xs text-slate-600">Phone: {client.clientPhone}</div>}
                  {client.clientEmail && <div className="text-xs text-slate-600">Email: {client.clientEmail}</div>}
                  <div className="text-xs font-semibold">GSTIN: {client.gstin || "Unregistered"}</div>
                </div>
              )}
              {!shipSame && (
                <div className="space-y-2">
                  <input value={shipName} onChange={(e) => setShipName(e.target.value)} className={cell} placeholder="Name / site name" />
                  <textarea value={shipAddress} onChange={(e) => setShipAddress(e.target.value)} rows={3} className={cell} placeholder="Ship-to address" />
                </div>
              )}
            </div>
          </section>
        )}

        {/* Lines */}
        <section>
          <div className="flex items-end justify-between">
            <div className={label}>Items billed</div>
            {locked && <div className="text-[11px] text-slate-500 mb-1">As confirmed on the sales order — cannot be changed here.</div>}
          </div>
          {alreadyInvoiced && (
            <div className="mb-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800">
              This sales order is already invoiced. Open that invoice from the sales order instead.
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-sm">
              <thead className="text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="text-left py-1.5 w-8">#</th>
                  <th className="text-left py-1.5">Description</th>
                  <th className="text-left py-1.5 w-24">HSN/SAC</th>
                  <th className="text-right py-1.5 w-20">Qty</th>
                  <th className="text-left py-1.5 w-20">Unit</th>
                  <th className="text-right py-1.5 w-28">Rate (₹)</th>
                  <th className="text-right py-1.5 w-32">Taxable (₹)</th>
                  {!locked && <th className="w-16" />}
                </tr>
              </thead>
              <tbody>
                {locked
                  ? lines.map((l, i) => (
                      <tr key={i} className="align-top border-t border-slate-100">
                        <td className="py-2 text-slate-400">{i + 1}</td>
                        <td className="py-2 pr-2 whitespace-pre-line">{l.description}</td>
                        <td className="py-2 pr-2 font-mono text-xs">{l.hsnSacCode || "—"}</td>
                        <td className="py-2 pr-2 text-right">{Number(l.quantity).toLocaleString("en-IN")}</td>
                        <td className="py-2 pr-2">{l.unit || "—"}</td>
                        <td className="py-2 pr-2 text-right">{inr(num(l.unitRate))}</td>
                        <td className="py-2 text-right font-semibold">{inr(calc.amounts[i] || 0)}</td>
                      </tr>
                    ))
                  : lines.map((l, i) => (
                  <tr key={i} className="align-top border-t border-slate-100">
                    <td className="py-2 pt-3.5 text-slate-400">{i + 1}</td>
                    <td className="py-2 pr-2">
                      <ItemDescription
                        value={l.description}
                        className={cell}
                        placeholder="What is being billed"
                        onChange={(v) => setLine(i, { description: v })}
                        onPick={(s) => setLine(i, { description: s.description, unit: s.unit, hsnSacCode: s.hsnSacCode, unitRate: String(s.unitRate) })}
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <input value={l.hsnSacCode} onChange={(e) => setLine(i, { hsnSacCode: e.target.value })} className={`${cell} font-mono`} placeholder="Optional" />
                    </td>
                    <td className="py-2 pr-2">
                      <input value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} inputMode="decimal" className={`${cell} text-right`} />
                    </td>
                    <td className="py-2 pr-2">
                      <input value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })} className={cell} placeholder="sq.ft" />
                    </td>
                    <td className="py-2 pr-2">
                      <input value={l.unitRate} onChange={(e) => setLine(i, { unitRate: e.target.value })} inputMode="decimal" className={`${cell} text-right`} />
                    </td>
                    <td className="py-2 pt-3.5 text-right font-semibold">{inr(calc.amounts[i] || 0)}</td>
                    <td className="py-2 pt-3 pl-2 text-right">
                      <button type="button" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="text-xs font-semibold text-rose-600 hover:text-rose-800">
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!locked && <button
            type="button"
            onClick={() => setLines((ls) => [...ls, { description: "", hsnSacCode: "", unit: "", quantity: "1", unitRate: "" }])}
            className="mt-2 px-3 py-2 rounded-lg border border-dashed border-slate-300 text-sm font-semibold text-slate-700 hover:border-amber-500 hover:text-amber-800"
          >
            Add item
          </button>}
        </section>

        {/* Totals */}
        <section className="flex flex-col md:flex-row justify-between gap-6">
          <div className="md:w-1/2 space-y-3">
            <div>
              <div className={label}>Terms &amp; conditions</div>
              {locked ? (
                <p className="whitespace-pre-line text-sm text-slate-700 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">{terms || "—"}</p>
              ) : (
                <textarea value={terms} onChange={(e) => setTerms(e.target.value)} rows={5} className={cell} />
              )}
            </div>
            <div className="text-xs text-slate-600">
              <span className="font-bold">In words:</span> {rupeesInWords(calc.grandTotal)}
            </div>
          </div>
          <dl className="w-full md:w-80 text-sm">
            <div className="flex justify-between py-1"><dt>Taxable value</dt><dd>₹{inr(calc.taxableValue)}</dd></div>
            {calc.inter ? (
              <div className="flex justify-between py-1"><dt>IGST @ {gstRate}%</dt><dd>₹{inr(calc.igstAmount)}</dd></div>
            ) : (
              <>
                <div className="flex justify-between py-1"><dt>CGST @ {gstRate / 2}%</dt><dd>₹{inr(calc.cgstAmount)}</dd></div>
                <div className="flex justify-between py-1"><dt>SGST @ {gstRate / 2}%</dt><dd>₹{inr(calc.sgstAmount)}</dd></div>
              </>
            )}
            {calc.roundOff !== 0 && <div className="flex justify-between py-1 text-slate-500"><dt>Round off</dt><dd>{calc.roundOff > 0 ? "+" : "−"}₹{inr(Math.abs(calc.roundOff))}</dd></div>}
            <div className="flex justify-between py-2 mt-1 border-t-2 border-slate-900 text-lg font-black"><dt>Total</dt><dd>₹{inr(calc.grandTotal)}</dd></div>
          </dl>
        </section>
      </div>

      {addClient !== null && (
        <ClientDialog
          initial={addClient}
          onClose={() => setAddClient(null)}
          onCreated={(c) => {
            setClients((cs) => [c, ...cs]);
            setClientId(c.id);
            setAddClient(null);
          }}
        />
      )}

      <div className="fixed bottom-0 inset-x-0 md:left-64 z-40 bg-white/95 border-t border-slate-200 backdrop-blur px-4 py-3">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm">
            Total <span className="font-black text-lg">₹{inr(calc.grandTotal)}</span>
            {error && <span className="ml-3 text-rose-700 font-semibold">{error}</span>}
          </div>
          <div className="flex gap-2">
            <Link href={invoiceId ? `/admin/invoices/${invoiceId}` : "/admin/invoices"} className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              Cancel
            </Link>
            <button type="button" onClick={save} disabled={saving || alreadyInvoiced} className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold disabled:opacity-50">
              {saving ? "Saving…" : mode === "edit" ? "Save changes" : "Issue tax invoice"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
