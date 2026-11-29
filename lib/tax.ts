/**
 * GST + money maths. All arithmetic is done in integer paise to avoid floating drift,
 * then converted back to rupees (2 decimals) for storage/display.
 */

export const DEFAULT_GST_RATE = 18;
export const DEFAULT_SAC_CODE = "9954"; // Construction services

const toPaise = (rupees: number) => Math.round((Number(rupees) || 0) * 100);
const toRupees = (paise: number) => paise / 100;

/** Round a rupee amount to exact paise. */
export const money = (rupees: number) => toRupees(toPaise(rupees));

/** First two digits of a GSTIN are the state code (e.g. 29 = Karnataka). */
export function gstinStateCode(gstin?: string | null): string | null {
  const g = (gstin || "").trim().toUpperCase();
  return /^\d{2}[A-Z0-9]{13}$/.test(g) ? g.slice(0, 2) : null;
}

export function isValidGstin(gstin?: string | null) {
  return gstinStateCode(gstin) !== null;
}

/**
 * Inter-state supply => IGST, otherwise CGST + SGST.
 * Decided by comparing the company and client GSTIN state codes. If either is unknown
 * we fall back to the explicit override (default: intra-state).
 */
export function resolveInterState(
  companyGstin?: string | null,
  clientGstin?: string | null,
  override?: boolean | null
): boolean {
  const a = gstinStateCode(companyGstin);
  const b = gstinStateCode(clientGstin);
  if (a && b) return a !== b;
  return Boolean(override);
}

export interface TaxBreakup {
  taxableValue: number;
  gstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
  roundOff: number;
  grandTotal: number; // rounded to the nearest rupee
}

export function computeTax(taxable: number, gstRate: number, interState: boolean): TaxBreakup {
  const taxableP = Math.max(0, toPaise(taxable));
  const rate = Number(gstRate) || 0;
  let cgstP = 0;
  let sgstP = 0;
  let igstP = 0;
  if (interState) {
    igstP = Math.round((taxableP * rate) / 100);
  } else {
    cgstP = Math.round((taxableP * rate) / 200);
    sgstP = cgstP;
  }
  const exactP = taxableP + cgstP + sgstP + igstP;
  const roundedP = Math.round(exactP / 100) * 100;
  return {
    taxableValue: toRupees(taxableP),
    gstRate: rate,
    cgstAmount: toRupees(cgstP),
    sgstAmount: toRupees(sgstP),
    igstAmount: toRupees(igstP),
    totalTax: toRupees(cgstP + sgstP + igstP),
    roundOff: toRupees(roundedP - exactP),
    grandTotal: toRupees(roundedP),
  };
}

export interface LineInput {
  category?: string | null;
  description: string;
  unit?: string | null;
  quantity: number;
  unitRate: number;
  costRate?: number | null;
  marginPercent?: number | null;
  hsnSacCode?: string | null;
}

export interface ComputedLine {
  itemOrder: number;
  category: string;
  description: string;
  unit: string;
  hsnSacCode: string;
  quantity: number;
  unitRate: number;
  costRate: number;
  marginPercent: number;
  amount: number;
}

/** Computes line amounts, internal cost/margin and GST for a quotation revision. */
export function computeQuote(
  items: LineInput[],
  opts: { discountAmount?: number; discountPercent?: number | null; gstRate?: number; interState?: boolean; defaultSac?: string }
) {
  let subtotalP = 0;
  let costP = 0;
  const lines: ComputedLine[] = items.map((it, idx) => {
    const qty = Number(it.quantity) || 0;
    const rate = Number(it.unitRate) || 0;
    const cost = Number(it.costRate) || 0;
    const amountP = Math.round(qty * rate * 100);
    subtotalP += amountP;
    costP += Math.round(qty * cost * 100);
    const margin =
      it.marginPercent !== undefined && it.marginPercent !== null
        ? Number(it.marginPercent)
        : cost > 0
          ? Math.round(((rate - cost) / cost) * 1000) / 10
          : 0;
    return {
      itemOrder: idx,
      category: it.category?.trim() || "Civil Works",
      description: it.description.trim(),
      unit: it.unit?.trim() || "sq.ft",
      hsnSacCode: it.hsnSacCode?.trim() || opts.defaultSac || DEFAULT_SAC_CODE,
      quantity: qty,
      unitRate: rate,
      costRate: cost,
      marginPercent: margin,
      amount: toRupees(amountP),
    };
  });

  const subtotal = toRupees(subtotalP);
  const totalCost = toRupees(costP);
  // Discount is normally a % of the subtotal; a fixed amount is still accepted
  const pct = Math.min(100, Math.max(0, Number(opts.discountPercent) || 0));
  const rawDiscount = pct > 0 ? (subtotal * pct) / 100 : opts.discountAmount || 0;
  const discountAmount = Math.min(subtotal, Math.max(0, money(rawDiscount)));
  const discountPercent = pct > 0 ? pct : subtotal > 0 ? Math.round((discountAmount / subtotal) * 10000) / 100 : 0;
  const tax = computeTax(subtotal - discountAmount, opts.gstRate ?? DEFAULT_GST_RATE, Boolean(opts.interState));
  // Margin is what is left after the discount the client gets
  const marginP = subtotalP - Math.round(discountAmount * 100) - costP;
  const totalMargin = toRupees(marginP);
  const overallMarginPercent = costP > 0 ? Math.round((marginP / costP) * 10000) / 100 : 0;

  return { lines, subtotal, totalCost, totalMargin, overallMarginPercent, discountAmount, discountPercent, ...tax };
}

export interface SetOffResult {
  payableCgst: number;
  payableSgst: number;
  payableIgst: number;
  totalPayable: number;
  carryForwardCgst: number;
  carryForwardSgst: number;
  carryForwardIgst: number;
  totalCarryForward: number;
}

/**
 * GST ITC set-off (Sec 49 / Rule 88A order):
 *  IGST credit -> IGST, then CGST, then SGST
 *  CGST credit -> CGST, then IGST (never SGST)
 *  SGST credit -> SGST, then IGST (never CGST)
 * Inputs are rupees; arithmetic in paise.
 */
export function gstSetOff(
  output: { cgst: number; sgst: number; igst: number },
  credit: { cgst: number; sgst: number; igst: number }
): SetOffResult {
  const P = (n: number) => Math.round((Number(n) || 0) * 100);
  let oC = P(output.cgst), oS = P(output.sgst), oI = P(output.igst);
  let cC = Math.max(0, P(credit.cgst)), cS = Math.max(0, P(credit.sgst)), cI = Math.max(0, P(credit.igst));
  // Negative output (e.g. downward adjustment) becomes extra credit on that head
  if (oC < 0) { cC -= oC; oC = 0; }
  if (oS < 0) { cS -= oS; oS = 0; }
  if (oI < 0) { cI -= oI; oI = 0; }

  const use = (need: number, have: number) => { const u = Math.min(need, have); return [need - u, have - u]; };
  [oI, cI] = use(oI, cI);
  [oC, cI] = use(oC, cI);
  [oS, cI] = use(oS, cI);
  [oC, cC] = use(oC, cC);
  [oI, cC] = use(oI, cC);
  [oS, cS] = use(oS, cS);
  [oI, cS] = use(oI, cS);

  const R = (p: number) => p / 100;
  return {
    payableCgst: R(oC), payableSgst: R(oS), payableIgst: R(oI), totalPayable: R(oC + oS + oI),
    carryForwardCgst: R(cC), carryForwardSgst: R(cS), carryForwardIgst: R(cI), totalCarryForward: R(cC + cS + cI),
  };
}
