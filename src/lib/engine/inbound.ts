// Inbound replies: record (dedupe) -> fetch body -> match_reply -> parse_reply -> code decides.
// The webhook stores the reply and returns 200 at once; work here is idempotent and is
// retried by the tick (PRD 9.3, 11 Q3 "Burst").
import { CAPS, config, PROMPT_VERSION } from "../config";
import { eventCodeFromSubject, fetchInboundBody } from "../email/inbound";
import { parseReply } from "../parse/llm";
import { stripReply } from "../parse/stripReply";
import { decide, mergeWithPrevious } from "../rules/stateMachine";
import { getStore, type Store } from "../store";
import type { EventRow, GuestRow, MessageRow, ParsedReply } from "../types";
import { drainOutbox, enqueueGuestEmail, sendOwnerAlert } from "./outbox";
import { clock, eventNow, iso, recordTransition, sha256, uid } from "./util";

export interface InboundInput {
  providerId: string;
  from: string;
  subject: string;
  inReplyTo: string | null;
  body?: string | null; // demo replies carry the body; Resend webhooks do not
  eventIdHint?: string | null;
  receivedAtIso?: string;
}

export async function recordInbound(input: InboundInput, store: Store = getStore()) {
  return store.insertMessage({
    id: uid(),
    event_id: input.eventIdHint ?? null,
    guest_id: null,
    direction: "in",
    kind: "reply",
    subject: input.subject.slice(0, 300),
    to_email: null,
    from_email: input.from.toLowerCase(),
    idempotency_key: `in:${input.providerId}`,
    provider_message_id: input.providerId,
    rfc_message_id: null,
    in_reply_to: input.inReplyTo,
    body: input.body ?? null,
    status: "received",
    attempts: 0,
    error: null,
    block_reason: null,
    meta: null,
    created_at: input.receivedAtIso ?? iso(clock.now()),
    sent_at: null,
  });
}

/** match_reply: In-Reply-To first, then sender + [EV-xx] in subject. Never guesses (R16). */
export async function matchReply(msg: MessageRow, store: Store): Promise<{ event: EventRow | null; guest: GuestRow | null }> {
  let event: EventRow | null = null;
  let guest: GuestRow | null = null;
  const from = (msg.from_email ?? "").toLowerCase();

  if (msg.in_reply_to) {
    const parent = await store.findMessageByRfcId(msg.in_reply_to.trim());
    if (parent?.event_id && parent.guest_id && parent.direction === "out") {
      event = await store.getEvent(parent.event_id);
      const g = event ? await store.getGuest(event.id, parent.guest_id) : null;
      // Same thread but a different sender (e.g. a spouse's address) is unmatched, not guessed.
      if (g && g.email === from) guest = g;
      return { event, guest };
    }
  }

  if (msg.event_id) event = await store.getEvent(msg.event_id);
  const code = eventCodeFromSubject(msg.subject);
  if (!event && code) {
    event = await store.findRunningByCode(code);
    if (!event) {
      const recent = (await store.listEvents({ mode: "live" })).find((e) => e.code.toLowerCase() === code.toLowerCase());
      event = recent ?? null;
    }
  }
  if (event) {
    const guests = await store.listGuests(event.id);
    guest = guests.find((g) => g.email === from) ?? null;
  }
  return { event, guest };
}

const PENDING: MessageRow["status"][] = ["received", "parse_queued", "body_fetch_failed"];

export interface ProcessResult {
  status: MessageRow["status"];
  reason: string;
  guestId?: string;
}

/**
 * Processes one inbound reply. The webhook's background job and the tick can both pick up
 * the same reply, so the message is claimed atomically first: only one caller does the
 * work. A claim that dies mid-way (timeout, crash) is released by the tick after 3 minutes.
 */
export async function processInbound(messageId: string, store: Store = getStore()): Promise<ProcessResult> {
  const msg = await store.getMessage(messageId);
  if (!msg) return { status: "unmatched", reason: "message not found" };
  if (!PENDING.includes(msg.status)) return { status: msg.status, reason: "already processed" };
  if (!(await store.claimMessage(msg.id, [msg.status], "processing"))) return { status: "processing", reason: "being processed by another worker" };
  await store.updateMessage(msg.id, { meta: { ...(msg.meta ?? {}), claimed_at: iso(clock.now()), prev_status: msg.status } });
  try {
    return await processClaimed(msg, store);
  } catch (e) {
    await store.updateMessage(msg.id, { status: msg.status, error: (e as Error).message.slice(0, 300) });
    throw e;
  }
}

/** Releases claims older than 3 minutes so a crashed worker never strands a reply. */
export async function releaseStaleClaims(store: Store = getStore()) {
  const stuck = await store.listMessages({ direction: "in", status: ["processing"] });
  let released = 0;
  for (const m of stuck) {
    const at = Date.parse(String(m.meta?.claimed_at ?? m.created_at));
    if (clock.now() - at > 3 * 60_000) {
      await store.claimMessage(m.id, ["processing"], (m.meta?.prev_status as MessageRow["status"]) ?? "received");
      released++;
    }
  }
  return released;
}

async function processClaimed(msg: MessageRow, store: Store): Promise<ProcessResult> {

  // Body: demo replies carry it; live replies need one extra call.
  let body = msg.body;
  let inReplyTo = msg.in_reply_to;
  if (body === null) {
    try {
      const b = await fetchInboundBody(msg.provider_message_id!);
      body = b.text;
      inReplyTo = inReplyTo ?? b.inReplyTo;
      await store.updateMessage(msg.id, { body, in_reply_to: inReplyTo });
    } catch (e) {
      await store.updateMessage(msg.id, { status: "body_fetch_failed", attempts: msg.attempts + 1, error: (e as Error).message });
      return { status: "body_fetch_failed", reason: (e as Error).message };
    }
  }
  const current = { ...msg, body, in_reply_to: inReplyTo };

  const { event, guest } = await matchReply(current, store);
  if (!event || !guest) {
    await store.updateMessage(msg.id, { status: "unmatched", event_id: event?.id ?? null, block_reason: "sender not on roster (R16)" });
    return { status: "unmatched", reason: "sender not on roster (R16)" };
  }
  const base = { event_id: event.id, guest_id: guest.guest_id };

  // R12: replies arriving after close are logged and not acted on.
  const receivedAt = Date.parse(msg.created_at);
  if (!event.close_at || event.status === "cancelled" || event.status === "draft" || receivedAt >= Date.parse(event.close_at)) {
    await store.updateMessage(msg.id, { ...base, status: "late", block_reason: "arrived after close (R12)" });
    return { status: "late", reason: "arrived after close (R12)", guestId: guest.guest_id };
  }
  // R11: declined and opted-out are final.
  if (guest.state === "DECLINED" || guest.state === "OPTED_OUT") {
    await store.updateMessage(msg.id, { ...base, status: "ignored_final", block_reason: `guest already ${guest.state} (R11)` });
    return { status: "ignored_final", reason: `guest already ${guest.state} (R11)`, guestId: guest.guest_id };
  }
  // Per-guest parse cap (PRD 11 Q4): further replies are flagged for the host, not parsed.
  if ((await store.countParsesForGuest(event.id, guest.guest_id)) >= CAPS.maxParsesPerGuest) {
    await store.updateMessage(msg.id, { ...base, status: "processed", block_reason: "parse cap reached; flagged for host" });
    await store.updateGuest(event.id, guest.guest_id, { flagged: true });
    return { status: "processed", reason: "parse cap reached", guestId: guest.guest_id };
  }
  // Daily budget: parsing pauses; no guest email goes out on a guess.
  if (event.mode === "live" && (await overDailyBudget(store))) {
    await store.updateMessage(msg.id, { ...base, status: "parse_queued", block_reason: "daily model budget reached" });
    await sendOwnerAlert("Daily model budget reached", `Reply parsing is paused until tomorrow or until the budget (DAILY_LLM_BUDGET_INR=${config.dailyLlmBudgetInr}) is raised. Replies are queued, not lost.`, store);
    return { status: "parse_queued", reason: "daily budget reached", guestId: guest.guest_id };
  }

  const stripped = stripReply(body ?? "");
  const hash = sha256(`${PROMPT_VERSION}\n${stripped}`);
  const cached = await store.findParseByHash(hash, PROMPT_VERSION);

  let parsed: ParsedReply;
  let invalid = false;
  const parseId = uid();
  const nowMs = eventNow(event);
  if (cached) {
    parsed = cached.fields;
    await store.insertParse({ ...cached, id: parseId, message_id: msg.id, event_id: event.id, guest_id: guest.guest_id, cost_inr: 0, latency_ms: 0, created_at: iso(nowMs) });
  } else {
    const out = await parseReply(event.name, stripped, { event_id: event.id, guest_id: guest.guest_id, message_id: msg.id });
    if (out.status === "provider_error") {
      // Transient: queue and retry each tick until close; at close it counts as unclear.
      await store.updateMessage(msg.id, { ...base, status: "parse_queued", attempts: msg.attempts + 1, error: out.error ?? "provider error" });
      return { status: "parse_queued", reason: out.error ?? "provider error", guestId: guest.guest_id };
    }
    invalid = out.status === "invalid_after_retry";
    parsed = out.parsed;
    await store.insertParse({
      id: parseId,
      message_id: msg.id,
      event_id: event.id,
      guest_id: guest.guest_id,
      prompt_version: out.promptVersion,
      model: out.model,
      text_hash: hash,
      fields: parsed,
      confidence: parsed.confidence,
      latency_ms: out.latencyMs,
      cost_inr: out.costInr,
      trace_id: out.traceId,
      outcome: invalid ? "invalid_after_retry" : "parsed",
      created_at: iso(nowMs),
    });
    if (out.costInr > 0) await store.insertCost({ id: uid(), event_id: event.id, kind: "llm", units: out.usage.input + out.usage.output, cost_inr: out.costInr, at: iso(clock.now()) });
  }

  return applyDecision(event, guest, parsed, { messageId: msg.id, parseId, invalid, store, reasonPrefix: "" }).then(async (r) => {
    await store.updateMessage(msg.id, { ...base, status: "processed", block_reason: null, error: null });
    return { status: "processed" as const, reason: r, guestId: guest.guest_id };
  });
}

/** Code decides (PRD 7.4). Shared by replies and host corrections. */
export async function applyDecision(
  event: EventRow,
  guest0: GuestRow,
  parsedIn: ParsedReply,
  opts: { messageId: string | null; parseId: string | null; invalid: boolean; store: Store; reasonPrefix: string; fromHost?: boolean },
): Promise<string> {
  const { store } = opts;
  // Optimistic concurrency: re-read and retry once if the guest moved under us.
  for (let attempt = 0; attempt < 3; attempt++) {
    const guest = attempt === 0 ? guest0 : (await store.getGuest(event.id, guest0.guest_id))!;
    let parsed = parsedIn;
    if (guest.state === "CLARIFYING" && guest.last_parse_id && !opts.fromHost) {
      const prev = await store.getParse(guest.last_parse_id);
      parsed = mergeWithPrevious(prev?.fields ?? null, parsedIn);
    }
    const nowIso = iso(eventNow(event));
    const d = decide({ guest, parsed, nowIso, invalidParse: opts.invalid });
    const patch: Partial<GuestRow> = {
      ...d.patch,
      ...(opts.parseId ? { last_parse_id: opts.parseId } : {}),
      ...(d.flag ? { flagged: true } : opts.fromHost ? { flagged: false } : {}),
    };
    const ok = await store.updateGuest(event.id, guest.guest_id, patch, guest.state);
    if (!ok) continue;
    const reason = `${opts.reasonPrefix}${d.reason}${d.flagReason ? ` [flag: ${d.flagReason}]` : ""}`;
    if (d.toState) {
      await recordTransition(store, { eventId: event.id, guestId: guest.guest_id, from: guest.state, to: d.toState, reason, messageId: opts.messageId, atIso: nowIso });
    }
    if (d.sendClarification) {
      const fresh = (await store.getGuest(event.id, guest.guest_id))!;
      await enqueueGuestEmail(event, fresh, "clarify", { missing: d.clarifyMissing }, store);
      await drainOutbox(event.id, store);
    } else if (!opts.fromHost && (d.toState === "ACCEPTED" || d.toState === "DECLINED")) {
      // Reply back (R18): acknowledge a clear answer. A confirmation per reply (so an updated
      // answer is re-confirmed); a decliner gets exactly one thank-you and nothing after it.
      const fresh = (await store.getGuest(event.id, guest.guest_id))!;
      if (d.toState === "ACCEPTED") await enqueueGuestEmail(event, fresh, "confirmed", { key: opts.messageId ?? uid() }, store);
      else await enqueueGuestEmail(event, fresh, "declined_ack", null, store);
      await drainOutbox(event.id, store);
    }
    return reason;
  }
  return "Guest state changed concurrently; will retry";
}

async function overDailyBudget(store: Store) {
  const since = new Date(clock.now());
  since.setUTCHours(0, 0, 0, 0);
  const rows = await store.listCost({ since: since.toISOString(), kind: "llm" });
  return rows.reduce((n, r) => n + r.cost_inr, 0) >= config.dailyLlmBudgetInr;
}

export async function pendingInbound(store: Store, eventId?: string | null) {
  return store.listMessages({ direction: "in", status: PENDING, ...(eventId !== undefined ? { eventId: eventId as string } : {}) });
}
