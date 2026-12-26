"use client";
import { useEffect, useRef, type ReactNode } from "react";
import type { Cell, Cells, Config, Leave, Roster, RosterMeta, AuditEntry, EntityChange } from "@/lib/types";
import type { Session } from "@/lib/server/session";
import { daysOfMonth } from "@/lib/dates";

export interface ServerState { config: Config; rosters: RosterMeta[]; roster: Roster | null; carry: Cells | null; log: AuditEntry[]; session: Session; temporary: boolean }
export class ApiError extends Error { constructor(m: string, public status: number) { super(m); } }
export async function api<T = unknown>(url: string, body?: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch(url, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); }
  catch { throw new ApiError("Cannot reach the server. Check your connection and try again.", 0); }
  const data = await r.json().catch(() => ({ error: "The server could not finish this. Try again." }));
  if (r.status === 401 && url !== "/api/login") location.reload();
  if (!r.ok) throw new ApiError(data.error ?? "Something went wrong.", r.status);
  return data as T;
}
export const newId = (p: string) => `${p}-${crypto.randomUUID().slice(0, 8)}`;
export const up = (table: EntityChange["table"], row: object): EntityChange => ({ table, op: "upsert", row: row as EntityChange["row"] });

export const STATUS: Record<Cell["status"], { letter: string; name: string }> = {
  work: { letter: "", name: "Working" }, off: { letter: "O", name: "Weekly off" }, leave: { letter: "L", name: "Leave" }, comp: { letter: "C", name: "Comp-off" },
  holiday: { letter: "H", name: "Public holiday" }, unavailable: { letter: "U", name: "Not available" }, na: { letter: "", name: "Not employed" },
};
export const CALENDAR = { "365": "Every day", NO_PH: "Closed on public holidays", NO_SUN_PH: "Closed Sundays and public holidays" };

export function names(cfg: Config) {
  const e = new Map(cfg.employees.map((x) => [x.id, x])), b = new Map(cfg.brands.map((x) => [x.id, x])), p = new Map(cfg.processes.map((x) => [x.id, x])), w = new Map(cfg.brandProcesses.map((x) => [x.id, x]));
  return {
    emp: (id: string) => e.get(id)?.name ?? "Removed person", brand: (id: string) => b.get(id)?.name ?? "Removed brand", proc: (id: string) => p.get(id)?.name ?? "Removed process", short: (id: string) => p.get(id)?.short ?? "?",
    work: (id: string) => { const x = w.get(id); return x ? `${b.get(x.brandId)?.name} ${p.get(x.processId)?.short}` : "Removed work"; },
    duties: (ids: string[]) => { const m = new Map<string, string[]>(); for (const id of ids) { const x = w.get(id); if (x) m.set(x.brandId, [...(m.get(x.brandId) ?? []), p.get(x.processId)?.short ?? "?"]); } return [...m].map(([k, v]) => `${b.get(k)?.name} (${v.join(", ")})`); },
  };
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? "wide" : ""} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="dialog-body"><header><h2>{title}</h2><button className="icon" aria-label="Close" onClick={onClose}>×</button></header>{children}</div>
    </dialog>
  );
}
export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
export const leaveText = (l: Leave, f: (d: string) => string) => (l.startDate === l.endDate ? f(l.startDate) : `${f(l.startDate)} to ${f(l.endDate)}`);

/** Downloads the month as CSV. Cells that a spreadsheet could read as a formula are neutralised. */
export function exportCsv(cfg: Config, month: string, cells: Cells, label: string) {
  const n = names(cfg), days = daysOfMonth(month);
  const q = (s: string) => `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replaceAll('"', '""')}"`;
  const rows = [["Employee", "Pod", "Role", ...days], ...cfg.employees.map((e) => [e.name, cfg.pods.find((p) => p.id === e.podId)?.name ?? "", { member: "Team member", reliever: "Reliever", lead: "Pod lead" }[e.role], ...days.map((d) => { const c = cells[e.id]?.[d]; return !c ? "" : c.status === "work" ? n.duties(c.duties).join("; ") || "Working, on standby" : STATUS[c.status].name; })])];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map((r) => r.map(q).join(",")).join("\r\n")], { type: "text/csv" }));
  a.download = `roster-${month}-${label}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
