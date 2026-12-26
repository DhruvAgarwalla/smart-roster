import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export type SessionRole = "ops" | "lead";
export interface Session { role: SessionRole; podId: string | null }
const COOKIE = "roster_session";
const EIGHT_HOURS = 8 * 3600;

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production" && process.env.VERCEL) throw new Error("Set SESSION_SECRET in the hosting settings.");
  return "local-development-only";
}
const sign = (body: string) => createHmac("sha256", secret()).update(body).digest("base64url");
const same = (a: string, b: string) => { const x = createHmac("sha256", "cmp").update(a).digest(), y = createHmac("sha256", "cmp").update(b).digest(); return timingSafeEqual(x, y); };

/** Demo sign-in is one click unless DEMO_LOGIN=false, which then requires the passwords. */
export const demoLogin = () => process.env.DEMO_LOGIN !== "false";
export function passwordOk(role: SessionRole, given: string): boolean {
  if (demoLogin()) return true;
  const want = role === "ops" ? process.env.OPS_PASSWORD : process.env.LEAD_PASSWORD;
  return !!want && same(want, given);
}
export async function startSession(s: Session) {
  const body = Buffer.from(JSON.stringify({ ...s, exp: Date.now() + EIGHT_HOURS * 1000 })).toString("base64url");
  (await cookies()).set(COOKIE, `${body}.${sign(body)}`, { httpOnly: true, sameSite: "lax", secure: !!process.env.VERCEL, path: "/", maxAge: EIGHT_HOURS });
}
export const endSession = async () => { (await cookies()).delete(COOKIE); };
export async function getSession(): Promise<Session | null> {
  const [body, mac] = ((await cookies()).get(COOKIE)?.value ?? "").split(".");
  if (!body || !mac || !same(sign(body), mac)) return null;
  const s = JSON.parse(Buffer.from(body, "base64url").toString()) as Session & { exp: number };
  return s.exp > Date.now() ? { role: s.role, podId: s.podId } : null;
}
export const actorName = (s: Session) => (s.role === "ops" ? "Operations manager" : "Pod lead");
