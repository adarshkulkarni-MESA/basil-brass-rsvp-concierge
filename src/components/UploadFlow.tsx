"use client";
import { useRef, useState } from "react";
import { api, ApiError, type UploadResult } from "@/lib/client/api";
import { Review } from "./Review";

/**
 * The guest-list upload, used on the welcome page, the events page and /events/new.
 * Drop a file or press the button; every check is shown before anything can be sent.
 */
export function UploadFlow({ compact = false, id = "upload" }: { compact?: boolean; id?: string }) {
  const [result, setResult] = useState<UploadResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function send(file: File | undefined) {
    if (!file) return;
    setFileName(file.name);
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
      if (input.current) input.current.value = "";
    }
  }

  if (result) return <div id={id}><Review result={result} onStartOver={() => { setResult(null); setFileName(null); }} /></div>;

  return (
    <div id={id} className={`uploader ${compact ? "compact" : ""}`}>
      <div
        className={`dropzone ${over ? "over" : ""}`}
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
        <p className="eyebrow" style={{ marginBottom: 6 }}>Step 1 · Your guest list</p>
        <p className="h3 drop-title">{busy ? `Reading ${fileName ?? "your list"}…` : "Drop your Excel file here"}</p>
        <p className="muted small" style={{ margin: "0 0 16px" }}>One Excel file per event: a Guests sheet and an Event sheet. Every line is checked before anything is sent.</p>
        <div className="row wrap" style={{ justifyContent: "center" }}>
          <button type="button" className="btn btn-primary" onClick={() => input.current?.click()} aria-busy={busy} disabled={busy}>
            {busy ? "Reading…" : "Upload guest list (.xlsx)"}
          </button>
          <a className="btn btn-secondary" href="/BasilBrass_Input_Template.xlsx" download>Download the template</a>
        </div>
        <input ref={input} type="file" accept=".xlsx,.xls" hidden aria-label="Choose guest list file" onChange={(e) => send(e.target.files?.[0])} />
      </div>
      {err && <div className="banner banner-err" style={{ marginTop: 16 }} role="alert">{err}</div>}
      {!compact && (
        <p className="muted small" style={{ marginTop: 16 }}>
          The <b>Guests</b> sheet has guest_id, name, email and vip. The <b>Event</b> sheet has one row: event_id, event_name, venue_capacity, host_email, reminder_gap_minutes and rsvp_window_minutes. Guests are reached by email only.
        </p>
      )}
    </div>
  );
}
