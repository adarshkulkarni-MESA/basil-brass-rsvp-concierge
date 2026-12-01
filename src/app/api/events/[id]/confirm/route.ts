// POST {acknowledge_warnings}: the host confirms the roster. Only with zero errors and
// warnings acknowledged. Sets t0 and queues invites; the outbox drains after the response.
import { after } from "next/server";
import { canAccessEvent } from "@/lib/auth";
import { confirmEvent, HttpError, kickOutbox } from "@/lib/engine/events";
import { jsonBody, route, type IdCtx } from "@/lib/http";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";

export const POST = route<IdCtx>(async (req, { params }) => {
  const { id } = await params;
  const event = await getStore().getEvent(id);
  if (!event || !(await canAccessEvent(req, event))) throw new HttpError(404, "Event not found.");
  const body = await jsonBody(req);
  const running = await confirmEvent(id, { acknowledgeWarnings: body.acknowledge_warnings === true });
  after(() => kickOutbox(id).catch((e) => console.error("[confirm] drain failed; tick will retry", e)));
  return { event_id: running.id, status: running.status, t0: running.t0, close_at: running.close_at };
});
