"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { DemoDock } from "@/components/DemoDock";
import { EventBanner } from "@/components/EventBanner";
import { GuestList } from "@/components/GuestList";
import { Replies } from "@/components/Replies";
import { SeatingTable, tableModel } from "@/components/SeatingTable";
import { Timeline } from "@/components/Timeline";
import { CopyButton, CountUp, Loading, Sheet } from "@/components/ui";
import { api, type EventView } from "@/lib/client/api";
import { attentionItems, briefing, fmtCountdown, fmtTime, KITCHEN_LABELS } from "@/lib/client/describe";
import { forecast, nextMoment, vipNote } from "@/lib/client/planning";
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
  const fc = forecast(v);
  const next = nextMoment(v);
  const table = tableModel(v.guests, e.venue_capacity, closed);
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

      <div className="card fade-in" style={{ marginBottom: 18 }}>
        <div className="folio">
          <SeatingTable model={table} centre={{ value: covers, label: closed ? "covers confirmed" : `of ${e.venue_capacity} covers` }} />
          <div>
            {briefing(v).map((line, i) => (
              <p key={i} className={i === 0 ? "briefing" : "muted"} style={i ? { margin: "10px 0 0" } : undefined}>{line}</p>
            ))}
              {fc && (
                <p className="forecast" role="note">
                  <span className="eyebrow" style={{ margin: 0 }}>Likely final headcount</span>
                  <b>{fc.low === fc.high ? fc.low : `${fc.low} to ${fc.high}`}</b>
                  <span className="small muted">{fc.mayFill ? "Likely to fill the room, so expect a reserve list. " : ""}An estimate, not the count. {fc.basis}</span>
                </p>
              )}
              {next && (
              <p className="next-moment"><span className="live-dot" />Next: {next.label} in {fmtCountdown(next.seconds).replace(" left", "")}</p>
            )}
            <div className="stat-row">
              <div className="stat"><b><CountUp value={v.counts.replied} /></b><span>of {v.counts.guests} replied</span></div>
              <div className="stat"><b><CountUp value={v.counts.accepted} /></b><span>joining</span></div>
              <div className="stat"><b>{pct}%</b><span>of capacity</span></div>
            </div>
          </div>
        </div>
        <hr className="divider" />
        <Timeline t0={v.timeline.t0} reminders={v.timeline.reminders} closeAt={v.timeline.close_at} now={v.now} />
      </div>

      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <div className="stack">
          {attention.length > 0 && (
            <div className="card attention fade-in">
              <p className="small" style={{ fontWeight: 650, color: "var(--champagne-ink)", margin: "0 0 6px" }}>Requires your attention</p>
              <ul className="list">
                {attention.map((a) => (
                  <li key={a.key}>
                    <div><span className="vip">●</span> {a.title}</div>
                  {a.detail && <div className="muted small">{a.detail}</div>}
                  {a.guestId && a.key.startsWith("vip:") && (
                    <CopyButton className="btn btn-secondary btn-sm" label="Copy a personal note to send" getText={() => vipNote(v.guests.find((g) => g.guest_id === a.guestId)?.name ?? "", e.name)} />
                  )}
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
