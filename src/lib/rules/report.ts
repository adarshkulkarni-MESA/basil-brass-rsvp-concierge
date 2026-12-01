// Final report (PRD 6.4, rules R14, R15). Plain text, one line per guest in roster order.
import type { DietaryCategory, DietaryItem, FinalStatus } from "../types";

export interface ReportGuest {
  guest_id: string;
  roster_order: number;
  final_status: FinalStatus;
  final_count: number;
  dietary: DietaryItem[]; // only counted when ATTENDING
}

export interface ReportNotes {
  escalatedVips: string[];
  unmatchedReplies: number;
  lateReplies: number;
  ignoredAfterFinal: string[]; // guest ids with replies after decline/opt-out (R11)
  undeliverable: string[];
  flagged: string[];
}

export const REPORT_LINE_RE = /^G\d+ \| (ATTENDING|DECLINED|WAITLISTED|NO_REPLY) \| \d+$/;

const LABELS: Record<DietaryCategory, string> = {
  vegetarian: "vegetarian",
  vegan: "vegan",
  jain: "Jain",
  gluten_free: "gluten-free",
  nut_allergy: "nut allergy",
  other: "other",
};

export function dietaryCounts(guests: ReportGuest[]) {
  const counts: Record<DietaryCategory, number> = {
    vegetarian: 0,
    vegan: 0,
    jain: 0,
    gluten_free: 0,
    nut_allergy: 0,
    other: 0,
  };
  const otherDetails: string[] = [];
  for (const g of guests) {
    if (g.final_status !== "ATTENDING") continue;
    // Never count more dietary needs than people in the party.
    for (const d of g.dietary.slice(0, g.final_count)) {
      counts[d.category] += 1;
      if (d.category === "other" && d.detail) otherDetails.push(d.detail);
    }
  }
  return { counts, otherDetails };
}

export function buildReport(subjectPrefix: string, guests: ReportGuest[], notes: ReportNotes) {
  const ordered = [...guests].sort((a, b) => a.roster_order - b.roster_order);
  const lines = ordered.map((g) => `${g.guest_id} | ${g.final_status} | ${g.final_count}`);
  const total = ordered.reduce((n, g) => n + (g.final_status === "ATTENDING" ? g.final_count : 0), 0);
  const { counts, otherDetails } = dietaryCounts(ordered);
  const diet = (Object.keys(LABELS) as DietaryCategory[])
    .map((k) => {
      const base = `${LABELS[k]} ${counts[k]}`;
      return k === "other" && otherDetails.length ? `${base} (${otherDetails.join("; ")})` : base;
    })
    .join(", ");

  const n = notes.escalatedVips.length;
  const noteParts = [
    `${n} VIP${n === 1 ? "" : "s"} escalated${n ? ` (${notes.escalatedVips.join(", ")})` : ""}.`,
    `${notes.unmatchedReplies} unmatched ${notes.unmatchedReplies === 1 ? "reply" : "replies"}.`,
    `${notes.lateReplies} late ${notes.lateReplies === 1 ? "reply" : "replies"}.`,
  ];
  if (notes.ignoredAfterFinal.length)
    noteParts.push(`Replies after decline/opt-out, not acted on: ${notes.ignoredAfterFinal.join(", ")}.`);
  if (notes.undeliverable.length) noteParts.push(`Undeliverable: ${notes.undeliverable.join(", ")}.`);
  if (notes.flagged.length) noteParts.push(`Flagged for review: ${notes.flagged.join(", ")}.`);

  const text = [
    ...lines,
    "",
    `Total headcount (including plus-ones): ${total}`,
    `Dietary: ${diet}`,
    "",
    `Notes: ${noteParts.join(" ")}`,
  ].join("\n");

  return { subject: `[${subjectPrefix}] Final headcount`, text, total, counts };
}
