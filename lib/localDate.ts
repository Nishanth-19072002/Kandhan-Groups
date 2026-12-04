/** Today as YYYY-MM-DD in the user's own time zone (toISOString() is UTC — before 5:30 am in India it gives yesterday). */
export function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
