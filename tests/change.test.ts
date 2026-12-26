import { describe, expect, it } from "vitest";
import { applyChanges, autoFix, diffCells, gapGroups, patchCells, project, reliefCheck, scenarios, suggest } from "@/lib/engine/change";
import { mandatory, validate } from "@/lib/engine/validate";
import { sampleConfig, sampleRosters } from "@/lib/seed";

const M = "2027-01", cfg = sampleConfig(), [dec, jan] = sampleRosters(cfg);
const sc = scenarios(cfg, M, jan.cells, dec.cells);
const run = (i: number) => { const c = applyChanges(cfg, sc[i].changes), p = project(c, M, jan.cells), issues = mandatory(validate(c, M, p, dec.cells)); return { c, p, issues, groups: gapGroups(issues) }; };

describe("changes after publishing", () => {
  it("changes nothing when nothing changed", () => expect(diffCells(jan.cells, project(cfg, M, jan.cells))).toEqual([]));
  it("offers four scenarios", () => expect(sc.map((s) => s.title)).toEqual(["The only owner is away", "One of three colleagues is away", "A brand starts running every day", "All relief is away for a week"]));

  it("only owner away: all their work is flagged and the pod reliever is the first fix", () => {
    const { c, p, groups } = run(0);
    expect(groups).toHaveLength(1); expect(groups[0].bpIds).toHaveLength(3);
    const o = suggest(c, M, p, dec.cells, groups[0]).options[0];
    expect(o.how).toBe("Pod reliever, already working"); expect(o.covers).toHaveLength(3);
    expect(mandatory(validate(c, M, patchCells(p, o.patches), dec.cells))).toEqual([]);
  });
  it("one of three away: colleagues are checked first, and the day can still be covered", () => {
    const { c, p, groups } = run(1), s = suggest(c, M, p, dec.cells, groups[0]);
    expect([...s.options.map((o) => o.how), ...s.rejected.map((r) => r.role)].some((x) => x.startsWith("Brand colleague"))).toBe(true);
    expect(mandatory(validate(c, M, autoFix(c, M, p, dec.cells).cells, dec.cells))).toEqual([]);
  });
  it("brand moves to every day: gaps start on that date and earlier days are untouched", () => {
    const { c, p, groups } = run(2);
    expect(groups.length).toBeGreaterThan(0); expect(groups.every((g) => g.date >= sc[2].focusDate)).toBe(true);
    const fixed = autoFix(c, M, p, dec.cells, sc[2].focusDate).cells;
    expect(diffCells(jan.cells, fixed).every((d) => d.date >= sc[2].focusDate)).toBe(true);
    expect(mandatory(validate(c, M, fixed, dec.cells))).toEqual([]);
  });
  it("all relief away: what cannot be fixed stays open, with a reason for every trained person", () => {
    const { c, p, issues } = run(3), fixed = autoFix(c, M, p, dec.cells).cells, left = mandatory(validate(c, M, fixed, dec.cells));
    expect(left.length).toBeLessThan(issues.length); expect(left.length).toBeGreaterThan(0);
    expect(left.every((i) => i.missing)).toBe(true);
    for (const g of gapGroups(left)) { const s = suggest(c, M, fixed, dec.cells, g); expect(s.rejected.length).toBeGreaterThan(0); expect(s.rejected.every((r) => r.reason)).toBe(true); }
  });
  it("every suggested fix is valid when applied", () => {
    for (let i = 0; i < 3; i++) { const { c, p, issues, groups } = run(i); const before = issues.reduce((n, x) => n + (x.missing ?? 1), 0);
      for (const g of groups) for (const o of suggest(c, M, p, dec.cells, g).options) {
        const after = mandatory(validate(c, M, patchCells(p, o.patches), dec.cells));
        expect(after.reduce((n, x) => n + (x.missing ?? 1), 0), o.who).toBeLessThanOrEqual(before - o.covers.length);
      } }
  });
  it("cancelled leave gives people their own work back", () => {
    const { c, p } = run(0), fixed = autoFix(c, M, p, dec.cells).cells;
    expect(diffCells(jan.cells, project(cfg, M, fixed))).toEqual([]);
  });
  it("relief check sees a shortage when relievers leave", () => {
    expect(reliefCheck(cfg, M).available).toBeGreaterThan(reliefCheck(cfg, M).needed);
    const none = { ...cfg, employees: cfg.employees.filter((e) => e.role !== "reliever") };
    expect(reliefCheck(none, M).available).toBe(0);
  });
});
