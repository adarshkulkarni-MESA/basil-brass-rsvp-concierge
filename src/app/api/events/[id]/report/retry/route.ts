// POST: try the final report email again (it stays failed, with the reason, if it still can't send).
import { canAccessEvent } from "@/lib/auth";
import { HttpError } from "@/lib/engine/events";
import { retryFinalReport } from "@/lib/engine/retry";
import { eventView } from "@/lib/engine/views";
import { route, type IdCtx } from "@/lib/http";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = route<IdCtx>(async (req, { params }) => {
  const { id } = await params;
  const store = getStore();
  const event = await store.getEvent(id);
  if (!event || !(await canAccessEvent(req, event))) throw new HttpError(404, "Event not found.");
  const r = await retryFinalReport(id, store);
  const view = await eventView((await store.getEvent(id))!, store);
  return { sent: r.sent, reason: view.report?.failed_reason ?? null };
});
