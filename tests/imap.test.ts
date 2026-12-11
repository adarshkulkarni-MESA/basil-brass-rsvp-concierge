import { simpleParser } from "mailparser";
import { describe, expect, it } from "vitest";
import { isReplyCandidate, toInbound } from "@/lib/email/imap";

describe("Gmail reply reader", () => {
  it("only treats answers to our letters as replies", () => {
    expect(isReplyCandidate("Re: [EV-01] You're invited", null, null)).toBe(true);
    expect(isReplyCandidate("[EV-01] Final headcount", null, null)).toBe(false); // our own host mail
    expect(isReplyCandidate("[EV-01] You're invited", "<a@b>", null)).toBe(true);
    expect(isReplyCandidate("Fwd: lunch", "<a@b>", null)).toBe(false); // no [EV-xx]
    expect(isReplyCandidate("[EV-01] x", null, ["<p@q>"])).toBe(true);
  });

  it("turns a raw email into an inbound reply, keeping the thread", async () => {
    const raw = [
      "From: Ravi Shah <Ravi@Example.com>",
      "To: concierge@example.com",
      "Subject: Re: [EV-01] You're invited: Annual Dinner",
      "Message-ID: <reply-1@example.com>",
      "In-Reply-To: <orig-1@pg27.mesaschool.co>",
      "Date: Fri, 11 Dec 2026 11:00:00 +0000",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Yes, I will bring my wife.",
      "",
      "On Fri, 11 Dec 2026 at 10:00, Basil & Brass wrote:",
      "> You are warmly invited",
    ].join("\r\n");
    const i = toInbound(await simpleParser(raw), new Date("2026-12-11T11:00:05Z"))!;
    expect(i.providerId).toBe("gmail:<reply-1@example.com>");
    expect(i.from).toBe("ravi@example.com");
    expect(i.inReplyTo).toBe("<orig-1@pg27.mesaschool.co>");
    expect(i.body).toContain("Yes, I will bring my wife.");
    expect(i.receivedAtIso.startsWith("2026-12-11T11:00:05")).toBe(true);
  });

  it("rejects a message with no sender or id", async () => {
    expect(toInbound(await simpleParser("Subject: x\r\n\r\nhi"))).toBeNull();
  });
});
