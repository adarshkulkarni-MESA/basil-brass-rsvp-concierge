"use client";
import type { ReactNode } from "react";
import { eventPhoto } from "@/lib/client/images";
import { Photo } from "./Photo";

type Status = "draft" | "running" | "closing" | "closed" | "cancelled";

/**
 * Event photography dressed by state (PRD 10.3): a brass glow that warms as covers fill,
 * and a still, sealed look with a wax-seal badge once replies close.
 */
export function EventBanner({ id, name, status, fill, tall = false, children }: { id: string; name: string; status: Status; fill: number; tall?: boolean; children?: ReactNode }) {
  const photo = eventPhoto(name, id);
  const sealed = status === "closed";
  const glow = status === "running" || status === "closing" ? Math.min(1, Math.max(0, fill)) : 0;
  return (
    <div className={`event-banner ${tall ? "tall" : ""} ${sealed ? "sealed" : ""} ${status === "cancelled" ? "muted-photo" : ""}`} style={{ ["--glow" as string]: glow.toFixed(2) }}>
      <Photo photo={photo} className="event-img" />
      <div className="event-glow" />
      <div className="event-scrim" />
      {sealed && <div className="wax-badge" aria-label="Sealed">B&amp;B</div>}
      {children && <div className="event-banner-copy">{children}</div>}
    </div>
  );
}
