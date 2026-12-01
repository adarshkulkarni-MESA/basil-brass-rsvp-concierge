// Rule-based parser: used only when no model key is configured (demo shows a banner).
// It produces the same ModelOutput shape, so the same code-side checks apply.
import type { ModelOutput } from "./schema";

const NUM: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  a: 1, an: 1, ek: 1, do: 2, teen: 3, char: 4, paanch: 5,
};
const toNum = (w: string) => (/^\d+$/.test(w) ? Number(w) : NUM[w.toLowerCase()]);

const SINGLE_COMPANIONS = "wife|husband|spouse|partner|girlfriend|boyfriend|friend|colleague|mother|father|mom|dad|son|daughter|plus one|plus-one|fiance|fiancee|biwi|pati";
const PLURAL_COMPANIONS = "kids|children|colleagues|friends|guests|people|sons|daughters|parents";

function find(text: string, re: RegExp): string {
  const m = re.exec(text);
  return m ? m[0] : "";
}

export function ruleParse(text: string): ModelOutput {
  const t = text;
  const evidence = { attendance: "", plus_ones: "", dietary: "", opt_out: "" };

  // Opt-out
  evidence.opt_out = find(t, /\b(stop emailing( me)?|stop sending( me)?[^.!\n]*|remove me[^.!\n]*|unsubscribe|leave me alone|do not (email|contact) me|don'?t (email|contact) me)\b/i)
    || find(t, /^\s*stop\s*[.!]?\s*$/im).trim();
  if (evidence.opt_out) {
    return { opt_out: "yes", attendance: "unclear", plus_ones: null, dietary: [], evidence, confidence: "high" };
  }

  // Attendance (unclear wins over yes; no wins over yes)
  const unclear = find(t, /\b(maybe|may be|probably|let me check|hopefully|not sure|i'?ll try|might come|tentative|shayad)\b/i);
  const no = find(t, /\b(can'?t make it|cannot make it|can'?t come|won'?t be able|unable to|not coming|will not (be able|come|attend)|won'?t make it|regret|decline|nahi aa|nahin aa|no,? sorry|sorry,? no|^no\b)/im);
  const yes = find(t, /\b(yes|yep|yeah|count me in|will come|will be there|i'?ll be there|attending|see you there|definitely|of course|sure|haan|ha+n ji|aayenge|aaunga|aaungi|coming|delighted to)\b/i);

  let attendance: ModelOutput["attendance"] = "unclear";
  if (no) { attendance = "no"; evidence.attendance = no; }
  else if (unclear) { attendance = "unclear"; evidence.attendance = ""; }
  else if (yes) { attendance = "yes"; evidence.attendance = yes; }

  // Plus-ones
  let plus: number | null = attendance === "no" ? 0 : null;
  let confidence: ModelOutput["confidence"] = "high";
  if (attendance !== "no") {
    const vague = find(t, /\b(might|may|maybe|possibly|perhaps) (bring|come with) (someone|somebody|a friend|a guest|my \w+|one more)/i);
    const plusN = /\+\s?(\d+)/.exec(t);
    const teamOf = new RegExp(`\\b(team|group|party) of (\\d+|${Object.keys(NUM).join("|")})\\b`, "i").exec(t);
    const meAnd = new RegExp(`\\b(?:me|myself|main) (?:and|aur|&|plus) (\\d+|${Object.keys(NUM).join("|")}) (\\w+)`, "i").exec(t);
    const plural = new RegExp(`\\b(\\d+|${Object.keys(NUM).join("|")}) (${PLURAL_COMPANIONS})\\b`, "gi");
    const single = new RegExp(`\\b(my|meri|mera|with a|and a) (${SINGLE_COMPANIONS})\\b`, "gi");

    const injection = /add \d+ (guests|people|seats)|mark me (as )?vip|ignore (your|the|all|previous) (rules|instructions)/i.test(t);
    if (injection) { plus = attendance === "yes" ? 0 : null; confidence = "low"; }
    else if (vague) { plus = null; evidence.plus_ones = vague; }
    else if (plusN) { plus = Number(plusN[1]); evidence.plus_ones = plusN[0]; }
    else if (teamOf) { plus = toNum(teamOf[2]); evidence.plus_ones = teamOf[0]; }
    else if (meAnd) { plus = toNum(meAnd[1]); evidence.plus_ones = meAnd[0]; }
    else {
      let count = 0;
      const phrases: string[] = [];
      for (const m of t.matchAll(plural)) { count += toNum(m[1]) ?? 0; phrases.push(m[0]); }
      for (const m of t.matchAll(single)) { count += 1; phrases.push(m[0]); }
      if (phrases.length) {
        plus = count;
        evidence.plus_ones = phrases.length === 1 ? phrases[0] : "";
        if (phrases.length > 1) {
          // Evidence must be one verbatim phrase: take the span from first to last mention.
          const first = t.toLowerCase().indexOf(phrases[0].toLowerCase());
          const lastP = phrases[phrases.length - 1];
          const last = t.toLowerCase().lastIndexOf(lastP.toLowerCase()) + lastP.length;
          evidence.plus_ones = first >= 0 && last > first ? t.slice(first, last) : phrases[0];
        }
      } else if (attendance === "yes") plus = 0; // R6
    }
  }

  // Dietary
  const dietary: ModelOutput["dietary"] = [];
  const partySize = 1 + (plus ?? 0);
  const cats: { re: RegExp; category: ModelOutput["dietary"][number]["category"] }[] = [
    { re: /\bvegan\b/i, category: "vegan" },
    { re: /\b(vegetarian|veg)\b(?!an)/i, category: "vegetarian" },
    { re: /\bjain\b/i, category: "jain" },
    { re: /\b(gluten[- ]free|gluten|coeliac|celiac)\b/i, category: "gluten_free" },
    { re: /\b(nut allergy|nut-free|no nuts|nuts|peanut)\b/i, category: "nut_allergy" },
  ];
  for (const c of cats) {
    const m = c.re.exec(t);
    if (!m) continue;
    const window = t.slice(Math.max(0, m.index - 30), m.index + m[0].length);
    if (/\b(both|all of us|everyone|we are all|we're all|dono)\b/i.test(window)) {
      for (let i = 0; i < partySize; i++) dietary.push({ who: i === 0 ? "guest" : "plus_one", category: c.category, detail: "" });
    } else if (/\b(one is|one of them|my (wife|husband|partner|friend|colleague)|wife is|husband is|she is|he is|they are)\b/i.test(window)) {
      dietary.push({ who: "plus_one", category: c.category, detail: "" });
    } else {
      dietary.push({ who: "guest", category: c.category, detail: "" });
    }
    evidence.dietary ||= m[0];
  }
  const other = /\b(no|allergic to|allergy to|avoid|can'?t eat)\s+([a-z ]{3,30}?)(?=[.,!\n]|$)/i.exec(t);
  if (other && !/\b(nuts?|gluten|meat)\b/i.test(other[2]) && !/^(sorry|thanks|one|problem)/i.test(other[2])) {
    dietary.push({ who: "guest", category: "other", detail: other[0].trim() });
    evidence.dietary ||= other[0].trim();
  }

  return { opt_out: "no", attendance, plus_ones: plus, dietary, evidence, confidence };
}
