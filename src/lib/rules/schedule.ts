// Event timeline (PRD 6.2, rule R2). Pure: which reminder, if any, is due right now.
import type { GuestEmailKind } from "../types";

export interface Timeline {
  t0: number; // ms
  closeAt: number; // ms
  gapMs: number;
}

/** Times of the reminders that will fire: strictly before close, at most two. */
export function reminderTimes({ t0, closeAt, gapMs }: Timeline): number[] {
  const out: number[] = [];
  for (let i = 1; i <= 2; i++) {
    const at = t0 + i * gapMs;
    if (at < closeAt) out.push(at);
  }
  return out;
}

/**
 * The reminder to send now for a guest still INVITED, or null. If ticks were missed
 * and both are overdue, only the latest is sent, so a guest never gets two at once.
 */
export function dueReminder(
  tl: Timeline,
  now: number,
  alreadyQueued: Set<GuestEmailKind>,
): "reminder_1" | "reminder_2" | null {
  if (now >= tl.closeAt) return null;
  const times = reminderTimes(tl);
  let due: "reminder_1" | "reminder_2" | null = null;
  times.forEach((at, i) => {
    if (now >= at) due = i === 0 ? "reminder_1" : "reminder_2";
  });
  if (!due) return null;
  if (alreadyQueued.has(due)) return null;
  // reminder_2 already went (or was blocked) -> nothing more. reminder_1 overdue but
  // reminder_2 due too -> send reminder_2 only.
  if (due === "reminder_1" && alreadyQueued.has("reminder_2")) return null;
  return due;
}

/** Next moment something happens for this event (used by the demo "Skip" button). */
export function nextEventTime(tl: Timeline, now: number): number {
  const upcoming = [...reminderTimes(tl), tl.closeAt].filter((t) => t > now);
  return upcoming.length ? Math.min(...upcoming) : tl.closeAt;
}
