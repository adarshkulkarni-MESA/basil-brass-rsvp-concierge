// GET: the final report as plain text, exactly as emailed (Copy for caterer). The app never
// sends anything to the caterer; the host forwards it (the human gate, PRD 2).
import { canAccessEvent } from "@/lib/auth";
import { HttpError } from "@/lib/engine/events";
import { route, type IdCtx } from "@/lib/http";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";

export const GET = route<IdCtx>(async (req, { params }) => {
  const { id } = await params;
  const event = await getStore().getEvent(id);
  if (!event || !(await canAccessEvent(req, event))) throw new HttpError(404, "Event not found.");
  if (!event.report_text) throw new HttpError(409, "The report is ready when the RSVP window closes.");
  return new Response(`[${event.code}] Final headcount\n\n${event.report_text}\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
});
