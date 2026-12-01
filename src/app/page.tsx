import Link from "next/link";
import { HeroCarousel } from "@/components/HeroCarousel";
import { HeroTable } from "@/components/HeroTable";
import { LeakCalculator } from "@/components/LeakCalculator";
import { Photo } from "@/components/Photo";
import { Spotlight } from "@/components/Spotlight";
import { UploadFlow } from "@/components/UploadFlow";
import { PHOTOS } from "@/lib/client/images";

const STEPS = [
  { title: "Share the guest list", body: "Drop in the Basil & Brass Excel template. Every line is checked before a single letter goes out.", photo: PHOTOS.candleTable },
  { title: "We write to every guest", body: "One gracious invitation, up to two gentle reminders, and one polite follow-up when a reply isn't clear.", photo: PHOTOS.candelabra },
  { title: "Receive the function sheet", body: "At the close: confirmed covers, kitchen notes, and anything that needs your judgement.", photo: PHOTOS.plated },
];

const PROMISES = [
  { title: "Never over capacity", body: "Plus-ones take seats too. VIPs are seated first, the rest in the order they replied, and anyone who doesn't fit is told plainly they're on the waitlist." },
  { title: "Never a nag", body: "A guest who declines, or asks to be left alone, is never written to again. Silence earns two reminders, and no more." },
  { title: "Never a guess", body: "A “maybe” gets one clarifying letter. If it is still unclear, the guest is counted as not attending. The count is only ever what guests said." },
  { title: "Never the caterer", body: "We write to guests and to you, and only you. The final headcount goes to the host, who decides what the kitchen hears." },
];

export default function Welcome() {
  return (
    <main className="page">
      <Spotlight className="welcome-hero">
        <div className="fade-in">
          <p className="eyebrow">Basil &amp; Brass Events · Pune</p>
          <h1>
            Every seat, <em>accounted for.</em>
          </h1>
          <p className="lead">Hand us your guest list. We read every reply, in English, Hindi or Hinglish, and within two hours you hold a final count your kitchen can trust.</p>
          <div className="row wrap">
            <a href="#start" className="btn btn-primary">Upload your guest list <span className="arrow" aria-hidden="true">↓</span></a>
            <Link href="/demo" className="btn btn-secondary">Try the demo</Link>
          </div>
        </div>
        <HeroTable />
      </Spotlight>

      <section id="start" className="start" aria-label="Start an event">
        <UploadFlow id="upload" compact />
      </section>

      <LeakCalculator />

      <section className="promise" aria-label="What we promise">
        <p className="eyebrow">Four things we will never do</p>
        <div className="promise-grid">
          {PROMISES.map((p, i) => (
            <div key={p.title} className="promise-item fade-in" style={{ animationDelay: `${0.06 * i}s` }}>
              <span className="no">No. {i + 1}</span>
              <h3>{p.title}</h3>
              <p>{p.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="arches" aria-label="How it works">
        {STEPS.map((s, i) => (
          <article key={s.title} className="arch fade-in" style={{ animationDelay: `${0.1 * i}s` }}>
            <div className="arch-frame">
              <div className="arch-photo"><Photo photo={s.photo} /></div>
              <span className="arch-no" aria-hidden="true">{i + 1}</span>
            </div>
            <h3>{s.title}</h3>
            <p>{s.body}</p>
          </article>
        ))}
      </section>

      <HeroCarousel>
        <p className="eyebrow">Basil &amp; Brass Concierge</p>
        <h2>A dinner for forty, or a <em>hundred and twenty.</em></h2>
        <p className="lead">About fifteen events a month, and nobody on the team chasing a single guest.</p>
        <div className="row wrap">
          <Link href="/demo" className="btn btn-primary">Watch it work <span className="arrow" aria-hidden="true">→</span></Link>
          <Link href="/rules" className="btn btn-secondary">The house rules</Link>
        </div>
      </HeroCarousel>
    </main>
  );
}
