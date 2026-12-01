// close_event (PRD 8.1): freeze, allocate, waitlist + escalations, report. Exactly once per
// event (status claim), and idempotent if it crashes mid-run (allocation is a pure function
// of frozen state; every email is keyed on (event, guest, kind)).
import { allocate } from "../rules/allocate";
import { buildReport, type ReportGuest } from "../rules/report";
import { getStore, type Store } from "../store";
import type { FinalStatus, GuestRow } from "../types";
import { pendingInbound, processInbound } from "./inbound";
import { drainOutbox, enqueueGuestEmail, enqueueHostEmail } from "./outbox";
import { eventNow, iso } from "./util";

export type CloseResult = "closed" | "already_closed" | "not_due" | "lost_race";

export async function closeEvent(eventId: string, store: Store = getStore()): Promise<CloseResult> {
  let event = await store.getEvent(eventId);
  if (!event) return "not_due";
  if (event.status === "closed" || event.status === "cancelled") return "already_closed";
  if (event.status !== "running" && event.status !== "closing") return "not_due";
  if (!event.close_at || eventNow(event) < Date.parse(event.close_at)) return "not_due";

  if (event.status === "running") {
    if (!(await store.claimEventStatus(eventId, ["running"], "closing"))) return "lost_race";
    event = (await store.getEvent(eventId))!;
  }

  // Replies that arrived before close but are still queued get one last try.
  for (const m of await pendingInbound(store, eventId)) await processInbound(m.id, store);
  for (const m of (await pendingInbound(store, null)).filter((x) => Date.parse(x.created_at) < Date.parse(event!.close_at!)))
    await processInbound(m.id, store);

  const guests = await store.listGuests(eventId);
  const accepted = guests.filter((g) => g.state === "ACCEPTED");
  const alloc = new Map(
    allocate(
      accepted.map((g) => ({ guest_id: g.guest_id, is_vip: g.is_vip, plus_ones: g.plus_ones ?? 0, clear_at: g.clear_at ?? event!.close_at! })),
      event.venue_capacity,
    ).map((a) => [a.guest_id, a]),
  );

  const finals: { g: GuestRow; status: FinalStatus; count: number }[] = guests.map((g) => {
    if (g.state === "ACCEPTED") {
      const a = alloc.get(g.guest_id)!;
      return { g, status: a.status, count: a.count };
    }
    if (g.state === "DECLINED" || g.state === "OPTED_OUT") return { g, status: "DECLINED", count: 0 };
    return { g, status: "NO_REPLY", count: 0 }; // INVITED, CLARIFYING: never said no (R5)
  });

  for (const f of finals) {
    await store.updateGuest(eventId, f.g.guest_id, { final_status: f.status, final_count: f.count });
  }

  // R10: a VIP with no reply (or unclear after clarification) is escalated at once.
  const escalated: string[] = [];
  for (const f of finals) {
    if (f.g.is_vip && f.status === "NO_REPLY") {
      escalated.push(f.g.guest_id);
      const reason = f.g.state === "CLARIFYING" ? "replied, but was still unclear after one clarification" : "did not reply before the RSVP window closed";
      await enqueueHostEmail(event, "escalation", f.g.guest_id, { guest_id: f.g.guest_id, name: f.g.name, reason }, store);
    }
  }
  // R9: every waitlisted guest is told clearly.
  for (const f of finals) {
    if (f.status === "WAITLISTED") await enqueueGuestEmail(event, { ...f.g, final_status: "WAITLISTED" }, "waitlist", null, store);
  }

  const inbound = await store.listMessages({ eventId, direction: "in" });
  const reportGuests: ReportGuest[] = finals.map((f) => ({
    guest_id: f.g.guest_id,
    roster_order: f.g.roster_order,
    final_status: f.status,
    final_count: f.count,
    dietary: f.g.dietary ?? [],
  }));
  const report = buildReport(event.code, reportGuests, {
    escalatedVips: escalated,
    unmatchedReplies: inbound.filter((m) => m.status === "unmatched").length,
    lateReplies: inbound.filter((m) => m.status === "late").length,
    ignoredAfterFinal: [...new Set(inbound.filter((m) => m.status === "ignored_final").map((m) => m.guest_id!))],
    undeliverable: guests.filter((g) => g.undeliverable).map((g) => g.guest_id),
    flagged: guests.filter((g) => g.flagged).map((g) => g.guest_id),
  });
  if (report.total > event.venue_capacity) throw new Error("Headcount above capacity: refusing to send report");

  await store.updateEvent(eventId, { report_text: report.text });
  const fresh = (await store.getEvent(eventId))!;
  await enqueueHostEmail(fresh, "final_report", "final", null, store);
  await store.claimEventStatus(eventId, ["closing"], "closed", { closed_at: iso(eventNow(fresh)) });
  await drainOutbox(eventId, store);
  return "closed";
}
