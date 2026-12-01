// Turns system state into the concierge's plain sentences. Pure; unit-tested.
import type { DietaryCategory, DietaryItem } from "../types";
import type { EventView, ViewGuest } from "./api";

export const KITCHEN_LABELS: Record<DietaryCategory, string> = {
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  jain: "Jain",
  gluten_free: "Gluten-free",
  nut_allergy: "Nut allergy",
  other: "Other",
};

export type Tone = "ok" | "warn" | "err" | "info" | "neutral" | "gold";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function kitchenPhrase(dietary: DietaryItem[], partySize: number): string {
  if (!dietary.length) return "";
  const cats = [...new Set(dietary.map((d) => d.category))];
  if (cats.length === 1 && dietary.length === partySize && partySize > 1) {
    const label = KITCHEN_LABELS[cats[0]].toLowerCase();
    return partySize === 2 ? ` Both ${label}.` : ` All ${label}.`;
  }
  const parts = cats.map((c) => {
    const n = dietary.filter((d) => d.category === c).length;
    const detail = c === "other" ? dietary.find((d) => d.category === "other")?.detail : "";
    return detail ? `${detail.toLowerCase()}` : `${n} ${KITCHEN_LABELS[c].toLowerCase()}`;
  });
  return ` Kitchen notes: ${parts.join(", ")}.`;
}

export function describeGuest(g: ViewGuest, closed: boolean): { label: string; tone: Tone; sentence: string } {
  if (closed || g.final_status) {
    switch (g.final_status) {
      case "ATTENDING": {
        const n = g.final_count ?? 1;
        return { label: "Confirmed", tone: "ok", sentence: `${plural(n, "cover", "covers")} confirmed.${kitchenPhrase(g.dietary, n)}` };
      }
      case "WAITLISTED":
        return { label: "Reserve list", tone: "info", sentence: "On the reserve list, and informed by letter." };
      case "DECLINED":
        return g.state === "OPTED_OUT"
          ? { label: "Regrets", tone: "neutral", sentence: "Asked not to be contacted again." }
          : { label: "Regrets", tone: "neutral", sentence: "Sends regrets." };
      case "NO_REPLY":
        return g.is_vip
          ? { label: "Your discretion", tone: "gold", sentence: "No reply. Not counted, and left to your discretion." }
          : { label: "No reply", tone: "neutral", sentence: "No reply. Not counted." };
    }
  }
  switch (g.state) {
    case "PENDING_VALIDATION":
      return { label: "Not yet invited", tone: "neutral", sentence: "Will be invited once you begin." };
    case "INVITED":
      if (g.undeliverable) return { label: "Undeliverable", tone: "err", sentence: "Our letter couldn't be delivered to this address." };
      return {
        label: "Awaiting reply",
        tone: "neutral",
        sentence: g.reminders_sent ? `Invited, with ${plural(g.reminders_sent, "gentle reminder", "gentle reminders")} so far.` : "Invited. No reply yet.",
      };
    case "CLARIFYING":
      return { label: "Confirming", tone: "warn", sentence: "Not yet certain. We've sent one gentle follow-up." };
    case "ACCEPTED": {
      const p = g.plus_ones ?? 0;
      const base = p === 0 ? "Joining." : p === 1 ? "Joining with one guest." : `Joining with ${p} guests.`;
      return { label: "Joining", tone: "ok", sentence: base + kitchenPhrase(g.dietary, 1 + p) };
    }
    case "DECLINED":
      return { label: "Regrets", tone: "neutral", sentence: "Sends regrets." };
    case "OPTED_OUT":
      return { label: "Regrets", tone: "neutral", sentence: "Asked not to be contacted again. We won't write further." };
  }
}

export function briefing(v: EventView): string[] {
  const c = v.counts;
  const status = v.event.status;
  if (status === "draft") return [`${plural(c.guests, "guest", "guests")} ready to be invited, for ${plural(c.capacity, "cover", "covers")}.`];
  if (status === "closed") {
    const covers = v.guests.reduce((n, g) => n + (g.final_status === "ATTENDING" ? g.final_count ?? 0 : 0), 0);
    return [`Replies are closed. The function sheet is sealed at ${plural(covers, "cover", "covers")} of ${c.capacity}.`];
  }
  if (status === "cancelled") return ["This event was cancelled. No further letters will be sent."];
  const lines = [`${c.replied} of ${plural(c.guests, "guest", "guests")} have replied, and we're holding ${plural(c.seats_requested, "cover", "covers")} of ${c.capacity}.`];
  const extras: string[] = [];
  if (c.clarifying) extras.push(`${plural(c.clarifying, "guest is", "guests are")} confirming details`);
  if (c.seats_requested > c.capacity) extras.push("a reserve list will be needed at the close");
  if (c.queued_replies) extras.push(`${plural(c.queued_replies, "reply is", "replies are")} being read`);
  if (extras.length) lines.push(extras.join(", ").replace(/^./, (m) => m.toUpperCase()) + ".");
  return lines;
}

export interface Attention {
  key: string;
  title: string;
  detail: string;
  guestId?: string;
}

export function attentionItems(v: EventView): Attention[] {
  const out: Attention[] = [];
  const closed = v.event.status === "closed";
  for (const b of v.banners) out.push({ key: `b:${b}`, title: b, detail: "" });
  for (const g of v.guests) {
    if (!g.is_vip) continue;
    if (closed && g.final_status === "NO_REPLY")
      out.push({ key: `vip:${g.guest_id}`, title: `${g.name}, a VIP, didn't confirm.`, detail: "They aren't counted. We've written to you so you can decide.", guestId: g.guest_id });
    else if (!closed && (g.state === "INVITED" || g.state === "CLARIFYING"))
      out.push({ key: `vip:${g.guest_id}`, title: `${g.name}, a VIP, hasn't confirmed yet.`, detail: "If there's no reply by the close, we'll write to you so you can decide.", guestId: g.guest_id });
  }
  for (const g of v.guests) {
    if (g.flagged) out.push({ key: `flag:${g.guest_id}`, title: `Please glance at how we read ${g.name}'s reply.`, detail: "It was unusual or uncertain. You can correct it below.", guestId: g.guest_id });
  }
  if (v.counts.send_failed) out.push({ key: "send", title: `${plural(v.counts.send_failed, "letter", "letters")} couldn't be sent.`, detail: "We'll keep the rest going. Check the guest list for details." });
  return out;
}

export function fmtTime(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function fmtCountdown(seconds: number | null): string {
  if (seconds === null) return "";
  if (seconds <= 0) return "closing now";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m >= 60) return `${Math.floor(m / 60)} h ${m % 60} min left`;
  return m > 0 ? `${m} min ${String(s).padStart(2, "0")} s left` : `${s} s left`;
}

export function ago(iso: string, nowIso: string): string {
  const s = Math.max(0, Math.round((Date.parse(nowIso) - Date.parse(iso)) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return fmtTime(iso);
}

export function totalCovers(v: EventView): number {
  return v.guests.reduce((n, g) => n + (g.final_status === "ATTENDING" ? g.final_count ?? 0 : 0), 0);
}
