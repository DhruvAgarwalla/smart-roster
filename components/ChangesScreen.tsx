"use client";
import { useMemo, useState } from "react";
import type { Calendar, Leave } from "@/lib/types";
import { addDays, fmtDay, fmtMonth } from "@/lib/dates";
import { scenarios } from "@/lib/engine/change";
import { CALENDAR, leaveText, names, newId, plural, up } from "./ui";
import type { Ctx } from "./App";

export function ChangesScreen(ctx: Ctx) {
  const { s, month, canEdit } = ctx, cfg = s.config, n = names(cfg), lead = !canEdit;
  const team = useMemo(() => cfg.employees.filter((e) => !lead || e.podId === s.session.podId).sort((a, b) => a.name.localeCompare(b.name)), [cfg, lead, s.session.podId]);
  const first = month + "-15";
  const [who, setWho] = useState(team[0]?.id ?? ""), [from, setFrom] = useState(first), [to, setTo] = useState(first), [reason, setReason] = useState("");
  const [brand, setBrand] = useState(cfg.brands[0]?.id ?? ""), [work, setWork] = useState(""), [start, setStart] = useState(first), [cal, setCal] = useState<Calendar | "">("365"), [min, setMin] = useState("");
  const cases = useMemo(() => (canEdit && s.roster ? scenarios(cfg, month, s.roster.cells, s.carry) : []), [canEdit, cfg, month, s]);
  const leaves = cfg.leaves.filter((l) => team.some((e) => e.id === l.employeeId)).sort((a, b) => (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) || b.startDate.localeCompare(a.startDate));
  const row = (status: Leave["status"]): Leave => ({ id: newId("l"), employeeId: who, startDate: from, endDate: to, status, reason });
  const approve = (l: Leave) => ctx.preview({ title: `Leave for ${n.emp(l.employeeId)}, ${leaveText(l, fmtDay)}`, detail: "", focusDate: l.startDate, changes: [up("leaves", { ...l, status: "approved" })] });
  const hasRoster = (d: string) => s.rosters.some((r) => r.month === d.slice(0, 7));
  const bad = !who || !from || !to || to < from;
  const works = cfg.brandProcesses.filter((b) => b.brandId === brand && (!work || b.id === work));
  return (
    <div className="stack">
      {canEdit && <section><h2>Try a change</h2><p className="muted">Each one is worked out from the {fmtMonth(month)} roster. Nothing is saved until you choose to.</p>
        {cases.length ? <div className="cases">{cases.map((c) => <button key={c.title} disabled={!!ctx.busy} onClick={() => ctx.preview(c)}><strong>{c.title}</strong><span>{c.detail}</span></button>)}</div> : <p>Generate a roster for {fmtMonth(month)} first.</p>}</section>}
      <div className="cols">
        <section><h2>{canEdit ? "Record leave" : "Request leave"}</h2>
          <form className="form" onSubmit={(e) => { e.preventDefault(); if (canEdit) { if (hasRoster(from)) void approve(row("approved")); else void ctx.saveChanges([up("leaves", row("approved"))], `Leave for ${n.emp(who)}`); } else void ctx.saveChanges([up("leaves", row("pending"))], `Leave request for ${n.emp(who)}`); }}>
            <label className="field">Person<select value={who} onChange={(e) => setWho(e.target.value)}>{team.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
            <div className="pair"><label className="field">First day<input type="date" required value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} /></label><label className="field">Last day<input type="date" required min={from} value={to} onChange={(e) => setTo(e.target.value)} /></label></div>
            <label className="field">Reason<input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Optional" /></label>
            <button className="btn primary" disabled={bad || !!ctx.busy}>{canEdit ? (hasRoster(from) ? "Check the impact" : "Save leave") : "Send request"}</button>
          </form></section>
        {canEdit && <section><h2>Change a brand's cover</h2>
          <form className="form" onSubmit={(e) => { e.preventDefault(); void ctx.preview({ title: `New cover for ${n.brand(brand)} from ${fmtDay(start)}`, detail: "", focusDate: start, changes: works.map((b) => up("coverageOverrides", { id: newId("o"), brandProcessId: b.id, startDate: start, endDate: null, calendar: cal || null, minStaff: min === "" ? null : Number(min), note: "" })) }); }}>
            <div className="pair"><label className="field">Brand<select value={brand} onChange={(e) => { setBrand(e.target.value); setWork(""); }}>{[...cfg.brands].sort((a, b) => a.name.localeCompare(b.name)).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
              <label className="field">Process<select value={work} onChange={(e) => setWork(e.target.value)}><option value="">All of its processes</option>{cfg.brandProcesses.filter((b) => b.brandId === brand).map((b) => <option key={b.id} value={b.id}>{n.proc(b.processId)}</option>)}</select></label></div>
            <div className="pair"><label className="field">Open on<select value={cal} onChange={(e) => setCal(e.target.value as Calendar | "")}><option value="">No change</option>{Object.entries(CALENDAR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="field">People needed<input type="number" min={0} max={20} value={min} placeholder="No change" onChange={(e) => setMin(e.target.value)} /></label></div>
            <label className="field">Starts on<input type="date" required value={start} onChange={(e) => setStart(e.target.value)} /></label>
            <button className="btn primary" disabled={!works.length || !start || (!cal && min === "") || !!ctx.busy}>Check the impact</button>
          </form></section>}
      </div>
      <section><h2>Leave</h2>
        {leaves.length ? <div className="tablewrap"><table className="list"><thead><tr><th>Person</th><th>Dates</th><th>Reason</th><th>Status</th>{canEdit && <th><span className="sr">Actions</span></th>}</tr></thead><tbody>{leaves.map((l) => <tr key={l.id}><td>{n.emp(l.employeeId)}</td><td>{leaveText(l, fmtDay)}</td><td>{l.reason}</td><td><span className={`tag ${l.status}`}>{{ pending: "Waiting", approved: "Approved", rejected: "Declined" }[l.status]}</span></td>
          {canEdit && <td className="acts">{l.status === "pending" && <><button className="btn" disabled={!!ctx.busy} onClick={() => (hasRoster(l.startDate) ? approve(l) : ctx.saveChanges([up("leaves", { ...l, status: "approved" })], `Approved leave for ${n.emp(l.employeeId)}`))}>{hasRoster(l.startDate) ? "Check and approve" : "Approve"}</button><button className="btn" disabled={!!ctx.busy} onClick={() => ctx.saveChanges([up("leaves", { ...l, status: "rejected" })], `Declined leave for ${n.emp(l.employeeId)}`)}>Decline</button></>}
            {l.status === "approved" && <button className="btn" disabled={!!ctx.busy} onClick={() => hasRoster(l.startDate) ? ctx.preview({ title: `Cancelled leave for ${n.emp(l.employeeId)}`, detail: "", focusDate: l.startDate, changes: [{ table: "leaves", op: "delete", row: { id: l.id } }] }) : ctx.saveChanges([{ table: "leaves", op: "delete", row: { id: l.id } }], `Cancelled leave for ${n.emp(l.employeeId)}`)}>Cancel leave</button>}</td>}</tr>)}</tbody></table></div> : <p>No leave recorded.</p>}</section>
      {canEdit && <CompOffs {...ctx} />}
    </div>);
}

function CompOffs(ctx: Ctx) {
  const cfg = ctx.s.config, n = names(cfg), [dates, setDates] = useState<Record<string, string>>({});
  const list = [...cfg.compOffs].sort((a, b) => Number(!!a.usedOn) - Number(!!b.usedOn) || a.expiresOn.localeCompare(b.expiresOn));
  return <section><h2>Comp-offs</h2><p className="muted">{plural(list.filter((c) => !c.usedOn).length, "credit")} not used yet. Credits are added when you publish a month with a public holiday.</p>
    {list.length > 0 && <div className="tablewrap"><table className="list"><thead><tr><th>Person</th><th>Earned</th><th>Use by</th><th>Day off</th></tr></thead><tbody>{list.map((c) => { const d = dates[c.id] ?? ""; return <tr key={c.id}><td>{n.emp(c.employeeId)}</td><td>{fmtDay(c.earnedOn)}</td><td>{fmtDay(c.expiresOn)}</td><td className="acts">{c.usedOn ? fmtDay(c.usedOn) : <><input type="date" aria-label={`Comp-off date for ${n.emp(c.employeeId)}`} min={addDays(c.earnedOn, 1)} max={c.expiresOn} value={d} onChange={(e) => setDates({ ...dates, [c.id]: e.target.value })} /><button className="btn" disabled={!d || d <= c.earnedOn || d > c.expiresOn || !!ctx.busy} onClick={() => { const ch = [up("compOffs", { ...c, usedOn: d })]; if (ctx.s.rosters.some((r) => r.month === d.slice(0, 7))) void ctx.preview({ title: `Comp-off for ${n.emp(c.employeeId)} on ${fmtDay(d)}`, detail: "", focusDate: d, changes: ch }); else void ctx.saveChanges(ch, `Comp-off for ${n.emp(c.employeeId)}`); }}>Check the impact</button></>}</td></tr>; })}</tbody></table></div>}</section>;
}
