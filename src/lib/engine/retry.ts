// Host-initiated retry of a final report email that failed (for example before a domain was verified).
import { getStore, type Store } from "../store";
import { HttpError } from "./events";
import { drainOutbox } from "./outbox";

export async function retryFinalReport(eventId: string, store: Store = getStore()) {
  const event = await store.getEvent(eventId);
  if (!event) throw new HttpError(404, "Event not found.");
  if (event.mode !== "live") throw new HttpError(400, "Demo events send no real email.");
  if (event.status !== "closed" || !event.report_failed) throw new HttpError(409, "There is no failed report email to retry.");
  const msgs = (await store.listMessages({ eventId, direction: "out", kind: ["final_report"] })).filter((m) => m.status === "send_failed");
  const last = msgs[msgs.length - 1];
  if (!last) throw new HttpError(409, "There is no failed report email to retry.");
  await store.updateMessage(last.id, { status: "queued", attempts: 0 });
  const d = await drainOutbox(eventId, store);
  const after = await store.getEvent(eventId);
  return { sent: !!after && !after.report_failed, drained: d };
}
