import { beforeEach, describe, expect, it } from "vitest";
import { createDraftFromUpload } from "@/lib/engine/events";
import { readWorkbook, validateWorkbook } from "@/lib/rules/validation";
import { freshEnv, guestRow, USER, workbook, type Env } from "./helpers";

const v = (buf: ArrayBuffer, running: string[] = []) => validateWorkbook(readWorkbook(buf), { runningEventCodes: running });
const msgs = (r: ReturnType<typeof v>) => r.errors.map((e) => e.message);

describe("DP1 upload validation (PRD 6.5, R18)", () => {
  let env: Env;
  beforeEach(() => {
    env = freshEnv();
  });

  it("accepts the official template shape", () => {
    const r = v(workbook({ guests: [guestRow(1, true), guestRow(2)] }));
    expect(r.ok).toBe(true);
    expect(r.event?.code).toBe("EV-01");
    expect(r.guests).toHaveLength(2);
  });

  it("file without Event sheet: host told, nothing sent (Critical)", async () => {
    const res = await createDraftFromUpload({ name: "x.xlsx", bytes: workbook({ guests: [guestRow(1)], event: null }) }, USER);
    expect(res.errors.map((e) => e.message)).toContain("The file has no sheet called Event.");
    expect(res.event_draft_id).toBeNull();
    expect(env.mailer.sent).toHaveLength(0);
  });

  it("guest with blank email names the guest; nothing sent (Critical)", async () => {
    const res = await createDraftFromUpload({ name: "x.xlsx", bytes: workbook({ guests: [["G014", "Ravi Shah", "", "No"]] }) }, USER);
    expect(res.errors.map((e) => e.message)).toContain("Guest G014 (Ravi Shah) has no email.");
    expect(env.mailer.sent.filter((m) => !m.subject.includes("Upload not started"))).toHaveLength(0);
  });

  it("blank host email: on-screen error only (Critical)", async () => {
    const res = await createDraftFromUpload({ name: "x.xlsx", bytes: workbook({ guests: [guestRow(1)], event: [["EV-01", "Dinner", 60, "", 15, 45]] }) }, USER);
    expect(res.errors.map((e) => e.message)).toContain("The event has no valid host email.");
    expect(res.host_emailed).toBe(false);
    expect(env.mailer.sent).toHaveLength(0);
  });

  it("invalid file with a valid host email: host is emailed what is wrong, guests get nothing", async () => {
    const res = await createDraftFromUpload({ name: "x.xlsx", bytes: workbook({ guests: [["G020", "Ravi", "ravi@", "No"]] }) }, USER);
    expect(res.host_emailed).toBe(true);
    expect(env.mailer.sent).toHaveLength(1);
    expect(env.mailer.sent[0].to).toBe("host@example.com");
    expect(env.mailer.sent[0].subject).toBe("[EV-01] Upload not started: please fix the file");
  });

  it("reports every problem at once", () => {
    const r = v(workbook({ guests: [["G001", "A", "a@b.com", "Maybe"], ["G002", "B", "a@b.com", "No"], ["G020", "C", "ravi@", "No"]], event: [["", "Dinner", 0, "x", 0, -1]] }));
    const m = msgs(r);
    expect(m).toContain("Guest G001: VIP must be Yes or No.");
    expect(m).toContain("G001 and G002 share the email a@b.com.");
    expect(m).toContain("Guest G020: 'ravi@' is not a valid email.");
    expect(m).toContain("The event has no ID.");
    expect(m).toContain("Venue capacity must be a whole number above 0.");
    expect(m).toContain("RSVP window must be a number of minutes above 0.");
  });

  it("header mismatch names the column", () => {
    const r = v(workbook({ guests: [guestRow(1)], guestHead: ["guest_id", "name", "mail", "vip"] }));
    expect(msgs(r)).toContain("Guests sheet column 3 should be 'email', found 'mail'.");
  });

  it("empty list, two event rows, duplicate id, running event", () => {
    expect(msgs(v(workbook({ guests: [] })))).toContain("The guest list is empty.");
    expect(msgs(v(workbook({ guests: [guestRow(1)], event: [["EV-01", "A", 1, "h@x.com", 1, 2], ["EV-02", "B", 1, "h@x.com", 1, 2]] })))).toContain("The Event sheet must have exactly one event row.");
    expect(msgs(v(workbook({ guests: [guestRow(1), ["G001", "Dup", "dup@x.com", "No"]] })))).toContain("Guest ID G001 appears more than once.");
    expect(msgs(v(workbook({ guests: [guestRow(1)] }), ["EV-01"]))).toContain("EV-01 is already running. Use a new event ID.");
  });

  it("warnings: long window, no reminders, more guests than seats", () => {
    const r = v(workbook({ guests: [guestRow(1), guestRow(2), guestRow(3)], event: [["EV-01", "Dinner", 2, "h@x.com", 150, 150]] }));
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.message)).toEqual([
      "The window is 150 minutes; the owner expects results within 2 hours.",
      "No reminders will be sent: the gap is not shorter than the window.",
      "3 guests for 2 seats: a waitlist is likely.",
    ]);
  });

  it("garbage bytes are rejected", () => {
    expect(v(new TextEncoder().encode("not a spreadsheet at all").buffer as ArrayBuffer).ok).toBe(false);
  });
});
