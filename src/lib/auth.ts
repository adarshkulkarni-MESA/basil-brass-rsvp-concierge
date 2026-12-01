// Access: the app is deliberately fully open (product decision, 2026-11-29): no login page,
// and anyone with the site URL can see and run every event, report and the Health page.
// Every request acts as one shared "public" user with owner rights. The helpers keep their
// shape so access control can be reintroduced later without touching the routes.
import type { EventRow, User } from "./types";

export const PUBLIC_USER: User = { id: "public", email: "public@basil-brass", isOwner: true };
/** Kept for older imports. */
export const DEV_USER = PUBLIC_USER;

export async function getUser(_req: Request): Promise<User | null> {
  return PUBLIC_USER;
}

export async function requireUser(req: Request): Promise<User> {
  return (await getUser(req))!;
}

export function requireOwner(_u: User) {
  // Open access: everyone may use owner pages (Health, Pause).
}

export async function canAccessEvent(_req: Request, _event: EventRow): Promise<boolean> {
  return true;
}
