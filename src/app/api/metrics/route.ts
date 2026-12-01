// GET: Health & cost page (owner): spend, budget, accuracy vs turnout, override rate,
// kill-criterion counters, stalled-scheduler watch.
import { requireOwner, requireUser } from "@/lib/auth";
import { metrics } from "@/lib/engine/views";
import { route } from "@/lib/http";

export const runtime = "nodejs";

export const GET = route(async (req) => {
  requireOwner(await requireUser(req));
  return metrics();
});
