// GET: a cheap nudge the app sends while any page is open, so reminders and closes stay on time.
import { maybeTick } from "@/lib/engine/autotick";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

export async function GET() {
  maybeTick();
  return Response.json({ ok: true });
}
