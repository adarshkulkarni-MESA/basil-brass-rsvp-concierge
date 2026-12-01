// Email templates (PRD 9.4). Templated, never model-drafted. Every subject starts [EV-xx] (R15).
// Bodies read as letters from a fine house; subjects stay exactly as the PRD specifies.
import type { DietaryItem, EmailKind, EventRow, GuestRow } from "../types";

const NL = "\n";
const SIGNATURE = [NL, "With warm regards,", "The Basil & Brass Concierge", "Basil & Brass Events, Pune"].join(NL);
const FOOTER = `${SIGNATURE}${NL}${NL}Should you prefer not to receive further letters about this event, reply "stop" and we will not write again.`;
const HOST_FOOTER = `${NL}${NL}— Your Basil & Brass Concierge`;

export interface RenderedEmail {
  subject: string;
  text: string;
}

export interface TemplateContext {
  event: Pick<EventRow, "code" | "name" | "close_at" | "venue_capacity">;
  guest?: Pick<GuestRow, "guest_id" | "name"> & Partial<Pick<GuestRow, "plus_ones" | "dietary">>;
  clarifyMissing?: ("attendance" | "plus_ones")[];
  reportText?: string;
  escalation?: { guest_id: string; name: string; reason: string };
  validationErrors?: string[];
}

export function subjectFor(kind: EmailKind, ctx: TemplateContext): string {
  const p = `[${ctx.event.code}]`;
  switch (kind) {
    case "invite":
      return `${p} You're invited: ${ctx.event.name}. Will you join us?`;
    case "reminder_1":
    case "reminder_2":
      return `${p} Reminder: please reply about ${ctx.event.name}`;
    case "clarify":
      return `${p} One quick question about your RSVP`;
    case "waitlist":
      return `${p} You're on the waitlist for ${ctx.event.name}`;
    case "confirmed":
      return `${p} Thank you: your reply for ${ctx.event.name} is noted`;
    case "declined_ack":
      return `${p} Thank you for letting us know`;
    case "final_report":
      return `${p} Final headcount`;
    case "escalation":
      return `${p} ESCALATION [${ctx.escalation?.guest_id ?? ""}]`;
    case "invalid_upload":
      return `${p} Upload not started: please fix the file`;
  }
}

const THREE_QUESTIONS = [
  "So that we may prepare everything just so, would you reply to this letter and let us know:",
  "",
  "- whether you will be joining us (yes or no),",
  "- whether anyone will accompany you, and if so how many, and",
  "- any dietary preferences for you or your guests.",
].join(NL);

function clarifyQuestion(missing: ("attendance" | "plus_ones")[] = ["attendance", "plus_ones"]) {
  const wantsAttendance = missing.includes("attendance");
  const wantsParty = missing.includes("plus_ones");
  if (wantsAttendance && wantsParty) return "may we ask: will you be joining us (yes or no), and how many guests will accompany you?";
  if (wantsAttendance) return "may we ask: will you be joining us (yes or no)?";
  return "may we ask how many guests will accompany you (0 if it is just you)?";
}

const DIET_WORDS: Record<string, string> = {
  vegetarian: "vegetarian",
  vegan: "vegan",
  jain: "Jain",
  gluten_free: "gluten-free",
  nut_allergy: "nut allergy",
};

function partyLine(plusOnes: number | null | undefined): string {
  const n = plusOnes ?? 0;
  if (n <= 0) return "a place for you";
  return `places for you and ${n} ${n === 1 ? "guest" : "guests"} (${n + 1} in all)`;
}

function kitchenLine(dietary: DietaryItem[] | undefined): string {
  const notes = (dietary ?? [])
    .map((d) => {
      const word = d.category === "other" ? d.detail || "a dietary note" : DIET_WORDS[d.category];
      const whose = d.who === "plus_one" ? "for one of your guests" : "for you";
      return `${word} ${whose}`;
    });
  if (!notes.length) return "";
  return `${NL}${NL}We have passed these notes to the kitchen: ${notes.join("; ")}.`;
}

export function render(kind: EmailKind, ctx: TemplateContext): RenderedEmail {
  const subject = subjectFor(kind, ctx);
  const hello = ctx.guest ? `Dear ${ctx.guest.name || "guest"},${NL}${NL}` : "";
  let body: string;
  switch (kind) {
    case "invite":
      body = `${hello}It would be our pleasure to welcome you to ${ctx.event.name}.${NL}${NL}${THREE_QUESTIONS}${FOOTER}`;
      break;
    case "reminder_1":
    case "reminder_2":
      body = `${hello}A gentle note about ${ctx.event.name}: we would love to know whether you will be joining us. A short reply is all we need.${NL}${NL}${THREE_QUESTIONS}${FOOTER}`;
      break;
    case "clarify":
      body = `${hello}Thank you for your reply. So that we hold exactly the right places for you, ${clarifyQuestion(ctx.clarifyMissing)}${FOOTER}`;
      break;
    case "waitlist":
      body = `${hello}Thank you for replying. ${ctx.event.name} is now fully committed, so we have placed you on our reserve list. You do not yet have a confirmed place. Should one become available, your host will contact you personally.${FOOTER}`;
      break;
    case "confirmed":
      body = `${hello}Thank you for your reply. We have noted that you will be joining us at ${ctx.event.name}, and we are holding ${partyLine(ctx.guest?.plus_ones)}.${kitchenLine(ctx.guest?.dietary)}${NL}${NL}Should anything change, simply reply to this letter and we will update your place.${FOOTER}`;
      break;
    case "declined_ack":
      body = `${hello}Thank you for letting us know. We are sorry you will not be able to join us at ${ctx.event.name}, and we have released your place. We will not write to you again about this event.${SIGNATURE}`;
      break;
    case "final_report":
      body = `Your function sheet is ready. Replies are now closed, and the confirmed covers are below, exactly as your caterer will need them. Please review it, then forward it when you are happy.${NL}${NL}${ctx.reportText ?? ""}${HOST_FOOTER}`;
      break;
    case "escalation": {
      const e = ctx.escalation!;
      body = `Requires your attention: ${e.name} (${e.guest_id}), one of your VIP guests, ${e.reason}. They have NOT been included in the covers.${NL}${NL}This is entirely your call. If you would like to hold a place, contact them directly and adjust the count with your caterer.${HOST_FOOTER}`;
      break;
    }
    case "invalid_upload":
      body = `Your guest list for ${ctx.event.code} has not been started, and no guest has been written to. Please correct the following and upload it again:${NL}${NL}${(ctx.validationErrors ?? []).map((e) => `- ${e}`).join(NL)}${HOST_FOOTER}`;
      break;
  }
  return { subject, text: body };
}

export const SUBJECT_PREFIX_RE = /^\[[A-Za-z0-9-]+\] /;
