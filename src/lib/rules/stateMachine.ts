// Guest state machine (PRD 6.1) and "code decides" (PRD 7.4). Pure functions; no I/O.
import type { DietaryItem, GuestRow, GuestState, ParsedReply } from "../types";

const ALLOWED: Record<GuestState, GuestState[]> = {
  PENDING_VALIDATION: ["INVITED"],
  INVITED: ["ACCEPTED", "DECLINED", "OPTED_OUT", "CLARIFYING"],
  CLARIFYING: ["ACCEPTED", "DECLINED", "OPTED_OUT", "CLARIFYING"],
  ACCEPTED: ["ACCEPTED", "DECLINED", "OPTED_OUT"],
  DECLINED: [],
  OPTED_OUT: [],
};

export class IllegalTransitionError extends Error {
  constructor(from: GuestState, to: GuestState) {
    super(`Illegal guest transition ${from} -> ${to}`);
    this.name = "IllegalTransitionError";
  }
}

export function assertTransition(from: GuestState, to: GuestState) {
  if (!ALLOWED[from].includes(to)) throw new IllegalTransitionError(from, to);
}

export const isTerminal = (s: GuestState) => s === "DECLINED" || s === "OPTED_OUT";

export interface Decision {
  /** What happened, for the activity feed and state_events.reason. */
  reason: string;
  toState: GuestState | null; // null = no state change
  patch: Partial<GuestRow>;
  sendClarification: boolean;
  /** Clarification asks only for what is missing. */
  clarifyMissing: ("attendance" | "plus_ones")[];
  flag: boolean;
  flagReason: string | null;
  /** Reply was logged but not acted on (R11). */
  ignored: boolean;
}

const noop = (reason: string, extra: Partial<Decision> = {}): Decision => ({
  reason,
  toState: null,
  patch: {},
  sendClarification: false,
  clarifyMissing: [],
  flag: false,
  flagReason: null,
  ignored: false,
  ...extra,
});

/**
 * Merge a clarification answer with what the guest said before. A guest in CLARIFYING
 * who said "yes" first and "just me" second is a clear yes with 0 plus-ones.
 */
export function mergeWithPrevious(prev: ParsedReply | null, next: ParsedReply): ParsedReply {
  if (!prev) return next;
  const attendance = next.attendance === "unclear" ? prev.attendance : next.attendance;
  let plus_ones = next.plus_ones;
  if (plus_ones === "unknown" && prev.plus_ones !== "unknown") plus_ones = prev.plus_ones;
  // Dietary: the latest reply that mentions any wins; otherwise keep what was said before.
  const dietary: DietaryItem[] = next.dietary.length ? next.dietary : prev.dietary;
  return {
    ...next,
    attendance,
    plus_ones,
    dietary,
    missing: [
      ...(attendance === "unclear" ? (["attendance"] as const) : []),
      ...(plus_ones === "unknown" && attendance !== "no" ? (["plus_ones"] as const) : []),
    ],
  };
}

export interface DecideInput {
  guest: Pick<GuestRow, "state" | "clarification_sent" | "plus_ones" | "dietary">;
  parsed: ParsedReply; // already merged with previous parse when CLARIFYING
  nowIso: string;
  /** Parse could not be trusted (invalid twice): treat as unclear and flag. */
  invalidParse?: boolean;
}

export function decide({ guest, parsed, nowIso, invalidParse }: DecideInput): Decision {
  const s = guest.state;
  if (isTerminal(s)) {
    return noop(`Reply after ${s === "DECLINED" ? "decline" : "opt-out"}: logged, not acted on (R11)`, {
      ignored: true,
    });
  }
  if (s === "PENDING_VALIDATION") return noop("Event not started", { ignored: true });

  const flagReasons: string[] = [];
  if (invalidParse) flagReasons.push("model output invalid twice");
  if (parsed.confidence === "low") flagReasons.push("low confidence");
  if (typeof parsed.plus_ones === "number" && parsed.plus_ones > 6)
    flagReasons.push(`large party (+${parsed.plus_ones})`);
  const flag = flagReasons.length > 0;
  const flagReason = flag ? flagReasons.join("; ") : null;

  // Short-circuit 1: opt-out ends everything (R3).
  if (parsed.opt_out === "yes") {
    return {
      ...noop("Guest asked to stop emails (opt-out)"),
      toState: "OPTED_OUT",
      patch: { state: "OPTED_OUT" },
      flag,
      flagReason,
    };
  }

  // Short-circuit 2: clear no.
  if (parsed.attendance === "no") {
    return {
      ...noop("Guest declined"),
      toState: "DECLINED",
      patch: { state: "DECLINED" },
      flag,
      flagReason,
    };
  }

  // Clear yes with a known party size.
  if (parsed.attendance === "yes" && typeof parsed.plus_ones === "number" && parsed.plus_ones >= 0) {
    const changed = s === "ACCEPTED";
    return {
      ...noop(
        changed
          ? `Updated answer: attending with +${parsed.plus_ones} (latest reply wins, R11)`
          : `Attending with +${parsed.plus_ones}`,
      ),
      toState: "ACCEPTED",
      patch: {
        state: "ACCEPTED",
        plus_ones: parsed.plus_ones,
        dietary: parsed.dietary,
        clear_at: nowIso,
      },
      flag,
      flagReason,
    };
  }

  // Unclear (or yes with a vague companion).
  const missing: ("attendance" | "plus_ones")[] = [];
  if (parsed.attendance === "unclear") missing.push("attendance", "plus_ones");
  else if (parsed.plus_ones === "unknown") missing.push("plus_ones");

  if (s === "ACCEPTED") {
    // ACCEPTED -> CLARIFYING is not allowed; keep the last clear answer and flag it.
    return noop("Unclear follow-up from an accepted guest: kept previous answer", {
      flag: true,
      flagReason: [flagReason, "unclear change from accepted guest"].filter(Boolean).join("; "),
    });
  }

  if (s === "INVITED" && !guest.clarification_sent) {
    return {
      ...noop("Reply unclear: one clarification sent (R4)"),
      toState: "CLARIFYING",
      patch: { state: "CLARIFYING", clarification_sent: true },
      sendClarification: true,
      clarifyMissing: missing,
      flag,
      flagReason,
    };
  }

  // CLARIFYING already: nothing follows the clarification (R4, R5).
  return noop("Still unclear after clarification: will be NO_REPLY at close (R5)", {
    flag,
    flagReason,
  });
}
