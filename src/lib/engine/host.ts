// Host actions: correct a parse (outer learning loop, PRD 8.6) and record turnout (PRD 3).
import { z } from "zod";
import { DIETARY_CATEGORIES, type ParsedReply, type User } from "../types";
import { getStore, type Store } from "../store";
import { HttpError } from "./events";
import { applyDecision } from "./inbound";
import { clock, eventNow, iso, uid } from "./util";

export const CorrectionSchema = z.object({
  fields: z.object({
    opt_out: z.enum(["yes", "no"]).optional(),
    attendance: z.enum(["yes", "no", "unclear"]).optional(),
    plus_ones: z.union([z.number().int().min(0).max(50), z.literal("unknown")]).optional(),
    dietary: z
      .array(z.object({ who: z.enum(["guest", "plus_one"]), category: z.enum(DIETARY_CATEGORIES as [string, ...string[]]), detail: z.string().max(200) }))
      .optional(),
  }),
  note: z.string().max(500).optional(),
});

export async function correctParse(parseId: string, input: z.infer<typeof CorrectionSchema>, user: User, store: Store = getStore()) {
  const parse = await store.getParse(parseId);
  if (!parse) throw new HttpError(404, "Parse not found.");
  const event = await store.getEvent(parse.event_id);
  if (!event) throw new HttpError(404, "Event not found.");
  if (event.mode === "live" && !user.isOwner && user.id !== event.created_by) throw new HttpError(403, "Not your event.");
  await store.insertCorrection({ id: uid(), parse_id: parseId, event_id: event.id, guest_id: parse.guest_id, host_fields: input.fields as Partial<ParsedReply>, note: input.note ?? null, by: user.id, at: iso(clock.now()) });

  const guest = await store.getGuest(event.id, parse.guest_id);
  if (!guest) throw new HttpError(404, "Guest not found.");
  if (event.status !== "running" || !event.close_at || eventNow(event) >= Date.parse(event.close_at))
    return { applied: false, reason: "Correction stored for learning; the event is no longer open, so the guest was not changed." };
  if (guest.state === "DECLINED" || guest.state === "OPTED_OUT")
    return { applied: false, reason: `Correction stored. ${guest.guest_id} is ${guest.state}, which is final (R11), so the guest was not changed.` };

  const merged: ParsedReply = {
    ...parse.fields,
    ...(input.fields as Partial<ParsedReply>),
    confidence: "high",
  };
  merged.missing = [
    ...(merged.attendance === "unclear" ? (["attendance"] as const) : []),
    ...(merged.plus_ones === "unknown" && merged.attendance !== "no" ? (["plus_ones"] as const) : []),
  ];
  const reason = await applyDecision(event, guest, merged, { messageId: parse.message_id, parseId: null, invalid: false, store, reasonPrefix: "Host correction: ", fromHost: true });
  return { applied: true, reason };
}

export async function recordTurnout(eventId: string, actual: number, user: User, store: Store = getStore()) {
  const event = await store.getEvent(eventId);
  if (!event) throw new HttpError(404, "Event not found.");
  if (!user.isOwner && user.id !== event.created_by) throw new HttpError(403, "Not your event.");
  if (event.status !== "closed") throw new HttpError(409, "Turnout can be recorded after the event has closed.");
  if (!Number.isInteger(actual) || actual < 0) throw new HttpError(422, "Attendance must be a whole number, 0 or more.");
  await store.upsertTurnout({ event_id: eventId, actual_attendance: actual, recorded_by: user.id, at: iso(clock.now()) });
  return { event_id: eventId, actual_attendance: actual };
}
