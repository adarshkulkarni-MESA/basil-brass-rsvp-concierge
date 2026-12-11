import type { Metadata, Viewport } from "next";
import { Fraunces, Inter } from "next/font/google";
import type { ReactNode } from "react";
import { Heartbeat } from "@/components/Heartbeat";
import { Nav } from "@/components/Nav";
import "./globals.css";

const sans = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const display = Fraunces({ subsets: ["latin"], variable: "--font-display", style: ["normal", "italic"], axes: ["opsz"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Basil & Brass Concierge", template: "%s · Basil & Brass" },
  description: "Every seat, accounted for. Guest replies read, reminders sent, and a final function sheet within two hours.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4efe4" },
    { media: "(prefers-color-scheme: dark)", color: "#0b120e" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable}`}>
      <body>
        <Heartbeat />
        <Nav />
        {children}
        <footer className="footer">
          <span>Basil &amp; Brass Events · Pune · Every seat, accounted for. Built by Adarsh Kulkarni, MESA.</span>
          <span>
            <a href="/events">Events</a> · <a href="/health">Health</a> · <a href="/rules">House rules</a> · <a href="/demo">Demo</a>
          </span>
        </footer>
      </body>
    </html>
  );
}
