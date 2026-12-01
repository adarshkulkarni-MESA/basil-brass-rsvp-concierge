import { describe, expect, it } from "vitest";
import type { EventView, ViewGuest } from "@/lib/client/api";
import { attentionItems, briefing, describeGuest, fmtCountdown } from "@/lib/client/describe";
import { render } from "@/lib/email/templates";

const g = (p: Partial<ViewGuest>): ViewGuest => ({
  guest_id: "G001", name: "Neha Joshi", is_vip: false, state: "INVITED", plus_ones: null, dietary: [], reminders_sent: 0,
  clarification_sent: false, flagged: false, undeliverable: false, final_status: null, final_count: null, ...p,
});

describe("concierge sentences", () => {
  it("describes a couple who are both vegetarian", () => {
    const d = describeGuest(g({ state: "ACCEPTED", plus_ones: 1, dietary: [{ who: "guest", category: "vegetarian", detail: "" }, { who: "plus_one", category: "vegetarian", detail: "" }] }), false);
    expect(d.label).toBe("Joining");
    expect(d.sentence).toBe("Joining with one guest. Both vegetarian.");
  });
  it("describes clarifying, reminded and final states", () => {
    expect(describeGuest(g({ state: "CLARIFYING" }), false).label).toBe("Confirming");
    expect(describeGuest(g({ reminders_sent: 2 }), false).sentence).toBe("Invited, with 2 gentle reminders so far.");
    expect(describeGuest(g({ final_status: "WAITLISTED" }), true).label).toBe("Reserve list");
    expect(describeGuest(g({ is_vip: true, final_status: "NO_REPLY" }), true).label).toBe("Your discretion");
    expect(describeGuest(g({ final_status: "ATTENDING", final_count: 3 }), true).sentence).toBe("3 covers confirmed.");
  });
  it("writes a briefing and flags a silent VIP", () => {
    const v = {
      event: { status: "running" }, banners: [],
      counts: { guests: 48, replied: 31, accepted: 20, seats_requested: 42, capacity: 60, declined: 5, clarifying: 2, flagged: 0, send_failed: 0, queued_replies: 0 },
      guests: [g({ is_vip: true, name: "Vikram Rao" })],
    } as unknown as EventView;
    expect(briefing(v)[0]).toBe("31 of 48 guests have replied, and we're holding 42 covers of 60.");
    expect(briefing(v)[1]).toBe("2 guests are confirming details.");
    expect(attentionItems(v)[0].title).toBe("Vikram Rao, a VIP, hasn't confirmed yet.");
  });
  it("formats the countdown", () => {
    expect(fmtCountdown(125)).toBe("2 min 05 s left");
    expect(fmtCountdown(0)).toBe("closing now");
  });
});

describe("letter-style emails keep every rule", () => {
  const event = { code: "EV-01", name: "Annual Client Dinner", close_at: null, venue_capacity: 60 };
  it("the invite asks all three questions and offers 'stop' (R1, R3)", () => {
    const r = render("invite", { event, guest: { guest_id: "G001", name: "Neha Joshi" } });
    expect(r.subject).toBe("[EV-01] You're invited: Annual Client Dinner. Will you join us?");
    expect(r.text).toContain("Dear Neha Joshi");
    expect(r.text).toMatch(/joining us \(yes or no\)/);
    expect(r.text).toMatch(/accompany you, and if so how many/);
    expect(r.text).toMatch(/dietary preferences/);
    expect(r.text).toContain('reply "stop"');
    expect(r.text).not.toContain("\\n");
  });
  it("the final report keeps the exact report text", () => {
    const r = render("final_report", { event, reportText: "G001 | ATTENDING | 2" });
    expect(r.subject).toBe("[EV-01] Final headcount");
    expect(r.text).toContain("G001 | ATTENDING | 2");
  });
});

import { existsSync } from "node:fs";
import { eventPhoto, heroSequence, PHOTOS } from "@/lib/client/images";

describe("event photography (PRD 10.3)", () => {
  it("picks photos by event type", () => {
    expect(eventPhoto("Annual Awards Gala").src).toMatch(/gala|venue-hall/);
    expect(eventPhoto("Leadership Offsite").src).toMatch(/garden|resort/);
    expect(eventPhoto("Product Launch 2027").src).toMatch(/venue-hall|gala/);
    expect(eventPhoto("Annual Client Dinner").src).toMatch(/dinner|candle|candelabra/);
    expect(eventPhoto("Shaniwar Wada heritage walk").src).toContain("heritage");
    expect(eventPhoto("Team catch-up").src).toContain("botanical");
  });
  it("is stable for the same event", () => {
    expect(eventPhoto("Annual Client Dinner", "abc").src).toBe(eventPhoto("Annual Client Dinner", "abc").src);
  });
  it("opens the hero on the photo for the hour", () => {
    expect(heroSequence(8)[0]).toBe(PHOTOS.heroMorning);
    expect(heroSequence(19)[0]).toBe(PHOTOS.heroEvening);
    expect(heroSequence(23)[0]).toBe(PHOTOS.heroNight);
    expect(heroSequence(2)).toHaveLength(3);
  });
  it("every photo file exists in public/images", () => {
    for (const p of Object.values(PHOTOS)) expect(existsSync(`public${p.src}`), p.src).toBe(true);
  });
});

import { forecast, sheetCsv, vipNote } from "@/lib/client/planning";

describe("host planning helpers", () => {
  const view = (counts: Partial<EventView["counts"]>, guests: ViewGuest[] = [], status = "running") =>
    ({ event: { status }, counts: { guests: 20, replied: 10, accepted: 6, seats_requested: 10, capacity: 30, ...counts }, guests }) as unknown as EventView;

  it("forecasts a range from the replies so far, capped at capacity", () => {
    const f = forecast(view({}))!;
    expect(f.low).toBe(10);
    expect(f.high).toBe(20); // 10 awaiting x 60% x 1.67 per party = 10 more seats
    expect(f.mayFill).toBe(false);
    expect(forecast(view({ capacity: 12 }))!.mayFill).toBe(true);
    expect(forecast(view({ capacity: 12 }))!.high).toBe(12);
  });
  it("stays quiet when it is too early or the event is not running", () => {
    expect(forecast(view({ replied: 2 }))).toBeNull();
    expect(forecast(view({ accepted: 0 }))).toBeNull();
    expect(forecast(view({}, [], "closed"))).toBeNull();
  });
  it("writes a caterer CSV with kitchen notes and quotes safely", () => {
    const csv = sheetCsv(view({}, [g({ name: 'Ravi "R" Shah', final_status: "ATTENDING", final_count: 2, dietary: [{ who: "guest", category: "vegan", detail: "" }] })], "closed"));
    expect(csv.split("\r\n")[1]).toBe('"G001","Ravi ""R"" Shah","No","ATTENDING","2","Vegan"');
  });
  it("drafts a personal note with the first name", () => {
    expect(vipNote("Vikram Rao", "Annual Dinner")).toContain("Hi Vikram,");
  });
});

import { dietaryByGuest, nextMoment, portfolio, reserveNote } from "@/lib/client/planning";

describe("more host helpers", () => {
  it("finds the next scheduled moment", () => {
    const v = { event: { status: "running" }, now: "2026-12-01T10:00:00Z", timeline: { reminders: ["2026-12-01T09:30:00Z", "2026-12-01T10:15:00Z"], close_at: "2026-12-01T11:00:00Z" } } as unknown as EventView;
    expect(nextMoment(v)).toEqual({ label: "Reminder 2", seconds: 900 });
    expect(nextMoment({ ...v, event: { status: "closed" } } as unknown as EventView)).toBeNull();
  });
  it("lists kitchen notes per person for joining guests only", () => {
    const v = { event: { status: "running" }, guests: [
      g({ name: "Neha", state: "ACCEPTED", dietary: [{ who: "plus_one", category: "vegan", detail: "" }] }),
      g({ guest_id: "G002", name: "Arjun", state: "DECLINED", dietary: [{ who: "guest", category: "jain", detail: "" }] }),
    ] } as unknown as EventView;
    expect(dietaryByGuest(v)).toEqual([{ name: "Neha", notes: "Vegan, for their guest" }]);
  });
  it("summarises the portfolio and writes a reserve note", () => {
    const e = (p: object) => ({ id: "x", code: "EV", name: "n", status: "running", close_at: null, capacity: 10, guests: 5, replied: 2, seats: 4, escalations: 0, flagged: 0, ...p }) as never;
    const s = portfolio([e({ close_at: "2026-12-01T12:00:00Z" }), e({ escalations: 1, close_at: "2026-12-01T11:00:00Z" }), e({ status: "closed" })]);
    expect(s).toMatchObject({ open: 2, covers: 8, capacity: 20, attention: 1, sealed: 1, nextClose: "2026-12-01T11:00:00.000Z" });
    expect(reserveNote("Meera Shah", "Gala")).toContain("Hi Meera,");
  });
});
