// GET: business rules R1–R18 in plain words, with the parse prompt version (Rules screen).
import { PARSER_MODEL, PROMPT_VERSION } from "@/lib/config";
import { route } from "@/lib/http";
import { parserRoute } from "@/lib/parse/llm";
import { RULES } from "@/lib/rules/catalog";

export const GET = route(async () => ({
  rules: RULES,
  parser: { model: PARSER_MODEL, prompt_version: PROMPT_VERSION, route: parserRoute(), eval_score: null },
}));
