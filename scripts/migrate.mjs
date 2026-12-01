// Applies every db/migrations/*.sql in order against DATABASE_URL (Neon). Idempotent.
import { readdirSync, readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
const sql = neon(url);
const dir = new URL("../db/migrations/", import.meta.url);
for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) {
  // Split on statement boundaries (no $$ bodies in these files).
  const statements = readFileSync(new URL(f, dir), "utf8")
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
    .filter(Boolean);
  for (const st of statements) await sql.query(st);
  console.log(`applied ${f} (${statements.length} statements)`);
}
