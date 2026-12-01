// Domain types. The database row for each guest is the state object (PRD 4, 8.2).

export type GuestState =
  | "PENDING_VALIDATION"
  | "INVITED"
  | "CLARIFYING"
  | "ACCEPTED"
  | "DECLINED"
  | "OPTED_OUT";

/** The only four statuses allowed in the final report (PRD 6.4). */
export type FinalStatus = "ATTENDING" | "DECLINED" | "WAITLISTED" | "NO_REPLY";

export type EventStatus = "draft" | "running" | "closing" | "closed" | "cancelled";
export type EventMode = "live" | "demo";

export type GuestEmailKind = "invite" | "reminder_1" | "reminder_2" | "clarify" | "waitlist" | "confirmed" | "declined_ack";
export type HostEmailKind = "final_report" | "escalation" | "invalid_upload";
export type EmailKind = GuestEmailKind | HostEmailKind;

export type DietaryCategory =
  | "vegetarian"
  | "vegan"
  | "jain"
  | "gluten_free"
  | "nut_allergy"
  | "other";

export const DIETARY_CATEGORIES: DietaryCategory[] = [
  "vegetarian",
  "vegan",
  "jain",
  "gluten_free",
  "nut_allergy",
  "other",
];

export interface DietaryItem {
  who: "guest" | "plus_one";
  category: DietaryCategory;
  detail: string;
}

export interface EventRow {
  id: string; // internal uuid
  code: string; // EV-xx from the Event sheet
  name: string;
  venue_capacity: number;
  host_email: string;
  reminder_gap_min: number;
  rsvp_window_min: number;
  status: EventStatus;
  mode: EventMode;
  t0: string | null;
  close_at: string | null;
  closed_at: string | null;
  report_sent_at: string | null;
  report_text: string | null;
  report_failed: boolean;
  paused: boolean;
  pause_reason: string | null;
  last_tick_at: string | null;
  /** Demo clock: event time = wall time + offset. Always 0 for live events. */
  clock_offset_ms: number;
  warnings: string[];
  warnings_acknowledged: boolean;
  created_by: string;
  created_at: string;
}

export interface GuestRow {
  event_id: string;
  guest_id: string; // G001
  name: string;
  email: string;
  is_vip: boolean;
  roster_order: number;
  state: GuestState;
  reminders_sent: number;
  clarification_sent: boolean;
  plus_ones: number | null;
  dietary: DietaryItem[];
  clear_at: string | null;
  last_parse_id: string | null;
  undeliverable: boolean;
  flagged: boolean;
  final_status: FinalStatus | null;
  final_count: number | null;
}

export type MessageStatus =
  | "queued"
  | "sending"
  | "sent"
  | "blocked"
  | "send_failed"
  | "undeliverable"
  // inbound
  | "received"
  | "processing"
  | "parse_queued"
  | "processed"
  | "unmatched"
  | "late"
  | "ignored_final"
  | "body_fetch_failed";

export interface MessageRow {
  id: string;
  event_id: string | null;
  guest_id: string | null; // null for host emails or unmatched inbound
  direction: "out" | "in";
  kind: EmailKind | "reply";
  subject: string;
  to_email: string | null;
  from_email: string | null;
  /** Dedupe key: outbound = event:guest:kind, inbound = provider message id. */
  idempotency_key: string;
  provider_message_id: string | null;
  rfc_message_id: string | null;
  in_reply_to: string | null;
  /** Body is stored for inbound replies only (deleted after 30 days). */
  body: string | null;
  status: MessageStatus;
  attempts: number;
  error: string | null;
  block_reason: string | null;
  /** Template inputs (clarify gaps, escalation reason, upload errors). */
  meta: Record<string, unknown> | null;
  created_at: string;
  sent_at: string | null;
}

export interface ParsedReply {
  opt_out: "yes" | "no";
  attendance: "yes" | "no" | "unclear";
  plus_ones: number | "unknown";
  dietary: DietaryItem[];
  evidence: { attendance?: string; plus_ones?: string; dietary?: string; opt_out?: string };
  confidence: "high" | "low";
  missing: ("attendance" | "plus_ones")[];
}

export interface ParseRow {
  id: string;
  message_id: string;
  event_id: string;
  guest_id: string;
  prompt_version: string;
  model: string;
  text_hash: string;
  fields: ParsedReply;
  confidence: "high" | "low";
  latency_ms: number;
  cost_inr: number;
  trace_id: string | null;
  outcome: "parsed" | "invalid_after_retry";
  created_at: string;
}

export interface StateEventRow {
  id: string;
  event_id: string;
  guest_id: string;
  from_state: GuestState | null;
  to_state: GuestState;
  reason: string;
  message_id: string | null;
  at: string;
}

export interface CorrectionRow {
  id: string;
  parse_id: string;
  event_id: string;
  guest_id: string;
  host_fields: Partial<ParsedReply>;
  note: string | null;
  by: string;
  at: string;
}

export interface CostRow {
  id: string;
  event_id: string | null;
  kind: "llm" | "email";
  units: number;
  cost_inr: number;
  at: string;
}

export interface TurnoutRow {
  event_id: string;
  actual_attendance: number;
  recorded_by: string;
  at: string;
}

export interface UploadRow {
  id: string;
  event_id: string | null;
  file_name: string;
  validation_result: unknown;
  at: string;
}

export interface User {
  id: string;
  email: string;
  isOwner: boolean;
}
