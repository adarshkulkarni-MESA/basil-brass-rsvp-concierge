"use client";
import { useState } from "react";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** The brief's own numbers as a calculator: what a wrong headcount costs the agency. */
export function LeakCalculator() {
  const [events, setEvents] = useState(15);
  const [missPct, setMissPct] = useState(33);
  const [cost, setCost] = useState(50000);
  const monthly = events * (missPct / 100) * cost;
  return (
    <section className="leak card fade-in" aria-label="What a wrong headcount costs">
      <div className="leak-copy">
        <p className="eyebrow">The cost of a guess</p>
        <h2>One event in three goes out with the wrong count.</h2>
        <p className="muted">Each time, the caterer over-orders. Slide the figures to your own agency; they start at the numbers in the Basil &amp; Brass brief.</p>
      </div>
      <div className="leak-body">
        <div className="leak-fields">
          <label>Events a month <b>{events}</b>
            <input type="range" min={1} max={40} value={events} onChange={(e) => setEvents(Number(e.target.value))} />
          </label>
          <label>Counts that come out wrong <b>{missPct}%</b>
            <input type="range" min={0} max={100} value={missPct} onChange={(e) => setMissPct(Number(e.target.value))} />
          </label>
          <label>Over-order per miss <b>{inr(cost)}</b>
            <input type="range" min={10000} max={100000} step={5000} value={cost} onChange={(e) => setCost(Number(e.target.value))} />
          </label>
        </div>
        <div className="leak-out" aria-live="polite">
          <span className="num">{inr(monthly)}</span>
          <span className="small muted">a month, or {inr(monthly * 12)} a year, spent on food nobody ate.</span>
        </div>
      </div>
    </section>
  );
}
