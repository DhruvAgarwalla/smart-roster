// Shared by the engine, the server and the browser. No framework or database imports here.

/** 365 = every day; NO_PH = every day except public holidays; NO_SUN_PH = closed Sundays and public holidays. */
export type Calendar = "365" | "NO_PH" | "NO_SUN_PH";
export type Role = "member" | "reliever" | "lead";

export interface Pod { id: string; name: string; leadId: string | null }

export interface Employee {
  id: string; name: string; podId: string; role: Role;
  /** 0 = Sunday … 6 = Saturday */
  preferredOff: number | null;
  unavailableWeekdays: number[];
  /** Process ids this person is trained in, beyond what they are assigned to. */
  skills: string[];
  shiftId: string | null;
  startDate: string | null; endDate: string | null;
}

export interface Process { id: string; name: string; short: string }
export interface Brand { id: string; name: string; podId: string; calendar: Calendar }

/** The unit being scheduled: one process for one brand. */
export interface BrandProcess {
  id: string; brandId: string; processId: string;
  /** null = follow the brand's calendar */
  calendar: Calendar | null;
  minStaff: number;
  /** Minimum staff on particular weekdays, e.g. {"1": 2} for Mondays. */
  weekdayMin: Record<string, number>;
  windowStart: string; windowEnd: string;
  /** Share of one person's day, in percent. */
  load: number;
  /** When this work begins and ends. null = open-ended. */
  startDate: string | null; endDate: string | null;
}

/** A dated exception. The most specific setting wins: override, then process, then brand. */
export interface CoverageOverride {
  id: string; brandProcessId: string; startDate: string; endDate: string | null;
  calendar: Calendar | null; minStaff: number | null; note: string;
}

export interface Assignment {
  id: string; employeeId: string; brandProcessId: string; kind: "owner" | "backup";
  startDate: string | null; endDate: string | null;
}
export interface Shift { id: string; name: string; start: string; end: string }
export interface Holiday { id: string; date: string; name: string; /** null = whole company */ brandId: string | null }
export interface Leave {
  id: string; employeeId: string; startDate: string; endDate: string;
  status: "pending" | "approved" | "rejected"; reason: string;
}
export interface CompOff {
  id: string; employeeId: string; earnedOn: string; expiresOn: string;
  /** The approved day off. null = credit not used yet. */
  usedOn: string | null;
}
export interface Settings {
  id: string;
  /** Preferred longest run of working days. */
  targetRun: number;
  /** Mandatory longest run of working days. */
  maxRun: number;
  maxLoad: number;
  compOffDays: number;
  leadsCanCover: boolean;
}

export interface Config {
  pods: Pod[]; employees: Employee[]; processes: Process[]; brands: Brand[];
  brandProcesses: BrandProcess[]; coverageOverrides: CoverageOverride[]; assignments: Assignment[];
  shifts: Shift[]; holidays: Holiday[]; leaves: Leave[]; compOffs: CompOff[]; settings: Settings[];
}
export type TableName = keyof Config;

export type DayStatus = "work" | "off" | "leave" | "comp" | "holiday" | "unavailable" | "na";
export interface Cell {
  status: DayStatus; shiftId: string | null;
  /** Brand-process ids covered that day. */
  duties: string[];
  /** Set by a manager; the generator will not change it. */
  pinned?: boolean;
}
/** employee id -> date -> cell */
export type Cells = Record<string, Record<string, Cell>>;

export interface Accepted { key: string; reason: string; by: string; at: string }
export interface Roster {
  id: string; month: string; version: number; status: "draft" | "published" | "archived";
  note: string; cells: Cells; accepted: Accepted[]; createdAt: string; publishedAt: string | null; rev: number;
}
export type RosterMeta = Omit<Roster, "cells">;
export interface AuditEntry { id: string; at: string; actor: string; action: string; detail: string }

export type IssueType =
  | "COVERAGE_GAP" | "UNDERSTAFFED"
  | "WORKING_WHILE_AWAY" | "NOT_TRAINED" | "OVERLOAD" | "SHIFT_CLASH" | "NO_WEEKLY_OFF" | "RUN_TOO_LONG" | "DUTY_ON_DAY_OFF"
  | "NO_OWNER" | "OWNER_OVERLOAD"
  | "PREFERENCE_MISSED" | "LONG_RUN";
/** mandatory blocks publishing; warning and preference do not. */
export type Severity = "mandatory" | "warning" | "preference";
export interface Issue {
  key: string; type: IssueType; severity: Severity; message: string;
  date?: string; employeeId?: string; brandId?: string; brandProcessId?: string; missing?: number;
}

export interface EntityChange { table: TableName; op: "upsert" | "delete"; row: { id: string } & Record<string, unknown> }
export interface ChangeSet { title: string; detail: string; changes: EntityChange[]; focusDate: string }
