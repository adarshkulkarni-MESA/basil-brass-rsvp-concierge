"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { DemoDock } from "@/components/DemoDock";
import { EventBanner } from "@/components/EventBanner";
import { GuestList } from "@/components/GuestList";
import { Replies } from "@/components/Replies";
import { Timeline } from "@/components/Timeline";
import { CountUp, Loading, Sheet } from "@/components/ui";
import { api, type EventView } from "@/lib/client/api";
import { attentionItems, briefing, fmtCountdown, fmtTime, KITCHEN_LABELS } from "@/lib/client/describe";
import type { DietaryCategory } from "@/lib/types";

export default function EveningAtAGlance() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [v, setV] = useState<EventView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setV(await api.get<EventView>(`/api/events/${id}`));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    load();
    const t = setInterval(load, 5_000);
    return () => clearInterval(t);
  }, [load]);

  if (err && !v) return <main className="page page-narrow"><div className="banner banner-err">{err}</div><Link href="/events" className="btn btn-secondary">Back to events</Link></main>;
  if (!v) return <main className="page"><Loading label="Preparing the evening" /></main>;

  const e = v.event;
  const closed = e.status === "closed";
  const running = e.status === "running" || e.status === "closing";
  const covers = closed ? v.guests.reduce((n, g) => n + (g.final_status === "ATTENDING" ? g.final_count ?? 0 : 0), 0) : v.counts.seats_requested;
  const pct = Math.min(100, Math.round((covers / Math.max(1, e.venue_capacity)) * 100));
  const attention = attentionItems(v);
  const kitchen = (Object.keys(KITCHEN_LABELS) as DietaryCategory[]).filter((k) => v.dietary.counts[k] > 0);

  return (
    <main className="page">
      <EventBanner id={e.id} name={e.name} status={e.status} fill={covers / Math.max(1, e.venue_capacity)} tall>
        <div className="row between wrap" style={{ alignItems: "flex-end" }}>
          <div>
            <p className="eyebrow">{closed ? "The evening, sealed" : "The evening at a glance"} · {e.code}{e.mode === "demo" ? " · Demo" : ""}</p>
            <h1 style={{ margin: 0 }}>{e.name}</h1>
            <p className="muted" style={{ margin: "6px 0 0" }}>
              {running && e.close_at && <><span className="live-dot" />Replies close at {fmtTime(e.close_at)} · {fmtCountdown(v.timeline.seconds_to_close)}</>}
              {closed && e.closed_at && `Sealed at ${fmtTime(e.closed_at)}`}
              {e.status === "cancelled" && "Cancelled"}
            </p>
          </div>
          <div className="row wrap no-print">
            {closed && <Link href={`/events/${id}/sheet`} className="btn btn-primary" style={{ background: "#fff", color: "#1d1d1f" }}>View function sheet</Link>}
            {running && e.mode === "live" && <button type="button" className="btn btn-secondary btn-sm" style={{ background: "rgba(255,255,255,.18)", color: "#fff" }} onClick={() => setCancelOpen(true)}>Cancel event</button>}
          </div>
        </div>
      </EventBanner>

      {v.parser.banner && <div className="banner banner-info">{v.parser.banner}</div>}
      {e.mode === "demo" && <DemoDock view={v} onChanged={load} onReset={() => router.push("/demo")} />}

      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <div className="stack">
          <div className="card fade-in">
            {briefing(v).map((line, i) => (
              <p key={i} className={i === 0 ? "briefing" : "muted"} style={i ? { margin: "8px 0 0" } : undefined}>{line}</p>
            ))}
          </div>

          <div className="card fade-in">
            <div className="row" style={{ gap: 18 }}>
              <span className="num" style={{ fontSize: 64, color: "var(--basil)" }}><CountUp value={covers} /></span>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>{closed ? "covers confirmed" : "covers held"}</div>
                <div className="muted small">of {e.venue_capacity} · {v.counts.replied} of {v.counts.guests} replied</div>
                <div className="bar" style={{ marginTop: 10 }} aria-label={`${pct}% of capacity`}><span style={{ width: `${pct}%` }} /></div>
              </div>
            </div>
            <hr className="divider" />
            <Timeline t0={v.timeline.t0} reminders={v.timeline.reminders} closeAt={v.timeline.close_at} now={v.now} />
          </div>

          {attention.length > 0 && (
            <div className="card attention fade-in">
              <p className="small" style={{ fontWeight: 650, color: "var(--champagne-ink)", margin: "0 0 6px" }}>Requires your attention</p>
              <ul className="list">
                {attention.map((a) => (
                  <li key={a.key}>
                    <div><span className="vip">●</span> {a.title}</div>
                    {a.detail && <div className="muted small">{a.detail}</div>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="card fade-in">
            <h2 className="h3">Kitchen notes</h2>
            {kitchen.length === 0 ? (
              <p className="muted small" style={{ margin: 0 }}>No dietary requests yet.</p>
            ) : (
              <dl style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "6px 12px", margin: 0 }}>
                {kitchen.map((k) => (
                  <div key={k} style={{ display: "contents" }}>
                    <dt>{KITCHEN_LABELS[k]}{k === "other" && v.dietary.otherDetails.length ? <span className="muted small"> · {v.dietary.otherDetails.join("; ")}</span> : null}</dt>
                    <dd style={{ margin: 0, fontWeight: 650 }}>{v.dietary.counts[k]}</dd>
                  </div>
                ))}
              </dl>
            )}
            <p className="faint small" style={{ margin: "10px 0 0" }}>Counted per person, for guests who are joining.</p>
          </div>
        </div>

        <div className="stack">
          <Replies activity={v.activity} guests={v.guests} now={v.now} closed={closed} onChanged={load} />
          <GuestList guests={v.guests} closed={closed} />
        </div>
      </div>

      <Sheet open={cancelOpen} title="Cancel this event?" onClose={() => setCancelOpen(false)}>
        <p className="muted">No further letters will be sent to any guest. Replies stop being counted. This can't be undone; to change the guest list, cancel and upload again.</p>
        <div className="row wrap" style={{ marginTop: 18 }}>
          <button type="button" className="btn btn-danger" onClick={async () => { await api.post(`/api/events/${id}/cancel`); setCancelOpen(false); load(); }}>Cancel event</button>
          <button type="button" className="btn btn-secondary" onClick={() => setCancelOpen(false)}>Keep it running</button>
        </div>
      </Sheet>
    </main>
  );
}
