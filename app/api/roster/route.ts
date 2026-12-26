import { HttpError, route } from "@/lib/server/http";
import { store } from "@/lib/server/store";
import type { Roster } from "@/lib/types";

export const GET = route("any", async (req) => {
  const roster = await store().get<Roster>("rosters", new URL(req.url).searchParams.get("id") ?? "");
  if (!roster) throw new HttpError(404, "That version no longer exists.");
  return { roster };
});
