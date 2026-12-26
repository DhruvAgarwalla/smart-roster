"use client";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import type { Cell, Config, Employee, Issue } from "@/lib/types";
import { daysOfMonth, fmtDay, fmtMonth, weekday } from "@/lib/dates";
import { coverTier, holidayName, isAssigned, requiredStaff, shiftFor, TIER_LABEL } from "@/lib/engine/demand";
import { gapGroups, patchCells, reliefCheck, suggest, type GapGroup } from "@/lib/engine/change";
import { validate } from "@/lib/engine/validate";
import { names, plural, STATUS } from "./ui";
import type { Ctx } from "./App";

type View = "company" | "pod" | "brand" | "process" | "employee";
const VIEWS: [View, string][] = [["company", "Company"], ["pod", "Pod"], ["brand", "Brand"], ["process", "Process"], ["employee", "Employee"]];
type Panel = { kind: "issues" } | { kind: "gap"; gap: GapGroup } | { kind: "cell"; e: string; d: string } | { kind: "day"; d: string };

const ROLE = { member: "", reliever: "Reliever", lead: "Pod lead" };
const initials = (s: string) => s.replace(/[^A-Za-z ]/g, "").split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

/** How one day looks in the grid: ordinary work is blank, covering for someone shows the brand, days off show a letter. */
function look(cfg: Config, id: string, d: string, c: Cell | undefined) {
  if (!c) return { cls: "na", text: "", tip: "No data" };
  const n = names(cfg);
  if (c.status !== "work") return { cls: c.status, text: STATUS[c.status].letter, tip: STATUS[c.status].name };
  const extra = c.duties.filter((b) => !isAssigned(cfg, id, b, d, "owner")), tip = n.duties(c.duties).join(", ") || "Working, on standby";
  if (extra.length) return { cls: "cover", text: initials(n.brand(cfg.brandProcesses.find((b) => b.id === extra[0])?.brandId ?? "")), tip: `Covering: ${tip}` };
  return { cls: c.duties.length ? "work" : "standby", text: c.duties.length ? "" : "·", tip };
}

const PersonRow = memo(function PersonRow({ cfg, e, row, days, bad, onCell, sel }: { cfg: Config; e: Employee; row: Record<string, Cell>; days: string[]; bad: string; onCell: (e: string, d: string) => void; sel: string }) {
  const badDays = new Set(bad.split(","));
  return (
    <tr><th scope="row" title={e.name}>{e.name}{ROLE[e.role] && <small>{ROLE[e.role]}</small>}</th>
      {days.map((d) => { const l = look(cfg, e.id, d, row?.[d]); return (
        <td key={d} className={weekday(d) === 0 ? "sun" : ""}><button className={`c ${l.cls}${row?.[d]?.pinned ? " pin" : ""}${badDays.has(d) ? " bad" : ""}${sel === d ? " sel" : ""}`} title={`${e.name}, ${fmtDay(d)}: ${l.tip}`} aria-label={`${e.name}, ${fmtDay(d)}: ${l.tip}`} onClick={() => onCell(e.id, d)}>{l.text}</button></td>); })}
    </tr>);
});

export function RosterScreen(ctx: Ctx) {
  const { cfg, month, cells, issues, open, canEdit, focus, s } = ctx;
  const [view, setView] = useState<View>(s.session.role === "lead" ? "pod" : "company");
  const [pod, setPod] = useState(s.session.podId ?? cfg.pods[0]?.id ?? ""), [brand, setBrand] = useState(""), [proc, setProc] = useState(cfg.processes[0]?.id ?? ""), [person, setPerson] = useState(cfg.employees.find((e) => e.role === "member")?.id ?? "");
  const [panel, setPanel] = useState<Panel>(focus ? { kind: "day", d: focus } : { kind: "issues" });
  useEffect(() => { setPanel(focus ? { kind: "day", d: focus } : { kind: "issues" }); }, [focus]);
  const days = useMemo(() => daysOfMonth(month), [month]);
  const groups = useMemo(() => gapGroups(open), [open]);
  const gapsByDay = useMemo(() => { const m: Record<string, number> = {}; for (const i of open) if (i.date && i.missing) m[i.date] = (m[i.date] ?? 0) + i.missing; return m; }, [open]);
  const badBy = useMemo(() => { const m: Record<string, string> = {}; for (const i of open) if (i.employeeId && i.date) m[i.employeeId] = (m[i.employeeId] ? m[i.employeeId] + "," : "") + i.date; return m; }, [open]);
  const spare = useMemo(() => Object.fromEntries(days.map((d) => { const r = cfg.employees.filter((e) => e.role === "reliever" && cells?.[e.id]?.[d]?.status === "work"); return [d, { on: r.length, free: r.filter((e) => !cells![e.id][d].duties.length).length }]; })), [cfg, cells, days]);
  const onCell = useCallback((e: string, d: string) => setPanel({ kind: "cell", e, d }), []);

  if (!cells) return <Empty {...ctx} />;
  const head = (label: string) => (
    <thead><tr><th scope="col">{label}</th>{days.map((d) => <th key={d} scope="col" className={`${weekday(d) === 0 ? "sun " : ""}${holidayName(cfg, d) ? "hol" : ""}`}><button title={`${fmtDay(d)}${holidayName(cfg, d) ? `, ${holidayName(cfg, d)}` : ""}: see who is working`} aria-pressed={"d" in panel && panel.d === d} onClick={() => setPanel({ kind: "day", d })}><span>{"SMTWTFS"[weekday(d)]}</span>{Number(d.slice(8))}</button></th>)}</tr>
      <tr className="strip"><th scope="row">Uncovered work</th>{days.map((d) => <td key={d}>{gapsByDay[d] ? <button className="gapn" aria-label={`${fmtDay(d)}: ${plural(gapsByDay[d], "gap")}`} onClick={() => setPanel({ kind: "day", d })}>{gapsByDay[d]}</button> : <span className="okdot" title="Covered" />}</td>)}</tr>
      <tr className="strip relief"><th scope="row">Relievers free</th>{days.map((d) => <td key={d} title={`${spare[d].free} free of ${spare[d].on} on duty`}><span className={spare[d].free ? "" : "none"}>{spare[d].free}</span></td>)}</tr></thead>);
  const people = (list: Employee[]) => list.map((e) => <PersonRow key={e.id} cfg={cfg} e={e} row={cells[e.id]} days={days} bad={badBy[e.id] ?? ""} onCell={onCell} sel={panel.kind === "cell" && panel.e === e.id ? panel.d : ""} />);
  const group = (title: string, body: React.ReactNode, key: string) => <tbody key={key}><tr className="group"><th colSpan={1} scope="rowgroup">{title}</th><td colSpan={days.length} /></tr>{body}</tbody>;
  const byRole = (a: Employee, b: Employee) => ["lead", "reliever", "member"].indexOf(a.role) - ["lead", "reliever", "member"].indexOf(b.role) || a.name.localeCompare(b.name);
  const podRows = (id: string) => { const p = cfg.pods.find((x) => x.id === id); return p ? group(`${p.name} pod`, people(cfg.employees.filter((e) => e.podId === id).sort(byRole)), id) : null; };
  const n = names(cfg);
  const workRow = (b: Config["brandProcesses"][number], label: string) => (
    <tr key={b.id}><th scope="row" title={label}>{label}</th>{days.map((d) => {
      const need = requiredStaff(cfg, b, d), on = cfg.employees.filter((e) => cells[e.id]?.[d]?.duties.includes(b.id)), short = on.length < need;
      const tip = `${n.work(b.id)}, ${fmtDay(d)}: ${need ? `${on.length} of ${need} needed${on.length ? ` (${on.map((e) => e.name).join(", ")})` : ""}` : "closed"}`;
      return <td key={d} className={weekday(d) === 0 ? "sun" : ""}><button className={`c ${!need ? "closed" : short ? "gap" : on.some((e) => !isAssigned(cfg, e.id, b.id, d, "owner")) ? "cover" : "work"}`} title={tip} aria-label={tip} onClick={() => setPanel(short ? { kind: "gap", gap: groups.find((g) => g.date === d && g.brandId === b.brandId) ?? { date: d, brandId: b.brandId, bpIds: [b.id] } } : { kind: "day", d })}>{!need ? "" : short ? "!" : on.length > 1 ? on.length : initials(on[0]?.name ?? "")}</button></td>; })}</tr>);
  const brandBody = (id: string) => { const b = cfg.brands.find((x) => x.id === id)!; return group(b.name, <>{cfg.brandProcesses.filter((x) => x.brandId === id).map((x) => workRow(x, n.proc(x.processId)))}{brand && people(cfg.employees.filter((e) => cfg.assignments.some((a) => a.employeeId === e.id && cfg.brandProcesses.find((x) => x.id === a.brandProcessId)?.brandId === id)))}</>, id); };

  return (
    <div className="roster-layout">
      <section className="board" aria-label="Roster">
        <div className="toolbar">
          <div className="seg" role="group" aria-label="View">{VIEWS.map(([v, l]) => <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{l}</button>)}</div>
          {view === "pod" && <select aria-label="Pod" value={pod} onChange={(e) => setPod(e.target.value)}>{cfg.pods.map((p) => <option key={p.id} value={p.id}>{p.name}, led by {p.leadId ? n.emp(p.leadId) : "nobody"}</option>)}</select>}
          {view === "brand" && <select aria-label="Brand" value={brand} onChange={(e) => setBrand(e.target.value)}><option value="">All brands</option>{[...cfg.brands].sort((a, b) => a.name.localeCompare(b.name)).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
          {view === "process" && <select aria-label="Process" value={proc} onChange={(e) => setProc(e.target.value)}>{cfg.processes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
          {view === "employee" && <select aria-label="Employee" value={person} onChange={(e) => setPerson(e.target.value)}>{[...cfg.employees].sort((a, b) => a.name.localeCompare(b.name)).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>}
          <Legend work={view === "brand" || view === "process"} />
        </div>
        {view === "employee" ? <PersonMonth ctx={ctx} id={person} days={days} onCell={onCell} /> :
          <div className="gridwrap" tabIndex={0} aria-label="Month grid, scrolls sideways"><table className="grid">{head(view === "brand" || view === "process" ? "Work" : "Person")}
            {view === "company" && cfg.pods.map((p) => podRows(p.id))}
            {view === "pod" && podRows(pod)}
            {view === "brand" && (brand ? [brandBody(brand)] : [...cfg.brands].sort((a, b) => a.name.localeCompare(b.name)).map((b) => brandBody(b.id)))}
            {view === "process" && group(n.proc(proc), cfg.brandProcesses.filter((b) => b.processId === proc).sort((a, b) => n.brand(a.brandId).localeCompare(n.brand(b.brandId))).map((b) => workRow(b, n.brand(b.brandId))), proc)}
          </table></div>}
      </section>
      <aside className="panel" aria-label="Details">
        {panel.kind !== "issues" && <button className="back" onClick={() => setPanel({ kind: "issues" })}>‹ All issues</button>}
        {panel.kind === "issues" && <Issues ctx={ctx} issues={issues} groups={groups} open={setPanel} />}
        {panel.kind === "gap" && <Gap ctx={ctx} gap={panel.gap} done={() => setPanel({ kind: "issues" })} />}
        {panel.kind === "day" && <Day ctx={ctx} d={panel.d} groups={groups.filter((g) => g.date === panel.d)} open={setPanel} />}
        {panel.kind === "cell" && cfg.employees.some((e) => e.id === panel.e) && <CellEditor key={panel.e + panel.d} ctx={ctx} e={cfg.employees.find((e) => e.id === panel.e)!} d={panel.d} canEdit={canEdit} />}
      </aside>
    </div>);
}

function Legend({ work }: { work: boolean }) {
  const items = work ? [["work", "PN", "Covered by owner"], ["cover", "PN", "Covered by someone else"], ["gap", "!", "Uncovered"], ["closed", "", "Closed"]] : [["work", "", "Own work"], ["cover", "PP", "Covering another brand"], ["standby", "·", "Standby"], ["off", "O", "Weekly off"], ["leave", "L", "Leave"], ["comp", "C", "Comp-off"], ["holiday", "H", "Holiday"]];
  return <ul className="legend" aria-label="Key">{items.map(([c, t, l]) => <li key={l}><i className={`c ${c}`}>{t}</i>{l}</li>)}</ul>;
}

function Empty({ cfg, month, generate, busy, canEdit }: Ctx) {
  const r = reliefCheck(cfg, month), short = r.available < r.needed;
  return (
    <section className="empty"><h2>No roster for {fmtMonth(month)} yet</h2>
      <p>{r.soleOwners} people have work that nobody else on their brand can cover. Their days off need about <b>{r.needed} days</b> of relief this month. {r.relievers ? <>Your {plural(r.relievers, "reliever")} can give about <b>{r.available}</b>.</> : <>You have no relievers.</>}</p>
      {short && <p className="error">Relief is short. Expect gaps, or more work for trained colleagues. Add a reliever in Setup or train more people first.</p>}
      {canEdit ? <button className="btn primary big" disabled={!!busy} onClick={generate}>{busy === "generate" ? "Planning the month…" : `Generate ${fmtMonth(month)}`}</button> : <p className="muted">The operations manager has not generated this month.</p>}
    </section>);
}

function Issues({ ctx, issues, groups, open }: { ctx: Ctx; issues: Issue[]; groups: GapGroup[]; open: (p: Panel) => void }) {
  const n = names(ctx.cfg), rules = ctx.open.filter((i) => !i.missing), warn = issues.filter((i) => i.severity === "warning"), pref = issues.filter((i) => i.severity === "preference");
  const okd = ctx.s.roster?.accepted.filter((a) => issues.some((i) => i.key === a.key)) ?? [];
  const relief = reliefCheck(ctx.cfg, ctx.month);
  const item = (i: Issue) => <li key={i.key}><button onClick={() => i.employeeId && i.date && open({ kind: "cell", e: i.employeeId, d: i.date })} disabled={!i.employeeId || !i.date}>{i.date && <b>{fmtDay(i.date)}</b>}<span>{i.message}</span></button></li>;
  return <>
    <h2>{groups.length || rules.length ? "Needs attention" : "Ready"}</h2>
    {!groups.length && !rules.length && <p>Every brand and process has its required cover, and no mandatory rule is broken.</p>}
    {groups.length > 0 && <><ul className="issues">{groups.map((g) => <li key={g.date + g.brandId}><button className="isgap" onClick={() => open({ kind: "gap", gap: g })}><b>{fmtDay(g.date)}</b><span>{n.brand(g.brandId)}: {[...new Set(g.bpIds)].map((id) => n.short(ctx.cfg.brandProcesses.find((b) => b.id === id)!.processId)).join(", ")} uncovered</span></button></li>)}</ul>
      {ctx.canEdit && !ctx.draft && <button className="btn" disabled={!!ctx.busy} onClick={ctx.fixAll}>{ctx.busy === "fix" ? "Finding fixes…" : "Fix all gaps"}</button>}</>}
    {rules.length > 0 && <><h3>Broken rules</h3><ul className="issues">{rules.map(item)}</ul></>}
    {okd.length > 0 && <details><summary>{plural(okd.length, "accepted issue")}</summary><ul className="plain">{okd.map((a) => <li key={a.key}>{issues.find((i) => i.key === a.key)!.message} <em>{a.reason}</em></li>)}</ul></details>}
    {warn.length > 0 && <details open><summary>{plural(warn.length, "warning")}</summary><ul className="issues">{warn.map(item)}</ul></details>}
    {pref.length > 0 && <details><summary>{plural(pref.length, "preference")} not met</summary><p className="muted">These never block publishing. Required cover comes first.</p><ul className="issues">{pref.map(item)}</ul></details>}
    <h3>Relief this month</h3>
    <div className="meter" role="img" aria-label={`${relief.needed} relief days needed, ${relief.available} available`}><i style={{ width: `${Math.min(100, (relief.needed / Math.max(1, relief.available, relief.needed)) * 100)}%` }} className={relief.needed > relief.available ? "over" : ""} /></div>
    <p className="muted">About {relief.needed} days needed for owners' days off, {relief.available} available from {plural(relief.relievers, "reliever")}.</p>
  </>;
}

function Gap({ ctx, gap, done }: { ctx: Ctx; gap: GapGroup; done: () => void }) {
  const { cfg, month, cells, s, draft } = ctx, n = names(cfg);
  const r = useMemo(() => suggest(cfg, month, cells!, s.carry, gap, draft?.notBefore), [cfg, month, cells, s.carry, gap, draft?.notBefore]);
  const now = gapGroups(ctx.open).find((g) => g.date === gap.date && g.brandId === gap.brandId);
  if (!now) return <><h2>Covered</h2><p>{n.brand(gap.brandId)} now has the cover it needs on {fmtDay(gap.date)}.</p><button className="btn" onClick={done}>Back to issues</button></>;
  const why = [...new Set(ctx.open.filter((i) => i.date === gap.date && i.brandId === gap.brandId && i.missing).map((i) => i.message.split(": ").slice(1).join(": ")))];
  return <>
    <h2>{n.brand(gap.brandId)}, {fmtDay(gap.date)}</h2>
    <p>{[...new Set(now.bpIds)].map((id) => n.proc(cfg.brandProcesses.find((b) => b.id === id)!.processId)).join(", ")} {now.bpIds.length > 1 ? "have" : "has"} no cover. {why.join(" ")}</p>
    {r.options.length ? <><h3>Ways to cover it, best first</h3><ol className="options">{r.options.slice(0, 6).map((o, k) => <li key={o.id} className={k ? "" : "best"}><strong>{o.who}</strong><span className="muted">{o.how}</span><p>{o.cost}</p>
      {ctx.canEdit && <button className={k ? "btn" : "btn primary"} onClick={() => ctx.edit(patchCells(cells!, o.patches), `Covered ${n.brand(gap.brandId)} on ${fmtDay(gap.date)}`)}>Use this fix</button>}</li>)}</ol></>
      : <p className="error">Nobody can cover this without breaking a mandatory rule. Move the work, ask the client to accept a gap, or publish with a reason.</p>}
    {r.rejected.length > 0 && <details open={!r.options.length}><summary>{plural(r.rejected.length, "person", "people")} ruled out</summary><ul className="plain">{r.rejected.map((x) => <li key={x.name}><b>{x.name}</b> <span className="muted">{x.role}</span><br />{x.reason[0].toUpperCase() + x.reason.slice(1)}</li>)}</ul></details>}
  </>;
}

function Day({ ctx, d, groups, open }: { ctx: Ctx; d: string; groups: GapGroup[]; open: (p: Panel) => void }) {
  const { cfg, cells } = ctx, n = names(cfg), hol = holidayName(cfg, d);
  const at = (st: Cell["status"][]) => cfg.employees.filter((e) => st.includes(cells![e.id]?.[d]?.status));
  const working = at(["work"]), openBrands = cfg.brands.filter((b) => cfg.brandProcesses.some((x) => x.brandId === b.id && requiredStaff(cfg, x, d) > 0)).sort((a, b) => a.name.localeCompare(b.name));
  return <>
    <h2>{fmtDay(d)}{hol ? `, ${hol}` : ""}</h2>
    <p>{plural(working.length, "person", "people")} working. {openBrands.length} of {cfg.brands.length} brands open.</p>
    {groups.length > 0 && <ul className="issues">{groups.map((g) => <li key={g.brandId}><button className="isgap" onClick={() => open({ kind: "gap", gap: g })}><b>Uncovered</b><span>{n.brand(g.brandId)}: {[...new Set(g.bpIds)].map((id) => n.short(cfg.brandProcesses.find((b) => b.id === id)!.processId)).join(", ")}</span></button></li>)}</ul>}
    <h3>Away</h3>
    <ul className="plain">{(["off", "leave", "comp", "holiday", "unavailable"] as const).map((st) => { const l = at([st]); return l.length ? <li key={st}><b>{STATUS[st].name}</b> {l.map((e) => e.name).join(", ")}</li> : null; })}</ul>
    <h3>Brands open</h3>
    <ul className="plain brands">{openBrands.map((b) => { const by = new Map<string, string[]>(); for (const x of cfg.brandProcesses.filter((x) => x.brandId === b.id && requiredStaff(cfg, x, d) > 0)) { const on = working.filter((e) => cells![e.id][d].duties.includes(x.id)); for (const e of on.length ? on.map((e) => e.name) : ["Uncovered"]) by.set(e, [...(by.get(e) ?? []), n.short(x.processId)]); }
      return <li key={b.id}><b>{b.name}</b> {[...by].map(([w, p]) => <span key={w} className={w === "Uncovered" ? "error" : ""}>{w} ({p.join(", ")})</span>)}</li>; })}</ul>
  </>;
}

function CellEditor({ ctx, e, d, canEdit }: { ctx: Ctx; e: Employee; d: string; canEdit: boolean }) {
  const { cfg, cells, month, s } = ctx, n = names(cfg), cell = cells![e.id]?.[d];
  const [status, setStatus] = useState<Cell["status"]>(cell?.status ?? "work"), [duties, setDuties] = useState(cell?.duties ?? []), [shift, setShift] = useState(cell?.shiftId ?? ""), [pinned, setPinned] = useState(true);
  const fixed = !cell || ["leave", "comp", "na", "unavailable"].includes(cell.status);
  const choices = cfg.brandProcesses.filter((b) => requiredStaff(cfg, b, d) > 0 && coverTier(cfg, e, b, d) !== null).sort((a, b) => coverTier(cfg, e, a, d)! - coverTier(cfg, e, b, d)! || n.work(a.id).localeCompare(n.work(b.id)));
  const next: Cell = { status, duties: status === "work" ? duties : [], shiftId: status === "work" ? shift || shiftFor(cfg, e, cfg.brandProcesses.filter((b) => duties.includes(b.id))) || e.shiftId : null, ...(pinned ? { pinned: true } : {}) };
  const changed = !fixed && (next.status !== cell.status || next.duties.join() !== cell.duties.join() || next.shiftId !== cell.shiftId);
  const effect = useMemo(() => { if (!changed) return null; const after = validate(cfg, month, patchCells(cells!, [{ employeeId: e.id, date: d, cell: next }]), s.carry), b = new Set(ctx.issues.map((i) => i.key)), a = new Set(after.map((i) => i.key)); return { added: after.filter((i) => !b.has(i.key)), gone: ctx.issues.filter((i) => !a.has(i.key)) }; }, [changed, status, duties, shift]); // eslint-disable-line
  const load = cfg.brandProcesses.filter((b) => duties.includes(b.id)).reduce((t, b) => t + b.load, 0), max = cfg.settings[0].maxLoad;
  return <>
    <h2>{e.name}, {fmtDay(d)}</h2>
    <p>{STATUS[cell?.status ?? "na"].name}{cell?.status === "work" ? `, ${cfg.shifts.find((x) => x.id === cell.shiftId)?.name ?? "no"} shift` : ""}{cell?.pinned ? ", fixed by hand" : ""}. {cell?.duties.length ? n.duties(cell.duties).join(", ") : ""}</p>
    {fixed ? <p className="muted">Leave, comp-offs and unavailable days are set in Changes and Setup.</p> : canEdit && <>
      <div className="seg" role="group" aria-label="Status">{(["work", "off", "holiday"] as const).map((x) => <button key={x} aria-pressed={status === x} onClick={() => setStatus(x)}>{STATUS[x].name}</button>)}</div>
      {status === "work" && <>
        <label className="field">Shift<select value={shift} onChange={(x) => setShift(x.target.value)}><option value="">Choose for me</option>{cfg.shifts.map((x) => <option key={x.id} value={x.id}>{x.name}, {x.start} to {x.end}</option>)}</select></label>
        <h3>Work, {load}% of a day{load > max ? `, over the ${max}% limit` : ""}</h3>
        <ul className="checks">{choices.map((b) => <li key={b.id}><label><input type="checkbox" checked={duties.includes(b.id)} onChange={(x) => setDuties(x.target.checked ? [...duties, b.id] : duties.filter((i) => i !== b.id))} /><span>{n.work(b.id)}</span><small>{b.load}%, {TIER_LABEL[coverTier(cfg, e, b, d)!].toLowerCase()}</small></label></li>)}</ul></>}
      <label className="check"><input type="checkbox" checked={pinned} onChange={(x) => setPinned(x.target.checked)} />Keep this day fixed when planning again</label>
      {effect && <div className="effect"><h3>If you apply this</h3>{!effect.added.length && !effect.gone.length && <p>No rule or cover changes.</p>}
        <ul className="plain">{effect.added.map((i) => <li key={i.key} className={i.severity === "mandatory" ? "error" : ""}>{i.severity === "mandatory" ? "New problem: " : "Note: "}{i.message}</li>)}{effect.gone.map((i) => <li key={i.key} className="good">Solved: {i.message}</li>)}</ul></div>}
      <button className="btn primary" disabled={!changed} onClick={() => ctx.edit(patchCells(cells!, [{ employeeId: e.id, date: d, cell: next }]), `Edited ${e.name} on ${fmtDay(d)}`)}>Apply</button>
    </>}
  </>;
}

function PersonMonth({ ctx, id, days, onCell }: { ctx: Ctx; id: string; days: string[]; onCell: (e: string, d: string) => void }) {
  const { cfg, cells } = ctx, e = cfg.employees.find((x) => x.id === id), n = names(cfg);
  if (!e) return <p>Choose a person.</p>;
  const row = cells![id] ?? {}, count = (st: Cell["status"]) => days.filter((d) => row[d]?.status === st).length;
  const own = n.duties([...new Set(cfg.assignments.filter((a) => a.employeeId === id && a.kind === "owner").map((a) => a.brandProcessId))]);
  return (
    <div className="person">
      <h2>{e.name}</h2><p>{ROLE[e.role] || "Team member"}, {cfg.pods.find((p) => p.id === e.podId)?.name} pod. {own.length ? `Owns ${own.join(", ")}.` : e.role === "reliever" ? "Covers for people who are away." : ""}</p>
      <dl className="facts">{([["work", "Working days"], ["off", "Weekly offs"], ["leave", "Leave"], ["comp", "Comp-offs"], ["holiday", "Holidays"]] as const).map(([k, l]) => <div key={k}><dt>{l}</dt><dd>{count(k)}</dd></div>)}</dl>
      <div className="calendar">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((x) => <b key={x}>{x}</b>)}{Array.from({ length: (weekday(days[0]) + 6) % 7 }, (_, i) => <span key={"x" + i} />)}
        {days.map((d) => { const l = look(cfg, id, d, row[d]), c = row[d]; return <button key={d} className={`c ${l.cls}`} onClick={() => onCell(id, d)}><strong>{Number(d.slice(8))}</strong><span>{c?.status === "work" ? n.duties(c.duties).join(", ") || "Standby" : c ? STATUS[c.status].name : ""}</span></button>; })}</div>
    </div>);
}
