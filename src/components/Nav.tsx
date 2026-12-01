"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/events", label: "Events" },
  { href: "/health", label: "Health", hideSm: true },
  { href: "/rules", label: "Rules", hideSm: true },
];

export function Nav() {
  const path = usePathname() ?? "/";
  return (
    <header className="nav">
      <div className="nav-inner">
        <Link href="/" className="brand" aria-label="Basil and Brass Concierge, home">
          <span className="monogram" aria-hidden="true">B&amp;B</span>
          <span>
            Basil &amp; Brass <small>Concierge</small>
          </span>
        </Link>
        <nav className="nav-links" aria-label="Main">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={l.hideSm ? "hide-sm" : undefined} aria-current={(l.href === "/" ? path === "/" : path.startsWith(l.href)) ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
          <Link href="/demo" className="hide-sm" aria-current={path.startsWith("/demo") ? "page" : undefined}>
            Demo
          </Link>
          <Link href="/events/new" className="cta" aria-current={path.startsWith("/events/new") ? "page" : undefined}>
            Upload guest list
          </Link>
        </nav>
      </div>
    </header>
  );
}
