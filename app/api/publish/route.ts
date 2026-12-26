import { z } from "zod";
import { route } from "@/lib/server/http";
import { audit, readConfig } from "@/lib/server/store";
import { publish } from "@/lib/server/rosters";
import { actorName } from "@/lib/server/session";
import { fmtMonth } from "@/lib/dates";

const body = z.object({ id: z.string(), rev: z.number(), accepted: z.array(z.object({ key: z.string().max(300), reason: z.string().trim().min(3).max(300) })).max(2000).default([]) });
export const POST = route("ops", async (req, s) => {
  const b = body.parse(await req.json()), roster = await publish(await readConfig(), b.id, b.rev, b.accepted, actorName(s));
  await audit(actorName(s), "Published roster", `${fmtMonth(roster.month)}, version ${roster.version}${roster.accepted.length ? `, with ${roster.accepted.length} accepted issues` : ""}`);
  return { roster };
});
