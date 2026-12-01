"use client";
import { useEffect, useMemo, useState } from "react";
import type { ViewGuest } from "@/lib/client/api";
import { SeatingTable, tableModel } from "./SeatingTable";

const CAPACITY = 14;
const VIPS = new Set(["G001", "G004", "G008"]);

interface Step {
  id: string;
  who: string;
  text: string;
  /** What the concierge writes down. Mirrors the host's final-headcount line format. */
  line: string;
  note: string;
  apply: Partial<ViewGuest>;
}

const STEPS: Step[] = [
  { id: "G001", who: "Neha Joshi", text: "Yes, will bring my wife. She's vegetarian.", line: "G001 | ATTENDING | 2", note: "VIP seated first. One vegetarian noted.", apply: { state: "ACCEPTED", plus_ones: 1 } },
  { id: "G002", who: "Arjun Mehta", text: "maybe, let me check", line: "G002 | CLARIFYING", note: "Unclear, so exactly one polite follow-up goes out.", apply: { state: "CLARIFYING" } },
  { id: "G003", who: "Priya Kulkarni", text: "Count me in, me and two colleagues. One is vegan.", line: "G003 | ATTENDING | 3", note: "Two plus-ones take two seats. One vegan noted.", apply: { state: "ACCEPTED", plus_ones: 2 } },
  { id: "G004", who: "Vikram Rao", text: "Haan, main aur meri wife aayenge.", line: "G004 | ATTENDING | 2", note: "Read in Hinglish. VIP, seated first.", apply: { state: "ACCEPTED", plus_ones: 1 } },
  { id: "G005", who: "Ananya Iyer", text: "Can't make it, sorry!", line: "G005 | DECLINED | 0", note: "One thank-you, then never emailed again.", apply: { state: "DECLINED" } },
  { id: "G008", who: "Siddharth Patil", text: "Yes, party of four please.", line: "G008 | ATTENDING | 4", note: "VIP with three plus-ones.", apply: { state: "ACCEPTED", plus_ones: 3 } },
  { id: "G006", who: "Rohan Deshpande", text: "Yes!", line: "G006 | ATTENDING | 1", note: "One seat, no dietary needs.", apply: { state: "ACCEPTED", plus_ones: 0 } },
  { id: "G009", who: "Meera Shah", text: "Count me and two more!", line: "G009 | WAITLISTED | 0", note: "Fourteen seats are taken, so Meera is told clearly she's on the waitlist.", apply: { state: "ACCEPTED", plus_ones: 2 } },
];

const base = (id: string, i: number): ViewGuest => ({
  guest_id: id, name: "", is_vip: VIPS.has(id), state: "INVITED", plus_ones: null, dietary: [], reminders_sent: 0,
  clarification_sent: false, flagged: false, undeliverable: false, final_status: null, final_count: null,
  ...(i < 0 ? {} : {}),
});

/** Welcome-page hero: a looping, scripted preview of the product reading real-sounding replies. */
export function HeroTable() {
  const [step, setStep] = useState(0);
  const [still, setStill] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setStill(true);
      setStep(STEPS.length - 1);
      return;
    }
    const t = setInterval(() => setStep((s) => (s + 1) % (STEPS.length + 2)), 3000);
    return () => clearInterval(t);
  }, []);

  const guests = useMemo(() => {
    const byId = new Map<string, Partial<ViewGuest>>();
    STEPS.slice(0, Math.min(step, STEPS.length)).forEach((s) => byId.set(s.id, s.apply));
    return Array.from({ length: 12 }, (_, i) => {
      const id = `G${String(i + 1).padStart(3, "0")}`;
      return { ...base(id, i), name: id, ...(byId.get(id) ?? {}) } as ViewGuest;
    });
  }, [step]);

  const model = useMemo(() => tableModel(guests, CAPACITY, false), [guests]);
  const current = STEPS[Math.min(Math.max(step - 1, 0), STEPS.length - 1)];
  const showing = step > 0;

  return (
    <div className="hero-table" aria-label="A preview of the concierge reading replies">
      <SeatingTable model={model} centre={{ value: model.seats.length, label: `of ${CAPACITY} covers` }} />
      <div className="reading" aria-live={still ? "off" : "polite"}>
        <div key={step} className={`reading-card ${showing ? "in" : ""}`}>
          {showing ? (
            <>
              <p className="reading-who"><span>{current.who}</span> replied</p>
              <blockquote className="reading-quote">&ldquo;{current.text}&rdquo;</blockquote>
              <p className="reading-line"><span className="reading-arrow" aria-hidden="true">↳</span><code>{current.line}</code></p>
              <p className="reading-note">{current.note}</p>
            </>
          ) : (
            <>
              <p className="reading-who"><span>Twelve invitations</span> just went out</p>
              <blockquote className="reading-quote">Guests answer in their own words. We read every one.</blockquote>
              <p className="reading-note">Watch the table fill as replies arrive.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
