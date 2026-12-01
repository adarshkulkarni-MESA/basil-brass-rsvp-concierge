"use client";
import { fmtTime } from "@/lib/client/describe";

/** Invite → reminders → close, with a moving "now" marker (PRD 6.2). */
export function Timeline({ t0, reminders, closeAt, now }: { t0: string | null; reminders: string[]; closeAt: string | null; now: string }) {
  if (!t0 || !closeAt) return null;
  const a = Date.parse(t0);
  const b = Date.parse(closeAt);
  const n = Date.parse(now);
  const pct = (t: number) => Math.max(0, Math.min(100, ((t - a) / (b - a)) * 100));
  const nowPct = pct(n);
  const marks = [{ t: a, label: "Invites" }, ...reminders.map((r, i) => ({ t: Date.parse(r), label: `Reminder ${i + 1}` })), { t: b, label: "Close" }];
  return (
    <div>
      <div className="timeline" role="img" aria-label={`Timeline: invites at ${fmtTime(t0)}, ${reminders.length} reminders, closes at ${fmtTime(closeAt)}`}>
        <div className="track" />
        <div className="done" style={{ width: `${nowPct}%` }} />
        {marks.map((m) => (
          <div key={m.label} className={`mark ${n >= m.t ? "past" : ""}`} style={{ left: `${pct(m.t)}%` }} title={`${m.label} · ${fmtTime(new Date(m.t).toISOString())}`} />
        ))}
        {n < b && <div className="now" style={{ left: `${nowPct}%` }} />}
      </div>
      <div className="timeline-labels">
        {marks.map((m) => (
          <span key={m.label}>
            {m.label} <span className="faint">{fmtTime(new Date(m.t).toISOString())}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
