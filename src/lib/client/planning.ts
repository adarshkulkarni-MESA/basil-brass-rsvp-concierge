// Host planning helpers: pure functions, unit-tested. None of these change the headcount;
// the real count is only ever what guests said, decided by the rules engine.
import type { EventView } from "./api";
import { KITCHEN_LABELS } from "./describe";

export interface Forecast {
  /** Seats held today (never above capacity). */
  low: number;
  /** Seats if everyone still to reply answers like those who already have. */
  high: number;
  mayFill: boolean;
  basis: string;
}

/**
 * A planning estimate while replies are still coming in. Needs at least three decided replies,
 * and assumes the guests still to reply say yes at the same rate and bring the same party size.
 */
export function forecast(v: EventView): Forecast | null {
  if (v.event.status !== "running" && v.event.status !== "closing") return null;
  const c = v.counts;
  const decided = c.replied;
  if (decided < 3 || c.accepted === 0) return null;
  const awaiting = Math.max(0, c.guests - decided);
  const rate = c.accepted / decided;
  const party = c.seats_requested / c.accepted;
  const projected = Math.round(c.seats_requested + awaiting * rate * party);
  const low = Math.min(c.seats_requested, c.capacity);
  return {
    low,
    high: Math.max(low, Math.min(c.capacity, projected)),
    mayFill: projected >= c.capacity,
    basis: `${Math.round(rate * 100)}% of repliers are joining, in parties of about ${party.toFixed(1)}.`,
  };
}

/** Caterer-friendly CSV of the sealed sheet: one line per guest. */
export function sheetCsv(v: EventView): string {
  const q = (s: string | number) => `"${String(s).replace(/"/g, '""')}"`;
  const rows = [["guest_id", "name", "vip", "status", "covers", "kitchen_notes"].map(q).join(",")];
  for (const g of v.guests) {
    const notes = g.dietary.map((d) => (d.detail ? `${KITCHEN_LABELS[d.category]} (${d.detail})` : KITCHEN_LABELS[d.category])).join("; ");
    rows.push([g.guest_id, g.name, g.is_vip ? "Yes" : "No", g.final_status ?? "NO_REPLY", g.final_count ?? 0, notes].map(q).join(","));
  }
  return rows.join("\r\n");
}

/** A short note the host can send a silent VIP personally (the system never writes to them twice). */
export function vipNote(guestName: string, eventName: string): string {
  const first = guestName.split(" ")[0] || guestName;
  return `Hi ${first}, we're finalising numbers for ${eventName} and would love to have you with us. Could you let me know if you can join, whether you'll bring anyone, and any dietary needs? A one-line reply is plenty. Thank you!`;
}
