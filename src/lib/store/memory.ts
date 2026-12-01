// In-memory store. Single process; every method is synchronous inside, so compare-and-set
// operations are atomic. Used for local dev without a database, demo, and tests.
import type {
  CorrectionRow,
  CostRow,
  EventRow,
  EventStatus,
  GuestRow,
  GuestState,
  MessageRow,
  MessageStatus,
  ParseRow,
  StateEventRow,
  TurnoutRow,
  UploadRow,
} from "../types";
import type { MessageFilter, Store } from "./types";

const clone = <T>(v: T): T => structuredClone(v);

export class MemoryStore implements Store {
  readonly kind = "memory" as const;
  events = new Map<string, EventRow>();
  guests = new Map<string, GuestRow>(); // key eventId|guestId
  messages = new Map<string, MessageRow>();
  messageKeys = new Map<string, string>(); // idempotency_key -> id
  parses = new Map<string, ParseRow>();
  stateEvents: StateEventRow[] = [];
  corrections: CorrectionRow[] = [];
  cost: CostRow[] = [];
  turnout = new Map<string, TurnoutRow>();
  uploads: UploadRow[] = [];
  settings = new Map<string, unknown>();

  private gk = (e: string, g: string) => `${e}|${g}`;

  async createEvent(e: EventRow) {
    this.events.set(e.id, clone(e));
  }
  async getEvent(id: string) {
    const e = this.events.get(id);
    return e ? clone(e) : null;
  }
  async updateEvent(id: string, patch: Partial<EventRow>) {
    const e = this.events.get(id);
    if (e) this.events.set(id, { ...e, ...clone(patch) });
  }
  async claimEventStatus(id: string, from: EventStatus[], to: EventStatus, patch: Partial<EventRow> = {}) {
    const e = this.events.get(id);
    if (!e || !from.includes(e.status)) return false;
    this.events.set(id, { ...e, ...clone(patch), status: to });
    return true;
  }
  async listEvents(f: { createdBy?: string; status?: EventStatus[]; mode?: "live" | "demo" } = {}) {
    return [...this.events.values()]
      .filter((e) => (!f.createdBy || e.created_by === f.createdBy) && (!f.status || f.status.includes(e.status)) && (!f.mode || e.mode === f.mode))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(clone);
  }
  async findRunningByCode(code: string) {
    const e = [...this.events.values()].find(
      (x) => x.code.toLowerCase() === code.toLowerCase() && x.mode === "live" && (x.status === "running" || x.status === "closing"),
    );
    return e ? clone(e) : null;
  }
  async deleteEvent(id: string) {
    this.events.delete(id);
    for (const k of [...this.guests.keys()]) if (k.startsWith(`${id}|`)) this.guests.delete(k);
    for (const [mid, m] of [...this.messages]) {
      if (m.event_id === id) {
        this.messages.delete(mid);
        this.messageKeys.delete(m.idempotency_key);
      }
    }
    for (const [pid, p] of [...this.parses]) if (p.event_id === id) this.parses.delete(pid);
    this.stateEvents = this.stateEvents.filter((s) => s.event_id !== id);
    this.corrections = this.corrections.filter((c) => c.event_id !== id);
    this.cost = this.cost.filter((c) => c.event_id !== id);
  }

  async insertGuests(rows: GuestRow[]) {
    for (const g of rows) this.guests.set(this.gk(g.event_id, g.guest_id), clone(g));
  }
  async listGuests(eventId: string) {
    return [...this.guests.values()].filter((g) => g.event_id === eventId).sort((a, b) => a.roster_order - b.roster_order).map(clone);
  }
  async getGuest(eventId: string, guestId: string) {
    const g = this.guests.get(this.gk(eventId, guestId));
    return g ? clone(g) : null;
  }
  async updateGuest(eventId: string, guestId: string, patch: Partial<GuestRow>, expectedState?: GuestState) {
    const k = this.gk(eventId, guestId);
    const g = this.guests.get(k);
    if (!g) return false;
    if (expectedState && g.state !== expectedState) return false;
    this.guests.set(k, { ...g, ...clone(patch) });
    return true;
  }

  async insertMessage(m: MessageRow) {
    const existing = this.messageKeys.get(m.idempotency_key);
    if (existing) return { inserted: false, row: clone(this.messages.get(existing)!) };
    this.messages.set(m.id, clone(m));
    this.messageKeys.set(m.idempotency_key, m.id);
    return { inserted: true, row: clone(m) };
  }
  async updateMessage(id: string, patch: Partial<MessageRow>) {
    const m = this.messages.get(id);
    if (m) this.messages.set(id, { ...m, ...clone(patch) });
  }
  async claimMessage(id: string, from: MessageStatus[], to: MessageStatus) {
    const m = this.messages.get(id);
    if (!m || !from.includes(m.status)) return false;
    this.messages.set(id, { ...m, status: to });
    return true;
  }
  async getMessage(id: string) {
    const m = this.messages.get(id);
    return m ? clone(m) : null;
  }
  async listMessages(f: MessageFilter) {
    let rows = [...this.messages.values()].filter(
      (m) =>
        (f.eventId === undefined || m.event_id === f.eventId) &&
        (f.guestId === undefined || m.guest_id === f.guestId) &&
        (!f.direction || m.direction === f.direction) &&
        (!f.status || f.status.includes(m.status)) &&
        (!f.kind || f.kind.includes(m.kind)),
    );
    rows.sort((a, b) => a.created_at.localeCompare(b.created_at));
    if (f.limit) rows = rows.slice(0, f.limit);
    return rows.map(clone);
  }
  async findMessageByRfcId(rfcId: string) {
    const m = [...this.messages.values()].find((x) => x.rfc_message_id === rfcId);
    return m ? clone(m) : null;
  }
  async countOutbound(eventId: string) {
    return [...this.messages.values()].filter((m) => m.event_id === eventId && m.direction === "out" && m.status === "sent").length;
  }

  async insertParse(p: ParseRow) {
    this.parses.set(p.id, clone(p));
  }
  async getParse(id: string) {
    const p = this.parses.get(id);
    return p ? clone(p) : null;
  }
  async findParseByHash(hash: string, promptVersion: string) {
    const p = [...this.parses.values()].find((x) => x.text_hash === hash && x.prompt_version === promptVersion && x.outcome === "parsed");
    return p ? clone(p) : null;
  }
  async listParses(eventId: string) {
    return [...this.parses.values()].filter((p) => p.event_id === eventId).sort((a, b) => a.created_at.localeCompare(b.created_at)).map(clone);
  }
  async countParsesForGuest(eventId: string, guestId: string) {
    return [...this.parses.values()].filter((p) => p.event_id === eventId && p.guest_id === guestId).length;
  }

  async insertStateEvent(s: StateEventRow) {
    this.stateEvents.push(clone(s));
  }
  async listStateEvents(eventId: string) {
    return this.stateEvents.filter((s) => s.event_id === eventId).map(clone);
  }
  async insertCorrection(c: CorrectionRow) {
    this.corrections.push(clone(c));
  }
  async listCorrections(eventId?: string) {
    return this.corrections.filter((c) => !eventId || c.event_id === eventId).map(clone);
  }

  async insertCost(c: CostRow) {
    this.cost.push(clone(c));
  }
  async listCost(f: { since?: string; eventId?: string; kind?: "llm" | "email" }) {
    return this.cost.filter((c) => (!f.since || c.at >= f.since) && (!f.eventId || c.event_id === f.eventId) && (!f.kind || c.kind === f.kind)).map(clone);
  }
  async upsertTurnout(t: TurnoutRow) {
    this.turnout.set(t.event_id, clone(t));
  }
  async listTurnout() {
    return [...this.turnout.values()].map(clone);
  }
  async insertUpload(u: UploadRow) {
    this.uploads.push(clone(u));
  }
  async getSetting<T>(key: string) {
    return (this.settings.has(key) ? clone(this.settings.get(key)) : null) as T | null;
  }
  async setSetting(key: string, value: unknown) {
    this.settings.set(key, clone(value));
  }
  async purgeInboundBodies(olderThanIso: string) {
    let n = 0;
    for (const m of this.messages.values()) {
      if (m.direction === "in" && m.body && m.created_at < olderThanIso) {
        m.body = null;
        n++;
      }
    }
    return n;
  }
  async ping() {
    return true;
  }
}
