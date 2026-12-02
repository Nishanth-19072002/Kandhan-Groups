/* eslint-disable @next/next/no-img-element */
import { inr, quoteLabel } from "@/lib/format";

export interface QuoteCompany {
  companyName?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  gstin?: string | null;
  pan?: string | null;
}
export interface QuoteClient {
  clientName: string;
  clientCode?: string | null;
  companyName?: string | null;
  clientPhone?: string | null;
  clientEmail?: string | null;
  gstin?: string | null;
  billingAddress?: string | null;
  siteAddress?: string | null;
}
export interface QuoteLine {
  description: string;
  unit: string;
  quantity: number;
  unitRate: number;
  amount: number;
  hsnSacCode?: string | null;
}
export interface QuoteTotals {
  subtotal: number;
  discountAmount: number;
  discountPercent?: number;
  gstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  grandTotal: number;
}
export interface QuoteBank {
  bankName?: string | null;
  accountHolderName?: string | null;
  accountNumber?: string | null;
  ifscCode?: string | null;
  branch?: string | null;
  upiId?: string | null;
}

/** Letterhead block: logo + company name + contact details. Shared by every printed document. */
export function Letterhead({ company }: { company: QuoteCompany | null | undefined }) {
  return (
    <div className="flex items-start gap-4">
      <img src="/logo.png" alt="" className="w-16 h-16 object-contain shrink-0" />
      <div className="min-w-0">
        <div className="text-2xl font-black tracking-tight text-slate-950 uppercase">{company?.companyName || "Kandhan Groups"}</div>
        {company?.address && <div className="text-xs text-slate-600 mt-0.5 whitespace-pre-line">{company.address}</div>}
        <div className="text-xs text-slate-600">
          {[company?.phone && `Phone: ${company.phone}`, company?.email && `Email: ${company.email}`].filter(Boolean).join("  ·  ")}
        </div>
        {(company?.gstin || company?.pan) && (
          <div className="text-xs font-semibold text-slate-800 mt-0.5">
            {[company?.gstin && `GSTIN: ${company.gstin}`, company?.pan && `PAN: ${company.pan}`].filter(Boolean).join("  ·  ")}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The client never sees a "discount" line: the agreed discount is built into each rate,
 * so rates × qty add up exactly to the taxable value (any paisa rounding goes on the last line).
 */
export function netOfDiscount(lines: QuoteLine[], totals: QuoteTotals): QuoteLine[] {
  if (!totals.discountAmount || totals.discountAmount <= 0 || !totals.subtotal) return lines;
  const factor = totals.discountPercent ? 1 - totals.discountPercent / 100 : (totals.subtotal - totals.discountAmount) / totals.subtotal;
  const target = Math.round((totals.subtotal - totals.discountAmount) * 100); // paise
  // 1) discounted amount per line, 2) paise rounding absorbed by the largest line,
  // 3) rate derived from the amount, so rate × qty matches what is printed
  const amountsP = lines.map((l) => Math.round(l.amount * factor * 100));
  const diff = target - amountsP.reduce((x, y) => x + y, 0);
  if (diff !== 0 && amountsP.length) {
    const biggest = amountsP.indexOf(Math.max(...amountsP));
    amountsP[biggest] += diff;
  }
  return lines.map((l, i) => ({
    ...l,
    amount: amountsP[i] / 100,
    unitRate: l.quantity ? Math.round((amountsP[i] / l.quantity)) / 100 : l.unitRate,
  }));
}

export function fmtDocDate(d?: string | null) {
  if (!d) return new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const iso = d.length <= 10 ? d : d.replace(" ", "T") + (d.includes("Z") ? "" : "Z");
  const dt = new Date(iso);
  return isNaN(dt.getTime()) ? d : dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

/** The quotation as the client sees it (printable). No internal cost/margin ever appears here. */
export default function QuoteDocument(props: {
  company: QuoteCompany | null | undefined;
  client: QuoteClient;
  quoteNumber: string;
  revision: number;
  date?: string | null;
  enquiryNumber?: string | null;
  lines: QuoteLine[];
  totals: QuoteTotals;
  scopeOfWork?: string | null;
  terms?: string | null;
  bank?: QuoteBank | null;
  /** Reuse for the Sales Order: its own title + number, plus reference lines (e.g. confirmed quote, client PO). */
  title?: string;
  numberLabel?: string;
  refs?: { label: string; value: React.ReactNode }[];
}) {
  const { company, client, totals, bank } = props;
  const taxable = Math.max(0, totals.subtotal - totals.discountAmount);
  const lines = netOfDiscount(props.lines, totals);
  const hasHsn = lines.some((l) => (l.hsnSacCode || "").trim());
  const roundOff = Math.round((totals.grandTotal - taxable - totals.cgstAmount - totals.sgstAmount - totals.igstAmount) * 100) / 100;

  return (
    <article className="bg-white text-slate-900 p-6 sm:p-10 text-sm print:p-0">
      {/* Letterhead */}
      <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-slate-900 pb-5">
        <Letterhead company={company} />
        <div className="sm:text-right shrink-0">
          <div className="text-lg font-black tracking-widest text-amber-700">{props.title || "QUOTATION"}</div>
          <div className="font-mono font-bold text-base">{props.numberLabel || quoteLabel(props.quoteNumber, props.revision)}</div>
          <div className="text-xs text-slate-600">Date: {fmtDocDate(props.date)}</div>
          {props.refs?.map((r) => (
            <div key={r.label} className="text-xs text-slate-600">
              {r.label}: <span className="font-mono font-semibold text-slate-800">{r.value}</span>
            </div>
          ))}
        </div>
      </header>

      {/* To (our details are already in the letterhead) */}
      <section className="py-5">
        <div>
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-1">To</div>
          <div className="font-bold">
            {client.companyName || client.clientName}
            {client.clientCode && <span className="ml-2 text-xs font-mono font-semibold text-slate-500">{client.clientCode}</span>}
          </div>
          {client.companyName && <div className="text-xs text-slate-700">Attn: {client.clientName}</div>}
          {client.billingAddress && <div className="text-xs text-slate-600 whitespace-pre-line">{client.billingAddress}</div>}
          {client.siteAddress && <div className="text-xs text-slate-600">Site: {client.siteAddress}</div>}
          <div className="text-xs text-slate-600">{[client.clientPhone, client.clientEmail].filter(Boolean).join("  ·  ")}</div>
          {client.gstin && <div className="text-xs text-slate-600">GSTIN: {client.gstin}</div>}
        </div>
      </section>


      {/* Items */}
      <table className="w-full text-sm border border-slate-300">
        <thead className="bg-slate-100 text-[11px] uppercase tracking-wider text-slate-700">
          <tr>
            <th className="border border-slate-300 px-2 py-2 w-10 text-center">#</th>
            <th className="border border-slate-300 px-2 py-2 text-left">Description</th>
            {hasHsn && <th className="border border-slate-300 px-2 py-2 w-20 text-center">HSN/SAC</th>}
            <th className="border border-slate-300 px-2 py-2 w-20 text-center">Unit</th>
            <th className="border border-slate-300 px-2 py-2 w-20 text-right">Qty</th>
            <th className="border border-slate-300 px-2 py-2 w-28 text-right">Rate (₹)</th>
            <th className="border border-slate-300 px-2 py-2 w-32 text-right">Amount (₹)</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className="align-top">
              <td className="border border-slate-300 px-2 py-2 text-center text-slate-500">{i + 1}</td>
              <td className="border border-slate-300 px-2 py-2 whitespace-pre-line">{l.description}</td>
              {hasHsn && <td className="border border-slate-300 px-2 py-2 text-center font-mono text-xs">{l.hsnSacCode || ""}</td>}
              <td className="border border-slate-300 px-2 py-2 text-center">{l.unit}</td>
              <td className="border border-slate-300 px-2 py-2 text-right">{Number(l.quantity).toLocaleString("en-IN")}</td>
              <td className="border border-slate-300 px-2 py-2 text-right">{inr(l.unitRate)}</td>
              <td className="border border-slate-300 px-2 py-2 text-right font-semibold">{inr(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totals */}
      <section className="flex justify-end mt-3">
        <dl className="w-full sm:w-80 text-sm">
          <div className="flex justify-between py-1"><dt>Subtotal</dt><dd>₹{inr(taxable)}</dd></div>
          <div className="flex justify-between py-1"><dt>GST {totals.gstRate}%</dt><dd>₹{inr(totals.cgstAmount + totals.sgstAmount + totals.igstAmount)}</dd></div>
          {roundOff !== 0 && <div className="flex justify-between py-1 text-slate-500"><dt>Round off</dt><dd>{roundOff > 0 ? "+" : "−"}₹{inr(Math.abs(roundOff))}</dd></div>}
          <div className="flex justify-between py-2 mt-1 border-t-2 border-slate-900 text-base font-black"><dt>Total</dt><dd>₹{inr(totals.grandTotal)}</dd></div>
        </dl>
      </section>

      {/* Terms + bank */}
      <section className="grid sm:grid-cols-2 gap-6 mt-6 pt-4 border-t border-slate-200 text-xs">
        <div>
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-1">Terms &amp; conditions</div>
          <p className="whitespace-pre-line text-slate-700">{props.terms || "—"}</p>
        </div>
        <div>
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-1">Bank details</div>
          {bank?.accountNumber ? (
            <div className="space-y-0.5 text-slate-700">
              <div>{bank.accountHolderName}</div>
              <div>{bank.bankName}{bank.branch ? `, ${bank.branch}` : ""}</div>
              <div>A/c No: <span className="font-mono font-semibold">{bank.accountNumber}</span></div>
              <div>IFSC: <span className="font-mono font-semibold">{bank.ifscCode}</span></div>
              {bank.upiId && <div>UPI: {bank.upiId}</div>}
            </div>
          ) : (
            <div className="text-slate-400">No bank account set — add one in Company Settings.</div>
          )}
        </div>
      </section>

      <footer className="mt-12 flex justify-end text-xs">
        <div className="text-center">
          <div className="h-12" />
          <div className="border-t border-slate-400 pt-1 font-semibold">For {company?.companyName || "Kandhan Groups"}</div>
          <div className="text-slate-500">Authorised signatory</div>
        </div>
      </footer>
    </article>
  );
}
