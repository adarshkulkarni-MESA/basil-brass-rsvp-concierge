// send_guest_email / send_host_email (PRD 8.1). Every email is a database row before it is
// an email: enqueue writes a row keyed on (event, guest, kind); drain re-checks the send
// rule right before the provider call, so a reply landing mid-tick is never followed by a
// reminder (PRD 8.2). Allow-list: guests' own roster address, or the event's host only (R17).
import { CAPS, config, hasResend } from "../config";
import { mailerFor, newRfcMessageId, ResendMailer, sendWithRetry } from "../email/mailer";
import { render } from "../email/templates";
import { getStore, type Store } from "../store";
import type { EventRow, GuestEmailKind, GuestRow, HostEmailKind, MessageRow } from "../types";
import { eventNow, iso, isGloballyPaused, uid } from "./util";

const EMAIL_COST_INR = 0.08; // approx per email on a paid Resend plan; re-check at setup

export async function enqueueGuestEmail(
  event: EventRow,
  guest: GuestRow,
  kind: GuestEmailKind,
  meta: Record<string, unknown> | null = null,
  store: Store = getStore(),
) {
  const ctx = { event, guest };
  const keySuffix = typeof meta?.key === "string" ? `:${meta.key}` : "";
  return store.insertMessage({
    id: uid(),
    event_id: event.id,
    guest_id: guest.guest_id,
    direction: "out",
    kind,
    subject: render(kind, ctx).subject,
    to_email: guest.email,
    from_email: null,
    idempotency_key: `${event.id}:${guest.guest_id}:${kind}${keySuffix}`,
    provider_message_id: null,
    rfc_message_id: newRfcMessageId(),
    in_reply_to: null,
    body: null,
    status: "queued",
    attempts: 0,
    error: null,
    block_reason: null,
    meta,
    created_at: iso(eventNow(event)),
    sent_at: null,
  });
}

export async function enqueueHostEmail(
  event: EventRow,
  kind: HostEmailKind,
  keySuffix: string,
  meta: Record<string, unknown> | null = null,
  store: Store = getStore(),
) {
  const subject = render(kind, { event, escalation: meta as never }).subject;
  return store.insertMessage({
    id: uid(),
    event_id: event.id,
    guest_id: null,
    direction: "out",
    kind,
    subject,
    to_email: event.host_email,
    from_email: null,
    idempotency_key: `${event.id}:host:${kind}:${keySuffix}`,
    provider_message_id: null,
    rfc_message_id: newRfcMessageId(),
    in_reply_to: null,
    body: null,
    status: "queued",
    attempts: 0,
    error: null,
    block_reason: null,
    meta,
    created_at: iso(eventNow(event)),
    sent_at: null,
  });
}

/** Why a guest email may not go out now, or null if it may. Pure. */
export function guestSendBlock(kind: GuestEmailKind, event: EventRow, guest: GuestRow | null, now: number): string | null {
  if (!guest) return "not a roster guest (R17)";
  // The one letter a decliner receives: a single thank-you, right after their reply (never reminders).
  if (kind === "declined_ack") {
    if (guest.state !== "DECLINED") return `guest ${guest.state}`;
    if (guest.undeliverable) return "address undeliverable";
    if (event.status !== "running" && event.status !== "closing") return `event ${event.status}`;
    return null;
  }
  if (guest.state === "DECLINED" || guest.state === "OPTED_OUT") return `guest ${guest.state} (R3)`;
  if (guest.undeliverable) return "address undeliverable";
  const closeAt = event.close_at ? Date.parse(event.close_at) : 0;
  switch (kind) {
    case "invite":
      if (event.status !== "running") return `event ${event.status}`;
      if (guest.state !== "INVITED") return `guest ${guest.state}`;
      if (now >= closeAt) return "window closed";
      return null;
    case "reminder_1":
    case "reminder_2":
      if (event.status !== "running") return `event ${event.status}`;
      if (guest.state !== "INVITED") return `guest ${guest.state} (no reminder after a reply)`;
      if (now >= closeAt) return "no reminder at or after close (R2)";
      return null;
    case "clarify":
      if (event.status !== "running") return `event ${event.status}`;
      if (guest.state !== "CLARIFYING") return `guest ${guest.state}`;
      if (now >= closeAt) return "window closed";
      return null;
    case "waitlist":
      if (guest.final_status !== "WAITLISTED") return "guest not waitlisted";
      return null;
    case "confirmed":
      if (event.status !== "running") return `event ${event.status}`;
      if (guest.state !== "ACCEPTED") return `guest ${guest.state}`;
      return null;
  }
  return null;
}

export interface DrainResult {
  sent: number;
  blocked: number;
  failed: number;
  skippedPaused: number;
}

/** Sends queued emails for one event, at most CAPS.sendsPerSecond per second for Resend. */
export async function drainOutbox(eventId: string, store: Store = getStore(), limit = 500): Promise<DrainResult> {
  const result: DrainResult = { sent: 0, blocked: 0, failed: 0, skippedPaused: 0 };
  const queued = await store.listMessages({ eventId, direction: "out", status: ["queued"], limit });
  if (!queued.length) return result;

  const event0 = await store.getEvent(eventId);
  if (!event0) return result;
  const mailer = mailerFor(event0.mode);
  const globalPause = await isGloballyPaused(store);
  const minGapMs = mailer.name === "resend" || mailer.name === "smtp" ? Math.ceil(1000 / CAPS.sendsPerSecond) : 0;

  // Host emails at close first (escalations "at once", then the report), then guests.
  const priority: Record<string, number> = { escalation: 0, final_report: 1, invalid_upload: 1 };
  queued.sort((a, b) => (priority[a.kind] ?? 2) - (priority[b.kind] ?? 2) || a.created_at.localeCompare(b.created_at));

  // Read once per drain (the database is remote; per-message reads made sends slow).
  const event = event0;
  if (globalPause || event.paused) {
    result.skippedPaused = queued.length;
    return result;
  }
  const guestCount = (await store.listGuests(eventId)).length;
  let sentSoFar = await store.countOutbound(eventId);
  let ceilingHit = false;

  const sendOne = async (msg: MessageRow) => {
    if (ceilingHit) return;
    if (!(await store.claimMessage(msg.id, ["queued"], "sending"))) return;

    // Email ceiling (5 × guests + 10): a hard stop, not an alert.
    if (sentSoFar >= CAPS.emailCeiling(guestCount)) {
      ceilingHit = true;
      await store.updateMessage(msg.id, { status: "queued" });
      await pauseEvent(event, "email ceiling reached", store);
      result.skippedPaused++;
      return;
    }

    const now = eventNow(event);
    let to: string;
    let rendered: { subject: string; text: string };
    if (msg.guest_id) {
      // Fresh read of this guest right before the provider call (PRD 8.2).
      const guest = await store.getGuest(eventId, msg.guest_id);
      const block = guestSendBlock(msg.kind as GuestEmailKind, event, guest, now);
      if (block || !guest || msg.to_email !== guest.email) {
        await store.updateMessage(msg.id, { status: "blocked", block_reason: block ?? "address not on roster (R17)" });
        result.blocked++;
        return;
      }
      to = guest.email;
      rendered = render(msg.kind as GuestEmailKind, {
        event,
        guest,
        clarifyMissing: (msg.meta?.missing as ("attendance" | "plus_ones")[]) ?? undefined,
      });
    } else {
      if (msg.to_email !== event.host_email) {
        await store.updateMessage(msg.id, { status: "blocked", block_reason: "not the event host (R17)" });
        result.blocked++;
        return;
      }
      to = event.host_email;
      rendered = render(msg.kind as HostEmailKind, {
        event,
        reportText: event.report_text ?? "",
        escalation: msg.meta as never,
        validationErrors: (msg.meta?.errors as string[]) ?? [],
      });
    }

    sentSoFar++;
    const res = await sendWithRetry(mailer, {
      to,
      subject: rendered.subject,
      text: rendered.text,
      rfcMessageId: msg.rfc_message_id!,
      eventMode: event.mode,
    });
    const sentAt = iso(eventNow(event));
    if (res.ok) {
      await store.updateMessage(msg.id, { status: "sent", provider_message_id: res.providerId, attempts: res.attempts, sent_at: sentAt, error: null });
      result.sent++;
      if (event.mode === "live") await store.insertCost({ id: uid(), event_id: event.id, kind: "email", units: 1, cost_inr: EMAIL_COST_INR, at: sentAt });
      if (msg.kind === "reminder_1" || msg.kind === "reminder_2") {
        const g = await store.getGuest(eventId, msg.guest_id!);
        if (g) await store.updateGuest(eventId, g.guest_id, { reminders_sent: Math.min(2, g.reminders_sent + 1) });
      }
      if (msg.kind === "final_report") await store.updateEvent(eventId, { report_sent_at: sentAt, report_failed: false });
    } else {
      sentSoFar--;
      if (res.kind === "permanent" && msg.guest_id) {
        // Bounce / invalid address: skip, mark undeliverable, list in report notes. No retry.
        await store.updateMessage(msg.id, { status: "undeliverable", attempts: res.attempts, error: res.error });
        await store.updateGuest(eventId, msg.guest_id, { undeliverable: true });
        result.failed++;
      } else {
        await store.updateMessage(msg.id, { status: "send_failed", attempts: res.attempts, error: res.error });
        result.failed++;
        // Final report failed after the cap: red banner with the report in the app.
        if (msg.kind === "final_report") await store.updateEvent(eventId, { report_failed: true });
      }
    }
  };

  // Host emails first, in order; then guests. Resend is paced at <= 8/s (sequential with a
  // gap); the demo outbox has no provider, so guest letters go out a few at a time.
  const hostMsgs = queued.filter((m) => !m.guest_id);
  const guestMsgs = queued.filter((m) => m.guest_id);
  for (const m of hostMsgs) await sendOne(m);
  if (minGapMs) {
    for (const m of guestMsgs) {
      await sendOne(m);
      await new Promise((r) => setTimeout(r, minGapMs));
    }
  } else {
    const POOL = 6;
    for (let i = 0; i < guestMsgs.length; i += POOL) await Promise.all(guestMsgs.slice(i, i + POOL).map(sendOne));
  }
  return result;
}

export async function pauseEvent(event: EventRow, reason: string, store: Store = getStore()) {
  if (event.paused) return;
  await store.updateEvent(event.id, { paused: true, pause_reason: reason });
  await sendOwnerAlert(`[${event.code}] Event paused: ${reason}`, `Sending for ${event.code} (${event.name}) is paused because: ${reason}. Review it on the Health page before resuming.`, store);
}

/**
 * Operational alert to the agency owner (budget tripped, cap tripped). Not a guest or host
 * email; goes only to OWNER_EMAILS and only when live email is configured.
 */
export async function sendOwnerAlert(subject: string, text: string, store: Store = getStore()) {
  const key = `owner_alert:${subject}:${new Date().toISOString().slice(0, 10)}`;
  if (await store.getSetting(key)) return; // once per subject per day
  await store.setSetting(key, { at: new Date().toISOString() });
  console.warn(`[owner-alert] ${subject}`);
  if (!hasResend() || !config.ownerEmails.length) return;
  const mailer = new ResendMailer();
  for (const to of config.ownerEmails) {
    await sendWithRetry(mailer, { to, subject, text, rfcMessageId: newRfcMessageId(), eventMode: "live" }).catch(() => undefined);
  }
}

/** Invalid upload email (R18): no event exists yet, so this is sent directly to the host. */
export async function sendInvalidUploadEmail(hostEmail: string, eventCode: string | null, errors: string[], store: Store = getStore()) {
  if (!hasResend()) return { sent: false, reason: "email not configured" };
  const event = { code: eventCode || "UPLOAD", name: "", close_at: null, venue_capacity: 0 };
  const rendered = render("invalid_upload", { event, validationErrors: errors });
  const rfc = newRfcMessageId();
  const msg: MessageRow = {
    id: uid(),
    event_id: null,
    guest_id: null,
    direction: "out",
    kind: "invalid_upload",
    subject: rendered.subject,
    to_email: hostEmail,
    from_email: null,
    idempotency_key: `upload:${uid()}`,
    provider_message_id: null,
    rfc_message_id: rfc,
    in_reply_to: null,
    body: null,
    status: "sending",
    attempts: 0,
    error: null,
    block_reason: null,
    meta: { errors },
    created_at: new Date().toISOString(),
    sent_at: null,
  };
  await store.insertMessage(msg);
  const res = await sendWithRetry(mailerFor("live"), { to: hostEmail, subject: rendered.subject, text: rendered.text, rfcMessageId: rfc, eventMode: "live" });
  await store.updateMessage(msg.id, res.ok ? { status: "sent", sent_at: new Date().toISOString(), attempts: res.attempts } : { status: "send_failed", error: res.error, attempts: res.attempts });
  return { sent: res.ok };
}
