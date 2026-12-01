import * as XLSX from "xlsx";
import { FakeMailer, setLiveMailer, setRetrySleep } from "@/lib/email/mailer";
import { setClock } from "@/lib/engine/util";
import { setParserOverride } from "@/lib/parse/llm";
import { MemoryStore } from "@/lib/store/memory";
import { setStore } from "@/lib/store";

export const GUEST_HEAD = ["guest_id", "name", "email", "vip"];
export const EVENT_HEAD = ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"];

export function workbook(opts: {
  guests?: unknown[][] | null;
  event?: unknown[][] | null;
  guestHead?: unknown[];
  eventHead?: unknown[];
}): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  if (opts.guests !== null) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([opts.guestHead ?? GUEST_HEAD, ...(opts.guests ?? [])]), "Guests");
  if (opts.event !== null)
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([opts.eventHead ?? EVENT_HEAD, ...(opts.event ?? [["EV-01", "Annual Client Dinner", 60, "host@example.com", 15, 45]])]), "Event");
  return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

export const guestRow = (n: number, vip = false) => [`G${String(n).padStart(3, "0")}`, `Guest ${n}`, `g${n}@example.com`, vip ? "Yes" : "No"];

export interface Env {
  store: MemoryStore;
  mailer: FakeMailer;
  t: { now: number };
  advanceMin: (m: number) => void;
}

export function freshEnv(start = Date.parse("2026-12-01T10:00:00.000Z")): Env {
  const store = new MemoryStore();
  setStore(store);
  const mailer = new FakeMailer();
  setLiveMailer(mailer);
  setRetrySleep(async () => undefined);
  setParserOverride(null);
  const t = { now: start };
  setClock(() => t.now);
  return { store, mailer, t, advanceMin: (m) => (t.now += m * 60_000) };
}

export const USER = { id: "host-1", email: "host@example.com", isOwner: false };
