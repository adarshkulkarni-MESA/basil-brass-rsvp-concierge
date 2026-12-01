"use client";
import { useRef, useState } from "react";
import { EventBanner } from "@/components/EventBanner";
import { Review } from "@/components/Review";
import { api, ApiError, type UploadResult } from "@/lib/client/api";

export default function NewEvent() {
  const [result, setResult] = useState<UploadResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function send(file: File | undefined) {
    if (!file) return;
    if (!/\.xlsx?$/i.test(file.name)) {
      setErr("Choose an Excel file (.xlsx) made from the Basil & Brass template.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      setResult(await api.upload<UploadResult>("/api/upload", file));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "We couldn't read that file. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page page-narrow">
      <EventBanner id="new-event" name="Garden offsite" status="draft" fill={0} tall>
        <p className="eyebrow">New event</p>
        <h1 style={{ margin: 0 }}>Share your guest list</h1>
      </EventBanner>
      <p className="lead">We'll check every line and show you exactly what happens next. Nothing is sent until you say so.</p>

      {!result && (
        <>
          <div
            className={`dropzone fade-in ${over ? "over" : ""}`}
            role="button"
            tabIndex={0}
            aria-label="Upload guest list"
            onClick={() => input.current?.click()}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              send(e.dataTransfer.files?.[0]);
            }}
          >
            <p className="h3" style={{ marginBottom: 4 }}>{busy ? "Reading your list…" : "Drop your Excel file here"}</p>
            <p className="muted small" style={{ margin: 0 }}>or choose a file · .xlsx, up to 5 MB</p>
            <input ref={input} type="file" accept=".xlsx,.xls" hidden onChange={(e) => send(e.target.files?.[0])} />
          </div>
          {err && <div className="banner banner-err" style={{ marginTop: 16 }}>{err}</div>}
          <p className="muted small" style={{ marginTop: 16 }}>
            New to this? <a href="/BasilBrass_Input_Template.xlsx" download>Download the guest list template</a>: a Guests sheet (guest_id, name, email, vip) and an Event sheet (event_id, event_name, venue_capacity, host_email, reminder_gap_minutes, rsvp_window_minutes).
          </p>
        </>
      )}

      {result && <Review result={result} onStartOver={() => setResult(null)} />}
    </main>
  );
}
