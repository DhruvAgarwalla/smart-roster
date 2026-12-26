import { describe, expect, it } from "vitest";
import { generate } from "@/lib/engine/generate";
import { mandatory, validate } from "@/lib/engine/validate";
import { sampleConfig, sampleRosters } from "@/lib/seed";
import { shiftMonth } from "@/lib/dates";
import { gapGroups, suggest } from "@/lib/engine/change";
import type { Cells } from "@/lib/types";
import { emp, flat, randomConfig, tiny, work } from "./helpers";

const gaps = (issues: ReturnType<typeof validate>) => issues.reduce((n, i) => n + (i.missing ?? 0), 0);

describe("sample team", () => {
  const cfg = sampleConfig();
  it("matches the staffing pattern in the brief", () => {
    const owners = (b: string) => new Set(cfg.assignments.filter((a) => cfg.brandProcesses.find((x) => x.id === a.brandProcessId)!.brandId === b).map((a) => a.employeeId)).size;
    const n = cfg.brands.map((b) => owners(b.id));
    expect(cfg.employees.length).toBeGreaterThanOrEqual(30);
    expect(n.filter((x) => x === 1).length / n.length).toBe(0.8);
    expect(n.filter((x) => x !== 1).every((x) => x === 2 || x === 3)).toBe(true);
  });
  it("has six months in a row with no broken rule and no gap", () => {
    let carry: Cells | null = null;
    for (let k = 0, m = "2026-12"; k < 6; k++, m = shiftMonth(m, 1)) {
      const r = generate({ cfg, month: m, carry });
      expect(mandatory(validate(cfg, m, r.cells, carry)), m).toEqual([]);
      carry = r.cells;
    }
  });
  it("gives the same roster twice", () => expect(generate({ cfg, month: "2027-02" })).toEqual(generate({ cfg, month: "2027-02" })));
  it("keeps days before the freeze date and pinned cells", () => {
    const jan = sampleRosters(cfg)[1].cells, id = "e-karan-mehta";
    const base = structuredClone(jan); base[id]["2027-01-28"] = { status: "off", shiftId: null, duties: [], pinned: true };
    const r = generate({ cfg, month: "2027-01", base, freezeBefore: "2027-01-18" }).cells;
    for (const e of cfg.employees) for (const d of Object.keys(jan[e.id])) if (d < "2027-01-18") expect(r[e.id][d]).toEqual(base[e.id][d]);
    expect(r[id]["2027-01-28"].status).toBe("off");
  });
});

describe("when cover is impossible", () => {
  it("leaves the gap open and explains it, instead of cancelling the weekly off", () => {
    const cfg = tiny({ employees: [emp("ann"), emp("raj", { skills: ["ndr"] })] }), r = generate({ cfg, month: "2027-01" });
    const bad = mandatory(validate(cfg, "2027-01", r.cells));
    expect(bad.length).toBeGreaterThanOrEqual(4);
    expect(bad.every((i) => i.type === "COVERAGE_GAP")).toBe(true);
    const s = suggest(cfg, "2027-01", r.cells, null, gapGroups(bad)[0]);
    expect(s.options).toEqual([]); expect(s.rejected[0].name).toBe("ann");
  });
});

describe("200 random teams", () => {
  it("never break a rule other than coverage, and never hide a gap", () => {
    for (let s = 1; s <= 200; s++) {
      const cfg = randomConfig(s), r = generate({ cfg, month: "2027-01", steps: 700 }), bad = mandatory(validate(cfg, "2027-01", r.cells));
      expect(bad.filter((i) => !i.missing).map((i) => i.message), `team ${s}`).toEqual([]);
      expect(gaps(bad), `team ${s}`).toBe(r.gaps);
    }
  });
});

describe("month edges", () => {
  it("counts a run carried over from last month", () => {
    const cfg = tiny({ employees: [emp("ann"), emp("rel", { role: "reliever" })] });
    const dec = flat(cfg, "2026-12", { ann: ["b-cs"] });
    dec.ann["2026-12-26"] = dec.rel["2026-12-29"] = { status: "off", shiftId: null, duties: [] };
    const r = generate({ cfg, month: "2027-01", carry: dec });
    expect(mandatory(validate(cfg, "2027-01", r.cells, dec))).toEqual([]);
    // Six days worked since 26 December and no off yet in that week, so one is due by Sunday 3 January
    expect(["2027-01-01", "2027-01-02", "2027-01-03"].some((d) => r.cells.ann[d].status === "off")).toBe(true);
  });
  it("handles a holiday on a Sunday", () => {
    const cfg = sampleConfig(), r = generate({ cfg, month: "2027-08" });
    expect(mandatory(validate(cfg, "2027-08", r.cells))).toEqual([]);
  });
  it("handles leave that crosses two months", () => {
    const s = sampleConfig(), cfg = { ...s, leaves: [{ id: "x", employeeId: "e-karan-mehta", startDate: "2027-01-29", endDate: "2027-02-03", status: "approved" as const, reason: "" }] };
    const jan = generate({ cfg, month: "2027-01" }), feb = generate({ cfg, month: "2027-02", carry: jan.cells });
    expect([jan.cells["e-karan-mehta"]["2027-01-31"].status, feb.cells["e-karan-mehta"]["2027-02-01"].status]).toEqual(["leave", "leave"]);
    expect(mandatory(validate(cfg, "2027-02", feb.cells, jan.cells))).toEqual([]);
  });
  it("does not schedule someone before they join", () => {
    const cfg = tiny({ employees: [emp("ann", { startDate: "2027-01-15" })] }), r = generate({ cfg, month: "2027-01" });
    expect([r.cells.ann["2027-01-14"].status, r.cells.ann["2027-01-15"].status === "na"]).toEqual(["na", false]);
  });
  it("schedules a new brand and process with no code change", () => {
    const s = sampleConfig();
    const cfg = { ...s, processes: [...s.processes, { id: "live", name: "Live Chat", short: "LIVE" }], brands: [...s.brands, { id: "new", name: "New Brand", podId: s.pods[0].id, calendar: "NO_SUN_PH" as const }],
      brandProcesses: [...s.brandProcesses, work("new-live", "new", { processId: "live", load: 80 })], employees: [...s.employees, emp("neo", { podId: s.pods[0].id, skills: ["live"], shiftId: "sh-general" })],
      assignments: [...s.assignments, { id: "n", employeeId: "neo", brandProcessId: "new-live", kind: "owner" as const, startDate: null, endDate: null }] };
    const r = generate({ cfg, month: "2027-02" });
    expect(mandatory(validate(cfg, "2027-02", r.cells))).toEqual([]);
    expect(Object.values(r.cells.neo).filter((c) => c.duties.includes("new-live")).length).toBeGreaterThanOrEqual(22);
  });
});
