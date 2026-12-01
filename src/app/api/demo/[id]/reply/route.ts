// POST {guest_id, text, from?}: Demo Guest Inbox. Reply in a guest's voice; runs the real
// match -> parse -> decide path. "from" simulates an unknown sender (unmatched, R16).
import { HttpError } from "@/lib/engine/events";
import { demoReply } from "@/lib/engine/demo";
import { jsonBody, route, type IdCtx } from "@/lib/http";

export const runtime = "nodejs";

export const POST = route<IdCtx>(async (req, { params }) => {
  const { id } = await params;
  const body = await jsonBody(req);
  const guestId = String(body.guest_id ?? "");
  const text = String(body.text ?? "").trim();
  if (!guestId || !text) throw new HttpError(422, "guest_id and text are required.");
  const from = typeof body.from === "string" && body.from.includes("@") ? body.from : null;
  return demoReply(id, guestId, text, from);
});
