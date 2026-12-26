import type { Cell, Cells, Config, DayStatus } from "../types";
import { addDays, daysOfMonth, mondayOf, weekday } from "../dates";
import { absence, coverTier, isEmployed, isHoliday, requiredStaff, settingsOf, shiftFor } from "./demand";

/*
 * Roster generator.
 *   1. Work out demand        2. Lock fixed days (leave, comp-offs, pinned cells, frozen days)
 *   3. Place weekly offs      4. Assign cover for each day
 *   5. Repair: try moving offs, keep a change only if the whole roster scores better
 * The search uses a seeded random generator and a fixed number of steps, so equal inputs give equal rosters.
 */
export interface GenerateInput {
  cfg: Config; month: string;
  /** Previous month's cells, for working runs and weeks that cross the month boundary. */
  carry?: Cells | null;
  /** Existing roster to stay close to. */
  base?: Cells | null;
  /** Days before this date are copied from base unchanged. */
  freezeBefore?: string;
  steps?: number;
}
export interface GenerateResult { cells: Cells; gaps: number; penalty: number }

// Cost scale. Each level is large enough that no realistic total of a lower level can outweigh it.
const COST_RULE = 1e9, COST_GAP = 1e6;
const COST_CHANGE = 30, COST_LONG_RUN = 25, COST_PREF = 10, COST_EXTRA_OFF = 60, COST_TRAIL = 40, COST_SUNDAY = 2, COST_OFF_ON_HOLIDAY = 15;
const TIER_COST = [0, 1, 1, 2, 5, 8, 40];

export function generate(input: GenerateInput): GenerateResult {
  const { cfg, month, carry, base, freezeBefore } = input;
  const set = settingsOf(cfg);
  const days = daysOfMonth(month), D = days.length;
  const emps = cfg.employees.filter((e) => days.some((d) => isEmployed(e, d))), P = emps.length;
  const bps = cfg.brandProcesses, B = bps.length;
  const bpIdx = new Map(bps.map((b, i) => [b.id, i]));
  const holiday = days.map((d) => isHoliday(cfg, d));

  // 1. Demand, and who may cover what
  const need = days.map((d) => bps.map((b) => requiredStaff(cfg, b, d)));
  const tier = days.map((d) => bps.map((b) => emps.map((e) => coverTier(cfg, e, b, d) ?? -1)));
  const load = bps.map((b) => b.load);
  const windows = cfg.shifts.map((s) => bps.map((b) => s.start <= b.windowStart && s.end >= b.windowEnd));

  // 2. Fixed days
  type Lock = Exclude<DayStatus, "work" | "holiday"> | null;
  const lock: Lock[][] = emps.map((e) => days.map((d) => absence(cfg, e, d)));
  const mustWork = emps.map(() => new Array<boolean>(D).fill(false));
  const kept: (Cell | null)[][] = emps.map(() => new Array(D).fill(null));
  emps.forEach((e, p) => days.forEach((d, i) => {
    const c = base?.[e.id]?.[d];
    if (!c || lock[p][i]) return;
    const frozen = !!freezeBefore && d < freezeBefore;
    if (!c.pinned && !frozen) return;
    if (c.status === "off") lock[p][i] = "off";
    else if (c.status === "work" || c.status === "holiday") { mustWork[p][i] = true; kept[p][i] = c; }
  }));

  // Weeks run Monday to Sunday and are clipped to the month
  const weekStart = [...new Set(days.map(mondayOf))];
  const weeks = weekStart.map((m) => days.flatMap((d, i) => (mondayOf(d) === m ? [i] : [])));
  const weekOf = days.map((d) => weekStart.indexOf(mondayOf(d)));
  const W = weeks.length;
  const carryCell = (p: number, d: string) => carry?.[emps[p].id]?.[d];
  /** "need": an off must be placed. "may": optional. "fixed": already settled. */
  const offRule = emps.map((_, p) => weeks.map((ds, w) => {
    if (ds.some((i) => lock[p][i] === "off" || lock[p][i] === "unavailable")) return "fixed";
    if (!ds.some((i) => !lock[p][i] && !mustWork[p][i])) return "fixed";
    if (ds.length === 7) return "need";
    if (w === 0) {
      const before = Array.from({ length: 7 - ds.length }, (_, k) => carryCell(p, addDays(weekStart[0], k)));
      if (before.every((c) => !c)) return "may";
      return before.some((c) => c?.status === "off" || c?.status === "unavailable") ? "may" : "need";
    }
    return "may";
  }));

  const off = emps.map(() => new Array<number>(W).fill(-1));
  const isOff = (p: number, i: number) => off[p][weekOf[i]] === i;
  const works = (p: number, i: number) => !lock[p][i] && !isOff(p, i);

  const owned = emps.map((_, p) => days.map((_, i) => bps.reduce((n, _b, b) => n + (need[i][b] > 0 && tier[i][b][p] === 0 ? 1 : 0), 0)));
  const ownsAnything = emps.map((_, p) => owned[p].some((n) => n > 0));
  const sundayPeople = emps.map((_, p) => p).filter((p) => ownsAnything[p] && days.some((d, i) => weekday(d) === 0 && owned[p][i] > 0));

  // 4. Cover for one day. Depends only on who is working that day, so a moved off re-solves just two days.
  const pLoad = new Float64Array(P);
  type DayResult = { duties: number[][]; gaps: number; cost: number };
  /** A quick pass first. Only if work is left open, retry with other orders and with brands split between people. */
  function solveDay(i: number, retries = 2, budget = 40): DayResult {
    let best = coverDay(i, 0, budget);
    for (let v = 1; v <= retries && best.gaps; v++) { const r = coverDay(i, v, budget); if (r.cost < best.cost) best = r; }
    return best;
  }
  function coverDay(i: number, variant: number, budget: number): DayResult {
    // Variants shuffle the order of work with a fixed hash, so results stay repeatable
    const jitter = (b: number) => variant < 2 ? 0 : (Math.imul(b + 1, 2654435761 + variant * 40503) >>> 16) % 60;
    pLoad.fill(0);
    const duties: number[][] = emps.map(() => []);
    const count = new Array<number>(B).fill(0);
    const fits = (p: number, add: number[]) => {
      let l = pLoad[p];
      for (const b of add) { l += load[b]; if (duties[p].includes(b)) return false; }
      if (l > set.maxLoad) return false;
      return windows.some((win) => duties[p].every((b) => win[b]) && add.every((b) => win[b]));
    };
    const give = (p: number, b: number) => { duties[p].push(b); pLoad[p] += load[b]; count[b]++; };
    const drop = (p: number, b: number) => { duties[p].splice(duties[p].indexOf(b), 1); pLoad[p] -= load[b]; count[b]--; };

    for (let p = 0; p < P; p++) for (const id of kept[p][i]?.duties ?? []) {
      const b = bpIdx.get(id);
      if (b !== undefined && need[i][b] > 0 && !duties[p].includes(b)) give(p, b);
    }
    for (let b = 0; b < B; b++) if (need[i][b] > 0) for (let p = 0; p < P; p++)
      if (tier[i][b][p] === 0 && works(p, i) && fits(p, [b])) give(p, b);

    let cost = 0;
    const choose = (add: number[], maxTier: number) => {
      let best = -1, score = Infinity;
      for (let p = 0; p < P; p++) {
        if (!works(p, i)) continue;
        let t = 0;
        for (const b of add) { const x = tier[i][b][p]; if (x < 0) { t = 99; break; } t = Math.max(t, x); }
        if (t > maxTier || !fits(p, add)) continue;
        const s = (variant < 2 ? TIER_COST[t] * 1000 : 0) + (variant % 2 ? -1 : 1) * pLoad[p] + ((p + i) % P) / P;
        if (s < score) { score = s; best = p; }
      }
      return best;
    };
    // Brands with the most missing work go first; one person for the whole brand if possible.
    const byBrand = new Map<string, number[]>();
    for (let b = 0; b < B; b++) for (let k = count[b]; k < need[i][b]; k++) byBrand.set(bps[b].brandId, [...(byBrand.get(bps[b].brandId) ?? []), b]);
    const groups = [...byBrand.values()].sort((x, y) => y.reduce((s, b) => s + load[b], 0) - x.reduce((s, b) => s + load[b], 0));
    const open: number[] = [];
    // Variant 0 keeps a brand with one person where it can. Later variants pack single pieces of work, heaviest first.
    const queue = variant === 0 ? groups : groups.flat().sort((x, y) => load[y] + jitter(y) - load[x] - jitter(x)).map((b) => [b]);
    for (const g of queue) {
      const uniq = [...new Set(g)];
      const one = variant === 0 && uniq.length === g.length ? choose(g, 5) : -1;
      if (one >= 0) { g.forEach((b) => give(one, b)); continue; }
      for (const b of [...g].sort((x, y) => load[y] - load[x])) {
        const p = choose([b], 6);
        if (p >= 0) give(p, b); else open.push(b);
      }
    }
    // Still open: free someone by handing one of their duties to another person, up to three hand-overs deep
    const place = (b: number, depth: number, barred: Set<number>): boolean => {
      const q = choose([b], 6);
      if (q >= 0 && !barred.has(q)) { give(q, b); return true; }
      if (!depth || budget <= 0) return false;
      for (let p = 0; p < P; p++) {
        if (barred.has(p) || tier[i][b][p] < 0 || !works(p, i) || duties[p].includes(b)) continue;
        for (const x of [...duties[p]]) {
          if (budget-- <= 0) return false;
          if (kept[p][i]?.duties.includes(bps[x].id)) continue;
          drop(p, x);
          if (fits(p, [b])) {
            give(p, b); barred.add(p);
            if (place(x, depth - 1, barred)) return true;
            barred.delete(p); drop(p, b);
          }
          give(p, x);
        }
      }
      return false;
    };
    let gaps = 0;
    for (const b of open) if (!place(b, variant ? 3 : 1, new Set())) gaps++;
    for (let p = 0; p < P; p++) for (const b of duties[p]) cost += TIER_COST[Math.max(0, tier[i][b][p])];
    return { duties, gaps, cost: cost + gaps * COST_GAP };
  }

  // Working-run lengths, continued from last month
  const carryRun = emps.map((_, p) => { let n = 0; for (let d = addDays(days[0], -1); carryCell(p, d)?.status === "work"; d = addDays(d, -1)) n++; return n; });
  function personCost(p: number): number {
    let c = 0, run = carryRun[p];
    for (let i = 0; i < D; i++) {
      // A public holiday counts as working here: anyone may still be called in on it
      if (works(p, i)) {
        run++;
        if (run > set.maxRun) c += COST_RULE; else if (run > set.targetRun) c += COST_LONG_RUN;
      } else run = 0;
    }
    for (let w = 0; w < W; w++) {
      const i = off[p][w];
      if (i < 0) { if (offRule[p][w] === "need") c += COST_RULE; continue; }
      if (offRule[p][w] === "may" && w === 0) c += COST_EXTRA_OFF;
      if (base) { if (base[emps[p].id]?.[days[i]]?.status !== "off") c += COST_CHANGE; }
      const pref = emps[p].preferredOff;
      if (pref !== null && weekday(days[i]) !== pref) c += COST_PREF;
      // Someone who would have had the holiday anyway should not lose their weekly off to it
      if (holiday[i] && owned[p][i] === 0) c += COST_OFF_ON_HOLIDAY;
      // An off on a day this person's brands are closed costs the team nothing
      if (owned[p][i] > 0 && weeks[w].some((k) => owned[p][k] === 0 && !lock[p][k] && !holiday[k])) c += 200;
    }
    return c;
  }
  function globalCost(): number {
    // Share Sunday offs among people whose brands run on Sundays
    let c = 0;
    if (sundayPeople.length) {
      const n = sundayPeople.map((p) => weeks.reduce((s, _, w) => s + (off[p][w] >= 0 && weekday(days[off[p][w]]) === 0 ? 1 : 0), 0));
      const mean = n.reduce((a, b) => a + b, 0) / n.length;
      c += COST_SUNDAY * n.reduce((a, b) => a + (b - mean) ** 2, 0);
    }
    // A short last week: enough people must take their off now, or next month starts short
    const last = weeks[W - 1];
    if (last.length < 7) {
      const people = emps.map((_, p) => p).filter((p) => offRule[p][W - 1] === "may");
      const later = people.filter((p) => off[p][W - 1] < 0).length;
      c += COST_TRAIL * Math.abs(later - Math.round((people.length * (7 - last.length)) / 7));
    }
    return c;
  }

  // 3. First placement: hardest people first, on their closed day, else the least-used weekday near their preference
  const hard = emps.map((e, p) => (e.role === "lead" ? 0 : e.role === "reliever" ? 2 : 1 + owned[p].filter((n) => n > 0).length));
  const order = emps.map((_, p) => p).sort((a, b) => hard[b] - hard[a] || a - b);
  const used = new Array<number>(D).fill(0);
  for (const p of order) {
    let bestWd = 0, best = Infinity;
    for (let wd = 0; wd < 7; wd++) {
      let s = emps[p].preferredOff === wd ? -0.6 : 0;
      weeks.forEach((ds, w) => { if (offRule[p][w] === "need") { const i = ds.find((k) => weekday(days[k]) === wd); if (i !== undefined) s += owned[p][i] || emps[p].role === "reliever" ? 1 + used[i] : 0; } });
      if (s < best) { best = s; bestWd = wd; }
    }
    weeks.forEach((ds, w) => {
      if (offRule[p][w] === "fixed") return;
      const free = ds.filter((k) => !lock[p][k] && !mustWork[p][k]);
      const old = base ? free.find((k) => base[emps[p].id]?.[days[k]]?.status === "off") : undefined;
      const i = old ?? free.find((k) => weekday(days[k]) === bestWd);
      off[p][w] = i ?? (offRule[p][w] === "need" ? free[0] : -1);
      if (off[p][w] >= 0 && owned[p][off[p][w]]) used[off[p][w]]++;
    });
  }

  // 5. Repair and improve
  let dayRes = days.map((_, i) => solveDay(i));
  const pc = emps.map((_, p) => personCost(p));
  let total = dayRes.reduce((s, r) => s + r.cost, 0) + pc.reduce((a, b) => a + b, 0) + globalCost();
  let state = 0x2f6e2b1;
  const rnd = (n: number) => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return Math.floor((state / 4294967296) * n); };
  const steps = input.steps ?? 9000;
  const tryMove = (moves: [number, number, number][]) => {
    // moves: [person, week, new day or -1]
    const undo = moves.map(([p, w]) => [p, w, off[p][w]] as const);
    const touched = new Set<number>(), people = new Set<number>();
    for (const [p, w, i] of moves) {
      if (offRule[p][w] === "fixed") continue;
      if (i < 0 && offRule[p][w] === "need") continue;
      if (i >= 0 && (lock[p][i] || mustWork[p][i])) continue;
      if (off[p][w] === i) continue;
      if (off[p][w] >= 0) touched.add(off[p][w]);
      if (i >= 0) touched.add(i);
      off[p][w] = i; people.add(p);
    }
    if (!people.size) return;
    const keepPc = [...people].map((p) => [p, pc[p]] as const);
    for (const p of people) pc[p] = personCost(p);
    const fresh = new Map([...touched].map((i) => [i, solveDay(i)] as const));
    const t = dayRes.reduce((s, r, i) => s + (fresh.get(i) ?? r).cost, 0) + pc.reduce((a, b) => a + b, 0) + globalCost();
    if (t <= total) { total = t; for (const [i, r] of fresh) dayRes[i] = r; }
    else { for (const [p, w, i] of undo) off[p][w] = i; for (const [p, c] of keepPc) pc[p] = c; }
  };
  const dayIn = (w: number, wd: number) => weeks[w].find((i) => weekday(days[i]) === wd) ?? -1;
  for (let s = 0; s < steps && P; s++) {
    const gapDays = dayRes.flatMap((r, i) => (r.gaps ? [i] : []));
    let p = rnd(P), w = rnd(W);
    if (gapDays.length && rnd(3)) {
      // Aim at a day with a gap: bring back someone who is off
      const i = gapDays[rnd(gapDays.length)], away = emps.map((_, q) => q).filter((q) => isOff(q, i));
      w = weekOf[i]; if (away.length) p = away[rnd(away.length)];
    }
    const wd = rnd(7), kind = rnd(5);
    if (kind === 0) tryMove(weeks.map((_, k) => [p, k, dayIn(k, wd)]));
    else if (kind === 1) tryMove(weeks.flatMap((_, k) => (k >= w ? [[p, k, dayIn(k, wd)] as [number, number, number]] : [])));
    else if (kind === 2) tryMove([[p, w, weeks[w][rnd(weeks[w].length)]]]);
    else if (kind === 3) tryMove([[p, w, -1]]);
    else {
      const q = rnd(P); if (q === p) continue;
      const all = rnd(2) === 0;
      tryMove(weeks.flatMap((_, k) => {
        if (!all && k !== w) return [];
        const a = off[p][k], b = off[q][k];
        return a < 0 || b < 0 ? [] : [[p, k, b] as [number, number, number], [q, k, a] as [number, number, number]];
      }));
    }
  }

  // Write the cells
  dayRes = days.map((_, i) => solveDay(i, 40, 1500));
  const cells: Cells = {};
  emps.forEach((e, p) => {
    cells[e.id] = {};
    days.forEach((d, i) => {
      const old = base?.[e.id]?.[d];
      if (old && freezeBefore && d < freezeBefore && !absence(cfg, e, d)) { cells[e.id][d] = structuredClone(old); return; }
      const status: DayStatus = lock[p][i] ?? (isOff(p, i) ? "off" : "work");
      const ids = status === "work" ? dayRes[i].duties[p].map((b) => bps[b].id) : [];
      const pinned = old?.pinned ? { pinned: true } : {};
      if (status === "work" && holiday[i] && !ids.length && !old?.pinned) cells[e.id][d] = { status: "holiday", shiftId: null, duties: [] };
      else cells[e.id][d] = { status, shiftId: status === "work" ? (old?.pinned ? old.shiftId : shiftFor(cfg, e, ids.map((id) => bps[bpIdx.get(id)!]))) : null, duties: ids, ...pinned };
    });
  });
  const gaps = dayRes.reduce((s, r) => s + r.gaps, 0);
  return { cells, gaps, penalty: Math.round(total - gaps * COST_GAP) };
}
