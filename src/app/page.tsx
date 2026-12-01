import Link from "next/link";
import { HeroCarousel } from "@/components/HeroCarousel";
import { Photo } from "@/components/Photo";
import { PHOTOS } from "@/lib/client/images";

const STEPS = [
  { title: "Share your guest list", body: "Upload the Basil & Brass Excel template. We check every line before a single letter goes out.", photo: PHOTOS.candleTable },
  { title: "We write to every guest", body: "A gracious invitation, gentle reminders, and one polite follow-up when a reply isn't clear.", photo: PHOTOS.candelabra },
  { title: "Receive your function sheet", body: "At the close: confirmed covers, kitchen notes, and anything that needs your judgement.", photo: PHOTOS.plated },
];

export default function Welcome() {
  return (
    <main className="page">
      <HeroCarousel>
        <p className="eyebrow">Basil &amp; Brass Concierge</p>
        <h1>Every seat, accounted for.</h1>
        <p className="lead">Hand us your guest list. We look after every reply, and within two hours you have a final count your kitchen can trust.</p>
        <div className="row wrap">
          <Link href="/events/new" className="btn btn-primary">Plan an event</Link>
          <Link href="/demo" className="btn btn-secondary">Try the demo</Link>
        </div>
      </HeroCarousel>

      <section className="grid grid-3" aria-label="How it works">
        {STEPS.map((s, i) => (
          <div key={s.title} className="card fade-in" style={{ animationDelay: `${0.08 * (i + 1)}s` }}>
            <div className="step-photo"><Photo photo={s.photo} /></div>
            <p className="eyebrow">Step {i + 1}</p>
            <h2 className="h3">{s.title}</h2>
            <p className="muted" style={{ margin: 0, fontSize: 15 }}>{s.body}</p>
          </div>
        ))}
      </section>

      <section className="card flat" style={{ marginTop: 24, textAlign: "center" }}>
        <p className="muted" style={{ margin: 0, fontSize: 15 }}>
          Your host reviews the final count before it reaches the caterer. We never contact the caterer, and we never write to a guest who has declined.
        </p>
      </section>
    </main>
  );
}
