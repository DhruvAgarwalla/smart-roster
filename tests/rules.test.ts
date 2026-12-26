import { describe, expect, it } from "vitest";
import { requiredStaff } from "@/lib/engine/demand";
import { validate } from "@/lib/engine/validate";
import { sampleConfig } from "@/lib/seed";
import { patchCells } from "@/lib/engine/change";
import { emp, flat, tiny, work } from "./helpers";

const M = "2027-01";
const types = (cfg = tiny(), cells = flat(cfg, M, { ann: ["b-cs"] })) => new Set(validate(cfg, M, cells).map((i) => i.type));

describe("operating calendars", () => {
  const need = (calendar: "365" | "NO_PH" | "NO_SUN_PH", d: string) => { const c = tiny({ brands: [{ id: "b", name: "B", podId: "p", calendar }] }); return requiredStaff(c, c.brandProcesses[0], d); };
  it("365 days is open on Sundays and holidays", () => expect([need("365", "2027-01-24"), need("365", "2027-01-26")]).toEqual([1, 1]));
  it("holidays off is open on Sundays only", () => expect([need("NO_PH", "2027-01-24"), need("NO_PH", "2027-01-26")]).toEqual([1, 0]));
  it("Sundays and holidays off is closed on both", () => expect([need("NO_SUN_PH", "2027-01-24"), need("NO_SUN_PH", "2027-01-26"), need("NO_SUN_PH", "2027-01-25")]).toEqual([0, 0, 1]));
  it("a process can differ from its brand, and a dated override beats both", () => {
    const c = tiny({ brandProcesses: [work("b-cs", "b", { calendar: "NO_SUN_PH", weekdayMin: { "1": 2 } })], coverageOverrides: [{ id: "o", brandProcessId: "b-cs", startDate: "2027-01-20", endDate: null, calendar: "365", minStaff: 3, note: "" }] });
    const on = (d: string) => requiredStaff(c, c.brandProcesses[0], d);
    expect([on("2027-01-17"), on("2027-01-18"), on("2027-01-19"), on("2027-01-24")]).toEqual([0, 2, 1, 3]);
  });
  it("the newest dated rule wins, whatever order rows are stored in", () => {
    const o = (id: string, startDate: string, minStaff: number) => ({ id, brandProcessId: "b-cs", startDate, endDate: null, calendar: null, minStaff, note: "" });
    const c = tiny({ coverageOverrides: [o("a", "2027-01-20", 4), o("z", "2027-01-10", 2)] });
    expect([requiredStaff(c, c.brandProcesses[0], "2027-01-15"), requiredStaff(c, c.brandProcesses[0], "2027-01-25")]).toEqual([2, 4]);
  });
  it("work has no demand before it starts", () => {
    const c = tiny({ brandProcesses: [work("b-cs", "b", { startDate: "2027-01-10" })] });
    expect([requiredStaff(c, c.brandProcesses[0], "2027-01-09"), requiredStaff(c, c.brandProcesses[0], "2027-01-10")]).toEqual([0, 1]);
  });
  it("one sample brand mixes calendars across its processes", () => {
    const c = sampleConfig(), bp = (id: string) => c.brandProcesses.find((b) => b.id === id)!;
    expect(requiredStaff(c, bp("b-honeybee-foods-cs"), "2027-01-24")).toBe(1);
    expect(requiredStaff(c, bp("b-honeybee-foods-ret"), "2027-01-24")).toBe(0);
  });
});

describe("the validator reports every broken rule", () => {
  it("no cover", () => expect(types(tiny(), flat(tiny(), M, {}))).toContain("COVERAGE_GAP"));
  it("too few people", () => { const c = tiny({ brandProcesses: [work("b-cs", "b", { minStaff: 2 })] }); expect(types(c, flat(c, M, { ann: ["b-cs"] }))).toContain("UNDERSTAFFED"); });
  it("working on approved leave, but not on pending leave", () => {
    const l = (status: "approved" | "pending") => tiny({ leaves: [{ id: "l", employeeId: "ann", startDate: "2027-01-05", endDate: "2027-01-05", status, reason: "" }] });
    expect(types(l("approved"))).toContain("WORKING_WHILE_AWAY"); expect(types(l("pending"))).not.toContain("WORKING_WHILE_AWAY");
  });
  it("working on an approved comp-off", () => expect(types(tiny({ compOffs: [{ id: "c", employeeId: "ann", earnedOn: "2026-12-25", expiresOn: "2027-02-20", usedOn: "2027-01-05" }] }))).toContain("WORKING_WHILE_AWAY"));
  it("covering work without training", () => { const c = tiny({ employees: [emp("ann", { skills: [] })], assignments: [] }); expect(types(c, flat(c, M, { ann: ["b-cs"] }))).toContain("NOT_TRAINED"); });
  it("overlapping work beyond a full day", () => { const c = tiny({ brandProcesses: [work("b-cs", "b"), work("b-2", "b")] }); expect(types(c, flat(c, M, { ann: ["b-cs", "b-2"] }))).toContain("OVERLOAD"); });
  it("hours that do not fit the shift", () => { const c = tiny({ brandProcesses: [work("b-cs", "b", { windowStart: "13:00", windowEnd: "20:00" })] }); expect(types(c, flat(c, M, { ann: ["b-cs"] }))).toContain("SHIFT_CLASH"); });
  it("a week without a weekly off, and too long a run", () => { expect(types()).toContain("NO_WEEKLY_OFF"); expect(types()).toContain("RUN_TOO_LONG"); });
  it("work assigned on a day off", () => { const c = tiny(); expect(types(c, patchCells(flat(c, M, { ann: ["b-cs"] }), [{ employeeId: "ann", date: "2027-01-05", cell: { status: "off", shiftId: null, duties: ["b-cs"] } }]))).toContain("DUTY_ON_DAY_OFF"); });
  it("a missed preference is reported but is not mandatory", () => {
    const c = tiny({ employees: [emp("ann", { preferredOff: 0 })] });
    const i = validate(c, M, patchCells(flat(c, M, {}), [{ employeeId: "ann", date: "2027-01-05", cell: { status: "off", shiftId: null, duties: [] } }])).find((x) => x.type === "PREFERENCE_MISSED");
    expect(i?.severity).toBe("preference");
  });
  it("work with no owner", () => { const c = tiny({ assignments: [] }); expect(types(c, flat(c, M, {}))).toContain("NO_OWNER"); });
  it("says who is missing and why", () => {
    const c = tiny();
    const i = validate(c, M, patchCells(flat(c, M, { ann: ["b-cs"] }), [{ employeeId: "ann", date: "2027-01-05", cell: { status: "off", shiftId: null, duties: [] } }])).find((x) => x.type === "COVERAGE_GAP");
    expect(i?.message).toBe("Brand Support has no cover: ann is on weekly off.");
  });
});
