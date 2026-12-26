import type { BrandProcess, Calendar, Config, Employee, Settings } from "../types";
import { inRange, weekday } from "../dates";

/** Row order affects tie-breaks, so every config is put in id order. Equal data then gives equal rosters on any storage. */
export const inIdOrder = (cfg: Config): Config =>
  Object.fromEntries(Object.entries(cfg).map(([k, rows]) => [k, [...(rows as { id: string }[])].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))])) as unknown as Config;

export const settingsOf = (cfg: Config): Settings => cfg.settings[0];

export function isHoliday(cfg: Config, date: string, brandId?: string): boolean {
  return cfg.holidays.some((h) => h.date === date && (h.brandId === null || h.brandId === brandId));
}
export const holidayName = (cfg: Config, date: string) => cfg.holidays.find((h) => h.date === date && h.brandId === null)?.name;

export function calendarOpen(calendar: Calendar, date: string, holiday: boolean): boolean {
  if (calendar === "365") return true;
  if (holiday) return false;
  return calendar === "NO_PH" || weekday(date) !== 0;
}

// Configs are never mutated, only replaced, so answers can be remembered per config object.
const memo = new WeakMap<Config, Map<string, unknown>>();
function remember<T>(cfg: Config, key: string, make: () => T): T {
  let m = memo.get(cfg);
  if (!m) memo.set(cfg, (m = new Map()));
  if (!m.has(key)) m.set(key, make());
  return m.get(key) as T;
}

/** Minimum staff a brand-process needs on a date. 0 = closed. Override beats process, process beats brand. */
export const requiredStaff = (cfg: Config, bp: BrandProcess, date: string): number => remember(cfg, `r|${bp.id}|${date}`, () => findRequired(cfg, bp, date));
function findRequired(cfg: Config, bp: BrandProcess, date: string): number {
  const brand = cfg.brands.find((b) => b.id === bp.brandId);
  if (!brand || !inRange(date, bp.startDate, bp.endDate)) return 0;
  const o = cfg.coverageOverrides.filter((x) => x.brandProcessId === bp.id && inRange(date, x.startDate, x.endDate))
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || (a.id < b.id ? -1 : 1)).at(-1); // the newest rule wins
  const calendar = o?.calendar ?? bp.calendar ?? brand.calendar;
  if (!calendarOpen(calendar, date, isHoliday(cfg, date, brand.id))) return 0;
  return o?.minStaff ?? bp.weekdayMin[String(weekday(date))] ?? bp.minStaff;
}

export const isEmployed = (e: Employee, date: string) => inRange(date, e.startDate, e.endDate);

/** Why a person cannot work at all on a date, before weekly offs are considered. */
export type Absence = "na" | "leave" | "comp" | "unavailable" | null;
export const absence = (cfg: Config, e: Employee, date: string): Absence => remember(cfg, `a|${e.id}|${date}`, () => findAbsence(cfg, e, date));
function findAbsence(cfg: Config, e: Employee, date: string): Absence {
  if (!isEmployed(e, date)) return "na";
  if (cfg.leaves.some((l) => l.employeeId === e.id && l.status === "approved" && inRange(date, l.startDate, l.endDate))) return "leave";
  if (cfg.compOffs.some((c) => c.employeeId === e.id && c.usedOn === date)) return "comp";
  if (e.unavailableWeekdays.includes(weekday(date))) return "unavailable";
  return null;
}

export function isAssigned(cfg: Config, employeeId: string, bpId: string, date: string, kind?: "owner" | "backup") {
  return cfg.assignments.some(
    (a) => a.employeeId === employeeId && a.brandProcessId === bpId && (!kind || a.kind === kind) && inRange(date, a.startDate, a.endDate),
  );
}

export const TIER_LABEL = ["Owner", "Named backup", "Brand colleague", "Pod reliever", "Reliever from another pod", "Trained colleague", "Pod lead"];

/** Order in which people are asked to cover. null = not allowed to cover this work. */
export const coverTier = (cfg: Config, e: Employee, bp: BrandProcess, date: string): number | null => remember(cfg, `t|${e.id}|${bp.id}|${date}`, () => findTier(cfg, e, bp, date));
function findTier(cfg: Config, e: Employee, bp: BrandProcess, date: string): number | null {
  if (isAssigned(cfg, e.id, bp.id, date, "owner")) return 0;
  if (isAssigned(cfg, e.id, bp.id, date, "backup")) return 1;
  if (!e.skills.includes(bp.processId)) return null;
  const pod = cfg.brands.find((b) => b.id === bp.brandId)?.podId;
  if (e.role === "lead") return settingsOf(cfg).leadsCanCover ? 6 : null;
  if (e.role === "reliever") return e.podId === pod ? 3 : 4;
  const sameBrand = cfg.assignments.some(
    (a) => a.employeeId === e.id && a.kind === "owner" && inRange(date, a.startDate, a.endDate) &&
      cfg.brandProcesses.find((x) => x.id === a.brandProcessId)?.brandId === bp.brandId,
  );
  return sameBrand ? 2 : 5;
}

/** A shift whose hours contain every duty, preferring the person's usual shift. */
export function shiftFor(cfg: Config, e: Employee, bps: BrandProcess[]): string | null {
  const ok = (s: { start: string; end: string }) => bps.every((b) => s.start <= b.windowStart && s.end >= b.windowEnd);
  const usual = cfg.shifts.find((s) => s.id === e.shiftId);
  if (usual && ok(usual)) return usual.id;
  return cfg.shifts.find(ok)?.id ?? null;
}
