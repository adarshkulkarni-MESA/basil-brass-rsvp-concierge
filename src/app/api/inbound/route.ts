// POST (Resend webhook): verify signature, dedupe on provider id, store, return 200 fast.
// Body fetch, match, parse and decide run after the response, idempotently; anything that
// fails is retried by the next tick.
import { after } from "next/server";
import { parseWebhookPayload, verifyResendSignature } from "@/lib/email/inbound";
import { processInbound, recordInbound } from "@/lib/engine/inbound";
import { route } from "@/lib/http";

export const runtime = "nodejs";

export const POST = route(async (req) => {
  const raw = await req.text();
  if (!verifyResendSignature(raw, req.headers)) return Response.json({ error: "invalid signature" }, { status: 401 });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400 });
  }
  const meta = parseWebhookPayload(json);
  if (!meta) return { ok: true, ignored: true }; // not an email.received event
  const { inserted, row } = await recordInbound(meta);
  if (inserted) after(() => processInbound(row.id).catch((e) => console.error("[inbound] processing failed; tick will retry", e)));
  return { ok: true, duplicate: !inserted };
});
