import { describe, expect, it } from "vitest";
import { buildOtlpPayload, trace } from "@/lib/tracing";

describe("Langfuse OpenTelemetry payload", () => {
  it("maps a parse into an OTLP generation span with model, usage and I/O", () => {
    const p = buildOtlpPayload(
      { name: "parse_reply", input: { text: "Yes!" }, output: { attendance: "yes" }, model: "gemini-3.8-flash", usage: { input: 10, output: 5 }, latencyMs: 1000, metadata: { prompt_version: "parse-v1" } },
      "a".repeat(32),
      "b".repeat(16),
      2_000,
    );
    const span = p.resourceSpans[0].scopeSpans[0].spans[0];
    const attrs = Object.fromEntries(span.attributes.map((a) => [a!.key, Object.values(a!.value)[0]]));
    expect(span.traceId).toHaveLength(32);
    expect(span.spanId).toHaveLength(16);
    expect(span.startTimeUnixNano).toBe("1000000000");
    expect(span.endTimeUnixNano).toBe("2000000000");
    expect(attrs["langfuse.observation.type"]).toBe("generation");
    expect(attrs["gen_ai.request.model"]).toBe("gemini-3.8-flash");
    expect(attrs["gen_ai.usage.input_tokens"]).toBe("10");
    expect(attrs["langfuse.observation.input"]).toBe('{"text":"Yes!"}');
    expect(attrs["langfuse.observation.metadata.prompt_version"]).toBe("parse-v1");
  });

  it("is a no-op without Langfuse keys (tracing never blocks guests)", async () => {
    expect(await trace({ name: "x" })).toBeNull();
  });
});
