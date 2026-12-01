// Upload validation (PRD 6.5, rule R18). Every check runs; all results are returned at once.
import * as XLSX from "xlsx";

export const GUEST_HEADERS = ["guest_id", "name", "email", "vip"] as const;
export const EVENT_HEADERS = [
  "event_id",
  "event_name",
  "venue_capacity",
  "host_email",
  "reminder_gap_minutes",
  "rsvp_window_minutes",
] as const;

export interface ValidationIssue {
  severity: "error" | "warning";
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

export interface ParsedEvent {
  code: string;
  name: string;
  venue_capacity: number;
  host_email: string;
  reminder_gap_min: number;
  rsvp_window_min: number;
}

export interface ValidationResult {
  ok: boolean; // zero errors
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  event: ParsedEvent | null;
  guests: RosterGuest[];
  /** host email if it is valid, so we can email the host about errors */
  validHostEmail: string | null;
  eventCode: string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isValidEmail = (s: string) => EMAIL_RE.test(s.trim());

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** Reads the workbook. Returns null if the bytes are not a spreadsheet. */
export function readWorkbook(buf: ArrayBuffer | Uint8Array): XLSX.WorkBook | null {
  try {
    return XLSX.read(buf, { type: "array" });
  } catch {
    return null;
  }
}

function sheetRows(wb: XLSX.WorkBook, name: string): unknown[][] | null {
  const key = wb.SheetNames.find((n) => n.trim().toLowerCase() === name.toLowerCase());
  if (!key) return null;
  return XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[key], {
    header: 1,
    blankrows: false,
    defval: "",
  });
}

function checkHeaders(
  sheet: string,
  row: unknown[] | undefined,
  expected: readonly string[],
  out: ValidationIssue[],
) {
  expected.forEach((h, i) => {
    const found = str(row?.[i]);
    if (found.toLowerCase() !== h) {
      out.push({
        severity: "error",
        code: "header_mismatch",
        message: `${sheet} sheet column ${i + 1} should be '${h}', found '${found || "(blank)"}'.`,
      });
    }
  });
}

export interface ValidateOptions {
  /** Codes of live events currently running (status running/closing). */
  runningEventCodes?: string[];
}

export function validateWorkbook(
  wb: XLSX.WorkBook | null,
  opts: ValidateOptions = {},
): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const err = (code: string, message: string) => errors.push({ severity: "error", code, message });
  const warn = (code: string, message: string) =>
    warnings.push({ severity: "warning", code, message });

  const result = (event: ParsedEvent | null, guests: RosterGuest[], host: string | null, code: string | null): ValidationResult => ({
    ok: errors.length === 0,
    errors,
    warnings,
    event: errors.length === 0 ? event : null,
    guests: errors.length === 0 ? guests : [],
    validHostEmail: host,
    eventCode: code,
  });

  if (!wb) {
    err("not_a_spreadsheet", "The file could not be read as an Excel workbook.");
    return result(null, [], null, null);
  }

  const guestRows = sheetRows(wb, "Guests");
  const eventRows = sheetRows(wb, "Event");
  if (!guestRows) err("missing_guests_sheet", "The file has no sheet called Guests.");
  if (!eventRows) err("missing_event_sheet", "The file has no sheet called Event.");

  // ---- Event sheet
  let event: ParsedEvent | null = null;
  let validHost: string | null = null;
  let eventCode: string | null = null;
  if (eventRows) {
    const before = errors.length;
    checkHeaders("Event", eventRows[0], EVENT_HEADERS, errors);
    const headersOk = errors.length === before;
    const data = eventRows.slice(1).filter((r) => r.some((c) => str(c) !== ""));
    if (headersOk) {
      if (data.length !== 1) {
        err("event_row_count", "The Event sheet must have exactly one event row.");
      }
      if (data.length >= 1) {
        const r = data[0];
        const code = str(r[0]);
        const name = str(r[1]);
        const capRaw = r[2];
        const host = str(r[3]);
        const gapRaw = r[4];
        const winRaw = r[5];
        eventCode = code || null;

        if (!code) err("event_id_blank", "The event has no ID.");
        else if (!/^[A-Za-z0-9-]+$/.test(code))
          err("event_id_format", `Event ID '${code}' may use only letters, digits and dashes.`);
        if (!name) err("event_name_blank", "The event has no name.");

        if (!host || !isValidEmail(host)) {
          err("host_email_invalid", "The event has no valid host email.");
        } else validHost = host.toLowerCase();

        const cap = Number(capRaw);
        if (str(capRaw) === "" || !Number.isInteger(cap) || cap <= 0)
          err("capacity_invalid", "Venue capacity must be a whole number above 0.");

        const gap = Number(gapRaw);
        if (str(gapRaw) === "" || !Number.isFinite(gap) || gap <= 0)
          err("gap_invalid", "Reminder gap must be a number of minutes above 0.");
        const win = Number(winRaw);
        if (str(winRaw) === "" || !Number.isFinite(win) || win <= 0)
          err("window_invalid", "RSVP window must be a number of minutes above 0.");

        if (code && opts.runningEventCodes?.some((c) => c.toLowerCase() === code.toLowerCase()))
          err("event_running", `${code} is already running. Use a new event ID.`);

        if (Number.isFinite(win) && win > 120)
          warn("window_over_2h", `The window is ${win} minutes; the owner expects results within 2 hours.`);
        if (Number.isFinite(gap) && Number.isFinite(win) && gap > 0 && win > 0 && gap >= win)
          warn("no_reminders", "No reminders will be sent: the gap is not shorter than the window.");

        event = {
          code,
          name,
          venue_capacity: cap,
          host_email: host.toLowerCase(),
          reminder_gap_min: gap,
          rsvp_window_min: win,
        };
      }
    }
  }

  // ---- Guests sheet
  const guests: RosterGuest[] = [];
  if (guestRows) {
    const before = errors.length;
    checkHeaders("Guests", guestRows[0], GUEST_HEADERS, errors);
    const headersOk = errors.length === before;
    if (headersOk) {
      const data = guestRows.slice(1).filter((r) => r.some((c) => str(c) !== ""));
      if (data.length === 0) err("guest_list_empty", "The guest list is empty.");
      const byId = new Map<string, string>();
      const byEmail = new Map<string, string>();
      data.forEach((r, i) => {
        const id = str(r[0]);
        const name = str(r[1]);
        const email = str(r[2]).toLowerCase();
        const vip = str(r[3]);
        const label = id || `row ${i + 2}`;
        const who = name ? `${label} (${name})` : label;

        if (!id) err("guest_id_blank", `Guest on row ${i + 2} has no guest_id.`);
        if (!email) err("guest_email_blank", `Guest ${who} has no email.`);
        else if (!isValidEmail(email))
          err("guest_email_invalid", `Guest ${label}: '${str(r[2])}' is not a valid email.`);
        if (!/^(yes|no)$/i.test(vip)) err("vip_invalid", `Guest ${label}: VIP must be Yes or No.`);

        if (id) {
          const prev = byId.get(id.toLowerCase());
          if (prev) err("duplicate_guest_id", `Guest ID ${id} appears more than once.`);
          else byId.set(id.toLowerCase(), id);
        }
        if (email) {
          const prev = byEmail.get(email);
          if (prev) err("duplicate_email", `${prev} and ${label} share the email ${email}.`);
          else byEmail.set(email, label);
        }
        guests.push({
          guest_id: id,
          name,
          email,
          is_vip: /^yes$/i.test(vip),
          roster_order: i,
        });
      });

      if (event && Number.isInteger(event.venue_capacity) && guests.length > event.venue_capacity)
        warn(
          "more_guests_than_seats",
          `${guests.length} guests for ${event.venue_capacity} seats: a waitlist is likely.`,
        );
    }
  }

  return result(event, guests, validHost, eventCode);
}
