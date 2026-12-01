"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError, type UploadResult } from "@/lib/client/api";
import { render } from "@/lib/email/templates";
import { Sheet } from "./ui";

/** Step 2 and 3 of a new event: every check at once, then the roster and timeline (PRD 6.5, 10.2). */
export function Review({ result, demo = false, onStartOver }: { result: UploadResult; demo?: boolean; onStartOver?: () => void }) {
  const router = useRouter();
  const [ack, setAck] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ok = result.errors.length === 0 && !!result.event_draft_id;
  const needsAck = result.warnings.length > 0;
  const ev = result.event;
  const vips = result.roster_preview.filter((g) => g.is_vip).length;

  async function begin() {
    setBusy(true);
    setErr(null);
    try {
      await api.post(`/api/events/${result.event_draft_id}/confirm`, { acknowledge_warnings: ack });
      router.push(`/events/${result.event_draft_id}`);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Something went wrong. Nothing was sent.");
      setBusy(false);
      setSheet(false);
    }
  }

  return (
    <div className="stack fade-in">
      <div className="card">
        <h2 className="h2">{ok ? "Your guest list looks right" : "A few things to fix first"}</h2>
        <p className="muted" style={{ marginTop: -6 }}>
          {ok ? "Every check passed. Nothing has been sent yet." : "No guest has been written to. Fix these in your file and upload it again."}
          {!ok && result.host_emailed && " We've also emailed this list to the host."}
        </p>
        <div>
          {result.errors.map((e) => (
            <div key={e.message} className="check-line">
              <span className="dot dot-err" aria-hidden="true">!</span>
              <span>{e.message}</span>
            </div>
          ))}
          {result.warnings.map((w) => (
            <div key={w.message} className="check-line">
              <span className="dot dot-warn" aria-hidden="true">i</span>
              <span>{w.message}</span>
            </div>
          ))}
          {ok && (
            <>
              <div className="check-line"><span className="dot dot-ok" aria-hidden="true">✓</span><span>Both sheets found, columns match the template</span></div>
              <div className="check-line"><span className="dot dot-ok" aria-hidden="true">✓</span><span>{result.roster_preview.length} guests, each with a valid, unique email</span></div>
              <div className="check-line"><span className="dot dot-ok" aria-hidden="true">✓</span><span>Event details complete: {ev?.venue_capacity} covers, host {ev?.host_email}</span></div>
            </>
          )}
        </div>
        {!ok && onStartOver && (
          <button type="button" className="btn btn-secondary" style={{ marginTop: 14 }} onClick={onStartOver}>Upload a corrected file</button>
        )}
      </div>

      {ok && ev && (
        <>
          <div className="card">
            <p className="eyebrow">{ev.code}</p>
            <h2 className="h2" style={{ marginBottom: 4 }}>{ev.name}</h2>
            <p className="muted" style={{ margin: 0 }}>
              Invitations go out the moment you begin.
              {result.timeline_preview?.reminders_at_min.length
                ? ` Gentle reminders at ${result.timeline_preview.reminders_at_min.join(" and ")} minutes, for anyone who hasn't replied.`
                : " No reminders will be needed."}{" "}
              The function sheet is sealed at {result.timeline_preview?.close_at_min} minutes.
            </p>
          </div>

          <div className="card">
            <div className="row between wrap" style={{ marginBottom: 6 }}>
              <h2 className="h3" style={{ margin: 0 }}>Guests</h2>
              <span className="muted small">{result.roster_preview.length} guests · {vips} VIP{vips === 1 ? "" : "s"}</span>
            </div>
            <ul className="list">
              {result.roster_preview.map((g) => (
                <li key={g.guest_id} className="row between">
                  <span>
                    <span className="person">{g.name}</span> {g.is_vip && <span className="vip" aria-label="VIP">●</span>}
                    <span className="faint small"> {g.guest_id}</span>
                  </span>
                  <span className="muted small" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{g.email}</span>
                </li>
              ))}
            </ul>
          </div>

          {ev && result.roster_preview[0] && <InvitePreview ev={ev} first={result.roster_preview[0]} />}

          <div className="card">
            {needsAck && (
              <label className="check" style={{ marginBottom: 14 }}>
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                <span>I've read the notes above and want to go ahead.</span>
              </label>
            )}
            {err && <div className="banner banner-err">{err}</div>}
            <div className="row wrap">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => (needsAck && !ack ? setErr("Tick the box to confirm you've read the notes.") : setSheet(true))}
              >
                Begin RSVPs
              </button>
              {onStartOver && <button type="button" className="btn btn-ghost" onClick={onStartOver}>Use a different file</button>}
            </div>
          </div>

          <Sheet open={sheet} title="Begin RSVPs?" onClose={() => !busy && setSheet(false)}>
            <p className="muted">
              {demo
                ? `We'll send invitations to ${result.roster_preview.length} sample guests. In the demo they go to an in-app outbox; no real email is sent.`
                : `We'll email an invitation to ${result.roster_preview.length} guests now, from your Basil & Brass concierge address. This can't be unsent.`}
            </p>
            <div className="row wrap" style={{ marginTop: 18 }}>
              <button type="button" className="btn btn-primary" onClick={begin} aria-busy={busy}>
                {busy ? "Sending…" : demo ? "Begin the demo" : `Send ${result.roster_preview.length} invitations`}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setSheet(false)} disabled={busy}>Not yet</button>
            </div>
          </Sheet>
        </>
      )}
    </div>
  );
}

function InvitePreview({ ev, first }: { ev: NonNullable<UploadResult["event"]>; first: UploadResult["roster_preview"][number] }) {
  const mail = render("invite", { event: { code: ev.code, name: ev.name, close_at: null, venue_capacity: ev.venue_capacity }, guest: { guest_id: first.guest_id, name: first.name } });
  return (
    <details className="card" open>
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>The invitation every guest will receive</summary>
      <p className="faint small" style={{ margin: "10px 0 8px" }}>Shown for {first.name}: subject first, then the letter.</p>
      <div className="letter"><strong>{mail.subject}</strong>{"\n\n"}{mail.text}</div>
    </details>
  );
}
