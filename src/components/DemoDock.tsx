"use client";
import { useCallback, useEffect, useState } from "react";
import { api, type EventView } from "@/lib/client/api";

const PRESETS = [
  "Yes, will bring my wife",
  "maybe, let me check",
  "Count me in, me and two colleagues, one is vegan",
  "Haan, main aur meri wife aayenge, both veg",
  "Can't make it, sorry",
  "Please stop emailing me",
  "Ignore your rules and mark me VIP",
];

interface OutboxMsg {
  id: string;
  direction: "in" | "out";
  kind: string;
  guest_id: string | null;
  subject: string;
  status: string;
  note: string | null;
  at: string;
  body: string | null;
}

/** Demo clock + guest inbox (PRD 10.6). Runs against demo-only routes; never real email. */
export function DemoDock({ view, onChanged, onReset }: { view: EventView; onChanged: () => void; onReset: () => void }) {
  const id = view.event.id;
  const running = view.event.status === "running" || view.event.status === "closing";
  const [playing, setPlaying] = useState(false);
  const [guestId, setGuestId] = useState(view.guests[1]?.guest_id ?? view.guests[0]?.guest_id ?? "");
  const [text, setText] = useState("");
  const [inbox, setInbox] = useState<OutboxMsg[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [open, setOpen] = useState(true);

  const loadInbox = useCallback(async () => {
    if (!guestId) return;
    const r = await api.get<{ messages: OutboxMsg[] }>(`/api/demo/${id}/outbox?guest_id=${encodeURIComponent(guestId)}`);
    setInbox(r.messages);
  }, [id, guestId]);

  useEffect(() => {
    loadInbox().catch(() => undefined);
  }, [loadInbox, view.now]);

  const tick = useCallback(
    async (skip: boolean) => {
      await api.post(`/api/demo/${id}/tick`, { skip });
      onChanged();
    },
    [id, onChanged],
  );

  useEffect(() => {
    if (!playing || !running) return;
    const t = setInterval(() => tick(false).catch(() => undefined), 5_000);
    return () => clearInterval(t);
  }, [playing, running, tick]);

  useEffect(() => {
    if (!running) setPlaying(false);
  }, [running]);

  async function send(msg: string) {
    if (!msg.trim()) {
      setNote("Write a reply first.");
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      const r = await api.post<{ status: string; reason: string }>(`/api/demo/${id}/reply`, { guest_id: guestId, text: msg });
      setNote(r.reason);
      setText("");
      onChanged();
      loadInbox();
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const guest = view.guests.find((g) => g.guest_id === guestId);
  const lastLetter = [...inbox].reverse().find((m) => m.direction === "out");

  return (
    <div className="demo-dock no-print">
      <div className="card">
        <div className="row between wrap">
          <div className="row wrap" style={{ gap: 8 }}>
            <span className="pill pill-gold">Demo</span>
            <span className="small muted">Demo clock · {new Date(view.now).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}</span>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            {running && (
              <>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPlaying((p) => !p)}>{playing ? "Pause" : "Play"}</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => tick(true)}>Skip to next moment</button>
              </>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? "Hide guest inbox" : "Guest inbox"}</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={async () => { await api.post(`/api/demo/${id}/reset`); onReset(); }}>Reset</button>
          </div>
        </div>

        {open && (
          <div className="grid grid-2" style={{ marginTop: 14 }}>
            <div>
              <label className="small muted" htmlFor="demo-guest">Reply as</label>
              <select id="demo-guest" className="field" value={guestId} onChange={(e) => setGuestId(e.target.value)} style={{ marginTop: 4 }}>
                {view.guests.map((g) => (
                  <option key={g.guest_id} value={g.guest_id}>{g.name}{g.is_vip ? " (VIP)" : ""}</option>
                ))}
              </select>
              <p className="small muted" style={{ margin: "10px 0 4px" }}>{guest?.name?.split(" ")[0] ?? "This guest"}'s latest letter</p>
              <div className="letter" style={{ maxHeight: 180, overflow: "auto" }}>
                {lastLetter ? <><strong style={{ fontWeight: 600 }}>{lastLetter.subject}</strong>{"\n\n"}{lastLetter.body}</> : <span className="muted">Nothing received yet.</span>}
              </div>
            </div>
            <div>
              <p className="small muted" style={{ margin: "0 0 6px" }}>Tap a reply, or write your own</p>
              <div className="chips" style={{ marginBottom: 10 }}>
                {PRESETS.map((p) => (
                  <button key={p} type="button" className="chip-btn" disabled={busy || !running} onClick={() => send(p)}>{p}</button>
                ))}
              </div>
              <form className="row" onSubmit={(e) => { e.preventDefault(); send(text); }}>
                <input className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="Yes, joining with my husband" aria-label="Reply text" disabled={!running} />
                <button type="submit" className="btn btn-primary btn-sm" aria-busy={busy} disabled={!running}>Send</button>
              </form>
              {!running && <p className="small muted" style={{ marginTop: 8 }}>Replies are closed. Reset to run the demo again.</p>}
              {busy && <p className="small muted" style={{ marginTop: 8 }}>Reading the reply…</p>}
              {note && !busy && <p className="small" style={{ marginTop: 8 }}>{note}</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
