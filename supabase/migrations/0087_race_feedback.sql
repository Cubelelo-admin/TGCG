-- 0087 Race feedback (21 Dec 2026).
--
-- "Add a feedback form like the 2024 Google Form" on the public Results and Gallery pages. Runners rate the run 1–5
-- (overall, venue, breakfast, route, BIB collection, water stations, timing) and say what to add next time and what
-- they liked; someone who couldn't run says why instead. Posted by /api/feedback with the service key; read on Admin →
-- Registrations → Feedback (and its CSV).
--
--   race_feedback        one response per event and mobile number: sending the form again updates it.
--
-- Safe to re-run.

begin;

create table if not exists race_feedback (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 100),
  phone text not null check (phone ~ '^[6-9][0-9]{9}$'),
  race text not null check (race in ('42K', '21K', '10K', '6K', 'did_not_run')),
  bib text check (bib is null or length(bib) <= 12),
  rate_overall smallint check (rate_overall between 1 and 5),
  rate_venue smallint check (rate_venue between 1 and 5),
  rate_breakfast smallint check (rate_breakfast between 1 and 5),
  rate_route smallint check (rate_route between 1 and 5),
  rate_bib_collection smallint check (rate_bib_collection between 1 and 5),
  rate_water smallint check (rate_water between 1 and 5),
  rate_timing smallint check (rate_timing between 1 and 5),
  next_time text check (next_time is null or length(next_time) <= 2000),
  best_thing text check (best_thing is null or length(best_thing) <= 2000),
  could_not_attend text check (could_not_attend is null or length(could_not_attend) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, phone)
);
-- No policies: only the server (service key) reads and writes it.
alter table race_feedback enable row level security;

create index if not exists race_feedback_event_created on race_feedback (event_id, created_at desc);

commit;
