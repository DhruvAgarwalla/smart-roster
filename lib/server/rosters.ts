import "server-only";
import type { Cells, CompOff, Config, Roster, RosterMeta } from "../types";
import { addDays, shiftMonth } from "../dates";
import { isHoliday, settingsOf } from "../engine/demand";
import { mandatory, validate } from "../engine/validate";
import { store } from "./store";
import { HttpError } from "./http";

const META = ["id", "month", "version", "status", "note", "accepted", "createdAt", "publishedAt", "rev"];
export const rosterMetas = async (): Promise<RosterMeta[]> =>
  (await store().list<Roster>("rosters", META)).map(({ cells: _cells, ...m }) => m as RosterMeta).sort((a, b) => a.month.localeCompare(b.month) || a.version - b.version);

/** The version to show for a month: the newest draft, else the published one. */
export async function currentRoster(month: string, metas: RosterMeta[]) {
  const mine = metas.filter((m) => m.month === month);
  const pick = mine.filter((m) => m.status === "draft").at(-1) ?? mine.filter((m) => m.status === "published").at(-1);
  return pick ? store().get<Roster>("rosters", pick.id) : null;
}
export async function carryFor(month: string, metas: RosterMeta[]): Promise<Cells | null> {
  const prev = metas.filter((m) => m.month === shiftMonth(month, -1) && m.status !== "archived");
  const pick = prev.filter((m) => m.status === "published").at(-1) ?? prev.at(-1);
  return pick ? ((await store().get<Roster>("rosters", pick.id))?.cells ?? null) : null;
}

const conflict = () => new HttpError(409, "Someone else changed this roster. Refresh to see their version, then make your change again.");

/** Saves into the open draft, or starts a new draft version if the roster on screen is already published. */
export async function saveDraft(month: string, cells: Cells, note: string, from: { id: string; rev: number } | null): Promise<Roster> {
  const metas = await rosterMetas(), mine = metas.filter((m) => m.month === month);
  const draft = mine.filter((m) => m.status === "draft").at(-1), shown = draft ?? mine.filter((m) => m.status === "published").at(-1);
  if (shown ? !from || from.id !== shown.id || from.rev !== shown.rev : from) throw conflict();
  if (draft) {
    const next: Roster = { ...draft, cells, note, rev: draft.rev + 1, accepted: draft.accepted };
    if (!(await store().saveRoster(next, draft.rev))) throw conflict();
    return next;
  }
  const version = Math.max(0, ...mine.map((m) => m.version)) + 1;
  const next: Roster = { id: `r-${month}-${version}`, month, version, status: "draft", note, cells, accepted: shown?.accepted ?? [], createdAt: new Date().toISOString(), publishedAt: null, rev: 1 };
  if (!(await store().saveRoster(next, null))) throw conflict();
  return next;
}

/** Re-checks the roster on the server. Every mandatory issue must be fixed or accepted with a reason. */
export async function publish(cfg: Config, id: string, rev: number, accepted: { key: string; reason: string }[], actor: string): Promise<Roster> {
  const r = await store().get<Roster>("rosters", id);
  if (!r || r.rev !== rev || r.status !== "draft") throw conflict();
  const metas = await rosterMetas(), issues = mandatory(validate(cfg, r.month, r.cells, await carryFor(r.month, metas)));
  const at = new Date().toISOString();
  const all = new Map([...r.accepted, ...accepted.map((a) => ({ ...a, by: actor, at }))].map((a) => [a.key, a]));
  const open = issues.filter((i) => !all.get(i.key)?.reason.trim());
  if (open.length) throw new HttpError(422, `${open.length} mandatory ${open.length === 1 ? "issue needs" : "issues need"} a fix or an accepted reason before publishing.`, { issues: open });
  const next: Roster = { ...r, status: "published", publishedAt: at, rev: r.rev + 1, accepted: [...all.values()].filter((a) => issues.some((i) => i.key === a.key)) };
  if (!(await store().saveRoster(next, r.rev))) throw conflict();
  for (const m of metas.filter((x) => x.month === r.month && x.status === "published" && x.id !== r.id)) {
    const old = await store().get<Roster>("rosters", m.id);
    if (old) await store().saveRoster({ ...old, status: "archived", rev: old.rev + 1 }, old.rev);
  }
  await syncCompOffs(cfg, next);
  return next;
}

/** Everyone rostered on a company holiday earns one comp-off. Credits already used are kept. */
async function syncCompOffs(cfg: Config, r: Roster) {
  const add: CompOff[] = [], drop: string[] = [];
  for (const h of cfg.holidays.filter((x) => x.brandId === null && x.date.startsWith(r.month) && isHoliday(cfg, x.date))) for (const e of cfg.employees) {
    const have = cfg.compOffs.find((c) => c.employeeId === e.id && c.earnedOn === h.date), worked = r.cells[e.id]?.[h.date]?.status === "work";
    if (worked && !have) add.push({ id: `c-${e.id}-${h.date}`, employeeId: e.id, earnedOn: h.date, expiresOn: addDays(h.date, settingsOf(cfg).compOffDays), usedOn: null });
    if (!worked && have && !have.usedOn) drop.push(have.id);
  }
  await store().upsert("compOffs", add);
  if (drop.length) await store().remove("compOffs", drop);
}
