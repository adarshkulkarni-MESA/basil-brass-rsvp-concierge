// POST {skip?}: the Demo Clock. Ticks the demo event now, or skips to the next reminder/close.
import { demoTick } from "@/lib/engine/demo";
import { jsonBody, route, type IdCtx } from "@/lib/http";

export const runtime = "nodejs";

export const POST = route<IdCtx>(async (req, { params }) => {
  const { id } = await params;
  const body = await jsonBody(req);
  return demoTick(id, { skip: body.skip === true });
});
