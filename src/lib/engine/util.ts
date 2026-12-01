import crypto from "node:crypto";
import { assertTransition } from "../rules/stateMachine";
import type { Store } from "../store";
import type { EventRow, GuestState } from "../types";

/** Wall clock, replaceable in tests (fake clock, PRD 13.4). */
export const clock = { now: () => Date.now() };
export function setClock(fn: () => number) {
  clock.now = fn;
}

/** Event time: wall time plus the demo clock offset (always 0 for live events). */
export const eventNow = (e: Pick<EventRow, "clock_offset_ms">) => clock.now() + (e.clock_offset_ms || 0);
export const iso = (ms: number) => new Date(ms).toISOString();
export const uid = () => crypto.randomUUID();
export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export async function recordTransition(
  store: Store,
  args: { eventId: string; guestId: string; from: GuestState | null; to: GuestState; reason: string; messageId?: string | null; atIso: string },
) {
  if (args.from) assertTransition(args.from, args.to);
  await store.insertStateEvent({
    id: uid(),
    event_id: args.eventId,
    guest_id: args.guestId,
    from_state: args.from,
    to_state: args.to,
    reason: args.reason,
    message_id: args.messageId ?? null,
    at: args.atIso,
  });
}

export async function isGloballyPaused(store: Store): Promise<boolean> {
  const p = await store.getSetting<{ paused: boolean }>("global_pause");
  return !!p?.paused;
}
