-- Test script for 0060_continuous_ring.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it checks the continuous ring
-- (plan: docs/continuous-ring-plan.md):
--   - the shape: alert kind unanswered, ended_how declined, the unanswered index, the table kit_practice_rings;
--   - offers have no end: a 5-minute-old offer is still offered, its picker still active, and it can be accepted;
--   - the sweep re-rings an offer when its last ring is 4 s old, each ring with its own tag, ttl 10 and the new words;
--   - the Not answered alert: raised once at alert_after_s, its words, listed; it ends on accept, decline and cancel;
--     Release on it pauses the picker and queues the task;
--   - the practice ring's start, live and stop;
--   - rights.
-- Test rows use names starting "Test 0060", desk TC, volunteers test0060-…@test.local and push endpoints
-- https://push.test/0060/… (nothing is sent: the sweep only answers what to send). Live pickers are paused and live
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
  select 'https://push.test/0060/' || p
$$;

-- The sweep's sends of one kind to one test endpoint.
create or replace function pg_temp.to(p_sweep jsonb, p_ep text, p_kind text) returns jsonb language sql as $$
  select coalesce(jsonb_agg(s), '[]'::jsonb) from jsonb_array_elements(p_sweep->'sends') s
  where s->>'endpoint' = pg_temp.ep(p_ep) and s->'payload'->>'kind' = p_kind
$$;

-- A new expo order at desk TC for one runner who gets a BIB only: answers its BIB task.
create or replace function pg_temp.bib_task(p_ev uuid, p_cat uuid, p_name text) returns uuid language plpgsql as $$
declare
  r uuid;
  res jsonb;
begin
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag, kit_channel)
  values (p_ev, p_cat, 'paid', 0, p_name, 'manual', true, true, true, false, false, 'expo')
  returning id into r;
  res := kit_desk_order(p_ev, array[r], 'TC', 'test0060');
  if not coalesce((res->>'ok')::boolean, false) then raise exception 'TEST REPORT: cannot run, order: %', res; end if;
  return (select id from kit_tasks where order_id = (res->>'orderId')::uuid and kind = 'bib');
end;
$$;

-- The open (not ended) unanswered alert of a task.
create or replace function pg_temp.open_alert(p_task uuid) returns uuid language sql as $$
  select id from kit_alerts where task_id = p_task and kind = 'unanswered' and ended_at is null
$$;

do $$
declare
  ev uuid;
  cat uuid;
  who text := 'test0060';
  pa text := 'test0060-a@test.local';
  pb text := 'test0060-b@test.local';
  dsk text := 'test0060-desk@test.local';
  adm text := 'test0060-admin@test.local';
  ida uuid;
  idb uuid;
  res jsonb;
  sw jsonb;
  sw2 jsonb;
  t1 uuid;
  t2 uuid;
  t3 uuid;
  t4 uuid;
  al uuid;
  tag1 text;
  st1 timestamptz;
  st2 timestamptz;
  f text;
  bad text := '';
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
  res := kit_setup_desks(ev, array['TC'], 6, who);
  if not (res->>'ok')::boolean then raise exception 'TEST REPORT: cannot run, desks: %', res; end if;
  perform kit_alert_settings(ev, 60, who);
  delete from admin_allowlist where email in (pa, pb, dsk, adm);
  insert into admin_allowlist (email, role, desk)
  values (pa, 'picker', null), (pb, 'picker', null), (dsk, 'desk', 'TC'), (adm, 'admin', null);
  perform kit_push_subscribe(e, pg_temp.ep(split_part(split_part(e, '@', 1), 'test0060-', 2)), 'p256-key', 'auth-key',
                             case when e = adm then 'admin' else 'v' end, 'Android')
  from unnest(array[pa, pb, dsk, adm]) e;

  -- -------------------------------------------------------------------------------------------- 1. Shape
  out := out || pg_temp.chk('kit_alerts: kind unanswered and ended_how declined allowed',
    exists (select 1 from pg_constraint where conrelid = 'kit_alerts'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) like '%unanswered%')
    and exists (select 1 from pg_constraint where conrelid = 'kit_alerts'::regclass and contype = 'c'
                and pg_get_constraintdef(oid) like '%ended_how%' and pg_get_constraintdef(oid) like '%''declined''%'), null);
  out := out || pg_temp.chk('one unanswered alert per offer (unique index)',
    exists (select 1 from pg_indexes where indexname = 'kit_alerts_unanswered_idx'), null);
  out := out || pg_temp.chk('table kit_practice_rings (email, started_at, stopped_at), RLS on, no policies',
    (select count(*) from information_schema.columns where table_name = 'kit_practice_rings'
       and column_name in ('email', 'started_at', 'stopped_at')) = 3
    and exists (select 1 from pg_class where relname = 'kit_practice_rings' and relrowsecurity)
    and not exists (select 1 from pg_policies where tablename = 'kit_practice_rings'), null);
  out := out || pg_temp.chk('no standing offer anywhere has an end',
    not exists (select 1 from kit_tasks where status = 'offered' and offer_expires_at is not null), null);

  -- -------------------------------------------------------------------------------------------- 2. No end
  perform kit_picker_set_active(ev, pa, 'Test 0060 A', true, array['bib']);
  select id into ida from kit_pickers where event_id = ev and email = pa;
  t1 := pg_temp.bib_task(ev, cat, 'Test 0060 Runner 1');
  perform kit_dispatch(ev);
  out := out || pg_temp.chk('a new offer has no end',
    (select status = 'offered' and picker_id = ida and offer_expires_at is null from kit_tasks where id = t1), null);
  update kit_tasks set offered_at = now() - interval '5 minutes' where id = t1;
  perform kit_dispatch(ev);
  out := out || pg_temp.chk('a 5-minute-old offer is still offered, and its picker still active',
    (select status = 'offered' and picker_id = ida from kit_tasks where id = t1)
    and (select active and current_task_id = t1 from kit_pickers where id = ida), null);

  -- -------------------------------------------------------------------------------------------- 3. Offer rings
  sw := kit_push_sweep(ev, true);
  tag1 := pg_temp.to(sw, 'a', 'offer')->0->'payload'->>'tag';
  out := out || pg_temp.chk('the sweep rings the offer once: own tag, ttl 10, accept or decline',
    jsonb_array_length(pg_temp.to(sw, 'a', 'offer')) = 1
    and tag1 like 'offer-' || t1 || '-%'
    and (pg_temp.to(sw, 'a', 'offer')->0->>'ttl')::int = 10
    and pg_temp.to(sw, 'a', 'offer')->0->'payload'->>'body' like '% · Desk TC. Open the app to accept or decline.'
    and pg_temp.to(sw, 'a', 'offer')->0->'payload'->>'title' = 'New BIB task'
    and (select offer_rung_until is null from kit_tasks where id = t1), sw);
  sw2 := kit_push_sweep(ev, true);
  out := out || pg_temp.chk('rung just now: no ring', jsonb_array_length(pg_temp.to(sw2, 'a', 'offer')) = 0, sw2);
  update kit_tasks set offer_rung_at = offer_rung_at - interval '3 seconds' where id = t1;
  sw2 := kit_push_sweep(ev, true);
  out := out || pg_temp.chk('rung 3 s ago: no ring', jsonb_array_length(pg_temp.to(sw2, 'a', 'offer')) = 0, sw2);
  update kit_tasks set offer_rung_at = offer_rung_at - interval '1 second' where id = t1;
  perform pg_sleep(0.01);
  sw2 := kit_push_sweep(ev, true);
  out := out || pg_temp.chk('rung 4 s ago: it rings again, with a new tag',
    jsonb_array_length(pg_temp.to(sw2, 'a', 'offer')) = 1
    and pg_temp.to(sw2, 'a', 'offer')->0->'payload'->>'tag' like 'offer-' || t1 || '-%'
    and pg_temp.to(sw2, 'a', 'offer')->0->'payload'->>'tag' <> tag1, sw2);

  -- -------------------------------------------------------------------------------------------- 4. Not answered
  al := pg_temp.open_alert(t1);
  out := out || pg_temp.chk('an offer standing 60 s raises one Not answered alert, started at the offer',
    al is not null
    and (select count(*) from kit_alerts where task_id = t1 and kind = 'unanswered') = 1
    and (select a.started_at = t.offered_at and a.picker_id = ida from kit_alerts a, kit_tasks t
         where a.id = al and t.id = t1), null);
  out := out || pg_temp.chk('its words',
    kit_alert_text(al)->>'title' like 'Not answered: BIB task of %'
    and kit_alert_text(al)->>'body' like 'Desk TC%Test 0060 A hasn''t answered: ringing %:%', kit_alert_text(al));
  out := out || pg_temp.chk('it rang the admin and the desk volunteer',
    exists (select 1 from jsonb_array_elements(pg_temp.to(sw, 'admin', 'alert')) s where s->'payload'->>'alertId' = al::text)
    and exists (select 1 from jsonb_array_elements(pg_temp.to(sw, 'desk', 'alert')) s
                where s->'payload'->>'alertId' = al::text), sw);
  out := out || pg_temp.chk('kit_alerts_open lists it',
    exists (select 1 from jsonb_array_elements(kit_alerts_open(ev)->'alerts') a
            where a->>'id' = al::text and a->>'kind' = 'unanswered'), null);
  perform kit_picker_set_active(ev, pb, 'Test 0060 B', true, array['bib']);
  select id into idb from kit_pickers where event_id = ev and email = pb;
  t2 := pg_temp.bib_task(ev, cat, 'Test 0060 Runner 2');
  perform kit_dispatch(ev);
  perform kit_push_sweep(ev, true);
  out := out || pg_temp.chk('a fresh offer raises no alert',
    (select picker_id = idb from kit_tasks where id = t2) and pg_temp.open_alert(t2) is null, null);

  -- -------------------------------------------------------------------------------------------- 5. Accept, ends
  res := kit_accept_task(t1, pa);
  out := out || pg_temp.chk('the 5-minute-old offer can be accepted', (res->>'ok')::boolean, res);
  perform kit_push_sweep(ev, true);
  out := out || pg_temp.chk('accepted: the alert ends, accepted',
    (select ended_at is not null and ended_how = 'accepted' from kit_alerts where id = al), null);
  update kit_tasks set offered_at = now() - interval '2 minutes' where id = t2;
  perform kit_push_sweep(ev, true);
  al := pg_temp.open_alert(t2);
  res := kit_task_decline(t2, pb);
  perform kit_push_sweep(ev, true);
  out := out || pg_temp.chk('declined: the alert ends, declined',
    al is not null and (res->>'ok')::boolean
    and (select ended_at is not null and ended_how = 'declined' from kit_alerts where id = al), res);
  -- t2 is queued again (nobody free who didn't just decline it): cancel the run's other work so B is free.
  update kit_tasks set status = 'cancelled', picker_id = null where id = t2;
  update kit_pickers set current_task_id = null where id = idb;
  t3 := pg_temp.bib_task(ev, cat, 'Test 0060 Runner 3');
  perform kit_dispatch(ev);
  update kit_tasks set offered_at = now() - interval '2 minutes' where id = t3;
  perform kit_push_sweep(ev, true);
  al := pg_temp.open_alert(t3);
  update kit_tasks set status = 'cancelled', picker_id = null, offered_at = null where id = t3;
  update kit_pickers set current_task_id = null where id = idb;
  perform kit_push_sweep(ev, true);
  out := out || pg_temp.chk('cancelled: the alert ends, cancelled',
    al is not null and (select ended_at is not null and ended_how = 'cancelled' from kit_alerts where id = al), null);

  -- -------------------------------------------------------------------------------------------- 6. Release
  t4 := pg_temp.bib_task(ev, cat, 'Test 0060 Runner 4');
  perform kit_dispatch(ev);
  update kit_tasks set offered_at = now() - interval '2 minutes' where id = t4;
  perform kit_push_sweep(ev, true);
  al := pg_temp.open_alert(t4);
  res := kit_alert_release(al, adm);
  out := out || pg_temp.chk('Release on Not answered: the picker is paused, the task leaves them, the alert ends',
    al is not null and (res->>'ok')::boolean
    and (select not active and current_task_id is null from kit_pickers where id = idb)
    and (select picker_id is distinct from idb from kit_tasks where id = t4)
    and (select ended_how = 'released' from kit_alerts where id = al), res);
  res := kit_alert_release(al, adm);
  out := out || pg_temp.chk('Release again: already moved on',
    not (res->>'ok')::boolean and res->>'message' = 'The task has already moved on', res);

  -- -------------------------------------------------------------------------------------------- 7. Practice ring
  st1 := kit_practice_ring_start(' Test0060-A@test.local');
  out := out || pg_temp.chk('start: a time, stored by lower-case email',
    st1 is not null and exists (select 1 from kit_practice_rings where email = pa and started_at = st1), null);
  out := out || pg_temp.chk('live after start', kit_practice_ring_live(pa, st1), null);
  perform kit_practice_ring_stop(pa);
  out := out || pg_temp.chk('not live after stop', not kit_practice_ring_live(pa, st1), null);
  st1 := kit_practice_ring_start(pa);
  perform pg_sleep(0.01);
  st2 := kit_practice_ring_start(pa);
  out := out || pg_temp.chk('a new start ends the old run',
    st2 > st1 and not kit_practice_ring_live(pa, st1) and kit_practice_ring_live(pa, st2), null);
  update kit_practice_rings set started_at = clock_timestamp() - interval '76 seconds' where email = pa
  returning started_at into st2;
  out := out || pg_temp.chk('a run over 75 s old is not live', not kit_practice_ring_live(pa, st2), null);
  out := out || pg_temp.chk('an empty email: no run', kit_practice_ring_start('  ') is null, null);

  -- -------------------------------------------------------------------------------------------- 8. Rights
  foreach f in array array[
    'kit_dispatch(uuid)', 'kit_accept_task(uuid, text)', 'kit_alert_text(uuid)', 'kit_push_sweep(uuid, boolean)',
    'kit_alert_release(uuid, text)', 'kit_alerts_open(uuid, text)', 'kit_practice_ring_start(text)',
    'kit_practice_ring_live(text, timestamptz)', 'kit_practice_ring_stop(text)'
  ] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute')
       or not has_function_privilege('service_role', f, 'execute') then
      bad := bad || f || ' ';
    end if;
  end loop;
  out := out || pg_temp.chk('every new or replaced function: service role only', bad = '', to_jsonb(bad));

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
