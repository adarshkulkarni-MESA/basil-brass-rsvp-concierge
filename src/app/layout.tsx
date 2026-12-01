import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";
import { Nav } from "@/components/Nav";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Basil & Brass Concierge", template: "%s · Basil & Brass" },
  description: "Every seat, accounted for. Guest replies read, reminders sent, and a final function sheet within two hours.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafaf8" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body>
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
