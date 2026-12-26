import type { Cells, Config, Issue } from "../types";
import { addDays, daysOfMonth, fmtDay, inRange, mondayOf, WEEKDAYS, weekday } from "../dates";
import { absence, requiredStaff, settingsOf } from "./demand";

/*
 * Checks a finished roster against every rule. It never looks at how the roster was made and shares no
 * scheduling code with the generator, so a generator bug shows up here instead of being published.
 */
export function validate(cfg: Config, month: string, cells: Cells, carry?: Cells | null): Issue[] {
  const out: Issue[] = [];
  const set = settingsOf(cfg), days = daysOfMonth(month);
  const brand = new Map(cfg.brands.map((b) => [b.id, b])), proc = new Map(cfg.processes.map((p) => [p.id, p]));
  const bpOf = new Map(cfg.brandProcesses.map((b) => [b.id, b]));
  const label = (id: string) => { const b = bpOf.get(id); return b ? `${brand.get(b.brandId)?.name ?? "?"} ${proc.get(b.processId)?.name ?? "?"}` : "removed work"; };
  const why: Record<string, string> = { off: "on weekly off", leave: "on leave", comp: "on comp-off", holiday: "on public holiday", unavailable: "not available", na: "not employed", work: "working but not on this" };

  // Coverage
  for (const date of days) {
    const on = new Map<string, string[]>();
    for (const e of cfg.employees) for (const id of cells[e.id]?.[date]?.duties ?? []) if (cells[e.id][date].status === "work") on.set(id, [...(on.get(id) ?? []), e.id]);
    for (const b of cfg.brandProcesses) {
      const need = requiredStaff(cfg, b, date), have = on.get(b.id)?.length ?? 0;
      if (have >= need) continue;
      const owners = cfg.assignments.filter((a) => a.brandProcessId === b.id && a.kind === "owner" && inRange(date, a.startDate, a.endDate));
      const cause = owners.length
        ? owners.filter((a) => !on.get(b.id)?.includes(a.employeeId)).map((a) => `${cfg.employees.find((e) => e.id === a.employeeId)?.name} is ${why[cells[a.employeeId]?.[date]?.status ?? "na"]}`).join("; ")
        : "nobody is assigned to it";
      out.push({
        key: `gap|${b.id}|${date}`, type: have ? "UNDERSTAFFED" : "COVERAGE_GAP", severity: "mandatory", date, brandId: b.brandId, brandProcessId: b.id, missing: need - have,
        message: have ? `${label(b.id)} has ${have} of ${need} people${cause ? `: ${cause}` : ""}.` : `${label(b.id)} has no cover: ${cause}.`,
      });
    }
  }

  // People
  for (const e of cfg.employees) {
    const row = cells[e.id] ?? {};
    const at = (d: string) => row[d] ?? carry?.[e.id]?.[d];
    const push = (type: Issue["type"], severity: Issue["severity"], date: string, message: string, extra: Partial<Issue> = {}) =>
      out.push({ key: `${type}|${e.id}|${date}${extra.brandProcessId ? "|" + extra.brandProcessId : ""}`, type, severity, date, employeeId: e.id, message, ...extra });

    let run = 0;
    for (let d = addDays(days[0], -1); carry?.[e.id]?.[d]?.status === "work"; d = addDays(d, -1)) run++;
    for (const d of days) {
      const c = row[d];
      if (!c) { run = 0; continue; }
      const away = absence(cfg, e, d);
      if (c.status === "work" && away) push("WORKING_WHILE_AWAY", "mandatory", d, `${e.name} is rostered to work but is ${why[away]}.`);
      if (c.status !== "work" && c.duties.length) push("DUTY_ON_DAY_OFF", "mandatory", d, `${e.name} has work assigned on a day marked ${why[c.status].replace(/^on /, "")}.`);
      if (c.status === "work") {
        run++;
        if (run > set.maxRun) push("RUN_TOO_LONG", "mandatory", d, `${e.name} is on day ${run} in a row; the limit is ${set.maxRun}.`);
        else if (run === set.targetRun + 1) push("LONG_RUN", "preference", d, `${e.name} works more than ${set.targetRun} days in a row.`);
        const duty = c.duties.map((id) => bpOf.get(id)).filter((b) => b !== undefined);
        for (const b of duty) {
          const allowed = cfg.assignments.some((a) => a.employeeId === e.id && a.brandProcessId === b.id && inRange(d, a.startDate, a.endDate)) || e.skills.includes(b.processId);
          if (!allowed) push("NOT_TRAINED", "mandatory", d, `${e.name} is covering ${label(b.id)} without being assigned or trained.`, { brandProcessId: b.id, brandId: b.brandId });
        }
        const load = duty.reduce((s, b) => s + b.load, 0);
        if (load > set.maxLoad) push("OVERLOAD", "mandatory", d, `${e.name} has overlapping work totalling ${load}% of a day; the limit is ${set.maxLoad}%.`);
        const shift = cfg.shifts.find((s) => s.id === c.shiftId);
        const outside = duty.filter((b) => !shift || b.windowStart < shift.start || b.windowEnd > shift.end);
        if (outside.length) push("SHIFT_CLASH", "mandatory", d, `${e.name}'s ${shift ? `${shift.name} shift (${shift.start}–${shift.end})` : "day has no shift that"} does not fit ${outside.map((b) => `${label(b.id)} (${b.windowStart}–${b.windowEnd})`).join(", ")}.`);
      } else run = 0;
      if (c.status === "off" && e.preferredOff !== null && weekday(d) !== e.preferredOff)
        push("PREFERENCE_MISSED", "preference", d, `${e.name} is off on ${WEEKDAYS[weekday(d)]}; they prefer ${WEEKDAYS[e.preferredOff]}.`);
    }

    // One weekly off in every full Monday–Sunday week that ends in this month
    for (const sun of days.filter((d) => weekday(d) === 0)) {
      const week = Array.from({ length: 7 }, (_, k) => at(addDays(mondayOf(sun), k)));
      if (week.some((c) => !c)) continue;
      const s = week.map((c) => c!.status);
      if (s.includes("work") && !s.includes("off") && !s.includes("unavailable")) push("NO_WEEKLY_OFF", "mandatory", sun, `${e.name} has no weekly off in the week ending ${fmtDay(sun)}.`);
    }
  }

  // Setup problems that will cause gaps
  for (const b of cfg.brandProcesses) {
    const openDay = days.find((d) => requiredStaff(cfg, b, d) > 0);
    if (openDay && !cfg.assignments.some((a) => a.brandProcessId === b.id && a.kind === "owner" && inRange(days.at(-1)!, a.startDate, a.endDate)))
      out.push({ key: `NO_OWNER|${b.id}`, type: "NO_OWNER", severity: "warning", brandId: b.brandId, brandProcessId: b.id, message: `${label(b.id)} has no owner at the end of the month. Assign one in Setup.` });
  }
  for (const e of cfg.employees) {
    const own = new Set(cfg.assignments.filter((a) => a.employeeId === e.id && a.kind === "owner" && inRange(days[0], a.startDate, a.endDate)).map((a) => a.brandProcessId));
    const load = [...own].reduce((s, id) => s + (bpOf.get(id)?.load ?? 0), 0);
    if (load > set.maxLoad) out.push({ key: `OWNER_OVERLOAD|${e.id}`, type: "OWNER_OVERLOAD", severity: "warning", employeeId: e.id, message: `${e.name} owns work totalling ${load}% of a day. Some of it will always need another person.` });
  }
  return out;
}

export const mandatory = (issues: Issue[]) => issues.filter((i) => i.severity === "mandatory");
