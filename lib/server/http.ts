import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getSession, type Session } from "./session";
import { InputError } from "./schemas";

export class HttpError extends Error { constructor(public status: number, message: string, public extra: object = {}) { super(message); } }

/** Wraps a route: signed-in check, role check, and errors as readable JSON. */
export function route(who: "ops" | "any", fn: (req: Request, s: Session) => Promise<object>) {
  return async (req: Request) => {
    try {
      const s = await getSession();
      if (!s) throw new HttpError(401, "Sign in again to continue.");
      if (who === "ops" && s.role !== "ops") throw new HttpError(403, "Only the operations manager can do this.");
      return NextResponse.json(await fn(req, s));
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message, ...e.extra }, { status: e.status });
      if (e instanceof InputError) return NextResponse.json({ error: e.message }, { status: 400 });
      if (e instanceof ZodError || e instanceof SyntaxError) return NextResponse.json({ error: "The request was not in the expected form." }, { status: 400 });
      console.error(e);
      return NextResponse.json({ error: "The server could not finish this. Try again." }, { status: 500 });
    }
  };
}
