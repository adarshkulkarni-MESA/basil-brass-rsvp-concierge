-- Basil & Brass RSVP Concierge — Neon Postgres schema. Column names match src/lib/types.ts.
-- Apply with `npm run db:migrate` (reads DATABASE_URL). Safe to re-run.

create table if not exists events (
  id uuid primary key,
  code text not null,
  name text not null,
  venue_capacity int not null check (venue_capacity > 0),
  host_email text not null,
  reminder_gap_min numeric not null check (reminder_gap_min > 0),
  rsvp_window_min numeric not null check (rsvp_window_min > 0),
  status text not null check (status in ('draft','running','closing','closed','cancelled')),
  mode text not null check (mode in ('live','demo')),
  t0 timestamptz,
  close_at timestamptz,
  closed_at timestamptz,
  report_sent_at timestamptz,
  report_text text,
  report_failed boolean not null default false,
  paused boolean not null default false,
  pause_reason text,
  last_tick_at timestamptz,
  clock_offset_ms bigint not null default 0,
  warnings jsonb not null default '[]',
  warnings_acknowledged boolean not null default false,
  created_by text not null,
  created_at timestamptz not null default now()
);
-- One running live event per code ("EV-01 is already running").
create unique index if not exists events_running_code on events (lower(code))
  where mode = 'live' and status in ('running','closing');

create table if not exists guests (
  event_id uuid not null references events(id) on delete cascade,
  guest_id text not null,
  name text not null default '',
  email text not null,
  is_vip boolean not null default false,
  roster_order int not null,
  state text not null check (state in ('PENDING_VALIDATION','INVITED','CLARIFYING','ACCEPTED','DECLINED','OPTED_OUT')),
  reminders_sent int not null default 0 check (reminders_sent between 0 and 2),
  clarification_sent boolean not null default false,
  plus_ones int check (plus_ones is null or plus_ones >= 0),
  dietary jsonb not null default '[]',
  clear_at timestamptz,
  last_parse_id uuid,
  undeliverable boolean not null default false,
  flagged boolean not null default false,
  final_status text check (final_status in ('ATTENDING','DECLINED','WAITLISTED','NO_REPLY')),
  final_count int,
  primary key (event_id, guest_id),
  unique (event_id, email)
);

create table if not exists messages (
  id uuid primary key,
  event_id uuid references events(id) on delete cascade,
  guest_id text,
  direction text not null check (direction in ('out','in')),
  kind text not null,
  subject text not null,
  to_email text,
  from_email text,
  idempotency_key text not null unique,
  provider_message_id text,
  rfc_message_id text unique,
  in_reply_to text,
  body text, -- inbound only; purged after 30 days
  status text not null,
  attempts int not null default 0,
  error text,
  block_reason text,
  meta jsonb,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists messages_event on messages (event_id, direction, status);
create index if not exists messages_pending_in on messages (status) where direction = 'in';

create table if not exists parses (
  id uuid primary key,
  message_id uuid not null references messages(id) on delete cascade,
  event_id uuid not null references events(id) on delete cascade,
  guest_id text not null,
  prompt_version text not null,
  model text not null,
  text_hash text not null,
  fields jsonb not null,
  confidence text not null,
  latency_ms int not null default 0,
  cost_inr numeric not null default 0,
  trace_id text,
  outcome text not null,
  created_at timestamptz not null default now()
);
create index if not exists parses_hash on parses (text_hash, prompt_version);
create index if not exists parses_guest on parses (event_id, guest_id);

create table if not exists state_events (
  id uuid primary key,
  event_id uuid not null references events(id) on delete cascade,
  guest_id text not null,
  from_state text,
  to_state text not null,
  reason text not null,
  message_id uuid,
  at timestamptz not null
);
create index if not exists state_events_event on state_events (event_id, at);

create table if not exists corrections (
  id uuid primary key,
  parse_id uuid not null,
  event_id uuid not null references events(id) on delete cascade,
  guest_id text not null,
  host_fields jsonb not null,
  note text,
  by text not null,
  at timestamptz not null
);

create table if not exists cost_log (
  id uuid primary key,
  event_id uuid references events(id) on delete cascade,
  kind text not null check (kind in ('llm','email')),
  units numeric not null,
  cost_inr numeric not null,
  at timestamptz not null
);
create index if not exists cost_log_at on cost_log (at);

create table if not exists turnout (
  event_id uuid primary key references events(id) on delete cascade,
  actual_attendance int not null check (actual_attendance >= 0),
  recorded_by text not null,
  at timestamptz not null
);

create table if not exists uploads (
  id uuid primary key,
  event_id uuid references events(id) on delete set null,
  file_name text not null,
  validation_result jsonb not null,
  at timestamptz not null
);

create table if not exists app_settings (
  key text primary key,
  value jsonb not null
);
