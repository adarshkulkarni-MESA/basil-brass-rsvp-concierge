"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { EventBanner } from "@/components/EventBanner";
import { Loading, Pill } from "@/components/ui";
import { api, type EventSummary } from "@/lib/client/api";
import { fmtTime, type Tone } from "@/lib/client/describe";
import { portfolio } from "@/lib/client/planning";
import { UploadFlow } from "@/components/UploadFlow";

const STATUS: Record<EventSummary["status"], { label: string; tone: Tone }> = {
  draft: { label: "Not started", tone: "neutral" },
  running: { label: "Replies open", tone: "ok" },
  closing: { label: "Sealing", tone: "warn" },
  closed: { label: "Sealed", tone: "gold" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export default function Events() {
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const load = () => api.get<{ events: EventSummary[] }>("/api/events").then((r) => setEvents(r.events)).catch((e) => setErr(e.message));
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, []);

  return (
    <main className="page">
      <div className="row between wrap" style={{ marginBottom: 20 }}>
        <div>
          <p className="eyebrow">Your events</p>
          <h1 style={{ margin: 0 }}>Events</h1>
        </div>
        <Link href="/events/new" className="btn btn-primary">Plan an event</Link>
      </div>
      {err && <div className="banner banner-err">{err}</div>}
      {events && events.length > 0 && (() => {
        const p = portfolio(events);
        return (
          <div className="portfolio fade-in" aria-label="All events at a glance">
            <div className="stat"><b>{p.open}</b><span>events open</span></div>
            <div className="stat"><b>{p.covers}<small> / {p.capacity}</small></b><span>covers held</span></div>
            <div className="stat"><b>{p.attention}</b><span>need your attention</span></div>
            <div className="stat"><b>{p.sealed}</b><span>sealed sheets</span></div>
            {p.nextClose && <div className="stat"><b>{fmtTime(p.nextClose)}</b><span>next close</span></div>}
          </div>
        );
      })()}
      {!events && !err && <Loading />}
      <div style={{ margin: "0 0 28px" }}><UploadFlow id="upload-events" compact /></div>
      {events && events.length === 0 && (
        <div className="card fade-in" style={{ textAlign: "center", padding: 40 }}>
          <h2 className="h2">Plan your first event</h2>
          <p className="muted">Share a guest list and we'll take care of every reply.</p>
          <div className="hero-actions">
            <Link href="/events/new" className="btn btn-primary">Plan an event</Link>
            <Link href="/demo" className="btn btn-secondary">Try the demo</Link>
          </div>
        </div>
      )}
      {events && events.length > 0 && (
        <div className="grid grid-2">
          {events.map((e) => {
            const s = STATUS[e.status];
            const pct = Math.min(100, Math.round((e.seats / Math.max(1, e.capacity)) * 100));
            return (
              <Link key={e.id} href={e.status === "closed" ? `/events/${e.id}/sheet` : `/events/${e.id}`} className="card event-card fade-in" style={{ textDecoration: "none", display: "block" }}>
                <EventBanner id={e.id} name={e.name} status={e.status} fill={e.seats / Math.max(1, e.capacity)}>
                  <div className="row between" style={{ alignItems: "flex-end" }}>
                    <div>
                      <p className="eyebrow" style={{ marginBottom: 2 }}>{e.code}</p>
                      <h2 className="h3" style={{ margin: 0 }}>{e.name}</h2>
                    </div>
                    <Pill tone={s.tone}>{s.label}</Pill>
                  </div>
                </EventBanner>
                <div className="event-card-body">
                  <div className="row" style={{ alignItems: "baseline", gap: 8, margin: "0 0 8px" }}>
                    <span className="num" style={{ fontSize: 40, color: "var(--basil)" }}>{e.seats}</span>
                    <span className="muted small">of {e.capacity} covers · {e.replied} of {e.guests} replied</span>
                  </div>
                  <div className="bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
                  <div className="row between small" style={{ marginTop: 10 }}>
                    <span className="muted">{e.status === "running" && e.close_at ? <><span className="live-dot" />Replies open · closes at {fmtTime(e.close_at)}</> : e.status === "closed" ? "Function sheet ready" : ""}</span>
                    {(e.escalations > 0 || e.flagged > 0) && <span style={{ color: "var(--champagne-ink)", fontWeight: 600 }}>Needs your attention</span>}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}
