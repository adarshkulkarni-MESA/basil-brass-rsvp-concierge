// Central place for environment variables. Keys are read here only and never logged.

function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

export const config = {
  appEnv: (env("APP_ENV") ?? "test") as "test" | "live",

  /** Neon Postgres connection string (pooled). Unset = in-memory store (local dev and tests). */
  databaseUrl: env("DATABASE_URL"),

  resendApiKey: env("RESEND_API_KEY"),
  resendWebhookSecret: env("RESEND_WEBHOOK_SECRET"),
  emailFrom: env("EMAIL_FROM"),
  /** Where guest replies go (e.g. rsvp@<id>.resend.app without a custom domain). */
  emailReplyTo: env("EMAIL_REPLY_TO"),
  /** Gmail (or any SMTP) sender: delivers to any address, unlike Resend's onboarding sender. */
  smtpUser: env("SMTP_USER"),
  smtpPass: env("SMTP_PASS"),
  smtpHost: env("SMTP_HOST") ?? "smtp.gmail.com",
  smtpPort: Number(env("SMTP_PORT") ?? "465"),

  // Cloudflare AI Gateway (replaces Portkey): logging, caching, retries in front of the model.
  cfAigAccountId: env("CF_AIG_ACCOUNT_ID"),
  cfAigGatewayId: env("CF_AIG_GATEWAY_ID"),
  /** Only needed if the gateway has "Authenticated Gateway" turned on. */
  cfAigToken: env("CF_AIG_TOKEN"),
  anthropicApiKey: env("ANTHROPIC_API_KEY"),
  geminiApiKey: env("GEMINI_API_KEY"),

  langfusePublicKey: env("LANGFUSE_PUBLIC_KEY"),
  langfuseSecretKey: env("LANGFUSE_SECRET_KEY"),
  langfuseHost: env("LANGFUSE_HOST") ?? "https://cloud.langfuse.com",

  cronSecret: env("CRON_SECRET"),
  dailyLlmBudgetInr: Number(env("DAILY_LLM_BUDGET_INR") ?? "200"),
  ownerEmails: (env("OWNER_EMAILS") ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
};

export const hasDatabase = () => !!config.databaseUrl;

/**
 * Resend's shared sender (onboarding@resend.dev) only delivers to the email on the Resend
 * account until a domain is verified. Returns that address when we are in that test mode.
 * Pure on its arguments so it can be unit-tested.
 */
export function emailSandboxFor(from: string | undefined, accountEmail: string | undefined, smtp: boolean): { allowedTo: string } | null {
  if (smtp) return null;
  if (!/@resend\.dev\b/i.test(from ?? "")) return null;
  return accountEmail ? { allowedTo: accountEmail.trim().toLowerCase() } : null;
}
export const emailSandbox = () =>
  emailSandboxFor(config.emailFrom, env("RESEND_ACCOUNT_EMAIL") ?? config.ownerEmails[0], hasSmtp());
export const hasSmtp = () => !!(config.smtpUser && config.smtpPass);
/** True when live email can go out (SMTP preferred, else Resend). */
export const hasResend = () => hasSmtp() || !!(config.resendApiKey && config.emailFrom);
export const hasModel = () =>
  !!(config.anthropicApiKey || config.geminiApiKey);
export const hasGateway = () => !!(config.cfAigAccountId && config.cfAigGatewayId);

/** Base URL for a provider through Cloudflare AI Gateway, or null to call the provider directly. */
export function gatewayBase(provider: "anthropic" | "google-ai-studio"): string | null {
  if (!hasGateway()) return null;
  return `https://gateway.ai.cloudflare.com/v1/${config.cfAigAccountId}/${config.cfAigGatewayId}/${provider}`;
}

/** Headers that ask the gateway to retry transient failures and that authenticate to it. */
export function gatewayHeaders(): Record<string, string> {
  if (!hasGateway()) return {};
  return {
    "cf-aig-max-attempts": "3",
    "cf-aig-retry-delay": "1000",
    "cf-aig-backoff": "exponential",
    ...(config.cfAigToken ? { "cf-aig-authorization": `Bearer ${config.cfAigToken}` } : {}),
  };
}
export const hasLangfuse = () => !!(config.langfusePublicKey && config.langfuseSecretKey);

/** Hard caps (PRD 11 Q4). */
export const CAPS = {
  maxReminders: 2,
  maxClarifications: 1,
  // PRD worst case is 2 parses (reply + clarification); one more is allowed so an accepted
  // guest can change their answer before close (R11). Beyond that, replies are flagged.
  maxParsesPerGuest: 3,
  emailCeiling: (guests: number) => 5 * guests + 10,
  sendTries: 4,
  sendsPerSecond: 8,
  stalledTickMs: 3 * 60_000,
  reportGraceMs: 2 * 60_000,
  inboundBodyRetentionDays: 30,
  demoRetentionHours: 24,
};

export const PARSER_MODEL = "claude-haiku-5-5";
// Google retires Gemini model ids for new accounts; override with GEMINI_MODEL when that happens.
export const FALLBACK_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash";
export const PROMPT_VERSION = "parse-v1";
