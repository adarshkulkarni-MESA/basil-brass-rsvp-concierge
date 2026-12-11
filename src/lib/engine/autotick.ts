// GitHub's free cron can be hours late, and Vercel Hobby cron is daily. So any request that
// reaches the server also nudges the engine, at most once every 45 seconds per instance. The
// engine computes everything from the database, so extra ticks never send anything twice.
import { after } from "next/server";
import { tickAll } from "./tick";

let last = 0;

export function maybeTick(minGapMs = 45_000) {
  if (Date.now() - last < minGapMs) return;
  last = Date.now();
  after(async () => {
    try {
      await tickAll();
    } catch (e) {
      console.error("[autotick]", e);
    }
  });
}
