// POST: creates demo event EV-DEMO (12 guests, 3 VIPs, capacity 14, gap 1, window 3) through
// the real upload validation. No sign-in. Returns the same shape as /api/upload.
import { DEMO_REPLY_PRESETS, startDemo } from "@/lib/engine/demo";
import { route } from "@/lib/http";

export const runtime = "nodejs";

export const POST = route(async () => ({ ...(await startDemo()), reply_presets: DEMO_REPLY_PRESETS }));
