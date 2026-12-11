"use client";
import { useEffect } from "react";

/** Pings the server once a minute while the tab is visible, which keeps timed emails on schedule. */
export function Heartbeat() {
  useEffect(() => {
    const ping = () => {
      if (document.visibilityState === "visible") fetch("/api/heartbeat", { cache: "no-store" }).catch(() => undefined);
    };
    ping();
    const t = setInterval(ping, 60_000);
    return () => clearInterval(t);
  }, []);
  return null;
}
