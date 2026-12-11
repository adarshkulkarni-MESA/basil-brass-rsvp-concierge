// GET [?deep=1]: service health for checkpoint C2 (database, email, model, gateway, tracing).
// Reports configured/reachable only; never returns key values.
import { config, gatewayBase, hasGateway, hasLangfuse, hasModel, hasResend, hasSmtp, hasDatabase } from "@/lib/config";
import { smtpMailer } from "@/lib/email/mailer";
import { route } from "@/lib/http";
import { parserRoute } from "@/lib/parse/llm";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function probe(url: string, init: RequestInit = {}) {
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(5000) });
    return r.ok ? "ok" : `error ${r.status}`;
  } catch (e) {
    return `unreachable: ${(e as Error).message}`;
  }
}

export const GET = route(async (req) => {
  const deep = new URL(req.url).searchParams.get("deep") === "1";
  const store = getStore();
  const dbOk = await store.ping().catch(() => false);
  const database = { store: store.kind, configured: hasDatabase(), status: dbOk ? "ok" : "error" };
  const email = {
    sender: hasSmtp() ? "gmail-smtp" : "resend",
    configured: hasResend(),
    webhook_secret: !!config.resendWebhookSecret,
    status: !hasResend()
      ? "not configured"
      : deep && hasSmtp()
        ? await smtpMailer.verify().then(() => "ok", (e: Error) => `error: ${e.message.slice(0, 120)}`)
        : deep
        ? await probe("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${config.resendApiKey}` } })
        : "configured",
  };
  const lastPoll = await store.getSetting<{ at: string; scanned?: number; recorded?: number; error?: string | null }>("last_imap_poll").catch(() => null);
  const inbound = hasSmtp()
    ? { mode: "gmail-imap", last_poll: lastPoll?.at ?? null, last_error: lastPoll?.error ?? null, status: lastPoll?.error ? `error: ${lastPoll.error}` : lastPoll ? "ok" : "waiting for a running event" }
    : { mode: config.resendWebhookSecret ? "resend-webhook" : "none", status: config.resendWebhookSecret ? "configured" : "replies cannot be read yet" };
  const model = {
    configured: hasModel(),
    route: parserRoute(),
    anthropic: !!config.anthropicApiKey,
    gemini: !!config.geminiApiKey,
    status: !hasModel()
      ? "rule-based parser (no model key)"
      : deep && config.anthropicApiKey
        ? await probe("https://api.anthropic.com/v1/models", { headers: { "x-api-key": config.anthropicApiKey, "anthropic-version": "2023-06-01" } })
        : "configured",
  };
  const gateway = {
    provider: "cloudflare-ai-gateway",
    configured: hasGateway(),
    authenticated: !!config.cfAigToken,
    status: !hasGateway()
      ? "not configured"
      : deep && config.geminiApiKey
        ? await probe(`${gatewayBase("google-ai-studio")}/v1beta/models?pageSize=1`, { headers: { "x-goog-api-key": config.geminiApiKey, ...(config.cfAigToken ? { "cf-aig-authorization": `Bearer ${config.cfAigToken}` } : {}) } })
        : "configured",
  };
  const tracing = {
    configured: hasLangfuse(),
    status: !hasLangfuse() ? "not configured" : deep ? await probe(`${config.langfuseHost.replace(/\/$/, "")}/api/public/health`) : "configured",
  };
  const lastTick = await store.getSetting<{ at: string }>("last_tick").catch(() => null);
  const scheduler = { cron_secret: !!config.cronSecret, last_tick: lastTick?.at ?? null };
  return Response.json({ ok: dbOk, app_env: config.appEnv, database, email, inbound, model, gateway, tracing, scheduler }, { status: dbOk ? 200 : 503 });
});
