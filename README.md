# Basil & Brass RSVP Concierge

Built by Adarsh Kulkarni (MESA) for the Term 2 mid-term build. Stack: Next.js, Neon Postgres, Gemini, Vercel.

**Every seat, accounted for.** Upload one guest list, and the concierge writes to every guest, reads their replies (in English, Hindi or Hinglish), sends gentle reminders, and within two hours hands the host a sealed **function sheet**: confirmed covers, kitchen notes, and anything that needs the host's judgement. Nobody chases guests.

**Live app:** https://basil-brass-rsvp-concierge-five.vercel.app

## Try it in three minutes

1. Open the live app and choose **Try the demo**. No sign-in needed.
2. **Prepare the demo**, review the sample guest list, then **Begin RSVPs**.
3. In the **Guest inbox**, reply as any guest. Tap a ready-made reply (a +1, a "maybe", a vegan colleague, "please stop emailing me", even a prompt injection) or write your own.
4. Watch **The evening at a glance**: plain-sentence replies, covers held, kitchen notes, and "Requires your attention" for silent VIPs.
5. **Skip to next moment** until the close, then open the sealed **function sheet** and **Copy for caterer**.

The demo never sends real email. Letters go to an in-app outbox.

## Host features beyond the core engine

- **Live seating table**: every seat is a person (VIP, guest, plus-one, open). It follows the allocator's own rules, so the picture matches the final sheet.
- **Likely final headcount**: a planning range while replies are still arriving. Clearly labelled as an estimate; the real count is only what guests said.
- **Invitation preview**: before anything is sent, the host sees the exact letter and subject every guest will receive.
- **Personal note for a silent VIP**: the system never writes to a VIP twice, so the host gets a ready-to-send note to contact them directly.
- **Download CSV** of the sealed function sheet for the caterer, alongside Copy and Print.
- **Cost of a guess**: a calculator on the welcome page using the brief's own figures (15 events a month, one in three wrong, about Rs 50,000 each time).

## Sending with Resend

1. In Resend, create an API key and a sending domain, and add the DNS records it shows.
2. In Vercel set `RESEND_API_KEY`, `EMAIL_FROM` (an address on the verified domain, e.g. `Basil & Brass <rsvp@yourdomain>`) and `EMAIL_REPLY_TO` (the inbound address replies should reach).
3. In Resend add an inbound webhook to `https://<your-app>/api/inbound` and copy its signing secret into `RESEND_WEBHOOK_SECRET`.
4. Open `/api/health?deep=1`: `email.sender` should read `resend` and `configured: true`.

Resend's shared `onboarding@resend.dev` sender can only reach the email address on your own Resend account, so a verified domain is needed before real guests receive anything.

**Test mode.** Until a domain is verified, the app detects the shared sender and says so: an upload whose host email isn't the Resend account email is refused with the reason, uploads with other guests get a warning, and a failed final-report email shows the reason on the function sheet with a **Try the email again** button. Set `RESEND_ACCOUNT_EMAIL` if it differs from the first `OWNER_EMAILS`.

## Sending and reading replies through Gmail (no domain needed)

Set `SMTP_USER` (a Gmail or Workspace address) and `SMTP_PASS` (a 16-character app password from https://myaccount.google.com/apppasswords). Letters then go out from that address to anyone, and the engine also reads guest replies from the same inbox over IMAP (`src/lib/email/imap.ts`). It only looks at `[EV-xx]` threads, accepts a message only if it answers one of our letters (a parent message or a `Re:` subject), and then runs it through the same match, parse and decide path as every other reply. A reply from someone who is not on the roster is logged as unmatched, never counted. `/api/health` shows `inbound.mode` as `gmail-imap`.

## Timers

Reminders and the close come from the engine tick. Three things drive it, and any of them is enough: the GitHub Actions schedule (`.github/workflows/tick.yml`, but GitHub's free cron can run hours late), a heartbeat the app sends once a minute from any open page (`/api/heartbeat`), and a nudge on every dashboard request. For a guaranteed minute-level timer when nobody has the site open, point a free external pinger (for example cron-job.org) at `POST /api/tick` with the `Authorization: Bearer $CRON_SECRET` header every minute.

## Screens

| Screen | What it does |
|---|---|
| Welcome | What the concierge does, with **Plan an event** and **Try the demo** |
| Events | Every event with covers held, reply progress, and whether anything needs attention |
| New event | Drop the Excel template; every check shown at once; roster and timeline preview; a confirm sheet before any email |
| The evening at a glance | Host briefing, covers gauge, timeline, attention card, kitchen notes, latest replies ("How we read this" shows the AI's exact evidence, with **Correct this**), searchable guest list |
| Function sheet | Sealed covers, kitchen notes, reserve list, VIP notes, **Copy for caterer** (exact report format), **Print**, and post-event attendance |
| Health and cost | Spend, daily AI budget, stop-rule counters, service status, accuracy against real attendance, **Pause all sending** |
| House rules | The 18 rules the system enforces |

Design: pearl white, Apple-like premium (graphite type, one deep basil accent, champagne details), with a true-black dark mode. Works from 375px phones up.

**Access:** the app is deliberately open. There's no login, and anyone with the link can see and run events. Don't upload real guest data you wouldn't share with everyone who has the URL.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # rules, validation, parser, end-to-end engine
TEST_DATABASE_URL=<neon url> npm run db:test   # Neon store against a real database
```

With no `.env.local`, the app runs on an **in-memory store** with the **rule-based parser** — enough to run the whole demo. Copy `.env.example` to `.env.local` to connect real services. `.env.local` is git-ignored; never commit keys.

## How it works

A rule-driven state machine with exactly one AI step (reading a guest's reply). The model fills named fields with verbatim evidence; **code decides everything**.

| Area | File |
|---|---|
| Upload validation (PRD 6.5, R18) | `src/lib/rules/validation.ts` |
| Guest state machine + "code decides" (6.1, 7.4) | `src/lib/rules/stateMachine.ts` |
| Seat allocation (6.3, R7–R8) | `src/lib/rules/allocate.ts` |
| Reminder timing (6.2, R2) | `src/lib/rules/schedule.ts` |
| Final report (6.4, R14–R15) | `src/lib/rules/report.ts` |
| Reply parser: Claude Haiku 5.5 → Gemini → rules, via Cloudflare AI Gateway when set (7.2) | `src/lib/parse/` |
| Email templates + mailers (Gmail SMTP or Resend / demo outbox) | `src/lib/email/` |
| Outbox: enqueue → re-check send rule → send (8.2, R17) | `src/lib/engine/outbox.ts` |
| Inbound: match → parse → decide | `src/lib/engine/inbound.ts` |
| Close: allocate, waitlist, escalations, report | `src/lib/engine/close.ts` |
| Per-minute tick | `src/lib/engine/tick.ts` |
| Store: Neon Postgres (live) / memory (dev, demo, tests) | `src/lib/store/` |
| Screens and components | `src/app/`, `src/components/`, `src/lib/client/` |
| Database schema (Neon) and migration runner | `db/migrations/0001_init.sql`, `scripts/migrate.mjs` |

Every clear guest reply gets a reply back (a confirmation for a yes, one thank-you for a no). Safety properties enforced in code and tested: nothing after that thank-you to a declined guest and nothing at all to an opted-out one; max 2 reminders and 1 clarification; headcount never above capacity; only roster guests and the host are ever emailed (never the caterer); demo events can never reach Resend; every subject starts `[EV-xx]`; close runs exactly once.

## API

Access: no sign-in on any route (the app is deliberately open). Every request acts as one shared owner user; see `src/lib/auth.ts`.

| Route | Method | What it does |
|---|---|---|
| `/api/upload` | POST multipart `file` | Validates the Excel template; returns `{event_draft_id, errors[], warnings[], roster_preview, timeline_preview}`. Sends no guest email. Emails the host what is wrong if the file is invalid. |
| `/api/events` | GET | The host's events (owner: all) for the Events home. |
| `/api/events/:id` | GET | Live dashboard state: counts, guests, timeline, activity feed with parse evidence, dietary, report, banners. Poll every 5s. |
| `/api/events/:id/confirm` | POST `{acknowledge_warnings}` | Host's one click. Sets t₀, queues invites. |
| `/api/events/:id/cancel` | POST | Cancels a draft or running event; queued emails are blocked. |
| `/api/events/:id/report` | GET | The final report as plain text (Copy for caterer). |
| `/api/events/:id/turnout` | POST `{actual_attendance}` | Records actual attendance after the event. |
| `/api/parses/:id/correct` | POST `{fields, note}` | "Correct this" on a parsed reply; stored and applied by the same rules. |
| `/api/inbound` | POST | Resend webhook. Verifies the Svix signature, dedupes, returns 200 fast, processes after the response. |
| `/api/tick` | POST | GitHub Actions every 5 minutes (`.github/workflows/tick.yml`). Needs `Authorization: Bearer $CRON_SECRET`. Reminders, queued replies, close, housekeeping. |
| `/api/health` | GET `?deep=1` | Service status for database, email, model, gateway, tracing (checkpoint C2). Never returns keys. |
| `/api/metrics` | GET | Owner: spend, budget, accuracy vs turnout, override rate, kill-criterion counters, stalled ticks. |
| `/api/admin/pause` | GET / POST `{paused, reason}` | Owner: global pause of all sending. |
| `/api/rules` | GET | R1–R18 in plain words, parser model and prompt version. |
| `/api/demo/start` | POST | Creates EV-DEMO (12 guests, 3 VIPs, capacity 14, gap 1 min, window 3 min) via the real validation. |
| `/api/demo/:id/tick` | POST `{skip}` | Demo clock: tick now, or skip to the next reminder/close. |
| `/api/demo/:id/reply` | POST `{guest_id, text, from?}` | Reply as a guest; runs the real inbound path. `from` simulates an unknown sender. |
| `/api/demo/:id/outbox` | GET `?guest_id=` | Demo outbox / guest inbox (bodies rebuilt from templates). |
| `/api/demo/:id/reset` | POST | Deletes the demo event. |

The template for hosts is served at `/BasilBrass_Input_Template.xlsx`.

## Deploy on Vercel (shareable link)

1. **Neon**: create a project, copy the pooled connection string into `DATABASE_URL`, then run `npm run db:migrate`.
2. **Vercel**: import the GitHub repo and add every variable from `.env.example` under Project → Settings → Environment Variables. The in-memory store does **not** work on Vercel (many short-lived instances), so `DATABASE_URL` is required there, even for the demo.
3. **Scheduler**: Vercel Hobby cron runs only daily, so the engine tick comes from GitHub Actions. Add repo secrets `APP_URL` (your Vercel URL) and `CRON_SECRET` (same value as the Vercel variable). It calls `/api/tick` every 5 minutes.
4. **Sending**: set `SMTP_USER` (a Gmail address) and `SMTP_PASS` (a Gmail app password) to send invitations to any guest address from Gmail; replies still come back through Resend inbound via `EMAIL_REPLY_TO`. Without SMTP, Resend sends instead (it needs a verified domain to reach anyone but the account owner).
5. **Resend**: verify the sending domain (only if not using Gmail), set the inbound webhook to `https://<your-app>/api/inbound`, copy the signing secret to `RESEND_WEBHOOK_SECRET`. A paid plan is needed for live events (free tier caps at 100/day, inbound counted).
6. **Cloudflare AI Gateway** (replaces Portkey, which would not load): create a gateway, put the account and gateway IDs in `CF_AIG_ACCOUNT_ID` / `CF_AIG_GATEWAY_ID`, and a run-only gateway token in `CF_AIG_TOKEN` (gateways are authenticated by default). Provider keys stay in this app; the gateway adds logging, caching and retries. The daily budget cap is enforced in code (`DAILY_LLM_BUDGET_INR`).
7. **Langfuse**: create a project and put its keys in `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY`. Traces go to the OpenTelemetry endpoint (`/api/public/otel/v1/traces`); the old ingestion API was shut down on 2026-11-16.
8. Check `https://<your-app>/api/health?deep=1`.

## Things to verify at setup (from the PRD's "re-check at setup" notes)

- Resend inbound: the body-fetch endpoint (`GET /emails/receiving/:id`) and webhook field names are read defensively in `src/lib/email/inbound.ts`; confirm against current docs.
- Gemini model ids get retired for new accounts (2.5 Flash already is); set `GEMINI_MODEL` if 3.8 Flash goes the same way.
- Rate cards in `src/lib/parse/llm.ts` and the per-email cost in `src/lib/engine/outbox.ts` are approximate.

## Deliberate choices beyond the PRD text

- **Parse cap is 3 per guest, not 2.** The PRD's worst case is 2 (reply + clarification), but R11 lets an accepted guest change their answer. A 4th reply is flagged for the host instead of pausing the whole event.
- **Invalid-upload email** goes to the file's host email only for signed-in users.
