/**
 * One canonical form for phone numbers so the same person is never saved twice:
 * "63639 02388", "+91 63639-02388", "06363902388" -> "+916363902388".
 * (Same rule is used by migrations/002.)
 */
export function canonicalPhone(raw: string | null | undefined): string {
  const t = String(raw || "").trim();
  const d = t.replace(/\D/g, "");
  if (d.length === 10) return `+91${d}`;
  if (d.length === 12 && d.startsWith("91")) return `+${d}`;
  if (d.length === 11 && d.startsWith("0")) return `+91${d.slice(1)}`;
  return t.startsWith("+") ? `+${d}` : t;
}
