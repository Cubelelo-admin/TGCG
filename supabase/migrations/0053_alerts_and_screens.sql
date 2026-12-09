-- Alerts and screens (docs/inventory-and-corporate-orders-design.md decisions 44-46, section 16 part 4c;
-- plan: docs/kit-alerts-and-screens-plan.md).
--
-- A picker's phone rings on an offer every ~10 s until it is accepted or declined. A declined task, and an expo task
-- not done 60 s (configurable) after it was accepted, ring on the order's desk volunteers and the admins until Seen
-- (or Released). The app sends the pushes (web push); this migration keeps the subscriptions and the alerts and says
-- which pushes are due. A new volunteer role, tv, shows the TV screen.
--
--   admin_allowlist       role 'tv'.
--   kit_stock_settings    alert_after_s (default 60, 20-600).
--   kit_tasks             offer_rung_at, offer_rung_to, offer_rung_until (the last ring of the current offer).
--   kit_push_subs         new: web push subscriptions (endpoint, keys, email, app v / admin, device).
--   kit_alerts            new: declined and over-60 s alerts, Seen and ended.
--   kit_push_state        new: the sweep's throttle, per event.
--   new                   kit_task_label, kit_picker_label, kit_push_subscribe, kit_push_unsubscribe, kit_push_result,
--                         kit_task_decline, kit_alert_text, kit_push_sweep, kit_alert_seen, kit_alert_release,
--                         kit_alert_settings, kit_alerts_open.
--   unchanged             kit_dispatch, kit_decline_task, kit_release_task: the new functions call them.
--
-- Choices (plan):
--   A  Nothing frozen is replaced.   B  Web push (app).   C  The poll sweep, throttled to once per 2 s per event.
--   D  Offers ring every 10 s while they stand.   E  Rang out: one push when an offer ran out and the picker is paused.
--   F  Alerts: declined (expo and corporate), over-60 s (expo, not special tasks; only tasks accepted in the last 2
--      hours, so stale tasks left accepted before 0053 don't all ring at once).   G  Recipients: the desk volunteers
--      of an expo order's desk and every admin; a corporate order's: admins.   H  Ringing stops on Seen; a declined
--      alert also when the task is accepted again, done or cancelled; an over-60 s one when the task moves on.
--   I  Seen and Release.   J-W  App.
--
-- Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. The data
-- ---------------------------------------------------------------------------
-- The TV (choice N).
alter table admin_allowlist drop constraint if exists admin_allowlist_role_check;
alter table admin_allowlist add constraint admin_allowlist_role_check
  check (role in ('admin', 'desk', 'picker', 'handover', 'restock', 'inbound', 'print', 'tv'));

-- Over-60 s (choice F).
alter table kit_stock_settings add column if not exists alert_after_s int not null default 60;
alter table kit_stock_settings drop constraint if exists kit_stock_settings_alert_after_s_check;
alter table kit_stock_settings add constraint kit_stock_settings_alert_after_s_check
  check (alert_after_s between 20 and 600);

-- Offer rings (choices D, E).
alter table kit_tasks add column if not exists offer_rung_at timestamptz;      -- the last ring of the current offer
alter table kit_tasks add column if not exists offer_rung_to uuid;             -- the picker it rang
alter table kit_tasks add column if not exists offer_rung_until timestamptz;   -- when that offer runs out

create table if not exists kit_push_subs (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  endpoint text not null unique check (endpoint like 'https://%' and length(endpoint) <= 1000),
  p256dh text not null check (length(p256dh) <= 200),
  auth text not null check (length(auth) <= 100),
  app text not null check (app in ('v', 'admin')),
  device text check (length(device) <= 40),
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  fails int not null default 0
);
create index if not exists kit_push_subs_email_idx on kit_push_subs (email);
alter table kit_push_subs enable row level security;

create table if not exists kit_alerts (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  kind text not null check (kind in ('declined', 'overdue')),
  task_id uuid not null references kit_tasks (id) on delete cascade,
  order_id uuid not null references kit_orders (id) on delete cascade,
  picker_id uuid references kit_pickers (id),
  task_kind text not null,
  given_back boolean not null default false,
  started_at timestamptz,
  raised_at timestamptz not null default clock_timestamp(),
  rung_at timestamptz,
  rings int not null default 0,
  seen_by text,
  seen_label text,
  seen_at timestamptz,
  ended_at timestamptz,
  ended_how text check (ended_how in ('accepted', 'done', 'released', 'given-back', 'cancelled'))
);
create unique index if not exists kit_alerts_overdue_idx on kit_alerts (task_id, started_at) where kind = 'overdue';
create index if not exists kit_alerts_event_idx on kit_alerts (event_id, raised_at desc);
create index if not exists kit_alerts_task_idx on kit_alerts (task_id);
alter table kit_alerts enable row level security;

-- The sweep's throttle (choice C).
create table if not exists kit_push_state (
  event_id uuid primary key references events (id) on delete cascade,
  swept_at timestamptz not null default '-infinity'
);
alter table kit_push_state enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Words
-- ---------------------------------------------------------------------------
create or replace function kit_task_label(p_kind text) returns text as $$
  select case p_kind
    when 'bib' then 'BIB' when 'tshirt' then 'T-shirt' when 'pack' then 'Kit' when 'bag' then 'Bag'
    when 'bottle' then 'Bottle' when 'napkin' then 'Napkin' when 'clip' then 'Bib clips'
    when 'superhero' then 'SUPERHERO BIB' when 'special' then 'Special' else coalesce(p_kind, '') end
$$ language sql immutable;

-- A picker's name: kit_pickers.name, else the part of the email before @.
create or replace function kit_picker_label(p_picker uuid) returns text as $$
  select coalesce(nullif(trim(name), ''), split_part(email, '@', 1), 'A picker') from kit_pickers where id = p_picker
$$ language sql stable;

-- m:ss
create or replace function kit_mmss(p_secs numeric) returns text as $$
  select floor(greatest(p_secs, 0) / 60)::int || ':' || lpad((floor(greatest(p_secs, 0))::int % 60)::text, 2, '0')
$$ language sql immutable;

-- ---------------------------------------------------------------------------
-- 3. Subscriptions (choice B)
-- ---------------------------------------------------------------------------
create or replace function kit_push_subscribe(p_email text, p_endpoint text, p_p256dh text, p_auth text, p_app text,
                                              p_device text)
returns jsonb as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_end text := trim(coalesce(p_endpoint, ''));
begin
  if v_end not like 'https://%' or length(v_end) > 1000 or v_email = ''
     or coalesce(trim(p_p256dh), '') = '' or coalesce(trim(p_auth), '') = ''
     or length(p_p256dh) > 200 or length(p_auth) > 100 then
    return jsonb_build_object('ok', false, 'message', 'This browser''s alerts can''t be saved: try Chrome or Safari');
  end if;
  if p_app is null or p_app not in ('v', 'admin') then
    return jsonb_build_object('ok', false, 'message', 'Unknown app');
  end if;
  insert into kit_push_subs (email, endpoint, p256dh, auth, app, device)
  values (v_email, v_end, trim(p_p256dh), trim(p_auth), p_app, nullif(left(trim(coalesce(p_device, '')), 40), ''))
  on conflict (endpoint) do update
    set email = excluded.email, p256dh = excluded.p256dh, auth = excluded.auth, app = excluded.app,
        device = excluded.device, fails = 0;
  return jsonb_build_object('ok', true, 'message', 'Alerts are on for this phone');
end;
$$ language plpgsql;

create or replace function kit_push_unsubscribe(p_endpoint text) returns jsonb as $$
begin
  delete from kit_push_subs where endpoint = trim(coalesce(p_endpoint, ''));
  return jsonb_build_object('ok', true, 'message', 'Alerts are off for this phone');
end;
$$ language plpgsql;

-- What happened to each send: taken, gone (404 / 410: deleted), failed (deleted at the 5th failure in a row).
create or replace function kit_push_result(p_ok text[], p_gone text[], p_failed text[]) returns void as $$
begin
  update kit_push_subs set last_ok_at = clock_timestamp(), fails = 0 where endpoint = any (coalesce(p_ok, '{}'));
  delete from kit_push_subs where endpoint = any (coalesce(p_gone, '{}'));
  update kit_push_subs set fails = fails + 1 where endpoint = any (coalesce(p_failed, '{}'));
  delete from kit_push_subs where endpoint = any (coalesce(p_failed, '{}')) and fails >= 5;
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 4. Decline (choice F)
-- ---------------------------------------------------------------------------
-- 0047's decline, unchanged, then the alert.
create or replace function kit_task_decline(p_task uuid, p_email text) returns jsonb as $$
declare
  t kit_tasks;
  v_event uuid;
  res jsonb;
begin
  select * into t from kit_tasks where id = p_task;
  res := kit_decline_task(p_task, p_email);
  if t.id is null or not coalesce((res->>'ok')::boolean, false) then return res; end if;
  select event_id into v_event from kit_orders where id = t.order_id;
  update kit_alerts set ended_at = clock_timestamp(), ended_how = 'given-back'
  where task_id = t.id and kind = 'overdue' and ended_at is null;
  insert into kit_alerts (event_id, kind, task_id, order_id, picker_id, task_kind, given_back)
  values (v_event, 'declined', t.id, t.order_id, t.picker_id, t.kind, t.status = 'accepted');
  return res;
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 5. The sweep (choices C-H)
-- ---------------------------------------------------------------------------
-- An alert's title and body (no runner names).
create or replace function kit_alert_text(p_alert uuid) returns jsonb as $$
declare
  a kit_alerts;
  o kit_orders;
  v_hole text;
  v_after int;
  v_where text;
  v_who text;
begin
  select * into a from kit_alerts where id = p_alert;
  if not found then return null; end if;
  select * into o from kit_orders where id = a.order_id;
  select label into v_hole from kit_pigeonholes where id = o.pigeonhole_id;
  v_who := coalesce(kit_picker_label(a.picker_id), 'A picker');
  v_where := 'Desk ' || o.station || coalesce(' · ' || v_hole, '') || '. ';
  if a.kind = 'declined' then
    if o.kind = 'corporate' then
      return jsonb_build_object(
        'title', 'Declined: ' || kit_task_label(a.task_kind) || ' task of ' || o.code || coalesce(' ' || o.kit_group, ''),
        'body', v_who || case when a.given_back then ' gave it back' else ' declined it' end || ': back in the queue.');
    end if;
    return jsonb_build_object(
      'title', 'Declined: ' || kit_task_label(a.task_kind) || ' task of ' || o.code,
      'body', v_where || v_who || case when a.given_back then ' gave it back' else ' declined it' end
              || ': back in the queue.');
  end if;
  select alert_after_s into v_after from kit_stock_settings where event_id = a.event_id;
  return jsonb_build_object(
    'title', 'Over ' || coalesce(v_after, 60) || ' s: ' || kit_task_label(a.task_kind) || ' task of ' || o.code,
    'body', v_where || v_who || ' accepted it '
            || kit_mmss(extract(epoch from clock_timestamp() - a.started_at)) || ' ago.');
end;
$$ language plpgsql stable;

-- Every time-based job: alerts end and start, offers ring, rang-out pings, alerts ring. Answers the sends due.
create or replace function kit_push_sweep(p_event_id uuid, p_force boolean default false) returns jsonb as $$
declare
  v_now timestamptz := clock_timestamp();
  v_after int;
  v_n int;
  v_sends jsonb := '[]'::jsonb;
  v_ids uuid[];
  r record;
  v_text jsonb;
begin
  insert into kit_push_state (event_id) values (p_event_id) on conflict (event_id) do nothing;
  if coalesce(p_force, false) then
    update kit_push_state set swept_at = v_now where event_id = p_event_id;
  else
    update kit_push_state set swept_at = v_now where event_id = p_event_id and swept_at <= v_now - interval '2 seconds';
    get diagnostics v_n = row_count;
    if v_n = 0 then return jsonb_build_object('swept', false, 'sends', '[]'::jsonb); end if;
  end if;
  select coalesce((select alert_after_s from kit_stock_settings where event_id = p_event_id), 60) into v_after;

  -- 2. Alerts end.
  update kit_alerts a
  set ended_at = v_now, ended_how = case t.status when 'accepted' then 'accepted' when 'done' then 'done' else 'cancelled' end
  from kit_tasks t
  where a.event_id = p_event_id and a.kind = 'declined' and a.ended_at is null and t.id = a.task_id
    and t.status in ('accepted', 'done', 'cancelled');
  update kit_alerts a
  set ended_at = v_now, ended_how = case t.status when 'done' then 'done' when 'cancelled' then 'cancelled' else 'released' end
  from kit_tasks t
  where a.event_id = p_event_id and a.kind = 'overdue' and a.ended_at is null and t.id = a.task_id
    and (t.status <> 'accepted' or t.accepted_at is distinct from a.started_at);

  -- 3. Over-60 s: expo tasks (not special) accepted for alert_after_s, in the last 2 hours; one per acceptance.
  insert into kit_alerts (event_id, kind, task_id, order_id, picker_id, task_kind, started_at, raised_at)
  select p_event_id, 'overdue', t.id, t.order_id, t.picker_id, t.kind, t.accepted_at, v_now
  from kit_tasks t join kit_orders o on o.id = t.order_id
  where o.event_id = p_event_id and o.kind = 'expo' and t.kind <> 'special' and t.status = 'accepted'
    and t.accepted_at <= v_now - make_interval(secs => v_after)
    and t.accepted_at > v_now - interval '2 hours'
  on conflict (task_id, started_at) where kind = 'overdue' do nothing;

  -- 4. Offers ring: never rung in this offer, or rung 10 s ago or more.
  select coalesce(array_agg(t.id), '{}') into v_ids
  from kit_tasks t join kit_orders o on o.id = t.order_id
  where o.event_id = p_event_id and t.status = 'offered' and t.offer_expires_at > v_now
    and (t.offer_rung_at is null or t.offer_rung_at < t.offered_at or t.offer_rung_at <= v_now - interval '10 seconds');
  update kit_tasks set offer_rung_at = v_now, offer_rung_to = picker_id, offer_rung_until = offer_expires_at
  where id = any (v_ids);
  for r in
    select t.kind, t.offer_expires_at, o.code, o.kind as okind, o.station, o.kit_group, s.endpoint, s.p256dh, s.auth,
           s.app, t.id as task_id
    from kit_tasks t
    join kit_orders o on o.id = t.order_id
    join kit_pickers p on p.id = t.picker_id
    join kit_push_subs s on s.email = lower(p.email)
    where t.id = any (v_ids)
  loop
    v_sends := v_sends || jsonb_build_object(
      'endpoint', r.endpoint, 'p256dh', r.p256dh, 'auth', r.auth, 'ttl', 30,
      'payload', jsonb_build_object(
        'kind', 'offer',
        'title', 'New ' || kit_task_label(r.kind) || ' task',
        'body', r.code || case when r.okind = 'corporate' then coalesce(' ' || r.kit_group, '') else ' · Desk ' || r.station end
                || '. Open the app to accept: '
                || greatest(0, ceil(extract(epoch from r.offer_expires_at - v_now)))::int || ' s left.',
        'tag', 'offer-' || r.task_id,
        'url', case when r.app = 'admin' then '/admin/kit/picker' else '/v' end,
        'renotify', true));
  end loop;

  -- 5. Rang out: an offer that reached its end while that picker is now paused.
  for r in
    select t.id, t.offer_rung_to, t.offer_rung_until
    from kit_tasks t join kit_orders o on o.id = t.order_id
    where o.event_id = p_event_id and t.offer_rung_to is not null
      and not (t.status = 'offered' and t.picker_id = t.offer_rung_to)
  loop
    update kit_tasks set offer_rung_to = null, offer_rung_until = null where id = r.id;
    if r.offer_rung_until <= v_now
       and exists (select 1 from kit_pickers where id = r.offer_rung_to and not active) then
      select v_sends || coalesce(jsonb_agg(jsonb_build_object(
        'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'ttl', 30,
        'payload', jsonb_build_object(
          'kind', 'paused',
          'title', 'Offer ran out: you''re paused',
          'body', 'Open the app and tap Start when you''re ready.',
          'tag', 'paused-' || r.offer_rung_to,
          'url', case when s.app = 'admin' then '/admin/kit/picker' else '/v' end,
          'renotify', false))), '[]'::jsonb)
      into v_sends
      from kit_push_subs s join kit_pickers p on s.email = lower(p.email)
      where p.id = r.offer_rung_to;
    end if;
  end loop;

  -- 6. Alerts ring: neither seen nor ended, never rung or rung 10 s ago or more.
  for r in
    update kit_alerts a set rung_at = v_now, rings = rings + 1
    where a.event_id = p_event_id and a.seen_at is null and a.ended_at is null
      and (a.rung_at is null or a.rung_at <= v_now - interval '10 seconds')
    returning a.id, a.order_id
  loop
    v_text := kit_alert_text(r.id);
    select v_sends || coalesce(jsonb_agg(jsonb_build_object(
      'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'ttl', 60,
      'payload', jsonb_build_object(
        'kind', 'alert', 'alertId', r.id,
        'title', v_text->>'title', 'body', v_text->>'body',
        'tag', 'alert-' || r.id,
        'url', case when s.app = 'admin' then '/admin/kit/floor' else '/v' end,
        'renotify', true))), '[]'::jsonb)
    into v_sends
    from kit_push_subs s
    where s.email in (
      select lower(w.email) from admin_allowlist w where w.role = 'admin'
      union
      select lower(w.email) from admin_allowlist w join kit_orders o on o.id = r.order_id
      where w.role = 'desk' and o.kind = 'expo' and upper(w.desk) = upper(o.station));
  end loop;

  return jsonb_build_object('swept', true, 'sends', v_sends);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 6. Seen, Release, settings, the list (choice I)
-- ---------------------------------------------------------------------------
create or replace function kit_alert_seen(p_alert uuid, p_actor text, p_label text) returns jsonb as $$
declare
  a kit_alerts;
begin
  select * into a from kit_alerts where id = p_alert for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Alert not found'); end if;
  if a.seen_at is not null then
    return jsonb_build_object('ok', true, 'message', 'Already seen by ' || coalesce(a.seen_label, a.seen_by));
  end if;
  update kit_alerts
  set seen_by = lower(trim(coalesce(p_actor, ''))), seen_label = coalesce(nullif(trim(p_label), ''), p_actor),
      seen_at = clock_timestamp()
  where id = a.id;
  insert into kit_log (event_id, action, detail, actor)
  values (a.event_id, 'alert', 'seen ' || a.kind || ' ' || kit_task_label(a.task_kind) || ' task of '
          || (select code from kit_orders where id = a.order_id), p_actor);
  return jsonb_build_object('ok', true, 'message', 'Seen: the ringing stops');
end;
$$ language plpgsql;

create or replace function kit_alert_release(p_alert uuid, p_actor text) returns jsonb as $$
declare
  a kit_alerts;
  t kit_tasks;
  res jsonb;
begin
  select * into a from kit_alerts where id = p_alert for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Alert not found'); end if;
  if a.kind <> 'overdue' then
    return jsonb_build_object('ok', false, 'message', 'Only an over-60 s alert can be released');
  end if;
  select * into t from kit_tasks where id = a.task_id;
  if a.ended_at is not null or t.status is distinct from 'accepted' or t.accepted_at is distinct from a.started_at then
    return jsonb_build_object('ok', false, 'message', 'The task has already moved on');
  end if;
  res := kit_release_task(a.task_id, p_actor);
  if not coalesce((res->>'ok')::boolean, false) then return res; end if;
  update kit_alerts set ended_at = clock_timestamp(), ended_how = 'released' where id = a.id;
  insert into kit_log (event_id, action, detail, actor)
  values (a.event_id, 'alert', 'released ' || kit_task_label(a.task_kind) || ' task of '
          || (select code from kit_orders where id = a.order_id) || ' (over 60 s)', p_actor);
  return jsonb_build_object('ok', true, 'message', 'Released: the task goes to the next free picker');
end;
$$ language plpgsql;

create or replace function kit_alert_settings(p_event_id uuid, p_seconds int, p_admin text) returns jsonb as $$
declare
  v_old int;
begin
  if p_seconds is null or p_seconds not between 20 and 600 then
    return jsonb_build_object('ok', false, 'message', 'Alert after 20 to 600 seconds');
  end if;
  select alert_after_s into v_old from kit_stock_settings where event_id = p_event_id;
  if v_old = p_seconds then
    return jsonb_build_object('ok', true, 'message', 'Alerts already come after ' || p_seconds || ' s');
  end if;
  insert into kit_stock_settings (event_id, alert_after_s, updated_by, updated_at)
  values (p_event_id, p_seconds, p_admin, now())
  on conflict (event_id) do update
    set alert_after_s = excluded.alert_after_s, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'alert-settings', 'alerts after ' || p_seconds || ' s', p_admin);
  return jsonb_build_object('ok', true, 'message', 'Over-60 s alerts now come after ' || p_seconds || ' s');
end;
$$ language plpgsql;

-- The listed alerts (a declined one until Seen, an over-60 s one until it ends), newest first; one desk's when given.
create or replace function kit_alerts_open(p_event_id uuid, p_station text default null) returns jsonb as $$
  select jsonb_build_object(
    'afterS', coalesce((select alert_after_s from kit_stock_settings where event_id = p_event_id), 60),
    'alerts', coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'kind', a.kind, 'givenBack', a.given_back,
      'orderId', o.id, 'orderCode', o.code, 'orderKind', o.kind, 'company', o.kit_group, 'station', o.station,
      'hole', h.label, 'taskKind', a.task_kind, 'picker', kit_picker_label(a.picker_id),
      'raisedAt', a.raised_at, 'startedAt', a.started_at, 'rings', a.rings,
      'seenLabel', a.seen_label, 'seenAt', a.seen_at, 'ended', a.ended_at is not null,
      'ringing', a.seen_at is null and a.ended_at is null,
      'title', kit_alert_text(a.id)->>'title', 'body', kit_alert_text(a.id)->>'body')
      order by a.raised_at desc), '[]'::jsonb))
  from kit_alerts a
  join kit_orders o on o.id = a.order_id
  left join kit_pigeonholes h on h.id = o.pigeonhole_id
  where a.event_id = p_event_id
    and ((a.kind = 'declined' and a.seen_at is null) or (a.kind = 'overdue' and a.ended_at is null))
    and (p_station is null or (o.kind = 'expo' and upper(o.station) = upper(p_station)))
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 7. Rights
-- ---------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_task_label(text)',
    'kit_picker_label(uuid)',
    'kit_mmss(numeric)',
    'kit_push_subscribe(text, text, text, text, text, text)',
    'kit_push_unsubscribe(text)',
    'kit_push_result(text[], text[], text[])',
    'kit_task_decline(uuid, text)',
    'kit_alert_text(uuid)',
    'kit_push_sweep(uuid, boolean)',
    'kit_alert_seen(uuid, text, text)',
    'kit_alert_release(uuid, text)',
    'kit_alert_settings(uuid, int, text)',
    'kit_alerts_open(uuid, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
