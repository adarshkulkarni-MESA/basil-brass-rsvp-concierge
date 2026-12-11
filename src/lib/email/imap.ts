// Reads guest replies from the sending Gmail inbox over IMAP (same app password as sending).
// This is the inbound path when no verified domain exists for Resend's webhook. It only looks at
// [EV-xx] threads, treats a message as a reply only if it answers one of our letters, and hands
// it to the same recordInbound -> matchReply -> parse -> decide path as every other reply.
import { ImapFlow } from "imapflow";
import { simpleParser, type ParsedMail } from "mailparser";
import { config, hasSmtp } from "../config";
import { processInbound, recordInbound } from "../engine/inbound";
import { clock, iso } from "../engine/util";
import { getStore, type Store } from "../store";

export interface PollResult {
  skipped?: string;
  scanned: number;
  recorded: number;
  processed: number;
  error?: string;
}

const MAX_PER_POLL = 40;
const POLL_MIN_GAP_MS = 20_000;
const POLL_BUDGET_MS = 25_000;

/** A message is a reply to us if it names a parent message, or is a "Re:" on an [EV-xx] thread. */
export function isReplyCandidate(subject: string, inReplyTo: string | null | undefined, references: string[] | string | null | undefined): boolean {
  if (!/\[[A-Za-z0-9-]+\]/.test(subject)) return false;
  const hasParent = !!(inReplyTo && inReplyTo.trim()) || (Array.isArray(references) ? references.length > 0 : !!references);
  return hasParent || /^\s*(re|aw|sv)\s*:/i.test(subject);
}

export interface GmailInbound {
  providerId: string;
  from: string;
  subject: string;
  inReplyTo: string | null;
  body: string;
  receivedAtIso: string;
}

export function toInbound(p: ParsedMail, internalDate?: Date): GmailInbound | null {
  const from = p.from?.value?.[0]?.address?.toLowerCase();
  const id = p.messageId;
  if (!from || !id) return null;
  const refs = Array.isArray(p.references) ? p.references : p.references ? [p.references] : [];
  const text = (p.text ?? "").trim() || htmlToText(typeof p.html === "string" ? p.html : "");
  return {
    providerId: `gmail:${id}`,
    from,
    subject: p.subject ?? "",
    // Prefer the direct parent; fall back to the last reference.
    inReplyTo: p.inReplyTo ?? refs[refs.length - 1] ?? null,
    body: text.slice(0, 20_000),
    receivedAtIso: iso((internalDate ?? p.date ?? new Date(clock.now())).getTime()),
  };
}

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

export async function pollGmailReplies(store: Store = getStore(), now = clock.now()): Promise<PollResult> {
  const empty = { scanned: 0, recorded: 0, processed: 0 };
  if (!hasSmtp()) return { ...empty, skipped: "gmail not configured" };

  const active = await store.listEvents({ status: ["running", "closing"], mode: "live" });
  if (!active.length) return { ...empty, skipped: "no running events" };

  const last = await store.getSetting<{ at: string }>("last_imap_poll");
  if (last && now - Date.parse(last.at) < POLL_MIN_GAP_MS) return { ...empty, skipped: "polled moments ago" };
  await store.setSetting("last_imap_poll", { at: iso(now) });

  const earliest = Math.min(...active.map((e) => Date.parse(e.t0 ?? e.created_at)));
  const since = new Date(earliest - 3_600_000);
  const known = new Set(
    (await store.listMessages({ direction: "in", limit: 1000 })).map((m) => m.provider_message_id).filter((x): x is string => !!x),
  );

  const result: PollResult = { ...empty };
  const client = new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: { user: config.smtpUser!, pass: config.smtpPass! },
    logger: false,
    socketTimeout: 20_000,
  });
  client.on("error", () => undefined); // surfaced through the awaited calls below
  const deadline = Date.now() + POLL_BUDGET_MS;

  try {
    await client.connect();
    const lock = await client.getMailboxLock("INBOX");
    try {
      const uids = (await client.search({ since, subject: "[EV-" }, { uid: true })) || [];
      const recent = uids.slice(-200);
      for (const uid of recent) {
        if (Date.now() > deadline || result.recorded >= MAX_PER_POLL) break;
        const head = await client.fetchOne(String(uid), { envelope: true, headers: ["in-reply-to", "references", "message-id"] }, { uid: true });
        if (!head) continue;
        result.scanned++;
        const hdr = head.headers ? head.headers.toString("utf8") : "";
        const inReplyTo = hdr.match(/^in-reply-to:\s*(.+)$/im)?.[1]?.trim() ?? null;
        const refs = hdr.match(/^references:\s*([\s\S]*?)(?:\r?\n(?!\s)|$)/im)?.[1]?.trim() ?? null;
        const mid = hdr.match(/^message-id:\s*(.+)$/im)?.[1]?.trim();
        if (!mid || known.has(`gmail:${mid}`)) continue;
        if (!isReplyCandidate(head.envelope?.subject ?? "", inReplyTo, refs)) continue;

        const full = await client.fetchOne(String(uid), { source: true, internalDate: true }, { uid: true });
        if (!full || !full.source) continue;
        const inbound = toInbound(await simpleParser(full.source), full.internalDate ? new Date(full.internalDate) : undefined);
        if (!inbound) continue;
        const { inserted, row } = await recordInbound(inbound, store);
        known.add(inbound.providerId);
        if (inserted) {
          result.recorded++;
          try {
            await processInbound(row.id, store);
            result.processed++;
          } catch (e) {
            console.error("[imap] processing failed; the tick will retry", (e as Error).message);
          }
        }
      }
    } finally {
      lock.release();
    }
    await client.logout().catch(() => undefined);
  } catch (e) {
    result.error = (e as Error).message.slice(0, 200);
    try {
      client.close();
    } catch {
      /* already closed */
    }
  }
  await store.setSetting("last_imap_poll", { at: iso(clock.now()), scanned: result.scanned, recorded: result.recorded, error: result.error ?? null });
  return result;
}
