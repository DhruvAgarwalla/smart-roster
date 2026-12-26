import { z } from "zod";
import { route } from "@/lib/server/http";
import { audit, readConfig } from "@/lib/server/store";
import { carryFor, currentRoster, rosterMetas, saveDraft } from "@/lib/server/rosters";
import { monthSchema } from "@/lib/server/schemas";
import { actorName } from "@/lib/server/session";
import { generate } from "@/lib/engine/generate";
import { fmtMonth } from "@/lib/dates";

export const maxDuration = 60;
const body = z.object({ month: monthSchema, from: z.object({ id: z.string(), rev: z.number() }).nullable() });
export const POST = route("ops", async (req, s) => {
  const { month, from } = body.parse(await req.json());
  const [cfg, metas] = await Promise.all([readConfig(), rosterMetas()]);
  const [old, carry] = await Promise.all([currentRoster(month, metas), carryFor(month, metas)]);
  // Only cells a manager fixed are kept; everything else is planned again
  const pinned = old && Object.fromEntries(Object.entries(old.cells).map(([e, row]) => [e, Object.fromEntries(Object.entries(row).filter(([, c]) => c.pinned))]));
  const r = generate({ cfg, month, carry, base: pinned && Object.values(pinned).some((x) => Object.keys(x).length) ? pinned : null });
  const roster = await saveDraft(month, r.cells, "Generated", from);
  await audit(actorName(s), "Generated roster", `${fmtMonth(month)}, version ${roster.version}, ${r.gaps} uncovered`);
  return { roster };
});
