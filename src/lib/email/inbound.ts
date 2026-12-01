// Resend inbound: signature check (Svix scheme), body fetch, address helpers.
// The webhook carries metadata only; the body is fetched with one extra call (PRD 9.1).
// Re-check the Resend receiving docs at setup: field names below are read defensively.
import crypto from "node:crypto";
import { config } from "../config";

/** Verifies svix-id / svix-timestamp / svix-signature headers. */
export function verifyResendSignature(rawBody: string, headers: Headers, secret = config.resendWebhookSecret): boolean {
  if (!secret) return false;
  const id = headers.get("svix-id");
  const ts = headers.get("svix-timestamp");
  const sigHeader = headers.get("svix-signature");
  if (!id || !ts || !sigHeader) return false;
  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 5 * 60) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = crypto.createHmac("sha256", key).update(`${id}.${ts}.${rawBody}`).digest();
  return sigHeader.split(" ").some((part) => {
    const [, sig] = part.split(",");
    if (!sig) return false;
    const got = Buffer.from(sig, "base64");
    return got.length === expected.length && crypto.timingSafeEqual(got, expected);
  });
}

export interface InboundMeta {
  providerId: string; // Resend email id, used for dedupe
  from: string;
  subject: string;
  inReplyTo: string | null;
}

export function parseWebhookPayload(json: unknown): InboundMeta | null {
  const j = json as { type?: string; data?: Record<string, unknown> };
  if (!j || j.type !== "email.received" || !j.data) return null;
  const d = j.data;
  const providerId = String(d.email_id ?? d.id ?? "");
  if (!providerId) return null;
  const headers = (d.headers ?? {}) as Record<string, string>;
  return {
    providerId,
    from: extractAddress(String(d.from ?? "")),
    subject: String(d.subject ?? ""),
    inReplyTo: (d.in_reply_to as string) ?? headers["in-reply-to"] ?? headers["In-Reply-To"] ?? null,
  };
}

export interface InboundBody {
  text: string;
  inReplyTo: string | null;
}

export async function fetchInboundBody(providerId: string): Promise<InboundBody> {
  if (!config.resendApiKey) throw new Error("Email is not configured");
  const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(providerId)}`, {
    headers: { Authorization: `Bearer ${config.resendApiKey}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`resend body fetch ${res.status}`);
  const j = (await res.json()) as Record<string, unknown>;
  const headers = (j.headers ?? {}) as Record<string, string>;
  const text = typeof j.text === "string" && j.text ? j.text : htmlToText(String(j.html ?? ""));
  return {
    text,
    inReplyTo: (j.in_reply_to as string) ?? headers["in-reply-to"] ?? headers["In-Reply-To"] ?? null,
  };
}

export function extractAddress(from: string): string {
  const m = from.match(/<([^>]+)>/);
  return (m ? m[1] : from).trim().toLowerCase();
}

export function eventCodeFromSubject(subject: string): string | null {
  const m = subject.match(/\[([A-Za-z0-9-]+)\]/);
  return m ? m[1] : null;
}

function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}
