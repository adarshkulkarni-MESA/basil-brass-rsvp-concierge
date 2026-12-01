// POST: cancel a draft or running event (editing a roster after RSVPs start is out of
// scope: the host cancels and re-uploads). Queued emails are blocked.
import { canAccessEvent } from "@/lib/auth";
import { cancelEvent, HttpError } from "@/lib/engine/events";
import { route, type IdCtx } from "@/lib/http";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";

export const POST = route<IdCtx>(async (req, { params }) => {
  const { id } = await params;
  const event = await getStore().getEvent(id);
  if (!event || !(await canAccessEvent(req, event))) throw new HttpError(404, "Event not found.");
  await cancelEvent(id);
  return { event_id: id, status: "cancelled" };
});
