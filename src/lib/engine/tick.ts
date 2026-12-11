// /api/tick (pg_cron every minute) and the demo tick. Computes due actions from the
// database each run, so a missed or doubled tick never sends twice (PRD 6.2).
import { CAPS } from "../config";
import { dueReminder } from "../rules/schedule";
import { getStore, type Store } from "../store";
import type { EventRow, GuestEmailKind } from "../types";
import { closeEvent, type CloseResult } from "./close";
import { pollGmailReplies } from "../email/imap";
import { pendingInbound, processInbound, releaseStaleClaims } from "./inbound";
import { drainOutbox, enqueueGuestEmail } from "./outbox";
import { clock, eventNow, iso } from "./util";

export interface EventTickResult {
  event_id: string;
  code: string;
  reminders_queued: number;
  replies_processed: number;
  close: CloseResult | null;
  sent: number;
  blocked: number;
  failed: number;
}

export async function tickEvent(event: EventRow, store: Store = getStore()): Promise<EventTickResult> {
  const r: EventTickResult = { event_id: event.id, code: event.code, reminders_queued: 0, replies_processed: 0, close: null, sent: 0, blocked: 0, failed: 0 };
  const now = eventNow(event);

  // Replies first, so a reply that landed this minute suppresses its reminder.
  for (const m of await pendingInbound(store, event.id)) {
    if (Date.parse(m.created_at) >= Date.parse(event.close_at!)) {
      await processInbound(m.id, store); // marks it late
      continue;
    }
    await processInbound(m.id, store);
    r.replies_processed++;
  }

  if (event.status === "running" && now < Date.parse(event.close_at!)) {
    const tl = { t0: Date.parse(event.t0!), closeAt: Date.parse(event.close_at!), gapMs: event.reminder_gap_min * 60_000 };
    const outbound = await store.listMessages({ eventId: event.id, direction: "out", kind: ["reminder_1", "reminder_2"] });
    for (const g of await store.listGuests(event.id)) {
      if (g.state !== "INVITED") continue;
      const queued = new Set(outbound.filter((m) => m.guest_id === g.guest_id).map((m) => m.kind as GuestEmailKind));
      const due = dueReminder(tl, now, queued);
      if (due) {
        const { inserted } = await enqueueGuestEmail(event, g, due, null, store);
        if (inserted) r.reminders_queued++;
      }
    }
  }

  const d = await drainOutbox(event.id, store);
  r.sent += d.sent;
  r.blocked += d.blocked;
  r.failed += d.failed;

  if (now >= Date.parse(event.close_at!)) {
    r.close = await closeEvent(event.id, store);
  }
  await store.updateEvent(event.id, { last_tick_at: iso(clock.now()) });
  return r;
}

/** Live tick: every running live event, plus unmatched-event replies and housekeeping. */
export async function tickAll(store: Store = getStore()) {
  await releaseStaleClaims(store);
  // Gmail inbox: replies to our letters, when sending runs through Gmail (no Resend webhook).
  await pollGmailReplies(store).catch((e) => console.error("[imap] poll failed", (e as Error).message));
  // Replies not yet tied to an event get matched (or marked unmatched).
  for (const m of await pendingInbound(store, null)) await processInbound(m.id, store);

  const events = await store.listEvents({ status: ["running", "closing"], mode: "live" });
  const results: EventTickResult[] = [];
  for (const e of events) {
    try {
      results.push(await tickEvent(e, store));
    } catch (err) {
      console.error(`[tick] ${e.code} failed`, err);
      results.push({ event_id: e.id, code: e.code, reminders_queued: 0, replies_processed: 0, close: null, sent: 0, blocked: 0, failed: -1 });
    }
  }
  await store.setSetting("last_tick", { at: iso(clock.now()) });
  const housekeeping = await housekeep(store);
  return { events: results, housekeeping };
}

async function housekeep(store: Store) {
  const last = await store.getSetting<{ at: string }>("last_housekeeping");
  if (last && clock.now() - Date.parse(last.at) < 60 * 60_000) return null;
  await store.setSetting("last_housekeeping", { at: iso(clock.now()) });
  const bodyCutoff = iso(clock.now() - CAPS.inboundBodyRetentionDays * 86_400_000);
  const purged = await store.purgeInboundBodies(bodyCutoff);
  const demoCutoff = iso(clock.now() - CAPS.demoRetentionHours * 3_600_000);
  const oldDemos = (await store.listEvents({ mode: "demo" })).filter((e) => e.created_at < demoCutoff);
  for (const e of oldDemos) await store.deleteEvent(e.id);
  return { inbound_bodies_purged: purged, demo_events_deleted: oldDemos.length };
}
