import { FALLBACK_MODEL, PARSER_MODEL, PROMPT_VERSION } from "@/lib/config";
import { parserRoute } from "@/lib/parse/llm";
import { RULES } from "@/lib/rules/catalog";

export const metadata = { title: "House rules" };
export const dynamic = "force-dynamic";

export default function Rules() {
  const route = parserRoute();
  const reader = route === "anthropic" ? `${PARSER_MODEL}, with ${FALLBACK_MODEL} as a fallback` : route === "gemini" ? FALLBACK_MODEL : "a simple rule-based reader (no AI key is set)";
  return (
    <main className="page page-narrow">
      <p className="eyebrow">How we look after your guests</p>
      <h1>House rules</h1>
      <p className="lead">Eighteen promises the concierge keeps on every event. Each one is enforced in code and tested before release.</p>
      <div className="card">
        <ol className="list" style={{ counterReset: "r" }}>
          {RULES.map((r) => (
            <li key={r.id} className="row" style={{ alignItems: "flex-start", gap: 14 }}>
              <span className="pill pill-gold" style={{ minWidth: 44, justifyContent: "center" }}>{r.id}</span>
              <span style={{ fontSize: 15 }}>{r.text}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="card flat" style={{ marginTop: 16 }}>
        <p className="muted small" style={{ margin: 0 }}>
          Replies are read by {reader}, using reading guide {PROMPT_VERSION}. The model only fills in what a guest said; every decision is made by these rules.
        </p>
      </div>
    </main>
  );
}
