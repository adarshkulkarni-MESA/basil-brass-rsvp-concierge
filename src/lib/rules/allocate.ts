// Seat allocation at close (PRD 6.3, rules R7, R8). Pure function, unit-tested.

export interface AcceptedParty {
  guest_id: string;
  is_vip: boolean;
  plus_ones: number;
  clear_at: string; // ISO time the reply made attendance clear
}

export interface Allocation {
  guest_id: string;
  status: "ATTENDING" | "WAITLISTED";
  count: number;
}

export function allocate(parties: AcceptedParty[], capacity: number): Allocation[] {
  const byClear = (a: AcceptedParty, b: AcceptedParty) => {
    const t = Date.parse(a.clear_at) - Date.parse(b.clear_at);
    if (t !== 0) return t;
    return a.guest_id.localeCompare(b.guest_id, "en", { numeric: true });
  };
  const ordered = [
    ...parties.filter((p) => p.is_vip).sort(byClear),
    ...parties.filter((p) => !p.is_vip).sort(byClear),
  ];

  let seatsLeft = capacity;
  const out: Allocation[] = [];
  for (const p of ordered) {
    const size = 1 + Math.max(0, p.plus_ones);
    if (size <= seatsLeft) {
      out.push({ guest_id: p.guest_id, status: "ATTENDING", count: size });
      seatsLeft -= size;
    } else {
      // A party is never split; try the next party.
      out.push({ guest_id: p.guest_id, status: "WAITLISTED", count: 0 });
    }
  }

  const seated = out.reduce((n, a) => n + a.count, 0);
  if (seated > capacity) throw new Error(`Allocation exceeded capacity: ${seated} > ${capacity}`);
  return out;
}
