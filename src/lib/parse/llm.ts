// parse_reply(text): the system's one AI step (PRD 7.2, tool table 8.1).
// Route: Claude (if a key is set), then Gemini as fallback -> else rule-based parser (demo
// banner). When Cloudflare AI Gateway is configured, both providers are called through it
// (logging, caching, retries); the daily budget cap is enforced in code (engine/inbound.ts).
// Input sent: stripped reply text + event name only. No names, emails, VIP flags.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { config, FALLBACK_MODEL, gatewayBase, gatewayHeaders, PARSER_MODEL, PROMPT_VERSION } from "../config";
import { trace } from "../tracing";
import type { ParsedReply } from "../types";
import { ruleParse } from "./ruleParser";
import { checkModelOutput, ModelOutputSchema, SYSTEM_PROMPT, UNCLEAR, userPrompt, type ModelOutput } from "./schema";

// Approximate rates, re-check at setup. USD per 1M tokens; INR conversion below.
const USD_INR = 85;
const RATES: Record<string, { in: number; out: number }> = {
  [PARSER_MODEL]: { in: 0.1, out: 0.5 },
  [FALLBACK_MODEL]: { in: 0.3, out: 2.5 },
  rules: { in: 0, out: 0 },
};

export type ParserRoute = "anthropic" | "gemini" | "rules";

export function parserRoute(): ParserRoute {
  if (config.anthropicApiKey) return "anthropic";
  if (config.geminiApiKey) return "gemini";
  return "rules";
}

export interface ParseOutcome {
  status: "parsed" | "invalid_after_retry" | "provider_error";
  parsed: ParsedReply;
  model: string;
  latencyMs: number;
  costInr: number;
  usage: { input: number; output: number };
  traceId: string | null;
  promptVersion: string;
  error?: string;
}

class TransientModelError extends Error {}

let anthropicClient: Anthropic | null = null;
function claude(): Anthropic {
  if (anthropicClient) return anthropicClient;
  const base = gatewayBase("anthropic");
  anthropicClient = new Anthropic({
    apiKey: config.anthropicApiKey,
    ...(base ? { baseURL: base, defaultHeaders: gatewayHeaders() } : {}),
    maxRetries: base ? 0 : 2, // the gateway retries when it is in front
    timeout: 20_000,
  });
  return anthropicClient;
}

async function callClaude(eventName: string, text: string) {
  try {
    const res = await claude().messages.parse({
      model: PARSER_MODEL,
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userPrompt(eventName, text) }],
      output_config: { effort: "low", format: zodOutputFormat(ModelOutputSchema) },
    });
    if (res.stop_reason === "refusal") return { out: null, usage: res.usage, model: PARSER_MODEL };
    return {
      out: (res.parsed_output ?? null) as ModelOutput | null,
      usage: res.usage,
      model: res.model || PARSER_MODEL,
    };
  } catch (e) {
    if (
      e instanceof Anthropic.RateLimitError ||
      e instanceof Anthropic.InternalServerError ||
      e instanceof Anthropic.APIConnectionError
    )
      throw new TransientModelError((e as Error).message);
    if (e instanceof Anthropic.APIError) throw new TransientModelError(`${e.status}: ${e.message}`);
    // Zod/JSON parse failure of model output -> treat as an invalid response, not an outage.
    return { out: null, usage: { input_tokens: 0, output_tokens: 0 }, model: PARSER_MODEL };
  }
}

const GEMINI_SCHEMA = {
  type: "OBJECT",
  properties: {
    opt_out: { type: "STRING", enum: ["yes", "no"] },
    attendance: { type: "STRING", enum: ["yes", "no", "unclear"] },
    plus_ones: { type: "INTEGER", nullable: true },
    dietary: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          who: { type: "STRING", enum: ["guest", "plus_one"] },
          category: { type: "STRING", enum: ["vegetarian", "vegan", "jain", "gluten_free", "nut_allergy", "other"] },
          detail: { type: "STRING" },
        },
        required: ["who", "category", "detail"],
      },
    },
    evidence: {
      type: "OBJECT",
      properties: {
        attendance: { type: "STRING" },
        plus_ones: { type: "STRING" },
        dietary: { type: "STRING" },
        opt_out: { type: "STRING" },
      },
      required: ["attendance", "plus_ones", "dietary", "opt_out"],
    },
    confidence: { type: "STRING", enum: ["high", "low"] },
  },
  required: ["opt_out", "attendance", "plus_ones", "dietary", "evidence", "confidence"],
};

async function callGemini(eventName: string, text: string) {
  let res: Response;
  try {
    res = await fetch(
      `${gatewayBase("google-ai-studio") ?? "https://generativelanguage.googleapis.com"}/v1beta/models/${FALLBACK_MODEL}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": config.geminiApiKey!, ...gatewayHeaders() },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: "user", parts: [{ text: userPrompt(eventName, text) }] }],
          // Low thinking: same answers on the eval replies at about half the latency.
          generationConfig: { responseMimeType: "application/json", responseSchema: GEMINI_SCHEMA, thinkingConfig: { thinkingLevel: "low" } },
        }),
        signal: AbortSignal.timeout(20_000),
      },
    );
  } catch (e) {
    throw new TransientModelError(`gemini network: ${(e as Error).message}`);
  }
  if (res.status === 429 || res.status >= 500) throw new TransientModelError(`gemini ${res.status}`);
  if (!res.ok) throw new TransientModelError(`gemini ${res.status}`);
  const j = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };
  const raw = j.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  let out: ModelOutput | null = null;
  try {
    const r = ModelOutputSchema.safeParse(JSON.parse(raw));
    out = r.success ? r.data : null;
  } catch {
    out = null;
  }
  return {
    out,
    usage: { input_tokens: j.usageMetadata?.promptTokenCount ?? 0, output_tokens: j.usageMetadata?.candidatesTokenCount ?? 0 },
    model: FALLBACK_MODEL,
  };
}

type Call = (eventName: string, text: string) => Promise<{
  out: ModelOutput | null;
  usage: { input_tokens: number; output_tokens: number };
  model: string;
}>;

function callChain(): Call[] {
  switch (parserRoute()) {
    case "anthropic":
      return config.geminiApiKey ? [callClaude, callGemini] : [callClaude];
    case "gemini":
      return [callGemini];
    case "rules":
      return [async (_e, text) => ({ out: ruleParse(text), usage: { input_tokens: 0, output_tokens: 0 }, model: "rules" })];
  }
}

/** Test hook: replace the model with a scripted function. */
let override: Call | null = null;
export function setParserOverride(fn: Call | null) {
  override = fn;
}

export async function parseReply(eventName: string, strippedText: string, meta: Record<string, unknown> = {}): Promise<ParseOutcome> {
  const started = Date.now();
  const chain = override ? [override] : callChain();
  const usage = { input: 0, output: 0 };
  let costInr = 0;
  let model = "";
  let lastReason = "";

  for (let i = 0; i < chain.length; i++) {
    const call = chain[i];
    try {
      // An invalid response is retried once, then treated as unclear (PRD 7.2).
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await call(eventName, strippedText);
        model = r.model;
        usage.input += r.usage.input_tokens;
        usage.output += r.usage.output_tokens;
        const rate = RATES[r.model] ?? RATES[PARSER_MODEL];
        costInr += ((r.usage.input_tokens * rate.in + r.usage.output_tokens * rate.out) / 1e6) * USD_INR;
        if (!r.out) {
          lastReason = "model returned no valid JSON";
          continue;
        }
        const checked = checkModelOutput(r.out, strippedText);
        if (checked.ok) {
          const latencyMs = Date.now() - started;
          const traceId = await trace({
            name: "parse_reply",
            input: { event: eventName, text: strippedText },
            output: checked.parsed,
            model,
            usage,
            latencyMs,
            metadata: { prompt_version: PROMPT_VERSION, ...meta },
          });
          return { status: "parsed", parsed: checked.parsed, model, latencyMs, costInr, usage, traceId, promptVersion: PROMPT_VERSION };
        }
        lastReason = checked.reason;
      }
      // Two invalid responses from a working provider: permanent -> unclear + flag.
      const latencyMs = Date.now() - started;
      const traceId = await trace({
        name: "parse_reply",
        input: { event: eventName, text: strippedText },
        output: { invalid: lastReason },
        model,
        usage,
        latencyMs,
        metadata: { prompt_version: PROMPT_VERSION, ...meta },
      });
      return { status: "invalid_after_retry", parsed: UNCLEAR, model, latencyMs, costInr, usage, traceId, promptVersion: PROMPT_VERSION, error: lastReason };
    } catch (e) {
      lastReason = (e as Error).message;
      if (i < chain.length - 1) continue; // fall back to the next provider
    }
  }
  return {
    status: "provider_error",
    parsed: UNCLEAR,
    model: model || "none",
    latencyMs: Date.now() - started,
    costInr,
    usage,
    traceId: null,
    promptVersion: PROMPT_VERSION,
    error: lastReason,
  };
}
