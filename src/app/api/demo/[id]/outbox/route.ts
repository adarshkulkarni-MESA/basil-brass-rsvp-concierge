// GET ?guest_id=: the Demo Outbox and guest inboxes (bodies rebuilt from templates).
import { demoOutbox } from "@/lib/engine/demo";
import { route, type IdCtx } from "@/lib/http";

export const runtime = "nodejs";

export const GET = route<IdCtx>(async (req, { params }) => {
  const { id } = await params;
  const guestId = new URL(req.url).searchParams.get("guest_id");
  return { messages: await demoOutbox(id, guestId) };
});
