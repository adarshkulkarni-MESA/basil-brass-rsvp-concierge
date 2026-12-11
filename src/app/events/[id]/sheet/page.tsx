"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Photo } from "@/components/Photo";
import { CopyButton, Loading } from "@/components/ui";
import { PHOTOS } from "@/lib/client/images";
import { api, type EventView } from "@/lib/client/api";
import { fmtTime, KITCHEN_LABELS, totalCovers } from "@/lib/client/describe";
import { dietaryByGuest, reserveNote, sheetCsv } from "@/lib/client/planning";
import type { DietaryCategory } from "@/lib/types";

function downloadCsv(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** The sealed function sheet (PRD 6.4, screen 5). Copy for caterer copies the exact report. */
export default function FunctionSheet() {
  const { id } = useParams<{ id: string }>();
  const [v, setV] = useState<EventView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [turnout, setTurnout] = useState("");
  const [turnoutMsg, setTurnoutMsg] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryMsg, setRetryMsg] = useState<string | null>(null);

  const load = useCallback(() => api.get<EventView>(`/api/events/${id}`).then(setV).catch((e) => setErr(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);

  if (err) return <main className="page page-narrow"><div className="banner banner-err">{err}</div></main>;
  if (!v) return <main className="page"><Loading /></main>;
  const e = v.event;
  if (e.status !== "closed" || !v.report)
    return (
      <main className="page page-narrow">
        <div className="card" style={{ textAlign: "center" }}>
          <h1 className="h2">The function sheet isn't sealed yet</h1>
          <p className="muted">It's prepared the moment replies close{e.close_at ? `, at ${fmtTime(e.close_at)}` : ""}.</p>
          <Link href={`/events/${id}`} className="btn btn-secondary">Back to the evening</Link>
        </div>
      </main>
    );

  const covers = totalCovers(v);
  const kitchen = (Object.keys(KITCHEN_LABELS) as DietaryCategory[]).filter((k) => v.dietary.counts[k] > 0);
  const reserve = v.guests.filter((g) => g.final_status === "WAITLISTED");
  const plates = dietaryByGuest(v);
  const vipsNoReply = v.guests.filter((g) => g.is_vip && g.final_status === "NO_REPLY");
  const flagged = v.guests.filter((g) => g.flagged);

  return (
    <main className="page page-narrow">
      <div className="row between wrap no-print" style={{ marginBottom: 16 }}>
        <Link href={`/events/${id}`} className="btn btn-ghost" style={{ paddingLeft: 0 }}>‹ The evening</Link>
      </div>

      {v.report.failed && (
        <div className="banner banner-err no-print" role="alert" style={{ marginBottom: 16 }}>
          <strong>We couldn't email this sheet to {e.host_email}.</strong>{" "}
          {v.report.failed_reason ? v.report.failed_reason.charAt(0).toUpperCase() + v.report.failed_reason.slice(1) : ""} Everything below is complete: use Copy for caterer or Download CSV, or try the email again once it's fixed.
          <div className="row wrap" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={retrying}
              onClick={async () => {
                setRetrying(true);
                setRetryMsg(null);
                try {
                  const r = await api.post<{ sent: boolean; reason: string | null }>(`/api/events/${id}/report/retry`);
                  setRetryMsg(r.sent ? "Sent. Check the host's inbox." : `Still not sent: ${r.reason ?? "unknown error."}`);
                  await load();
                } catch (x) {
                  setRetryMsg((x as Error).message);
                } finally {
                  setRetrying(false);
                }
              }}
            >
              {retrying ? "Trying…" : "Try the email again"}
            </button>
            {retryMsg && <span className="small">{retryMsg}</span>}
          </div>
        </div>
      )}

      {(vipsNoReply.length > 0 || flagged.length > 0) && (
        <div className="card attention fade-in" style={{ marginBottom: 16 }}>
          <p className="small" style={{ fontWeight: 650, color: "var(--champagne-ink)", margin: "0 0 6px" }}>Before you share this</p>
          <ul className="list">
            {vipsNoReply.map((g) => (
              <li key={g.guest_id}><span className="vip">●</span> {g.name}, a VIP, didn't confirm and isn't counted. We've written to you separately.</li>
            ))}
            {flagged.map((g) => (
              <li key={g.guest_id}><span className="vip">●</span> {g.name}'s reply was unusual. Worth a glance on the evening page.</li>
            ))}
          </ul>
        </div>
      )}

      <div className="card fsheet fade-in">
        <div className="sheet-photo no-print"><Photo photo={PHOTOS.plated} /></div>
        <p className="eyebrow">Function sheet</p>
        <h1 className="h2" style={{ marginBottom: 2 }}>{e.name}</h1>
        <p className="muted small" style={{ margin: 0 }}>{e.code} · Sealed{e.closed_at ? ` at ${fmtTime(e.closed_at)}` : ""}</p>
        <div className="seal" aria-hidden="true">B&amp;B</div>
        <div className="num covers">{covers}</div>
        <p className="muted" style={{ margin: "4px 0 0", fontSize: 17 }}>covers, of {e.venue_capacity}</p>

        <div className="card flat" style={{ marginTop: 22, textAlign: "left" }}>
          <h2 className="h3">Kitchen notes</h2>
          {kitchen.length === 0 ? (
            <p className="muted small" style={{ margin: 0 }}>No dietary requests.</p>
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
        </div>

        {plates.length > 0 && (
          <div className="card flat" style={{ marginTop: 14, textAlign: "left" }}>
            <h2 className="h3">Who needs what</h2>
            <ul className="list">
              {plates.map((p) => (
                <li key={p.name} className="row between" style={{ alignItems: "flex-start" }}><span className="person">{p.name}</span><span className="muted small" style={{ textAlign: "right" }}>{p.notes}</span></li>
              ))}
            </ul>
          </div>
        )}

        {reserve.length > 0 && (
          <div className="card flat no-print" style={{ marginTop: 14, textAlign: "left" }}>
            <h2 className="h3">Reserve list, in the order they replied</h2>
            <p className="muted small" style={{ marginTop: 0 }}>Each has been told clearly they are on the waitlist. If a place opens, you decide who to offer it to.</p>
            <ul className="list">
              {reserve.map((g, i) => (
                <li key={g.guest_id} className="row between wrap">
                  <span><span className="faint small">{i + 1}.</span> <span className="person">{g.name}</span></span>
                  <CopyButton className="btn btn-secondary btn-sm" label="Copy an offer note" getText={() => reserveNote(g.name, e.name)} />
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="muted small" style={{ textAlign: "left", margin: "14px 0 0" }}>
          {reserve.length ? `Reserve list: ${reserve.map((g) => g.name).join(", ")}, each informed by letter.` : "No reserve list was needed."}
          {vipsNoReply.length ? ` ${vipsNoReply.length} VIP${vipsNoReply.length === 1 ? "" : "s"} left to your discretion.` : ""}
        </p>

        <div className="row wrap no-print" style={{ justifyContent: "center", marginTop: 22 }}>
          <CopyButton label="Copy for caterer" getText={() => api.text(`/api/events/${id}/report`)} />
          <button type="button" className="btn btn-secondary" onClick={() => downloadCsv(`${e.code}-final-headcount.csv`, sheetCsv(v))}>Download CSV</button>
          <button type="button" className="btn btn-secondary" onClick={() => window.print()}>Print</button>
        </div>
        <p className="faint small no-print" style={{ marginTop: 10 }}>We never contact the caterer. You forward the sheet when you're happy with it.</p>
      </div>

      <details className="card" style={{ marginTop: 16 }}>
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>The sheet as emailed to the host</summary>
        <div className="ledger" style={{ marginTop: 12 }}>{`[${e.code}] Final headcount\n\n${v.report.text}`}</div>
      </details>

      {e.mode === "live" && (
        <div className="card no-print" style={{ marginTop: 16 }}>
          <h2 className="h3">After the event</h2>
          <p className="muted small">How many people actually attended? It helps us measure how close the count was.</p>
          <form
            className="row wrap"
            onSubmit={async (ev) => {
              ev.preventDefault();
              const n = Number(turnout);
              if (!Number.isInteger(n) || n < 0) {
                setTurnoutMsg("Enter a whole number, 0 or more.");
                return;
              }
              try {
                await api.post(`/api/events/${id}/turnout`, { actual_attendance: n });
                setTurnoutMsg("Thank you. Recorded.");
              } catch (x) {
                setTurnoutMsg((x as Error).message);
              }
            }}
          >
            <input className="field" style={{ width: 140 }} inputMode="numeric" placeholder="54" value={turnout} onChange={(x) => setTurnout(x.target.value)} aria-label="Actual attendance" />
            <button className="btn btn-secondary" type="submit">Record attendance</button>
          </form>
          {turnoutMsg && <p className="small" style={{ marginTop: 8 }}>{turnoutMsg}</p>}
        </div>
      )}
    </main>
  );
}
