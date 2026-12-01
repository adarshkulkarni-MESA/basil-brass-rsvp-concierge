"use client";
import { useEffect, useRef, useState } from "react";
import { api, type Activity, type ViewGuest } from "@/lib/client/api";
import { ago, describeGuest, KITCHEN_LABELS } from "@/lib/client/describe";
import { Pill } from "./ui";

type Reply = Extract<Activity, { type: "reply" }>;

const STATUS_NOTE: Record<string, string> = {
  unmatched: "From an address that isn't on your guest list, so we didn't act on it.",
  late: "Arrived after replies closed, so it wasn't counted.",
  ignored_final: "Arrived after this guest declined, so it wasn't acted on.",
  parse_queued: "Waiting to be read.",
  received: "Being read now.",
  processing: "Being read now.",
  body_fetch_failed: "We'll try to read this again shortly.",
};

/** Latest replies in plain sentences; the model's reading and evidence behind "How we read this". */
export function Replies({ activity, guests, now, closed, onChanged }: { activity: Activity[]; guests: ViewGuest[]; now: string; closed: boolean; onChanged: () => void }) {
  const replies = activity.filter((a): a is Reply => a.type === "reply").slice(0, 12);
  const byId = new Map(guests.map((g) => [g.guest_id, g]));
  // Replies that arrive while the page is open get a brief highlight; the first load doesn't.
  const seen = useRef<Set<string> | null>(null);
  const keyOf = (r: Reply) => `${r.at}|${r.guest_id}`;
  const fresh = seen.current ? new Set(replies.map(keyOf).filter((k) => !seen.current!.has(k))) : new Set<string>();
  useEffect(() => {
    seen.current = new Set([...(seen.current ?? []), ...replies.map(keyOf)]);
  });
  if (!replies.length)
    return (
      <div className="card">
        <h2 className="h3">Latest replies</h2>
        <p className="muted small" style={{ margin: 0 }}>Replies will appear here as guests write back.</p>
      </div>
    );
  return (
    <div className="card">
      <h2 className="h3">Latest replies</h2>
      <ul className="list">
        {replies.map((r, i) => {
          const g = r.guest_id ? byId.get(r.guest_id) : undefined;
          const d = g ? describeGuest(g, closed) : null;
          return (
            <li key={`${r.at}-${i}`} className={fresh.has(keyOf(r)) ? "new-reply" : undefined}>
              <div className="row between" style={{ alignItems: "flex-start" }}>
                <div style={{ minWidth: 0 }}>
                  <span className="person">{g?.name ?? "Unknown sender"}</span> <span className="faint small">{ago(r.at, now)}</span>
                  <div className="muted small">{STATUS_NOTE[r.status] ?? d?.sentence ?? ""}</div>
                </div>
                {d && r.status === "processed" && <Pill tone={d.tone}>{d.label}</Pill>}
              </div>
              {r.parse && <HowWeRead parse={r.parse} flagged={r.flagged || !!g?.flagged} canCorrect={!closed} onChanged={onChanged} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function HowWeRead({ parse, flagged, canCorrect, onChanged }: { parse: NonNullable<Reply["parse"]>; flagged: boolean; canCorrect: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(flagged);
  const [editing, setEditing] = useState(false);
  const [attendance, setAttendance] = useState(parse.fields.attendance);
  const [plus, setPlus] = useState(typeof parse.fields.plus_ones === "number" ? String(parse.fields.plus_ones) : "");
  const [msg, setMsg] = useState<string | null>(null);
  const f = parse.fields;
  const ev = f.evidence;
  return (
    <div style={{ marginTop: 6 }}>
      <button type="button" className="btn btn-ghost btn-sm" style={{ paddingLeft: 0 }} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? "Hide how we read this" : "How we read this"}{flagged ? " · please check" : ""}
      </button>
      {open && (
        <div className="card flat fade-in" style={{ padding: "12px 14px", marginTop: 4 }}>
          <dl className="small" style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "4px 12px", margin: 0 }}>
            <dt className="muted">Coming</dt>
            <dd style={{ margin: 0 }}>{f.opt_out === "yes" ? "Asked to stop letters" : f.attendance}{ev.attendance && <span className="faint"> — “{ev.attendance}”</span>}</dd>
            <dt className="muted">Bringing</dt>
            <dd style={{ margin: 0 }}>{f.plus_ones === "unknown" ? "not clear" : f.plus_ones}{ev.plus_ones && <span className="faint"> — “{ev.plus_ones}”</span>}</dd>
            <dt className="muted">Kitchen</dt>
            <dd style={{ margin: 0 }}>{f.dietary.length ? f.dietary.map((d) => (d.category === "other" ? d.detail : KITCHEN_LABELS[d.category])).join(", ") : "none mentioned"}{ev.dietary && <span className="faint"> — “{ev.dietary}”</span>}</dd>
            <dt className="muted">Read by</dt>
            <dd style={{ margin: 0 }} className="faint">{parse.model} · {parse.prompt_version} · {parse.confidence} confidence</dd>
          </dl>
          {canCorrect && !editing && (
            <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 10 }} onClick={() => setEditing(true)}>Correct this</button>
          )}
          {editing && (
            <form
              className="row wrap"
              style={{ marginTop: 10, gap: 8 }}
              onSubmit={async (e) => {
                e.preventDefault();
                setMsg(null);
                const plusNum = plus.trim() === "" ? undefined : Number(plus);
                if (plusNum !== undefined && (!Number.isInteger(plusNum) || plusNum < 0)) {
                  setMsg("Enter a whole number of guests, 0 or more.");
                  return;
                }
                try {
                  const r = await api.post<{ applied: boolean; reason: string }>(`/api/parses/${parse.id}/correct`, { fields: { attendance, ...(plusNum !== undefined ? { plus_ones: plusNum } : {}) } });
                  setMsg(r.applied ? "Corrected. Thank you." : r.reason);
                  setEditing(false);
                  onChanged();
                } catch (err) {
                  setMsg((err as Error).message);
                }
              }}
            >
              <select className="field" style={{ width: "auto" }} value={attendance} onChange={(e) => setAttendance(e.target.value as typeof attendance)} aria-label="Coming">
                <option value="yes">Joining</option>
                <option value="no">Sends regrets</option>
                <option value="unclear">Not clear</option>
              </select>
              <input className="field" style={{ width: 110 }} inputMode="numeric" placeholder="Guests" value={plus} onChange={(e) => setPlus(e.target.value)} aria-label="Number of accompanying guests" />
              <button className="btn btn-primary btn-sm" type="submit">Save</button>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => setEditing(false)}>Cancel</button>
            </form>
          )}
          {msg && <p className="small" style={{ margin: "8px 0 0" }}>{msg}</p>}
        </div>
      )}
    </div>
  );
}
