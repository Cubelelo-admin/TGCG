-- Test script for 0073_drop_any_free_zone.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event it makes two small test corporate orders (bags only) and checks:
--   - a zone is free when no box waits in it, even one an order being picked took (kit_corp_zone_free);
--   - the zone label scanned: a free zone is answered at once and taken by nothing; a zone holding another order's
--     boxes, an unknown zone and a label that isn't a zone are refused;
--   - the drop: refused into another order's zone; into a free zone it takes the zone for the order; a second box into
--     another free zone (the first one full) takes that one too, and finishes the task;
--   - the old page's Drop boxes (kit_corp_zone) takes no zone; its "is full" button (kit_corp_zone_full) says what to do;
--   - rights.
-- Test rows use names starting "Test 0073" and the picker test0073-bag@test.local; other pickers of the event are paused,
-- and its orders being picked set aside, for the run. Then it RAISES AN ERROR ON PURPOSE: the error message is the
-- report, and raising it rolls back every change (box, stock box, location, zone and registration codes skip a few
-- numbers).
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
  who text := 'test0073';
  grpA text := 'Test 0073 A';
  grpB text := 'Test 0073 B';
  pbag text := 'test0073-bag@test.local';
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
  mf text;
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
  res := kit_location_create(ev, array['SHELF73'], who);
  loc := res->'codes'->>0;
  if loc is null then raise exception 'TEST REPORT: cannot run, location: %', res; end if;
  res := kit_zone_create(ev, 'Q', 4, 'small', who);
  z := array(select jsonb_array_elements_text(res->'codes'));
  if coalesce(array_length(z, 1), 0) <> 4 then raise exception 'TEST REPORT: cannot run, zones: %', res; end if;
  perform kit_print_take(ev, 'T73', who);
  res := kit_stock_box_create(ev, 'bag', null, 10, 1, false, who);
  sb := res->'codes'->>0;
  perform pg_temp.place(ev, sb, loc, who);

  for n in 1..2 loop
    insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                               tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag,
                               kit_channel, kit_group, poc_name)
    values (ev, cat, 'paid', 0, 'Test 0073 A' || n, 'manual', 'M', true, true, false, false, true,
            'corporate', grpA, grpA);
  end loop;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag,
                             kit_channel, kit_group, poc_name)
  values (ev, cat, 'paid', 0, 'Test 0073 B1', 'manual', 'M', true, true, false, false, true, 'corporate', grpB, grpB);
  perform kit_picker_set_active(ev, pbag, 'Test 0073 Bag', true, array['bag']);
  res := kit_corp_order_create(ev, grpA, who);
  oA := (res->>'orderId')::uuid;
  select id into t from kit_tasks where order_id = oA and kind = 'bag';
  res := kit_accept_task(t, pbag);
  out := out || pg_temp.chk('setup: the bag picker holds order A''s bag task (2 bags)',
    (res->>'ok')::boolean and kit_corp_due(oA, 'bag', null) = 2, res);
  res := kit_corp_order_create(ev, grpB, who);
  oB := (res->>'orderId')::uuid;

  -- Order B has a box waiting in the second zone (as its picker would have dropped it).
  select 'CB-' || (coalesce(max(substring(code from '^CB-(\d+)$')::int), 0) + 1) into bB from kit_boxes where code ~ '^CB-[1-9]\d*$';
  insert into kit_boxes (event_id, code, kind, kit_group, box_no, status, order_id, zone_id, staged_at)
  values (ev, bB, 'order_box', grpB, 1, 'staged', oB, (select id from kit_zones where event_id = ev and code = z[2]), now());
  update kit_zones set order_id = oB, assigned_at = now() where event_id = ev and code = z[2];
  -- Order A took the fourth zone but has nothing in it.
  update kit_zones set order_id = oA, assigned_at = now() where event_id = ev and code = z[4];

  -- Order A packs its 2 bags into 2 boxes, each closed and checked.
  res := kit_corp_box_new(t, 'T73', pbag);
  b1 := res->'box'->>'code';
  perform kit_corp_box_label(t, b1, pbag);
  perform kit_corp_source(t, sb, pbag);
  perform kit_corp_add(t, 1, null, pbag);
  res := kit_corp_box_close(t, 'T73', pbag);
  mf := res->'manifest'->>'code';
  perform kit_corp_box_check(t, mf, b1, pbag);
  res := kit_corp_box_new(t, 'T73', pbag);
  b2 := res->'box'->>'code';
  perform kit_corp_box_label(t, b2, pbag);
  perform kit_corp_source(t, sb, pbag);
  perform kit_corp_add(t, 1, null, pbag);
  res := kit_corp_box_close(t, 'T73', pbag);
  mf := res->'manifest'->>'code';
  res := kit_corp_box_check(t, mf, b2, pbag);
  out := out || pg_temp.chk('setup: 2 boxes packed, waiting to be dropped',
    (select count(*) from kit_boxes where order_id = oA and status = 'ready') = 2, res);

  -- -------------------------------------------------------------------------------------------- 1. Free zones
  out := out || pg_temp.chk('free: an empty zone', kit_corp_zone_free((select id from kit_zones where event_id = ev and code = z[1])), null);
  out := out || pg_temp.chk('free: not with another order''s box in it',
    not kit_corp_zone_free((select id from kit_zones where event_id = ev and code = z[2])), null);
  out := out || pg_temp.chk('free: an empty zone an order being picked took',
    kit_corp_zone_free((select id from kit_zones where event_id = ev and code = z[4])), null);

  -- -------------------------------------------------------------------------------------------- 2. The old page
  res := kit_corp_zone(t, pbag);
  out := out || pg_temp.chk('old Drop boxes: says any free zone, takes none',
    (res->>'ok')::boolean and res->>'message' = 'Put the boxes in any free zone: scan its label, then each box'
    and (select count(*) from kit_zones where order_id = oA) = 1, res);
  res := kit_corp_zone_full(t, pbag);
  out := out || pg_temp.chk('old "is full": refused, says any free zone',
    pg_temp.no(res, 'Put the boxes in any free zone: scan its label, then each box')
    and (select count(*) from kit_zones where order_id = oA) = 1, res);

  -- -------------------------------------------------------------------------------------------- 3. The zone label
  res := kit_corp_zone_check(t, lower(z[1]), pbag);
  out := out || pg_temp.chk('zone check: a free zone, answered, not taken yet',
    (res->>'ok')::boolean and res->>'zone' = z[1] and res->>'message' = z[1] || ': now scan each box as you put it down'
    and (select order_id from kit_zones where event_id = ev and code = z[1]) is null, res);
  res := kit_corp_zone_check(t, z[2], pbag);
  out := out || pg_temp.chk('zone check: another order''s boxes refused',
    pg_temp.no(res, z[2] || ' has another order''s boxes: put yours in a free zone'), res);
  res := kit_corp_zone_check(t, 'ZQ-999', pbag);
  out := out || pg_temp.chk('zone check: an unknown zone refused', pg_temp.no(res, 'ZQ-999 isn''t a zone of this event: scan another zone'), res);
  res := kit_corp_zone_check(t, b1, pbag);
  out := out || pg_temp.chk('zone check: a box label refused', pg_temp.no(res, 'Scan the label of a free zone (ZA-…), then each box'), res);
  out := out || pg_temp.chk('zone refusal: order B can use the zone A took and left empty',
    kit_corp_zone_refusal(oB, z[4]) is null, null);

  -- -------------------------------------------------------------------------------------------- 4. The drop
  res := kit_corp_drop(t, z[2], b1, pbag);
  out := out || pg_temp.chk('drop: into another order''s zone refused, the box still waits',
    pg_temp.no(res, z[2] || ' has another order''s boxes: put yours in a free zone')
    and (select status from kit_boxes where code = b1) = 'ready', res);
  res := kit_corp_drop(t, z[1], b1, pbag);
  out := out || pg_temp.chk('drop: into a free zone, which it takes for the order',
    (res->>'ok')::boolean and res->>'result' = 'dropped' and res->>'message' = b1 || ' dropped in ' || z[1]
    and (select status = 'staged' and zone_id = (select id from kit_zones where event_id = ev and code = z[1]) from kit_boxes where code = b1)
    and (select order_id from kit_zones where event_id = ev and code = z[1]) = oA
    and exists (select 1 from kit_log where box_code = z[1] and action = 'zone-take' and actor = pbag), res);
  out := out || pg_temp.chk('zone refusal: order B can''t use it now',
    kit_corp_zone_refusal(oB, z[1]) = z[1] || ' has another order''s boxes: put yours in a free zone', null);
  res := kit_corp_drop(t, z[1], b1, pbag);
  out := out || pg_temp.chk('drop: the same box again', (res->>'ok')::boolean and res->>'result' = 'same', res);
  res := kit_corp_drop(t, z[3], b2, pbag);
  out := out || pg_temp.chk('drop: the next box in another free zone (the first one full): the task is done',
    (res->>'ok')::boolean and res->>'result' = 'task_done'
    and (select order_id from kit_zones where event_id = ev and code = z[3]) = oA
    and (select status from kit_tasks where id = t) = 'done'
    and (select count(distinct zone_id) from kit_boxes where order_id = oA and status = 'staged') = 2, res);

  -- -------------------------------------------------------------------------------------------- 5. Rights
  select string_agg(p, ', ') into bad from unnest(array[
    'kit_corp_zone_refusal(uuid, text)', 'kit_corp_zone_check(uuid, text, text)', 'kit_corp_drop(uuid, text, text, text)',
    'kit_corp_zone(uuid, text)', 'kit_corp_zone_full(uuid, text)', 'kit_corp_zone_free(uuid)']) p
  where has_function_privilege('anon', p, 'execute') or has_function_privilege('authenticated', p, 'execute');
  out := out || pg_temp.chk('rights: service role only', bad is null, to_jsonb(bad));

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed%', fails, out;
end $$;
