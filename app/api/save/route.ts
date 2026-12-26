import { z } from "zod";
import { HttpError, route } from "@/lib/server/http";
import { audit, readConfig, store } from "@/lib/server/store";
import { saveDraft } from "@/lib/server/rosters";
import { cellsSchema, entityChange, expandChanges, monthSchema } from "@/lib/server/schemas";
import { actorName } from "@/lib/server/session";
import type { EntityChange, Leave, TableName } from "@/lib/types";

/** Saves data edits, a changed roster, or both together. */
const body = z.object({
  changes: z.array(entityChange).max(300).default([]), note: z.string().trim().min(1).max(300),
  roster: z.object({ month: monthSchema, cells: cellsSchema, from: z.object({ id: z.string(), rev: z.number() }).nullable() }).nullable().default(null),
});
export const POST = route("any", async (req, s) => {
  const b = body.parse(await req.json()), cfg = await readConfig();
  if (s.role !== "ops") {
    // A pod lead may only ask for leave for their own pod
    const ok = !b.roster && b.changes.length === 1 && b.changes.every((c) => {
      const l = c.row as unknown as Leave;
      return c.table === "leaves" && c.op === "upsert" && l.status === "pending" && !cfg.leaves.some((x) => x.id === l.id) && cfg.employees.find((e) => e.id === l.employeeId)?.podId === s.podId;
    });
    if (!ok) throw new HttpError(403, "Pod leads can request leave for their own pod. Ask the operations manager for other changes.");
  }
  const all = expandChanges(cfg, b.changes as EntityChange[]);
  // Roster first: if someone else saved in the meantime, nothing is written
  const roster = b.roster ? await saveDraft(b.roster.month, b.roster.cells, b.note, b.roster.from) : null;
  for (let i = 0; i < all.length;) {
    const { table, op } = all[i], rows: { id: string }[] = [];
    while (i < all.length && all[i].table === table && all[i].op === op) rows.push(all[i++].row);
    if (op === "upsert") await store().upsert(table as TableName, [...new Map(rows.map((r) => [r.id, r])).values()]); else await store().remove(table as TableName, rows.map((r) => r.id));
  }
  await audit(actorName(s), b.roster ? "Changed roster" : "Changed setup", b.note);
  return { roster };
});
