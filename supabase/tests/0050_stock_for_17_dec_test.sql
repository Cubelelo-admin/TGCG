-- Test script for 0050_stock_for_17_dec.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it walks the stock flow of 17 Dec:
--   - the new columns and tables, Retail on any item, a kit box always Retail, 0047's functions unchanged;
--   - the retail need (expo runners' kits + the spare) and the spare setting;
--   - item names, inbound lists (refusals, dry run, the Retail/Corporate split);
--   - Pack first and the corporate offer order;
--   - last in, first out pick suggestions;
--   - moving a box between Retail and Corporate;
--   - kit builds (start, take, undo, weigh, finish, cancel);
--   - rights.
-- Test rows use names starting "Test 0050", companies "Test 0050 Co A", "Co B", "Co C", station T50, pickers
-- test0050-p1/p2/p3@test.local and the kit builders test0050-in@test.local, test0050-in2@test.local. Other pickers of
-- the event are paused for the run. Live stock makes the holdings unknown in advance, so the event's other boxes of an
-- item and size the run counts are marked empty first (rolled back with everything else).
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change
-- (order, box, stock box, build, location and registration codes skip a few numbers).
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

-- One row of the Retail board, or an empty object.
create or replace function pg_temp.row(p_event uuid, p_item text, p_size text) returns jsonb language sql as $$
  select coalesce((select r from jsonb_array_elements(kit_retail_board(p_event)->'rows') r
                   where r->>'item' = p_item and (r->>'size') is not distinct from p_size), '{}'::jsonb)
$$;

create or replace function pg_temp.n(p_row jsonb, p_key text) returns int language sql as $$
  select coalesce((p_row->>p_key)::int, 0)
$$;

-- The event's other stock boxes of an item and size leave the count for the run (rolled back at the end).
create or replace function pg_temp.clear(p_event uuid, p_item text, p_size text) returns void language sql as $$
  update kit_stock_boxes set status = 'empty', qty_left = 0
  where event_id = p_event and item = p_item and size is not distinct from p_size and status = 'stock'
$$;

-- A stock box made with 0047's function, put away at a location; Retail when asked. Returns the code.
create or replace function pg_temp.sb(p_event uuid, p_item text, p_size text, p_qty int, p_retail boolean,
                                      p_loc text, p_ago interval default null)
returns text language plpgsql as $$
declare
  res jsonb;
  v_code text;
begin
  res := kit_stock_box_create(p_event, p_item, p_size, p_qty, 1, false, 'test0050');
  v_code := res->'codes'->>0;
  if v_code is null then raise exception 'pg_temp.sb: %', res; end if;
  if p_retail then update kit_stock_boxes set for_expo = true where code = v_code; end if;
  if p_loc is not null then
    perform kit_stock_place(p_event, v_code, p_loc, 'test0050');
    if p_ago is not null then update kit_stock_boxes set put_away_at = now() - p_ago where code = v_code; end if;
  end if;
  return v_code;
end $$;

do $$
declare
  ev uuid;
  cat uuid;
  kcat uuid;
  who text := 'test0050';
  p1 text := 'test0050-p1@test.local';
  p2 text := 'test0050-p2@test.local';
  p3 text := 'test0050-p3@test.local';
  pin text := 'test0050-in@test.local';
  pin2 text := 'test0050-in2@test.local';
  res jsonb;
  b jsonb;
  b2 jsonb;
  v_n int;
  v_m int;
  v_txt text;
  v_seq bigint;
  la text;
  -- runners
  r1 uuid; r2 uuid; r3 uuid; r4 uuid; r5 uuid; r6 uuid; r_ns uuid; r_x1 uuid; r_x2 uuid;
  -- orders
  oa uuid; ob uuid; oc uuid;
  ta uuid; tb uuid; tc uuid;
  ca text; cb text;
  kb text;
  -- stock
  l1 text; l2 text; l3 text; lr text; lw text;
  sbx text; sbk text;
  k_bag text; k_bot text; k_bot2 text; k_nap text; k_clip text; k_cbot text; k_ts text; k_cw text; k_bag0 text;
  bu uuid; bu2 uuid;
  bcode text;
  v_bag_have int;
  v_kit_have int;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id into cat from ticket_categories
  where event_id = ev and bib_prefix is not null and not hidden_from_picker and bib_fixed_label is null
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no race category'; end if;
  select id into kcat from ticket_categories where event_id = ev and bib_fixed_label = 'SUPERHERO'
  order by sort_order, id limit 1;

  update kit_pickers set active = false where event_id = ev;          -- only the test pickers take offers
  res := kit_location_create(ev, array['Test 0050 Shelf A'], who);
  la := res->'codes'->>0;
  perform kit_zone_create(ev, 2, 'small', who);
  perform kit_print_take(ev, 'T50', who);
  perform kit_retail_spare_save(ev, 5, who);                          -- the default, whatever the live setting

  -- -------------------------------------------------------------------------------------------- 1. Shape
  out := out || pg_temp.chk('new columns: supplier_ref, build_id, retail_spare_pct default 5, pack_first_at',
    exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'kit_stock_boxes'
            and column_name = 'supplier_ref')
    and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'kit_stock_boxes'
                and column_name = 'build_id')
    and (select column_default from information_schema.columns where table_schema = 'public'
         and table_name = 'kit_stock_settings' and column_name = 'retail_spare_pct') = '5'
    and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'kit_orders'
                and column_name = 'pack_first_at'), null);
  out := out || pg_temp.chk('new tables: kit_kit_builds and kit_kit_build_lines, RLS on',
    (select count(*) from pg_class where relname in ('kit_kit_builds', 'kit_kit_build_lines') and relrowsecurity) = 2, null);
  begin
    insert into kit_stock_boxes (event_id, code, item, qty_in, qty_left, for_expo)
    values (ev, 'SB-T0050-A', 'bottle', 5, 5, true);
    v_txt := 'inserted';
    raise exception 'undo';
  exception when others then
    if v_txt is null then v_txt := sqlerrm; end if;
  end;
  out := out || pg_temp.chk('check: a Retail bottle box is allowed', v_txt = 'inserted', to_jsonb(v_txt));
  v_txt := null;
  begin
    insert into kit_stock_boxes (event_id, code, item, qty_in, qty_left, for_expo)
    values (ev, 'SB-T0050-B', 'kit', 5, 5, false);
    v_txt := 'inserted';
  exception when check_violation then
    v_txt := 'refused';
  end;
  out := out || pg_temp.chk('check: a Corporate kit box is refused', v_txt = 'refused', to_jsonb(v_txt));
  out := out || pg_temp.chk('0047''s 7-input stock box create still refuses a Retail bottle; set_expo still there',
    pg_temp.no(kit_stock_box_create(ev, 'bottle', null, 10, 1, true, who), 'Only T-shirt boxes are set aside for the expo')
    and to_regprocedure('kit_stock_box_set_expo(uuid, text, boolean, text)') is not null, null);

  -- -------------------------------------------------------------------------------------------- 2. Need
  b := pg_temp.row(ev, 'tshirt', 'M');
  b2 := jsonb_build_object('bag', pg_temp.n(pg_temp.row(ev, 'bag', null), 'runners'),
                           'kit', pg_temp.n(pg_temp.row(ev, 'kit', null), 'runners'),
                           'hero', pg_temp.n(pg_temp.row(ev, 'superhero', null), 'runners'),
                           'noSize', (kit_retail_board(ev)->>'noSize')::int);
  -- 4 with T-shirt M and a PACK, 1 with T-shirt M only, 1 child (SUPERHERO BIB), 1 with no size yet.
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag)
  values (ev, cat, 'paid', 0, 'Test 0050 Expo 1', 'manual', 'M', true, true, false, true, true) returning id into r1;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag)
  values (ev, cat, 'paid', 0, 'Test 0050 Expo 2', 'manual', 'M', true, true, false, true, true) returning id into r2;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag)
  values (ev, cat, 'paid', 0, 'Test 0050 Expo 3', 'manual', 'M', true, true, false, true, true) returning id into r3;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag)
  values (ev, cat, 'paid', 0, 'Test 0050 Expo 4', 'manual', 'M', true, true, false, true, true) returning id into r4;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag)
  values (ev, cat, 'paid', 0, 'Test 0050 Expo 5', 'manual', 'M', true, true, false, true, false) returning id into r5;
  if kcat is not null then
    insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                               tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag)
    values (ev, kcat, 'paid', 0, 'Test 0050 Kid', 'manual', null, true, true, true, true, true) returning id into r6;
  end if;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag)
  values (ev, cat, 'paid', 0, 'Test 0050 No Size', 'manual', null, true, true, false, true, false) returning id into r_ns;

  out := out || pg_temp.chk('need: T-shirt M +5, PACK items and kits +4, SUPERHERO BIB +1, no size +1',
    pg_temp.n(pg_temp.row(ev, 'tshirt', 'M'), 'runners') = pg_temp.n(b, 'runners') + 5
    and pg_temp.n(pg_temp.row(ev, 'bag', null), 'runners') = (b2->>'bag')::int + 4
    and pg_temp.n(pg_temp.row(ev, 'bottle', null), 'runners') = (b2->>'bag')::int + 4
    and pg_temp.n(pg_temp.row(ev, 'napkin', null), 'runners') = (b2->>'bag')::int + 4
    and pg_temp.n(pg_temp.row(ev, 'clip', null), 'runners') = (b2->>'bag')::int + 4
    and pg_temp.n(pg_temp.row(ev, 'kit', null), 'runners') = (b2->>'kit')::int + 4
    and (kcat is null or pg_temp.n(pg_temp.row(ev, 'superhero', null), 'runners') = (b2->>'hero')::int + 1)
    and (kit_retail_board(ev)->>'noSize')::int = (b2->>'noSize')::int + 1, kit_retail_board(ev));
  out := out || pg_temp.chk('need: every row is ceil(runners × 105 / 100); no BIB row',
    not exists (select 1 from jsonb_array_elements(kit_retail_board(ev)->'rows') r
                where (r->>'need')::int <> ceil((r->>'runners')::int * 105 / 100.0)::int)
    and not exists (select 1 from jsonb_array_elements(kit_retail_board(ev)->'rows') r where r->>'item' = 'bib')
    and (kit_retail_board(ev)->>'sparePct')::int = 5, kit_retail_board(ev));
  update registrations set kit_channel = 'corporate', kit_group = 'Test 0050 Co X' where id = r5;
  out := out || pg_temp.chk('need: a runner moved to corporate drops out',
    pg_temp.n(pg_temp.row(ev, 'tshirt', 'M'), 'runners') = pg_temp.n(b, 'runners') + 4, pg_temp.row(ev, 'tshirt', 'M'));
  update registrations set kit_channel = 'expo', kit_group = null where id = r5;
  res := kit_retail_spare_save(ev, 51, who);
  out := out || pg_temp.chk('spare: 51 refused', pg_temp.no(res, 'The spare is 0 to 50%'), res);
  res := kit_retail_spare_save(ev, null, who);
  out := out || pg_temp.chk('spare: empty refused', pg_temp.no(res, 'The spare is 0 to 50%'), res);
  res := kit_retail_spare_save(ev, 0, who);
  out := out || pg_temp.chk('spare: 0 saved, need = runners, logged',
    pg_temp.yes(res, 'Saved: retail need = expo runners + 0%')
    and not exists (select 1 from jsonb_array_elements(kit_retail_board(ev)->'rows') r
                    where (r->>'need')::int <> (r->>'runners')::int)
    and exists (select 1 from kit_log where event_id = ev and action = 'stock' and detail = 'settings: retail spare 0%'),
    res);
  res := kit_retail_spare_save(ev, 5, who);
  out := out || pg_temp.chk('spare: back to 5', pg_temp.yes(res, 'Saved: retail need = expo runners + 5%'), res);

  -- -------------------------------------------------------------------------------------------- 3. Item names
  out := out || pg_temp.chk('item names: T-shirt, t shirts, SUPERHERO BIB, Bib clips, Bib clip set, Bottles, Kits; cap null',
    kit_item_key('T-shirt') = 'tshirt' and kit_item_key(' t shirts ') = 'tshirt'
    and kit_item_key('SUPERHERO BIB') = 'superhero' and kit_item_key('Bib clips') = 'clip'
    and kit_item_key('Bib clip set') = 'clip' and kit_item_key('Bottles') = 'bottle' and kit_item_key('Kits') = 'kit'
    and kit_item_key('BIB') = 'bib' and kit_item_key('Kit bag') = 'bag' and kit_item_key('cap') is null, null);

  -- -------------------------------------------------------------------------------------------- 4. Inbound list
  select last_value into v_seq from kit_stock_box_seq;
  res := kit_inbound_list(ev, '[]', false, who);
  out := out || pg_temp.chk('list: empty refused', pg_temp.no(res, 'The list is empty'), res);
  res := kit_inbound_list(ev, '{"item": "bag"}', false, who);
  out := out || pg_temp.chk('list: not an array refused', pg_temp.no(res, 'The list is empty'), res);
  res := kit_inbound_list(ev, (select jsonb_agg(jsonb_build_object('item', 'bag', 'qty', 1)) from generate_series(1, 301)),
                          false, who);
  out := out || pg_temp.chk('list: 301 rows refused', pg_temp.no(res, 'At most 300 rows at a time'), res);
  res := kit_inbound_list(ev, '[{"row": 2, "item": "bag", "qty": 10}, {"row": 3, "item": "cap", "qty": 10}]', false, who);
  out := out || pg_temp.chk('list: an unknown item refused with its row', pg_temp.no(res, 'Row 3: unknown item "cap"'), res);
  res := kit_inbound_list(ev, '[{"item": "BIBs", "qty": 10}]', false, who);
  out := out || pg_temp.chk('list: BIBs refused (row = position)',
    pg_temp.no(res, 'Row 1: BIBs stay in their folders: no stock boxes'), res);
  res := kit_inbound_list(ev, '[{"row": 4, "item": "kit", "qty": 10}]', false, who);
  out := out || pg_temp.chk('list: kits refused', pg_temp.no(res, 'Row 4: kit boxes are made with Make kits'), res);
  res := kit_inbound_list(ev, '[{"row": 5, "item": "T-shirt", "qty": 10}]', false, who);
  out := out || pg_temp.chk('list: a T-shirt with no size refused', pg_temp.no(res, 'Row 5: T-shirt size? (XS to XXXL)'), res);
  res := kit_inbound_list(ev, '[{"row": 5, "item": "T-shirt", "size": "XXL5", "qty": 10}]', false, who);
  out := out || pg_temp.chk('list: an unknown size refused', pg_temp.no(res, 'Row 5: T-shirt size? (XS to XXXL)'), res);
  res := kit_inbound_list(ev, '[{"row": 6, "item": "Bottle", "size": "M", "qty": 10}]', false, who);
  out := out || pg_temp.chk('list: a size on a bottle refused', pg_temp.no(res, 'Row 6: only T-shirts have a size'), res);
  res := kit_inbound_list(ev, '[{"row": 7, "item": "Bottle", "qty": "0"}]', false, who);
  out := out || pg_temp.chk('list: qty 0 refused', pg_temp.no(res, 'Row 7: a box holds 1 to 10000'), res);
  res := kit_inbound_list(ev, '[{"row": 7, "item": "Bottle", "qty": "2.5"}]', false, who);
  out := out || pg_temp.chk('list: qty 2.5 refused', pg_temp.no(res, 'Row 7: a box holds 1 to 10000'), res);
  res := kit_inbound_list(ev, '[{"row": 8, "item": "Bottle", "qty": 10, "boxes": 201}]', false, who);
  out := out || pg_temp.chk('list: 201 boxes refused', pg_temp.no(res, 'Row 8: 1 to 200 boxes'), res);
  res := kit_inbound_list(ev, '[{"row": 8, "item": "Bottle", "qty": 10, "boxes": "0"}]', false, who);
  out := out || pg_temp.chk('list: 0 boxes refused', pg_temp.no(res, 'Row 8: 1 to 200 boxes'), res);
  res := kit_inbound_list(ev, jsonb_build_array(jsonb_build_object('row', 9, 'item', 'Bottle', 'qty', 10,
                                                                   'ref', repeat('x', 41))), false, who);
  out := out || pg_temp.chk('list: a long supplier box number refused',
    pg_temp.no(res, 'Row 9: the supplier box number is over 40 characters'), res);
  res := kit_inbound_list(ev, '[{"item": "Bottle", "qty": 10, "boxes": 200}, {"item": "Bag", "qty": 10, "boxes": 200},
                                {"item": "Napkin", "qty": 10, "boxes": 101}]', false, who);
  out := out || pg_temp.chk('list: 501 boxes refused', pg_temp.no(res, 'That list makes 501 boxes: at most 500 at a time'), res);
  out := out || pg_temp.chk('list: the refusals made nothing',
    (select last_value from kit_stock_box_seq) = v_seq, null);

  -- XXXL: two test runners; the event's other XXXL boxes out of the count.
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag)
  values (ev, cat, 'paid', 0, 'Test 0050 XXXL 1', 'manual', 'XXXL', true, true, false, true, false) returning id into r_x1;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag)
  values (ev, cat, 'paid', 0, 'Test 0050 XXXL 2', 'manual', 'XXXL', true, true, false, true, false) returning id into r_x2;
  perform pg_temp.clear(ev, 'tshirt', 'XXXL');
  perform pg_temp.clear(ev, 'tshirt', 'M');
  v_n := pg_temp.n(pg_temp.row(ev, 'tshirt', 'XXXL'), 'need');
  out := out || pg_temp.chk('list: XXXL holds nothing, its need at least 3',
    pg_temp.n(pg_temp.row(ev, 'tshirt', 'XXXL'), 'have') = 0 and v_n >= 3, pg_temp.row(ev, 'tshirt', 'XXXL'));
  b := jsonb_build_array(jsonb_build_object('row', 2, 'item', 'tshirt', 'size', 'xxxl', 'qty', v_n),
                         jsonb_build_object('row', 3, 'item', 'T-shirt', 'size', '3XL', 'qty', '5', 'boxes', '',
                                            'ref', ' S-17 '));
  res := kit_inbound_list(ev, b, true, who);
  out := out || pg_temp.chk('dry run: 1 Retail (the need), 1 Corporate; nothing made, no code used',
    pg_temp.yes(res, '2 boxes: 1 Retail, 1 Corporate')
    and (res->'rows'->0->>'retail')::int = 1 and (res->'rows'->1->>'retail')::int = 0
    and res->'rows'->1->>'size' = 'XXXL' and (res->'rows'->1->>'boxes')::int = 1
    and res->'codes' is null and (select last_value from kit_stock_box_seq) = v_seq, res);
  res := kit_inbound_list(ev, b, false, who);
  out := out || pg_temp.chk('real run: the same split, codes made in order',
    pg_temp.yes(res, '2 boxes made: 1 Retail, 1 Corporate')
    and jsonb_array_length(res->'codes') = 2
    and (res->'codes'->0->>'retail')::boolean and not (res->'codes'->1->>'retail')::boolean, res);
  out := out || pg_temp.chk('real run: Retail on the first box, the supplier box on the second, the log says which',
    (select for_expo and qty_in = v_n and qty_left = v_n and supplier_ref is null and location_id is null
     from kit_stock_boxes where code = res->'codes'->0->>'code')
    and (select not for_expo and qty_in = 5 and supplier_ref = 'S-17' and size = 'XXXL'
         from kit_stock_boxes where code = res->'codes'->1->>'code')
    and exists (select 1 from kit_log where event_id = ev and box_code = res->'codes'->0->>'code'
                and action = 'stock-create' and detail = v_n || ' × T-shirt XXXL · Retail')
    and exists (select 1 from kit_log where event_id = ev and box_code = res->'codes'->1->>'code'
                and action = 'stock-create' and detail = '5 × T-shirt XXXL · Corporate · supplier box S-17'), res);
  out := out || pg_temp.chk('board: XXXL now holds its need, 1 Retail and 1 Corporate box waiting',
    pg_temp.n(pg_temp.row(ev, 'tshirt', 'XXXL'), 'have') = v_n
    and pg_temp.n(pg_temp.row(ev, 'tshirt', 'XXXL'), 'retailBoxes') = 1
    and pg_temp.n(pg_temp.row(ev, 'tshirt', 'XXXL'), 'corporateLeft') = 5
    and pg_temp.n(pg_temp.row(ev, 'tshirt', 'XXXL'), 'waitingBoxes') = 2, pg_temp.row(ev, 'tshirt', 'XXXL'));
  v_m := pg_temp.n(pg_temp.row(ev, 'tshirt', 'M'), 'need');
  res := kit_inbound_list(ev, jsonb_build_array(jsonb_build_object('item', 'T-shirt', 'size', 'M',
                                                                   'qty', ceil(v_m / 2.0)::int, 'boxes', 3)), false, who);
  out := out || pg_temp.chk('one row of 3 boxes of half the need: 2 Retail, 1 Corporate',
    pg_temp.yes(res, '3 boxes of ' || ceil(v_m / 2.0)::int || ' × T-shirt M made: 2 Retail, 1 Corporate'), res);

  -- -------------------------------------------------------------------------------------------- 5. Pack first
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             kit_bib, kit_bag, kit_tshirt)
  select ev, cat, 'paid', 0, 'Test 0050 Co A ' || g, 'manual', 'L', true, true, 'corporate', 'Test 0050 Co A',
         'Test 0050 Co A', false, false, true
  from generate_series(1, 5) g;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             kit_bib, kit_bag, kit_tshirt)
  values (ev, cat, 'paid', 0, 'Test 0050 Co B 1', 'manual', 'M', true, true, 'corporate', 'Test 0050 Co B',
          'Test 0050 Co B', false, false, true),
         (ev, cat, 'paid', 0, 'Test 0050 Co C 1', 'manual', 'M', true, true, 'corporate', 'Test 0050 Co C',
          'Test 0050 Co C', false, false, true);
  res := kit_corp_order_create(ev, 'Test 0050 Co A', who); oa := (res->>'orderId')::uuid; ca := res->>'code';
  res := kit_corp_order_create(ev, 'Test 0050 Co B', who); ob := (res->>'orderId')::uuid; cb := res->>'code';
  res := kit_corp_order_create(ev, 'Test 0050 Co C', who); oc := (res->>'orderId')::uuid;
  select id into ta from kit_tasks where order_id = oa;
  select id into tb from kit_tasks where order_id = ob;
  select id into tc from kit_tasks where order_id = oc;
  update kit_tasks set queued_at = now() - interval '1000 days' where id = ta;      -- A, B, C in that order (A before
                                                                                   -- any live task)
  update kit_tasks set queued_at = now() - interval '2 minutes' where id = tb;
  update kit_tasks set queued_at = now() - interval '1 minute' where id = tc;
  out := out || pg_temp.chk('pack first: three orders, one T-shirt task each',
    oa is not null and ob is not null and oc is not null and ta is not null and tb is not null and tc is not null, null);

  res := kit_corp_pack_first(oc, true, who);
  out := out || pg_temp.chk('pack first: C marked (1 order marked), logged',
    pg_temp.yes(res, (select code from kit_orders where id = oc) || ' packs first (1 order marked)')
    and (select pack_first_at is not null from kit_orders where id = oc)
    and exists (select 1 from kit_log where event_id = ev and action = 'pack-first' and detail = 'marked'), res);
  res := kit_corp_pack_first(oc, true, who);
  out := out || pg_temp.chk('pack first: C again',
    pg_temp.yes(res, (select code from kit_orders where id = oc) || ' is already Pack first'), res);
  res := kit_corp_pack_first(ob, true, who);
  out := out || pg_temp.chk('pack first: B marked (2 orders marked)', pg_temp.yes(res, cb || ' packs first (2 orders marked)'), res);
  perform kit_picker_set_active(ev, p1, 'Test 0050 P1', true, array['tshirt']);
  perform kit_picker_set_active(ev, p2, 'Test 0050 P2', true, array['tshirt']);
  perform kit_picker_set_active(ev, p3, 'Test 0050 P3', true, array['tshirt']);
  out := out || pg_temp.chk('dispatch: C (marked first), then B (marked second), then A (oldest, unmarked)',
    (select picker_id from kit_tasks where id = tc) = (select id from kit_pickers where event_id = ev and email = p1)
    and (select picker_id from kit_tasks where id = tb) = (select id from kit_pickers where event_id = ev and email = p2)
    and (select picker_id from kit_tasks where id = ta) = (select id from kit_pickers where event_id = ev and email = p3),
    (select jsonb_agg(jsonb_build_object('o', o.code, 'picker', p.email)) from kit_tasks t join kit_orders o on o.id = t.order_id
     left join kit_pickers p on p.id = t.picker_id where t.id in (ta, tb, tc)));
  res := kit_corp_pack_first(ob, false, who);
  out := out || pg_temp.chk('pack first: B cleared, logged',
    pg_temp.yes(res, cb || ' packs in turn again') and (select pack_first_at is null from kit_orders where id = ob)
    and exists (select 1 from kit_log where event_id = ev and action = 'pack-first' and detail = 'cleared'), res);
  res := kit_corp_pack_first(ob, false, who);
  out := out || pg_temp.chk('pack first: B not marked', pg_temp.yes(res, cb || ' isn''t marked'), res);
  res := kit_corp_pack_first(gen_random_uuid(), true, who);
  out := out || pg_temp.chk('pack first: not an order refused', pg_temp.no(res, 'Not a corporate order'), res);
  update kit_orders set status = 'fulfilled' where id = ob;
  res := kit_corp_pack_first(ob, true, who);
  out := out || pg_temp.chk('pack first: a handed-over order refused', pg_temp.no(res, cb || ' is handed over: nothing left to pack'), res);
  update kit_orders set status = 'picking' where id = ob;

  -- -------------------------------------------------------------------------------------------- 6. LIFO
  perform kit_accept_task(ta, p3);
  perform pg_temp.clear(ev, 'tshirt', 'L');
  l1 := pg_temp.sb(ev, 'tshirt', 'L', 3, false, la, interval '3 minutes');
  l2 := pg_temp.sb(ev, 'tshirt', 'L', 3, false, la, interval '2 minutes');
  l3 := pg_temp.sb(ev, 'tshirt', 'L', 3, false, la, interval '1 minute');
  lr := pg_temp.sb(ev, 'tshirt', 'L', 2, true, la, interval '30 seconds');
  lw := pg_temp.sb(ev, 'tshirt', 'L', 2, false, null);
  res := kit_corp_sources(ta);
  out := out || pg_temp.chk('sources: 5 L due, boxes of 3; whole = the newest, part = the next newest (unopened)',
    res->'sizes'->0->>'size' = 'L' and (res->'sizes'->0->>'left')::int = 5
    and jsonb_array_length(res->'sizes'->0->'whole') = 1 and res->'sizes'->0->'whole'->0->>'code' = l3
    and res->'sizes'->0->'part'->>'code' = l2 and not (res->'sizes'->0->'part'->>'open')::boolean, res);
  res := kit_corp_box_new(ta, 'T50', p3);
  kb := res->'box'->>'code';
  perform kit_corp_box_label(ta, kb, p3);
  perform kit_corp_source(ta, l1, p3);
  res := kit_corp_add(ta, 1, null, p3);
  res := kit_corp_sources(ta);
  out := out || pg_temp.chk('sources: after 1 counted from the oldest: whole = the newest, part = the open one',
    (res->'sizes'->0->>'left')::int = 4
    and jsonb_array_length(res->'sizes'->0->'whole') = 1 and res->'sizes'->0->'whole'->0->>'code' = l3
    and res->'sizes'->0->'part'->>'code' = l1 and (res->'sizes'->0->'part'->>'open')::boolean, res);
  out := out || pg_temp.chk('sources: the Retail box and the box not put away are never listed',
    not (res::text like '%' || lr || '%') and not (res::text like '%' || lw || '%'), res);

  -- -------------------------------------------------------------------------------------------- 7. Move
  insert into kit_stock_boxes (event_id, code, item, qty_in, qty_left, for_expo)
  values (ev, 'SB-T0050-KIT', 'kit', 5, 5, true);
  res := kit_stock_box_retail(ev, 'SB-T0050-NONE', true, who);
  out := out || pg_temp.chk('move: unknown refused', pg_temp.no(res, 'Unknown stock box SB-T0050-NONE'), res);
  res := kit_stock_box_retail(ev, 'sb-t0050-kit', false, who);
  out := out || pg_temp.chk('move: a kit box refused', pg_temp.no(res, 'Kit boxes are always Retail'), res);
  sbx := pg_temp.sb(ev, 'bottle', null, 3, false, la);
  perform kit_stock_box_correct(ev, sbx, 0, 'test empty', who);
  res := kit_stock_box_retail(ev, sbx, true, who);
  out := out || pg_temp.chk('move: an empty box refused', pg_temp.no(res, sbx || ' isn''t stock any more'), res);
  res := kit_stock_box_retail(ev, l1, true, who);
  out := out || pg_temp.chk('move: a box with something taken refused',
    pg_temp.no(res, l1 || ' is already open: only an unopened box moves between Retail and Corporate'), res);
  perform kit_corp_source(ta, l2, p3);                                 -- counting from it, nothing taken yet
  res := kit_stock_box_retail(ev, l2, true, who);
  out := out || pg_temp.chk('move: a box a picker counts from refused',
    pg_temp.no(res, l2 || ' is already open: only an unopened box moves between Retail and Corporate'), res);
  perform kit_stock_box_correct(ev, l3, 1, 'test count', who);          -- a correction doesn't open a box
  res := kit_stock_box_retail(ev, l3, true, who);
  b := pg_temp.row(ev, 'tshirt', 'L');
  out := out || pg_temp.chk('move: a corrected, unopened box to Retail, with the totals; logged',
    pg_temp.yes(res, l3 || ' is Retail now: reprint its label. Retail T-shirt L: '
      || kit_n(pg_temp.n(b, 'have')) || ' of ' || kit_n(pg_temp.n(b, 'need')) || ' needed')
    and (select for_expo from kit_stock_boxes where code = l3)
    and exists (select 1 from kit_log where event_id = ev and box_code = l3 and action = 'retail'
                and detail = 'Corporate → Retail'), res);
  res := kit_stock_box_retail(ev, l3, true, who);
  out := out || pg_temp.chk('move: already Retail', pg_temp.yes(res, l3 || ' is already Retail'), res);
  res := kit_stock_box_retail(ev, lower(l3), false, who);
  out := out || pg_temp.chk('move: back to Corporate',
    (res->>'ok')::boolean and res->>'message' like l3 || ' is Corporate now: reprint its label. Retail T-shirt L: %'
    and not (select for_expo from kit_stock_boxes where code = l3), res);

  -- -------------------------------------------------------------------------------------------- 8. Kit builds
  perform pg_temp.clear(ev, 'bag', null);
  k_bag := pg_temp.sb(ev, 'bag', null, 5, true, la);
  k_bag0 := pg_temp.sb(ev, 'bag', null, 2, true, la);
  perform kit_stock_box_correct(ev, k_bag0, 0, 'test empty', who);
  k_bot := pg_temp.sb(ev, 'bottle', null, 2, true, la);
  k_bot2 := pg_temp.sb(ev, 'bottle', null, 5, true, la);
  k_nap := pg_temp.sb(ev, 'napkin', null, 5, true, la);
  k_clip := pg_temp.sb(ev, 'clip', null, 10, true, la);
  k_cbot := pg_temp.sb(ev, 'bottle', null, 5, false, la);
  k_ts := pg_temp.sb(ev, 'tshirt', 'S', 5, true, la);
  k_cw := pg_temp.sb(ev, 'clip', null, 5, true, null);
  perform kit_inv_item_save(ev, 'clip', '{100}', true, 12.5, 2, who);
  v_bag_have := pg_temp.n(pg_temp.row(ev, 'bag', null), 'have');
  v_kit_have := pg_temp.n(pg_temp.row(ev, 'kit', null), 'have');

  res := kit_kit_build_start(ev, 0, pin);
  out := out || pg_temp.chk('build: 0 kits refused', pg_temp.no(res, 'Type how many kits: 1 to 5000'), res);
  res := kit_kit_build_start(ev, 5001, pin);
  out := out || pg_temp.chk('build: 5001 kits refused', pg_temp.no(res, 'Type how many kits: 1 to 5000'), res);
  res := kit_kit_build_start(ev, 3, pin);
  bu := (res->'build'->>'id')::uuid;
  bcode := res->'build'->>'code';
  out := out || pg_temp.chk('build: started, MK- code, logged',
    pg_temp.yes(res, bcode || ': 3 kits. Scan a Retail box of bags, bottles, napkins or bib clip sets')
    and bcode ~ '^MK-\d{4,}$'
    and exists (select 1 from kit_log where event_id = ev and box_code = bcode and action = 'kit-build' and detail = 'start 3'),
    res);
  res := kit_kit_build_start(ev, 2, pin);
  out := out || pg_temp.chk('build: a second open build refused',
    pg_temp.no(res, 'You have ' || bcode || ' open (3 kits): finish or cancel it'), res);
  res := kit_kit_build_source(bu, k_bag, pin2);
  out := out || pg_temp.chk('build: another person refused', pg_temp.no(res, 'This isn''t your kit build'), res);
  res := kit_kit_build_add(bu, 1, null, pin);
  out := out || pg_temp.chk('build: add before a box refused', pg_temp.no(res, 'Scan the Retail box you take from'), res);
  res := kit_kit_build_source(bu, 'SB-T0050-NONE', pin);
  out := out || pg_temp.chk('source: unknown refused', pg_temp.no(res, 'Unknown stock box SB-T0050-NONE'), res);
  res := kit_kit_build_source(bu, k_ts, pin);
  out := out || pg_temp.chk('source: a T-shirt box refused',
    pg_temp.no(res, k_ts || ' holds T-shirt S: kits take bags, bottles, napkins and bib clip sets'), res);
  res := kit_kit_build_source(bu, k_cbot, pin);
  out := out || pg_temp.chk('source: a Corporate box refused',
    pg_temp.no(res, k_cbot || ' is Corporate stock: kits are made from Retail boxes only'), res);
  res := kit_kit_build_source(bu, k_cw, pin);
  out := out || pg_temp.chk('source: a box not put away refused',
    pg_temp.no(res, k_cw || ' isn''t put away yet: put it away first'), res);
  res := kit_kit_build_source(bu, k_bag0, pin);
  out := out || pg_temp.chk('source: an empty box refused', pg_temp.no(res, k_bag0 || ' is empty'), res);
  res := kit_kit_build_source(bu, lower(k_bag), pin);
  out := out || pg_temp.chk('source: bags',
    pg_temp.yes(res, 'Taking from ' || k_bag || ' (5 left)') and res->>'item' = 'bag'
    and (res->>'qtyLeft')::int = 5 and (res->>'needed')::int = 3, res);
  res := kit_kit_build_add(bu, 0, null, pin);
  out := out || pg_temp.chk('add: 0 refused', pg_temp.no(res, 'Type how many'), res);
  res := kit_kit_build_add(bu, 4, null, pin);
  out := out || pg_temp.chk('add: more than needed refused', pg_temp.no(res, 'Only 3 more Bags are needed'), res);
  res := kit_kit_build_add(bu, 3, null, pin);
  out := out || pg_temp.chk('add: 3 bags, the box down to 2',
    pg_temp.yes(res, '+3 × Bag: 3 of 3') and (res->'counts'->>'bag')::int = 3
    and (select qty_left = 2 and status = 'stock' from kit_stock_boxes where code = k_bag), res);
  res := kit_kit_build_source(bu, k_bag, pin);
  out := out || pg_temp.chk('source: bags already in', pg_temp.no(res, 'All 3 Bags are in'), res);
  res := kit_kit_build_source(bu, k_bot, pin);
  res := kit_kit_build_add(bu, 3, null, pin);
  out := out || pg_temp.chk('add: more than the box holds refused', pg_temp.no(res, k_bot || ' has only 2 left'), res);
  res := kit_kit_build_add(bu, 2, null, pin);
  out := out || pg_temp.chk('add: the whole box of 2 bottles, the box empty and no longer the source',
    pg_temp.yes(res, '+2 × Bottle: 2 of 3')
    and (select qty_left = 0 and status = 'empty' from kit_stock_boxes where code = k_bot)
    and (select source_id is null from kit_kit_builds where id = bu), res);
  res := kit_kit_build_add(bu, 1, null, pin);
  out := out || pg_temp.chk('add: after the box emptied, a new box first', pg_temp.no(res, 'Scan the Retail box you take from'), res);
  res := kit_kit_build_undo(bu, pin);
  out := out || pg_temp.chk('undo: the 2 bottles back, the box stock again',
    pg_temp.yes(res, 'Undone: 2 × Bottle back in ' || k_bot)
    and (select qty_left = 2 and status = 'stock' from kit_stock_boxes where code = k_bot)
    and (kit_kit_build_state(ev, pin)->'counts'->>'bottle')::int = 0, res);
  perform kit_kit_build_source(bu, k_bot2, pin);
  res := kit_kit_build_add(bu, 3, null, pin);
  res := kit_kit_build_finish(bu, 2, pin);
  out := out || pg_temp.chk('finish: not all in refused', pg_temp.no(res, 'Not all in yet: Napkin 0 of 3, Bib clip set 0 of 3'), res);
  perform kit_kit_build_source(bu, k_nap, pin);
  perform kit_kit_build_add(bu, 3, null, pin);
  perform kit_kit_build_source(bu, k_clip, pin);
  res := kit_kit_build_add(bu, 3, 50, pin);
  out := out || pg_temp.chk('add: a weight off by more than the tolerance refused',
    pg_temp.no(res, 'The weight says about 4, you typed 3: count again or weigh again'), res);
  res := kit_kit_build_add(bu, 3, 37.5, pin);
  out := out || pg_temp.chk('add: clips weighed',
    pg_temp.yes(res, '+3 × Bib clip set: 3 of 3')
    and exists (select 1 from kit_kit_build_lines where build_id = bu and item = 'clip' and how = 'weighed' and grams = 37.5),
    res);
  out := out || pg_temp.chk('state: the open build with its counts and lines',
    (kit_kit_build_state(ev, pin)->>'code') = bcode and (kit_kit_build_state(ev, pin)->>'qty')::int = 3
    and kit_kit_build_state(ev, pin)->'counts' = '{"bag": 3, "bottle": 3, "napkin": 3, "clip": 3}'::jsonb
    and jsonb_array_length(kit_kit_build_state(ev, pin)->'lines') = 4 and kit_kit_build_state(ev, pin2) is null,
    kit_kit_build_state(ev, pin));
  out := out || pg_temp.chk('Retail bags unchanged by the build (they moved into kits)',
    pg_temp.n(pg_temp.row(ev, 'bag', null), 'have') = v_bag_have, pg_temp.row(ev, 'bag', null));
  res := kit_kit_build_finish(bu, 0, pin);
  out := out || pg_temp.chk('finish: size 0 refused', pg_temp.no(res, 'A kit box holds 1 to 10000'), res);
  res := kit_kit_build_finish(bu, 2, pin);
  out := out || pg_temp.chk('finish: 2 kit boxes (2 and 1), Retail, with the build; the build done',
    pg_temp.yes(res, '3 kits made: 2 kit boxes of 2 (the last holds 1). Put them away at the Kits location')
    and jsonb_array_length(res->'codes') = 2
    and (select array_agg(qty_in order by code) from kit_stock_boxes where build_id = bu) = array[2, 1]
    and (select bool_and(item = 'kit' and for_expo and code ~ '^SB-\d{6,}$' and location_id is null)
         from kit_stock_boxes where build_id = bu)
    and (select status = 'done' and lot = 2 and done_at is not null from kit_kit_builds where id = bu)
    and exists (select 1 from kit_log where event_id = ev and box_code = bcode and action = 'kit-build'
                and detail = 'done: 2 kit boxes of 2'), res);
  out := out || pg_temp.chk('kits held +3; finished build refused; no open build',
    pg_temp.n(pg_temp.row(ev, 'kit', null), 'have') = v_kit_have + 3
    and pg_temp.no(kit_kit_build_undo(bu, pin), bcode || ' is finished')
    and kit_kit_build_state(ev, pin) is null, pg_temp.row(ev, 'kit', null));
  res := kit_kit_build_finish(bu, 1, pin);
  out := out || pg_temp.chk('finish: twice refused', pg_temp.no(res, bcode || ' is finished'), res);

  -- 201 kits from boxes of 300: size 1 makes too many boxes; size 201 one box.
  res := kit_kit_build_start(ev, 201, pin);
  bu2 := (res->'build'->>'id')::uuid;
  perform kit_kit_build_source(bu2, pg_temp.sb(ev, 'bag', null, 300, true, la), pin);
  perform kit_kit_build_add(bu2, 201, null, pin);
  perform kit_kit_build_source(bu2, pg_temp.sb(ev, 'bottle', null, 300, true, la), pin);
  perform kit_kit_build_add(bu2, 201, null, pin);
  perform kit_kit_build_source(bu2, pg_temp.sb(ev, 'napkin', null, 300, true, la), pin);
  perform kit_kit_build_add(bu2, 201, null, pin);
  perform kit_kit_build_source(bu2, pg_temp.sb(ev, 'clip', null, 300, true, la), pin);
  perform kit_kit_build_add(bu2, 201, null, pin);
  res := kit_kit_build_finish(bu2, 1, pin);
  out := out || pg_temp.chk('finish: over 200 kit boxes refused',
    pg_temp.no(res, 'That makes 201 kit boxes: pick a bigger box size'), res);
  res := kit_kit_build_finish(bu2, 201, pin);
  out := out || pg_temp.chk('finish: one box',
    pg_temp.yes(res, '201 kits made: 1 kit box of 201. Put it away at the Kits location'), res);

  -- Cancel: own, another's (refused), an admin's.
  res := kit_kit_build_start(ev, 2, pin);
  bu2 := (res->'build'->>'id')::uuid;
  perform kit_kit_build_source(bu2, k_bag, pin);
  perform kit_kit_build_add(bu2, 1, null, pin);
  perform kit_kit_build_source(bu2, k_nap, pin);
  perform kit_kit_build_add(bu2, 2, null, pin);
  res := kit_kit_build_cancel(bu2, pin2, false);
  out := out || pg_temp.chk('cancel: another person refused', pg_temp.no(res, 'This isn''t your kit build'), res);
  res := kit_kit_build_cancel(bu2, pin, false);
  out := out || pg_temp.chk('cancel: everything back in its boxes, lines gone, logged',
    pg_temp.yes(res, (select code from kit_kit_builds where id = bu2) || ' cancelled: everything is back in its boxes')
    and (select qty_left from kit_stock_boxes where code = k_bag) = 2
    and (select qty_left from kit_stock_boxes where code = k_nap) = 2
    and not exists (select 1 from kit_kit_build_lines where build_id = bu2)
    and (select status = 'cancelled' and source_id is null from kit_kit_builds where id = bu2)
    and exists (select 1 from kit_log where event_id = ev and action = 'kit-build' and detail = 'cancelled'), res);
  res := kit_kit_build_start(ev, 2, pin);
  bu2 := (res->'build'->>'id')::uuid;
  perform kit_kit_build_source(bu2, k_bag, pin);
  out := out || pg_temp.chk('board: the open build is listed with its builder',
    exists (select 1 from jsonb_array_elements(kit_retail_board(ev)->'openBuilds') x
            where x->>'code' = res->'build'->>'code' and (x->>'qty')::int = 2 and x->>'by' = pin), kit_retail_board(ev));
  res := kit_stock_box_retail(ev, k_bag, false, who);
  out := out || pg_temp.chk('move: a box a kit build counts from refused',
    pg_temp.no(res, k_bag || ' is already open: only an unopened box moves between Retail and Corporate'), res);
  res := kit_kit_build_cancel(bu2, who, true);
  out := out || pg_temp.chk('cancel: an admin cancels another''s build',
    (res->>'ok')::boolean and (select status = 'cancelled' from kit_kit_builds where id = bu2), res);
  res := kit_kit_build_cancel(bu2, who, true);
  out := out || pg_temp.chk('cancel: twice refused',
    pg_temp.no(res, (select code from kit_kit_builds where id = bu2) || ' is cancelled'), res);

  -- -------------------------------------------------------------------------------------------- 9. Rights
  select coalesce(jsonb_agg(fn.sig), '[]') into res from (values
    ('kit_retail_need(uuid)'),
    ('kit_retail_have(uuid, text, text)'),
    ('kit_retail_board(uuid)'),
    ('kit_retail_spare_save(uuid, int, text)'),
    ('kit_item_key(text)'),
    ('kit_inbound_list(uuid, jsonb, boolean, text)'),
    ('kit_stock_box_retail(uuid, text, boolean, text)'),
    ('kit_corp_sources(uuid)'),
    ('kit_corp_pack_first(uuid, boolean, text)'),
    ('kit_dispatch(uuid)'),
    ('kit_kit_build_start(uuid, int, text)'),
    ('kit_kit_build_source(uuid, text, text)'),
    ('kit_kit_build_add(uuid, int, numeric, text)'),
    ('kit_kit_build_undo(uuid, text)'),
    ('kit_kit_build_finish(uuid, int, text)'),
    ('kit_kit_build_cancel(uuid, text, boolean)'),
    ('kit_kit_build_state(uuid, text)')) fn(sig)
  where case when to_regprocedure(fn.sig) is null then true
             else not has_function_privilege('service_role', fn.sig, 'execute')
                  or has_function_privilege('anon', fn.sig, 'execute')
                  or has_function_privilege('authenticated', fn.sig, 'execute') end;
  out := out || pg_temp.chk('the new and replaced functions: service role only (17)', res = '[]'::jsonb, res);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
