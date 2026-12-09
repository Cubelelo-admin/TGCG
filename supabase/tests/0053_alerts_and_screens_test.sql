-- Test script for 0053_alerts_and_screens.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it checks:
--   - role tv, the new columns and tables, the frozen functions still there;
--   - push subscriptions: save, move to another email, refusals, gone and failed endpoints;
--   - the sweep's throttle;
--   - offers ring every 10 s while they stand, and stop when accepted or run out;
--   - over-60 s alerts: raised once per acceptance, ring the desk and the admins, Seen, Release;
--   - rang out: one "you're paused" push;
--   - declined alerts: given back, who they ring, they stop when the task is accepted again, listed until Seen;
--   - corporate: a decline rings the admins only, no over-60 s alert;
--   - the alert setting, and the 2-hour window;
--   - rights.
-- Test rows use names starting "Test 0053", company "Test 0053 Co", desks TY and TZ, pickers
-- test0053-a/b/c@test.local, desk volunteers test0053-desk-ty/-tz@test.local, admin test0053-admin@test.local and
-- endpoints https://push.test/0053/<who>. Live pickers are paused, live open expo orders cancelled and live corporate
-- orders out of packing for the run. Sends are checked by the test endpoints only.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change.
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

create or replace function pg_temp.no(p_res jsonb, p_message text) returns boolean language sql as $$
  select not coalesce((p_res->>'ok')::boolean, true) and p_res->>'message' = p_message
$$;

create or replace function pg_temp.yes(p_res jsonb, p_message text) returns boolean language sql as $$
  select coalesce((p_res->>'ok')::boolean, false) and p_res->>'message' = p_message
$$;

create or replace function pg_temp.ep(p_who text) returns text language sql as $$
  select 'https://push.test/0053/' || p_who
$$;

-- The sends of a sweep to one test endpoint.
create or replace function pg_temp.to(p_res jsonb, p_who text) returns jsonb language sql as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(p_res->'sends') x
  where x->>'endpoint' = 'https://push.test/0053/' || p_who
$$;

-- A sweep as a poll makes it, the throttle set back first.
create or replace function pg_temp.sweep(p_event uuid) returns jsonb language plpgsql as $$
begin
  update kit_push_state set swept_at = '-infinity' where event_id = p_event;
  return kit_push_sweep(p_event);
end $$;

-- A task out of the way: cancelled, its picker free and paused.
create or replace function pg_temp.free(p_task uuid) returns void language sql as $$
  update kit_tasks set status = 'cancelled' where id = p_task;
  update kit_pickers set current_task_id = null, active = false where current_task_id = p_task;
$$;

-- A paid test runner (BIB only, or a corporate runner with a kit). Returns the id.
create or replace function pg_temp.reg(p_event uuid, p_cat uuid, p_name text, p_group text default null)
returns uuid language plpgsql as $$
declare
  v uuid;
begin
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag,
                             kit_channel, kit_group)
  values (p_event, p_cat, 'paid', 0, p_name, 'manual', 'M', true, true, p_group is null, false, p_group is not null,
          case when p_group is null then 'expo' else 'corporate' end, p_group)
  returning id into v;
  return v;
end $$;

-- An expo order of one BIB runner at desk TY, dispatched. Returns the BIB task.
create or replace function pg_temp.order1(p_event uuid, p_reg uuid) returns uuid language plpgsql as $$
declare
  res jsonb;
  v uuid;
begin
  res := kit_desk_order(p_event, array[p_reg], 'TY', 'test0053');
  if not coalesce((res->>'ok')::boolean, false) then raise exception 'TEST REPORT: cannot run, order: %', res; end if;
  perform kit_dispatch(p_event);
  select id into v from kit_tasks where order_id = (res->>'orderId')::uuid and kind = 'bib';
  return v;
end $$;

do $$
declare
  ev uuid;
  cat uuid;
  who text := 'test0053';
  pa text := 'test0053-a@test.local';
  pb text := 'test0053-b@test.local';
  pc text := 'test0053-c@test.local';
  dty text := 'test0053-desk-ty@test.local';
  dtz text := 'test0053-desk-tz@test.local';
  adm text := 'test0053-admin@test.local';
  grp text := 'Test 0053 Co';
  res jsonb;
  sw jsonb;
  s jsonb;
  v_n int;
  aid uuid; aid2 uuid;
  idA uuid; idB uuid;
  r1 uuid; r2 uuid; r3 uuid; r4 uuid; r5 uuid;
  t1 uuid; t2 uuid; t3 uuid; t4 uuid; t5 uuid; tc uuid;
  c1 text; c3 text; c4 text; cc text;
  oc uuid;
  out text := '';
  v_fails int;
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
  update kit_orders set status = 'ready' where event_id = ev and kind = 'corporate' and status = 'picking';
  res := kit_setup_desks(ev, array['TY', 'TZ'], 4, who);
  if not (res->>'ok')::boolean then raise exception 'TEST REPORT: cannot run, desks: %', res; end if;
  perform kit_alert_settings(ev, 60, who);
  delete from admin_allowlist where email in (dty, dtz, adm, 'test0053-tv@test.local');
  insert into admin_allowlist (email, role, desk) values (dty, 'desk', 'TY'), (dtz, 'desk', 'TZ'), (adm, 'admin', null);
  perform kit_push_subscribe(e, pg_temp.ep(split_part(split_part(e, '@', 1), 'test0053-', 2)), 'p256-key', 'auth-key',
                             case when e = adm then 'admin' else 'v' end, 'Android')
  from unnest(array[pa, pb, pc, dty, dtz, adm]) e;
  r1 := pg_temp.reg(ev, cat, 'Test 0053 Offer');
  r2 := pg_temp.reg(ev, cat, 'Test 0053 Lapse');
  r3 := pg_temp.reg(ev, cat, 'Test 0053 Decline');
  r4 := pg_temp.reg(ev, cat, 'Test 0053 Ninety');
  r5 := pg_temp.reg(ev, cat, 'Test 0053 Old');
  perform pg_temp.reg(ev, cat, 'Test 0053 Co 1', grp);

  -- -------------------------------------------------------------------------------------------- 1. Shape
  insert into admin_allowlist (email, role) values ('test0053-tv@test.local', 'tv');
  out := out || pg_temp.chk('role tv accepted', true, null);
  out := out || pg_temp.chk('new columns: alert_after_s, offer_rung_at, _to, _until',
    (select count(*) from information_schema.columns where table_schema = 'public'
     and (table_name, column_name) in (('kit_stock_settings', 'alert_after_s'), ('kit_tasks', 'offer_rung_at'),
                                       ('kit_tasks', 'offer_rung_to'), ('kit_tasks', 'offer_rung_until'))) = 4, null);
  out := out || pg_temp.chk('new tables with RLS on: kit_push_subs, kit_alerts, kit_push_state',
    (select count(*) from pg_class where relname in ('kit_push_subs', 'kit_alerts', 'kit_push_state')
     and relrowsecurity) = 3, null);
  out := out || pg_temp.chk('one over-60 s alert per acceptance (unique index)',
    exists (select 1 from pg_indexes where indexname = 'kit_alerts_overdue_idx' and indexdef like '%UNIQUE%'), null);
  out := out || pg_temp.chk('the frozen functions are still there',
    to_regprocedure('kit_decline_task(uuid, text)') is not null
    and to_regprocedure('kit_release_task(uuid, text)') is not null
    and to_regprocedure('kit_dispatch(uuid)') is not null, null);

  -- -------------------------------------------------------------------------------------------- 2. Subscriptions
  res := kit_push_subscribe('Test0053-X@test.local ', pg_temp.ep('x'), 'k', 'a', 'v', 'iPhone');
  out := out || pg_temp.chk('subscribe: saved, email lower case',
    pg_temp.yes(res, 'Alerts are on for this phone')
    and exists (select 1 from kit_push_subs where endpoint = pg_temp.ep('x') and email = 'test0053-x@test.local'
                and device = 'iPhone'), res);
  res := kit_push_subscribe('test0053-y@test.local', pg_temp.ep('x'), 'k2', 'a2', 'v', 'iPhone');
  out := out || pg_temp.chk('subscribe: the same phone under another email moves to them',
    (res->>'ok')::boolean and (select count(*) = 1 and min(email) = 'test0053-y@test.local' and min(p256dh) = 'k2'
                              from kit_push_subs where endpoint = pg_temp.ep('x')), res);
  res := kit_push_subscribe('test0053-y@test.local', 'http://push.test/0053/x', 'k', 'a', 'v', null);
  out := out || pg_temp.chk('subscribe: not https refused',
    pg_temp.no(res, 'This browser''s alerts can''t be saved: try Chrome or Safari'), res);
  res := kit_push_subscribe('test0053-y@test.local', pg_temp.ep('x2'), 'k', '', 'v', null);
  out := out || pg_temp.chk('subscribe: a key missing refused',
    pg_temp.no(res, 'This browser''s alerts can''t be saved: try Chrome or Safari'), res);
  res := kit_push_subscribe('test0053-y@test.local', pg_temp.ep('x2'), 'k', 'a', 'tv', null);
  out := out || pg_temp.chk('subscribe: an unknown app refused', pg_temp.no(res, 'Unknown app'), res);
  perform kit_push_result(null, array[pg_temp.ep('x')], null);
  out := out || pg_temp.chk('result: a gone endpoint is deleted',
    not exists (select 1 from kit_push_subs where endpoint = pg_temp.ep('x')), null);
  perform kit_push_subscribe('test0053-y@test.local', pg_temp.ep('z'), 'k', 'a', 'v', null);
  for i in 1 .. 4 loop perform kit_push_result(null, null, array[pg_temp.ep('z')]); end loop;
  out := out || pg_temp.chk('result: 4 failures kept',
    (select fails = 4 from kit_push_subs where endpoint = pg_temp.ep('z')), null);
  perform kit_push_result(array[pg_temp.ep('z')], null, null);
  out := out || pg_temp.chk('result: taken resets the failures',
    (select fails = 0 and last_ok_at is not null from kit_push_subs where endpoint = pg_temp.ep('z')), null);
  for i in 1 .. 5 loop perform kit_push_result(null, null, array[pg_temp.ep('z')]); end loop;
  out := out || pg_temp.chk('result: deleted at the 5th failure in a row',
    not exists (select 1 from kit_push_subs where endpoint = pg_temp.ep('z')), null);
  res := kit_push_unsubscribe(pg_temp.ep('a'));
  out := out || pg_temp.chk('unsubscribe',
    pg_temp.yes(res, 'Alerts are off for this phone')
    and not exists (select 1 from kit_push_subs where endpoint = pg_temp.ep('a')), res);
  perform kit_push_subscribe(pa, pg_temp.ep('a'), 'p256-key', 'auth-key', 'v', 'Android');

  -- -------------------------------------------------------------------------------------------- 3. Throttle
  sw := kit_push_sweep(ev, true);
  sw := kit_push_sweep(ev);
  out := out || pg_temp.chk('throttle: a sweep right after another does nothing',
    sw = '{"swept": false, "sends": []}'::jsonb, sw);
  update kit_push_state set swept_at = clock_timestamp() - interval '3 seconds' where event_id = ev;
  sw := kit_push_sweep(ev);
  out := out || pg_temp.chk('throttle: 2 s later it sweeps', (sw->>'swept')::boolean, sw);

  -- -------------------------------------------------------------------------------------------- 4. Offers ring
  perform kit_picker_set_active(ev, pa, 'Test 0053 A', true, array['bib']);
  select id into idA from kit_pickers where event_id = ev and email = pa;
  t1 := pg_temp.order1(ev, r1);
  select o.code into c1 from kit_tasks t join kit_orders o on o.id = t.order_id where t.id = t1;
  out := out || pg_temp.chk('offer: the BIB task is offered to picker A',
    (select status = 'offered' and picker_id = idA from kit_tasks where id = t1), null);
  sw := pg_temp.sweep(ev);
  s := pg_temp.to(sw, 'a')->0;
  out := out || pg_temp.chk('offer: rings A at once, title, body, tag, url',
    jsonb_array_length(pg_temp.to(sw, 'a')) = 1
    and s->'payload'->>'title' = 'New BIB task'
    and s->'payload'->>'body' like c1 || ' · Desk TY. Open the app to accept: __ s left.'
    and s->'payload'->>'tag' = 'offer-' || t1 and s->'payload'->>'url' = '/v'
    and (s->'payload'->>'renotify')::boolean and (s->>'ttl')::int = 30
    and s->>'p256dh' = 'p256-key' and s->>'auth' = 'auth-key', sw);
  out := out || pg_temp.chk('offer: no one else rings',
    pg_temp.to(sw, 'b') = '[]' and pg_temp.to(sw, 'desk-ty') = '[]' and pg_temp.to(sw, 'admin') = '[]', sw);
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('offer: not again within 10 s', pg_temp.to(sw, 'a') = '[]', sw);
  update kit_tasks set offer_rung_at = clock_timestamp() - interval '11 seconds' where id = t1;
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('offer: 10 s later it rings again', jsonb_array_length(pg_temp.to(sw, 'a')) = 1, sw);
  update kit_tasks set offer_expires_at = now() - interval '1 second', offer_rung_at = null where id = t1;
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('offer: an offer run out doesn''t ring', pg_temp.to(sw, 'a') = '[]', sw);
  update kit_tasks set offer_expires_at = clock_timestamp() + interval '60 seconds' where id = t1;
  perform kit_accept_task(t1, pa);
  update kit_tasks set offer_rung_at = null where id = t1;
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('offer: accepted, no ring and no "paused"', pg_temp.to(sw, 'a') = '[]', sw);

  -- -------------------------------------------------------------------------------------------- 5. Over-60 s
  update kit_tasks set accepted_at = clock_timestamp() - interval '61 seconds' where id = t1;
  sw := pg_temp.sweep(ev);
  select id into aid from kit_alerts where task_id = t1 and kind = 'overdue';
  s := pg_temp.to(sw, 'desk-ty')->0;
  out := out || pg_temp.chk('over 60 s: one alert, on the desk TY volunteer: title, body, tag, url',
    (select count(*) from kit_alerts where task_id = t1) = 1
    and jsonb_array_length(pg_temp.to(sw, 'desk-ty')) = 1
    and s->'payload'->>'title' = 'Over 60 s: BIB task of ' || c1
    and s->'payload'->>'body' like 'Desk TY · TY_. Test 0053 A accepted it 1:0_ ago.'
    and s->'payload'->>'tag' = 'alert-' || aid and s->'payload'->>'alertId' = aid::text
    and s->'payload'->>'url' = '/v' and (s->>'ttl')::int = 60, sw);
  out := out || pg_temp.chk('over 60 s: rings the admin (admin app: the floor board), not desk TZ or the picker',
    (pg_temp.to(sw, 'admin')->0->'payload'->>'url') = '/admin/kit/floor'
    and pg_temp.to(sw, 'desk-tz') = '[]' and pg_temp.to(sw, 'a') = '[]', sw);
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('over 60 s: no second alert, not again within 10 s',
    (select count(*) from kit_alerts where task_id = t1) = 1 and pg_temp.to(sw, 'desk-ty') = '[]', sw);
  update kit_alerts set rung_at = clock_timestamp() - interval '11 seconds' where id = aid;
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('over 60 s: 10 s later it rings again',
    jsonb_array_length(pg_temp.to(sw, 'desk-ty')) = 1 and (select rings = 2 from kit_alerts where id = aid), sw);
  res := kit_alerts_open(ev, 'TY');
  out := out || pg_temp.chk('over 60 s: listed for desk TY, ringing; not for desk TZ',
    (res->'alerts'->0->>'id') = aid::text and (res->'alerts'->0->>'ringing')::boolean
    and res->'alerts'->0->>'picker' = 'Test 0053 A' and res->'alerts'->0->>'orderCode' = c1
    and (res->>'afterS')::int = 60
    and kit_alerts_open(ev, 'TZ')->'alerts' = '[]', res);
  res := kit_alert_seen(aid, dty, 'Desk TY');
  out := out || pg_temp.chk('seen', pg_temp.yes(res, 'Seen: the ringing stops')
    and exists (select 1 from kit_log where event_id = ev and action = 'alert' and actor = dty), res);
  res := kit_alert_seen(aid, adm, 'Harsh');
  out := out || pg_temp.chk('seen twice: by whom', pg_temp.yes(res, 'Already seen by Desk TY'), res);
  update kit_alerts set rung_at = clock_timestamp() - interval '11 seconds' where id = aid;
  sw := pg_temp.sweep(ev);
  res := kit_alerts_open(ev, 'TY');
  out := out || pg_temp.chk('seen: rings no more, still listed with who saw it',
    pg_temp.to(sw, 'desk-ty') = '[]' and pg_temp.to(sw, 'admin') = '[]'
    and res->'alerts'->0->>'seenLabel' = 'Desk TY' and not (res->'alerts'->0->>'ringing')::boolean, sw);
  res := kit_alert_release(aid, adm);
  out := out || pg_temp.chk('release: the task back in the queue, the picker paused, the alert ended',
    pg_temp.yes(res, 'Released: the task goes to the next free picker')
    and (select status = 'queued' from kit_tasks where id = t1)
    and (select not active from kit_pickers where id = idA)
    and (select ended_how = 'released' from kit_alerts where id = aid)
    and kit_alerts_open(ev, 'TY')->'alerts' = '[]', res);
  res := kit_alert_release(aid, adm);
  out := out || pg_temp.chk('release: twice refused', pg_temp.no(res, 'The task has already moved on'), res);
  res := kit_alert_seen(gen_random_uuid(), adm, 'Harsh');
  out := out || pg_temp.chk('seen: unknown alert', pg_temp.no(res, 'Alert not found'), res);
  perform pg_temp.free(t1);

  -- -------------------------------------------------------------------------------------------- 6. Rang out
  perform kit_picker_set_active(ev, pa, 'Test 0053 A', true, array['bib']);
  t2 := pg_temp.order1(ev, r2);
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('rang out: the offer rang A', jsonb_array_length(pg_temp.to(sw, 'a')) = 1, sw);
  update kit_tasks set offer_expires_at = now() - interval '1 second',
                       offer_rung_until = clock_timestamp() - interval '1 second' where id = t2;
  perform kit_dispatch(ev);
  sw := pg_temp.sweep(ev);
  s := pg_temp.to(sw, 'a')->0;
  out := out || pg_temp.chk('rang out: A paused gets one push',
    (select not active from kit_pickers where id = idA)
    and jsonb_array_length(pg_temp.to(sw, 'a')) = 1
    and s->'payload'->>'title' = 'Offer ran out: you''re paused'
    and s->'payload'->>'body' = 'Open the app and tap Start when you''re ready.'
    and s->'payload'->>'tag' = 'paused-' || idA and not (s->'payload'->>'renotify')::boolean, sw);
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('rang out: only once', pg_temp.to(sw, 'a') = '[]', sw);
  perform pg_temp.free(t2);

  -- -------------------------------------------------------------------------------------------- 7. Declined
  perform kit_picker_set_active(ev, pa, 'Test 0053 A', true, array['bib']);
  t3 := pg_temp.order1(ev, r3);
  select o.code into c3 from kit_tasks t join kit_orders o on o.id = t.order_id where t.id = t3;
  perform kit_picker_set_active(ev, pb, 'Test 0053 B', true, array['bib']);
  select id into idB from kit_pickers where event_id = ev and email = pb;
  res := kit_task_decline(t3, pb);
  out := out || pg_temp.chk('declined: a refused decline writes no alert',
    pg_temp.no(res, 'This task is not yours') and not exists (select 1 from kit_alerts where task_id = t3), res);
  res := kit_task_decline(t3, pa);
  select id into aid from kit_alerts where task_id = t3 and kind = 'declined';
  out := out || pg_temp.chk('declined: 0047''s answer, an alert, the task offered to B',
    pg_temp.yes(res, 'Declined: sent to another picker') and aid is not null
    and (select not given_back and picker_id = idA from kit_alerts where id = aid)
    and (select status = 'offered' and picker_id = idB from kit_tasks where id = t3), res);
  sw := pg_temp.sweep(ev);
  s := pg_temp.to(sw, 'desk-ty')->0;
  out := out || pg_temp.chk('declined: rings desk TY and the admin, not desk TZ',
    s->'payload'->>'title' = 'Declined: BIB task of ' || c3
    and s->'payload'->>'body' like 'Desk TY · TY_. Test 0053 A declined it: back in the queue.'
    and jsonb_array_length(pg_temp.to(sw, 'admin')) = 1 and pg_temp.to(sw, 'desk-tz') = '[]', sw);
  out := out || pg_temp.chk('declined: the offer rings B', jsonb_array_length(pg_temp.to(sw, 'b')) = 1, sw);
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('declined: not again within 10 s', pg_temp.to(sw, 'desk-ty') = '[]', sw);
  perform kit_accept_task(t3, pb);
  update kit_alerts set rung_at = clock_timestamp() - interval '11 seconds' where id = aid;
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('declined: B accepts, the ringing stops, still listed until Seen',
    (select ended_how = 'accepted' from kit_alerts where id = aid)
    and pg_temp.to(sw, 'desk-ty') = '[]' and pg_temp.to(sw, 'admin') = '[]'
    and exists (select 1 from jsonb_array_elements(kit_alerts_open(ev)->'alerts') x where x->>'id' = aid::text), sw);
  perform kit_alert_seen(aid, adm, 'Harsh');
  out := out || pg_temp.chk('declined: Seen, no longer listed',
    not exists (select 1 from jsonb_array_elements(kit_alerts_open(ev)->'alerts') x where x->>'id' = aid::text), null);
  res := kit_alert_release(aid, adm);
  out := out || pg_temp.chk('release: a declined alert refused',
    pg_temp.no(res, 'Only an over-60 s alert can be released'), res);
  res := kit_task_decline(t3, pb);
  select id into aid2 from kit_alerts where task_id = t3 and kind = 'declined' and id <> aid;
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('declined: a give back after accepting',
    pg_temp.yes(res, 'Declined: sent to another picker')
    and (select given_back and picker_id = idB from kit_alerts where id = aid2)
    and pg_temp.to(sw, 'desk-ty')->0->'payload'->>'body' like '%Test 0053 B gave it back: back in the queue.', sw);
  perform pg_temp.free(t3);
  update kit_pickers set active = false where id in (idA, idB);

  -- -------------------------------------------------------------------------------------------- 8. Corporate
  res := kit_corp_order_create(ev, grp, who);
  oc := (res->>'orderId')::uuid;
  cc := res->>'code';
  if oc is null then raise exception 'TEST REPORT: cannot run, corporate order: %', res; end if;
  perform kit_picker_set_active(ev, pc, 'Test 0053 C', true, array['bottle']);
  select id into tc from kit_tasks where order_id = oc and kind = 'bottle';
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('corporate: the offer rings C with the company',
    (select status = 'offered' from kit_tasks where id = tc)
    and pg_temp.to(sw, 'c')->0->'payload'->>'title' = 'New Bottle task'
    and pg_temp.to(sw, 'c')->0->'payload'->>'body' like cc || ' Test 0053 Co. Open the app to accept: %', sw);
  res := kit_task_decline(tc, pc);
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('corporate: a decline rings the admin only',
    pg_temp.yes(res, 'Declined: sent to another picker')
    and pg_temp.to(sw, 'admin')->0->'payload'->>'title' = 'Declined: Bottle task of ' || cc || ' Test 0053 Co'
    and pg_temp.to(sw, 'admin')->0->'payload'->>'body' = 'Test 0053 C declined it: back in the queue.'
    and pg_temp.to(sw, 'desk-ty') = '[]' and pg_temp.to(sw, 'desk-tz') = '[]', sw);
  perform kit_dispatch(ev);
  perform kit_accept_task(tc, pc);
  update kit_tasks set accepted_at = clock_timestamp() - interval '2 minutes' where id = tc;
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('corporate: an accepted task 2 minutes old raises no over-60 s alert',
    (select status = 'accepted' from kit_tasks where id = tc)
    and not exists (select 1 from kit_alerts where task_id = tc and kind = 'overdue'), sw);
  perform pg_temp.free(tc);

  -- -------------------------------------------------------------------------------------------- 9. Settings
  res := kit_alert_settings(ev, 19, who);
  out := out || pg_temp.chk('settings: 19 refused', pg_temp.no(res, 'Alert after 20 to 600 seconds'), res);
  res := kit_alert_settings(ev, 601, who);
  out := out || pg_temp.chk('settings: 601 refused', pg_temp.no(res, 'Alert after 20 to 600 seconds'), res);
  res := kit_alert_settings(ev, null, who);
  out := out || pg_temp.chk('settings: empty refused', pg_temp.no(res, 'Alert after 20 to 600 seconds'), res);
  res := kit_alert_settings(ev, 90, who);
  out := out || pg_temp.chk('settings: 90 saved, logged',
    pg_temp.yes(res, 'Over-60 s alerts now come after 90 s')
    and (select alert_after_s = 90 from kit_stock_settings where event_id = ev)
    and exists (select 1 from kit_log where event_id = ev and action = 'alert-settings' and detail = 'alerts after 90 s'),
    res);
  res := kit_alert_settings(ev, 90, who);
  out := out || pg_temp.chk('settings: 90 again', pg_temp.yes(res, 'Alerts already come after 90 s'), res);
  perform kit_picker_set_active(ev, pa, 'Test 0053 A', true, array['bib']);
  t4 := pg_temp.order1(ev, r4);
  select o.code into c4 from kit_tasks t join kit_orders o on o.id = t.order_id where t.id = t4;
  perform kit_accept_task(t4, pa);
  update kit_tasks set accepted_at = clock_timestamp() - interval '61 seconds' where id = t4;
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('settings 90: 61 s raises nothing',
    not exists (select 1 from kit_alerts where task_id = t4), sw);
  update kit_tasks set accepted_at = clock_timestamp() - interval '91 seconds' where id = t4;
  sw := pg_temp.sweep(ev);
  select id into aid from kit_alerts where task_id = t4 and kind = 'overdue';
  out := out || pg_temp.chk('settings 90: 91 s raises "Over 90 s"',
    aid is not null and pg_temp.to(sw, 'desk-ty')->0->'payload'->>'title' = 'Over 90 s: BIB task of ' || c4, sw);
  update kit_tasks set status = 'done', done_at = now() where id = t4;
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('over 60 s: the task done ends the alert',
    (select ended_how = 'done' from kit_alerts where id = aid) and pg_temp.to(sw, 'desk-ty') = '[]', sw);
  update kit_pickers set current_task_id = null where id = idA;
  t5 := pg_temp.order1(ev, r5);
  perform kit_accept_task(t5, pa);
  update kit_tasks set accepted_at = clock_timestamp() - interval '3 hours' where id = t5;
  sw := pg_temp.sweep(ev);
  out := out || pg_temp.chk('over 60 s: a task accepted over 2 hours ago raises nothing',
    not exists (select 1 from kit_alerts where task_id = t5), sw);

  -- -------------------------------------------------------------------------------------------- 10. Rights
  select coalesce(jsonb_agg(fn.sig), '[]') into res from (values
    ('kit_task_label(text)'),
    ('kit_picker_label(uuid)'),
    ('kit_mmss(numeric)'),
    ('kit_push_subscribe(text, text, text, text, text, text)'),
    ('kit_push_unsubscribe(text)'),
    ('kit_push_result(text[], text[], text[])'),
    ('kit_task_decline(uuid, text)'),
    ('kit_alert_text(uuid)'),
    ('kit_push_sweep(uuid, boolean)'),
    ('kit_alert_seen(uuid, text, text)'),
    ('kit_alert_release(uuid, text)'),
    ('kit_alert_settings(uuid, int, text)'),
    ('kit_alerts_open(uuid, text)')) fn(sig)
  where case when to_regprocedure(fn.sig) is null then true
             else not has_function_privilege('service_role', fn.sig, 'execute')
                  or has_function_privilege('anon', fn.sig, 'execute')
                  or has_function_privilege('authenticated', fn.sig, 'execute') end;
  out := out || pg_temp.chk('the new functions: service role only (13)', res = '[]'::jsonb, res);

  v_fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', v_fails, out;
end $$;
