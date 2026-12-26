import { route } from "@/lib/server/http";
import { resetSample } from "@/lib/server/store";
export const maxDuration = 60;
export const POST = route("ops", async () => { await resetSample(); return { ok: true }; });
