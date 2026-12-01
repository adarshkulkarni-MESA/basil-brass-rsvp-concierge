// Runs the Neon store against a real database. Skipped unless TEST_DATABASE_URL is set:
//   TEST_DATABASE_URL=postgres://... npm run db:test
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import type { EventRow, GuestRow, MessageRow } from "@/lib/types";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("NeonStore (live database)", async () => {
  process.env.DATABASE_URL = url;
  const { NeonStore } = await import("@/lib/store/neon");
  const store = new NeonStore();
  const eventId = randomUUID();
  const now = new Date().toISOString();

  const event: EventRow = {
    id: eventId, code: `IT-${eventId.slice(0, 6)}`, name: "Integration dinner", venue_capacity: 20,
    host_email: "host@example.com", reminder_gap_min: 15, rsvp_window_min: 45, status: "draft", mode: "demo",
    t0: null, close_at: null, closed_at: null, report_sent_at: null, report_text: null, report_failed: false,
    paused: false, pause_reason: null, last_tick_at: null, clock_offset_ms: 0, warnings: ["capacity is tight"],
    warnings_acknowledged: false, created_by: "it", created_at: now,
  };
  const guest = (n: number): GuestRow => ({
    event_id: eventId, guest_id: `G00${n}`, name: `Guest ${n}`, email: `g${n}@example.com`, is_vip: n === 1,
    roster_order: n, state: "INVITED", reminders_sent: 0, clarification_sent: false, plus_ones: null,
    dietary: [], clear_at: null, last_parse_id: null, undeliverable: false, flagged: false, final_status: null, final_count: null,
  });

  afterAll(async () => { await store.deleteEvent(eventId); });

  it("round-trips an event with jsonb and ISO timestamps", async () => {
    await store.createEvent(event);
    const got = await store.getEvent(eventId);
    expect(got?.warnings).toEqual(["capacity is tight"]);
    expect(typeof got?.created_at).toBe("string");
    expect(new Date(got!.created_at).getTime()).toBeGreaterThan(0);
    expect(got?.reminder_gap_min).toBe(15);
  });

  it("claims event status exactly once", async () => {
    expect(await store.claimEventStatus(eventId, ["draft"], "running", { t0: now })).toBe(true);
    expect(await store.claimEventStatus(eventId, ["draft"], "running")).toBe(false);
    expect((await store.getEvent(eventId))?.status).toBe("running");
  });

  it("stores guests and does optimistic updates", async () => {
    await store.insertGuests([guest(1), guest(2)]);
    expect((await store.listGuests(eventId)).map((g) => g.guest_id)).toEqual(["G001", "G002"]);
    expect(await store.updateGuest(eventId, "G001", { state: "ACCEPTED", plus_ones: 2, dietary: ["vegan"] as never }, "INVITED")).toBe(true);
    expect(await store.updateGuest(eventId, "G001", { state: "DECLINED" }, "INVITED")).toBe(false);
    const g = await store.getGuest(eventId, "G001");
    expect(g?.plus_ones).toBe(2);
    expect(g?.dietary).toEqual(["vegan"]);
  });

  it("dedupes messages by idempotency key and claims them once", async () => {
    const m: MessageRow = {
      id: randomUUID(), event_id: eventId, guest_id: "G001", direction: "out", kind: "invite", subject: "[x] hi",
      to_email: "g1@example.com", from_email: null, idempotency_key: `${eventId}:G001:invite`, provider_message_id: null,
      rfc_message_id: `<${randomUUID()}@t>`, in_reply_to: null, body: null, status: "queued", attempts: 0, error: null,
      block_reason: null, meta: { a: 1 }, created_at: now, sent_at: null,
    };
    expect((await store.insertMessage(m)).inserted).toBe(true);
    const again = await store.insertMessage({ ...m, id: randomUUID(), rfc_message_id: `<${randomUUID()}@t>` });
    expect(again.inserted).toBe(false);
    expect(again.row.id).toBe(m.id);
    expect(again.row.meta).toEqual({ a: 1 });
    expect(await store.claimMessage(m.id, ["queued"], "sending")).toBe(true);
    expect(await store.claimMessage(m.id, ["queued"], "sending")).toBe(false);
    await store.updateMessage(m.id, { status: "sent", sent_at: now });
    expect(await store.countOutbound(eventId)).toBe(1);
    expect((await store.listMessages({ eventId, direction: "out", status: ["sent"] })).length).toBe(1);
  });

  it("settings and ping", async () => {
    await store.setSetting("it-key", { paused: true });
    expect(await store.getSetting("it-key")).toEqual({ paused: true });
    expect(await store.ping()).toBe(true);
  });
});
