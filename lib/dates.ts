// Dates are "YYYY-MM-DD" strings. All arithmetic is in UTC, so time zones never shift a day.
const DAY = 86_400_000;
export const toMs = (d: string) => Date.parse(d + "T00:00:00Z");
export const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => fromMs(toMs(d) + n * DAY);
export const diffDays = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY);
/** 0 = Sunday … 6 = Saturday */
export const weekday = (d: string) => new Date(toMs(d)).getUTCDay();
export const monthOf = (d: string) => d.slice(0, 7);
export function daysOfMonth(month: string): string[] {
  const out: string[] = [];
  for (let d = month + "-01"; monthOf(d) === month; d = addDays(d, 1)) out.push(d);
  return out;
}
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
/** Monday of the Monday–Sunday week holding d. */
export const mondayOf = (d: string) => addDays(d, -((weekday(d) + 6) % 7));
export const inRange = (d: string, start: string | null, end: string | null) => (!start || d >= start) && (!end || d <= end);
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const fmtDay = (d: string) => `${WEEKDAYS[weekday(d)].slice(0, 3)} ${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
export const fmtMonth = (m: string) =>
  new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
