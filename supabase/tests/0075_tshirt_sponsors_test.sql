-- Test script for 0075_tshirt_sponsors.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event it makes three small test corporate orders (T-shirts, size M) and checks the sponsor rules:
--   - a sponsor's order: a box of another sponsor is refused; its own sponsor's boxes, boxes not mapped yet and boxes
--     set aside for the expo are taken; where to take from shows its own sponsor's boxes first, never another's;
--   - any other order: an expo box is refused (as before); a sponsor's box is refused while that sponsor's other boxes
--     of the size hold less than its orders still need, and taken once they hold enough; a box of a sponsor no order
--     takes is taken; where to take from never shows a kept box;
--   - taking from a box (kit_corp_source) follows the same check;
--   - rights.
-- Test rows use names starting "Test 0075", sponsors "Test 0075 S", "Test 0075 M", "Test 0075 O" and the picker
-- test0075-shirt@test.local; other pickers of the event are paused, and its orders being picked set aside, for the run.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change (box,
-- stock box, location and registration codes skip a few numbers).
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

-- A stock box of M shirts, put away, with its sponsor.
create or replace function pg_temp.shirts(p_ev uuid, p_qty int, p_expo boolean, p_sponsor text, p_loc text, p_who text)
returns text language plpgsql as $$
declare
  res jsonb;
  v_code text;
begin
  res := kit_stock_box_create(p_ev, 'tshirt', 'M', p_qty, 1, p_expo, p_who);
  v_code := res->'codes'->>0;
  if v_code is null then raise exception 'TEST REPORT: cannot run, stock box: %', res; end if;
  res := pg_temp.place(p_ev, v_code, p_loc, p_who);
  if not (res->>'ok')::boolean then raise exception 'TEST REPORT: cannot run, put away: %', res; end if;
  update kit_stock_boxes set sponsor = p_sponsor where event_id = p_ev and code = v_code;
  return v_code;
end;
$$;

-- A corporate order of p_n runners, each with an M shirt only.
create or replace function pg_temp.order_of(p_ev uuid, p_cat uuid, p_grp text, p_n int, p_who text) returns uuid
language plpgsql as $$
declare
  res jsonb;
  i int;
begin
  for i in 1..p_n loop
    insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                               tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag,
                               kit_channel, kit_group, poc_name)
    values (p_ev, p_cat, 'paid', 0, p_grp || ' ' || i, 'manual', 'M', true, true, false, true, false,
            'corporate', p_grp, p_grp);
  end loop;
  res := kit_corp_order_create(p_ev, p_grp, p_who);
  if res->>'orderId' is null then raise exception 'TEST REPORT: cannot run, order %: %', p_grp, res; end if;
  return (res->>'orderId')::uuid;
end;
$$;

do $$
declare
  ev uuid;
  cat uuid;
  who text := 'test0075';
  sS text := 'Test 0075 S';
  sM text := 'Test 0075 M';
  sO text := 'Test 0075 O';
  pshirt text := 'test0075-shirt@test.local';
  res jsonb;
  bad text;
  loc text;
  oS uuid; oM uuid; oAny uuid;
  tS uuid; tAny uuid;
  codeS text; codeM text;
  bS1 text; bS2 text; bM1 text; bM2 text; bU text; bX text; bO text;
  ob text;
  msg text;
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
  res := kit_location_create(ev, array['SHELF75'], who);
  loc := res->'codes'->>0;
  if loc is null then raise exception 'TEST REPORT: cannot run, location: %', res; end if;
  perform kit_print_take(ev, 'T75', who);

  -- Order S takes sponsor S's shirts only (3 M), order M sponsor M's (2 M), order N any (2 M).
  oS := pg_temp.order_of(ev, cat, 'Test 0075 Co S', 3, who);
  perform kit_picker_set_active(ev, pshirt, 'Test 0075 Shirt', true, array['tshirt']);
  select id into tS from kit_tasks where order_id = oS and kind = 'tshirt';
  res := kit_accept_task(tS, pshirt);
  out := out || pg_temp.chk('setup: the shirt picker holds order S''s T-shirt task (3 M)',
    (res->>'ok')::boolean and kit_corp_due(oS, 'tshirt', 'M') = 3, res);
  oM := pg_temp.order_of(ev, cat, 'Test 0075 Co M', 2, who);
  oAny := pg_temp.order_of(ev, cat, 'Test 0075 Co N', 2, who);
  select id into tAny from kit_tasks where order_id = oAny and kind = 'tshirt';
  update kit_orders set tshirt_sponsor = sS where id = oS;
  update kit_orders set tshirt_sponsor = sM where id = oM;
  select code into codeS from kit_orders where id = oS;
  select code into codeM from kit_orders where id = oM;

  -- Stock, all M and put away: sponsor S two boxes of 2 (either one taken by another order leaves 2, less than the 3
  -- order S needs), sponsor M one box of 5, a box not mapped (5), a box not mapped set aside for the expo (5), and a
  -- box of a sponsor no order takes (5).
  bS1 := pg_temp.shirts(ev, 2, false, sS, loc, who);
  bS2 := pg_temp.shirts(ev, 2, false, sS, loc, who);
  bM1 := pg_temp.shirts(ev, 5, false, sM, loc, who);
  bU  := pg_temp.shirts(ev, 5, false, null, loc, who);
  bX  := pg_temp.shirts(ev, 5, true, null, loc, who);
  bO  := pg_temp.shirts(ev, 5, false, sO, loc, who);
  out := out || pg_temp.chk('setup: what each sponsor''s orders still need',
    kit_corp_sponsor_need(ev, sS, 'M') = 3 and kit_corp_sponsor_need(ev, sM, 'M') = 2
    and kit_corp_sponsor_need(ev, sO, 'M') = 0 and kit_corp_sponsor_need(ev, sS, 'L') = 0, null);

  -- -------------------------------------------------------------------------------------------- 1. A sponsor's order
  msg := kit_corp_stock_check(oS, 'tshirt', bM1);
  out := out || pg_temp.chk('sponsor order: another sponsor''s box refused',
    msg = bM1 || ' has ' || sM || ' shirts: this order takes ' || sS || ' shirts only', to_jsonb(msg));
  msg := kit_corp_stock_check(oS, 'tshirt', bO);
  out := out || pg_temp.chk('sponsor order: a box of a sponsor no order takes refused too',
    msg = bO || ' has ' || sO || ' shirts: this order takes ' || sS || ' shirts only', to_jsonb(msg));
  out := out || pg_temp.chk('sponsor order: its own sponsor''s box, a box not mapped, an expo box all taken',
    kit_corp_stock_check(oS, 'tshirt', bS1) is null and kit_corp_stock_check(oS, 'tshirt', lower(bS2)) is null
    and kit_corp_stock_check(oS, 'tshirt', bU) is null and kit_corp_stock_check(oS, 'tshirt', bX) is null, null);

  res := kit_corp_sources(tS);
  out := out || pg_temp.chk('sources, sponsor order: its own boxes first (one whole, one part), each with its sponsor',
    res->>'sponsor' = sS
    and jsonb_array_length(res->'sizes'->0->'whole') = 1
    and res->'sizes'->0->'whole'->0->>'sponsor' = sS
    and res->'sizes'->0->'whole'->0->>'code' in (bS1, bS2)
    and res->'sizes'->0->'part'->>'sponsor' = sS
    and res->'sizes'->0->'part'->>'code' in (bS1, bS2)
    and res->'sizes'->0->'part'->>'code' <> res->'sizes'->0->'whole'->0->>'code', res);
  update kit_stock_boxes set sponsor = sM where code in (bS1, bS2);
  res := kit_corp_sources(tS);
  out := out || pg_temp.chk('sources, sponsor order without boxes of its own: a box not mapped, expo too; never another''s',
    res->'sizes'->0->'whole' = '[]'::jsonb
    and res->'sizes'->0->'part'->>'code' in (bU, bX)
    and jsonb_typeof(res->'sizes'->0->'part'->'sponsor') = 'null', res);
  update kit_stock_boxes set sponsor = sS where code in (bS1, bS2);

  -- -------------------------------------------------------------------------------------------- 2. Any other order
  msg := kit_corp_stock_check(oAny, 'tshirt', bX);
  out := out || pg_temp.chk('other order: an expo box refused (as before)', msg = bX || ' is set aside for the expo', to_jsonb(msg));
  out := out || pg_temp.chk('other order: a box not mapped, a box of a sponsor no order takes: taken',
    kit_corp_stock_check(oAny, 'tshirt', bU) is null and kit_corp_stock_check(oAny, 'tshirt', bO) is null
    and kit_corp_sponsor_kept((select id from kit_stock_boxes where event_id = ev and code = bO)) is null, null);
  msg := kit_corp_stock_check(oAny, 'tshirt', bS1);
  out := out || pg_temp.chk('other order: a sponsor''s box refused while its other boxes hold less than its orders need',
    msg = bS1 || ' has ' || sS || ' shirts, kept for Test 0075 Co S (' || codeS || '): take another size M box', to_jsonb(msg));
  msg := kit_corp_stock_check(oAny, 'tshirt', bM1);
  out := out || pg_temp.chk('other order: the only box of sponsor M refused, kept for order M',
    msg = bM1 || ' has ' || sM || ' shirts, kept for Test 0075 Co M (' || codeM || '): take another size M box', to_jsonb(msg));
  res := kit_corp_sources(tAny);
  out := out || pg_temp.chk('sources, other order: a box not mapped first; never a kept box nor the expo''s',
    jsonb_typeof(res->'sponsor') = 'null'
    and res->'sizes'->0->'whole' = '[]'::jsonb
    and res->'sizes'->0->'part'->>'code' = bU, res);
  update kit_stock_boxes set status = 'empty', qty_left = 0 where event_id = ev and code in (bU, bO);
  res := kit_corp_sources(tAny);
  out := out || pg_temp.chk('sources, other order, only kept and expo boxes left: nothing to take',
    res->'sizes'->0->'whole' = '[]'::jsonb and jsonb_typeof(res->'sizes'->0->'part') = 'null', res);

  bM2 := pg_temp.shirts(ev, 5, false, sM, loc, who);
  out := out || pg_temp.chk('other order: once sponsor M''s other box holds its need, a box of M is taken',
    kit_corp_stock_check(oAny, 'tshirt', bM1) is null and kit_corp_stock_check(oAny, 'tshirt', bM2) is null, null);
  res := kit_corp_sources(tAny);
  out := out || pg_temp.chk('sources, other order: the free box of M is shown',
    res->'sizes'->0->'part'->>'code' in (bM1, bM2) and res->'sizes'->0->'part'->>'sponsor' = sM, res);
  update kit_orders set status = 'fulfilled' where id = oM;
  out := out || pg_temp.chk('other order: a sponsor whose orders are all done keeps nothing',
    kit_corp_sponsor_need(ev, sM, 'M') = 0
    and kit_corp_sponsor_kept((select id from kit_stock_boxes where event_id = ev and code = bM1)) is null, null);
  update kit_orders set status = 'picking' where id = oM;
  update kit_stock_boxes set status = 'stock', qty_left = 5 where event_id = ev and code in (bU, bO);

  -- -------------------------------------------------------------------------------------------- 3. Taking (kit_corp_source)
  res := kit_corp_box_new(tS, 'T75', pshirt);
  ob := res->'box'->>'code';
  res := kit_corp_box_label(tS, ob, pshirt);
  out := out || pg_temp.chk('setup: order S has a box open and labelled', ob is not null and (res->>'ok')::boolean, res);
  res := kit_corp_source(tS, bM1, pshirt);
  out := out || pg_temp.chk('take: another sponsor''s box refused',
    pg_temp.no(res, bM1 || ' has ' || sM || ' shirts: this order takes ' || sS || ' shirts only'), res);
  res := kit_corp_source(tS, bX, pshirt);
  out := out || pg_temp.chk('take: an expo box not mapped taken by the sponsor''s order', (res->>'ok')::boolean, res);
  res := kit_corp_source(tS, bS1, pshirt);
  out := out || pg_temp.chk('take: its own sponsor''s box taken', (res->>'ok')::boolean, res);

  -- -------------------------------------------------------------------------------------------- 4. Rights
  select string_agg(p, ', ') into bad
  from unnest(array['kit_corp_sponsor_need(uuid, text, text)', 'kit_corp_sponsor_kept(uuid)',
                    'kit_corp_stock_check(uuid, text, text)', 'kit_corp_sources(uuid)']) p
  where has_function_privilege('anon', p, 'execute') or has_function_privilege('authenticated', p, 'execute')
     or not has_function_privilege('service_role', p, 'execute');
  out := out || pg_temp.chk('rights: service role only', bad is null, to_jsonb(bad));

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed%', fails, out;
end $$;
