"use client";
import { useEffect, useState } from "react";
import type { Photo as PhotoT } from "@/lib/client/images";

/** Hand-drawn botanical fallback (basil sprigs, brass line work): never a broken image. */
export function Botanical({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Botanical illustration">
      <rect width="400" height="240" fill="var(--card-2)" />
      <circle cx="200" cy="120" r="78" fill="none" stroke="var(--champagne)" strokeWidth="1.2" opacity=".55" />
      <circle cx="200" cy="120" r="70" fill="none" stroke="var(--champagne)" strokeWidth=".6" opacity=".4" />
      <g fill="none" stroke="var(--basil)" strokeWidth="2" strokeLinecap="round" opacity=".85">
        <path d="M200 196 C198 160 196 128 204 70" />
        <path d="M201 150 C180 140 168 124 166 104 C186 108 198 124 201 150Z" fill="var(--basil)" fillOpacity=".12" />
        <path d="M202 128 C222 118 236 100 236 80 C216 86 204 104 202 128Z" fill="var(--basil)" fillOpacity=".12" />
        <path d="M203 100 C190 90 184 76 186 62 C198 68 204 82 203 100Z" fill="var(--basil)" fillOpacity=".12" />
        <path d="M200 176 C222 170 236 156 240 138 C220 140 204 154 200 176Z" fill="var(--basil)" fillOpacity=".12" />
      </g>
    </svg>
  );
}

export function Photo({ photo, className, priority = false, sizes }: { photo: PhotoT; className?: string; priority?: boolean; sizes?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [photo.src]);
  if (failed) return <Botanical className={className} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={className}
      src={photo.src}
      alt={photo.alt}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      sizes={sizes}
      onError={() => setFailed(true)}
    />
  );
}
