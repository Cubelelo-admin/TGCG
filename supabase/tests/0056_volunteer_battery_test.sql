-- Test script for 0056_volunteer_battery.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it checks the volunteer battery:
--   - the table and the sweep's clock;
--   - reports: Android level and charging, an iPhone has no level, bad values;
--   - under 10% and not charging: no task offered; charging: offered at once; a task already accepted is kept;
--     a level older than 10 minutes counts for nothing;
--   - the pushes: under 20% to that phone and the admins, again only after an hour, again at once after a charge;
--     an iPhone's hourly "check your battery"; the 20 s throttle;
--   - rights.
-- Test rows use names starting "Test 0056", desk TB, volunteers test0056-…@test.local and push endpoints
-- https://push.test/0056/… (nothing is sent: the sweep only answers what to send). Live pickers are paused and live
-- open expo orders set cancelled for the run. Everything is rolled back.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change
-- (order and registration codes skip a few numbers).
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

create or replace function pg_temp.ep(p text) returns text language sql as $$
  select 'https://push.test/0056/' || p
$$;

-- The sweep's sends to one test endpoint.
create or replace function pg_temp.to(p_sweep jsonb, p_ep text) returns jsonb language sql as $$
  select coalesce(jsonb_agg(s), '[]'::jsonb) from jsonb_array_elements(p_sweep->'sends') s
  where s->>'endpoint' = pg_temp.ep(p_ep)
$$;

do $$
declare
  ev uuid;
  cat uuid;
  who text := 'test0056';
  pa text := 'test0056-a@test.local';
  pi text := 'test0056-i@test.local';
  dsk text := 'test0056-desk@test.local';
  adm text := 'test0056-admin@test.local';
  res jsonb;
  sw jsonb;
  r1 uuid;
  t1 uuid;
  v_txt text;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id into cat from ticket_categories
  where event_id = ev and bib_prefix is not null and not hidden_from_picker and bib_fixed_label is null
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no race category'; end if;

  -- The run's own world (all rolled back).
  update kit_pickers set active = false where event_id = ev;
  update kit_orders set status = 'cancelled' where event_id = ev and kind = 'expo' and status in ('picking', 'ready');
  res := kit_setup_desks(ev, array['TB'], 3, who);
  if not (res->>'ok')::boolean then raise exception 'TEST REPORT: cannot run, desks: %', res; end if;
  delete from admin_allowlist where email in (pa, pi, dsk, adm);
  insert into admin_allowlist (email, role, desk)
  values (pa, 'picker', null), (pi, 'picker', null), (dsk, 'desk', 'TB'), (adm, 'admin', null);
  perform kit_push_subscribe(e, pg_temp.ep(split_part(split_part(e, '@', 1), 'test0056-', 2)), 'p256-key', 'auth-key',
                             case when e = adm then 'admin' else 'v' end, 'Android')
  from unnest(array[pa, pi, dsk, adm]) e;

  -- -------------------------------------------------------------------------------------------- 1. Shape
  out := out || pg_temp.chk('new table kit_battery, RLS on',
    exists (select 1 from pg_class where relname = 'kit_battery' and relrowsecurity), null);
  out := out || pg_temp.chk('kit_push_state.battery_swept_at',
    exists (select 1 from information_schema.columns where table_name = 'kit_push_state'
            and column_name = 'battery_swept_at'), null);

  -- -------------------------------------------------------------------------------------------- 2. Reports
  res := kit_battery_report(ev, ' Test0056-A@test.local', 'android', 50, false);
  out := out || pg_temp.chk('Android 50%: stored by lower-case email, not low, not blocked',
    (res->>'ok')::boolean and (res->>'level')::int = 50 and not (res->>'low')::boolean
    and not (res->>'blocked')::boolean
    and exists (select 1 from kit_battery where event_id = ev and email = pa and level = 50 and device = 'android'), res);
  res := kit_battery_report(ev, dsk, 'nokia', 150, null);
  out := out || pg_temp.chk('an unknown device is other; a level over 100 is no level',
    res->>'device' = 'other' and res->'level' = 'null'::jsonb, res);
  res := kit_battery_report(ev, pi, 'iphone', 40, false);
  out := out || pg_temp.chk('an iPhone keeps no level, and waits an hour for its first reminder',
    res->>'device' = 'iphone' and res->'level' = 'null'::jsonb
    and (select check_pushed_at > now() - interval '1 minute' from kit_battery where event_id = ev and email = pi), res);
  res := kit_battery_report(ev, '', 'android', 50, false);
  out := out || pg_temp.chk('no email refused', not (res->>'ok')::boolean, res);
  res := kit_battery_report(ev, pa, 'android', 15, false);
  out := out || pg_temp.chk('15%, not charging: low, not blocked',
    (res->>'low')::boolean and not (res->>'blocked')::boolean, res);
  res := kit_battery_report(ev, pa, 'android', 15, true);
  out := out || pg_temp.chk('15%, charging: not low', not (res->>'low')::boolean, res);

  -- -------------------------------------------------------------------------------------------- 3. No task under 10%
  perform kit_picker_set_active(ev, pa, 'Test 0056 A', true, array['bib']);
  res := kit_battery_report(ev, pa, 'android', 8, false);
  out := out || pg_temp.chk('8%, not charging: blocked', (res->>'blocked')::boolean
    and kit_battery_blocked(ev, pa), res);
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag, kit_channel)
  values (ev, cat, 'paid', 0, 'Test 0056 Runner', 'manual', true, true, true, false, false, 'expo')
  returning id into r1;
  res := kit_desk_order(ev, array[r1], 'TB', who);
  if not coalesce((res->>'ok')::boolean, false) then raise exception 'TEST REPORT: cannot run, order: %', res; end if;
  perform kit_dispatch(ev);
  select id into t1 from kit_tasks where order_id = (res->>'orderId')::uuid and kind = 'bib';
  out := out || pg_temp.chk('the BIB task is not offered to the blocked picker',
    (select status = 'queued' and picker_id is null from kit_tasks where id = t1), null);
  res := kit_battery_report(ev, pa, 'android', 8, true);
  out := out || pg_temp.chk('8%, charging: not blocked, and the task is offered at once',
    not (res->>'blocked')::boolean
    and (select status = 'offered' and picker_id = (select id from kit_pickers where event_id = ev and email = pa)
         from kit_tasks where id = t1), res);
  res := kit_accept_task(t1, pa);
  res := kit_battery_report(ev, pa, 'android', 5, false);
  out := out || pg_temp.chk('5% with a task accepted: blocked, the task stays theirs',
    (res->>'blocked')::boolean and (select status = 'accepted' from kit_tasks where id = t1)
    and (select current_task_id = t1 from kit_pickers where event_id = ev and email = pa), res);
  update kit_battery set reported_at = now() - interval '11 minutes' where event_id = ev and email = pa;
  out := out || pg_temp.chk('a level older than 10 minutes blocks nothing', not kit_battery_blocked(ev, pa), null);

  -- -------------------------------------------------------------------------------------------- 4. Pushes
  perform kit_battery_report(ev, pa, 'android', 15, false);
  sw := kit_battery_sweep(ev, true);
  out := out || pg_temp.chk('low: one push to that phone',
    jsonb_array_length(pg_temp.to(sw, 'a')) = 1
    and pg_temp.to(sw, 'a')->0->'payload'->>'title' = 'Battery 15%: charge your phone'
    and pg_temp.to(sw, 'a')->0->'payload'->>'kind' = 'battery', sw);
  out := out || pg_temp.chk('low: one push to the admin, with the user ID and role, opening the floor board',
    jsonb_array_length(pg_temp.to(sw, 'admin')) = 1
    and pg_temp.to(sw, 'admin')->0->'payload'->>'title' = 'Low battery: test0056-a 15%'
    and pg_temp.to(sw, 'admin')->0->'payload'->>'body' = 'Picker · under 20%'
    and pg_temp.to(sw, 'admin')->0->'payload'->>'url' = '/admin/kit/floor', sw);
  out := out || pg_temp.chk('low: nothing to the desk volunteer', jsonb_array_length(pg_temp.to(sw, 'desk')) = 0, sw);
  sw := kit_battery_sweep(ev, true);
  out := out || pg_temp.chk('still low: not again within the hour', jsonb_array_length(pg_temp.to(sw, 'a')) = 0, sw);
  update kit_battery set low_pushed_at = now() - interval '61 minutes' where event_id = ev and email = pa;
  sw := kit_battery_sweep(ev, true);
  out := out || pg_temp.chk('still low an hour later: again', jsonb_array_length(pg_temp.to(sw, 'a')) = 1, sw);
  perform kit_battery_report(ev, pa, 'android', 22, false);
  out := out || pg_temp.chk('22%: the low clock clears',
    (select low_pushed_at is null from kit_battery where event_id = ev and email = pa), null);
  perform kit_battery_report(ev, pa, 'android', 7, false);
  sw := kit_battery_sweep(ev, true);
  out := out || pg_temp.chk('dropped again to 7%: at once, saying no new tasks',
    pg_temp.to(sw, 'a')->0->'payload'->>'body' = 'Under 10%: no new tasks until it charges.'
    and pg_temp.to(sw, 'admin')->0->'payload'->>'body' = 'Picker · gets no new tasks until charged', sw);
  update kit_battery set reported_at = now() - interval '11 minutes', low_pushed_at = null
  where event_id = ev and email = pa;
  sw := kit_battery_sweep(ev, true);
  out := out || pg_temp.chk('a stale low level: no push', jsonb_array_length(pg_temp.to(sw, 'a')) = 0, sw);

  sw := kit_battery_sweep(ev, true);
  out := out || pg_temp.chk('iPhone: no reminder in its first hour', jsonb_array_length(pg_temp.to(sw, 'i')) = 0, sw);
  update kit_battery set check_pushed_at = now() - interval '61 minutes' where event_id = ev and email = pi;
  sw := kit_battery_sweep(ev, true);
  out := out || pg_temp.chk('iPhone after an hour: "Check your battery", a picker told to pause under 10%',
    jsonb_array_length(pg_temp.to(sw, 'i')) = 1
    and pg_temp.to(sw, 'i')->0->'payload'->>'title' = 'Check your battery'
    and pg_temp.to(sw, 'i')->0->'payload'->>'body' = 'Under 10%? Open the app, tap Pause and charge your phone.', sw);
  sw := kit_battery_sweep(ev, true);
  out := out || pg_temp.chk('iPhone: not again within the hour', jsonb_array_length(pg_temp.to(sw, 'i')) = 0, sw);
  sw := kit_battery_sweep(ev);
  out := out || pg_temp.chk('the sweep runs at most once per 20 s', not (sw->>'swept')::boolean, sw);

  -- -------------------------------------------------------------------------------------------- 5. Rights
  select coalesce(jsonb_agg(fn.sig), '[]'::jsonb) into res
  from (values
    ('kit_battery_blocked(uuid, text)'),
    ('kit_battery_report(uuid, text, text, int, boolean)'),
    ('kit_battery_sweep(uuid, boolean)'),
    ('kit_dispatch(uuid)')) fn(sig)
  where case when to_regprocedure(fn.sig) is null then true
             else not has_function_privilege('service_role', fn.sig, 'execute')
                  or has_function_privilege('anon', fn.sig, 'execute')
                  or has_function_privilege('authenticated', fn.sig, 'execute') end;
  out := out || pg_temp.chk('the new and replaced functions: service role only (4)', res = '[]'::jsonb, res);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
