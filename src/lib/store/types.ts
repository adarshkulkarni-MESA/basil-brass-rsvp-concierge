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

export interface MessageFilter {
  eventId?: string | null;
  guestId?: string | null;
  direction?: "in" | "out";
  status?: MessageStatus[];
  kind?: string[];
  limit?: number;
}

/** Persistence. Neon Postgres in live; in-memory for local dev, demo without a database, and tests. */
export interface Store {
  readonly kind: "memory" | "neon";

  // events
  createEvent(e: EventRow): Promise<void>;
  getEvent(id: string): Promise<EventRow | null>;
  updateEvent(id: string, patch: Partial<EventRow>): Promise<void>;
  /** Atomic compare-and-set on status. True if this caller won. */
  claimEventStatus(id: string, from: EventStatus[], to: EventStatus, patch?: Partial<EventRow>): Promise<boolean>;
  listEvents(f?: { createdBy?: string; status?: EventStatus[]; mode?: "live" | "demo" }): Promise<EventRow[]>;
  findRunningByCode(code: string): Promise<EventRow | null>;
  deleteEvent(id: string): Promise<void>;

  // guests
  insertGuests(rows: GuestRow[]): Promise<void>;
  listGuests(eventId: string): Promise<GuestRow[]>;
  getGuest(eventId: string, guestId: string): Promise<GuestRow | null>;
  /** Optimistic update: applies only if the guest is still in expectedState. */
  updateGuest(eventId: string, guestId: string, patch: Partial<GuestRow>, expectedState?: GuestState): Promise<boolean>;

  // messages
  /** Inserts unless idempotency_key exists. Returns the existing row on conflict. */
  insertMessage(m: MessageRow): Promise<{ inserted: boolean; row: MessageRow }>;
  updateMessage(id: string, patch: Partial<MessageRow>): Promise<void>;
  /** Atomic status claim for a message (queued -> sending), so two ticks never double-send. */
  claimMessage(id: string, from: MessageStatus[], to: MessageStatus): Promise<boolean>;
  getMessage(id: string): Promise<MessageRow | null>;
  listMessages(f: MessageFilter): Promise<MessageRow[]>;
  findMessageByRfcId(rfcId: string): Promise<MessageRow | null>;
  /** Outbound emails actually sent for an event (email ceiling, PRD 11 Q4). */
  countOutbound(eventId: string): Promise<number>;

  // parses
  insertParse(p: ParseRow): Promise<void>;
  getParse(id: string): Promise<ParseRow | null>;
  findParseByHash(hash: string, promptVersion: string): Promise<ParseRow | null>;
  listParses(eventId: string): Promise<ParseRow[]>;
  countParsesForGuest(eventId: string, guestId: string): Promise<number>;

  // audit
  insertStateEvent(s: StateEventRow): Promise<void>;
  listStateEvents(eventId: string): Promise<StateEventRow[]>;
  insertCorrection(c: CorrectionRow): Promise<void>;
  listCorrections(eventId?: string): Promise<CorrectionRow[]>;

  // cost, turnout, uploads, settings
  insertCost(c: CostRow): Promise<void>;
  listCost(f: { since?: string; eventId?: string; kind?: "llm" | "email" }): Promise<CostRow[]>;
  upsertTurnout(t: TurnoutRow): Promise<void>;
  listTurnout(): Promise<TurnoutRow[]>;
  insertUpload(u: UploadRow): Promise<void>;
  getSetting<T = unknown>(key: string): Promise<T | null>;
  setSetting(key: string, value: unknown): Promise<void>;

  // housekeeping
  purgeInboundBodies(olderThanIso: string): Promise<number>;
  ping(): Promise<boolean>;
}
