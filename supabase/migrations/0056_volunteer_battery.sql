-- 0056: Volunteer phone battery (9 Dec 2026, the user's answers).
--
-- Each volunteer phone reports its battery while the app is open (about once a minute, and when it changes):
--   - a phone that can tell (Android, Chrome) sends its level and whether it is charging;
--   - an iPhone can't tell a web page: it reports as an iPhone, with no level.
-- Then:
--   1. Under 20% and not charging: an alert on that phone and to every admin, again every hour while it stays low
--      (and once more after it was charged to 20% or more and dropped again).
--   2. Under 10% and not charging: no new task for that picker (kit_dispatch skips them). A task they hold they finish.
--      Charging, or 10% or more again: tasks again at once.
--   3. An iPhone: every hour, a push asking them to check their battery; a picker under 10% pauses themselves.
--   A level older than 10 minutes (the app was closed) counts for nothing.
--
--   kit_battery           new: one row per event and email: device, level, charging, when, and the pushes' clocks.
--   kit_push_state        battery_swept_at: the battery sweep's throttle (once per 20 s per event).
--   new                   kit_battery_blocked, kit_battery_report, kit_battery_sweep.
--   replaced              kit_dispatch: 0050's, skipping pickers whose battery blocks them.
--
-- The app sends the pushes (lib/push.ts calls kit_battery_sweep after kit_push_sweep). 0001-0055 are not edited.
-- Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. The data
-- ---------------------------------------------------------------------------
create table if not exists kit_battery (
  event_id uuid not null references events(id),
  email text not null,
  device text not null check (device in ('android', 'iphone', 'other')),
  level int check (level between 0 and 100),          -- null: the phone can't tell (an iPhone)
  charging boolean,
  reported_at timestamptz not null default now(),
  low_pushed_at timestamptz,                          -- the last "battery low" push; null = none since it was fine
  check_pushed_at timestamptz,                        -- an iPhone's last hourly "check your battery"
  primary key (event_id, email)
);
alter table kit_battery enable row level security;

alter table kit_push_state add column if not exists battery_swept_at timestamptz not null default '-infinity';

-- ---------------------------------------------------------------------------
-- 2. Blocked: under 10%, not charging, reported in the last 10 minutes
-- ---------------------------------------------------------------------------
create or replace function kit_battery_blocked(p_event_id uuid, p_email text) returns boolean as $$
  select exists (
    select 1 from kit_battery b
    where b.event_id = p_event_id and b.email = lower(trim(p_email))
      and b.level < 10 and not coalesce(b.charging, false) and b.reported_at > now() - interval '10 minutes')
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 3. A phone reports
-- ---------------------------------------------------------------------------
-- Answers ok, the level as stored, low (under 20, not charging) and blocked (under 10, not charging). A picker who
-- was blocked and no longer is gets a task straight away (kit_dispatch).
create or replace function kit_battery_report(
  p_event_id uuid, p_email text, p_device text, p_level int, p_charging boolean
) returns jsonb as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_device text := lower(trim(coalesce(p_device, '')));
  v_level int := case when p_level between 0 and 100 then p_level end;
  v_was boolean;
  v_now boolean;
  v_low boolean;
begin
  if v_email = '' then return jsonb_build_object('ok', false, 'message', 'Sign in first'); end if;
  if v_device not in ('android', 'iphone', 'other') then v_device := 'other'; end if;
  if v_device = 'iphone' then v_level := null; end if;
  v_was := kit_battery_blocked(p_event_id, v_email);
  v_low := v_level < 20 and not coalesce(p_charging, false);

  insert into kit_battery (event_id, email, device, level, charging, reported_at, check_pushed_at)
  values (p_event_id, v_email, v_device, v_level, p_charging, now(), case when v_device = 'iphone' then now() end)
  on conflict (event_id, email) do update
  set device = excluded.device, level = excluded.level, charging = excluded.charging, reported_at = now(),
      -- Fine again: the next drop under 20% alerts at once.
      low_pushed_at = case when coalesce(excluded.level < 20 and not coalesce(excluded.charging, false), false)
                           then kit_battery.low_pushed_at end,
      -- A phone that just became an iPhone row waits an hour for its first reminder.
      check_pushed_at = case when excluded.device = 'iphone'
                             then coalesce(kit_battery.check_pushed_at, now()) end;

  v_now := kit_battery_blocked(p_event_id, v_email);
  if v_was and not v_now then perform kit_dispatch(p_event_id); end if;

  return jsonb_build_object('ok', true, 'device', v_device, 'level', v_level, 'charging', p_charging,
    'low', coalesce(v_low, false), 'blocked', v_now);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 4. Pickers: 0050's kit_dispatch, skipping a picker whose battery blocks them
-- ---------------------------------------------------------------------------
create or replace function kit_dispatch(p_event_id uuid)
returns int as $$
declare
  t record;
  v_picker uuid;
  v_offers int := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('kit_dispatch:' || p_event_id::text)) then
    return 0;
  end if;

  with expired as (
    update kit_tasks k
    set status = 'queued',
        declined_by = k.declined_by || k.picker_id,
        declined_at = now(),
        picker_id = null, offered_at = null, offer_expires_at = null
    from kit_orders o
    where o.id = k.order_id and o.event_id = p_event_id
      and k.status = 'offered' and k.offer_expires_at < now()
    returning k.declined_by as declined
  )
  update kit_pickers p
  set current_task_id = null, free_since = now(), active = false
  from expired e
  where p.id = e.declined[array_upper(e.declined, 1)];

  -- Corporate: only a picker who has the item (a SUPERHERO BIB: bib). Pack first orders first.
  for t in
    select k.id, k.kind, k.queued_at, k.declined_by, k.declined_at
    from kit_tasks k join kit_orders o on o.id = k.order_id
    where o.event_id = p_event_id and k.status = 'queued' and o.status = 'picking' and o.kind = 'corporate'
    order by o.pack_first_at nulls last, k.queued_at, k.id
    for update of k skip locked
  loop
    select p.id into v_picker
    from kit_pickers p
    where p.event_id = p_event_id and p.active and p.current_task_id is null
      and not kit_battery_blocked(p_event_id, p.email)  -- 0056: under 10%, not charging
      and (case when t.kind = 'superhero' then 'bib' else t.kind end) = any (p.specialties)
      and (not (p.id = any (t.declined_by)) or t.declined_at is null
           or t.declined_at <= now() - interval '60 seconds')
    order by (p.id = any (t.declined_by)), p.free_since
    limit 1
    for update skip locked;

    if v_picker is not null then
      update kit_tasks
      set status = 'offered', picker_id = v_picker, offered_at = now(),
          offer_expires_at = now() + interval '60 seconds'
      where id = t.id;
      update kit_pickers set current_task_id = t.id where id = v_picker;
      v_offers := v_offers + 1;
    end if;
  end loop;

  -- Expo: as 0038.
  for t in
    select k.id, k.kind, k.queued_at, k.declined_by, k.declined_at
    from kit_tasks k join kit_orders o on o.id = k.order_id
    where o.event_id = p_event_id and k.status = 'queued' and o.status = 'picking' and o.kind = 'expo'
      and k.kind <> 'special'
    order by k.queued_at
    for update of k skip locked
  loop
    select p.id into v_picker
    from kit_pickers p
    where p.event_id = p_event_id and p.active and p.current_task_id is null
      and not kit_battery_blocked(p_event_id, p.email)  -- 0056: under 10%, not charging
      and (t.kind = any (p.specialties) or t.queued_at < now() - interval '90 seconds')
      and (not (p.id = any (t.declined_by)) or t.declined_at is null
           or t.declined_at <= now() - interval '60 seconds')
    order by (p.id = any (t.declined_by)), (t.kind = any (p.specialties)) desc, p.free_since
    limit 1
    for update skip locked;

    if v_picker is not null then
      update kit_tasks
      set status = 'offered', picker_id = v_picker, offered_at = now(),
          offer_expires_at = now() + interval '60 seconds'
      where id = t.id;
      update kit_pickers set current_task_id = t.id where id = v_picker;
      v_offers := v_offers + 1;
    end if;
  end loop;

  return v_offers;
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 5. The pushes (lib/push.ts, after kit_push_sweep): once per 20 s per event
-- ---------------------------------------------------------------------------
-- Low: under 20%, not charging, reported in the last 10 minutes, not pushed in the last hour: to that phone and to
-- every admin. iPhone: reported in the last 2 hours, not reminded in the last hour: to that phone.
create or replace function kit_battery_sweep(p_event_id uuid, p_force boolean default false) returns jsonb as $$
declare
  v_now timestamptz := clock_timestamp();
  v_n int;
  v_sends jsonb := '[]'::jsonb;
  r record;
begin
  insert into kit_push_state (event_id) values (p_event_id) on conflict (event_id) do nothing;
  update kit_push_state set battery_swept_at = v_now
  where event_id = p_event_id and (coalesce(p_force, false) or battery_swept_at <= v_now - interval '20 seconds');
  get diagnostics v_n = row_count;
  if v_n = 0 then return jsonb_build_object('swept', false, 'sends', '[]'::jsonb); end if;

  -- Low battery.
  for r in
    update kit_battery b set low_pushed_at = v_now
    where b.event_id = p_event_id and b.level < 20 and not coalesce(b.charging, false)
      and b.reported_at > v_now - interval '10 minutes'
      and (b.low_pushed_at is null or b.low_pushed_at <= v_now - interval '1 hour')
    returning b.email, b.level
  loop
    -- Their own phone.
    select v_sends || coalesce(jsonb_agg(jsonb_build_object(
      'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'ttl', 300,
      'payload', jsonb_build_object(
        'kind', 'battery',
        'title', 'Battery ' || r.level || '%: charge your phone',
        'body', case when r.level < 10 then 'Under 10%: no new tasks until it charges.'
                     else 'Plug it in soon. Under 10% you get no new tasks.' end,
        'tag', 'battery-low',
        'url', case when s.app = 'admin' then '/admin' else '/v' end,
        'renotify', true))), '[]'::jsonb)
    into v_sends
    from kit_push_subs s where s.email = r.email;
    -- The admins (not again on that admin's own phone).
    select v_sends || coalesce(jsonb_agg(jsonb_build_object(
      'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'ttl', 300,
      'payload', jsonb_build_object(
        'kind', 'battery',
        'title', 'Low battery: ' || split_part(r.email, '@', 1) || ' ' || r.level || '%',
        'body', coalesce((select case w.role when 'desk' then 'Desk ' || coalesce(w.desk, '?') else initcap(w.role) end
                          from admin_allowlist w where lower(w.email) = r.email limit 1), 'Volunteer')
                || case when r.level < 10 then ' · gets no new tasks until charged' else ' · under 20%' end,
        'tag', 'battery-' || split_part(r.email, '@', 1),
        'url', '/admin/kit/floor',
        'renotify', true))), '[]'::jsonb)
    into v_sends
    from kit_push_subs s
    where s.email <> r.email
      and s.email in (select lower(w.email) from admin_allowlist w where w.role = 'admin');
  end loop;

  -- iPhones: every hour, check the battery.
  for r in
    update kit_battery b set check_pushed_at = v_now
    where b.event_id = p_event_id and b.device = 'iphone'
      and b.reported_at > v_now - interval '2 hours'
      and (b.check_pushed_at is null or b.check_pushed_at <= v_now - interval '1 hour')
    returning b.email
  loop
    select v_sends || coalesce(jsonb_agg(jsonb_build_object(
      'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'ttl', 600,
      'payload', jsonb_build_object(
        'kind', 'battery',
        'title', 'Check your battery',
        'body', case when exists (select 1 from admin_allowlist w where lower(w.email) = r.email and w.role = 'picker')
                     then 'Under 10%? Open the app, tap Pause and charge your phone.'
                     else 'Under 20%? Charge your phone soon.' end,
        'tag', 'battery-check',
        'url', case when s.app = 'admin' then '/admin' else '/v' end,
        'renotify', true))), '[]'::jsonb)
    into v_sends
    from kit_push_subs s where s.email = r.email;
  end loop;

  return jsonb_build_object('swept', true, 'sends', v_sends);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 6. Lock the functions down to the service role
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'kit_battery_blocked(uuid, text)',
    'kit_battery_report(uuid, text, text, int, boolean)',
    'kit_battery_sweep(uuid, boolean)',
    'kit_dispatch(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
