"use client";
import { useMemo, useState } from "react";
import type { ViewGuest } from "@/lib/client/api";
import { describeGuest } from "@/lib/client/describe";
import { Pill } from "./ui";

const FILTERS = [
  { key: "all", label: "Everyone" },
  { key: "joining", label: "Joining" },
  { key: "waiting", label: "Awaiting" },
  { key: "regrets", label: "Regrets" },
] as const;

export function GuestList({ guests, closed }: { guests: ViewGuest[]; closed: boolean }) {
  const [q, setQ] = useState("");
  const [f, setF] = useState<(typeof FILTERS)[number]["key"]>("all");
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return guests.filter((g) => {
      if (term && !`${g.name} ${g.guest_id}`.toLowerCase().includes(term)) return false;
      const joining = g.final_status === "ATTENDING" || (!g.final_status && g.state === "ACCEPTED");
      const regrets = g.final_status === "DECLINED" || g.state === "DECLINED" || g.state === "OPTED_OUT";
      if (f === "joining") return joining;
      if (f === "regrets") return regrets;
      if (f === "waiting") return !joining && !regrets;
      return true;
    });
  }, [guests, q, f]);

  return (
    <div className="card">
      <div className="row between wrap" style={{ marginBottom: 10 }}>
        <h2 className="h3" style={{ margin: 0 }}>Guest list</h2>
        <input className="field" style={{ maxWidth: 220, padding: "7px 12px", fontSize: 14 }} placeholder="Search guests" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search guests" />
      </div>
      <div className="chips" role="group" aria-label="Filter guests" style={{ marginBottom: 6 }}>
        {FILTERS.map((x) => (
          <button key={x.key} type="button" className="chip-btn" aria-pressed={f === x.key} style={f === x.key ? { borderColor: "var(--basil)", color: "var(--basil)", fontWeight: 600 } : undefined} onClick={() => setF(x.key)}>
            {x.label}
          </button>
        ))}
      </div>
      <ul className="list">
        {rows.map((g) => {
          const d = describeGuest(g, closed);
          return (
            <li key={g.guest_id}>
              <div className="row between" style={{ alignItems: "flex-start" }}>
                <div>
                  <span className="person">{g.name || g.guest_id}</span>{" "}
                  {g.is_vip && <span className="vip" title="VIP" aria-label="VIP">●</span>}
                  <span className="faint small"> {g.guest_id}</span>
                  <div className="muted small">{d.sentence}</div>
                </div>
                <Pill tone={d.tone}>{d.label}</Pill>
              </div>
            </li>
          );
        })}
        {!rows.length && <li className="muted small">No guests match.</li>}
      </ul>
    </div>
  );
}
