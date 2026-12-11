// Upload -> draft -> confirm (t0) -> running. Cancel. (PRD 6.2, 6.5, 9.3)
import { emailSandbox, hasResend } from "../config";
import { readWorkbook, validateWorkbook, type RosterGuest, type ValidationResult } from "../rules/validation";
import { getStore, type Store } from "../store";
import type { EventMode, EventRow, GuestRow, User } from "../types";
import { drainOutbox, enqueueGuestEmail, sendInvalidUploadEmail } from "./outbox";
import { clock, iso, recordTransition, uid } from "./util";

export interface UploadResponse {
  event_draft_id: string | null;
  errors: { code: string; message: string }[];
  warnings: { code: string; message: string }[];
  roster_preview: (RosterGuest & { vip_label: string })[];
  event: { code: string; name: string; venue_capacity: number; host_email: string; reminder_gap_min: number; rsvp_window_min: number } | null;
  timeline_preview: { invite_at_min: number; reminders_at_min: number[]; close_at_min: number } | null;
  host_emailed: boolean;
}

/** /api/upload: validate and create a draft. Sends no guest email, ever. */
export async function createDraftFromUpload(
  file: { name: string; bytes: ArrayBuffer },
  user: User,
  mode: EventMode = "live",
  store: Store = getStore(),
): Promise<UploadResponse> {
  const running = await store.listEvents({ status: ["running", "closing"], mode: "live" });
  const v: ValidationResult = validateWorkbook(readWorkbook(file.bytes), {
    runningEventCodes: mode === "live" ? running.map((e) => e.code) : [],
  });

  // Resend test mode: say so up front instead of failing silently at the close.
  const sandbox = mode === "live" ? emailSandbox() : null;
  let sandboxHostBlocked = false;
  if (sandbox && v.ok && v.event) {
    const ok = sandbox.allowedTo;
    if (v.event.host_email.trim().toLowerCase() !== ok) {
      sandboxHostBlocked = true;
      v.ok = false;
      v.errors.push({
        severity: "error",
        code: "email_test_mode_host",
        message: `Email is in test mode and can only be delivered to ${ok}, so the final headcount could not reach ${v.event.host_email}. Set host_email to ${ok}, or use the demo, which sends no real email.`,
      });
    } else {
      const others = v.guests.filter((g) => g.email.trim().toLowerCase() !== ok).length;
      if (others)
        v.warnings.push({
          severity: "warning",
          code: "email_test_mode_guests",
          message: `Email is in test mode: ${others} of ${v.guests.length} guests are not ${ok}, so their invitations will show as undeliverable until a sending domain is verified.`,
        });
    }
  }

  let draftId: string | null = null;
  let hostEmailed = false;
  if (v.ok && v.event) {
    draftId = uid();
    const now = iso(clock.now());
    const event: EventRow = {
      id: draftId,
      code: v.event.code,
      name: v.event.name,
      venue_capacity: v.event.venue_capacity,
      host_email: v.event.host_email,
      reminder_gap_min: v.event.reminder_gap_min,
      rsvp_window_min: v.event.rsvp_window_min,
      status: "draft",
      mode,
      t0: null,
      close_at: null,
      closed_at: null,
      report_sent_at: null,
      report_text: null,
      report_failed: false,
      paused: false,
      pause_reason: null,
      last_tick_at: null,
      clock_offset_ms: 0,
      warnings: v.warnings.map((w) => w.message),
      warnings_acknowledged: false,
      created_by: user.id,
      created_at: now,
    };
    await store.createEvent(event);
    await store.insertGuests(
      v.guests.map<GuestRow>((g) => ({
        event_id: draftId!,
        guest_id: g.guest_id,
        name: g.name,
        email: g.email,
        is_vip: g.is_vip,
        roster_order: g.roster_order,
        state: "PENDING_VALIDATION",
        reminders_sent: 0,
        clarification_sent: false,
        plus_ones: null,
        dietary: [],
        clear_at: null,
        last_parse_id: null,
        undeliverable: false,
        flagged: false,
        final_status: null,
        final_count: null,
      })),
    );
  } else if (mode === "live" && v.validHostEmail && hasResend() && !sandboxHostBlocked) {
    // R18: tell the host exactly what is wrong, by email when a valid host email exists.
    const r = await sendInvalidUploadEmail(v.validHostEmail, v.eventCode, v.errors.map((e) => e.message), store);
    hostEmailed = r.sent;
  }

  await store.insertUpload({
    id: uid(),
    event_id: draftId,
    file_name: file.name.slice(0, 200),
    validation_result: { errors: v.errors, warnings: v.warnings, guests: v.guests.length },
    at: iso(clock.now()),
  });

  const gap = v.event?.reminder_gap_min ?? 0;
  const win = v.event?.rsvp_window_min ?? 0;
  return {
    event_draft_id: draftId,
    errors: v.errors.map(({ code, message }) => ({ code, message })),
    warnings: v.warnings.map(({ code, message }) => ({ code, message })),
    roster_preview: v.guests.map((g) => ({ ...g, vip_label: g.is_vip ? "VIP" : "" })),
    event: v.event,
    timeline_preview: v.ok && v.event ? { invite_at_min: 0, reminders_at_min: [gap, 2 * gap].filter((t) => t < win), close_at_min: win } : null,
    host_emailed: hostEmailed,
  };
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

/** /api/events/:id/confirm: the host's one click. Sets t0 and queues invites. */
export async function confirmEvent(eventId: string, opts: { acknowledgeWarnings: boolean }, store: Store = getStore()) {
  const event = await store.getEvent(eventId);
  if (!event) throw new HttpError(404, "Event not found.");
  if (event.status !== "draft") throw new HttpError(409, `Event is already ${event.status}.`);
  if (event.warnings.length && !opts.acknowledgeWarnings)
    throw new HttpError(422, "Please tick the box to confirm you have read the warnings.", { warnings: event.warnings });
  if (event.mode === "live") {
    if (!hasResend()) throw new HttpError(503, "Email is not configured, so a live event cannot start. Try the demo instead.");
    const clash = await store.findRunningByCode(event.code);
    if (clash) throw new HttpError(409, `${event.code} is already running. Use a new event ID.`);
  }

  const t0 = clock.now() + event.clock_offset_ms;
  const closeAt = t0 + event.rsvp_window_min * 60_000;
  const won = await store.claimEventStatus(eventId, ["draft"], "running", {
    t0: iso(t0),
    close_at: iso(closeAt),
    warnings_acknowledged: opts.acknowledgeWarnings,
    last_tick_at: iso(clock.now()),
  });
  if (!won) throw new HttpError(409, "Event was confirmed already.");

  const running = (await store.getEvent(eventId))!;
  const guests = await store.listGuests(eventId);
  // Guests are independent, so their three writes run in parallel (the database is remote).
  const POOL = 10;
  for (let i = 0; i < guests.length; i += POOL) {
    await Promise.all(
      guests.slice(i, i + POOL).map(async (g) => {
        if (await store.updateGuest(eventId, g.guest_id, { state: "INVITED" }, "PENDING_VALIDATION")) {
          await Promise.all([
            recordTransition(store, { eventId, guestId: g.guest_id, from: "PENDING_VALIDATION", to: "INVITED", reason: "Host confirmed roster; invite queued (R1)", atIso: iso(t0) }),
            enqueueGuestEmail(running, { ...g, state: "INVITED" }, "invite", null, store),
          ]);
        }
      }),
    );
  }
  return running;
}

/** Drain right after confirm; also runs on every tick, so a crash here loses nothing. */
export async function kickOutbox(eventId: string, store: Store = getStore()) {
  return drainOutbox(eventId, store);
}

export async function cancelEvent(eventId: string, store: Store = getStore()) {
  const ok = await store.claimEventStatus(eventId, ["draft", "running"], "cancelled");
  if (!ok) throw new HttpError(409, "Only a draft or running event can be cancelled.");
  const queued = await store.listMessages({ eventId, direction: "out", status: ["queued"] });
  for (const m of queued) await store.updateMessage(m.id, { status: "blocked", block_reason: "event cancelled" });
}
