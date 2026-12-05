-- Test script for 0046_inventory.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it walks Part 1 of the inventory:
--   - roles inbound and print; the BIB folder rule and folder size;
--   - items and lot sizes, T-shirt codes, locations, zones;
--   - stock boxes: create, put away, move, correct; BIB folders put away and moved;
--   - the folder size refusals and change; the print station queue (send, take, done, the 60 s retake);
--   - the new tables are RLS on and every new function is service role only.
-- Test rows use names and codes starting "Test 0046" / "TEST0046" / station T46.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change
-- (BIBs, registration codes, location and stock box codes skip a few numbers).
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

-- An answer that is a refusal with exactly this message.
create or replace function pg_temp.no(p_res jsonb, p_message text) returns boolean language sql as $$
  select not coalesce((p_res->>'ok')::boolean, true) and p_res->>'message' = p_message
$$;

-- An ok answer with exactly this message.
create or replace function pg_temp.yes(p_res jsonb, p_message text) returns boolean language sql as $$
  select coalesce((p_res->>'ok')::boolean, false) and p_res->>'message' = p_message
$$;

-- The zone code for a number, as the migration makes it (two digits, more past 99).
create or replace function pg_temp.zone(p_n int) returns text language sql as $$
  select 'Z-' || lpad(p_n::text, greatest(2, length(p_n::text)), '0')
$$;

do $$
declare
  ev uuid;
  cat uuid;
  who text := 'test0046';
  res jsonb;
  ok boolean;
  err text;
  v_n int;
  v_txt text;
  v_codes text[];
  v_max int;
  -- locations
  la text; lb text; la_id uuid; lb_id uuid;
  na text := 'Test 0046 Rack A';
  nb text := 'Test 0046 Rack B';
  -- stock boxes
  s1 text; s2 text; s3 text; bottle text;
  v_put timestamptz;
  -- BIB folders
  r uuid;
  v_bib text;
  f text;
  v_size int;
  v_new int;
  v_from int; v_to int;
  -- zones
  z1 text;
  -- print
  j1 uuid; j2 uuid;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id into cat from ticket_categories where event_id = ev and bib_prefix is not null and not hidden_from_picker
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no race category'; end if;

  -- -------------------------------------------------------------------------------------------- 1. Roles
  begin
    insert into admin_allowlist (email, role) values ('test0046-inbound@test.local', 'inbound');
    insert into admin_allowlist (email, role) values ('test0046-print@test.local', 'print');
    ok := true; err := null;
  exception when others then ok := false; err := sqlerrm;
  end;
  out := out || pg_temp.chk('roles inbound and print can be added', ok, to_jsonb(err));
  begin
    insert into admin_allowlist (email, role) values ('test0046-porter@test.local', 'porter');
    ok := false;
  exception when check_violation then ok := true;
  end;
  out := out || pg_temp.chk('role porter refused by the check', ok, null);

  -- -------------------------------------------------------------------------------------------- 2. Folder code
  out := out || pg_temp.chk('folder code: 42137 of 100 is BF-42101-42200',
    kit_bib_folder_code('42', '42137', 100) = 'BF-42101-42200', to_jsonb(kit_bib_folder_code('42', '42137', 100)));
  out := out || pg_temp.chk('folder code: 42950 of 100 is capped at BF-42901-42999',
    kit_bib_folder_code('42', '42950', 100) = 'BF-42901-42999', to_jsonb(kit_bib_folder_code('42', '42950', 100)));
  out := out || pg_temp.chk('folder code: 42137 of 200 is BF-42001-42200',
    kit_bib_folder_code('42', '42137', 200) = 'BF-42001-42200', to_jsonb(kit_bib_folder_code('42', '42137', 200)));
  out := out || pg_temp.chk('folder code: 1-digit prefix, 50001 of 100 is BF-50001-50100',
    kit_bib_folder_code('5', '50001', 100) = 'BF-50001-50100', to_jsonb(kit_bib_folder_code('5', '50001', 100)));
  out := out || pg_temp.chk('folder size of an event with no settings row is 100',
    kit_bib_folder_size(gen_random_uuid()) = 100, to_jsonb(kit_bib_folder_size(gen_random_uuid())));

  -- -------------------------------------------------------------------------------------------- 3. Items
  out := out || pg_temp.chk('item names',
    kit_inv_item_name('tshirt') = 'T-shirt' and kit_inv_item_name('bib') = 'BIB' and kit_inv_item_name('bag') = 'Bag'
    and kit_inv_item_name('bottle') = 'Bottle' and kit_inv_item_name('napkin') = 'Napkin'
    and kit_inv_item_name('clip') = 'Bib clip set' and kit_inv_item_name('kit') = 'Kit', null);
  res := kit_inv_item_save(ev, 'widget', '{}', false, null, 2, who);
  out := out || pg_temp.chk('item: unknown item refused', pg_temp.no(res, 'Unknown item'), res);
  res := kit_inv_item_save(ev, 'bag', '{0}', false, null, 2, who);
  out := out || pg_temp.chk('item: lot size 0 refused', pg_temp.no(res, 'Lot sizes are 1 to 10000, at most 6 of them'), res);
  res := kit_inv_item_save(ev, 'bag', '{1,2,3,4,5,6,7}', false, null, 2, who);
  out := out || pg_temp.chk('item: 7 lot sizes refused', pg_temp.no(res, 'Lot sizes are 1 to 10000, at most 6 of them'), res);
  res := kit_inv_item_save(ev, 'tshirt', '{50}', true, 200, 2, who);
  out := out || pg_temp.chk('item: weighing T-shirts refused',
    pg_temp.no(res, 'T-shirts and BIBs carry a code: they are scanned, not weighed'), res);
  res := kit_inv_item_save(ev, 'bib', '{}', true, 2, 2, who);
  out := out || pg_temp.chk('item: weighing BIBs refused',
    pg_temp.no(res, 'T-shirts and BIBs carry a code: they are scanned, not weighed'), res);
  res := kit_inv_item_save(ev, 'clip', '{20}', true, null, 2, who);
  out := out || pg_temp.chk('item: weigh with no unit weight refused',
    pg_temp.no(res, 'Type the weight of one Bib clip set in grams'), res);
  res := kit_inv_item_save(ev, 'clip', '{20}', true, 0, 2, who);
  out := out || pg_temp.chk('item: weigh with unit weight 0 refused',
    pg_temp.no(res, 'Type the weight of one Bib clip set in grams'), res);
  res := kit_inv_item_save(ev, 'clip', '{20}', true, 12.5, 51, who);
  out := out || pg_temp.chk('item: tolerance 51% refused', pg_temp.no(res, 'The tolerance must be between 0% and 50%'), res);
  res := kit_inv_item_save(ev, 'clip', '{20,10,20}', true, 12.5, 2, who);
  out := out || pg_temp.chk('item: clip saved', pg_temp.yes(res, 'Saved: Bib clip set'), res);
  out := out || pg_temp.chk('item: lots de-duplicated and sorted, weigh, 12.5 g, 2%',
    (select lot_sizes = '{10,20}' and weigh and unit_g = 12.5 and tolerance_pct = 2 and updated_by = who
     from kit_inv_items where event_id = ev and item = 'clip'), null);
  res := kit_inv_item_save(ev, 'clip', '{50}', false, null, 5, who);
  out := out || pg_temp.chk('item: saving again updates the same row',
    pg_temp.yes(res, 'Saved: Bib clip set')
    and (select count(*) from kit_inv_items where event_id = ev and item = 'clip') = 1
    and (select lot_sizes = '{50}' and not weigh and tolerance_pct = 5 from kit_inv_items where event_id = ev and item = 'clip'),
    res);

  -- -------------------------------------------------------------------------------------------- 4. T-shirt codes
  delete from kit_tshirt_codes where event_id = ev and (size in ('M', 'L') or code like 'TEST0046%');
  res := kit_tshirt_code_learn(ev, 'XXXXL', 'TEST0046-M', who);
  out := out || pg_temp.chk('code: unknown size refused', pg_temp.no(res, 'Unknown size'), res);
  res := kit_tshirt_code_learn(ev, 'M', '  ', who);
  out := out || pg_temp.chk('code: empty refused', pg_temp.no(res, 'Scan the QR on the T-shirt'), res);
  res := kit_tshirt_code_learn(ev, 'M', repeat('A', 201), who);
  out := out || pg_temp.chk('code: over 200 characters refused', pg_temp.no(res, 'Scan the QR on the T-shirt'), res);
  res := kit_tshirt_code_learn(ev, 'M', '42137', who);
  out := out || pg_temp.chk('code: a number refused',
    pg_temp.no(res, 'That is a number, like a BIB barcode: scan the QR on the T-shirt'), res);
  res := kit_tshirt_code_learn(ev, 'M', 'SB-000001', who);
  out := out || pg_temp.chk('code: our stock box label refused',
    pg_temp.no(res, 'That is one of our labels: scan the QR on the T-shirt'), res);
  res := kit_tshirt_code_learn(ev, 'M', 'loc-0001', who);
  out := out || pg_temp.chk('code: our location label, lower case, refused',
    pg_temp.no(res, 'That is one of our labels: scan the QR on the T-shirt'), res);
  res := kit_tshirt_code_learn(ev, 'm', ' test0046-m ', who);
  out := out || pg_temp.chk('code: learned for M', pg_temp.yes(res, 'Size M learned'), res);
  out := out || pg_temp.chk('code: stored trimmed and upper-cased',
    (select code from kit_tshirt_codes where event_id = ev and size = 'M') = 'TEST0046-M', null);
  res := kit_tshirt_code_learn(ev, 'M', 'TEST0046-M', who);
  out := out || pg_temp.chk('code: the same again: already learned', pg_temp.yes(res, 'Already learned: size M'), res);
  res := kit_tshirt_code_learn(ev, 'L', 'test0046-m', who);
  out := out || pg_temp.chk('code: M''s code for L refused', pg_temp.no(res, 'This code is already size M'), res);
  res := kit_tshirt_code_learn(ev, 'M', 'TEST0046-M2', who);
  out := out || pg_temp.chk('code: a new code for M replaces the old',
    pg_temp.yes(res, 'Size M: code replaced')
    and (select count(*) from kit_tshirt_codes where event_id = ev and size = 'M') = 1
    and (select code from kit_tshirt_codes where event_id = ev and size = 'M') = 'TEST0046-M2'
    and not exists (select 1 from kit_tshirt_codes where event_id = ev and code = 'TEST0046-M'), res);

  -- -------------------------------------------------------------------------------------------- 5. Locations
  res := kit_location_create(ev, array[na, '  ' || nb || '  ', '', '   '], who);
  select array_agg(c order by c) into v_codes from jsonb_array_elements_text(res->'codes') c;
  out := out || pg_temp.chk('locations: 2 made, empty lines dropped',
    pg_temp.yes(res, '2 locations added') and array_length(v_codes, 1) = 2
    and v_codes[1] ~ '^LOC-\d{4,}$' and v_codes[2] ~ '^LOC-\d{4,}$', res);
  select code, id into la, la_id from kit_locations where event_id = ev and name = na;
  select code, id into lb, lb_id from kit_locations where event_id = ev and name = nb;
  out := out || pg_temp.chk('locations: names trimmed, codes answered',
    la is not null and lb is not null and v_codes = array[least(la, lb), greatest(la, lb)], to_jsonb(v_codes));
  res := kit_location_create(ev, array['Test 0046 Rack C'], who);
  out := out || pg_temp.chk('locations: 1 made says 1 location', pg_temp.yes(res, '1 location added'), res);
  res := kit_location_create(ev, array['TEST 0046 RACK A'], who);
  out := out || pg_temp.chk('locations: an existing name, other case, refused',
    pg_temp.no(res, 'TEST 0046 RACK A already exists'), res);
  res := kit_location_create(ev, array['Test 0046 Rack D', 'test 0046 rack d'], who);
  out := out || pg_temp.chk('locations: a name twice in the list refused, nothing made',
    not (res->>'ok')::boolean and res->>'message' ilike 'test 0046 rack d already exists'
    and not exists (select 1 from kit_locations where event_id = ev and lower(name) = 'test 0046 rack d'), res);
  res := kit_location_create(ev, (select array_agg('Test 0046 Many ' || g) from generate_series(1, 101) g), who);
  out := out || pg_temp.chk('locations: 101 names refused',
    pg_temp.no(res, 'Type 1 to 100 location names, one per line'), res);
  res := kit_location_create(ev, array['', ' '], who);
  out := out || pg_temp.chk('locations: no names refused', pg_temp.no(res, 'Type 1 to 100 location names, one per line'), res);
  res := kit_location_create(ev, array[repeat('x', 61)], who);
  out := out || pg_temp.chk('locations: a name over 60 refused', pg_temp.no(res, 'Location names are at most 60 characters'), res);

  -- -------------------------------------------------------------------------------------------- 6. Zones
  select coalesce(max(substring(code from 3)::int), 0) into v_max
  from kit_zones where event_id = ev and code ~ '^Z-\d+$';
  res := kit_zone_create(ev, 3, 'small', who);
  select array_agg(c order by ord) into v_codes from jsonb_array_elements_text(res->'codes') with ordinality t(c, ord);
  out := out || pg_temp.chk('zones: 3 small zones numbered on from the highest',
    pg_temp.yes(res, '3 zones added')
    and v_codes = array[pg_temp.zone(v_max + 1), pg_temp.zone(v_max + 2), pg_temp.zone(v_max + 3)]
    and (select count(*) from kit_zones where event_id = ev and code = any (v_codes) and size_tag = 'small') = 3, res);
  z1 := v_codes[1];
  res := kit_zone_create(ev, 1, 'large', who);
  out := out || pg_temp.chk('zones: 1 more says 1 zone',
    pg_temp.yes(res, '1 zone added') and res->'codes'->>0 = pg_temp.zone(v_max + 4), res);
  res := kit_zone_create(ev, 0, 'small', who);
  out := out || pg_temp.chk('zones: 0 refused', pg_temp.no(res, 'Add 1 to 50 zones at a time'), res);
  res := kit_zone_create(ev, 51, 'small', who);
  out := out || pg_temp.chk('zones: 51 refused', pg_temp.no(res, 'Add 1 to 50 zones at a time'), res);
  res := kit_zone_create(ev, 2, 'huge', who);
  out := out || pg_temp.chk('zones: size huge refused', pg_temp.no(res, 'Size is large, medium or small'), res);
  out := out || pg_temp.chk('zones: past Z-99 the code grows (no lpad cut)',
    pg_temp.zone(100) = 'Z-100' and pg_temp.zone(7) = 'Z-07', null);

  -- -------------------------------------------------------------------------------------------- 7. Stock boxes
  res := kit_stock_box_create(ev, 'bib', null, 50, 1, who);
  out := out || pg_temp.chk('stock box: bib refused', pg_temp.no(res, 'BIBs stay in their folders: no stock boxes'), res);
  res := kit_stock_box_create(ev, 'kit', null, 50, 1, who);
  out := out || pg_temp.chk('stock box: kit refused', pg_temp.no(res, 'Kit boxes are made with Make kits'), res);
  res := kit_stock_box_create(ev, 'widget', null, 50, 1, who);
  out := out || pg_temp.chk('stock box: unknown item refused', pg_temp.no(res, 'Unknown item'), res);
  res := kit_stock_box_create(ev, 'tshirt', null, 50, 1, who);
  out := out || pg_temp.chk('stock box: T-shirt with no size refused', pg_temp.no(res, 'Pick the T-shirt size'), res);
  res := kit_stock_box_create(ev, 'tshirt', 'XXXXL', 50, 1, who);
  out := out || pg_temp.chk('stock box: T-shirt with an unknown size refused', pg_temp.no(res, 'Pick the T-shirt size'), res);
  res := kit_stock_box_create(ev, 'tshirt', 'M', 0, 1, who);
  out := out || pg_temp.chk('stock box: lot 0 refused', pg_temp.no(res, 'A box holds 1 to 10000'), res);
  res := kit_stock_box_create(ev, 'tshirt', 'M', 50, 201, who);
  out := out || pg_temp.chk('stock box: count 201 refused', pg_temp.no(res, 'Make 1 to 200 boxes at a time'), res);
  res := kit_stock_box_create(ev, 'tshirt', 'm', 50, 3, who);
  select array_agg(c order by ord) into v_codes from jsonb_array_elements_text(res->'codes') with ordinality t(c, ord);
  out := out || pg_temp.chk('stock box: 3 boxes of 50 x M made',
    pg_temp.yes(res, '3 boxes of 50 × T-shirt M made') and array_length(v_codes, 1) = 3
    and v_codes[1] ~ '^SB-\d{6,}$' and v_codes[2] ~ '^SB-\d{6,}$' and v_codes[3] ~ '^SB-\d{6,}$', res);
  s1 := v_codes[1]; s2 := v_codes[2]; s3 := v_codes[3];
  out := out || pg_temp.chk('stock box: qty in = left = 50, no location, stock, T-shirt M',
    (select count(*) from kit_stock_boxes
     where event_id = ev and code = any (v_codes) and item = 'tshirt' and size = 'M' and qty_in = 50 and qty_left = 50
       and location_id is null and status = 'stock' and put_away_at is null and created_by = who) = 3, null);
  out := out || pg_temp.chk('stock box: one log line per box',
    (select count(*) from kit_log where event_id = ev and action = 'stock-create' and box_code = any (v_codes)
     and actor = 'test0046') = 3, null);
  res := kit_stock_box_create(ev, 'bottle', 'M', 20, 1, who);
  bottle := res->'codes'->>0;
  out := out || pg_temp.chk('stock box: a bottle box sent with a size stores none',
    pg_temp.yes(res, '1 box of 20 × Bottle made')
    and (select size is null and item = 'bottle' and qty_left = 20 from kit_stock_boxes where code = bottle), res);

  -- -------------------------------------------------------------------------------------------- 8. Put away / move
  res := kit_stock_place(ev, la, s1, who);
  out := out || pg_temp.chk('place: a location scanned first refused',
    pg_temp.no(res, 'Scan a location label (LOC-…) after the box'), res);
  res := kit_stock_place(ev, s1, 'LOC-99999999', who);
  out := out || pg_temp.chk('place: unknown location refused', pg_temp.no(res, 'Unknown location LOC-99999999'), res);
  res := kit_stock_place(ev, 'SB-99999999', la, who);
  out := out || pg_temp.chk('place: unknown stock box refused', pg_temp.no(res, 'Unknown stock box SB-99999999'), res);
  res := kit_stock_place(ev, 'TS-M', la, who);
  out := out || pg_temp.chk('place: some other label refused',
    pg_temp.no(res, 'Scan a stock box (SB-…) or BIB folder (BF-…) label'), res);
  res := kit_stock_place(ev, ' ' || lower(s1) || ' ', lower(la), who);
  out := out || pg_temp.chk('place: put away (lower case scans)',
    pg_temp.yes(res, s1 || ' put away at ' || na) and res->>'result' = 'put_away'
    and res->>'item' = 'tshirt' and res->>'size' = 'M' and (res->>'qtyLeft')::int = 50, res);
  select put_away_at into v_put from kit_stock_boxes where code = s1;
  out := out || pg_temp.chk('place: location and put away time set',
    (select location_id = la_id and put_away_at is not null and put_away_by = who
     from kit_stock_boxes where code = s1), null);
  res := kit_stock_place(ev, s1, la, who);
  out := out || pg_temp.chk('place: the same again: already there',
    pg_temp.yes(res, s1 || ' is already at ' || na) and res->>'result' = 'same', res);
  update kit_stock_boxes set put_away_at = put_away_at - interval '1 hour' where code = s1;
  select put_away_at into v_put from kit_stock_boxes where code = s1;
  res := kit_stock_place(ev, s1, lb, who);
  out := out || pg_temp.chk('place: moved',
    pg_temp.yes(res, s1 || ' moved from ' || na || ' to ' || nb) and res->>'result' = 'moved', res);
  out := out || pg_temp.chk('place: new location, put away time unchanged',
    (select location_id = lb_id and put_away_at = v_put from kit_stock_boxes where code = s1), null);
  out := out || pg_temp.chk('place: put-away and move logged',
    exists (select 1 from kit_log where event_id = ev and action = 'put-away' and box_code = s1)
    and exists (select 1 from kit_log where event_id = ev and action = 'move' and box_code = s1), null);
  update kit_stock_boxes set status = 'whole' where code = s2;
  res := kit_stock_place(ev, s2, la, who);
  out := out || pg_temp.chk('place: a whole box refused',
    pg_temp.no(res, s2 || ' went out whole in an order: it isn''t stock any more'), res);
  update kit_stock_boxes set status = 'empty', qty_left = 0 where code = s3;
  res := kit_stock_place(ev, s3, la, who);
  out := out || pg_temp.chk('place: an empty box refused', pg_temp.no(res, s3 || ' is empty: it can''t be put away'), res);

  -- -------------------------------------------------------------------------------------------- 9. BIB folders
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel)
  values (ev, cat, 'paid', 0, 'Test 0046 Folder', 'manual', 'M', true, true, 'expo')
  returning id, bib_number into r, v_bib;
  f := kit_bib_bin(r);
  out := out || pg_temp.chk('folder: the test runner has a BIB and a numbered folder',
    v_bib ~ '^\d{5}$' and f ~ '^BF-\d{5}-\d{5}$', jsonb_build_object('bib', v_bib, 'folder', f));
  out := out || pg_temp.chk('folder: in the folder list, counted as expo',
    exists (select 1 from kit_bib_folder_list(ev) l where l.code = f and l.bibs >= 1 and l.expo >= 1), null);
  out := out || pg_temp.chk('folder: every folder''s BIBs are expo plus corporate',
    not exists (select 1 from kit_bib_folder_list(ev) l where l.bibs <> l.expo + l.corporate), null);
  delete from kit_bib_folders where event_id = ev and code = f;
  res := kit_stock_place(ev, lower(f), la, who);
  out := out || pg_temp.chk('folder: put away',
    pg_temp.yes(res, 'BIB folder ' || f || ' put away at ' || na) and res->>'result' = 'put_away'
    and (select location_id = la_id and put_away_by = who from kit_bib_folders where event_id = ev and code = f), res);
  res := kit_stock_place(ev, f, la, who);
  out := out || pg_temp.chk('folder: the same again: already there',
    pg_temp.yes(res, 'BIB folder ' || f || ' is already at ' || na) and res->>'result' = 'same', res);
  res := kit_stock_place(ev, f, lb, who);
  out := out || pg_temp.chk('folder: moved',
    pg_temp.yes(res, 'BIB folder ' || f || ' moved from ' || na || ' to ' || nb) and res->>'result' = 'moved'
    and (select location_id = lb_id from kit_bib_folders where event_id = ev and code = f), res);
  res := kit_stock_place(ev, 'BF-00001-00002', la, who);
  out := out || pg_temp.chk('folder: not a folder of this event refused, naming the folder size',
    pg_temp.no(res, 'BF-00001-00002 is not a BIB folder of this event (folders of ' || kit_bib_folder_size(ev) || ')'), res);

  -- -------------------------------------------------------------------------------------------- 10. Correct
  res := kit_stock_box_correct(ev, s1, 48, ' ab ', who);
  out := out || pg_temp.chk('correct: a short reason refused', pg_temp.no(res, 'A reason is required'), res);
  res := kit_stock_box_correct(ev, s1, -1, 'Recount', who);
  out := out || pg_temp.chk('correct: a negative count refused', pg_temp.no(res, 'Type the counted number'), res);
  res := kit_stock_box_correct(ev, 'SB-99999999', 4, 'Recount', who);
  out := out || pg_temp.chk('correct: unknown box refused', pg_temp.no(res, 'Unknown stock box SB-99999999'), res);
  res := kit_stock_box_correct(ev, s2, 48, 'Recount', who);
  out := out || pg_temp.chk('correct: a whole box refused',
    pg_temp.no(res, s2 || ' went out whole in an order: correct the order box instead'), res);
  res := kit_stock_box_correct(ev, lower(s1), 48, 'Recount', who);
  out := out || pg_temp.chk('correct: 50 to 48',
    pg_temp.yes(res, s1 || ': 50 → 48')
    and (select qty_left = 48 and status = 'stock' from kit_stock_boxes where code = s1), res);
  select detail into v_txt from kit_log where event_id = ev and action = 'stock-correct' and box_code = s1
  order by id desc limit 1;
  out := out || pg_temp.chk('correct: logged with the reason', v_txt = '50 → 48 · Recount', to_jsonb(v_txt));
  res := kit_stock_box_correct(ev, s1, 0, 'All gone', who);
  out := out || pg_temp.chk('correct: 48 to 0 makes it empty',
    pg_temp.yes(res, s1 || ': 48 → 0') and (select status = 'empty' from kit_stock_boxes where code = s1), res);
  res := kit_stock_box_correct(ev, s1, 5, 'Found some', who);
  out := out || pg_temp.chk('correct: 0 to 5 makes it stock again',
    pg_temp.yes(res, s1 || ': 0 → 5') and (select status = 'stock' and qty_left = 5 from kit_stock_boxes where code = s1), res);
  res := kit_stock_box_correct(ev, s1, 5, 'Recount', who);
  out := out || pg_temp.chk('correct: the same count: already holds', pg_temp.yes(res, s1 || ' already holds 5'), res);

  -- -------------------------------------------------------------------------------------------- 11. Folder size
  v_size := kit_bib_folder_size(ev);
  v_new := case when v_size = 200 then 100 else 200 end;
  res := kit_bib_folder_size_save(ev, 9, who);
  out := out || pg_temp.chk('folder size: 9 refused', pg_temp.no(res, 'The folder size must be between 10 and 1000'), res);
  res := kit_bib_folder_size_save(ev, 1001, who);
  out := out || pg_temp.chk('folder size: 1001 refused', pg_temp.no(res, 'The folder size must be between 10 and 1000'), res);
  res := kit_bib_folder_size_save(ev, v_size, who);
  out := out || pg_temp.chk('folder size: the same: already', pg_temp.yes(res, 'The folder size is already ' || v_size), res);
  res := kit_bib_folder_size_save(ev, v_new, who);
  out := out || pg_temp.chk('folder size: refused with a folder put away',
    pg_temp.no(res, 'BIB folders are already put away at size ' || v_size || ': the size can''t change now'), res);
  delete from kit_bib_folders where event_id = ev;
  res := kit_bib_folder_size_save(ev, v_new, who);
  if exists (select 1 from kit_orders where event_id = ev and status in ('picking', 'ready')) then
    out := out || pg_temp.chk('folder size: expo orders open: refused',
      pg_temp.no(res, 'Expo orders are open: change the folder size when none is'), res);
  else
    out := out || pg_temp.chk('folder size: saved',
      pg_temp.yes(res, 'BIB folders now hold ' || v_new || ' numbers: print the new folder labels')
      and kit_bib_folder_size(ev) = v_new
      and exists (select 1 from kit_log where event_id = ev and action = 'folder-size'), res);
    f := kit_bib_bin(r);
    v_from := substring(f from '^BF-(\d{5})-')::int;
    v_to := substring(f from '-(\d{5})$')::int;
    out := out || pg_temp.chk('folder size: the runner''s folder now spans the new size',
      f = kit_bib_folder_code((select bib_prefix from ticket_categories where id = cat), v_bib, v_new)
      and v_bib::int between v_from and v_to and v_to - v_from + 1 <= v_new
      and (v_to - v_from + 1 = v_new or v_to::text ~ '99$'),
      jsonb_build_object('bib', v_bib, 'folder', f, 'size', v_new));
  end if;

  -- -------------------------------------------------------------------------------------------- 12. Print
  delete from kit_print_stations where event_id = ev and name = 'T46';
  res := kit_print_send(ev, 'T46', 'stock_box', array[s1], who);
  out := out || pg_temp.chk('print: a station never seen refused',
    pg_temp.no(res, 'Print station T46 isn''t set up: open the print station page on the laptop first'), res);
  res := kit_print_take(ev, 't46', who);
  out := out || pg_temp.chk('print: take on an empty queue: no job, station made',
    coalesce((res->>'ok')::boolean, false) and jsonb_typeof(res->'job') = 'null'
    and exists (select 1 from kit_print_stations where event_id = ev and name = 'T46' and last_seen_by = who), res);
  res := kit_print_take(ev, 't 46', who);
  out := out || pg_temp.chk('print: a station name with a space refused',
    pg_temp.no(res, 'Station names are 1 to 6 letters or digits'), res);
  res := kit_print_send(ev, 'T46', 'order_box', array[s1], who);
  out := out || pg_temp.chk('print: order box labels refused until corporate packing',
    pg_temp.no(res, 'This label kind comes with corporate packing'), res);
  res := kit_print_send(ev, 'T46', 'manifest', array[s1], who);
  out := out || pg_temp.chk('print: manifests refused until corporate packing',
    pg_temp.no(res, 'This label kind comes with corporate packing'), res);
  res := kit_print_send(ev, 'T46', 'poster', array[s1], who);
  out := out || pg_temp.chk('print: unknown kind refused', pg_temp.no(res, 'Unknown label kind'), res);
  res := kit_print_send(ev, 'T46', 'stock_box', '{}', who);
  out := out || pg_temp.chk('print: no labels refused', pg_temp.no(res, 'Send 1 to 200 labels at a time'), res);
  res := kit_print_send(ev, 'T46', 'stock_box', (select array_agg(s1) from generate_series(1, 201)), who);
  out := out || pg_temp.chk('print: 201 labels refused', pg_temp.no(res, 'Send 1 to 200 labels at a time'), res);
  res := kit_print_send(ev, 'T46', 'stock_box', array['SB-99999999'], who);
  out := out || pg_temp.chk('print: unknown stock box refused', pg_temp.no(res, 'Unknown stock box SB-99999999'), res);
  res := kit_print_send(ev, 'T46', 'location', array['LOC-99999999'], who);
  out := out || pg_temp.chk('print: unknown location refused', pg_temp.no(res, 'Unknown location LOC-99999999'), res);
  res := kit_print_send(ev, 'T46', 'zone', array['Z-99999'], who);
  out := out || pg_temp.chk('print: unknown zone refused', pg_temp.no(res, 'Unknown zone Z-99999'), res);
  res := kit_print_send(ev, 'T46', 'bib_folder', array['BF-00001-00002'], who);
  out := out || pg_temp.chk('print: a folder not in the list refused', pg_temp.no(res, 'Unknown BIB folder BF-00001-00002'), res);
  out := out || pg_temp.chk('print: nothing queued by the refusals',
    not exists (select 1 from kit_print_jobs where event_id = ev and station = 'T46'), null);

  res := kit_print_send(ev, 't46', 'stock_box', array[lower(s1), s3], who);
  out := out || pg_temp.chk('print: 2 stock box labels sent',
    pg_temp.yes(res, 'Sent 2 labels to T46') and jsonb_array_length(res->'jobs') = 2
    and res->'jobs'->0->>'ref' = s1 and res->'jobs'->1->>'ref' = s3, res);
  j1 := (res->'jobs'->0->>'id')::uuid;
  j2 := (res->'jobs'->1->>'id')::uuid;
  out := out || pg_temp.chk('print: jobs waiting',
    (select count(*) from kit_print_jobs where id in (j1, j2) and status = 'waiting' and sent_by = who) = 2, null);
  res := kit_print_take(ev, 'T46', who);
  out := out || pg_temp.chk('print: take gives the first',
    (res->>'ok')::boolean and (res->'job'->>'id')::uuid = j1 and res->'job'->>'kind' = 'stock_box'
    and res->'job'->>'ref' = s1
    and (select status = 'printing' and taken_at is not null from kit_print_jobs where id = j1), res);
  res := kit_print_take(ev, 'T46', who);
  out := out || pg_temp.chk('print: take again gives the second',
    (res->>'ok')::boolean and (res->'job'->>'id')::uuid = j2, res);
  res := kit_print_done(j1, 'P9');
  out := out || pg_temp.chk('print: done from another station refused',
    pg_temp.no(res, 'This job isn''t being printed here'), res);
  res := kit_print_done(j1, 't46');
  out := out || pg_temp.chk('print: done',
    coalesce((res->>'ok')::boolean, false)
    and (select status = 'printed' and printed_at is not null from kit_print_jobs where id = j1), res);
  res := kit_print_done(j1, 'T46');
  out := out || pg_temp.chk('print: done twice refused', pg_temp.no(res, 'This job isn''t being printed here'), res);
  res := kit_print_take(ev, 'T46', who);
  out := out || pg_temp.chk('print: a job printing for under 60 s is not taken again',
    (res->>'ok')::boolean and jsonb_typeof(res->'job') = 'null', res);
  update kit_print_jobs set taken_at = now() - interval '61 seconds' where id = j2;
  res := kit_print_take(ev, 'T46', who);
  out := out || pg_temp.chk('print: a job printing for 61 s is taken again',
    (res->>'ok')::boolean and (res->'job'->>'id')::uuid = j2
    and (select status = 'printing' and taken_at = now() from kit_print_jobs where id = j2), res);
  res := kit_print_send(ev, 'T46', 'location', array[la, lower(lb)], who);
  out := out || pg_temp.chk('print: location labels sent', pg_temp.yes(res, 'Sent 2 labels to T46'), res);
  res := kit_print_send(ev, 'T46', 'zone', array[z1], who);
  out := out || pg_temp.chk('print: a zone label sent', pg_temp.yes(res, 'Sent 1 label to T46'), res);
  res := kit_print_send(ev, 'T46', 'bib_folder', array[kit_bib_bin(r)], who);
  out := out || pg_temp.chk('print: a folder label sent', pg_temp.yes(res, 'Sent 1 label to T46'), res);

  -- -------------------------------------------------------------------------------------------- 13. Rights
  select count(*) into v_n from pg_class
  where relnamespace = 'public'::regnamespace and relrowsecurity
    and relname in ('kit_inv_items', 'kit_tshirt_codes', 'kit_locations', 'kit_stock_boxes', 'kit_bib_folders',
                    'kit_zones', 'kit_print_stations', 'kit_print_jobs');
  out := out || pg_temp.chk('the 8 new tables: RLS on', v_n = 8, to_jsonb(v_n));
  select count(*) into v_n from (values
    ('kit_inv_item_name(text)'),
    ('kit_bib_folder_size(uuid)'),
    ('kit_bib_folder_code(text, text, int)'),
    ('kit_bib_bin(uuid)'),
    ('kit_bib_folder_list(uuid)'),
    ('kit_inv_item_save(uuid, text, int[], boolean, numeric, numeric, text)'),
    ('kit_tshirt_code_learn(uuid, text, text, text)'),
    ('kit_location_create(uuid, text[], text)'),
    ('kit_zone_create(uuid, int, text, text)'),
    ('kit_bib_folder_size_save(uuid, int, text)'),
    ('kit_stock_box_create(uuid, text, text, int, int, text)'),
    ('kit_stock_place(uuid, text, text, text)'),
    ('kit_stock_box_correct(uuid, text, int, text, text)'),
    ('kit_print_send(uuid, text, text, text[], text)'),
    ('kit_print_take(uuid, text, text)'),
    ('kit_print_done(uuid, text)')) f(sig)
  where has_function_privilege('service_role', f.sig, 'execute')
    and not has_function_privilege('anon', f.sig, 'execute')
    and not has_function_privilege('authenticated', f.sig, 'execute');
  out := out || pg_temp.chk('every new function: service role only (16)', v_n = 16, to_jsonb(v_n));

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
