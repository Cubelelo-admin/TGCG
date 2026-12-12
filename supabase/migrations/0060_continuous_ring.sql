-- Continuous ring (plan: docs/continuous-ring-plan.md, approved 11 Dec 2026).
--
-- A task offer rings until the picker accepts or declines it: offers no longer run out after 60 s. With the phone
-- locked, the sweep re-rings an offer about every 5 s (was 10 s), each ring with its own notification tag. An offer
-- that has rung alert_after_s (default 60) with no answer raises a "Not answered" alert to the admins and the order's
-- desk volunteers, which rings until Seen; Release on it pauses the picker and passes the task on. The picker
-- practice keeps its ring going through a small practice-only table, so the stop works on any server instance.
--
--   kit_alerts            kind 'unanswered'; ended_how 'declined'; one unanswered alert per offer (unique index).
--   kit_tasks             standing offers lose their end (offer_expires_at, offer_rung_until = null).
--   kit_practice_rings    new: one practice ring per email (started_at, stopped_at).
--   replaced              kit_dispatch (0056's, without the run-out), kit_accept_task (0030's, without "Too late"),
--                         kit_alert_text, kit_push_sweep, kit_alert_release, kit_alerts_open (0053's, plus unanswered).
--   new                   kit_practice_ring_start, kit_practice_ring_live, kit_practice_ring_stop.
--
-- Choices (plan): A no end = offer_expires_at null.  B re-ring when the last ring is 4 s old (the sweep runs at most
-- every 2 s: a ring every 4-6 s).  C a tag per ring: offer-<task>-<epoch ms>.  D offer push TTL 10 s.  E "Open the app
-- to accept or decline."  F-G the Not answered alert.  K the practice ring table.
--
-- Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. The data
-- ---------------------------------------------------------------------------
alter table kit_alerts drop constraint if exists kit_alerts_kind_check;
alter table kit_alerts add constraint kit_alerts_kind_check check (kind in ('declined', 'overdue', 'unanswered'));
alter table kit_alerts drop constraint if exists kit_alerts_ended_how_check;
alter table kit_alerts add constraint kit_alerts_ended_how_check
  check (ended_how in ('accepted', 'done', 'released', 'given-back', 'cancelled', 'declined'));
create unique index if not exists kit_alerts_unanswered_idx on kit_alerts (task_id, started_at) where kind = 'unanswered';

-- Offers standing now lose their end (choice A).
update kit_tasks set offer_expires_at = null, offer_rung_until = null
where status = 'offered' and (offer_expires_at is not null or offer_rung_until is not null);

-- The practice ring (choice K): the latest run per email; a new Start replaces it.
create table if not exists kit_practice_rings (
  email text primary key check (email = lower(email) and email <> ''),
  started_at timestamptz not null,
  stopped_at timestamptz
);
alter table kit_practice_rings enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Offers have no end
-- ---------------------------------------------------------------------------
-- 0056's kit_dispatch without the run-out (offers nobody took within 60 s went back to the queue and paused the
-- picker). An offer now stands until it is accepted, declined or released.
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
      set status = 'offered', picker_id = v_picker, offered_at = now(), offer_expires_at = null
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
      set status = 'offered', picker_id = v_picker, offered_at = now(), offer_expires_at = null
      where id = t.id;
      update kit_pickers set current_task_id = t.id where id = v_picker;
      v_offers := v_offers + 1;
    end if;
  end loop;

  return v_offers;
end;
$$ language plpgsql;

-- 0030's kit_accept_task without "Too late: the offer expired".
create or replace function kit_accept_task(p_task uuid, p_email text)
returns jsonb as $$
declare
  v_task kit_tasks;
  v_picker kit_pickers;
begin
  select * into v_task from kit_tasks where id = p_task for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Task not found'); end if;
  select * into v_picker from kit_pickers where id = v_task.picker_id;

  if v_task.status = 'accepted' and v_picker.email = lower(trim(p_email)) then
    return jsonb_build_object('ok', true, 'message', 'Already accepted');
  end if;
  if v_task.status <> 'offered' or v_picker.email is distinct from lower(trim(p_email)) then
    return jsonb_build_object('ok', false, 'message', 'This task is no longer offered to you');
  end if;

  update kit_tasks set status = 'accepted', accepted_at = now() where id = p_task;
  return jsonb_build_object('ok', true, 'message', 'Accepted');
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 3. The Not answered alert (choices F, G)
-- ---------------------------------------------------------------------------
-- 0053's, plus the unanswered words.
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
  if a.kind = 'unanswered' then
    return jsonb_build_object(
      'title', 'Not answered: ' || kit_task_label(a.task_kind) || ' task of ' || o.code
               || case when o.kind = 'corporate' then coalesce(' ' || o.kit_group, '') else '' end,
      'body', case when o.kind = 'corporate' then '' else v_where end || v_who || ' hasn''t answered: ringing '
              || kit_mmss(extract(epoch from clock_timestamp() - a.started_at)) || '.');
  end if;
  select alert_after_s into v_after from kit_stock_settings where event_id = a.event_id;
  return jsonb_build_object(
    'title', 'Over ' || coalesce(v_after, 60) || ' s: ' || kit_task_label(a.task_kind) || ' task of ' || o.code,
    'body', v_where || v_who || ' accepted it '
            || kit_mmss(extract(epoch from clock_timestamp() - a.started_at)) || ' ago.');
end;
$$ language plpgsql stable;

-- ---------------------------------------------------------------------------
-- 4. The sweep (choices B-F)
-- ---------------------------------------------------------------------------
-- 0053's, with: Not answered alerts end and start; offers ring with no end, every 4 s or more, a tag per ring.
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
  -- Not answered: ends when the task is no longer that offer. Accepted by that picker: accepted; cancelled:
  -- cancelled; the picker still active: they declined it; else they were paused (released).
  update kit_alerts a
  set ended_at = v_now, ended_how = case
        when t.status in ('accepted', 'done') and t.picker_id = a.picker_id then 'accepted'
        when t.status = 'cancelled' then 'cancelled'
        when exists (select 1 from kit_pickers p where p.id = a.picker_id and p.active) then 'declined'
        else 'released' end
  from kit_tasks t
  where a.event_id = p_event_id and a.kind = 'unanswered' and a.ended_at is null and t.id = a.task_id
    and not (t.status = 'offered' and t.picker_id = a.picker_id and t.offered_at = a.started_at);

  -- 3. Over-60 s: expo tasks (not special) accepted for alert_after_s, in the last 2 hours; one per acceptance.
  insert into kit_alerts (event_id, kind, task_id, order_id, picker_id, task_kind, started_at, raised_at)
  select p_event_id, 'overdue', t.id, t.order_id, t.picker_id, t.kind, t.accepted_at, v_now
  from kit_tasks t join kit_orders o on o.id = t.order_id
  where o.event_id = p_event_id and o.kind = 'expo' and t.kind <> 'special' and t.status = 'accepted'
    and t.accepted_at <= v_now - make_interval(secs => v_after)
    and t.accepted_at > v_now - interval '2 hours'
  on conflict (task_id, started_at) where kind = 'overdue' do nothing;
  -- Not answered (0060, choice F): offers (expo and corporate) standing alert_after_s, made in the last 2 hours;
  -- one per offer.
  insert into kit_alerts (event_id, kind, task_id, order_id, picker_id, task_kind, started_at, raised_at)
  select p_event_id, 'unanswered', t.id, t.order_id, t.picker_id, t.kind, t.offered_at, v_now
  from kit_tasks t join kit_orders o on o.id = t.order_id
  where o.event_id = p_event_id and t.status = 'offered' and t.picker_id is not null
    and t.offered_at <= v_now - make_interval(secs => v_after)
    and t.offered_at > v_now - interval '2 hours'
  on conflict (task_id, started_at) where kind = 'unanswered' do nothing;

  -- 4. Offers ring (0060): no end; never rung in this offer, or rung 4 s ago or more (choice B).
  select coalesce(array_agg(t.id), '{}') into v_ids
  from kit_tasks t join kit_orders o on o.id = t.order_id
  where o.event_id = p_event_id and t.status = 'offered'
    and (t.offer_rung_at is null or t.offer_rung_at < t.offered_at or t.offer_rung_at <= v_now - interval '4 seconds');
  update kit_tasks set offer_rung_at = v_now, offer_rung_to = picker_id, offer_rung_until = null
  where id = any (v_ids);
  for r in
    select t.kind, o.code, o.kind as okind, o.station, o.kit_group, s.endpoint, s.p256dh, s.auth, s.app,
           t.id as task_id
    from kit_tasks t
    join kit_orders o on o.id = t.order_id
    join kit_pickers p on p.id = t.picker_id
    join kit_push_subs s on s.email = lower(p.email)
    where t.id = any (v_ids)
  loop
    v_sends := v_sends || jsonb_build_object(
      'endpoint', r.endpoint, 'p256dh', r.p256dh, 'auth', r.auth, 'ttl', 10,
      'payload', jsonb_build_object(
        'kind', 'offer',
        'title', 'New ' || kit_task_label(r.kind) || ' task',
        'body', r.code || case when r.okind = 'corporate' then coalesce(' ' || r.kit_group, '') else ' · Desk ' || r.station end
                || '. Open the app to accept or decline.',
        'tag', 'offer-' || r.task_id || '-' || floor(extract(epoch from v_now) * 1000)::bigint,
        'url', case when r.app = 'admin' then '/admin/kit/picker' else '/v' end,
        'renotify', true));
  end loop;

  -- 5. Rang out (0053): an offer that reached its end while that picker is now paused. Offers have no end now, so
  --    this only clears offer_rung_to; kept so an offer rung before 0060 is cleared the same way.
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

-- 0053's, plus Release on a Not answered alert while that offer still stands.
create or replace function kit_alert_release(p_alert uuid, p_actor text) returns jsonb as $$
declare
  a kit_alerts;
  t kit_tasks;
  res jsonb;
begin
  select * into a from kit_alerts where id = p_alert for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Alert not found'); end if;
  if a.kind not in ('overdue', 'unanswered') then
    return jsonb_build_object('ok', false, 'message', 'Only an over-60 s or a not answered alert can be released');
  end if;
  select * into t from kit_tasks where id = a.task_id;
  if a.ended_at is not null
     or (a.kind = 'overdue' and (t.status is distinct from 'accepted' or t.accepted_at is distinct from a.started_at))
     or (a.kind = 'unanswered' and (t.status is distinct from 'offered' or t.picker_id is distinct from a.picker_id
                                    or t.offered_at is distinct from a.started_at)) then
    return jsonb_build_object('ok', false, 'message', 'The task has already moved on');
  end if;
  res := kit_release_task(a.task_id, p_actor);
  if not coalesce((res->>'ok')::boolean, false) then return res; end if;
  update kit_alerts set ended_at = clock_timestamp(), ended_how = 'released' where id = a.id;
  insert into kit_log (event_id, action, detail, actor)
  values (a.event_id, 'alert', 'released ' || kit_task_label(a.task_kind) || ' task of '
          || (select code from kit_orders where id = a.order_id)
          || case when a.kind = 'unanswered' then ' (not answered)' else ' (over 60 s)' end, p_actor);
  return jsonb_build_object('ok', true, 'message', 'Released: the task goes to the next free picker');
end;
$$ language plpgsql;

-- 0053's, listing a Not answered alert until it ends, as an over-60 s one.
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
    and ((a.kind = 'declined' and a.seen_at is null) or (a.kind in ('overdue', 'unanswered') and a.ended_at is null))
    and (p_station is null or (o.kind = 'expo' and upper(o.station) = upper(p_station)))
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 5. The practice ring (choice K)
-- ---------------------------------------------------------------------------
-- A new run for this email: answers its start time (the run's key), or null for an empty email.
create or replace function kit_practice_ring_start(p_email text) returns timestamptz as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_at timestamptz := clock_timestamp();
begin
  if v_email = '' then return null; end if;
  insert into kit_practice_rings (email, started_at, stopped_at) values (v_email, v_at, null)
  on conflict (email) do update set started_at = excluded.started_at, stopped_at = null;
  return v_at;
end;
$$ language plpgsql;

-- True while that run is the email's latest, not stopped and under 75 s old.
create or replace function kit_practice_ring_live(p_email text, p_started timestamptz) returns boolean as $$
  select exists (
    select 1 from kit_practice_rings
    where email = lower(trim(coalesce(p_email, ''))) and started_at = p_started and stopped_at is null
      and clock_timestamp() < started_at + interval '75 seconds')
$$ language sql volatile;

create or replace function kit_practice_ring_stop(p_email text) returns void as $$
  update kit_practice_rings set stopped_at = clock_timestamp()
  where email = lower(trim(coalesce(p_email, ''))) and stopped_at is null
$$ language sql;

-- ---------------------------------------------------------------------------
-- 6. Rights
-- ---------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_dispatch(uuid)',
    'kit_accept_task(uuid, text)',
    'kit_alert_text(uuid)',
    'kit_push_sweep(uuid, boolean)',
    'kit_alert_release(uuid, text)',
    'kit_alerts_open(uuid, text)',
    'kit_practice_ring_start(text)',
    'kit_practice_ring_live(text, timestamptz)',
    'kit_practice_ring_stop(text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
