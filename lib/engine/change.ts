import type { BrandProcess, Cell, Cells, ChangeSet, Config, Employee, EntityChange, Issue } from "../types";
import { addDays, daysOfMonth, fmtDay, mondayOf, monthOf } from "../dates";
import { absence, coverTier, isAssigned, requiredStaff, settingsOf, shiftFor, TIER_LABEL } from "./demand";
import { generate } from "./generate";
import { validate } from "./validate";

/** Returns a config with the edits applied. Rows are matched by id. */
export function applyChanges(cfg: Config, changes: EntityChange[]): Config {
  const next = { ...cfg } as Record<string, { id: string }[]>;
  for (const c of changes) {
    const rest = next[c.table].filter((r) => r.id !== c.row.id);
    const at = next[c.table].findIndex((r) => r.id === c.row.id);
    if (c.op === "delete") next[c.table] = rest;
    else if (at < 0) next[c.table] = [...rest, c.row];
    else next[c.table] = next[c.table].map((r) => (r.id === c.row.id ? c.row : r));
  }
  return next as unknown as Config;
}

const bpsOf = (cfg: Config, ids: string[]) => ids.map((id) => cfg.brandProcesses.find((b) => b.id === id)).filter((b) => b !== undefined);
const loadOf = (bps: BrandProcess[]) => bps.reduce((s, b) => s + b.load, 0);

/** Fits these duties into one person's day, or says why not. */
function fit(cfg: Config, e: Employee, bps: BrandProcess[]): { shiftId: string } | { reason: string } {
  const max = settingsOf(cfg).maxLoad, l = loadOf(bps);
  if (l > max) return { reason: `load would reach ${l}%` };
  const shiftId = shiftFor(cfg, e, bps);
  return shiftId ? { shiftId } : { reason: "no single shift covers all the hours" };
}

/**
 * Carries an existing roster onto changed data without rescheduling anyone: new leave replaces work, closed work is
 * dropped, returning people pick up their own work again. The validator then shows exactly what the change broke.
 */
export function project(cfg: Config, month: string, cells: Cells): Cells {
  const out: Cells = {};
  for (const e of cfg.employees) {
    out[e.id] = {};
    for (const d of daysOfMonth(month)) {
      const away = absence(cfg, e, d), old = cells[e.id]?.[d];
      if (away) { out[e.id][d] = old?.status === "off" ? old : { status: away, shiftId: null, duties: [] }; continue; }
      const back = !old || old.status === "leave" || old.status === "comp" || old.status === "unavailable" || old.status === "na";
      const c: Cell = back ? { status: "work", shiftId: e.shiftId, duties: [] } : { ...old, duties: [...old.duties] };
      c.duties = c.duties.filter((id) => { const b = cfg.brandProcesses.find((x) => x.id === id); return b && requiredStaff(cfg, b, d) > 0 && coverTier(cfg, e, b, d) !== null; });
      if (c.status === "work") for (const b of cfg.brandProcesses) {
        if (c.duties.includes(b.id) || !isAssigned(cfg, e.id, b.id, d, "owner") || requiredStaff(cfg, b, d) === 0) continue;
        const f = fit(cfg, e, bpsOf(cfg, [...c.duties, b.id]));
        if ("shiftId" in f) { c.duties.push(b.id); c.shiftId = f.shiftId; }
      }
      out[e.id][d] = c;
    }
  }
  // Stand down people who were only covering for an owner who is back
  for (const d of daysOfMonth(month)) for (const b of cfg.brandProcesses) {
    const on = cfg.employees.filter((e) => out[e.id][d].duties.includes(b.id));
    let extra = on.length - requiredStaff(cfg, b, d);
    for (const e of on) if (extra > 0 && !isAssigned(cfg, e.id, b.id, d, "owner") && !out[e.id][d].pinned) {
      out[e.id][d].duties = out[e.id][d].duties.filter((x) => x !== b.id); extra--;
    }
  }
  return out;
}

export interface Patch { employeeId: string; date: string; cell: Cell }
export const patchCells = (cells: Cells, patches: Patch[]): Cells => {
  const out = { ...cells };
  for (const p of patches) out[p.employeeId] = { ...out[p.employeeId], [p.date]: p.cell };
  return out;
};

export interface Option { id: string; who: string; how: string; covers: string[]; cost: string; score: number; patches: Patch[] }
export interface Rejected { name: string; role: string; reason: string }
export interface GapGroup { date: string; brandId: string; bpIds: string[] }

/** Gap issues grouped by brand and day. A process short by two people appears twice. */
export function gapGroups(issues: Issue[]): GapGroup[] {
  const m = new Map<string, GapGroup>();
  for (const i of issues) if (i.brandProcessId && i.date && i.missing) {
    const k = `${i.date}|${i.brandId}`, g = m.get(k) ?? { date: i.date, brandId: i.brandId!, bpIds: [] };
    for (let n = 0; n < i.missing; n++) g.bpIds.push(i.brandProcessId);
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => a.date.localeCompare(b.date) || a.brandId.localeCompare(b.brandId));
}

const AWAY: Record<string, string> = { leave: "on leave", comp: "on an approved comp-off", unavailable: "not available on this weekday", na: "not employed on this date" };

/** Ranked ways to close a gap, without touching days before notBefore, and the reason every other trained person was ruled out. */
export function suggest(cfg: Config, month: string, cells: Cells, carry: Cells | null | undefined, gap: GapGroup, notBefore = ""): { options: Option[]; rejected: Rejected[] } {
  const { date } = gap, missing = [...new Set(gap.bpIds)];
  const count = (c: Cells) => validate(cfg, month, c, carry).filter((i) => i.severity === "mandatory").reduce((s, i) => s + (i.missing ?? 1), 0);
  const before = count(cells);
  const options: Option[] = [], rejected: Rejected[] = [];
  const procName = (id: string) => { const b = cfg.brandProcesses.find((x) => x.id === id)!; return cfg.processes.find((p) => p.id === b.processId)!.name; };
  const coverText = (ids: string[]) => ids.length === missing.length && missing.length > 1 ? `Covers ${ids.length === 2 ? "both" : `all ${ids.length}`} processes.` : `Covers ${ids.map(procName).join(" and ")}${ids.length < missing.length ? " only" : ""}.`;

  for (const e of cfg.employees) {
    const tiers = missing.map((id) => coverTier(cfg, e, cfg.brandProcesses.find((b) => b.id === id)!, date));
    const can = missing.filter((_, k) => tiers[k] !== null);
    const c = cells[e.id]?.[date];
    if (!can.length || !c) continue;
    const tier = Math.max(...tiers.filter((t) => t !== null)), role = TIER_LABEL[tier];
    const no = (reason: string) => rejected.push({ name: e.name, role, reason });
    if (AWAY[c.status]) { no(AWAY[c.status]); continue; }

    // The most missing work this person can add to their day, heaviest first
    let take: string[] = [], shiftId = c.shiftId, lastReason = "already covers this work";
    for (const id of [...can].sort((a, b) => loadOf(bpsOf(cfg, [b])) - loadOf(bpsOf(cfg, [a])))) {
      if (c.duties.includes(id)) continue;
      const f = fit(cfg, e, bpsOf(cfg, [...c.duties, ...take, id]));
      if ("reason" in f) lastReason = f.reason; else { take = [...take, id]; shiftId = f.shiftId; }
    }
    if (!take.length) { no(lastReason); continue; }
    take = missing.filter((id) => take.includes(id));
    const cell: Cell = { status: "work", shiftId, duties: [...c.duties, ...take], ...(c.pinned ? { pinned: true } : {}) };
    const base: Patch = { employeeId: e.id, date, cell };
    const add = (how: string, cost: string, extra: number, patches: Patch[]) => {
      const after = count(patchCells(cells, patches));
      if (after > before - take.length) return false;
      options.push({ id: `${e.id}|${patches.map((p) => p.date).join()}`, who: e.name, how, covers: take, cost: `${coverText(take)} ${cost}`, score: (missing.length - take.length) * 1000 + tier * 10 + extra, patches });
      return true;
    };

    if (c.status === "work") {
      const l = loadOf(bpsOf(cfg, cell.duties));
      if (!add(`${role}, already working`, `Brings their day to ${l}%.`, 0, [base])) no("would break another mandatory rule");
    } else if (c.status === "holiday") {
      if (!add(`${role}, called in on the holiday`, "Earns them a comp-off.", 25, [base])) no("would work too many days in a row");
    } else if (c.status === "off") {
      if (c.pinned) { no("weekly off was fixed by a manager"); continue; }
      // Move the off to another day in the same week, handing that day's work to someone already on duty
      let moved = false;
      const week = Array.from({ length: 7 }, (_, k) => addDays(mondayOf(date), k)).filter((d) => d !== date && monthOf(d) === month && d >= notBefore);
      const tries: { patches: Patch[]; note: string; extra: number }[] = [];
      for (const d2 of week) {
        const c2 = cells[e.id]?.[d2];
        if (!c2 || c2.pinned || (c2.status !== "work" && c2.status !== "holiday")) continue;
        const patches: Patch[] = [base, { employeeId: e.id, date: d2, cell: { status: "off", shiftId: null, duties: [] } }];
        let ok = true; const helpers = new Set<string>();
        for (const id of c2.duties) {
          const b = cfg.brandProcesses.find((x) => x.id === id)!;
          const now = patchCells(cells, patches);
          const on = cfg.employees.filter((h) => now[h.id]?.[d2]?.duties.includes(id)).length;
          if (on >= requiredStaff(cfg, b, d2)) continue;
          const helper = cfg.employees.flatMap((h) => {
            const hc = now[h.id]?.[d2], t = coverTier(cfg, h, b, d2);
            if (h.id === e.id || t === null || t > 5 || hc?.status !== "work" || hc.duties.includes(id)) return [];
            const f = fit(cfg, h, bpsOf(cfg, [...hc.duties, id]));
            return "shiftId" in f ? [{ h, hc, t, s: f.shiftId }] : [];
          }).sort((x, y) => x.t - y.t)[0];
          if (!helper) { ok = false; break; }
          helpers.add(helper.h.name);
          const i = patches.findIndex((p) => p.employeeId === helper.h.id && p.date === d2);
          if (i >= 0) patches.splice(i, 1);
          patches.push({ employeeId: helper.h.id, date: d2, cell: { ...helper.hc, shiftId: helper.s, duties: [...helper.hc.duties, id] } });
        }
        if (ok) tries.push({ patches, extra: 32 + helpers.size * 4, note: `Moves their weekly off from ${fmtDay(date)} to ${fmtDay(d2)}${helpers.size ? `, when ${[...helpers].join(" and ")} ${helpers.size > 1 ? "cover" : "covers"} for them` : ""}.` });
      }
      tries.sort((a, b) => a.extra - b.extra);
      for (const t of tries) if (add(`${role}, swapping their weekly off`, t.note, t.extra, t.patches)) { moved = true; break; }
      if (!moved) no("on weekly off, and moving it would leave another gap or too long a run");
    }
  }
  options.sort((a, b) => a.score - b.score || a.who.localeCompare(b.who));

  // Nobody can take everything: combine people who are already on duty
  if (missing.length > 1 && !options.some((o) => o.covers.length === missing.length)) {
    let left = [...missing], c = cells; const used: Option[] = [];
    for (const o of options.filter((x) => x.patches.length === 1)) {
      const want = o.covers.filter((id) => left.includes(id));
      if (!want.length || used.some((u) => u.who === o.who)) continue;
      const p = o.patches[0], prior = cells[p.employeeId][date].duties, duties = [...prior, ...want];
      const f = fit(cfg, cfg.employees.find((e) => e.id === p.employeeId)!, bpsOf(cfg, duties));
      if ("reason" in f) continue;
      const patch: Patch = { ...p, cell: { ...p.cell, shiftId: f.shiftId, duties } };
      c = patchCells(c, [patch]); used.push({ ...o, covers: want, patches: [patch] }); left = left.filter((id) => !want.includes(id));
    }
    if (!left.length && used.length > 1 && count(c) <= before - missing.length)
      options.unshift({ id: "split|" + used.map((u) => u.id).join("+"), who: used.map((u) => u.who).join(" + "), how: "Split between people", covers: missing, score: -1, patches: used.flatMap((u) => u.patches),
        cost: used.map((u) => `${u.who} takes ${u.covers.map(procName).join(" and ")}`).join("; ") + "." });
  }
  return { options, rejected };
}

/** Applies the best option to each gap in turn, then tries a wider re-plan only if gaps are left. */
export function autoFix(cfg: Config, month: string, cells: Cells, carry: Cells | null | undefined, notBefore = ""): { cells: Cells; log: string[]; replanned: boolean } {
  let now = cells; const log: string[] = [];
  const gapsIn = (c: Cells) => gapGroups(validate(cfg, month, c, carry));
  for (const g of gapsIn(cells)) {
    // A second pass picks up what a partial option left
    for (let pass = 0; pass < 2; pass++) {
      const open = gapsIn(now).find((x) => x.date === g.date && x.brandId === g.brandId);
      if (!open) break;
      const best = suggest(cfg, month, now, carry, open, notBefore).options[0];
      if (!best) break;
      now = patchCells(now, best.patches);
      log.push(`${fmtDay(g.date)}, ${cfg.brands.find((b) => b.id === g.brandId)?.name}: ${best.who}. ${best.cost}`);
    }
  }
  const left = gapsIn(now);
  if (left.length) {
    const from = mondayOf(left[0].date);
    const r = generate({ cfg, month, carry, base: now, freezeBefore: from > notBefore ? from : notBefore });
    const score = (c: Cells) => validate(cfg, month, c, carry).filter((i) => i.severity === "mandatory").reduce((s, i) => s + (i.missing ?? 1), 0);
    if (score(r.cells) < score(now)) return { cells: r.cells, log: [...log, "Moved some weekly offs in the affected weeks to close the remaining gaps."], replanned: true };
  }
  return { cells: now, log, replanned: false };
}

/** People whose day differs between two rosters. */
export function diffCells(a: Cells, b: Cells): { employeeId: string; date: string; from?: Cell; to?: Cell }[] {
  const out = [];
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) for (const d of new Set([...Object.keys(a[id] ?? {}), ...Object.keys(b[id] ?? {})])) {
    const x = a[id]?.[d], y = b[id]?.[d];
    if (x?.status !== y?.status || [...(x?.duties ?? [])].sort().join() !== [...(y?.duties ?? [])].sort().join()) out.push({ employeeId: id, date: d, from: x, to: y });
  }
  return out.sort((p, q) => p.date.localeCompare(q.date));
}

/** Early warning: relief needed against relief available, before anything is scheduled. */
export function reliefCheck(cfg: Config, month: string): { needed: number; available: number; relievers: number; soleOwners: number } {
  const days = daysOfMonth(month), weeks = [...new Set(days.map(mondayOf))].map((m) => days.filter((d) => mondayOf(d) === m));
  let needed = 0, available = 0, relievers = 0, soleOwners = 0;
  for (const e of cfg.employees) {
    const away = (d: string) => absence(cfg, e, d);
    if (e.role === "reliever") {
      relievers++;
      available += days.filter((d) => !away(d)).length - Math.round(days.length / 7);
      continue;
    }
    // Work nobody else on the brand is trained for falls to relief whenever this person is away
    const opens = (d: string) => cfg.brandProcesses.some((b) => requiredStaff(cfg, b, d) > 0 && isAssigned(cfg, e.id, b.id, d, "owner") &&
      !cfg.employees.some((o) => o.id !== e.id && (coverTier(cfg, o, b, d) ?? 9) <= 2));
    if (!days.some(opens)) continue;
    soleOwners++;
    needed += days.filter((d) => opens(d) && away(d)).length;
    needed += weeks.reduce((s, w) => s + (w.every(opens) ? w.length / 7 : 0), 0);
  }
  return { needed: Math.round(needed), available: Math.max(0, available), relievers, soleOwners };
}

/** Four ready-made changes, chosen from the roster on screen so they always show the case they describe. */
export function scenarios(cfg: Config, month: string, cells: Cells, carry?: Cells | null): ChangeSet[] {
  const days = daysOfMonth(month), out: ChangeSet[] = [];
  const mid = [...days.slice(10), ...days.slice(0, 10)];
  const leave = (employeeId: string, d: string, n: number): EntityChange => ({ table: "leaves", op: "upsert", row: { id: `l-demo-${n}-${employeeId}-${d}`, employeeId, startDate: d, endDate: d, status: "approved", reason: "Unplanned absence" } });
  const owners = (brandId: string) => [...new Set(cfg.assignments.filter((a) => a.kind === "owner" && cfg.brandProcesses.some((b) => b.id === a.brandProcessId && b.brandId === brandId)).map((a) => a.employeeId))];
  const name = (id: string) => cfg.employees.find((e) => e.id === id)!.name;
  const working = (id: string, d: string) => cells[id]?.[d]?.status === "work";
  const outcome = (changes: EntityChange[]) => { const c = applyChanges(cfg, changes); const p = project(c, month, cells); return { c, p, groups: gapGroups(validate(c, month, p, carry)) }; };

  const size = (id: string) => cfg.brandProcesses.filter((b) => b.brandId === id).length;
  const single = cfg.brands.filter((b) => b.calendar === "365" && owners(b.id).length === 1).sort((a, b) => size(b.id) - size(a.id))[0];
  if (single) {
    const o = owners(single.id)[0], open = mid.filter((x) => working(o, x));
    // Prefer a day when the pod's reliever is free, which is the usual answer to this case
    const d = open.find((x) => { const r = outcome([leave(o, x, 1)]); const g = r.groups.find((y) => y.date === x); return g && suggest(r.c, month, r.p, carry, g).options[0]?.how.startsWith("Pod reliever, already"); }) ?? open[0];
    if (d) out.push({ title: "The only owner is away", focusDate: d, detail: `${name(o)} handles everything for ${single.name}, which runs 365 days a year. They take ${fmtDay(d)} off.`, changes: [leave(o, d, 1)] });
  }
  for (const b of cfg.brands.filter((x) => owners(x.id).length === 3)) {
    const team = owners(b.id);
    const pick = team.flatMap((o) => mid.slice(0, 12).filter((d) => team.every((t) => working(t, d))).slice(0, 2).map((d) => ({ o, d, n: outcome([leave(o, d, 2)]).groups.flatMap((g) => g.bpIds).length }))).sort((x, y) => y.n - x.n)[0];
    if (pick?.n) { out.push({ title: "One of three colleagues is away", focusDate: pick.d, detail: `${name(pick.o)} is one of three people on ${b.name}. The app checks whether the other two can keep it covered on ${fmtDay(pick.d)}.`, changes: [leave(pick.o, pick.d, 2)] }); break; }
  }
  const closed = cfg.brands.find((b) => b.calendar === "NO_SUN_PH");
  if (closed) {
    const from = days[Math.min(14, days.length - 1)];
    out.push({ title: "A brand starts running every day", focusDate: from, detail: `${closed.name} is closed on Sundays and holidays. From ${fmtDay(from)} the client wants 365-day cover.`,
      changes: cfg.brandProcesses.filter((b) => b.brandId === closed.id).map((b) => ({ table: "coverageOverrides", op: "upsert", row: { id: `o-demo-${b.id}`, brandProcessId: b.id, startDate: from, endDate: null, calendar: "365", minStaff: null, note: "Client moved to 365-day cover" } })) });
  }
  // More absence than the team can absorb: some gaps have no valid fix and must reach the manager
  const relief = cfg.employees.filter((e) => e.role !== "member" && days.some((d) => cells[e.id]?.[d]?.status === "work"));
  const mon = mid.find((d) => mondayOf(d) === d && monthOf(addDays(d, 6)) === month);
  if (relief.length > 1 && mon) {
    const end = addDays(mon, 6);
    out.push({ title: "All relief is away for a week", focusDate: mon, detail: `Every reliever and pod lead is away from ${fmtDay(mon)} to ${fmtDay(end)}. The app covers what it can and tells you exactly what is left.`,
      changes: relief.map((r) => ({ table: "leaves", op: "upsert", row: { id: `l-demo-4-${r.id}`, employeeId: r.id, startDate: mon, endDate: end, status: "approved", reason: "Off-site" } })) });
  }
  return out;
}
