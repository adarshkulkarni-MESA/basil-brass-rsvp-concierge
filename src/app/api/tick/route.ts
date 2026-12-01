// POST (external scheduler: GitHub Actions / cron, every few minutes). Requires "Authorization: Bearer CRON_SECRET".
// Processes queued replies, sends due reminders, closes due events, housekeeping.
import crypto from "node:crypto";
import { config } from "@/lib/config";
import { tickAll } from "@/lib/engine/tick";
import { route } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 300;

function authorized(req: Request) {
  const secret = config.cronSecret;
  if (!secret) return false;
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(got);
  const b = Buffer.from(secret);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const POST = route(async (req) => {
  if (!authorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  return tickAll();
});
