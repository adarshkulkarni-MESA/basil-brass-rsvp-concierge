// GET: live state for the dashboard (poll every 5s).
import { canAccessEvent } from "@/lib/auth";
import { HttpError } from "@/lib/engine/events";
import { eventView } from "@/lib/engine/views";
import { maybeTick } from "@/lib/engine/autotick";
import { route, type IdCtx } from "@/lib/http";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";

export const GET = route<IdCtx>(async (req, { params }) => {
  maybeTick();
  const { id } = await params;
  const event = await getStore().getEvent(id);
  if (!event || !(await canAccessEvent(req, event))) throw new HttpError(404, "Event not found.");
  return eventView(event);
});
