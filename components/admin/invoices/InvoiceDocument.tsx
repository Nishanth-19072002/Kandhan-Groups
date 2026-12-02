/* eslint-disable @next/next/no-img-element */
import { inr } from "@/lib/format";
import { rupeesInWords } from "@/lib/amountInWords";
import { stateFromGstin } from "@/lib/gstStates";
import { fmtDocDate, Letterhead, type QuoteBank, type QuoteCompany } from "@/components/admin/quotes/QuoteDocument";

export interface InvoiceDocLine {
  description: string;
  hsnSacCode?: string | null;
  unit?: string | null;
  quantity: number;
  unitRate: number;
  amount: number;
}

export interface InvoiceDocData {
  invoiceType: string; // TAX_INVOICE | PROFORMA | …
  invoiceNumber: string;
  invoiceDate: string;
  status?: string | null; // ACTIVE | CANCELLED
  gstRate: number;
  taxableValue: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalInvoiceAmount: number;
  clientPoNumber?: string | null;
  buyerTin?: string | null;
  shipToSame?: boolean | null;
  shipToName?: string | null;
  shipToAddress?: string | null;
  termsAndConditions?: string | null;
  company: (QuoteCompany & { defaultSacCode?: string | null }) | null;
  client: {
    name: string;
    clientCode?: string | null;
    companyName?: string | null;
    phone?: string | null;
    email?: string | null;
    gstin?: string | null;
    billingAddress?: string | null;
    siteAddress?: string | null;
  } | null;
  order: { orderNumber: string; confirmedOn?: string | null; clientPoReference?: string | null; quoteLabel?: string | null; enquiryNumber?: string | null } | null;
  bank: QuoteBank | null;
  lines: InvoiceDocLine[];
}

const cellB = "border border-slate-300 px-2 py-1.5";

/** Standard GST tax invoice / proforma layout (A4). */
export default function InvoiceDocument({ d }: { d: InvoiceDocData }) {
  const proforma = d.invoiceType === "PROFORMA";
  const cancelled = d.status === "CANCELLED";
  const inter = d.igstAmount > 0;
  const companyState = stateFromGstin(d.company?.gstin);
  const buyerState = stateFromGstin(d.client?.gstin);
  const placeOfSupply = buyerState || companyState;
  const totalTax = d.cgstAmount + d.sgstAmount + d.igstAmount;
  const roundOff = Math.round((d.totalInvoiceAmount - d.taxableValue - totalTax) * 100) / 100;
  const half = d.gstRate / 2;


  return (
    <article className="relative bg-white text-slate-900 p-6 sm:p-10 text-[13px] leading-snug print:p-0">
      {cancelled && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="rotate-[-24deg] text-7xl font-black tracking-widest text-rose-500/20 border-8 border-rose-500/20 px-8 py-2 rounded-xl">CANCELLED</span>
        </div>
      )}

      {/* Seller */}
      <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
        <Letterhead company={d.company} />
        <div className="sm:text-right shrink-0">
          <div className="text-lg font-black tracking-widest text-amber-700">{proforma ? "PROFORMA INVOICE" : "TAX INVOICE"}</div>
          {!proforma && <div className="text-[11px] text-slate-500">Original for recipient</div>}
        </div>
      </header>

      {/* Invoice details */}
      <section className="grid grid-cols-2 sm:grid-cols-3 border border-slate-300 border-t-0 text-[12px] kg-keep">
        {[
          [proforma ? "Proforma no." : "Invoice no.", <span key="n" className="font-mono font-bold">{d.invoiceNumber}</span>],
          [proforma ? "Proforma date" : "Invoice date", fmtDocDate(d.invoiceDate)],
          ["Place of supply", placeOfSupply ? `${placeOfSupply.name} (${placeOfSupply.code})` : "—"],
          ["Client PO no.", d.clientPoNumber || d.order?.clientPoReference || "—"],
          ["Sales order", d.order ? `${d.order.orderNumber}${d.order.confirmedOn ? ` dt. ${fmtDocDate(d.order.confirmedOn)}` : ""}` : "—"],
          ["Quotation ref.", d.order?.quoteLabel || "—"],
        ].map(([k, v], i) => (
          <div key={i} className="border-t border-r border-slate-300 px-2.5 py-1.5 sm:[&:nth-child(3n)]:border-r-0">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">{k}</div>
            <div className="font-semibold">{v}</div>
          </div>
        ))}
      </section>

      {/* Bill to / Ship to */}
      <section className="grid sm:grid-cols-2 gap-4 py-4 kg-keep">
        <div className="border border-slate-300 rounded-md p-3">
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-1">Bill to</div>
          <div className="font-bold">
            {d.client?.companyName || d.client?.name}
            {d.client?.clientCode && <span className="ml-2 text-xs font-mono text-slate-500">{d.client.clientCode}</span>}
          </div>
          {d.client?.companyName && <div className="text-xs">Contact: {d.client.name}</div>}
          {d.client?.billingAddress && <div className="text-xs text-slate-700 whitespace-pre-line">{d.client.billingAddress}</div>}
          {d.client?.phone && <div className="text-xs text-slate-700">Phone: {d.client.phone}</div>}
          {d.client?.email && <div className="text-xs text-slate-700">Email: {d.client.email}</div>}
          <div className="text-xs font-semibold mt-0.5">GSTIN: {d.client?.gstin || "Unregistered"}</div>
          {d.buyerTin && <div className="text-xs font-semibold">TIN: {d.buyerTin}</div>}
          {buyerState && <div className="text-xs text-slate-600">State: {buyerState.name} ({buyerState.code})</div>}
        </div>
        <div className="border border-slate-300 rounded-md p-3">
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-1">Ship to</div>
          {d.shipToSame === false ? (
            <>
              <div className="font-bold">{d.shipToName || d.client?.companyName || d.client?.name}</div>
              {d.shipToAddress && <div className="text-xs text-slate-700 whitespace-pre-line">{d.shipToAddress}</div>}
            </>
          ) : (
            <>
              <div className="font-bold">{d.client?.companyName || d.client?.name}</div>
              {d.client?.companyName && <div className="text-xs">Contact: {d.client.name}</div>}
              {d.client?.billingAddress && <div className="text-xs text-slate-700 whitespace-pre-line">{d.client.billingAddress}</div>}
              {d.client?.phone && <div className="text-xs text-slate-700">Phone: {d.client.phone}</div>}
              {d.client?.email && <div className="text-xs text-slate-700">Email: {d.client.email}</div>}
              <div className="text-xs font-semibold mt-0.5">GSTIN: {d.client?.gstin || "Unregistered"}</div>
              {buyerState && <div className="text-xs text-slate-600">State: {buyerState.name} ({buyerState.code})</div>}
            </>
          )}
        </div>
      </section>

      {/* Items */}
      <table className="w-full border-collapse text-[12px]">
        <thead className="bg-slate-100 text-[10px] uppercase tracking-wider text-slate-700">
          <tr>
            <th className={`${cellB} w-8 text-center`}>#</th>
            <th className={`${cellB} text-left`}>Description of service</th>
            <th className={`${cellB} w-20 text-center`}>HSN/SAC</th>
            <th className={`${cellB} w-16 text-right`}>Qty</th>
            <th className={`${cellB} w-16 text-center`}>Unit</th>
            <th className={`${cellB} w-24 text-right`}>Rate (₹)</th>
            <th className={`${cellB} w-28 text-right`}>Taxable (₹)</th>
          </tr>
        </thead>
        <tbody>
          {d.lines.map((l, i) => (
            <tr key={i} className="align-top">
              <td className={`${cellB} text-center text-slate-500`}>{i + 1}</td>
              <td className={`${cellB} whitespace-pre-line`}>{l.description}</td>
              <td className={`${cellB} text-center font-mono`}>{l.hsnSacCode || "—"}</td>
              <td className={`${cellB} text-right`}>{Number(l.quantity).toLocaleString("en-IN")}</td>
              <td className={`${cellB} text-center`}>{l.unit || "—"}</td>
              <td className={`${cellB} text-right`}>{inr(l.unitRate)}</td>
              <td className={`${cellB} text-right font-semibold`}>{inr(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totals + words */}
      <section className="grid sm:grid-cols-[1fr_auto] gap-4 mt-3 kg-keep">
        <div className="text-xs">
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Amount in words</div>
          <div className="font-semibold mt-0.5">{rupeesInWords(d.totalInvoiceAmount)}</div>
        </div>
        <dl className="w-full sm:w-72">
          <div className="flex justify-between py-0.5"><dt>Taxable value</dt><dd>₹{inr(d.taxableValue)}</dd></div>
          {inter ? (
            <div className="flex justify-between py-0.5"><dt>IGST @ {d.gstRate}%</dt><dd>₹{inr(d.igstAmount)}</dd></div>
          ) : (
            <>
              <div className="flex justify-between py-0.5"><dt>CGST @ {half}%</dt><dd>₹{inr(d.cgstAmount)}</dd></div>
              <div className="flex justify-between py-0.5"><dt>SGST @ {half}%</dt><dd>₹{inr(d.sgstAmount)}</dd></div>
            </>
          )}
          {roundOff !== 0 && <div className="flex justify-between py-0.5 text-slate-500"><dt>Round off</dt><dd>{roundOff > 0 ? "+" : "−"}₹{inr(Math.abs(roundOff))}</dd></div>}
          <div className="flex justify-between py-1.5 mt-1 border-t-2 border-slate-900 text-base font-black"><dt>{proforma ? "Amount requested" : "Invoice total"}</dt><dd>₹{inr(d.totalInvoiceAmount)}</dd></div>
        </dl>
      </section>


      {/* Terms */}
      <section className="mt-5 pt-3 border-t border-slate-200 text-xs kg-keep">
        <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-1">Terms &amp; conditions</div>
        <p className="whitespace-pre-line text-slate-700">{d.termsAndConditions || "—"}</p>
      </section>

      {/* Bank + declaration */}
      <section className="grid sm:grid-cols-2 gap-5 mt-5 pt-3 border-t border-slate-200 text-xs kg-keep">
        <div>
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-1">Bank details for payment</div>
          {d.bank?.accountNumber ? (
            <div className="space-y-0.5 text-slate-800">
              <div>{d.bank.accountHolderName}</div>
              <div>{d.bank.bankName}{d.bank.branch ? `, ${d.bank.branch}` : ""}</div>
              <div>A/c No: <span className="font-mono font-semibold">{d.bank.accountNumber}</span></div>
              <div>IFSC: <span className="font-mono font-semibold">{d.bank.ifscCode}</span></div>
              {d.bank.upiId && <div>UPI: {d.bank.upiId}</div>}
            </div>
          ) : (
            <div className="text-slate-400">Add a bank account in Company Settings.</div>
          )}
        </div>
        <div>
          <p className="text-[11px] text-slate-600">
            {proforma
              ? "This is a proforma invoice requesting payment. It is not a tax invoice; a GST tax invoice will be issued on receipt of payment."
              : "Declaration: We declare that this invoice shows the actual price of the services described and that all particulars are true and correct."}
          </p>
        </div>
      </section>

      <footer className="mt-10 flex justify-between items-end text-xs">
        <div className="text-slate-500">{proforma ? "" : "Subject to the jurisdiction of our registered office."}</div>
        <div className="text-center">
          <div className="h-12" />
          <div className="border-t border-slate-400 pt-1 font-semibold">For {d.company?.companyName || "Kandhan Groups"}</div>
          <div className="text-slate-500">Authorised signatory</div>
        </div>
      </footer>
    </article>
  );
}
