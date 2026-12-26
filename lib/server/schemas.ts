import { z } from "zod";
import type { Config, TableName } from "../types";

const id = z.string().min(1).max(80), name = z.string().trim().min(1, "Enter a name").max(80);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date").refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d), "Use a valid date");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 10:00");
const cal = z.enum(["365", "NO_PH", "NO_SUN_PH"]), wd = z.number().int().min(0).max(6);
const ordered = <T extends { startDate?: string | null; endDate?: string | null }>(r: T) => !r.startDate || !r.endDate || r.endDate >= r.startDate;
const late = { message: "The end date is before the start date" };

export const SCHEMAS = {
  pods: z.object({ id, name, leadId: id.nullable() }),
  processes: z.object({ id, name, short: z.string().trim().min(1, "Enter a short name").max(6) }),
  shifts: z.object({ id, name, start: time, end: time }).refine((s) => s.end > s.start, "The shift must end after it starts"),
  employees: z.object({ id, name, podId: id, role: z.enum(["member", "reliever", "lead"]), preferredOff: wd.nullable(), unavailableWeekdays: z.array(wd).max(6), skills: z.array(id), shiftId: id.nullable(), startDate: date.nullable(), endDate: date.nullable() }).refine(ordered, late),
  brands: z.object({ id, name, podId: id, calendar: cal }),
  brandProcesses: z.object({ id, brandId: id, processId: id, calendar: cal.nullable(), minStaff: z.number().int().min(0).max(20), weekdayMin: z.record(z.string().regex(/^[0-6]$/), z.number().int().min(0).max(20)), windowStart: time, windowEnd: time, load: z.number().int().min(1).max(100), startDate: date.nullable(), endDate: date.nullable() }).refine(ordered, late).refine((b) => b.windowEnd > b.windowStart, "The hours must end after they start"),
  coverageOverrides: z.object({ id, brandProcessId: id, startDate: date, endDate: date.nullable(), calendar: cal.nullable(), minStaff: z.number().int().min(0).max(20).nullable(), note: z.string().max(200) }).refine(ordered, late),
  assignments: z.object({ id, employeeId: id, brandProcessId: id, kind: z.enum(["owner", "backup"]), startDate: date.nullable(), endDate: date.nullable() }).refine(ordered, late),
  holidays: z.object({ id, date, name, brandId: id.nullable() }),
  leaves: z.object({ id, employeeId: id, startDate: date, endDate: date, status: z.enum(["pending", "approved", "rejected"]), reason: z.string().max(200) }).refine(ordered, late),
  compOffs: z.object({ id, employeeId: id, earnedOn: date, expiresOn: date, usedOn: date.nullable() }).refine((c) => !c.usedOn || (c.usedOn > c.earnedOn && c.usedOn <= c.expiresOn), "Use the comp-off after it is earned and before it expires"),
  settings: z.object({ id: z.literal("default"), targetRun: z.number().int().min(1).max(14), maxRun: z.number().int().min(1).max(14), maxLoad: z.number().int().min(10).max(200), compOffDays: z.number().int().min(1).max(365), leadsCanCover: z.boolean() }).refine((s) => s.maxRun >= s.targetRun, "The mandatory limit cannot be below the preferred limit"),
} satisfies Record<TableName, z.ZodType>;

export const entityChange = z.object({ table: z.enum(Object.keys(SCHEMAS) as [TableName, ...TableName[]]), op: z.enum(["upsert", "delete"]), row: z.object({ id }).loose() });
const cell = z.object({ status: z.enum(["work", "off", "leave", "comp", "holiday", "unavailable", "na"]), shiftId: id.nullable(), duties: z.array(id).max(40), pinned: z.boolean().optional() });
export const cellsSchema = z.record(id, z.record(date, cell));
export const monthSchema = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);

/** Which columns point at which tables. Used to refuse dangling references and to remove dependants. */
const REFS: [TableName, string, TableName, "cascade" | "clear" | "block"][] = [
  ["pods", "leadId", "employees", "clear"], ["employees", "podId", "pods", "block"], ["brands", "podId", "pods", "block"], ["employees", "shiftId", "shifts", "clear"],
  ["brandProcesses", "brandId", "brands", "cascade"], ["brandProcesses", "processId", "processes", "block"],
  ["coverageOverrides", "brandProcessId", "brandProcesses", "cascade"], ["assignments", "brandProcessId", "brandProcesses", "cascade"], ["assignments", "employeeId", "employees", "cascade"],
  ["holidays", "brandId", "brands", "cascade"], ["leaves", "employeeId", "employees", "cascade"], ["compOffs", "employeeId", "employees", "cascade"],
];
const LABEL: Record<TableName, string> = { pods: "pod", employees: "employee", processes: "process", brands: "brand", brandProcesses: "work", coverageOverrides: "rule change", assignments: "assignment", shifts: "shift", holidays: "holiday", leaves: "leave", compOffs: "comp-off", settings: "setting" };

export class InputError extends Error {}
type Change = { table: TableName; op: "upsert" | "delete"; row: { id: string } & Record<string, unknown> };

/** Checks each edit and adds the follow-on edits it needs, such as removing a deleted brand's assignments. */
export function expandChanges(cfg: Config, changes: Change[]): Change[] {
  const state = Object.fromEntries(Object.entries(cfg).map(([k, v]) => [k, new Map((v as { id: string }[]).map((r) => [r.id, r as Change["row"]]))])) as Record<TableName, Map<string, Change["row"]>>;
  const out: Change[] = [];
  const put = (table: TableName, row: Change["row"]) => {
    const p = SCHEMAS[table].safeParse(row);
    if (!p.success) throw new InputError(p.error.issues[0].message);
    const clean = p.data as Change["row"];
    for (const [t, col, target] of REFS) if (t === table && clean[col] && !state[target].has(clean[col] as string)) throw new InputError(`That ${LABEL[target]} no longer exists. Refresh and try again.`);
    state[table].set(clean.id, clean); out.push({ table, op: "upsert", row: clean });
  };
  const del = (table: TableName, rowId: string) => {
    if (table === "settings") throw new InputError("Settings cannot be deleted.");
    if (table === "shifts" && state.shifts.size === 1) throw new InputError("Keep at least one shift.");
    for (const [t, col, target, rule] of REFS) if (target === table) for (const r of [...state[t].values()]) if (r[col] === rowId) {
      if (rule === "block") throw new InputError(`This ${LABEL[table]} is still used by ${(r.name as string) ?? `a ${LABEL[t]}`}. Change that first.`);
      if (rule === "cascade") del(t, r.id); else put(t, { ...r, [col]: null });
    }
    if (table === "processes") for (const e of [...state.employees.values()]) if ((e.skills as string[]).includes(rowId)) put("employees", { ...e, skills: (e.skills as string[]).filter((s) => s !== rowId) });
    state[table].delete(rowId); out.push({ table, op: "delete", row: { id: rowId } });
  };
  for (const c of changes) if (c.op === "delete") del(c.table, c.row.id); else put(c.table, c.row);
  return out;
}
