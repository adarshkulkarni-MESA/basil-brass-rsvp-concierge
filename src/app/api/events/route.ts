// GET: the signed-in host's events (owner: all live events) for the Events home screen.
import { requireUser } from "@/lib/auth";
import { maybeTick } from "@/lib/engine/autotick";
import { route } from "@/lib/http";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";

export const GET = route(async (req) => {
  maybeTick();
  const user = await requireUser(req);
  const store = getStore();
  const events = await store.listEvents({ mode: "live", ...(user.isOwner ? {} : { createdBy: user.id }) });
  const out = [];
  for (const e of events) {
    const guests = await store.listGuests(e.id);
    const seats = guests.reduce(
      (n, g) =>
        n + (g.final_status ? (g.final_status === "ATTENDING" ? g.final_count ?? 0 : 0) : g.state === "ACCEPTED" ? 1 + (g.plus_ones ?? 0) : 0),
      0,
    );
    out.push({
      id: e.id,
      code: e.code,
      name: e.name,
      status: e.status,
      close_at: e.close_at,
      capacity: e.venue_capacity,
      guests: guests.length,
      replied: guests.filter((g) => !["INVITED", "PENDING_VALIDATION"].includes(g.state)).length,
      seats,
      escalations: guests.filter((g) => g.is_vip && g.final_status === "NO_REPLY").length,
      flagged: guests.filter((g) => g.flagged).length,
    });
  }
  return { events: out };
});
