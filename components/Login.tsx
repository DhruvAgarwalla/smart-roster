"use client";
import { useState } from "react";
import { api } from "./ui";

export function Login({ demo }: { demo: boolean }) {
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [password, setPassword] = useState("");
  const go = async (role: "ops" | "lead") => {
    setBusy(role); setError("");
    try { await api("/api/login", { role, password }); location.reload(); } catch (e) { setError((e as Error).message); setBusy(""); }
  };
  return (
    <main className="login">
      <div className="login-strip" aria-hidden="true">{Array.from({ length: 31 }, (_, i) => <i key={i} className={[3, 10, 17, 24].includes(i) ? "o" : i === 13 ? "g" : i === 25 ? "h" : ""} />)}</div>
      <h1>Smart Roster</h1>
      <p>Plan the month, see every coverage gap, and fix it before you publish.</p>
      {!demo && <label className="field">Password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
      <div className="row">
        <button className="btn primary" disabled={!!busy} onClick={() => go("ops")}>{busy === "ops" ? "Opening…" : "Continue as operations manager"}</button>
        <button className="btn" disabled={!!busy} onClick={() => go("lead")}>{busy === "lead" ? "Opening…" : "Continue as pod lead"}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {demo && <p className="muted">Demo with fictional people and brands. The pod lead sees the North pod and can request leave.</p>}
    </main>
  );
}
