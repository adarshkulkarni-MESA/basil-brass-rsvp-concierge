import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { HttpError } from "./engine/events";

type Handler<C> = (req: Request, ctx: C) => Promise<Response | unknown>;

/** Wraps a route: JSON responses, typed HTTP errors, no stack traces or secrets leaked. */
export function route<C = unknown>(fn: Handler<C>) {
  return async (req: Request, ctx: C) => {
    try {
      const out = await fn(req, ctx);
      return out instanceof Response ? out : NextResponse.json(out);
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message, details: e.details ?? null }, { status: e.status });
      if (e instanceof ZodError) return NextResponse.json({ error: "Invalid request", details: e.issues }, { status: 422 });
      console.error("[api]", e);
      return NextResponse.json({ error: "Something went wrong. Nothing was sent." }, { status: 500 });
    }
  };
}

export type IdCtx = { params: Promise<{ id: string }> };

export async function jsonBody(req: Request): Promise<Record<string, unknown>> {
  try {
    return ((await req.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}
