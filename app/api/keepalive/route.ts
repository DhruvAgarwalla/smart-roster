import { NextResponse } from "next/server";
import { store } from "@/lib/server/store";
/** Called once a day by Vercel Cron so a free Supabase project keeps seeing activity. Reads one small table. */
export async function GET(req: Request) {
  const key = process.env.CRON_SECRET;
  if (!key || req.headers.get("authorization") !== `Bearer ${key}`) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  await store().list("pods");
  return NextResponse.json({ ok: true });
}
