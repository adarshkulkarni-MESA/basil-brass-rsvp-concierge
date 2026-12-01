// Host planning helpers: pure functions, unit-tested. None of these change the headcount;
// the real count is only ever what guests said, decided by the rules engine.
import type { EventSummary, EventView } from "./api";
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

/** The next scheduled thing the system will do for a running event. */
export function nextMoment(v: EventView): { label: string; seconds: number } | null {
  if (v.event.status !== "running" && v.event.status !== "closing") return null;
  const now = Date.parse(v.now);
  const upcoming = [
    ...v.timeline.reminders.map((r, i) => ({ label: `Reminder ${i + 1}`, t: Date.parse(r) })),
    ...(v.timeline.close_at ? [{ label: "Replies close and the final headcount is sent", t: Date.parse(v.timeline.close_at) }] : []),
  ].filter((m) => m.t > now);
  if (!upcoming.length) return null;
  const n = upcoming.sort((a, b) => a.t - b.t)[0];
  return { label: n.label, seconds: Math.round((n.t - now) / 1000) };
}

/** Per-person kitchen notes, so a caterer can label plates (guests who are joining only). */
export function dietaryByGuest(v: EventView): { name: string; notes: string }[] {
  const out: { name: string; notes: string }[] = [];
  const closed = v.event.status === "closed";
  for (const g of v.guests) {
    const joining = closed ? g.final_status === "ATTENDING" : g.state === "ACCEPTED";
    if (!joining || !g.dietary.length) continue;
    const parts = g.dietary.map((d) => {
      const who = d.who === "plus_one" ? "guest" : "";
      const label = d.detail ? `${KITCHEN_LABELS[d.category]} (${d.detail})` : KITCHEN_LABELS[d.category];
      return who ? `${label}, for their guest` : label;
    });
    out.push({ name: g.name || g.guest_id, notes: parts.join("; ") });
  }
  return out;
}

/** A note the host can send someone on the reserve list if a place opens up. */
export function reserveNote(guestName: string, eventName: string): string {
  const first = guestName.split(" ")[0] || guestName;
  return `Hi ${first}, a place has opened up at ${eventName} and I'd love to offer it to you. Can you let me know today if you can make it?`;
}

/** One-glance summary across every event the agency is running. */
export function portfolio(events: EventSummary[]) {
  const open = events.filter((e) => e.status === "running" || e.status === "closing");
  const closes = open.map((e) => (e.close_at ? Date.parse(e.close_at) : NaN)).filter((t) => !Number.isNaN(t)).sort((a, b) => a - b);
  return {
    open: open.length,
    covers: open.reduce((n, e) => n + e.seats, 0),
    capacity: open.reduce((n, e) => n + e.capacity, 0),
    attention: events.filter((e) => e.escalations > 0 || e.flagged > 0).length,
    sealed: events.filter((e) => e.status === "closed").length,
    nextClose: closes.length ? new Date(closes[0]).toISOString() : null,
  };
}
