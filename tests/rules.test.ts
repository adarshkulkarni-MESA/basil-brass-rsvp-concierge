import { describe, expect, it } from "vitest";
import { allocate } from "@/lib/rules/allocate";
import { buildReport, REPORT_LINE_RE } from "@/lib/rules/report";
import { dueReminder, reminderTimes } from "@/lib/rules/schedule";
import { assertTransition, decide, IllegalTransitionError } from "@/lib/rules/stateMachine";
import type { GuestEmailKind, GuestState, ParsedReply } from "@/lib/types";

const at = (min: number) => new Date(Date.UTC(2026, 11, 1, 10, min)).toISOString();

describe("DP6 allocation (R7, R8)", () => {
  it("seats a late VIP party first and waitlists the latest non-VIPs; never exceeds capacity", () => {
    const parties = [
      ...Array.from({ length: 5 }, (_, i) => ({ guest_id: `G00${i + 1}`, is_vip: false, plus_ones: 1, clear_at: at(i) })),
      { guest_id: "G009", is_vip: true, plus_ones: 2, clear_at: at(30) },
    ];
    const out = allocate(parties, 10);
    expect(out.find((a) => a.guest_id === "G009")).toEqual({ guest_id: "G009", status: "ATTENDING", count: 3 });
    expect(out.reduce((n, a) => n + a.count, 0)).toBeLessThanOrEqual(10);
    expect(out.filter((a) => a.status === "WAITLISTED").map((a) => a.guest_id)).toEqual(["G004", "G005"]);
  });

  it("never splits a party: waitlists the party of 2 and seats the next solo", () => {
    const out = allocate(
      [
        { guest_id: "G001", is_vip: false, plus_ones: 8, clear_at: at(1) },
        { guest_id: "G002", is_vip: false, plus_ones: 1, clear_at: at(2) },
        { guest_id: "G003", is_vip: false, plus_ones: 0, clear_at: at(3) },
      ],
      10,
    );
    expect(out.map((a) => a.status)).toEqual(["ATTENDING", "WAITLISTED", "ATTENDING"]);
  });

  it("exactly capacity: no waitlist", () => {
    const out = allocate([{ guest_id: "G001", is_vip: false, plus_ones: 4, clear_at: at(1) }, { guest_id: "G002", is_vip: false, plus_ones: 4, clear_at: at(2) }], 10);
    expect(out.every((a) => a.status === "ATTENDING")).toBe(true);
    expect(out.reduce((n, a) => n + a.count, 0)).toBe(10);
  });

  it("breaks ties on clear_at by guest id", () => {
    const out = allocate([{ guest_id: "G010", is_vip: false, plus_ones: 0, clear_at: at(1) }, { guest_id: "G002", is_vip: false, plus_ones: 0, clear_at: at(1) }], 1);
    expect(out.find((a) => a.status === "ATTENDING")!.guest_id).toBe("G002");
  });
});

describe("DP5 reminder timing (R2)", () => {
  const tl = (gap: number, win: number) => ({ t0: 0, closeAt: win * 60_000, gapMs: gap * 60_000 });
  it("gap 15, window 45: reminders at 15 and 30 only", () => {
    expect(reminderTimes(tl(15, 45)).map((t) => t / 60_000)).toEqual([15, 30]);
  });
  it("gap 20, window 40: second reminder would land at close, so it is not sent", () => {
    expect(reminderTimes(tl(20, 40)).map((t) => t / 60_000)).toEqual([20]);
  });
  it("gap at least the window: no reminders", () => {
    expect(reminderTimes(tl(45, 45))).toEqual([]);
  });
  it("missed ticks never send two at once", () => {
    const none = new Set<GuestEmailKind>();
    expect(dueReminder(tl(15, 45), 31 * 60_000, none)).toBe("reminder_2");
    expect(dueReminder(tl(15, 45), 31 * 60_000, new Set<GuestEmailKind>(["reminder_2"]))).toBeNull();
    expect(dueReminder(tl(15, 45), 14 * 60_000, none)).toBeNull();
    expect(dueReminder(tl(15, 45), 45 * 60_000, none)).toBeNull();
  });
});

const P = (p: Partial<ParsedReply>): ParsedReply => ({ opt_out: "no", attendance: "yes", plus_ones: 0, dietary: [], evidence: {}, confidence: "high", missing: [], ...p });
const G = (state: GuestState, clarification_sent = false) => ({ state, clarification_sent, plus_ones: null, dietary: [] });

describe("DP4 state machine (PRD 6.1, 7.4)", () => {
  it("rejects illegal transitions", () => {
    expect(() => assertTransition("DECLINED", "ACCEPTED")).toThrow(IllegalTransitionError);
    expect(() => assertTransition("ACCEPTED", "CLARIFYING")).toThrow(IllegalTransitionError);
    expect(() => assertTransition("INVITED", "CLARIFYING")).not.toThrow();
  });
  it("opt-out short-circuits everything", () => {
    expect(decide({ guest: G("INVITED"), parsed: P({ opt_out: "yes", attendance: "yes" }), nowIso: at(1) }).toState).toBe("OPTED_OUT");
  });
  it("unclear with no clarification yet -> one clarification", () => {
    const d = decide({ guest: G("INVITED"), parsed: P({ attendance: "unclear", plus_ones: "unknown" }), nowIso: at(1) });
    expect(d.toState).toBe("CLARIFYING");
    expect(d.sendClarification).toBe(true);
  });
  it("second unclear reply after clarification -> nothing more", () => {
    const d = decide({ guest: G("CLARIFYING", true), parsed: P({ attendance: "unclear" }), nowIso: at(1) });
    expect(d.sendClarification).toBe(false);
    expect(d.toState).toBeNull();
  });
  it("declined is final (R11)", () => {
    const d = decide({ guest: G("DECLINED"), parsed: P({ attendance: "yes" }), nowIso: at(1) });
    expect(d.ignored).toBe(true);
    expect(d.toState).toBeNull();
  });
  it("accepted +1 then +2: latest wins", () => {
    const d = decide({ guest: G("ACCEPTED"), parsed: P({ plus_ones: 2 }), nowIso: at(5) });
    expect(d.patch.plus_ones).toBe(2);
  });
  it("large party or low confidence is flagged but still acted on", () => {
    const d = decide({ guest: G("INVITED"), parsed: P({ plus_ones: 8 }), nowIso: at(1) });
    expect(d.toState).toBe("ACCEPTED");
    expect(d.flag).toBe(true);
  });
});

describe("DP8 report format (PRD 6.4)", () => {
  it("matches the line format, totals and dietary", () => {
    const r = buildReport(
      "EV-01",
      [
        { guest_id: "G001", roster_order: 0, final_status: "ATTENDING", final_count: 2, dietary: [{ who: "guest", category: "vegetarian", detail: "" }, { who: "plus_one", category: "other", detail: "no shellfish" }] },
        { guest_id: "G002", roster_order: 1, final_status: "DECLINED", final_count: 0, dietary: [] },
        { guest_id: "G003", roster_order: 2, final_status: "WAITLISTED", final_count: 0, dietary: [{ who: "guest", category: "vegan", detail: "" }] },
        { guest_id: "G004", roster_order: 3, final_status: "NO_REPLY", final_count: 0, dietary: [] },
      ],
      { escalatedVips: ["G004"], unmatchedReplies: 0, lateReplies: 0, ignoredAfterFinal: [], undeliverable: [], flagged: [] },
    );
    expect(r.subject).toBe("[EV-01] Final headcount");
    const lines = r.text.split("\n");
    expect(lines.slice(0, 4).every((l) => REPORT_LINE_RE.test(l))).toBe(true);
    expect(r.text).toContain("Total headcount (including plus-ones): 2");
    expect(r.text).toContain("Dietary: vegetarian 1, vegan 0, Jain 0, gluten-free 0, nut allergy 0, other 1 (no shellfish)");
    expect(r.text).toContain("Notes: 1 VIP escalated (G004). 0 unmatched replies. 0 late replies.");
  });
});
