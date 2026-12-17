-- Test script for 0074_drop_by_manifest.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event it makes two small test corporate orders (bags only) and checks the drop by manifest:
--   - a manifest no box of the event has, and another order's box's manifest, are refused;
--   - a box's old manifest (the box reopened and closed again) is refused, naming the newest and the box label;
--   - the box's newest manifest drops the box (typed in lower case too), and again says it is already in the zone;
--   - the last box dropped by its manifest finishes the task;
--   - rights.
-- (The drop by box label, and the zone rules, are 0073's test.)
-- Test rows use names starting "Test 0074" and the picker test0074-bag@test.local; other pickers of the event are paused,
-- and its orders being picked set aside, for the run. Then it RAISES AN ERROR ON PURPOSE: the error message is the
-- report, and raising it rolls back every change (box, stock box, location, zone, manifest and registration codes skip
-- a few numbers).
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

-- Put a stock box away: at the location given, or at its item's home location (0069) when it has one.
create or replace function pg_temp.place(p_ev uuid, p_box text, p_loc text, p_who text) returns jsonb
language plpgsql as $$
declare
  res jsonb;
begin
  res := kit_stock_place(p_ev, p_box, p_loc, p_who);
  if not (res->>'ok')::boolean and res ? 'home' then
    perform kit_location_create(p_ev, array[res->>'home'], p_who);       -- refused when it exists already
    res := kit_stock_place(p_ev, p_box, res->>'home', p_who);
  end if;
  return res;
end;
$$;

do $$
declare
  ev uuid;
  cat uuid;
  who text := 'test0074';
  grpA text := 'Test 0074 A';
  grpB text := 'Test 0074 B';
  pbag text := 'test0074-bag@test.local';
  res jsonb;
  bad text;
  n int;
  oA uuid;
  oB uuid;
  t uuid;
  loc text;
  sb text;
  z text[];
  b1 text; b2 text; bB text;
  mf1 text; mf2old text; mf2 text; mfB text;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id into cat from ticket_categories
  where event_id = ev and not hidden_from_picker and bib_fixed_label is null
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no category'; end if;

  update kit_pickers set active = false where event_id = ev;          -- only the test picker takes offers
  update kit_orders set status = 'cancelled' where event_id = ev and status = 'picking';   -- and only test tasks

  -- -------------------------------------------------------------------------------------------- Setup
  res := kit_location_create(ev, array['SHELF74'], who);
  loc := res->'codes'->>0;
  if loc is null then raise exception 'TEST REPORT: cannot run, location: %', res; end if;
  res := kit_zone_create(ev, 'Q', 2, 'small', who);
  z := array(select jsonb_array_elements_text(res->'codes'));
  if coalesce(array_length(z, 1), 0) <> 2 then raise exception 'TEST REPORT: cannot run, zones: %', res; end if;
  perform kit_print_take(ev, 'T74', who);
  res := kit_stock_box_create(ev, 'bag', null, 10, 1, false, who);
  sb := res->'codes'->>0;
  perform pg_temp.place(ev, sb, loc, who);

  for n in 1..2 loop
    insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                               tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag,
                               kit_channel, kit_group, poc_name)
    values (ev, cat, 'paid', 0, 'Test 0074 A' || n, 'manual', 'M', true, true, false, false, true,
            'corporate', grpA, grpA);
  end loop;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag,
                             kit_channel, kit_group, poc_name)
  values (ev, cat, 'paid', 0, 'Test 0074 B1', 'manual', 'M', true, true, false, false, true, 'corporate', grpB, grpB);
  perform kit_picker_set_active(ev, pbag, 'Test 0074 Bag', true, array['bag']);
  res := kit_corp_order_create(ev, grpA, who);
  oA := (res->>'orderId')::uuid;
  select id into t from kit_tasks where order_id = oA and kind = 'bag';
  res := kit_accept_task(t, pbag);
  out := out || pg_temp.chk('setup: the bag picker holds order A''s bag task (2 bags)',
    (res->>'ok')::boolean and kit_corp_due(oA, 'bag', null) = 2, res);
  res := kit_corp_order_create(ev, grpB, who);
  oB := (res->>'orderId')::uuid;

  -- Order B has a packed box with its manifest (as its picker would have left it).
  select 'CB-' || (coalesce(max(substring(code from '^CB-(\d+)$')::int), 0) + 1) into bB from kit_boxes where code ~ '^CB-[1-9]\d*$';
  insert into kit_boxes (event_id, code, kind, kit_group, box_no, status, order_id)
  values (ev, bB, 'order_box', grpB, 1, 'ready', oB);
  select 'MF-' || (coalesce(max(substring(code from '^MF-(\d+)$')::int), 0) + 1) into mfB from kit_manifests where code ~ '^MF-[1-9]\d*$';
  insert into kit_manifests (box_id, no, code, created_by) values ((select id from kit_boxes where code = bB), 1, mfB, who);

  -- Order A packs its 2 bags into 2 boxes, each closed and checked; box 2 is then reopened and closed again.
  res := kit_corp_box_new(t, 'T74', pbag);
  b1 := res->'box'->>'code';
  perform kit_corp_box_label(t, b1, pbag);
  perform kit_corp_source(t, sb, pbag);
  perform kit_corp_add(t, 1, null, pbag);
  res := kit_corp_box_close(t, 'T74', pbag);
  mf1 := res->'manifest'->>'code';
  perform kit_corp_box_check(t, mf1, b1, pbag);
  res := kit_corp_box_new(t, 'T74', pbag);
  b2 := res->'box'->>'code';
  perform kit_corp_box_label(t, b2, pbag);
  perform kit_corp_source(t, sb, pbag);
  perform kit_corp_add(t, 1, null, pbag);
  res := kit_corp_box_close(t, 'T74', pbag);
  mf2old := res->'manifest'->>'code';
  perform kit_corp_box_check(t, mf2old, b2, pbag);
  perform kit_corp_box_reopen(t, b2, pbag);
  res := kit_corp_box_close(t, 'T74', pbag);
  mf2 := res->'manifest'->>'code';
  res := kit_corp_box_check(t, mf2, b2, pbag);
  out := out || pg_temp.chk('setup: 2 boxes packed, box 2 with a newer manifest',
    (select count(*) from kit_boxes where order_id = oA and status = 'ready') = 2
    and mf2 is distinct from mf2old
    and not (select current from kit_manifests where code = mf2old), res);

  -- -------------------------------------------------------------------------------------------- 1. Refused
  res := kit_corp_drop(t, z[1], 'MF-999999', pbag);
  out := out || pg_temp.chk('a manifest no box of the event has: refused',
    pg_temp.no(res, 'MF-999999 isn''t a manifest of this event: scan the box label'), res);
  res := kit_corp_drop(t, z[1], mfB, pbag);
  out := out || pg_temp.chk('another order''s box''s manifest: refused, naming its box',
    pg_temp.no(res, bB || ' isn''t a box of this order'), res);
  res := kit_corp_drop(t, z[1], mf2old, pbag);
  out := out || pg_temp.chk('an old manifest: refused, naming the newest and the box label; the box still waits',
    pg_temp.no(res, mf2old || ' is an old manifest: scan the newest one (' || mf2 || ') or the box label (' || b2 || ')')
    and (select status from kit_boxes where code = b2) = 'ready'
    and (select order_id from kit_zones where event_id = ev and code = z[1]) is null, res);

  -- -------------------------------------------------------------------------------------------- 2. Dropped
  res := kit_corp_drop(t, z[1], lower(mf1), pbag);
  out := out || pg_temp.chk('the box''s manifest drops the box (the answer names the box)',
    (res->>'ok')::boolean and res->>'result' = 'dropped' and res->>'message' = b1 || ' dropped in ' || z[1]
    and (select status = 'staged' and zone_id = (select id from kit_zones where event_id = ev and code = z[1]) from kit_boxes where code = b1)
    and exists (select 1 from kit_log where box_code = b1 and action = 'box-drop' and detail = z[1] and actor = pbag), res);
  res := kit_corp_drop(t, z[1], mf1, pbag);
  out := out || pg_temp.chk('the same manifest again: already in the zone',
    (res->>'ok')::boolean and res->>'result' = 'same' and res->>'message' = b1 || ' is already in ' || z[1], res);
  res := kit_corp_drop(t, z[1], mf2, pbag);
  out := out || pg_temp.chk('the last box by its newest manifest: the task is done',
    (res->>'ok')::boolean and res->>'result' = 'task_done'
    and (select status from kit_boxes where code = b2) = 'staged'
    and (select status from kit_tasks where id = t) = 'done', res);

  -- -------------------------------------------------------------------------------------------- 3. Rights
  select string_agg(p, ', ') into bad from unnest(array['kit_corp_drop(uuid, text, text, text)']) p
  where has_function_privilege('anon', p, 'execute') or has_function_privilege('authenticated', p, 'execute');
  out := out || pg_temp.chk('rights: service role only', bad is null, to_jsonb(bad));

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed%', fails, out;
end $$;
