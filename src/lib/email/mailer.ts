// Mailers. Gmail SMTP (preferred) or Resend for live events; DemoMailer (in-app outbox) for demo
// events. A code-level guard refuses any real send for a demo event (PRD 10.6, kill criterion 6).
import nodemailer from "nodemailer";
import { config, hasSmtp } from "../config";
import type { EventMode } from "../types";

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  /** Our own RFC Message-ID, so guest replies thread back via In-Reply-To. */
  rfcMessageId: string;
  eventMode: EventMode;
}

export type SendResult =
  | { ok: true; providerId: string | null }
  | { ok: false; kind: "transient" | "permanent"; error: string };

export interface Mailer {
  readonly name: "resend" | "smtp" | "demo" | "fake";
  send(email: OutgoingEmail): Promise<SendResult>;
}

export class DemoModeViolation extends Error {
  constructor() {
    super("Refused: a demo event may never send real email through Resend.");
    this.name = "DemoModeViolation";
  }
}

export class ResendMailer implements Mailer {
  readonly name = "resend" as const;
  /** Count of real provider calls, so tests can prove demo sends none. */
  static calls = 0;

  async send(email: OutgoingEmail): Promise<SendResult> {
    if (email.eventMode !== "live") throw new DemoModeViolation();
    if (!config.resendApiKey || !config.emailFrom)
      return { ok: false, kind: "permanent", error: "Email is not configured" };
    ResendMailer.calls++;
    let res: Response;
    try {
      res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: config.emailFrom,
          to: [email.to],
          subject: email.subject,
          ...(config.emailReplyTo ? { reply_to: config.emailReplyTo } : {}),
          text: email.text,
          headers: { "Message-ID": email.rfcMessageId },
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (e) {
      return { ok: false, kind: "transient", error: `network: ${(e as Error).message}` };
    }
    if (res.ok) {
      const j = (await res.json().catch(() => ({}))) as { id?: string };
      return { ok: true, providerId: j.id ?? null };
    }
    const body = await res.text().catch(() => "");
    const transient = res.status === 429 || res.status >= 500;
    return { ok: false, kind: transient ? "transient" : "permanent", error: `resend ${res.status}: ${body.slice(0, 200)}` };
  }
}

/** Gmail (SMTP) sender: delivers to any guest address. Replies still go to EMAIL_REPLY_TO. */
export class SmtpMailer implements Mailer {
  readonly name = "smtp" as const;
  private transport: ReturnType<typeof nodemailer.createTransport> | null = null;

  private tx() {
    this.transport ??= nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpPort === 465,
      auth: { user: config.smtpUser!, pass: config.smtpPass! },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
    return this.transport;
  }

  async verify(): Promise<void> {
    await this.tx().verify();
  }

  async send(email: OutgoingEmail): Promise<SendResult> {
    if (email.eventMode !== "live") throw new DemoModeViolation();
    if (!hasSmtp()) return { ok: false, kind: "permanent", error: "Email is not configured" };
    ResendMailer.calls++;
    try {
      const info = await this.tx().sendMail({
        from: { name: "Basil & Brass Concierge", address: config.smtpUser! },
        to: email.to,
        subject: email.subject,
        text: email.text,
        messageId: email.rfcMessageId,
        ...(config.emailReplyTo ? { replyTo: config.emailReplyTo } : {}),
      });
      return { ok: true, providerId: info.messageId ?? null };
    } catch (e) {
      const err = e as { responseCode?: number; code?: string; message?: string };
      const rc = err.responseCode ?? 0;
      const permanent = rc >= 500 || err.code === "EAUTH" || err.code === "EENVELOPE";
      return { ok: false, kind: permanent ? "permanent" : "transient", error: `smtp ${rc || err.code || ""}: ${(err.message ?? "").slice(0, 200)}` };
    }
  }
}

/** Demo mailer: the message row itself is the outbox; nothing leaves the app. */
export class DemoMailer implements Mailer {
  readonly name = "demo" as const;
  async send(): Promise<SendResult> {
    return { ok: true, providerId: null };
  }
}

/** Scriptable mailer for tests (fake 429s, bounces). */
export class FakeMailer implements Mailer {
  readonly name = "fake" as const;
  sent: OutgoingEmail[] = [];
  script: SendResult[] = [];
  async send(email: OutgoingEmail): Promise<SendResult> {
    const next = this.script.shift();
    if (next && !next.ok) return next;
    this.sent.push(email);
    return { ok: true, providerId: `fake-${this.sent.length}` };
  }
}

let liveMailerOverride: Mailer | null = null;
/** Tests inject a FakeMailer for live events. */
export function setLiveMailer(m: Mailer | null) {
  liveMailerOverride = m;
}

const demoMailer = new DemoMailer();
const resendMailer = new ResendMailer();
export const smtpMailer = new SmtpMailer();

export function mailerFor(mode: EventMode): Mailer {
  if (mode === "demo") return demoMailer;
  return liveMailerOverride ?? (hasSmtp() ? smtpMailer : resendMailer);
}

export function newRfcMessageId(): string {
  const domain = ((hasSmtp() ? config.smtpUser : config.emailFrom) ?? "rsvp@basilbrass.local").split("@")[1]?.replace(/>.*/, "") ?? "basilbrass.local";
  return `<${crypto.randomUUID()}@${domain}>`;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export let retrySleep: (ms: number) => Promise<void> = sleep;
export function setRetrySleep(fn: (ms: number) => Promise<void>) {
  retrySleep = fn;
}

/** Retry table (PRD 8.3): transient -> backoff 1s, 2s, 4s + jitter, max 4 tries. */
export async function sendWithRetry(
  mailer: Mailer,
  email: OutgoingEmail,
  maxTries = 4,
): Promise<SendResult & { attempts: number }> {
  let last: SendResult = { ok: false, kind: "transient", error: "not attempted" };
  for (let attempt = 1; attempt <= maxTries; attempt++) {
    last = await mailer.send(email);
    if (last.ok || last.kind === "permanent") return { ...last, attempts: attempt };
    if (attempt < maxTries) await retrySleep(1000 * 2 ** (attempt - 1) + Math.random() * 250);
  }
  return { ...last, attempts: maxTries };
}
