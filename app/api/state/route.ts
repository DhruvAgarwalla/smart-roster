import { route } from "@/lib/server/http";
import { ensureSeeded, readConfig, store } from "@/lib/server/store";
import { carryFor, currentRoster, rosterMetas } from "@/lib/server/rosters";
import { monthSchema } from "@/lib/server/schemas";
import type { AuditEntry } from "@/lib/types";

export const GET = route("any", async (req, session) => {
  await ensureSeeded();
  const month = monthSchema.parse(new URL(req.url).searchParams.get("month"));
  const [config, rosters, log] = await Promise.all([readConfig(), rosterMetas(), store().list<AuditEntry>("auditLog")]);
  const [roster, carry] = await Promise.all([currentRoster(month, rosters), carryFor(month, rosters)]);
  return { config, rosters, roster, carry, log: log.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60), session, temporary: store().kind === "local" && !!process.env.VERCEL };
});
