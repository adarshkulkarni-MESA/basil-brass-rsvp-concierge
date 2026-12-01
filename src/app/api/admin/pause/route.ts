// POST {paused, reason}: global "Pause all sending" (owner). Queued emails wait; nothing is lost.
import { requireOwner, requireUser } from "@/lib/auth";
import { clock, iso } from "@/lib/engine/util";
import { jsonBody, route } from "@/lib/http";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";

export const POST = route(async (req) => {
  const user = await requireUser(req);
  requireOwner(user);
  const body = await jsonBody(req);
  const value = {
    paused: body.paused === true,
    reason: typeof body.reason === "string" ? body.reason.slice(0, 300) : null,
    by: user.email,
    at: iso(clock.now()),
  };
  await getStore().setSetting("global_pause", value);
  return value;
});

export const GET = route(async (req) => {
  await requireUser(req);
  return (await getStore().getSetting("global_pause")) ?? { paused: false };
});
