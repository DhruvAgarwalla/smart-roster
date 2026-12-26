import { NextResponse } from "next/server";
import { z } from "zod";
import { passwordOk, startSession } from "@/lib/server/session";
import { ensureSeeded, readConfig } from "@/lib/server/store";

const body = z.object({ role: z.enum(["ops", "lead"]), password: z.string().max(200).default("") });
export async function POST(req: Request) {
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Choose a role to sign in." }, { status: 400 });
  if (!passwordOk(p.data.role, p.data.password)) return NextResponse.json({ error: "That password is not right." }, { status: 401 });
  try {
    await ensureSeeded();
    await startSession({ role: p.data.role, podId: p.data.role === "lead" ? ((await readConfig()).pods[0]?.id ?? null) : null });
    return NextResponse.json({ ok: true });
  } catch (e) { console.error(e); return NextResponse.json({ error: "The app cannot reach its database. Check the setup steps in the README." }, { status: 500 }); }
}
