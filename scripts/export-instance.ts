// Writes scheduling problems as JSON for scripts/compare_optimal.py. Usage: npx tsx scripts/export-instance.ts out.json
import { writeFileSync } from "node:fs";
import { sampleConfig } from "../lib/seed";
import { generate } from "../lib/engine/generate";
import { absence, coverTier, requiredStaff } from "../lib/engine/demand";
import { daysOfMonth, mondayOf } from "../lib/dates";
import { mandatory, validate } from "../lib/engine/validate";
import type { Config } from "../lib/types";

const cases: unknown[] = [];
for (const month of ["2027-01", "2027-02"]) for (const relievers of [0, 1, 2, 3, 4]) {
  const s = sampleConfig();
  const drop = new Set(s.employees.filter((e) => e.role === "reliever").slice(relievers).map((e) => e.id));
  const cfg: Config = { ...s, employees: s.employees.filter((e) => !drop.has(e.id)), settings: [{ ...s.settings[0], leadsCanCover: false }] };
  const days = daysOfMonth(month), t = performance.now(), r = generate({ cfg, month }), ms = Math.round(performance.now() - t);
  const issues = mandatory(validate(cfg, month, r.cells));
  cases.push({
    month, relievers, engineGaps: issues.reduce((n, i) => n + (i.missing ?? 0), 0), engineRuleBreaks: issues.filter((i) => !i.missing).length, engineMs: ms, maxRun: cfg.settings[0].maxRun,
    load: cfg.brandProcesses.map((b) => b.load), need: days.map((d) => cfg.brandProcesses.map((b) => requiredStaff(cfg, b, d))),
    shifts: cfg.shifts.map((x) => cfg.brandProcesses.map((b) => x.start <= b.windowStart && x.end >= b.windowEnd)),
    week: days.map(mondayOf), away: cfg.employees.map((e) => days.map((d) => !!absence(cfg, e, d))),
    can: cfg.employees.map((e) => cfg.brandProcesses.map((b) => coverTier(cfg, e, b, days[0]) !== null)),
  });
}
writeFileSync(process.argv[2], JSON.stringify(cases));
