import { describe, expect, it } from "vitest";
import type { ViewGuest } from "@/lib/client/api";
import { tableModel } from "@/components/SeatingTable";

const g = (p: Partial<ViewGuest>): ViewGuest => ({
  guest_id: "G001", name: "A", is_vip: false, state: "INVITED", plus_ones: null, dietary: [], reminders_sent: 0,
  clarification_sent: false, flagged: false, undeliverable: false, final_status: null, final_count: null, ...p,
});

describe("seating table model", () => {
  it("seats plus-ones, VIPs first, and counts silent guests as awaiting", () => {
    const m = tableModel([
      g({ guest_id: "G001", state: "ACCEPTED", plus_ones: 1 }),
      g({ guest_id: "G002", is_vip: true, state: "ACCEPTED", plus_ones: 0 }),
      g({ guest_id: "G003" }),
      g({ guest_id: "G004", state: "DECLINED" }),
    ], 10, false);
    expect(m.seats.map((s) => s.kind)).toEqual(["vip", "guest", "plus"]);
    expect(m.awaiting).toBe(1);
    expect(m.overflow).toBe(0);
  });
  it("never splits a party and never exceeds capacity", () => {
    const m = tableModel([
      g({ guest_id: "G001", state: "ACCEPTED", plus_ones: 3 }),
      g({ guest_id: "G002", state: "ACCEPTED", plus_ones: 2 }),
      g({ guest_id: "G003", state: "ACCEPTED", plus_ones: 0 }),
    ], 5, false);
    expect(m.seats.length).toBeLessThanOrEqual(5);
    expect(m.seats.length).toBe(5);
    expect(m.overflow).toBe(1);
  });
  it("uses the final sheet once closed", () => {
    const m = tableModel([
      g({ guest_id: "G001", final_status: "ATTENDING", final_count: 2 }),
      g({ guest_id: "G002", final_status: "WAITLISTED", final_count: 0 }),
      g({ guest_id: "G003", final_status: "NO_REPLY" }),
    ], 4, true);
    expect(m.seats.length).toBe(2);
    expect(m.overflow).toBe(1);
    expect(m.awaiting).toBe(0);
  });
});
