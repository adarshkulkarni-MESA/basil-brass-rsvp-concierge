"use client";
import { useMemo } from "react";
import type { ViewGuest } from "@/lib/client/api";

export type SeatKind = "vip" | "guest" | "plus" | "empty";

export interface TableModel {
  capacity: number;
  /** Seats in the order they are taken, clockwise from the top. */
  seats: { kind: SeatKind; label: string }[];
  /** Guests who have not replied yet: drawn as small hollow dots orbiting the table. */
  awaiting: number;
  /** People who would not fit (open events) or were waitlisted (closed events). */
  overflow: number;
}

/**
 * Turns the live guest list into seats. VIPs sit first, then the rest in roster order, which is
 * the same priority the allocator uses at close, so the picture matches the final sheet.
 */
export function tableModel(guests: ViewGuest[], capacity: number, closed: boolean): TableModel {
  const taken: { kind: SeatKind; label: string }[] = [];
  let awaiting = 0;
  let overflow = 0;
  let seatsLeft = capacity;
  const sit = (g: ViewGuest, size: number) => {
    const name = g.name || g.guest_id;
    taken.push({ kind: g.is_vip ? "vip" : "guest", label: name });
    for (let i = 1; i < size; i++) taken.push({ kind: "plus", label: `${name}, guest ${i}` });
    seatsLeft -= size;
  };
  // Same rule as the allocator: VIPs first, then roster order; a party is never split.
  const ordered = [...guests].sort((a, b) => Number(b.is_vip) - Number(a.is_vip));
  for (const g of ordered) {
    if (closed || g.final_status) {
      if (g.final_status === "ATTENDING") sit(g, g.final_count ?? 1);
      else if (g.final_status === "WAITLISTED") overflow += 1;
      continue;
    }
    if (g.state === "ACCEPTED") {
      const size = 1 + Math.max(0, g.plus_ones ?? 0);
      if (size <= seatsLeft) sit(g, size);
      else overflow += 1;
    } else if (g.state === "INVITED" || g.state === "CLARIFYING") awaiting += 1;
  }
  return { capacity, seats: taken.slice(0, capacity), awaiting, overflow };
}

const C = 200; // viewBox centre
/** Rounded so server and client render identical attribute strings (no hydration drift). */
const r2 = (n: number) => Math.round(n * 100) / 100;
const KIND_LABEL: Record<SeatKind, string> = { vip: "VIP", guest: "Guest", plus: "Plus-one", empty: "Open seat" };

/**
 * The room as a round table. Each seat is a person: brass for VIPs, basil for guests, a lighter
 * basil for the people they bring, a hairline ring for a seat still open. Replies that haven't
 * arrived orbit the table as small hollow dots and drift in as answers come.
 */
export function SeatingTable({ model, centre, caption, className }: { model: TableModel; centre?: { value: number | string; label: string }; caption?: string; className?: string }) {
  const { capacity, seats, awaiting, overflow } = model;
  const rings = useMemo(() => {
    // One ring up to 36 seats; two rings beyond, split by circumference so spacing stays even.
    if (capacity <= 36) return [{ r: 112, n: capacity, offset: 0 }];
    const outer = Math.round((capacity * 126) / (126 + 100));
    return [{ r: 128, n: outer, offset: 0 }, { r: 100, n: capacity - outer, offset: outer }];
  }, [capacity]);

  const filled = seats.length;
  const seatR = r2(Math.max(4.2, Math.min(11, (Math.PI * 2 * rings[0].r) / rings[0].n / 2 - 2.2)));
  const orbitCount = Math.min(awaiting, 40);
  const summary = `${filled} of ${capacity} seats taken, ${awaiting} replies awaited${overflow ? `, ${overflow} on the reserve list` : ""}.`;

  return (
    <figure className={`seating ${className ?? ""}`} style={{ margin: 0 }}>
      <svg viewBox="0 0 400 400" role="img" aria-label={summary} className="seating-svg">
        <defs>
          <radialGradient id="cloth" cx="35%" cy="30%" r="80%">
            <stop offset="0%" stopColor="var(--basil-hover)" />
            <stop offset="100%" stopColor="var(--basil)" />
          </radialGradient>
        </defs>
        {/* orbit of awaited replies */}
        <circle cx={C} cy={C} r={172} fill="none" stroke="var(--hair)" strokeWidth="1" strokeDasharray="1 6" strokeLinecap="round" />
        <g className="orbit">
          {Array.from({ length: orbitCount }, (_, i) => {
            const a = (i / orbitCount) * Math.PI * 2;
            return <circle key={i} cx={r2(C + Math.cos(a) * 172)} cy={r2(C + Math.sin(a) * 172)} r="4" className="await-dot" style={{ animationDelay: `${(i % 8) * 0.25}s` }} />;
          })}
        </g>
        {/* the table */}
        <circle cx={C} cy={C} r={82} fill="url(#cloth)" />
        <circle cx={C} cy={C} r={76} fill="none" stroke="var(--champagne)" strokeWidth="0.8" opacity=".7" />
        <circle cx={C} cy={C} r={70} fill="none" stroke="var(--champagne)" strokeWidth="0.4" opacity=".5" />
        {/* seats */}
        {rings.map((ring, ri) =>
          Array.from({ length: ring.n }, (_, i) => {
            const idx = ring.offset + i;
            const a = (i / ring.n) * Math.PI * 2 - Math.PI / 2;
            const seat = seats[idx];
            const kind: SeatKind = seat?.kind ?? "empty";
            const x = r2(C + Math.cos(a) * ring.r);
            const y = r2(C + Math.sin(a) * ring.r);
            return (
              <g key={`${ri}-${i}`} className={`seat seat-${kind}`} style={{ animationDelay: `${Math.min(idx, 40) * 14}ms` }}>
                <title>{seat ? `${seat.label} · ${KIND_LABEL[kind]}` : KIND_LABEL.empty}</title>
                <circle cx={x} cy={y} r={seatR} />
              </g>
            );
          }),
        )}
        {centre && (
          <g textAnchor="middle" className="seating-centre">
            <text x={C} y={C + 6} className="seating-value">{centre.value}</text>
            <text x={C} y={C + 30} className="seating-label">{centre.label}</text>
          </g>
        )}
      </svg>
      <figcaption className="seating-legend">
        <span><i className="lg lg-vip" />VIP</span>
        <span><i className="lg lg-guest" />Guest</span>
        <span><i className="lg lg-plus" />Plus-one</span>
        <span><i className="lg lg-empty" />Open</span>
        {awaiting > 0 && <span><i className="lg lg-await" />Awaiting {awaiting}</span>}
        {overflow > 0 && <span className="lg-over">Reserve list {overflow}</span>}
      </figcaption>
      {caption && <p className="faint small" style={{ margin: "8px 0 0", textAlign: "center" }}>{caption}</p>}
    </figure>
  );
}
