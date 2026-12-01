// POST {actual_attendance}: stores actual attendance after the event (the outcome metric).
import { requireUser } from "@/lib/auth";
import { recordTurnout } from "@/lib/engine/host";
import { jsonBody, route, type IdCtx } from "@/lib/http";

export const runtime = "nodejs";

export const POST = route<IdCtx>(async (req, { params }) => {
  const { id } = await params;
  const user = await requireUser(req);
  const body = await jsonBody(req);
  return recordTurnout(id, Number(body.actual_attendance), user);
});
