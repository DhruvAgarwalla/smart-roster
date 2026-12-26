"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Cells, ChangeSet, Config, EntityChange, Issue, Roster } from "@/lib/types";
import { fmtMonth, monthOf, shiftMonth } from "@/lib/dates";
import { applyChanges, autoFix, diffCells, project } from "@/lib/engine/change";
import { validate } from "@/lib/engine/validate";
import { api, exportCsv, plural, type ServerState } from "./ui";
import { RosterScreen } from "./RosterScreen";
import { ChangesScreen } from "./ChangesScreen";
import { SetupScreen } from "./SetupScreen";
import { VersionsScreen } from "./VersionsScreen";
import { PublishDialog } from "./PublishDialog";

/** Unsaved work on the month: data edits, the roster they lead to, and the date before which nothing may move. */
export interface Draft { cfg: Config; cells: Cells; changes: EntityChange[]; title: string; notBefore: string; log: string[] }
export interface Ctx {
  s: ServerState; month: string; cfg: Config; cells: Cells | null; draft: Draft | null; issues: Issue[]; open: Issue[]; canEdit: boolean; focus: string | null;
  edit: (cells: Cells, title: string) => void; preview: (c: ChangeSet) => Promise<void>; saveChanges: (c: EntityChange[], note: string) => Promise<boolean>;
  restore: (r: Roster) => Promise<void>; fixAll: () => void; generate: () => Promise<void>; busy: string; say: (m: string, bad?: boolean) => void;
}
type Tab = "roster" | "changes" | "setup" | "versions";
const TABS: [Tab, string][] = [["roster", "Roster"], ["changes", "Changes"], ["setup", "Setup"], ["versions", "Versions"]];
const missing = (i: Issue[]) => i.reduce((n, x) => n + (x.missing ?? 0), 0);

export function App() {
  const [month, setMonth] = useState("2027-01"), [s, setS] = useState<ServerState | null>(null), [draft, setDraft] = useState<Draft | null>(null);
  const [tab, setTab] = useState<Tab>("roster"), [busy, setBusy] = useState("load"), [toast, setToast] = useState<{ m: string; bad?: boolean } | null>(null), [publishing, setPublishing] = useState(false), [focus, setFocus] = useState<string | null>(null), [failed, setFailed] = useState("");
  const latest = useRef(month);
  const say = useCallback((m: string, bad?: boolean) => setToast({ m, bad }), []);
  useEffect(() => { if (toast && !toast.bad) { const t = setTimeout(() => setToast(null), 5000); return () => clearTimeout(t); } }, [toast]);

  const load = useCallback(async (m: string) => {
    latest.current = m; setBusy("load"); setFailed("");
    try { const next = await api<ServerState>(`/api/state?month=${m}`); if (latest.current !== m) return null; setS(next); setMonth(m); setDraft(null); return next; }
    catch (e) { setFailed((e as Error).message); return null; } finally { setBusy(""); }
  }, []);
  useEffect(() => { void load("2027-01"); }, [load]);
  useEffect(() => { if (!draft) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener("beforeunload", f); return () => removeEventListener("beforeunload", f); }, [draft]);

  const cfg = draft?.cfg ?? s?.config ?? null, cells = draft?.cells ?? s?.roster?.cells ?? null;
  const savedIssues = useMemo(() => (s?.roster ? validate(s.config, month, s.roster.cells, s.carry) : []), [s, month]);
  const issues = useMemo(() => (cfg && cells ? (draft ? validate(cfg, month, cells, s!.carry) : savedIssues) : []), [cfg, cells, draft, month, s, savedIssues]);
  const accepted = useMemo(() => new Set(s?.roster?.accepted.map((a) => a.key)), [s]);
  const open = useMemo(() => issues.filter((i) => i.severity === "mandatory" && !accepted.has(i.key)), [issues, accepted]);
  const stale = useMemo(() => (s?.roster && !draft ? diffCells(s.roster.cells, project(s.config, month, s.roster.cells)).length : 0), [s, draft, month]);

  if (!s || !cfg) return <main className="boot">{failed ? <><p className="error">{failed}</p><button className="btn" onClick={() => load(month)}>Try again</button></> : <p>Opening the roster…</p>}</main>;
  const canEdit = s.session.role === "ops";
  const go = async (m: string) => { if (draft && !confirm("Discard your unsaved changes?")) return; setFocus(null); await load(m); };
  const run = async (name: string, f: () => Promise<void>) => { setBusy(name); try { await f(); } catch (e) { say((e as Error).message, true); } finally { setBusy(""); } };
  const from = s.roster ? { id: s.roster.id, rev: s.roster.rev } : null;

  const ctx: Ctx = {
    s, month, cfg, cells, draft, issues, open, canEdit, busy, say, focus,
    edit: (next, title) => setDraft((d) => ({ cfg, changes: d?.changes ?? [], notBefore: d?.notBefore ?? "", log: d?.log ?? [], title: d?.title ?? title, cells: next })),
    preview: async (c) => {
      if (draft && !confirm("Discard your unsaved changes?")) return;
      let st = s; const m = monthOf(c.focusDate);
      if (m !== month || draft) { const n = await load(m); if (!n) return; st = n; }
      const next = applyChanges(st.config, c.changes);
      if (!st.roster) { say(`There is no roster for ${fmtMonth(m)} yet. Save the change, then generate the month.`, true); return; }
      setDraft({ cfg: next, changes: c.changes, title: c.title, notBefore: c.focusDate, log: [], cells: project(next, m, st.roster.cells) });
      setFocus(c.focusDate); setTab("roster");
    },
    saveChanges: async (changes, note) => { let ok = false; await run("save", async () => { await api("/api/save", { changes, note }); await load(month); ok = true; say("Saved"); }); return ok; },
    restore: async (r) => run("save", async () => { await api("/api/save", { note: `Restored version ${r.version}`, roster: { month: r.month, cells: r.cells, from } }); await load(month); setTab("roster"); say(`Restored version ${r.version} as a draft`); }),
    fixAll: () => { if (!cells) return; setBusy("fix"); setTimeout(() => {
      const r = autoFix(cfg, month, cells, s.carry, draft?.notBefore), left = missing(validate(cfg, month, r.cells, s.carry));
      setDraft({ cfg, changes: draft?.changes ?? [], notBefore: draft?.notBefore ?? "", title: draft?.title ?? "Fixed coverage gaps", cells: r.cells, log: r.log }); setBusy("");
      say(left ? `${plural(left, "gap")} left with no valid fix. Open one to see why.` : "Every gap has a fix. Check the changes, then save.");
    }, 30); },
    generate: async () => run("generate", async () => { await api("/api/generate", { month, from }); await load(month); setFocus(null); say("Generated a draft"); }),
  };
  const save = () => run("save", async () => { await api("/api/save", { changes: draft!.changes, note: draft!.title, roster: { month, cells: draft!.cells, from } }); await load(month); say("Saved to the draft"); });
  const was = missing(savedIssues), now = missing(issues), moved = draft && s.roster ? diffCells(s.roster.cells, draft.cells).length : 0;

  return (
    <div className="app">
      <header className="top">
        <strong className="brandmark">Smart Roster</strong>
        <nav aria-label="Main">{TABS.map(([t, l]) => <button key={t} aria-current={tab === t ? "page" : undefined} onClick={() => setTab(t)}>{l}</button>)}</nav>
        <div className="who"><span>{canEdit ? "Operations manager" : "Pod lead, North"}</span>
          {canEdit && <button onClick={() => confirm("Reset all data to the original sample? Everyone's changes in this demo will be lost.") && run("save", async () => { await api("/api/reset", {}); await load("2027-01"); setTab("roster"); say("Sample data reset"); })}>Reset sample data</button>}
          <button onClick={async () => { await api("/api/logout", {}); location.reload(); }}>Sign out</button></div>
      </header>
      {s.temporary && <p className="notice">This copy has no database connected, so changes may disappear at any time. See the README to connect Supabase.</p>}

      {(tab === "roster" || tab === "versions") && <div className="monthbar">
        <button className="icon" aria-label="Previous month" disabled={!!busy} onClick={() => go(shiftMonth(month, -1))}>‹</button>
        <h1>{fmtMonth(month)}</h1>
        <button className="icon" aria-label="Next month" disabled={!!busy} onClick={() => go(shiftMonth(month, 1))}>›</button>
        {s.roster && <span className={`state ${s.roster.status}`}>{s.roster.status === "published" ? "Published" : "Draft"}, version {s.roster.version}</span>}
        {s.roster && <span className={open.length ? "health bad" : "health"}>{now && open.length ? `${plural(now, "gap")} to fix` : open.length ? `${plural(open.length, "issue")} to fix` : "All required cover in place"}</span>}
        <span className="grow" />
        {s.roster && cells && <button className="btn" onClick={() => exportCsv(cfg, month, cells, `v${s.roster!.version}`)}>Export CSV</button>}
        {canEdit && s.roster && !draft && <button className="btn" disabled={!!busy} onClick={() => confirm(`Plan ${fmtMonth(month)} again? This makes a new draft and keeps only the days you fixed by hand.`) && ctx.generate()}>{busy === "generate" ? "Planning…" : "Plan again"}</button>}
        {canEdit && s.roster?.status === "draft" && !draft && <button className="btn primary" disabled={!!busy} onClick={() => setPublishing(true)}>Publish</button>}
      </div>}

      {tab === "roster" && draft && <section className="draftbar" aria-live="polite">
        <div><strong>{draft.title}.</strong> <span>{moved ? `${plural(moved, "day")} changed. ` : ""}{now > was ? `Uncovered work goes from ${was} to ${now}.` : now < was ? `Uncovered work drops from ${was} to ${now}.` : now ? `${plural(now, "gap")} open.` : "Nothing is left uncovered."}</span>
          {draft.log.length > 0 && <details><summary>{plural(draft.log.length, "fix", "fixes")} applied</summary><ul>{draft.log.map((l, i) => <li key={i}>{l}</li>)}</ul></details>}</div>
        <div className="row">{now > 0 && <button className="btn" disabled={!!busy} onClick={ctx.fixAll}>{busy === "fix" ? "Finding fixes…" : "Fix all gaps"}</button>}
          <button className="btn" disabled={!!busy} onClick={() => { setDraft(null); setFocus(null); }}>Discard</button><button className="btn primary" disabled={!!busy} onClick={save}>{busy === "save" ? "Saving…" : "Save to draft"}</button></div>
      </section>}
      {tab === "roster" && canEdit && !draft && stale > 0 && <section className="draftbar"><div><strong>Setup or leave has changed since this roster was made.</strong> <span>{plural(stale, "day")} no longer match.</span></div>
        <button className="btn primary" onClick={() => setDraft({ cfg: s.config, changes: [], title: "Updated roster to match setup", notBefore: "", log: [], cells: project(s.config, month, s.roster!.cells) })}>Update roster</button></section>}

      <main className={tab}>
        {tab === "roster" && <RosterScreen key={month} {...ctx} />}
        {tab === "changes" && <ChangesScreen {...ctx} />}
        {tab === "setup" && <SetupScreen {...ctx} />}
        {tab === "versions" && <VersionsScreen key={month} {...ctx} />}
      </main>
      {publishing && s.roster && <PublishDialog ctx={ctx} onClose={() => setPublishing(false)} onDone={async () => { setPublishing(false); await load(month); say(`Published ${fmtMonth(month)}`); }} />}
      {toast && <div className={toast.bad ? "toast bad" : "toast"} role={toast.bad ? "alert" : "status"}>{toast.m}<button aria-label="Dismiss" onClick={() => setToast(null)}>×</button></div>}
    </div>
  );
}
