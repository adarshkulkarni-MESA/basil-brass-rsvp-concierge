"use client";
import { useCallback, useEffect, useState } from "react";
import { Loading, Pill, Sheet } from "@/components/ui";
import { api } from "@/lib/client/api";
import { fmtTime } from "@/lib/client/describe";

interface Metrics {
  spend_inr: { today: number; month: number; most_expensive_event: { event_id: string; cost_inr: number } | null };
  daily_llm_budget: { limit_inr: number; used_inr: number };
  accuracy: { event_id: string; code: string; headcount: number; actual: number; error_pct: number; miss: boolean }[];
  override_rate: number;
  kill_criterion: { misses_in_first_six: number; suppression_breaches: number; capacity_breaches: number; stop: boolean };
  scheduler: { last_tick_at: string | null; stalled_events: { id: string; code: string; last_tick_at: string | null }[] };
  global_pause: boolean;
}
interface Health {
  ok: boolean;
  database: { status: string };
  email: { status: string };
  model: { route: string; status: string };
  gateway: { status: string };
  tracing: { status: string };
}

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default function HealthPage() {
  const [m, setM] = useState<Metrics | null>(null);
  const [h, setH] = useState<Health | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pauseOpen, setPauseOpen] = useState(false);

  const load = useCallback(() => {
    api.get<Metrics>("/api/metrics").then(setM).catch((e) => setErr(e.message));
    fetch("/api/health", { cache: "no-store" }).then((r) => r.json()).then(setH).catch(() => undefined);
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  if (err) return <main className="page"><div className="banner banner-err">{err}</div></main>;
  if (!m) return <main className="page"><Loading /></main>;

  const budgetPct = Math.min(100, Math.round((m.daily_llm_budget.used_inr / Math.max(1, m.daily_llm_budget.limit_inr)) * 100));
  const services = h
    ? [
        ["Database", h.database.status],
        ["Guest email", h.email.status],
        [`Reply reading (${h.model.route})`, h.model.status],
        ["AI gateway", h.gateway.status],
        ["Tracing", h.tracing.status],
      ]
    : [];
  const good = (s: string) => s === "ok" || s === "configured";

  return (
    <main className="page">
      <div className="row between wrap" style={{ alignItems: "flex-end", marginBottom: 20 }}>
        <div>
          <p className="eyebrow">For the agency owner</p>
          <h1 style={{ margin: 0 }}>Health and cost</h1>
        </div>
        <button type="button" className={m.global_pause ? "btn btn-primary" : "btn btn-danger"} onClick={() => setPauseOpen(true)}>
          {m.global_pause ? "Resume all sending" : "Pause all sending"}
        </button>
      </div>

      {m.global_pause && <div className="banner banner-warn">All sending is paused. Letters are queued and will go out when you resume.</div>}
      {m.kill_criterion.stop && <div className="banner banner-err">The stop rule has been met. Stop sending live emails and review before the next event.</div>}

      <div className="grid grid-3">
        <div className="card"><p className="muted small" style={{ margin: 0 }}>Spend today</p><div className="num" style={{ fontSize: 36, marginTop: 6 }}>{inr(m.spend_inr.today)}</div></div>
        <div className="card"><p className="muted small" style={{ margin: 0 }}>Spend this month</p><div className="num" style={{ fontSize: 36, marginTop: 6 }}>{inr(m.spend_inr.month)}</div></div>
        <div className="card">
          <p className="muted small" style={{ margin: 0 }}>Daily AI budget</p>
          <div className="num" style={{ fontSize: 36, marginTop: 6 }}>{budgetPct}%</div>
          <div className="bar" style={{ marginTop: 10 }}><span style={{ width: `${budgetPct}%` }} /></div>
          <p className="faint small" style={{ margin: "6px 0 0" }}>{inr(m.daily_llm_budget.used_inr)} of {inr(m.daily_llm_budget.limit_inr)}</p>
        </div>
      </div>

      <div className="grid grid-2" style={{ marginTop: 16, alignItems: "start" }}>
        <div className="card">
          <h2 className="h3">Stop rule</h2>
          <p className="muted small">Stop sending if 2 of the first 6 events miss by more than 5%, or after any single breach.</p>
          <ul className="list">
            <li className="row between"><span>Events missing ±5%</span><Pill tone={m.kill_criterion.misses_in_first_six >= 2 ? "err" : "ok"}>{m.kill_criterion.misses_in_first_six} of 6</Pill></li>
            <li className="row between"><span>Letters to declined guests</span><Pill tone={m.kill_criterion.suppression_breaches ? "err" : "ok"}>{m.kill_criterion.suppression_breaches}</Pill></li>
            <li className="row between"><span>Counts above capacity</span><Pill tone={m.kill_criterion.capacity_breaches ? "err" : "ok"}>{m.kill_criterion.capacity_breaches}</Pill></li>
            <li className="row between"><span>Host corrections to replies</span><Pill tone={m.override_rate > 5 ? "warn" : "neutral"}>{m.override_rate}%</Pill></li>
          </ul>
        </div>
        <div className="card">
          <h2 className="h3">Services</h2>
          <ul className="list">
            {services.map(([name, s]) => (
              <li key={name} className="row between"><span>{name}</span><Pill tone={good(s) ? "ok" : s.startsWith("not") || s.startsWith("rule") ? "neutral" : "err"}>{good(s) ? "Working" : s}</Pill></li>
            ))}
            <li className="row between">
              <span>Scheduler</span>
              <Pill tone={m.scheduler.stalled_events.length ? "err" : "ok"}>{m.scheduler.last_tick_at ? `Last tick ${fmtTime(m.scheduler.last_tick_at)}` : "Waiting"}</Pill>
            </li>
          </ul>
          {m.scheduler.stalled_events.length > 0 && <p className="small" style={{ color: "var(--err)" }}>Stalled: {m.scheduler.stalled_events.map((e) => e.code).join(", ")}</p>}
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h2 className="h3">Accuracy against actual attendance</h2>
        {m.accuracy.length === 0 ? (
          <p className="muted small" style={{ margin: 0 }}>Record attendance on each function sheet after the event, and accuracy appears here.</p>
        ) : (
          <div className="scroll-x">
            <table className="table">
              <thead><tr><th>Event</th><th>Covers</th><th>Attended</th><th>Difference</th></tr></thead>
              <tbody>
                {m.accuracy.map((a) => (
                  <tr key={a.event_id}><td>{a.code}</td><td>{a.headcount}</td><td>{a.actual}</td><td><Pill tone={a.miss ? "err" : "ok"}>{a.error_pct > 0 ? "+" : ""}{a.error_pct}%</Pill></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Sheet open={pauseOpen} title={m.global_pause ? "Resume all sending?" : "Pause all sending?"} onClose={() => setPauseOpen(false)}>
        <p className="muted">
          {m.global_pause
            ? "Queued letters will start going out on the next minute."
            : "No letter goes to any guest or host until you resume. Replies are still read, and nothing is lost."}
        </p>
        <div className="row wrap" style={{ marginTop: 18 }}>
          <button type="button" className="btn btn-primary" onClick={async () => { await api.post("/api/admin/pause", { paused: !m.global_pause, reason: "Paused from the Health page" }); setPauseOpen(false); load(); }}>
            {m.global_pause ? "Resume" : "Pause"}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setPauseOpen(false)}>Not now</button>
        </div>
      </Sheet>
    </main>
  );
}
