// Read models for the dashboard (GET /api/events/:id) and the Health page (GET /api/metrics).
import { CAPS, hasModel } from "../config";
import { parserRoute } from "../parse/llm";
import { explainSendError } from "../email/explain";
import { dietaryCounts } from "../rules/report";
import { reminderTimes } from "../rules/schedule";
import { getStore, type Store } from "../store";
import type { EventRow } from "../types";
import { clock, eventNow, iso, isGloballyPaused } from "./util";

export async function eventView(event: EventRow, store: Store = getStore()) {
  const [guests, messages, parses, stateEvents] = await Promise.all([
    store.listGuests(event.id),
    store.listMessages({ eventId: event.id }),
    store.listParses(event.id),
    store.listStateEvents(event.id),
  ]);
  const now = eventNow(event);
  const accepted = guests.filter((g) => g.state === "ACCEPTED");
  const seatsRequested = accepted.reduce((n, g) => n + 1 + (g.plus_ones ?? 0), 0);
  const replied = guests.filter((g) => !["INVITED", "PENDING_VALIDATION"].includes(g.state)).length;
  const reminders =
    event.t0 && event.close_at
      ? reminderTimes({ t0: Date.parse(event.t0), closeAt: Date.parse(event.close_at), gapMs: event.reminder_gap_min * 60_000 }).map(iso)
      : [];
  const projected = dietaryCounts(
    guests.map((g) => ({
      guest_id: g.guest_id,
      roster_order: g.roster_order,
      final_status: g.final_status ?? (g.state === "ACCEPTED" ? "ATTENDING" : "NO_REPLY"),
      final_count: g.final_count ?? (g.state === "ACCEPTED" ? 1 + (g.plus_ones ?? 0) : 0),
      dietary: g.dietary ?? [],
    })),
  );

  const lastReportMsg = [...messages].reverse().find((m) => m.direction === "out" && m.kind === "final_report");
  const failedReason = event.report_failed ? explainSendError(lastReportMsg?.error) : null;
  const parseById = new Map(parses.map((p) => [p.message_id, p]));
  const activity = [
    ...messages
      .filter((m) => m.direction === "in")
      .map((m) => {
        const p = parseById.get(m.id);
        return {
          at: m.created_at,
          type: "reply" as const,
          guest_id: m.guest_id,
          status: m.status,
          note: m.block_reason ?? m.error,
          parse: p ? { id: p.id, fields: p.fields, confidence: p.confidence, model: p.model, prompt_version: p.prompt_version } : null,
          flagged: p ? p.confidence === "low" || p.outcome === "invalid_after_retry" || (typeof p.fields.plus_ones === "number" && p.fields.plus_ones > 6) : false,
        };
      }),
    ...stateEvents.map((s) => ({ at: s.at, type: "state" as const, guest_id: s.guest_id, from: s.from_state, to: s.to_state, reason: s.reason })),
    ...messages
      .filter((m) => m.direction === "out")
      .map((m) => ({ at: m.sent_at ?? m.created_at, type: "email" as const, guest_id: m.guest_id, kind: m.kind, subject: m.subject, status: m.status, note: m.block_reason ?? m.error })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return {
    event: { ...event, report_text: undefined },
    now: iso(now),
    parser: { route: parserRoute(), banner: hasModel() ? null : "No model key is set: replies are read by a simple rule-based parser." },
    timeline: { t0: event.t0, reminders, close_at: event.close_at, seconds_to_close: event.close_at ? Math.max(0, Math.round((Date.parse(event.close_at) - now) / 1000)) : null },
    counts: {
      guests: guests.length,
      replied,
      accepted: accepted.length,
      seats_requested: seatsRequested,
      capacity: event.venue_capacity,
      declined: guests.filter((g) => g.state === "DECLINED" || g.state === "OPTED_OUT").length,
      clarifying: guests.filter((g) => g.state === "CLARIFYING").length,
      flagged: guests.filter((g) => g.flagged).length,
      send_failed: messages.filter((m) => m.status === "send_failed").length,
      queued_replies: messages.filter((m) => m.direction === "in" && ["received", "parse_queued", "body_fetch_failed"].includes(m.status)).length,
    },
    guests: guests.map((g) => ({
      guest_id: g.guest_id,
      name: g.name,
      is_vip: g.is_vip,
      state: g.state,
      plus_ones: g.plus_ones,
      dietary: g.dietary,
      reminders_sent: g.reminders_sent,
      clarification_sent: g.clarification_sent,
      flagged: g.flagged,
      undeliverable: g.undeliverable,
      final_status: g.final_status,
      final_count: g.final_count,
    })),
    dietary: projected,
    activity: activity.slice(0, 200),
    report: event.report_text ? { text: event.report_text, sent_at: event.report_sent_at, failed: event.report_failed, failed_reason: failedReason } : null,
    banners: [
      ...(event.report_failed ? [`The final report email could not be sent: ${failedReason ?? "unknown error."} The report is complete below, so copy it and send it yourself.`] : []),
      ...(event.paused ? [`Sending is paused: ${event.pause_reason}`] : []),
    ],
  };
}

export async function metrics(store: Store = getStore()) {
  const now = clock.now();
  const dayStart = new Date(now);
  dayStart.setUTCHours(0, 0, 0, 0);
  const monthStart = new Date(Date.UTC(dayStart.getUTCFullYear(), dayStart.getUTCMonth(), 1));
  const [costMonth, events, turnout, lastTick] = await Promise.all([
    store.listCost({ since: monthStart.toISOString() }),
    store.listEvents({ mode: "live" }),
    store.listTurnout(),
    store.getSetting<{ at: string }>("last_tick"),
  ]);
  const sum = (rows: typeof costMonth) => Math.round(rows.reduce((n, r) => n + r.cost_inr, 0) * 100) / 100;
  const today = costMonth.filter((c) => c.at >= dayStart.toISOString());
  const perEvent = new Map<string, number>();
  for (const c of costMonth) if (c.event_id) perEvent.set(c.event_id, (perEvent.get(c.event_id) ?? 0) + c.cost_inr);
  const mostExpensive = [...perEvent.entries()].sort((a, b) => b[1] - a[1])[0];

  // Accuracy vs turnout: (final headcount - actual) / capacity, target within ±5%.
  const accuracy = [];
  for (const t of turnout) {
    const e = events.find((x) => x.id === t.event_id);
    if (!e || e.status !== "closed") continue;
    const guests = await store.listGuests(e.id);
    const headcount = guests.reduce((n, g) => n + (g.final_status === "ATTENDING" ? g.final_count ?? 0 : 0), 0);
    const error = (headcount - t.actual_attendance) / e.venue_capacity;
    accuracy.push({ event_id: e.id, code: e.code, headcount, actual: t.actual_attendance, error_pct: Math.round(error * 1000) / 10, miss: Math.abs(error) > 0.05 });
  }

  // Kill-criterion counters.
  let suppressionBreaches = 0;
  let capacityBreaches = 0;
  let parses = 0;
  let corrected = 0;
  const corrections = await store.listCorrections();
  for (const e of events.filter((x) => x.status !== "draft")) {
    const [guests, msgs, ps] = await Promise.all([store.listGuests(e.id), store.listMessages({ eventId: e.id, direction: "out", status: ["sent"] }), store.listParses(e.id)]);
    const se = await store.listStateEvents(e.id);
    for (const g of guests) {
      const final = se.find((s) => s.guest_id === g.guest_id && (s.to_state === "DECLINED" || s.to_state === "OPTED_OUT"));
      if (final && msgs.some((m) => m.guest_id === g.guest_id && m.kind !== "waitlist" && m.kind !== "declined_ack" && (m.sent_at ?? "") > final.at)) suppressionBreaches++;
    }
    const seated = guests.reduce((n, g) => n + (g.final_status === "ATTENDING" ? g.final_count ?? 0 : 0), 0);
    if (seated > e.venue_capacity) capacityBreaches++;
    parses += ps.length;
    corrected += corrections.filter((c) => c.event_id === e.id).length;
  }
  const firstSix = accuracy.slice(0, 6);
  const stalled = events.filter((e) => (e.status === "running" || e.status === "closing") && e.last_tick_at && now - Date.parse(e.last_tick_at) > CAPS.stalledTickMs);

  return {
    spend_inr: { today: sum(today), month: sum(costMonth), per_event: Object.fromEntries(perEvent), most_expensive_event: mostExpensive ? { event_id: mostExpensive[0], cost_inr: Math.round(mostExpensive[1] * 100) / 100 } : null },
    daily_llm_budget: { limit_inr: Number(process.env.DAILY_LLM_BUDGET_INR ?? 200), used_inr: sum(today.filter((c) => c.kind === "llm")) },
    accuracy,
    override_rate: parses ? Math.round((corrected / parses) * 1000) / 10 : 0,
    kill_criterion: {
      misses_in_first_six: firstSix.filter((a) => a.miss).length,
      suppression_breaches: suppressionBreaches,
      capacity_breaches: capacityBreaches,
      stop: firstSix.filter((a) => a.miss).length >= 2 || suppressionBreaches > 0 || capacityBreaches > 0,
    },
    scheduler: { last_tick_at: lastTick?.at ?? null, stalled_events: stalled.map((e) => ({ id: e.id, code: e.code, last_tick_at: e.last_tick_at })) },
    global_pause: await isGloballyPaused(store),
  };
}
