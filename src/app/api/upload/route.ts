// POST multipart: validate the host's file and create a draft. Sends nothing to guests.
import { requireUser } from "@/lib/auth";
import { createDraftFromUpload, HttpError } from "@/lib/engine/events";
import { route } from "@/lib/http";

export const runtime = "nodejs";
const MAX_BYTES = 5 * 1024 * 1024;

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new HttpError(400, "Attach the guest list as a file field named 'file'.");
  if (file.size > MAX_BYTES) throw new HttpError(413, "The file is larger than 5 MB.");
  const res = await createDraftFromUpload({ name: file.name, bytes: await file.arrayBuffer() }, user, "live");
  return Response.json(res, { status: res.errors.length ? 422 : 200 });
});
