// POST {fields, note}: "Correct this" on a parsed reply. Stored as a correction (outer loop);
// applied to the guest while the event is still open, through the same code rules.
import { getUser } from "@/lib/auth";
import { HttpError } from "@/lib/engine/events";
import { correctParse, CorrectionSchema } from "@/lib/engine/host";
import { jsonBody, route, type IdCtx } from "@/lib/http";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";

export const POST = route<IdCtx>(async (req, { params }) => {
  const { id } = await params;
  const parse = await getStore().getParse(id);
  if (!parse) throw new HttpError(404, "Parse not found.");
  const event = await getStore().getEvent(parse.event_id);
  // Demo events need no sign-in; live events do.
  const user = event?.mode === "demo" ? { id: "demo", email: "demo@demo.invalid", isOwner: false } : await getUser(req);
  if (!user) throw new HttpError(401, "Please sign in.");
  return correctParse(id, CorrectionSchema.parse(await jsonBody(req)), user);
});
