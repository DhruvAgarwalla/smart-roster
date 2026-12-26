"use client";
import { useState, type ReactNode } from "react";
import type { Config, TableName } from "@/lib/types";
import { fmtDay, WEEKDAYS } from "@/lib/dates";
import { CALENDAR, Dialog, names, newId, plural, up } from "./ui";
import type { Ctx } from "./App";

type Opt = [string, string];
type Field = { key: string; label: string; type: "text" | "number" | "time" | "date" | "select" | "multi" | "yesno" | "staff"; options?: (c: Config) => Opt[]; /** Text for "no value" */ none?: string; numeric?: boolean; hint?: string; min?: number; max?: number };
type Row = { id: string } & Record<string, unknown>;
const people = (c: Config): Opt[] => [...c.employees].sort((a, b) => a.name.localeCompare(b.name)).map((e) => [e.id, e.name]);
const list = (t: "pods" | "processes" | "brands" | "shifts") => (c: Config): Opt[] => c[t].map((x) => [x.id, x.name]);
const week: Opt[] = WEEKDAYS.map((w, i) => [String(i), w]);
const cal: Opt[] = Object.entries(CALENDAR);
const dates: Field[] = [{ key: "startDate", label: "From", type: "date", none: "x" }, { key: "endDate", label: "Until", type: "date", none: "x" }];

const FORMS: Record<TableName, { one: string; fields: Field[]; blank: (c: Config) => object }> = {
  employees: { one: "person", blank: (c) => ({ name: "", podId: c.pods[0]?.id, role: "member", preferredOff: null, unavailableWeekdays: [], skills: [], shiftId: c.shifts[0]?.id ?? null, startDate: null, endDate: null }), fields: [
    { key: "name", label: "Name", type: "text" }, { key: "podId", label: "Pod", type: "select", options: list("pods") },
    { key: "role", label: "Role", type: "select", options: () => [["member", "Team member"], ["reliever", "Reliever"], ["lead", "Pod lead"]] },
    { key: "skills", label: "Trained in", type: "multi", options: list("processes"), hint: "They can cover these for any brand." },
    { key: "preferredOff", label: "Preferred weekly off", type: "select", options: () => week, none: "No preference", numeric: true }, { key: "shiftId", label: "Usual shift", type: "select", options: list("shifts"), none: "Any" },
    { key: "unavailableWeekdays", label: "Never works on", type: "multi", options: () => week, numeric: true }, { ...dates[0], label: "Joined" }, { ...dates[1], label: "Last day" }] },
  pods: { one: "pod", blank: () => ({ name: "", leadId: null }), fields: [{ key: "name", label: "Name", type: "text" }, { key: "leadId", label: "Pod lead", type: "select", options: people, none: "Nobody yet" }] },
  processes: { one: "process", blank: () => ({ name: "", short: "" }), fields: [{ key: "name", label: "Name", type: "text" }, { key: "short", label: "Short name", type: "text", hint: "Up to 6 letters, shown in the grid." }] },
  shifts: { one: "shift", blank: () => ({ name: "", start: "10:00", end: "19:00" }), fields: [{ key: "name", label: "Name", type: "text" }, { key: "start", label: "Starts", type: "time" }, { key: "end", label: "Ends", type: "time" }] },
  brands: { one: "brand", blank: (c) => ({ name: "", podId: c.pods[0]?.id, calendar: "365" }), fields: [{ key: "name", label: "Name", type: "text" }, { key: "podId", label: "Pod", type: "select", options: list("pods") }, { key: "calendar", label: "Open", type: "select", options: () => cal }] },
  brandProcesses: { one: "process for this brand", blank: (c) => ({ processId: c.processes[0]?.id, calendar: null, minStaff: 1, weekdayMin: {}, windowStart: "10:00", windowEnd: "18:00", load: 50, startDate: null, endDate: null }), fields: [
    { key: "processId", label: "Process", type: "select", options: list("processes") }, { key: "calendar", label: "Open", type: "select", options: () => cal, none: "Same as the brand" },
    { key: "minStaff", label: "People needed each open day", type: "number", min: 0, max: 20 }, { key: "weekdayMin", label: "Different number on some weekdays", type: "staff" },
    { key: "windowStart", label: "Cover starts", type: "time" }, { key: "windowEnd", label: "Cover ends", type: "time" }, { key: "load", label: "Share of one person's day, in %", type: "number", min: 1, max: 100, hint: "Used to stop anyone being given overlapping work." }, { ...dates[0], label: "Work starts on", hint: "Months before this date are not affected." }, { ...dates[1], label: "Work ends on" }] },
  assignments: { one: "assignment", blank: (c) => ({ employeeId: people(c)[0]?.[0], kind: "owner", startDate: null, endDate: null }), fields: [{ key: "employeeId", label: "Person", type: "select", options: people }, { key: "kind", label: "Role on this work", type: "select", options: () => [["owner", "Owner, does it every working day"], ["backup", "Backup, covers when needed"]] }, ...dates] },
  coverageOverrides: { one: "dated rule", blank: () => ({ startDate: "", endDate: null, calendar: null, minStaff: null, note: "" }), fields: [{ key: "startDate", label: "From", type: "date" }, dates[1], { key: "calendar", label: "Open", type: "select", options: () => cal, none: "No change" }, { key: "minStaff", label: "People needed", type: "number", none: "No change", min: 0, max: 20 }, { key: "note", label: "Note", type: "text" }] },
  holidays: { one: "holiday", blank: () => ({ date: "", name: "", brandId: null }), fields: [{ key: "name", label: "Name", type: "text" }, { key: "date", label: "Date", type: "date" }, { key: "brandId", label: "Applies to", type: "select", options: list("brands"), none: "Whole company" }] },
  leaves: { one: "leave", blank: () => ({}), fields: [] }, compOffs: { one: "comp-off", blank: () => ({}), fields: [] },
  settings: { one: "rules", blank: () => ({}), fields: [
    { key: "targetRun", label: "Preferred most days in a row", type: "number", min: 1, max: 14, hint: "The planner tries to stay within this." }, { key: "maxRun", label: "Mandatory most days in a row", type: "number", min: 1, max: 14, hint: "Never exceeded. One weekly off per Monday to Sunday week always applies." },
    { key: "maxLoad", label: "Most work in one day, in %", type: "number", min: 10, max: 200 }, { key: "compOffDays", label: "Days before a comp-off expires", type: "number", min: 1, max: 365 }, { key: "leadsCanCover", label: "Pod leads may cover as a last resort", type: "yesno" }] },
};

function Editor({ ctx, table, row, title, onClose }: { ctx: Ctx; table: TableName; row: Row; title: string; onClose: () => void }) {
  const [v, setV] = useState<Row>(row), cfg = ctx.s.config, f = FORMS[table], set = (k: string, x: unknown) => setV({ ...v, [k]: x });
  const input = (d: Field): ReactNode => {
    const x = v[d.key], opts = d.options?.(cfg) ?? [], conv = (s: string) => (d.numeric ? Number(s) : s);
    if (d.type === "select") return <select value={x === null || x === undefined ? "" : String(x)} onChange={(e) => set(d.key, e.target.value === "" ? null : conv(e.target.value))}>{d.none && <option value="">{d.none}</option>}{opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>;
    if (d.type === "multi") return <span className="chips">{opts.map(([k, l]) => { const a = x as unknown[], on = a.includes(conv(k)); return <label key={k} className={on ? "on" : ""}><input type="checkbox" checked={on} onChange={() => set(d.key, on ? a.filter((y) => y !== conv(k)) : [...a, conv(k)])} />{l}</label>; })}</span>;
    if (d.type === "staff") { const m = x as Record<string, number>; return <span className="staff">{week.map(([k, l]) => <label key={k}>{l.slice(0, 3)}<input type="number" min={0} max={20} value={m[k] ?? ""} placeholder="–" onChange={(e) => { const y = { ...m }; if (e.target.value === "") delete y[k]; else y[k] = Number(e.target.value); set(d.key, y); }} /></label>)}</span>; }
    if (d.type === "yesno") return <select value={String(x)} onChange={(e) => set(d.key, e.target.value === "true")}><option value="true">Yes</option><option value="false">No</option></select>;
    if (d.type === "number") return <input type="number" required={!d.none} placeholder={d.none} min={d.min} max={d.max} value={x === null || Number.isNaN(x) ? "" : String(x)} onChange={(e) => set(d.key, e.target.value === "" ? (d.none ? null : NaN) : Number(e.target.value))} />;
    return <input type={d.type} required={!d.none && d.key !== "note"} value={(x as string) ?? ""} onChange={(e) => set(d.key, e.target.value || (d.none ? null : ""))} />;
  };
  return <Dialog title={title} onClose={onClose}><form className="form" onSubmit={async (e) => { e.preventDefault(); if (await ctx.saveChanges([up(table, v)], `${title}${v.name ? `: ${v.name}` : ""}`)) onClose(); }}>
    {f.fields.map((d) => d.type === "multi" || d.type === "staff" ? <fieldset key={d.key}><legend>{d.label}</legend>{input(d)}{d.hint && <small>{d.hint}</small>}</fieldset> : <label key={d.key} className="field">{d.label}{input(d)}{d.hint && <small>{d.hint}</small>}</label>)}
    <div className="row end"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!!ctx.busy}>{ctx.busy ? "Saving…" : "Save"}</button></div></form></Dialog>;
}

type Section = "brands" | "employees" | "pods" | "processes" | "shifts" | "holidays" | "settings";
const SECTIONS: [Section, string][] = [["brands", "Brands and work"], ["employees", "People"], ["pods", "Pods"], ["processes", "Processes"], ["shifts", "Shifts"], ["holidays", "Holidays"], ["settings", "Rules"]];

export function SetupScreen(ctx: Ctx) {
  const cfg = ctx.s.config, n = names(cfg), [sec, setSec] = useState<Section>("brands"), [q, setQ] = useState(""), [brand, setBrand] = useState(cfg.brands[0]?.id ?? "");
  const [ed, setEd] = useState<{ table: TableName; row: Row; title: string } | null>(null);
  const edit = (table: TableName, row: object, title = `Edit ${FORMS[table].one}`) => setEd({ table, row: row as Row, title });
  const add = (table: TableName, extra: object = {}, label = `Add ${FORMS[table].one}`) => ctx.canEdit && <button className="btn" onClick={() => edit(table, { id: newId(table[0]), ...FORMS[table].blank(cfg), ...extra }, label)}>{label}</button>;
  const del = async (table: TableName, id: string, what: string) => { if (!confirm(`Remove ${what}? This also removes anything that depends on it.`)) return; await ctx.saveChanges([{ table, op: "delete", row: { id } }], `Removed ${what}`); };
  const acts = (table: TableName, row: { id: string }, what: string) => ctx.canEdit && <span className="acts"><button className="link" aria-label={`Edit ${what}`} onClick={() => edit(table, row)}>Edit</button><button className="link danger" aria-label={`Remove ${what}`} onClick={() => del(table, row.id, what)}>Remove</button></span>;
  const table = (heads: string[], rows: ReactNode[][]) => <div className="tablewrap"><table className="list"><thead><tr>{heads.map((h) => <th key={h}>{h}</th>)}<th><span className="sr">Actions</span></th></tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody></table></div>;
  const hit = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase());
  const owners = (id: string) => new Set(cfg.assignments.filter((a) => a.kind === "owner" && cfg.brandProcesses.find((b) => b.id === a.brandProcessId)?.brandId === id).map((a) => a.employeeId)).size;
  const b = cfg.brands.find((x) => x.id === brand) ?? cfg.brands[0], st = cfg.settings[0];

  return (
    <div className="setup">
      <nav aria-label="Setup">{SECTIONS.map(([k, l]) => <button key={k} aria-current={sec === k ? "page" : undefined} onClick={() => { setSec(k); setQ(""); }}>{l}</button>)}</nav>
      <section>
        {!ctx.canEdit && <p className="muted">Only the operations manager can change setup.</p>}
        {(sec === "brands" || sec === "employees") && <div className="toolbar"><input type="search" aria-label="Search" placeholder={sec === "brands" ? "Find a brand" : "Find a person"} value={q} onChange={(e) => setQ(e.target.value)} />{add(sec)}</div>}
        {sec === "brands" && <div className="split">
          <ul className="picker">{cfg.brands.filter((x) => hit(x.name)).sort((x, y) => x.name.localeCompare(y.name)).map((x) => <li key={x.id}><button aria-current={b?.id === x.id ? "true" : undefined} onClick={() => setBrand(x.id)}>{x.name}<small>{plural(owners(x.id), "person", "people")}</small></button></li>)}</ul>
          {b && <article><header><h2>{b.name}</h2>{acts("brands", b, b.name)}</header><p>{CALENDAR[b.calendar]}. {cfg.pods.find((p) => p.id === b.podId)?.name} pod.</p>
            {cfg.brandProcesses.filter((w) => w.brandId === b.id).map((w) => <div className="work-item" key={w.id}><header><h3>{n.proc(w.processId)}</h3>{acts("brandProcesses", w, n.work(w.id))}</header>
              <p>{w.calendar ? CALENDAR[w.calendar] : "Same days as the brand"}. {plural(w.minStaff, "person", "people")} needed{Object.entries(w.weekdayMin).map(([d, c]) => `, ${c} on ${WEEKDAYS[+d]}s`).join("")}. {w.windowStart} to {w.windowEnd}, {w.load}% of a day.{w.startDate ? ` Starts ${fmtDay(w.startDate)}.` : ""}{w.endDate ? ` Ends ${fmtDay(w.endDate)}.` : ""}</p>
              <ul className="plain">{cfg.assignments.filter((a) => a.brandProcessId === w.id).map((a) => <li key={a.id}><b>{n.emp(a.employeeId)}</b> <span className="muted">{a.kind === "owner" ? "Owner" : "Backup"}{a.startDate ? ` from ${fmtDay(a.startDate)}` : ""}{a.endDate ? ` until ${fmtDay(a.endDate)}` : ""}</span> {acts("assignments", a, `${n.emp(a.employeeId)} from ${n.work(w.id)}`)}</li>)}
                {cfg.coverageOverrides.filter((o) => o.brandProcessId === w.id).map((o) => <li key={o.id}><b>Rule from {fmtDay(o.startDate)}{o.endDate ? ` to ${fmtDay(o.endDate)}` : ""}</b> <span className="muted">{[o.calendar && CALENDAR[o.calendar], o.minStaff !== null && `${o.minStaff} needed`].filter(Boolean).join(", ")}</span> {acts("coverageOverrides", o, "this dated rule")}</li>)}</ul>
              <div className="row">{add("assignments", { brandProcessId: w.id }, "Assign a person")}{add("coverageOverrides", { brandProcessId: w.id })}</div></div>)}
            {add("brandProcesses", { brandId: b.id, startDate: `${ctx.month}-01` }, "Add a process")}</article>}</div>}
        {sec === "employees" && table(["Name", "Pod", "Role", "Owns", "Prefers off"], cfg.employees.filter((e) => hit(e.name)).sort((x, y) => x.name.localeCompare(y.name)).map((e) => [e.name, cfg.pods.find((p) => p.id === e.podId)?.name, { member: "Team member", reliever: "Reliever", lead: "Pod lead" }[e.role], n.duties(cfg.assignments.filter((a) => a.employeeId === e.id && a.kind === "owner").map((a) => a.brandProcessId)).join(", "), e.preferredOff === null ? "" : WEEKDAYS[e.preferredOff], acts("employees", e, e.name)]))}
        {sec === "pods" && <>{table(["Name", "Lead", "People", "Brands"], cfg.pods.map((p) => [p.name, p.leadId ? n.emp(p.leadId) : "Nobody", cfg.employees.filter((e) => e.podId === p.id).length, cfg.brands.filter((x) => x.podId === p.id).length, acts("pods", p, `${p.name} pod`)]))}{add("pods")}</>}
        {sec === "processes" && <>{table(["Name", "Short name", "Brands using it"], cfg.processes.map((p) => [p.name, p.short, cfg.brandProcesses.filter((w) => w.processId === p.id).length, acts("processes", p, p.name)]))}{add("processes")}</>}
        {sec === "shifts" && <>{table(["Name", "Starts", "Ends"], cfg.shifts.map((x) => [x.name, x.start, x.end, acts("shifts", x, `${x.name} shift`)]))}{add("shifts")}</>}
        {sec === "holidays" && <>{table(["Date", "Name", "Applies to"], [...cfg.holidays].sort((x, y) => x.date.localeCompare(y.date)).map((h) => [`${fmtDay(h.date)} ${h.date.slice(0, 4)}`, h.name, h.brandId ? n.brand(h.brandId) : "Whole company", acts("holidays", h, h.name)]))}{add("holidays")}</>}
        {sec === "settings" && <><dl className="rules">{FORMS.settings.fields.map((f) => { const v = st[f.key as keyof typeof st]; return <div key={f.key}><dt>{f.label}</dt><dd>{typeof v === "boolean" ? (v ? "Yes" : "No") : v}</dd></div>; })}</dl>{ctx.canEdit && <button className="btn" onClick={() => edit("settings", st)}>Edit rules</button>}</>}
      </section>
      {ed && <Editor key={ed.row.id} ctx={ctx} {...ed} onClose={() => setEd(null)} />}
    </div>);
}
