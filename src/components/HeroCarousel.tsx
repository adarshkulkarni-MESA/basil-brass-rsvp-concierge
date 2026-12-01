"use client";
import { useEffect, useRef, useState } from "react";
import { greeting, heroSequence, type Photo as PhotoT } from "@/lib/client/images";
import { Photo } from "./Photo";

const SLIDE_MS = 7000;
const ZOOM_FROM = 1.02;
const ZOOM_TO = 1.1;

/**
 * Welcome hero (PRD 10.3): a photo set for the visitor's time of day, crossfading slowly with
 * a gentle zoom. The zoom is stepped per frame from JS (not a compositor animation), which
 * renders reliably in embedded browsers too. Still for prefers-reduced-motion.
 */
export function HeroCarousel({ children }: { children: React.ReactNode }) {
  const [slides, setSlides] = useState<PhotoT[] | null>(null);
  const [hello, setHello] = useState("");
  const [i, setI] = useState(0);
  const wrap = useRef<HTMLElement>(null);

  useEffect(() => {
    const h = new Date().getHours();
    setSlides(heroSequence(h));
    setHello(greeting(h));
  }, []);

  useEffect(() => {
    if (!slides || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let start = performance.now();
    let current = 0;
    const step = (t: number) => {
      const elapsed = t - start;
      if (elapsed >= SLIDE_MS) {
        current = (current + 1) % slides.length;
        start = t;
        setI(current);
      }
      const k = Math.min(1, (t - start) / (SLIDE_MS + 1600));
      const imgs = wrap.current?.querySelectorAll<HTMLElement>(".hero-slide .hero-img");
      imgs?.forEach((img, n) => {
        const scale = n === current ? ZOOM_FROM + (ZOOM_TO - ZOOM_FROM) * (1 - Math.pow(1 - k, 2)) : ZOOM_FROM;
        img.style.transform = `scale(${scale.toFixed(4)})`;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [slides]);

  const shown = slides ?? [];
  return (
    <section className="hero-photo" aria-label="Welcome" ref={wrap}>
      {shown.map((p, n) => (
        <div key={p.src} className={`hero-slide ${n === i ? "on" : ""}`} aria-hidden={n !== i}>
          <Photo photo={p} className="hero-img" priority={n === 0} sizes="100vw" />
        </div>
      ))}
      <div className="hero-scrim" />
      <div className="hero-copy">
        {hello && <p className="hero-hello fade-in">{hello}</p>}
        {children}
      </div>
      <div className="hero-dots" aria-hidden="true">
        {shown.map((p, n) => <span key={p.src} className={n === i ? "on" : ""} />)}
      </div>
      {shown[i] && <p className="hero-credit">Photo: {shown[i].credit} · Unsplash</p>}
    </section>
  );
}
