/** ₹ amount with exact paise, Indian digit grouping: 1234567.8 -> "12,34,567.80" */
export function inr(n: number | null | undefined): string {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** KG/Q/26-27/001 for the original; KG/Q/26-27/001-R1, -R2 … for revisions. */
export function quoteLabel(quoteNumber: string, revision: number | null | undefined): string {
  return revision && revision > 0 ? `${quoteNumber}-R${revision}` : quoteNumber;
}
