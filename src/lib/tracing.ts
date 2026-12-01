// Langfuse tracing over OpenTelemetry (OTLP/HTTP JSON). Langfuse Cloud shut down its v3
// ingestion API on 2026-11-16; traces now go to POST /api/public/otel/v1/traces.
// Never blocks guests: failures are dropped and counted (PRD 5, lane "Langfuse unavailable").
import crypto from "node:crypto";
import { config, hasLangfuse } from "./config";

export const tracingStats = { sent: 0, dropped: 0, lastError: null as string | null };

export interface TraceInput {
  name: string; // "parse_reply" | "tick" | ...
  input?: unknown;
  output?: unknown;
  metadata?: Record<string, unknown>;
  model?: string;
  usage?: { input: number; output: number };
  latencyMs?: number;
}

type OtlpValue = { stringValue: string } | { intValue: string } | { boolValue: boolean } | { doubleValue: number };
const attr = (key: string, v: unknown): { key: string; value: OtlpValue } | null => {
  if (v === undefined || v === null) return null;
  if (typeof v === "boolean") return { key, value: { boolValue: v } };
  if (typeof v === "number") return Number.isInteger(v) ? { key, value: { intValue: String(v) } } : { key, value: { doubleValue: v } };
  return { key, value: { stringValue: typeof v === "string" ? v : JSON.stringify(v) } };
};
const nanos = (ms: number) => (BigInt(Math.round(ms)) * 1_000_000n).toString();

/** Builds the OTLP JSON body for one trace with a single observation (exported for tests). */
export function buildOtlpPayload(t: TraceInput, traceId: string, spanId: string, endMs: number) {
  const startMs = endMs - (t.latencyMs ?? 0);
  const isGeneration = !!t.model;
  const attributes = [
    attr("langfuse.trace.name", t.name),
    attr("langfuse.trace.input", t.input),
    attr("langfuse.trace.output", t.output),
    attr("langfuse.observation.type", isGeneration ? "generation" : "span"),
    attr("langfuse.observation.input", t.input),
    attr("langfuse.observation.output", t.output),
    attr("langfuse.environment", config.appEnv),
    attr("gen_ai.request.model", t.model),
    attr("gen_ai.response.model", t.model),
    attr("gen_ai.usage.input_tokens", t.usage?.input),
    attr("gen_ai.usage.output_tokens", t.usage?.output),
    ...Object.entries(t.metadata ?? {}).map(([k, v]) => attr(`langfuse.observation.metadata.${k}`, v)),
    ...Object.entries(t.metadata ?? {}).map(([k, v]) => attr(`langfuse.trace.metadata.${k}`, v)),
  ].filter(Boolean);
  return {
    resourceSpans: [
      {
        resource: { attributes: [attr("service.name", "basil-brass-rsvp-concierge")] },
        scopeSpans: [
          {
            scope: { name: "basil-brass", version: "1" },
            spans: [
              {
                traceId,
                spanId,
                name: t.name,
                kind: 1,
                startTimeUnixNano: nanos(startMs),
                endTimeUnixNano: nanos(endMs),
                attributes,
                status: { code: 1 },
              },
            ],
          },
        ],
      },
    ],
  };
}

/** Sends one trace. Returns the trace id, or null if tracing is off or the send failed. */
export async function trace(t: TraceInput): Promise<string | null> {
  if (!hasLangfuse()) return null;
  const traceId = crypto.randomBytes(16).toString("hex");
  const spanId = crypto.randomBytes(8).toString("hex");
  const auth = Buffer.from(`${config.langfusePublicKey}:${config.langfuseSecretKey}`).toString("base64");
  try {
    const res = await fetch(`${config.langfuseHost.replace(/\/$/, "")}/api/public/otel/v1/traces`, {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
      body: JSON.stringify(buildOtlpPayload(t, traceId, spanId, Date.now())),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) throw new Error(`langfuse ${res.status}`);
    tracingStats.sent++;
    return traceId;
  } catch (e) {
    tracingStats.dropped++;
    tracingStats.lastError = (e as Error).message;
    return null;
  }
}
