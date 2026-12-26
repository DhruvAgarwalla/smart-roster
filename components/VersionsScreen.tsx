"use client";
import { useState } from "react";
import type { Roster } from "@/lib/types";
import { fmtDay } from "@/lib/dates";
import { diffCells } from "@/lib/engine/change";
import { api, exportCsv, names, plural, STATUS } from "./ui";
import type { Ctx } from "./App";

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export function VersionsScreen(ctx: Ctx) {
  const { s, month } = ctx, n = names(s.config), mine = s.rosters.filter((r) => r.month === month).reverse();
  const [cmp, setCmp] = useState<{ a: Roster; b: Roster } | null>(null), [busy, setBusy] = useState(false);
  const get = async (id: string) => (await api<{ roster: Roster }>(`/api/roster?id=${encodeURIComponent(id)}`)).roster;
  const act = async (f: () => Promise<void>) => { setBusy(true); try { await f(); } catch (e) { ctx.say((e as Error).message, true); } setBusy(false); };
  const diff = cmp ? diffCells(cmp.a.cells, cmp.b.cells) : [];
  const text = (c?: { status: keyof typeof STATUS; duties: string[] }) => (!c ? "nothing" : c.status === "work" ? n.duties(c.duties).join(", ") || "Standby" : STATUS[c.status].name);
  return <div className="stack">
    <section><h2>Versions</h2>{mine.length ? <div className="tablewrap"><table className="list"><thead><tr><th>Version</th><th>Status</th><th>Last change</th><th>Created</th><th><span className="sr">Actions</span></th></tr></thead><tbody>{mine.map((r, i) => <tr key={r.id}><td>{r.version}</td><td><span className={`tag ${r.status}`}>{{ draft: "Draft", published: "Published", archived: "Replaced" }[r.status]}</span></td><td>{r.note}</td><td>{when(r.createdAt)}</td><td className="acts">
      {mine[i + 1] && <button className="btn" disabled={busy} onClick={() => act(async () => { const [a, b] = await Promise.all([get(mine[i + 1].id), get(r.id)]); setCmp({ a, b }); })}>See what changed</button>}
      <button className="btn" disabled={busy} onClick={() => act(async () => exportCsv(s.config, month, (await get(r.id)).cells, `v${r.version}`))}>Export CSV</button>
      {ctx.canEdit && r.status === "archived" && <button className="btn" disabled={busy || !!ctx.draft} onClick={() => act(async () => ctx.restore(await get(r.id)))}>Restore as draft</button>}</td></tr>)}</tbody></table></div> : <p>No versions for this month yet.</p>}</section>
    {cmp && <section><h2>Version {cmp.a.version} to version {cmp.b.version}</h2><p>{plural(diff.length, "day")} changed for {plural(new Set(diff.map((d) => d.employeeId)).size, "person", "people")}.</p>
      <div className="tablewrap tall"><table className="list"><thead><tr><th>Date</th><th>Person</th><th>Before</th><th>After</th></tr></thead><tbody>{diff.slice(0, 400).map((d) => <tr key={d.employeeId + d.date}><td>{fmtDay(d.date)}</td><td>{n.emp(d.employeeId)}</td><td>{text(d.from)}</td><td>{text(d.to)}</td></tr>)}</tbody></table></div></section>}
    <section><h2>Activity</h2>{s.log.length ? <ul className="plain log">{s.log.map((l) => <li key={l.id}><b>{l.action}</b> {l.detail} <span className="muted">{l.actor}, {when(l.at)}</span></li>)}</ul> : <p>No changes made yet.</p>}</section>
  </div>;
}
