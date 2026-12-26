import type { BrandProcess, Cells, Config, Employee } from "@/lib/types";
import { daysOfMonth } from "@/lib/dates";

export const emp = (id: string, o: Partial<Employee> = {}): Employee => ({ id, name: id, podId: "p", role: "member", preferredOff: null, unavailableWeekdays: [], skills: ["cs"], shiftId: "day", startDate: null, endDate: null, ...o });
export const work = (id: string, brandId: string, o: Partial<BrandProcess> = {}): BrandProcess => ({ id, brandId, processId: "cs", calendar: null, minStaff: 1, weekdayMin: {}, windowStart: "10:00", windowEnd: "18:00", load: 60, startDate: null, endDate: null, ...o });
/** One brand open daily, one owner. */
export function tiny(o: Partial<Config> = {}): Config {
  return {
    pods: [{ id: "p", name: "Pod", leadId: null }], processes: [{ id: "cs", name: "Support", short: "CS" }, { id: "ndr", name: "NDR", short: "NDR" }],
    employees: [emp("ann")], brands: [{ id: "b", name: "Brand", podId: "p", calendar: "365" }], brandProcesses: [work("b-cs", "b")],
    assignments: [{ id: "a", employeeId: "ann", brandProcessId: "b-cs", kind: "owner", startDate: null, endDate: null }],
    shifts: [{ id: "day", name: "Day", start: "10:00", end: "19:00" }, { id: "late", name: "Late", start: "12:00", end: "21:00" }],
    holidays: [{ id: "h", date: "2027-01-26", name: "Republic Day", brandId: null }], coverageOverrides: [], leaves: [], compOffs: [],
    settings: [{ id: "default", targetRun: 6, maxRun: 9, maxLoad: 100, compOffDays: 60, leadsCanCover: true }], ...o,
  };
}
/** Everyone works every day on the given duties. */
export const flat = (cfg: Config, month: string, duties: Record<string, string[]>): Cells =>
  Object.fromEntries(cfg.employees.map((e) => [e.id, Object.fromEntries(daysOfMonth(month).map((d) => [d, { status: "work" as const, shiftId: "day", duties: duties[e.id] ?? [] }]))]));

export function randomConfig(seed: number): Config {
  let s = seed * 7919 + 13;
  const rnd = (n: number) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return Math.floor((s / 4294967296) * n); };
  const procs = ["cs", "ndr"], cals = ["365", "NO_PH", "NO_SUN_PH"] as const;
  const c = tiny({ employees: [], brands: [], brandProcesses: [], assignments: [] });
  for (let i = 0, n = 4 + rnd(8); i < n; i++) c.employees.push(emp("e" + i, {
    role: rnd(5) === 0 ? "reliever" : rnd(8) === 0 ? "lead" : "member", preferredOff: rnd(8) === 7 ? null : rnd(7), skills: procs.filter(() => rnd(3) > 0),
    unavailableWeekdays: rnd(8) === 0 ? [rnd(7)] : [], startDate: rnd(10) === 0 ? "2027-01-11" : null, endDate: rnd(12) === 0 ? "2027-01-20" : null,
  }));
  for (let i = 0, n = 2 + rnd(7); i < n; i++) {
    c.brands.push({ id: "b" + i, name: "Brand " + i, podId: "p", calendar: cals[rnd(3)] });
    for (const p of procs.slice(0, 1 + rnd(2))) {
      c.brandProcesses.push(work(`b${i}-${p}`, "b" + i, { processId: p, load: 20 + rnd(60), calendar: rnd(5) === 0 ? cals[rnd(3)] : null, weekdayMin: rnd(6) === 0 ? { "1": 2 } : {}, ...(rnd(5) === 0 ? { windowStart: "13:00", windowEnd: "20:00" } : {}) }));
      if (rnd(12)) c.assignments.push({ id: `a${i}${p}`, employeeId: "e" + rnd(c.employees.length), brandProcessId: `b${i}-${p}`, kind: "owner", startDate: null, endDate: null });
    }
  }
  for (let i = 0, n = rnd(5); i < n; i++) { const d = 1 + rnd(27); c.leaves.push({ id: "l" + i, employeeId: "e" + rnd(c.employees.length), startDate: `2027-01-${String(d).padStart(2, "0")}`, endDate: `2027-01-${String(d + rnd(5)).padStart(2, "0")}`, status: "approved", reason: "" }); }
  return c;
}
