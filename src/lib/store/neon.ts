// Neon Postgres store (server only). Column names match the TS row types 1:1.
// Every read returns `to_jsonb(row)` so timestamptz arrive as ISO strings and numerics as
// numbers, exactly like the in-memory store. Compare-and-set is a conditional
// UPDATE ... RETURNING; dedupe is a unique key with ON CONFLICT DO NOTHING.
import { neon } from "@neondatabase/serverless";
import { config } from "../config";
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

type Row = Record<string, unknown>;

/** Columns stored as jsonb. Their values are stringified and cast, never sent as Postgres arrays. */
const JSONB: Record<string, string[]> = {
  events: ["warnings"],
  guests: ["dietary"],
  messages: ["meta"],
  parses: ["fields"],
  corrections: ["host_fields"],
  uploads: ["validation_result"],
  app_settings: ["value"],
};

export class NeonStore implements Store {
  readonly kind = "neon" as const;
  private sql: ReturnType<typeof neon>;

  constructor() {
    this.sql = neon(config.databaseUrl!);
  }

  /** Run one statement; returns the `r` column (a jsonb row) of each result row. */
  private async rows<T>(text: string, params: unknown[] = []): Promise<T[]> {
    const out = (await this.sql.query(text, params)) as Row[];
    return out.map((o) => (o.r ?? o) as T);
  }
  private async one<T>(text: string, params: unknown[] = []): Promise<T | null> {
    return (await this.rows<T>(text, params))[0] ?? null;
  }

  private param(table: string, col: string, v: unknown) {
    return JSONB[table]?.includes(col) && v !== null && v !== undefined ? JSON.stringify(v) : v;
  }
  private ph(table: string, col: string, i: number) {
    return JSONB[table]?.includes(col) ? `$${i}::jsonb` : `$${i}`;
  }

  private async insert(table: string, row: object, tail = "") {
    const entries = Object.entries(row).filter(([, v]) => v !== undefined);
    const cols = entries.map(([k]) => `"${k}"`).join(", ");
    const marks = entries.map(([k], i) => this.ph(table, k, i + 1)).join(", ");
    const vals = entries.map(([k, v]) => this.param(table, k, v));
    return this.rows<Row>(`insert into ${table} as t (${cols}) values (${marks}) ${tail} returning to_jsonb(t.*) as r`, vals);
  }

  /** UPDATE with a patch and extra `where` clauses; returns the updated rows. */
  private async update(table: string, patch: object, where: string, whereParams: unknown[]) {
    const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
    if (!entries.length) return [] as Row[];
    const sets = entries.map(([k], i) => `"${k}" = ${this.ph(table, k, i + 1)}`).join(", ");
    const vals = entries.map(([k, v]) => this.param(table, k, v));
    // Renumber the where-clause placeholders ($1.. -> after the SET params).
    const shifted = where.replace(/\$(\d+)/g, (_, n) => `$${Number(n) + vals.length}`);
    return this.rows<Row>(`update ${table} as t set ${sets} where ${shifted} returning to_jsonb(t.*) as r`, [...vals, ...whereParams]);
  }

  // ── events ───────────────────────────────────────────────────────────────
  async createEvent(e: EventRow) {
    await this.insert("events", e);
  }
  async getEvent(id: string) {
    return this.one<EventRow>("select to_jsonb(t.*) as r from events t where id = $1", [id]);
  }
  async updateEvent(id: string, patch: Partial<EventRow>) {
    await this.update("events", patch, "id = $1", [id]);
  }
  async claimEventStatus(id: string, from: EventStatus[], to: EventStatus, patch: Partial<EventRow> = {}) {
    const rows = await this.update("events", { ...patch, status: to }, "id = $1 and status = any($2)", [id, from]);
    return rows.length === 1;
  }
  async listEvents(f: { createdBy?: string; status?: EventStatus[]; mode?: "live" | "demo" } = {}) {
    const where: string[] = [];
    const p: unknown[] = [];
    if (f.createdBy) where.push(`created_by = $${p.push(f.createdBy)}`);
    if (f.status) where.push(`status = any($${p.push(f.status)})`);
    if (f.mode) where.push(`mode = $${p.push(f.mode)}`);
    return this.rows<EventRow>(
      `select to_jsonb(t.*) as r from events t ${where.length ? "where " + where.join(" and ") : ""} order by created_at desc`,
      p,
    );
  }
  async findRunningByCode(code: string) {
    return this.one<EventRow>(
      "select to_jsonb(t.*) as r from events t where lower(code) = lower($1) and mode = 'live' and status in ('running','closing') limit 1",
      [code],
    );
  }
  async deleteEvent(id: string) {
    await this.sql.query("delete from events where id = $1", [id]); // cascades
  }

  // ── guests ───────────────────────────────────────────────────────────────
  async insertGuests(rows: GuestRow[]) {
    for (const g of rows) await this.insert("guests", g);
  }
  async listGuests(eventId: string) {
    return this.rows<GuestRow>("select to_jsonb(t.*) as r from guests t where event_id = $1 order by roster_order", [eventId]);
  }
  async getGuest(eventId: string, guestId: string) {
    return this.one<GuestRow>("select to_jsonb(t.*) as r from guests t where event_id = $1 and guest_id = $2", [eventId, guestId]);
  }
  async updateGuest(eventId: string, guestId: string, patch: Partial<GuestRow>, expectedState?: GuestState) {
    const rows = expectedState
      ? await this.update("guests", patch, "event_id = $1 and guest_id = $2 and state = $3", [eventId, guestId, expectedState])
      : await this.update("guests", patch, "event_id = $1 and guest_id = $2", [eventId, guestId]);
    return rows.length === 1;
  }

  // ── messages ─────────────────────────────────────────────────────────────
  async insertMessage(m: MessageRow) {
    const inserted = await this.insert("messages", m, "on conflict (idempotency_key) do nothing");
    if (inserted.length) return { inserted: true, row: inserted[0] as unknown as MessageRow };
    const existing = await this.one<MessageRow>("select to_jsonb(t.*) as r from messages t where idempotency_key = $1", [m.idempotency_key]);
    return { inserted: false, row: existing! };
  }
  async updateMessage(id: string, patch: Partial<MessageRow>) {
    await this.update("messages", patch, "id = $1", [id]);
  }
  async claimMessage(id: string, from: MessageStatus[], to: MessageStatus) {
    const rows = await this.update("messages", { status: to }, "id = $1 and status = any($2)", [id, from]);
    return rows.length === 1;
  }
  async getMessage(id: string) {
    return this.one<MessageRow>("select to_jsonb(t.*) as r from messages t where id = $1", [id]);
  }
  async listMessages(f: MessageFilter) {
    const where: string[] = [];
    const p: unknown[] = [];
    if (f.eventId !== undefined) where.push(f.eventId === null ? "event_id is null" : `event_id = $${p.push(f.eventId)}`);
    if (f.guestId !== undefined) where.push(f.guestId === null ? "guest_id is null" : `guest_id = $${p.push(f.guestId)}`);
    if (f.direction) where.push(`direction = $${p.push(f.direction)}`);
    if (f.status) where.push(`status = any($${p.push(f.status)})`);
    if (f.kind) where.push(`kind = any($${p.push(f.kind)})`);
    const limit = f.limit ? `limit ${Math.floor(f.limit)}` : "";
    return this.rows<MessageRow>(
      `select to_jsonb(t.*) as r from messages t ${where.length ? "where " + where.join(" and ") : ""} order by created_at asc ${limit}`,
      p,
    );
  }
  async findMessageByRfcId(rfcId: string) {
    return this.one<MessageRow>("select to_jsonb(t.*) as r from messages t where rfc_message_id = $1", [rfcId]);
  }
  async countOutbound(eventId: string) {
    const r = (await this.sql.query("select count(*)::int as n from messages where event_id = $1 and direction = 'out' and status = 'sent'", [eventId])) as Row[];
    return Number(r[0]?.n ?? 0);
  }

  // ── parses ───────────────────────────────────────────────────────────────
  async insertParse(p: ParseRow) {
    await this.insert("parses", p);
  }
  async getParse(id: string) {
    return this.one<ParseRow>("select to_jsonb(t.*) as r from parses t where id = $1", [id]);
  }
  async findParseByHash(hash: string, promptVersion: string) {
    return this.one<ParseRow>(
      "select to_jsonb(t.*) as r from parses t where text_hash = $1 and prompt_version = $2 and outcome = 'parsed' limit 1",
      [hash, promptVersion],
    );
  }
  async listParses(eventId: string) {
    return this.rows<ParseRow>("select to_jsonb(t.*) as r from parses t where event_id = $1 order by created_at", [eventId]);
  }
  async countParsesForGuest(eventId: string, guestId: string) {
    const r = (await this.sql.query("select count(*)::int as n from parses where event_id = $1 and guest_id = $2", [eventId, guestId])) as Row[];
    return Number(r[0]?.n ?? 0);
  }

  // ── audit ────────────────────────────────────────────────────────────────
  async insertStateEvent(s: StateEventRow) {
    await this.insert("state_events", s);
  }
  async listStateEvents(eventId: string) {
    return this.rows<StateEventRow>("select to_jsonb(t.*) as r from state_events t where event_id = $1 order by at", [eventId]);
  }
  async insertCorrection(c: CorrectionRow) {
    await this.insert("corrections", c);
  }
  async listCorrections(eventId?: string) {
    return eventId
      ? this.rows<CorrectionRow>("select to_jsonb(t.*) as r from corrections t where event_id = $1 order by at", [eventId])
      : this.rows<CorrectionRow>("select to_jsonb(t.*) as r from corrections t order by at");
  }

  // ── cost, turnout, uploads, settings ─────────────────────────────────────
  async insertCost(c: CostRow) {
    await this.insert("cost_log", c);
  }
  async listCost(f: { since?: string; eventId?: string; kind?: "llm" | "email" }) {
    const where: string[] = [];
    const p: unknown[] = [];
    if (f.since) where.push(`at >= $${p.push(f.since)}`);
    if (f.eventId) where.push(`event_id = $${p.push(f.eventId)}`);
    if (f.kind) where.push(`kind = $${p.push(f.kind)}`);
    return this.rows<CostRow>(`select to_jsonb(t.*) as r from cost_log t ${where.length ? "where " + where.join(" and ") : ""}`, p);
  }
  async upsertTurnout(t: TurnoutRow) {
    await this.insert(
      "turnout",
      t,
      "on conflict (event_id) do update set actual_attendance = excluded.actual_attendance, recorded_by = excluded.recorded_by, at = excluded.at",
    );
  }
  async listTurnout() {
    return this.rows<TurnoutRow>("select to_jsonb(t.*) as r from turnout t");
  }
  async insertUpload(u: UploadRow) {
    await this.insert("uploads", u);
  }
  async getSetting<T>(key: string) {
    const r = (await this.sql.query("select value from app_settings where key = $1", [key])) as Row[];
    return r.length ? (r[0].value as T) : null;
  }
  async setSetting(key: string, value: unknown) {
    await this.sql.query(
      "insert into app_settings (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value",
      [key, JSON.stringify(value)],
    );
  }

  // ── housekeeping ─────────────────────────────────────────────────────────
  async purgeInboundBodies(olderThanIso: string) {
    const rows = await this.rows<Row>(
      "update messages as t set body = null where direction = 'in' and body is not null and created_at < $1 returning to_jsonb(t.*) as r",
      [olderThanIso],
    );
    return rows.length;
  }
  async ping() {
    try {
      await this.sql.query("select 1");
      return true;
    } catch {
      return false;
    }
  }
}
