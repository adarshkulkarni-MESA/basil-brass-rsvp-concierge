"use client";
// Thin fetch helpers and the shapes the screens read. The server is the source of truth.
import type { DietaryCategory, DietaryItem, FinalStatus, GuestState, ParsedReply } from "../types";

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok && res.status !== 422) {
    const b = body as { error?: string; details?: unknown } | null;
    throw new ApiError(res.status, b?.error ?? "Something went wrong. Nothing was sent.", b?.details);
  }
  return body as T;
}

export const api = {
  get: <T,>(url: string) => call<T>(url),
  post: <T,>(url: string, json?: unknown) =>
    call<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(json ?? {}) }),
  upload: <T,>(url: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return call<T>(url, { method: "POST", body: fd });
  },
  text: async (url: string) => {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new ApiError(res.status, "The function sheet isn't ready yet.");
    return res.text();
  },
};

export interface Issue {
  code: string;
  message: string;
}
export interface RosterGuest {
  guest_id: string;
  name: string;
  email: string;
  is_vip: boolean;
  roster_order: number;
}
export interface UploadResult {
  event_draft_id: string | null;
  errors: Issue[];
  warnings: Issue[];
  roster_preview: RosterGuest[];
  event: { code: string; name: string; venue_capacity: number; host_email: string; reminder_gap_min: number; rsvp_window_min: number } | null;
  timeline_preview: { invite_at_min: number; reminders_at_min: number[]; close_at_min: number } | null;
  host_emailed: boolean;
  reply_presets?: string[];
}

export interface ViewGuest {
  guest_id: string;
  name: string;
  is_vip: boolean;
  state: GuestState;
  plus_ones: number | null;
  dietary: DietaryItem[];
  reminders_sent: number;
  clarification_sent: boolean;
  flagged: boolean;
  undeliverable: boolean;
  final_status: FinalStatus | null;
  final_count: number | null;
}

export type Activity =
  | { at: string; type: "reply"; guest_id: string | null; status: string; note: string | null; flagged: boolean; parse: { id: string; fields: ParsedReply; confidence: string; model: string; prompt_version: string } | null }
  | { at: string; type: "state"; guest_id: string; from: GuestState | null; to: GuestState; reason: string }
  | { at: string; type: "email"; guest_id: string | null; kind: string; subject: string; status: string; note: string | null };

export interface EventView {
  event: {
    id: string;
    code: string;
    name: string;
    status: "draft" | "running" | "closing" | "closed" | "cancelled";
    mode: "live" | "demo";
    venue_capacity: number;
    host_email: string;
    reminder_gap_min: number;
    rsvp_window_min: number;
    t0: string | null;
    close_at: string | null;
    closed_at: string | null;
    warnings: string[];
    paused: boolean;
    pause_reason: string | null;
    created_at: string;
  };
  now: string;
  parser: { route: string; banner: string | null };
  timeline: { t0: string | null; reminders: string[]; close_at: string | null; seconds_to_close: number | null };
  counts: { guests: number; replied: number; accepted: number; seats_requested: number; capacity: number; declined: number; clarifying: number; flagged: number; send_failed: number; queued_replies: number };
  guests: ViewGuest[];
  dietary: { counts: Record<DietaryCategory, number>; otherDetails: string[] };
  activity: Activity[];
  report: { text: string; sent_at: string | null; failed: boolean; failed_reason?: string | null } | null;
  banners: string[];
}

export interface EventSummary {
  id: string;
  code: string;
  name: string;
  status: EventView["event"]["status"];
  close_at: string | null;
  capacity: number;
  guests: number;
  replied: number;
  seats: number;
  escalations: number;
  flagged: number;
}
