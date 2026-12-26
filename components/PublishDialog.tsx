"use client";
import { useState } from "react";
import { api, Dialog, plural } from "./ui";
import type { Ctx } from "./App";
import { fmtDay } from "@/lib/dates";

export function PublishDialog({ ctx, onClose, onDone }: { ctx: Ctx; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const open = ctx.open, r = ctx.s.roster!, prefs = ctx.issues.filter((i) => i.severity === "preference").length;
  const go = async () => { setBusy(true); setError(""); try { await api("/api/publish", { id: r.id, rev: r.rev, accepted: open.map((i) => ({ key: i.key, reason })) }); onDone(); } catch (e) { setError((e as Error).message); setBusy(false); } };
  return (
    <Dialog title="Publish this roster" onClose={onClose}>
      {open.length ? <>
        <p>{plural(open.length, "mandatory issue")} still open. Close this and fix them, or publish with a reason that stays on record.</p>
        <ul className="plain scroll">{open.map((i) => <li key={i.key}><b>{i.date ? fmtDay(i.date) : ""}</b> {i.message}</li>)}</ul>
        <label className="field">Reason for accepting these<textarea value={reason} rows={2} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="Client agreed to reduced cover on this day" /></label>
      </> : <p>Every mandatory rule is met. {prefs ? `${plural(prefs, "preference")} could not be met; these do not block publishing.` : ""}</p>}
      <p className="muted">People working on a public holiday get a comp-off credit when you publish.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row end"><button className="btn" onClick={onClose}>Keep editing</button><button className="btn primary" disabled={busy || (open.length > 0 && reason.trim().length < 3)} onClick={go}>{busy ? "Publishing…" : open.length ? "Publish with accepted issues" : "Publish"}</button></div>
    </Dialog>
  );
}
