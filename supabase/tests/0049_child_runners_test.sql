-- Test script for 0049_child_runners.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it walks the child runners' kit flow:
--   - the new columns, the item checks with superhero, the old kit_handover and kit_stock_save_settings still there;
--   - the SUPERHERO BIB item and its code (learn, replace, refusals);
--   - a child's kit items (a SUPERHERO BIB only) and their checks;
--   - a test company of 2 adults (T-shirts only) and 3 children: preview, create, dispatch, packing the SUPERHERO
--     BIBs like bottles, a short and a top-up;
--   - the desk's KID- stack: seeding, its size and alert level;
--   - expo orders: a child alone, a mixed order, an order edit; the new kit_expo_handover;
--   - an Other registration in the child category; rights.
-- Test rows use names starting "Test 0049", the company "Test 0049 Co", desk TN, station T49, pickers
-- test0049-bib@test.local and test0049-ts@test.local. Other pickers of the event are paused for the run. The adult test
-- runners get free BIB numbers at the top of their category's range.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change
-- (order, box, stock box, location and registration codes skip a few numbers).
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

create or replace function pg_temp.cnt(p_event uuid, p_code text) returns int language sql as $$
  select count from kit_stock where event_id = p_event and code = p_code
$$;

create or replace function pg_temp.alert_open(p_event uuid, p_code text) returns boolean language sql as $$
  select exists (select 1 from kit_bin_alerts where event_id = p_event and bin_code = p_code and status = 'open')
$$;

-- One packed box of a task (Part 2's steps): new box, label check, then for each stock box a source and an add,
-- close, manifest check. Returns the box code; raises if a step fails.
create or replace function pg_temp.box(p_task uuid, p_stock text[], p_qty int[], p_picker text)
returns text language plpgsql as $$
declare
  res jsonb;
  v_box text;
  i int;
begin
  res := kit_corp_box_new(p_task, 'T49', p_picker);
  if not (res->>'ok')::boolean then raise exception 'pg_temp.box: %', res; end if;
  v_box := res->'box'->>'code';
  res := kit_corp_box_label(p_task, v_box, p_picker);
  if not (res->>'ok')::boolean then raise exception 'pg_temp.box: %', res; end if;
  for i in 1 .. array_length(p_stock, 1) loop
    res := kit_corp_source(p_task, p_stock[i], p_picker);
    if not (res->>'ok')::boolean then raise exception 'pg_temp.box: %', res; end if;
    res := kit_corp_add(p_task, p_qty[i], null, p_picker);
    if not (res->>'ok')::boolean then raise exception 'pg_temp.box: %', res; end if;
  end loop;
  res := kit_corp_box_close(p_task, 'T49', p_picker);
  if not (res->>'ok')::boolean then raise exception 'pg_temp.box: %', res; end if;
  res := kit_corp_box_check(p_task, res->'manifest'->>'code', v_box, p_picker);
  if not (res->>'ok')::boolean then raise exception 'pg_temp.box: %', res; end if;
  return v_box;
end $$;

-- The pigeonhole label of an expo order.
create or replace function pg_temp.hole(p_order uuid) returns text language sql as $$
  select h.label from kit_orders o join kit_pigeonholes h on h.id = o.pigeonhole_id where o.id = p_order
$$;

do $$
declare
  ev uuid;
  cat uuid;
  kcat uuid;
  who text := 'test0049';
  adm text := 'test0049-admin@test.local';
  pbib text := 'test0049-bib@test.local';
  pts text := 'test0049-ts@test.local';
  res jsonb;
  v_n int;
  v_txt text;
  v_err text;
  v_shape jsonb := '{}';
  -- BIBs
  v_prefix text;
  v_digits int;
  v_lo int;
  v_top int;
  b0 int;
  -- runners: expo
  r_ad uuid; r_kid uuid; r_ksz uuid; r_koff uuid;
  r_bo uuid; r_k2 uuid; r_k3 uuid;
  r_k4 uuid; r_bo2 uuid;
  r_ok uuid; r_okoff uuid;
  -- runners: corporate
  c1 uuid; c2 uuid; ck1 uuid; ck2 uuid; ck3 uuid;
  grp text := 'Test 0049 Co';
  -- shape
  s_o uuid; s_t uuid; s_b uuid;
  -- corporate order
  o uuid;
  ocode text;
  t_ts uuid; t_hero uuid; t_new uuid;
  la text;
  sbH text; sbM text; sbL text;
  hb text; tb text;
  zn text;
  mf text;
  sh uuid;
  -- expo orders
  x1 uuid; x2 uuid; x3 uuid;
  xcode text;
  v_hole text;
  st uuid;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id, bib_prefix into cat, v_prefix from ticket_categories
  where event_id = ev and bib_prefix is not null and not hidden_from_picker and bib_fixed_label is null
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no race category'; end if;
  select id into kcat from ticket_categories where event_id = ev and bib_fixed_label = 'SUPERHERO'
  order by sort_order, id limit 1;
  if kcat is null then raise exception 'TEST REPORT: cannot run, no child category (fixed label SUPERHERO)'; end if;

  -- Five free BIB numbers in a row, at the top of the category's range.
  v_digits := 5 - length(v_prefix);
  v_lo := (v_prefix || repeat('0', v_digits))::int;
  v_top := v_lo + (10 ^ v_digits)::int - 1;
  for v_n in reverse (v_top - 4) .. (v_lo + 1) loop
    if not exists (select 1 from registrations where event_id = ev
                   and bib_number in (select (v_n + g)::text from generate_series(0, 4) g)) then
      b0 := v_n;
      exit;
    end if;
  end loop;
  if b0 is null then raise exception 'TEST REPORT: cannot run, no 5 free BIB numbers'; end if;

  update kit_pickers set active = false where event_id = ev;          -- only the test pickers take offers

  -- -------------------------------------------------------------------------------------------- Setup
  res := kit_location_create(ev, array['Test 0049 Shelf A'], who);
  la := res->'codes'->>0;
  perform kit_zone_create(ev, 2, 'small', who);
  perform kit_print_take(ev, 'T49', who);

  -- Expo runners. Adults: race category, BIBs b0, b0+3, b0+4. Children: the child category, BIB left to the trigger.
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, bib_number, kit_bib, kit_tshirt, kit_bag)
  values (ev, cat, 'paid', 0, 'Test 0049 Adult', 'manual', 'M', true, true, (b0)::text, true, true, true)
  returning id into r_ad;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag)
  values (ev, kcat, 'paid', 0, 'Test 0049 Kid', 'manual', null, true, true, true, true, true)
  returning id into r_kid;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag)
  values (ev, kcat, 'paid', 0, 'Test 0049 Kid Sized', 'manual', 'M', true, true, true, true, true)
  returning id into r_ksz;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag)
  values (ev, kcat, 'paid', 0, 'Test 0049 Kid Off', 'manual', null, true, true, false, true, true)
  returning id into r_koff;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, bib_number, kit_bib, kit_tshirt, kit_bag)
  values (ev, cat, 'paid', 0, 'Test 0049 Bag Only', 'manual', 'M', true, true, (b0 + 3)::text, false, false, true)
  returning id into r_bo;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag)
  values (ev, kcat, 'paid', 0, 'Test 0049 Kid 2', 'manual', null, true, true, true, true, true)
  returning id into r_k2;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag)
  values (ev, kcat, 'paid', 0, 'Test 0049 Kid 3', 'manual', null, true, true, true, true, true)
  returning id into r_k3;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag)
  values (ev, kcat, 'paid', 0, 'Test 0049 Kid 4', 'manual', null, true, true, true, true, true)
  returning id into r_k4;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, bib_number, kit_bib, kit_tshirt, kit_bag)
  values (ev, cat, 'paid', 0, 'Test 0049 Bag Only 2', 'manual', 'M', true, true, (b0 + 4)::text, false, false, true)
  returning id into r_bo2;

  -- The company: 2 adults (T-shirt only, M and L), 3 children (one with a size set, one with BIB unticked).
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             bib_number, kit_bib, kit_bag, kit_tshirt)
  values (ev, cat, 'paid', 0, 'Test 0049 Co One', 'manual', 'M', true, true, 'corporate', grp, grp,
          (b0 + 1)::text, false, false, true)
  returning id into c1;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             bib_number, kit_bib, kit_bag, kit_tshirt)
  values (ev, cat, 'paid', 0, 'Test 0049 Co Two', 'manual', 'L', true, true, 'corporate', grp, grp,
          (b0 + 2)::text, false, false, true)
  returning id into c2;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             kit_bib, kit_bag, kit_tshirt)
  values (ev, kcat, 'paid', 0, 'Test 0049 Co Kid', 'manual', null, true, true, 'corporate', grp, grp,
          true, true, true)
  returning id into ck1;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             kit_bib, kit_bag, kit_tshirt)
  values (ev, kcat, 'paid', 0, 'Test 0049 Co Kid Sized', 'manual', 'M', true, true, 'corporate', grp, grp,
          true, true, true)
  returning id into ck2;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             kit_bib, kit_bag, kit_tshirt)
  values (ev, kcat, 'paid', 0, 'Test 0049 Co Kid Off', 'manual', null, true, true, 'corporate', grp, grp,
          false, true, true)
  returning id into ck3;

  out := out || pg_temp.chk('setup: the adults kept their BIBs, every child is SUPERHERO with a registration code',
    (select count(*) from registrations where id in (r_ad, r_bo, r_bo2, c1, c2)
     and bib_number::int in (b0, b0 + 1, b0 + 2, b0 + 3, b0 + 4)) = 5
    and (select count(*) from registrations where id in (r_kid, r_ksz, r_koff, r_k2, r_k3, r_k4, ck1, ck2, ck3)
         and bib_number = 'SUPERHERO' and registration_code is not null) = 9, to_jsonb(b0));

  -- -------------------------------------------------------------------------------------------- 1. Shape
  out := out || pg_temp.chk('new columns: kit_inv_items.code, kit_stock_settings.hero_cap default 20, '
                            || 'kit_orders.heroes_by_runner jsonb default {}',
    exists (select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'kit_inv_items' and column_name = 'code')
    and (select column_default from information_schema.columns
         where table_schema = 'public' and table_name = 'kit_stock_settings' and column_name = 'hero_cap') = '20'
    and (select data_type = 'jsonb' and column_default like '%''{}''%' from information_schema.columns
         where table_schema = 'public' and table_name = 'kit_orders' and column_name = 'heroes_by_runner'), null);
  out := out || pg_temp.chk('0038''s 6-input kit_handover and 0037''s 5-input kit_stock_save_settings are still there',
    to_regprocedure('kit_handover(uuid, text, text, int, text, text)') is not null
    and to_regprocedure('kit_stock_save_settings(uuid, int, int, int, text)') is not null, null);

  -- Each item check takes superhero: an insert into each table, all rolled back by raising at the end.
  begin
    insert into kit_orders (event_id, code, station, kind, kit_group, created_by)
    values (ev, 'O-T0049', 'CORP', 'corporate', 'Test 0049 Shape', who) returning id into s_o;
    insert into kit_tasks (order_id, kind) values (s_o, 'tshirt') returning id into s_t;
    insert into kit_boxes (event_id, code, kind, order_id, task_id, box_no)
    values (ev, 'KB-T0049', 'order_box', s_o, s_t, 1) returning id into s_b;
    foreach v_txt in array array['kit_inv_items', 'kit_stock_boxes', 'kit_order_needs', 'kit_box_lines',
                                 'kit_order_shorts', 'kit_tasks', 'kit_order_lines', 'kit_stock',
                                 'weigh refused', 'code on bottle refused'] loop
      begin
        case v_txt
          when 'kit_inv_items' then
            delete from kit_inv_items where event_id = ev and item = 'superhero';
            insert into kit_inv_items (event_id, item, lot_sizes) values (ev, 'superhero', '{20}');
          when 'kit_stock_boxes' then
            insert into kit_stock_boxes (event_id, code, item, qty_in, qty_left)
            values (ev, 'SB-T0049', 'superhero', 1, 1);
          when 'kit_order_needs' then
            insert into kit_order_needs (order_id, item, qty) values (s_o, 'superhero', 1);
          when 'kit_box_lines' then
            insert into kit_box_lines (box_id, item, qty, how) values (s_b, 'superhero', 1, 'typed');
          when 'kit_order_shorts' then
            insert into kit_order_shorts (order_id, item, qty, source) values (s_o, 'superhero', 1, 'desk');
          when 'kit_tasks' then
            insert into kit_tasks (order_id, kind) values (s_o, 'superhero');
          when 'kit_order_lines' then
            insert into kit_order_lines (order_id, registration_id, kind, bin_code, status)
            values (s_o, r_kid, 'superhero', 'KID-TN', 'done');
          when 'kit_stock' then
            insert into kit_stock (event_id, code, kind, station) values (ev, 'KID-TZZ', 'superhero', 'TZZ');
          when 'weigh refused' then
            begin
              delete from kit_inv_items where event_id = ev and item = 'superhero';
              insert into kit_inv_items (event_id, item, weigh, unit_g) values (ev, 'superhero', true, 5);
              raise exception 'accepted';
            exception when check_violation then null;
            end;
          when 'code on bottle refused' then
            begin
              delete from kit_inv_items where event_id = ev and item = 'bottle';
              execute 'insert into kit_inv_items (event_id, item, code) values ($1, ''bottle'', ''X'')' using ev;
              raise exception 'accepted';
            exception when check_violation then null;
            end;
        end case;
        v_shape := v_shape || jsonb_build_object(v_txt, 'ok');
      exception when others then
        v_shape := v_shape || jsonb_build_object(v_txt, sqlerrm);
      end;
    end loop;
    raise exception 'test0049:shape';
  exception when others then
    v_err := sqlerrm;
  end;
  foreach v_txt in array array['kit_inv_items', 'kit_stock_boxes', 'kit_order_needs', 'kit_box_lines',
                               'kit_order_shorts', 'kit_tasks', 'kit_order_lines', 'kit_stock'] loop
    out := out || pg_temp.chk('item check takes superhero: ' || v_txt,
      v_err = 'test0049:shape' and v_shape->>v_txt = 'ok', jsonb_build_object('block', v_err, 'insert', v_shape->v_txt));
  end loop;
  out := out || pg_temp.chk('kit_inv_items: a weighed SUPERHERO BIB refused by the check',
    v_err = 'test0049:shape' and v_shape->>'weigh refused' = 'ok', v_shape->'weigh refused');
  out := out || pg_temp.chk('kit_inv_items: a code on another item refused by the check',
    v_err = 'test0049:shape' and v_shape->>'code on bottle refused' = 'ok', v_shape->'code on bottle refused');
  out := out || pg_temp.chk('the shape inserts rolled back',
    not exists (select 1 from kit_orders where code = 'O-T0049')
    and not exists (select 1 from kit_stock where event_id = ev and code = 'KID-TZZ'), null);

  -- -------------------------------------------------------------------------------------------- 2. Item and code
  out := out || pg_temp.chk('item name: SUPERHERO BIB', kit_inv_item_name('superhero') = 'SUPERHERO BIB',
    to_jsonb(kit_inv_item_name('superhero')));
  res := kit_inv_item_save(ev, 'superhero', '{100,50}', false, null, 2, who);
  out := out || pg_temp.chk('item save: lots 50 and 100',
    pg_temp.yes(res, 'Saved: SUPERHERO BIB')
    and (select lot_sizes = '{50,100}' and not weigh from kit_inv_items where event_id = ev and item = 'superhero'), res);
  res := kit_inv_item_save(ev, 'superhero', '{50}', true, 5, 2, who);
  out := out || pg_temp.chk('item save: weigh refused', pg_temp.no(res, 'SUPERHERO BIBs are counted, not weighed'), res);

  update kit_inv_items set code = null where event_id = ev and item = 'superhero';
  delete from kit_tshirt_codes where event_id = ev and (size = 'M' or code like 'TEST0049%');
  perform kit_tshirt_code_learn(ev, 'M', 'TEST0049-M', who);
  res := kit_hero_code_learn(ev, '  ', who);
  out := out || pg_temp.chk('code: empty refused', pg_temp.no(res, 'Scan the barcode on a SUPERHERO BIB'), res);
  res := kit_hero_code_learn(ev, 'sb-000001', who);
  out := out || pg_temp.chk('code: one of our labels refused',
    pg_temp.no(res, 'That is one of our labels: scan the barcode on a SUPERHERO BIB'), res);
  res := kit_hero_code_learn(ev, 'KID-A', who);
  out := out || pg_temp.chk('code: a KID- label refused',
    pg_temp.no(res, 'That is one of our labels: scan the barcode on a SUPERHERO BIB'), res);
  res := kit_hero_code_learn(ev, ' test0049-m ', who);
  out := out || pg_temp.chk('code: the T-shirt M code refused',
    pg_temp.no(res, 'That is the T-shirt size M code: scan a SUPERHERO BIB'), res);
  res := kit_hero_code_learn(ev, b0::text, who);
  out := out || pg_temp.chk('code: a runner''s BIB number refused',
    pg_temp.no(res, 'That is BIB ' || b0 || ' of a runner: scan a SUPERHERO BIB'), res);
  out := out || pg_temp.chk('code: refusals stored nothing', kit_hero_code(ev) is null, to_jsonb(kit_hero_code(ev)));
  res := kit_hero_code_learn(ev, ' Test 0049 Hero ', who);
  out := out || pg_temp.chk('code: learned, upper case, logged',
    pg_temp.yes(res, 'SUPERHERO BIB code learned') and kit_hero_code(ev) = 'TEST 0049 HERO'
    and exists (select 1 from kit_log where event_id = ev and action = 'hero-code' and detail = 'learned'
                and actor = who), res);
  res := kit_hero_code_learn(ev, 'TEST 0049 HERO', who);
  out := out || pg_temp.chk('code: the same again', pg_temp.yes(res, 'Already learned'), res);
  res := kit_hero_code_learn(ev, 'TEST 0049 HERO2', who);
  out := out || pg_temp.chk('code: replaced, logged with the old one',
    pg_temp.yes(res, 'SUPERHERO BIB code replaced') and kit_hero_code(ev) = 'TEST 0049 HERO2'
    and exists (select 1 from kit_log where event_id = ev and action = 'hero-code'
                and detail = 'replaced (was TEST 0049 HERO)'), res);
  res := kit_hero_code_learn(ev, 'superhero', who);
  out := out || pg_temp.chk('code: SUPERHERO itself is allowed',
    pg_temp.yes(res, 'SUPERHERO BIB code replaced') and kit_hero_code(ev) = 'SUPERHERO', res);
  res := kit_hero_code_learn(ev, 'TEST 0049 HERO', who);
  out := out || pg_temp.chk('code: back to TEST 0049 HERO',
    pg_temp.yes(res, 'SUPERHERO BIB code replaced') and kit_hero_code(ev) = 'TEST 0049 HERO', res);
  res := kit_inv_item_save(ev, 'superhero', '{50}', false, null, 2, who);
  out := out || pg_temp.chk('item save keeps the learned code',
    (res->>'ok')::boolean and kit_hero_code(ev) = 'TEST 0049 HERO', res);
  res := kit_tshirt_code_learn(ev, 'L', 'test 0049 hero', who);
  out := out || pg_temp.chk('T-shirt code: the SUPERHERO code refused',
    pg_temp.no(res, 'That is the SUPERHERO BIB code: scan the QR on the T-shirt'), res);
  res := kit_tshirt_code_learn(ev, 'L', 'KID-A', who);
  out := out || pg_temp.chk('T-shirt code: a KID- label refused',
    pg_temp.no(res, 'That is one of our labels: scan the QR on the T-shirt'), res);

  -- -------------------------------------------------------------------------------------------- 3. Kit items
  out := out || pg_temp.chk('items: the adult as today, no SUPERHERO BIB',
    kit_default_items(r_ad) = '{"bib": 1, "tshirt": {"M": 1}, "bags": 1, "superhero": 0}'::jsonb,
    kit_default_items(r_ad));
  out := out || pg_temp.chk('items: a child gets a SUPERHERO BIB only',
    kit_default_items(r_kid) = '{"bib": 0, "tshirt": {}, "bags": 0, "superhero": 1}'::jsonb, kit_default_items(r_kid));
  out := out || pg_temp.chk('items: a child with a size set still gets no T-shirt',
    kit_default_items(r_ksz) = '{"bib": 0, "tshirt": {}, "bags": 0, "superhero": 1}'::jsonb, kit_default_items(r_ksz));
  out := out || pg_temp.chk('items: a child with BIB unticked gets nothing',
    kit_default_items(r_koff) = '{"bib": 0, "tshirt": {}, "bags": 0, "superhero": 0}'::jsonb, kit_default_items(r_koff));
  v_txt := kit_check_items(r_kid, '{"bib": 0, "tshirt": {"M": 1}, "bags": 0, "superhero": 1}');
  out := out || pg_temp.chk('check: a child with a T-shirt refused',
    v_txt = 'Test 0049 Kid is a child runner: no T-shirt', to_jsonb(v_txt));
  v_txt := kit_check_items(r_kid, '{"bib": 0, "tshirt": {}, "bags": 1, "superhero": 1}');
  out := out || pg_temp.chk('check: a child with a bag refused',
    v_txt = 'Test 0049 Kid is a child runner: no kit bag', to_jsonb(v_txt));
  v_txt := kit_check_items(r_kid, '{"bib": 1, "tshirt": {}, "bags": 0, "superhero": 1}');
  out := out || pg_temp.chk('check: a child with a BIB refused (0038)', v_txt = 'Test 0049 Kid has no BIB number',
    to_jsonb(v_txt));
  v_txt := kit_check_items(r_ad, '{"bib": 1, "tshirt": {"M": 1}, "bags": 1, "superhero": 1}');
  out := out || pg_temp.chk('check: an adult with a SUPERHERO BIB refused',
    v_txt = 'Test 0049 Adult isn''t a child runner: no SUPERHERO BIB', to_jsonb(v_txt));
  v_txt := kit_check_items(r_kid, '{"superhero": 2}');
  out := out || pg_temp.chk('check: 2 SUPERHERO BIBs refused', v_txt = 'Test 0049 Kid: SUPERHERO BIB is 0 or 1',
    to_jsonb(v_txt));
  v_txt := kit_check_items(r_kid, '{"superhero": 1}');
  out := out || pg_temp.chk('check: a child''s SUPERHERO BIB is fine', v_txt is null, to_jsonb(v_txt));
  v_txt := kit_check_items(r_ad, '{"bib": 1, "tshirt": {"M": 1}, "bags": 1, "superhero": 0}');
  out := out || pg_temp.chk('check: the adult''s items are fine', v_txt is null, to_jsonb(v_txt));
  out := out || pg_temp.chk('count: the child''s items count 1, the adult''s 3',
    kit_items_count(kit_default_items(r_kid)) = 1 and kit_items_count(kit_default_items(r_ad)) = 3, null);

  -- -------------------------------------------------------------------------------------------- 4. Corporate
  res := kit_corp_order_preview(ev, grp);
  out := out || pg_temp.chk('preview: children apart: no size 0, 2 SUPERHERO BIBs, M 1, L 1, 2 tasks, can create',
    (res->>'ok')::boolean and (res->>'runners')::int = 5 and (res->>'noSize')::int = 0
    and (res->>'noBib')::int = 0 and (res->>'bibs')::int = 0 and (res->>'pack')::int = 0
    and (res->>'superhero')::int = 2 and res->'tshirts' = '{"M": 1, "L": 1}'::jsonb
    and (res->>'tasks')::int = 2 and (res->>'canCreate')::boolean, res);
  res := kit_corp_order_create(ev, grp, who);
  o := (res->>'orderId')::uuid;
  ocode := res->>'code';
  out := out || pg_temp.chk('create: made, 2 tasks', pg_temp.yes(res, ocode || ' created for ' || grp || ': 2 tasks'), res);
  out := out || pg_temp.chk('create: needs T-shirt M 1, L 1, SUPERHERO BIB 2',
    kit_corp_due(o, 'tshirt', 'M') = 1 and kit_corp_due(o, 'tshirt', 'L') = 1 and kit_corp_due(o, 'superhero', null) = 2
    and (select count(*) from kit_order_needs where order_id = o) = 3, null);
  out := out || pg_temp.chk('create: a T-shirt task and a SUPERHERO BIB task, in that order; 5 runners',
    (select array_agg(kind order by kind) from kit_tasks where order_id = o) = array['superhero', 'tshirt']
    and kit_corp_to_come(o) = 'T-shirt, SUPERHERO BIB'
    and (select count(*) from kit_order_runners where order_id = o) = 5, to_jsonb(kit_corp_to_come(o)));
  select id into t_ts from kit_tasks where order_id = o and kind = 'tshirt';
  select id into t_hero from kit_tasks where order_id = o and kind = 'superhero';

  -- -------------------------------------------------------------------------------------------- 5. Dispatch
  update kit_tasks set queued_at = now() - interval '2 minutes' where id = t_hero;   -- first in line
  perform kit_picker_set_active(ev, pts, 'Test 0049 Ts', true, array['tshirt']);
  out := out || pg_temp.chk('dispatch: the T-shirt picker gets the T-shirt task, never the SUPERHERO one',
    (select status = 'offered' and picker_id = (select id from kit_pickers where event_id = ev and email = pts)
     from kit_tasks where id = t_ts)
    and (select status = 'queued' and picker_id is null from kit_tasks where id = t_hero), null);
  perform kit_picker_set_active(ev, pbib, 'Test 0049 Bib', true, array['bib']);
  out := out || pg_temp.chk('dispatch: the BIB picker gets the SUPERHERO BIB task',
    (select status = 'offered' and picker_id = (select id from kit_pickers where event_id = ev and email = pbib)
     from kit_tasks where id = t_hero), null);
  out := out || pg_temp.chk('dispatch: both accepted',
    (kit_accept_task(t_ts, pts)->>'ok')::boolean and (kit_accept_task(t_hero, pbib)->>'ok')::boolean, null);

  -- -------------------------------------------------------------------------------------------- 6. Packing
  res := kit_stock_box_create(ev, 'superhero', null, 10, 1, false, who);
  sbH := res->'codes'->>0;
  out := out || pg_temp.chk('stock box: 10 SUPERHERO BIBs', pg_temp.yes(res, '1 box of 10 × SUPERHERO BIB made')
    and (select item = 'superhero' and size is null and qty_left = 10 from kit_stock_boxes where code = sbH), res);
  res := kit_stock_box_create(ev, 'superhero', null, 10, 1, true, who);
  out := out || pg_temp.chk('stock box: For expo refused', pg_temp.no(res, 'Only T-shirt boxes are set aside for the expo'), res);
  res := kit_stock_box_create(ev, 'tshirt', 'M', 10, 1, false, who); sbM := res->'codes'->>0;
  res := kit_stock_box_create(ev, 'tshirt', 'L', 10, 1, false, who); sbL := res->'codes'->>0;
  perform kit_stock_place(ev, c, la, who) from unnest(array[sbH, sbM, sbL]) c;

  res := kit_corp_box_new(t_hero, 'T49', pbib);
  hb := res->'box'->>'code';
  perform kit_corp_box_label(t_hero, hb, pbib);
  res := kit_corp_take_whole(t_hero, sbH, pbib);
  out := out || pg_temp.chk('whole: the box of 10 when 2 are due refused',
    pg_temp.no(res, 'This box holds 10, only 2 are due: open a new box and take 2'), res);
  res := kit_corp_source(t_hero, sbH, pbib);
  out := out || pg_temp.chk('source: taking from the SUPERHERO box', pg_temp.yes(res, 'Taking from ' || sbH || ' (10 left)'), res);
  res := kit_corp_add(t_hero, 3, null, pbib);
  out := out || pg_temp.chk('add: 3 refused', pg_temp.no(res, 'Only 2 more are due'), res);
  res := kit_corp_add(t_hero, 2, null, pbib);
  out := out || pg_temp.chk('add: 2 typed, the stock box down to 8',
    pg_temp.yes(res, '+2 SUPERHERO BIB: 2 of 2 packed')
    and exists (select 1 from kit_box_lines l join kit_boxes b on b.id = l.box_id
                where b.code = hb and l.item = 'superhero' and l.size is null and l.qty = 2 and l.how = 'typed')
    and (select qty_left from kit_stock_boxes where code = sbH) = 8, res);
  res := kit_corp_box_close(t_hero, 'T49', pbib);
  mf := res->'manifest'->>'code';
  res := kit_corp_box_check(t_hero, mf, hb, pbib);
  out := out || pg_temp.chk('close and manifest check: packed', pg_temp.yes(res, hb || ' packed'), res);
  out := out || pg_temp.chk('the line reads 2 × SUPERHERO BIB', kit_corp_what('superhero', null, 2) = '2 × SUPERHERO BIB',
    to_jsonb(kit_corp_what('superhero', null, 2)));
  res := kit_corp_zone(t_hero, pbib);
  zn := res->>'zone';
  res := kit_corp_drop(t_hero, zn, hb, pbib);
  out := out || pg_temp.chk('drop: the SUPERHERO BIB task done, the order still picking',
    pg_temp.yes(res, hb || ' dropped in ' || zn || '. Task done: SUPERHERO BIB for ' || grp)
    and res->>'result' = 'task_done' and (select status from kit_tasks where id = t_hero) = 'done'
    and (select status from kit_orders where id = o) = 'picking', res);
  tb := pg_temp.box(t_ts, array[sbM, sbL], array[1, 1], pts);
  res := kit_corp_zone(t_ts, pts);
  res := kit_corp_drop(t_ts, res->>'zone', tb, pts);
  out := out || pg_temp.chk('the T-shirt box dropped: the order ready',
    res->>'result' = 'task_done' and (select status from kit_orders where id = o) = 'ready', res);

  -- -------------------------------------------------------------------------------------------- 7. Short and top-up
  res := kit_corp_short_report(o, 'superhero', null, 3, null, 'desk', who);
  out := out || pg_temp.chk('short: 3 when 2 reached refused',
    pg_temp.no(res, 'Only 2 × SUPERHERO BIB have reached the desk'), res);
  res := kit_corp_short_report(o, ' Superhero BIB ', null, 1, null, 'desk', who);
  sh := (res->>'shortId')::uuid;
  out := out || pg_temp.chk('short: 1 recorded (typed as the item''s name)',
    pg_temp.yes(res, 'Short recorded: 1 × SUPERHERO BIB for ' || grp)
    and (select item = 'superhero' and size is null and qty = 1 from kit_order_shorts where id = sh), res);
  res := kit_corp_topup(sh, who);
  t_new := (res->>'taskId')::uuid;
  out := out || pg_temp.chk('top-up: a new SUPERHERO BIB task, the order picking, 3 due',
    pg_temp.yes(res, 'Top-up made: 1 × SUPERHERO BIB for ' || grp || ': a new SUPERHERO BIB task')
    and (res->>'newTask')::boolean and (select kind = 'superhero' from kit_tasks where id = t_new)
    and (select status from kit_orders where id = o) = 'picking' and kit_corp_due(o, 'superhero', null) = 3, res);
  out := out || pg_temp.chk('top-up: offered to the BIB picker, not the free T-shirt picker',
    (select status = 'offered' and picker_id = (select id from kit_pickers where event_id = ev and email = pbib)
     from kit_tasks where id = t_new)
    and (select current_task_id is null from kit_pickers where event_id = ev and email = pts), null);
  out := out || pg_temp.chk('to come: SUPERHERO BIB', kit_corp_to_come(o) = 'SUPERHERO BIB', to_jsonb(kit_corp_to_come(o)));

  -- -------------------------------------------------------------------------------------------- 8. Desk stack
  perform kit_stock_save_settings(ev, 40, 30, 30, who);                 -- the 30% the alert levels below assume
  res := kit_setup_desks(ev, array['TN'], 3, who);
  out := out || pg_temp.chk('desks: KID-TN added (count 0), its alert open',
    (res->>'ok')::boolean
    and (select kind = 'superhero' and station = 'TN' and size is null and count = 0
         from kit_stock where event_id = ev and code = 'KID-TN')
    and pg_temp.alert_open(ev, 'KID-TN'), res);
  res := kit_setup_desks(ev, array['TN'], 3, who);
  out := out || pg_temp.chk('desks: a second run adds nothing', (res->>'stockAdded')::int = 0, res);
  out := out || pg_temp.chk('stack size 20 by default: alert below 6',
    kit_stock_threshold(ev, 'superhero') = 6 and kit_stock_threshold(ev, 'bag') = 9, null);
  res := kit_hero_stack_save(ev, 0, who);
  out := out || pg_temp.chk('stack size 0 refused', pg_temp.no(res, 'The stack size must be between 1 and 10000'), res);
  res := kit_hero_stack_save(ev, 10, who);
  out := out || pg_temp.chk('stack size 10: alert below 3',
    pg_temp.yes(res, 'Saved. Alert below 3 SUPERHERO BIBs') and kit_stock_threshold(ev, 'superhero') = 3, res);
  res := kit_hero_stack_save(ev, 20, who);
  out := out || pg_temp.chk('stack size 20: alert below 6, logged, the T-shirt and bag settings kept',
    pg_temp.yes(res, 'Saved. Alert below 6 SUPERHERO BIBs')
    and (select hero_cap = 20 and tshirt_cap = 40 and bag_cap = 30 and threshold_pct = 30
         from kit_stock_settings where event_id = ev)
    and exists (select 1 from kit_log where event_id = ev and action = 'stock'
                and detail = 'settings: SUPERHERO stack 20, alert below 6'), res);
  perform kit_stock_set(ev, 'KID-TN', 6, who);
  out := out || pg_temp.chk('KID-TN 6 = the level: no alert', not pg_temp.alert_open(ev, 'KID-TN'), null);
  perform kit_stock_set(ev, 'kid-tn', 5, who);
  out := out || pg_temp.chk('KID-TN 5: alert open', pg_temp.alert_open(ev, 'KID-TN'), null);
  perform kit_stock_set(ev, 'KID-TN', 20, who);
  perform kit_stock_set(ev, 'BAG-TN', 30, who);
  out := out || pg_temp.chk('KID-TN 20, BAG-TN 30: no alerts',
    pg_temp.cnt(ev, 'KID-TN') = 20 and not pg_temp.alert_open(ev, 'KID-TN') and pg_temp.cnt(ev, 'BAG-TN') = 30, null);

  -- -------------------------------------------------------------------------------------------- 9. Expo, a child alone
  res := kit_create_order(ev, array[r_kid], 'TN', who);
  x1 := (res->>'orderId')::uuid;
  xcode := res->>'code';
  v_hole := pg_temp.hole(x1);
  out := out || pg_temp.chk('child alone: ready at once, no task, 1 SUPERHERO BIB',
    (res->>'ok')::boolean and (select status from kit_orders where id = x1) = 'ready'
    and not exists (select 1 from kit_tasks where order_id = x1)
    and (select heroes_by_runner = jsonb_build_object(r_kid::text, 1) from kit_orders where id = x1), res);
  update kit_inv_items set code = null where event_id = ev and item = 'superhero';
  res := kit_expo_handover(ev, v_hole, null, 0, 'TEST 0049 HERO', 1,
                           (select registration_code from registrations where id = r_kid), who);
  out := out || pg_temp.chk('handover: no code learned',
    res->>'result' = 'no-hero-code'
    and pg_temp.no(res, 'The SUPERHERO BIB code isn''t learned yet: an admin learns it in Stock & desks'), res);
  update kit_inv_items set code = 'TEST 0049 HERO' where event_id = ev and item = 'superhero';
  res := kit_expo_handover(ev, v_hole, null, 0, null, 0, (select registration_code from registrations where id = r_kid), who);
  out := out || pg_temp.chk('handover: nothing scanned',
    res->>'result' = 'wrong-hero' and pg_temp.no(res, 'Scan the SUPERHERO BIB')
    and res->>'hint' = 'Scan the barcode on a SUPERHERO BIB once for each child.', res);
  res := kit_expo_handover(ev, v_hole, null, 0, 'TEST 0049 HERO2', 1,
                           (select registration_code from registrations where id = r_kid), who);
  out := out || pg_temp.chk('handover: another code',
    res->>'result' = 'wrong-hero' and pg_temp.no(res, 'That isn''t the SUPERHERO BIB code'), res);
  res := kit_expo_handover(ev, v_hole, null, 0, 'TEST 0049 HERO', 2,
                           (select registration_code from registrations where id = r_kid), who);
  out := out || pg_temp.chk('handover: 2 scans for 1 child',
    res->>'result' = 'hero-count' and pg_temp.no(res, 'This order needs 1 SUPERHERO BIB, not 2')
    and res->>'hint' = 'Scan the barcode on a SUPERHERO BIB once for each child.', res);
  res := kit_expo_handover(ev, v_hole, null, 0, 'TEST 0049 HERO', 1, null, who);
  out := out || pg_temp.chk('handover: the runner''s QR needed for a child alone',
    res->>'result' = 'wrong-runner' and pg_temp.no(res, 'Scan the runner''s QR'), res);
  out := out || pg_temp.chk('handover: refusals changed nothing',
    (select status from kit_orders where id = x1) = 'ready' and pg_temp.cnt(ev, 'KID-TN') = 20
    and not exists (select 1 from kit_order_lines where order_id = x1), null);
  res := kit_expo_handover(ev, ' ' || lower(v_hole) || ' ', null, 0, ' test 0049 hero ', 1,
                           ' ' || lower((select registration_code from registrations where id = r_kid)) || ' ', who);
  out := out || pg_temp.chk('handover: done, 1 SUPERHERO BIB, 19 left',
    pg_temp.yes(res, 'Handed over ' || xcode) and res->>'result' = 'done'
    and (res->>'heroes')::int = 1 and (res->>'heroesLeft')::int = 19 and (res->>'bags')::int = 0
    and res->'registrationIds' ? r_kid::text and pg_temp.cnt(ev, 'KID-TN') = 19, res);
  out := out || pg_temp.chk('handover: a done SUPERHERO line from KID-TN, the child checked in and collected',
    exists (select 1 from kit_order_lines where order_id = x1 and registration_id = r_kid and kind = 'superhero'
            and bin_code = 'KID-TN' and status = 'done' and picked_at is not null and done_at is not null)
    and (select count(*) from kit_order_lines where order_id = x1) = 1
    and (select checked_in from registrations where id = r_kid)
    and (select status from kit_orders where id = x1) = 'fulfilled'
    and kit_reg_collected(r_kid), null);

  -- -------------------------------------------------------------------------------------------- 10. Expo, mixed
  res := kit_create_order(ev, array[r_bo, r_k2, r_k3], 'TN', who);
  x2 := (res->>'orderId')::uuid;
  xcode := res->>'code';
  v_hole := pg_temp.hole(x2);
  out := out || pg_temp.chk('mixed: ready at once, 1 bag, 2 SUPERHERO BIBs',
    (res->>'ok')::boolean and (select status from kit_orders where id = x2) = 'ready'
    and (select (select sum(value::text::int) from jsonb_each(bags_by_runner)) = 1
            and (select sum(value::text::int) from jsonb_each(heroes_by_runner)) = 2
            and heroes_by_runner->>(r_bo::text) = '0'
         from kit_orders where id = x2), res);
  res := kit_expo_handover(ev, v_hole, 'BAG-TN', 1, 'TEST 0049 HERO', 1,
                           (select registration_code from registrations where id = r_bo), who);
  out := out || pg_temp.chk('mixed: 1 SUPERHERO scan for 2 children refused',
    res->>'result' = 'hero-count' and pg_temp.no(res, 'This order needs 2 SUPERHERO BIBs, not 1'), res);
  res := kit_expo_handover(ev, v_hole, 'BAG-TN', 1, 'TEST 0049 HERO', 2,
                           (select registration_code from registrations where id = r_bo), who);
  out := out || pg_temp.chk('mixed: handed over, BAG-TN 29, KID-TN 17',
    pg_temp.yes(res, 'Handed over ' || xcode) and (res->>'bags')::int = 1 and (res->>'heroes')::int = 2
    and (res->>'heroesLeft')::int = 17 and pg_temp.cnt(ev, 'BAG-TN') = 29 and pg_temp.cnt(ev, 'KID-TN') = 17, res);
  out := out || pg_temp.chk('mixed: 2 SUPERHERO lines and 1 pack line; all three checked in',
    (select count(*) from kit_order_lines where order_id = x2 and kind = 'superhero' and status = 'done'
     and registration_id in (r_k2, r_k3)) = 2
    and (select count(*) from kit_order_lines where order_id = x2 and kind = 'pack' and registration_id = r_bo) = 1
    and (select count(*) from registrations where id in (r_bo, r_k2, r_k3) and checked_in) = 3, null);
  res := kit_create_order(ev, array[r_koff], 'TN', who);
  out := out || pg_temp.chk('a child with BIB unticked alone: nothing to collect',
    pg_temp.no(res, 'Nothing to collect in this order'), res);

  -- -------------------------------------------------------------------------------------------- 11. Order edit
  perform admin_set_remarks(r_k4, 'Test 0049 special', 'Test 0049 desk', who);
  res := kit_create_order(ev, array[r_k4, r_bo2], 'TN', who);
  x3 := (res->>'orderId')::uuid;
  select id into st from kit_tasks where order_id = x3 and kind = 'special';
  out := out || pg_temp.chk('edit: the order picking with a special task; the child 1, the adult 0',
    (res->>'ok')::boolean and (res->>'special')::boolean and st is not null
    and (select status = 'picking' and heroes_by_runner->>(r_k4::text) = '1'
            and heroes_by_runner->>(r_bo2::text) = '0' from kit_orders where id = x3), res);
  perform kit_special_take(st, adm);
  res := kit_order_edit(x3, jsonb_build_object(
    r_k4::text, '{"bib": 0, "tshirt": {}, "bags": 0, "superhero": 0}'::jsonb,
    r_bo2::text, '{"bib": 0, "tshirt": {}, "bags": 0, "superhero": 0}'::jsonb), adm, false);
  out := out || pg_temp.chk('edit: emptying the order refused, nothing changed',
    pg_temp.no(res, 'Nothing left in the order: cancel it instead')
    and (select heroes_by_runner->>(r_k4::text) = '1' and bags_by_runner->>(r_bo2::text) = '1'
         from kit_orders where id = x3), res);
  res := kit_order_edit(x3, jsonb_build_object(
    r_k4::text, '{"bib": 0, "tshirt": {}, "bags": 0, "superhero": 0}'::jsonb), adm, false);
  out := out || pg_temp.chk('edit: the child''s SUPERHERO BIB removed, the bag kept',
    pg_temp.yes(res, 'Order ' || (select code from kit_orders where id = x3) || ' updated')
    and (select heroes_by_runner->>(r_k4::text) = '0' and bags_by_runner->>(r_bo2::text) = '1'
         from kit_orders where id = x3), res);
  res := kit_order_edit(x3, jsonb_build_object(
    r_k4::text, '{"bib": 0, "tshirt": {}, "bags": 1, "superhero": 1}'::jsonb), adm, false);
  out := out || pg_temp.chk('edit: a bag for the child refused', pg_temp.no(res, 'Test 0049 Kid 4 is a child runner: no kit bag'), res);

  -- -------------------------------------------------------------------------------------------- 12. Other registration
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             accepted_waiver, accepted_rules, kit_channel, kit_bib, kit_tshirt, kit_bag)
  values (ev, kcat, 'paid', 0, 'Test 0049 Other Kid', 'other', true, true, 'expo', true, false, false)
  returning id into r_ok;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             accepted_waiver, accepted_rules, kit_channel, kit_bib, kit_tshirt, kit_bag)
  values (ev, kcat, 'paid', 0, 'Test 0049 Other Kid Off', 'other', true, true, 'expo', false, false, false)
  returning id into r_okoff;
  out := out || pg_temp.chk('Other: a child with BIB ticked gets SUPERHERO and a SUPERHERO BIB',
    (select bib_number = 'SUPERHERO' from registrations where id = r_ok)
    and kit_default_items(r_ok) = '{"bib": 0, "tshirt": {}, "bags": 0, "superhero": 1}'::jsonb, kit_default_items(r_ok));
  out := out || pg_temp.chk('Other: a child with BIB unticked gets no BIB',
    (select bib_number is null from registrations where id = r_okoff)
    and kit_default_items(r_okoff) = '{"bib": 0, "tshirt": {}, "bags": 0, "superhero": 0}'::jsonb,
    kit_default_items(r_okoff));

  -- -------------------------------------------------------------------------------------------- 13. Rights
  select coalesce(jsonb_agg(fn.sig), '[]') into res from (values
    ('kit_inv_item_name(text)'),
    ('kit_inv_item_save(uuid, text, int[], boolean, numeric, numeric, text)'),
    ('kit_hero_code_learn(uuid, text, text)'),
    ('kit_hero_code(uuid)'),
    ('kit_tshirt_code_learn(uuid, text, text, text)'),
    ('kit_default_items(uuid)'),
    ('kit_check_items(uuid, jsonb)'),
    ('kit_items_count(jsonb)'),
    ('kit_build_lines(uuid, uuid, text, jsonb)'),
    ('kit_order_edit(uuid, jsonb, text, boolean)'),
    ('kit_expo_handover(uuid, text, text, int, text, int, text, text)'),
    ('kit_stock_threshold(uuid, text)'),
    ('kit_seed_hero_stacks(uuid)'),
    ('kit_seed_stock(uuid)'),
    ('kit_hero_stack_save(uuid, int, text)'),
    ('kit_corp_order_preview(uuid, text)'),
    ('kit_corp_order_create(uuid, text, text)'),
    ('kit_dispatch(uuid)'),
    ('kit_corp_to_come(uuid)'),
    ('kit_corp_short_report(uuid, text, text, int, text, text, text)'),
    ('kit_stock_box_create(uuid, text, text, int, int, boolean, text)')) fn(sig)
  where case when to_regprocedure(fn.sig) is null then true
             else not has_function_privilege('service_role', fn.sig, 'execute')
                  or has_function_privilege('anon', fn.sig, 'execute')
                  or has_function_privilege('authenticated', fn.sig, 'execute') end;
  out := out || pg_temp.chk('the new and replaced functions: service role only (21)', res = '[]'::jsonb, res);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
