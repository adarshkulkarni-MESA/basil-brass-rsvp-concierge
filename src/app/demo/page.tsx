"use client";
import { useState } from "react";
import { EventBanner } from "@/components/EventBanner";
import { Review } from "@/components/Review";
import { api, ApiError, type UploadResult } from "@/lib/client/api";

export default function Demo() {
  const [result, setResult] = useState<UploadResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setErr(null);
    try {
      setResult(await api.post<UploadResult>("/api/demo/start"));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "The demo couldn't start. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page page-narrow">
      <EventBanner id="demo" name="Demo dinner" status="draft" fill={0} tall>
        <p className="eyebrow">Demo</p>
        <h1 style={{ margin: 0 }}>A dinner for twelve, in three minutes</h1>
      </EventBanner>
      <p className="lead">
        Twelve sample guests, three of them VIPs, and fourteen covers, so someone will land on the reserve list. Reply as any guest and watch the concierge read it. No real email is ever sent.
      </p>
      {!result && (
        <div className="card fade-in">
          <ul className="list" style={{ marginBottom: 16 }}>
            <li>Invitations go out at once; reminders follow each minute for anyone silent.</li>
            <li>Reply as a guest, including the tricky ones: a “maybe”, a vegan colleague, “please stop emailing me”.</li>
            <li>Skip ahead to the close and receive the sealed function sheet.</li>
          </ul>
          {err && <div className="banner banner-err">{err}</div>}
          <button type="button" className="btn btn-primary" onClick={start} aria-busy={busy}>{busy ? "Preparing…" : "Prepare the demo"}</button>
        </div>
      )}
      {result && <Review result={result} demo />}
    </main>
  );
}
