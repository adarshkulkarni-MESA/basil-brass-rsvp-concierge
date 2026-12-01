// POST: clears the demo event and everything attached to it.
import { resetDemo } from "@/lib/engine/demo";
import { route, type IdCtx } from "@/lib/http";

export const runtime = "nodejs";

export const POST = route<IdCtx>(async (_req, { params }) => {
  const { id } = await params;
  await resetDemo(id);
  return { ok: true };
});
