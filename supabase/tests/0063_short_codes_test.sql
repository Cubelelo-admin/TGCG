-- Test script for 0063_short_codes.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it checks the short codes and BIB boxes
-- (design: docs/short-codes-design.md; plan: docs/short-codes-plan.md):
--   - kit_code_kind on 40 sample codes, one kind each; old codes recognised;
--   - stock box series per item (T-XS-1, BG-1, …), per event; kit boxes KIT-n;
--   - the 7 locations; location codes: shape, kinds refused, rename only while empty;
--   - zones per row (ZA-1, ZB-1) and their order;
--   - BIB file codes and ranges (FA-, FB-, FD-, FE-, FM-1);
--   - put-away: stock box -> location, file -> BIB box, BIB box -> location, the refusals;
--   - print kind bib_box;
--   - desks: one letter, pigeonholes A-1, floor stock T-XS / A-0 / PACK, no TS- or BAG- left;
--   - corporate: CB-n box, MF-n manifest, the BIB file run with its box and location, kit_corp_bib on a file;
--   - learn guards; the cleanup guard; rights.
-- Test rows are made by actor test0063. Everything is rolled back.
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

do $$
declare
  ev uuid;
  ev2 uuid;
  cat uuid;
  who text := 'test0063';
  res jsonb;
  ok boolean;
  err text;
  v_txt text;
  v_n int;
  bad text;
  -- BIBs
  v_prefix text;
  v_digits int;
  v_lo int;
  v_top int;
  b0 int;
  f1 text;
  rng record;
  -- runners and order
  r1 uuid; r2 uuid;
  grp text := 'Test 0063 Co';
  o uuid;
  t_ts uuid; t_bib uuid;
  pt text := 'test0063-t@test.local';
  pbib text := 'test0063-bib@test.local';
  -- codes
  c1 text; c2 text; c3 text; c4 text; c5 text;
  cb1 text; cb2 text; mf1 text;
  sbM text;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id, bib_prefix into cat, v_prefix from ticket_categories
  where event_id = ev and bib_prefix is not null and not hidden_from_picker and bib_fixed_label is null
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no race category'; end if;
  select id into ev2 from events where id <> ev order by created_at limit 1;

  -- Two free BIB numbers in a row, at the top of the category's range.
  v_digits := 5 - length(v_prefix);
  v_lo := (v_prefix || repeat('0', v_digits))::int;
  v_top := v_lo + (10 ^ v_digits)::int - 1;
  for v_n in reverse (v_top - 1) .. (v_lo + 1) loop
    if not exists (select 1 from registrations where event_id = ev and bib_number in (v_n::text, (v_n + 1)::text)) then
      b0 := v_n;
      exit;
    end if;
  end loop;
  if b0 is null then raise exception 'TEST REPORT: cannot run, no 2 free BIB numbers'; end if;

  -- -------------------------------------------------------------------------------------------- 1. Shapes
  select string_agg(c || '=' || coalesce(kit_code_kind(c), 'null') || ' (want ' || coalesce(k, 'null') || ')', ', ')
  into bad
  from (values
    ('T-XS-1', 'stock_box'), ('t-xxxl-12', 'stock_box'), ('BG-1', 'stock_box'), ('WB-3', 'stock_box'),
    ('NK-2', 'stock_box'), ('BC-9', 'stock_box'), ('KIT-4', 'stock_box'), ('SH-1', 'stock_box'),
    ('T-XS', 'floor_box'), ('T-XXXL', 'floor_box'), ('T-M', 'floor_box'),
    ('FA-1', 'bib_file'), ('FE-3', 'bib_file'), ('FM-1', 'bib_file'), ('F7-2', 'bib_file'),
    ('BIB-1', 'bib_box'), ('BIB-999', 'bib_box'),
    ('ZA-1', 'zone'), ('ZC-12', 'zone'),
    ('A-0', 'desk_stack'), ('C-0', 'desk_stack'),
    ('A-1', 'pigeonhole'), ('C-30', 'pigeonhole'), (' b-2 ', 'pigeonhole'), ('TY-3', 'pigeonhole'), ('TY-0', 'desk_stack'),
    ('CB-1', 'order_box'), ('MF-1', 'manifest'), ('PACK', 'pack'),
    ('BIB-1000', null), ('T-XS-0', null), ('A-01', null), ('SB-000178', null), ('TSHIRT', null), ('42153', null),
    ('BF-42001-42100', null), ('LOC-0001', null), ('BAG-A', null), ('TS-M', null), ('O-0012', null),
    ('FF-1', null), ('', null)
  ) v(c, k)
  where kit_code_kind(c) is distinct from k;
  out := out || pg_temp.chk('shapes: every sample gets its one kind', bad is null, to_jsonb(bad));
  out := out || pg_temp.chk('old codes recognised (SB- LOC- BF- Z- KB- TS- BAG- KID- CT-), new ones not',
    kit_old_code('SB-000178') and kit_old_code('loc-0001') and kit_old_code('BF-42001-42100') and kit_old_code('Z-01')
    and kit_old_code('KB-000901') and kit_old_code('TS-M') and kit_old_code('BAG-A') and kit_old_code('KID-A')
    and kit_old_code('CT-000001') and not kit_old_code('T-XS-1') and not kit_old_code('ZA-1')
    and not kit_old_code('TSHIRT'), null);
  out := out || pg_temp.chk('helpers: floor box T-M, desk stack A-0, prefixes',
    kit_floor_tee('m') = 'T-M' and kit_desk_stack('a') = 'A-0'
    and kit_stock_prefix('tshirt', 'XL') = 'T-XL' and kit_stock_prefix('bag', null) = 'BG'
    and kit_stock_prefix('bottle', null) = 'WB' and kit_stock_prefix('napkin', null) = 'NK'
    and kit_stock_prefix('clip', null) = 'BC' and kit_stock_prefix('kit', null) = 'KIT'
    and kit_stock_prefix('superhero', null) = 'SH', null);

  -- -------------------------------------------------------------------------------------------- 2. Stock boxes
  res := kit_stock_box_create(ev, 'tshirt', 'XS', 50, 2, false, who);
  c1 := res->'codes'->>0; c2 := res->'codes'->>1;
  out := out || pg_temp.chk('stock: 2 T-shirt XS boxes are T-XS-1, T-XS-2', c1 = 'T-XS-1' and c2 = 'T-XS-2', res);
  res := kit_stock_box_create(ev, 'bag', null, 100, 1, false, who); c3 := res->'codes'->>0;
  res := kit_stock_box_create(ev, 'tshirt', 'M', 10, 1, false, who); sbM := res->'codes'->>0;
  out := out || pg_temp.chk('stock: a bag box is BG-1, a T-shirt M box T-M-1', c3 = 'BG-1' and sbM = 'T-M-1', res);
  res := kit_stock_box_create(ev, 'tshirt', 'XS', 50, 1, false, who);
  out := out || pg_temp.chk('stock: the XS series goes on (T-XS-3)', res->'codes'->>0 = 'T-XS-3', res);
  res := kit_stock_box_create(ev, 'bottle', null, 24, 1, false, who); c4 := res->'codes'->>0;
  res := kit_stock_box_create(ev, 'napkin', null, 100, 1, false, who); c5 := res->'codes'->>0;
  out := out || pg_temp.chk('stock: bottle WB-1, napkin NK-1', c4 = 'WB-1' and c5 = 'NK-1', null);
  res := kit_stock_box_create(ev, 'clip', null, 100, 1, false, who);
  out := out || pg_temp.chk('stock: bib clips BC-1', res->'codes'->>0 = 'BC-1', res);
  res := kit_inbound_list(ev, jsonb_build_array(jsonb_build_object('item', 'bag', 'qty', 100, 'boxes', 2)), false, who);
  out := out || pg_temp.chk('stock: the Inbound list goes on with BG-2, BG-3',
    (res->>'ok')::boolean and exists (select 1 from kit_stock_boxes where event_id = ev and code = 'BG-3'), res);
  if ev2 is not null then
    begin
      insert into kit_stock_boxes (event_id, code, item, size, qty_in, qty_left, created_by)
      values (ev2, 'T-XS-1', 'tshirt', 'XS', 1, 1, who);
      ok := true; err := null;
    exception when others then ok := false; err := sqlerrm;
    end;
    out := out || pg_temp.chk('stock: another event can have its own T-XS-1', ok, to_jsonb(err));
  else
    out := out || pg_temp.chk('stock: another event can have its own T-XS-1 (one event only: unique key checked instead)',
      exists (select 1 from pg_constraint where conname = 'kit_stock_boxes_event_code_key'), null);
  end if;
  out := out || pg_temp.chk('stock: no SB- code made', not exists (select 1 from kit_stock_boxes where code like 'SB-%'), null);

  -- -------------------------------------------------------------------------------------------- 3. Locations
  out := out || pg_temp.chk('locations: the 7 exist with code = name',
    (select count(*) from kit_locations where event_id = ev and code = name
       and code in ('TSHIRT', 'BOTTLE', 'BIB', 'CLIP', 'NAPKIN', 'BAG', 'KIT')) = 7
    or not exists (select 1 from events where slug = 'tgcg-2026'), null);
  perform kit_location_create(ev, array['TSHIRT', 'BIB', 'KIT'], who);   -- when the live event isn't tgcg-2026
  res := kit_location_create(ev, array['table-63'], who);
  out := out || pg_temp.chk('locations: TABLE-63 added (upper case)',
    (res->>'ok')::boolean and res->'codes'->>0 = 'TABLE-63'
    and exists (select 1 from kit_locations where event_id = ev and code = 'TABLE-63' and name = 'TABLE-63'), res);
  res := kit_location_create(ev, array['table 63'], who);
  out := out || pg_temp.chk('locations: a space refused',
    pg_temp.no(res, 'TABLE 63: use letters, numbers and dashes, 2 to 16 characters (e.g. TABLE-2)'), res);
  res := kit_location_create(ev, array['A-1'], who);
  out := out || pg_temp.chk('locations: a pigeonhole code refused', pg_temp.no(res, 'A-1 is a pigeonhole code: pick another name'), res);
  res := kit_location_create(ev, array['BIB-4'], who);
  out := out || pg_temp.chk('locations: a BIB box code refused', pg_temp.no(res, 'BIB-4 is a BIB box code: pick another name'), res);
  res := kit_location_create(ev, array['PACK'], who);
  out := out || pg_temp.chk('locations: PACK refused', pg_temp.no(res, 'PACK is the packing-bag box code: pick another name'), res);
  res := kit_location_create(ev, array['TABLE-63'], who);
  out := out || pg_temp.chk('locations: an existing one refused', pg_temp.no(res, 'TABLE-63 already exists'), res);
  res := kit_location_rename(ev, 'TABLE-63', 'table-64', who);
  out := out || pg_temp.chk('rename: an empty location renamed and logged',
    pg_temp.yes(res, 'TABLE-63 is now TABLE-64: print its new label')
    and exists (select 1 from kit_locations where event_id = ev and code = 'TABLE-64' and name = 'TABLE-64')
    and exists (select 1 from kit_log where event_id = ev and action = 'location-rename' and detail = 'TABLE-63 → TABLE-64'), res);
  res := kit_location_rename(ev, 'TABLE-64', 'ZA-1', who);
  out := out || pg_temp.chk('rename: to a zone code refused', pg_temp.no(res, 'ZA-1 is a zone code: pick another name'), res);
  res := kit_location_rename(ev, 'NOWHERE-63', 'TABLE-65', who);
  out := out || pg_temp.chk('rename: unknown refused', pg_temp.no(res, 'Unknown location NOWHERE-63'), res);

  -- -------------------------------------------------------------------------------------------- 4. Zones
  delete from kit_zones where event_id = ev and order_id is null;
  res := kit_zone_create(ev, 'a', 2, 'large', who);
  out := out || pg_temp.chk('zones: row A gives ZA-1, ZA-2',
    res->'codes' = '["ZA-1", "ZA-2"]'::jsonb and pg_temp.yes(res, '2 zones added in row A'), res);
  res := kit_zone_create(ev, 'B', 1, 'small', who);
  out := out || pg_temp.chk('zones: row B gives ZB-1', res->'codes' = '["ZB-1"]'::jsonb, res);
  res := kit_zone_create(ev, 'A', 1, 'medium', who);
  out := out || pg_temp.chk('zones: row A goes on (ZA-3)', res->'codes' = '["ZA-3"]'::jsonb, res);
  res := kit_zone_create(ev, 'AB', 1, 'small', who);
  out := out || pg_temp.chk('zones: a two-letter row refused', pg_temp.no(res, 'Pick a row: one letter, A to Z'), res);
  out := out || pg_temp.chk('zones: sorted ZA-1 < ZA-3 < ZB-1, unknown last',
    kit_corp_zone_num('ZA-1') < kit_corp_zone_num('ZA-3') and kit_corp_zone_num('ZA-3') < kit_corp_zone_num('ZB-1')
    and kit_corp_zone_num('X') = 2147483647, null);
  res := kit_zone_create(ev, 1, 'small', who);
  out := out || pg_temp.chk('zones: the old 4-input create adds to row A (ZA-4)', res->'codes' = '["ZA-4"]'::jsonb, res);

  -- -------------------------------------------------------------------------------------------- 5. BIB files
  out := out || pg_temp.chk('files: codes per race',
    kit_bib_folder_code('42', '42153', 100) = 'FA-2' and kit_bib_folder_code('21', '21001', 100) = 'FB-1'
    and kit_bib_folder_code('10', '10100', 100) = 'FC-1' and kit_bib_folder_code('6', '60100', 100) = 'FD-1'
    and kit_bib_folder_code('6', '60101', 100) = 'FD-2' and kit_bib_folder_code('3', '30101', 100) = 'FE-2'
    and kit_bib_folder_code('7', '70001', 100) = 'F7-1' and kit_bib_folder_code('42', '42051', 50) = 'FA-2', null);
  select * into rng from kit_bib_file_range('FA-2', 100);
  out := out || pg_temp.chk('files: FA-2 at 100 is 42101-42200', rng.lo = 42101 and rng.hi = 42200, to_jsonb(rng));
  select * into rng from kit_bib_file_range('fa-2', 50);
  out := out || pg_temp.chk('files: FA-2 at 50 is 42051-42100', rng.lo = 42051 and rng.hi = 42100, to_jsonb(rng));
  select * into rng from kit_bib_file_range('FD-2', 100);
  out := out || pg_temp.chk('files: FD-2 is 60101-60200', rng.lo = 60101 and rng.hi = 60200, to_jsonb(rng));
  select * into rng from kit_bib_file_range('FA-10', 100);
  out := out || pg_temp.chk('files: the last 42K file stops at 42999', rng.lo = 42901 and rng.hi = 42999, to_jsonb(rng));
  select * into rng from kit_bib_file_range('FM-1', 100);
  out := out || pg_temp.chk('files: FM-1 has no range', rng.lo is null and rng.hi is null, to_jsonb(rng));
  out := out || pg_temp.chk('files: every listed file has the file shape',
    not exists (select 1 from kit_bib_folder_list(ev) f where kit_code_kind(f.code) is distinct from 'bib_file'),
    (select jsonb_agg(code) from kit_bib_folder_list(ev) f where kit_code_kind(f.code) is distinct from 'bib_file'));
  out := out || pg_temp.chk('files: the spare Other files are FE-1 to FE-3 (default 3)',
    (select count(*) from kit_bib_folder_list(ev) f where f.code in ('FE-1', 'FE-2', 'FE-3')) = 3
    or kit_other_spare_folders(ev) <> 3, null);

  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             bib_number, checked_in)
  values (ev, cat, 'paid', 0, 'Test 0063 One', 'manual', 'M', true, true, 'corporate', grp, grp, b0::text, false)
  returning id into r1;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             bib_number, checked_in)
  values (ev, cat, 'paid', 0, 'Test 0063 Two', 'manual', 'M', true, true, 'corporate', grp, grp, (b0 + 1)::text, false)
  returning id into r2;
  f1 := kit_bib_bin(r1);
  out := out || pg_temp.chk('files: a runner''s BIB bins to its file',
    f1 = kit_bib_folder_code(v_prefix, b0::text, kit_bib_folder_size(ev)) and kit_code_kind(f1) = 'bib_file', to_jsonb(f1));
  update registrations set bib_number = 'SUPERHERO' where id = r2;
  out := out || pg_temp.chk('files: a SUPERHERO BIB bins to FM-1 (until 0065)', kit_bib_bin(r2) = 'FM-1', to_jsonb(kit_bib_bin(r2)));
  update registrations set bib_number = (b0 + 1)::text where id = r2;

  -- -------------------------------------------------------------------------------------------- 6. Put away
  res := kit_stock_place(ev, c1, 'tshirt', who);
  out := out || pg_temp.chk('place: stock box T-XS-1 at TSHIRT', (res->>'ok')::boolean and res->>'result' = 'put_away', res);
  res := kit_stock_place(ev, f1, 'TSHIRT', who);
  out := out || pg_temp.chk('place: a file onto a location refused',
    pg_temp.no(res, f1 || ' goes into a BIB box: scan its BIB-… label'), res);
  res := kit_stock_place(ev, f1, 'BIB-2', who);
  out := out || pg_temp.chk('place: the file into BIB-2 (the box row made, no location yet)',
    (res->>'ok')::boolean and res->>'result' = 'put_away'
    and exists (select 1 from kit_bib_boxes where event_id = ev and code = 'BIB-2' and location_id is null)
    and exists (select 1 from kit_bib_folders where event_id = ev and code = f1 and bib_box = 'BIB-2' and location_id is null), res);
  res := kit_stock_place(ev, f1, 'BIB-2', who);
  out := out || pg_temp.chk('place: the file again into BIB-2 is the same', res->>'result' = 'same', res);
  res := kit_stock_place(ev, 'BIB-2', 'BIB', who);
  out := out || pg_temp.chk('place: BIB-2 at BIB',
    (res->>'ok')::boolean and res->>'result' = 'put_away'
    and (select l.code from kit_bib_boxes b join kit_locations l on l.id = b.location_id
         where b.event_id = ev and b.code = 'BIB-2') = 'BIB', res);
  res := kit_stock_place(ev, 'BIB-2', 'KIT', who);
  out := out || pg_temp.chk('place: BIB-2 moved to KIT', (res->>'ok')::boolean and res->>'result' = 'moved', res);
  res := kit_stock_place(ev, f1, 'BIB-3', who);
  out := out || pg_temp.chk('place: the file moved from BIB-2 to BIB-3', (res->>'ok')::boolean and res->>'result' = 'moved'
    and (select bib_box from kit_bib_folders where event_id = ev and code = f1) = 'BIB-3', res);
  perform kit_stock_place(ev, f1, 'BIB-2', who);
  res := kit_stock_place(ev, 'BIB-1000', 'BIB', who);
  out := out || pg_temp.chk('place: BIB-1000 refused',
    pg_temp.no(res, 'Scan a stock box, BIB file or BIB box label first'), res);
  res := kit_stock_place(ev, 'TSHIRT', 'BIB-2', who);
  out := out || pg_temp.chk('place: a location first refused',
    pg_temp.no(res, 'Scan a stock box, BIB file or BIB box label first'), res);
  res := kit_stock_place(ev, c2, 'BIB-2', who);
  out := out || pg_temp.chk('place: a stock box into a BIB box refused',
    pg_temp.no(res, c2 || ' goes to a location: scan a location label (TSHIRT, BIB…), not a BIB box'), res);
  res := kit_stock_place(ev, c2, 'NOWHERE-63', who);
  out := out || pg_temp.chk('place: an unknown location refused', pg_temp.no(res, 'Unknown location NOWHERE-63'), res);
  res := kit_location_rename(ev, 'TSHIRT', 'TEES', who);
  out := out || pg_temp.chk('rename: a location holding a box refused', pg_temp.no(res, 'Move what''s at TSHIRT first'), res);
  res := kit_location_rename(ev, 'KIT', 'KITS', who);
  out := out || pg_temp.chk('rename: a location holding a BIB box refused', pg_temp.no(res, 'Move what''s at KIT first'), res);

  -- -------------------------------------------------------------------------------------------- 7. Print
  perform kit_print_take(ev, 'T63', who);
  res := kit_print_send(ev, 'T63', 'bib_box', array['BIB-2', 'BIB-9'], who);
  out := out || pg_temp.chk('print: BIB box labels sent',
    (res->>'ok')::boolean and (select count(*) from kit_print_jobs where event_id = ev and station = 'T63' and kind = 'bib_box') = 2, res);
  res := kit_print_send(ev, 'T63', 'bib_box', array['BIB-0'], who);
  out := out || pg_temp.chk('print: BIB-0 refused', not (res->>'ok')::boolean, res);
  res := kit_print_send(ev, 'T63', 'stock_box', array[c1], who);
  out := out || pg_temp.chk('print: a stock box label by its new code', (res->>'ok')::boolean, res);
  res := kit_print_send(ev, 'T63', 'bib_folder', array[f1], who);
  out := out || pg_temp.chk('print: a BIB file label by its new code', (res->>'ok')::boolean, res);

  -- -------------------------------------------------------------------------------------------- 8. Desks and floor stock
  select string_agg(d, ', ') into bad from unnest(array['BG', 'CB', 'ZA', 'FA', 'KIT', 'BIB', 'T', 'ABCD']) d
  where (kit_setup_desks(ev, array[d], 3, who)->>'ok')::boolean;
  out := out || pg_temp.chk('desks: names that look like another label refused (BG CB ZA FA KIT BIB T ABCD)', bad is null, to_jsonb(bad));
  res := kit_setup_desks(ev, array['A', 'B'], 3, who);
  out := out || pg_temp.chk('desks: pigeonholes A-1..A-3, B-1..B-3',
    (res->>'ok')::boolean
    and (select array_agg(label order by station, label) from kit_pigeonholes where event_id = ev and retired_at is null)
        = array['A-1', 'A-2', 'A-3', 'B-1', 'B-2', 'B-3'], res);
  perform kit_seed_stock(ev);
  out := out || pg_temp.chk('floor stock: T- sizes, desk stacks A-0 / B-0, PACK',
    exists (select 1 from kit_stock where event_id = ev and code = 'A-0' and station = 'A')
    and exists (select 1 from kit_stock where event_id = ev and code = 'B-0')
    and exists (select 1 from kit_stock where event_id = ev and code = 'PACK')
    and exists (select 1 from kit_stock where event_id = ev and code = 'T-M' and size = 'M'), null);
  out := out || pg_temp.chk('floor stock: no TS- or BAG- code left anywhere',
    not exists (select 1 from kit_stock where code ~ '^(TS|BAG)-')
    and not exists (select 1 from kit_order_lines where bin_code ~ '^(TS|BAG)-')
    and not exists (select 1 from kit_bin_alerts where bin_code ~ '^(TS|BAG)-')
    and not exists (select 1 from kit_refills where floor_code ~ '^(TS|BAG)-'), null);
  out := out || pg_temp.chk('pigeonholes: no old A1 labels left',
    not exists (select 1 from kit_pigeonholes where label ~ '^[A-Z]\d+$'), null);

  -- -------------------------------------------------------------------------------------------- 9. Corporate
  delete from kit_tshirt_codes where event_id = ev and (size = 'M' or code like 'TEST0063%');
  perform kit_tshirt_code_learn(ev, 'M', 'TEST0063-M', who);
  perform kit_stock_place(ev, sbM, 'TSHIRT', who);
  res := kit_corp_order_create(ev, grp, who);
  o := (res->>'orderId')::uuid;
  out := out || pg_temp.chk('corporate: order made', (res->>'ok')::boolean, res);
  select id into t_ts from kit_tasks where order_id = o and kind = 'tshirt';
  select id into t_bib from kit_tasks where order_id = o and kind = 'bib';
  perform kit_picker_set_active(ev, pt, 'Test 0063 T', true, array['tshirt']);
  perform kit_picker_set_active(ev, pbib, 'Test 0063 Bib', true, array['bib']);
  perform kit_accept_task(t_ts, pt);
  perform kit_accept_task(t_bib, pbib);

  select coalesce(max(substring(code from '^CB-(\d+)$')::int), 0) into v_n from kit_boxes where code ~ '^CB-\d+$';
  res := kit_corp_box_new(t_ts, 'T63', pt);
  cb1 := res->'box'->>'code';
  out := out || pg_temp.chk('corporate: the box is CB-(highest + 1)', cb1 = 'CB-' || (v_n + 1), res);
  perform kit_corp_box_label(t_ts, cb1, pt);
  perform kit_corp_source(t_ts, sbM, pt);
  perform kit_corp_shirt(t_ts, 'TEST0063-M', pt);
  perform kit_corp_shirt(t_ts, 'TEST0063-M', pt);
  select coalesce(max(substring(code from '^MF-(\d+)$')::int), 0) into v_n from kit_manifests where code ~ '^MF-\d+$';
  res := kit_corp_box_close(t_ts, 'T63', pt);
  mf1 := (select m.code from kit_manifests m join kit_boxes b on b.id = m.box_id where b.code = cb1 and m.current);
  out := out || pg_temp.chk('corporate: the manifest is MF-(highest + 1)', mf1 = 'MF-' || (v_n + 1), res);

  res := kit_corp_sources(t_bib);
  out := out || pg_temp.chk('corporate: the BIB run names its file, box BIB-2 and location KIT',
    res->'bib'->0->>'folder' = f1 and res->'bib'->0->>'box' = 'BIB-2' and res->'bib'->0->>'location' = 'KIT', res);
  res := kit_corp_box_new(t_bib, 'T63', pbib);
  cb2 := res->'box'->>'code';
  perform kit_corp_box_label(t_bib, cb2, pbib);
  res := kit_corp_bib(t_bib, 'FA-99', b0::text, (b0 + 1)::text, 2, pbib);
  out := out || pg_temp.chk('corporate: an unknown file refused', pg_temp.no(res, 'Unknown BIB file FA-99'), res);
  res := kit_corp_bib(t_bib, f1, (b0 - 100)::text, b0::text, 2, pbib);
  out := out || pg_temp.chk('corporate: a BIB outside the file refused',
    pg_temp.no(res, 'BIB ' || (b0 - 100) || ' isn''t in file ' || f1), res);
  res := kit_corp_bib(t_bib, lower(f1), b0::text, (b0 + 1)::text, 2, pbib);
  out := out || pg_temp.chk('corporate: the run from the file taken', (res->>'ok')::boolean, res);

  -- -------------------------------------------------------------------------------------------- 10. Learn guards
  select string_agg(c, ', ') into bad from unnest(array['T-XS-1', 'FA-1', 'BIB-2', 'TSHIRT', 'SB-000001', 'A-0', 'O-0001']) c
  where (kit_tshirt_code_learn(ev, 'L', c, who)->>'ok')::boolean;
  out := out || pg_temp.chk('learn: our labels refused as a T-shirt code', bad is null, to_jsonb(bad));
  res := kit_tshirt_code_learn(ev, 'L', 'TEST0063-L', who);
  out := out || pg_temp.chk('learn: a product code still learned', (res->>'ok')::boolean, res);
  res := kit_hero_code_learn(ev, 'CB-1', who);
  out := out || pg_temp.chk('learn: a corporate box code refused as the SUPERHERO code', not (res->>'ok')::boolean, res);

  -- -------------------------------------------------------------------------------------------- 11. Kit boxes
  out := out || pg_temp.chk('kit boxes: kit_kit_build_finish takes its codes from kit_stock_box_next (KIT-n)',
    pg_get_functiondef('kit_kit_build_finish(uuid, integer, text)'::regprocedure) like '%kit_stock_box_next(b.event_id, ''kit'', null)%'
    and pg_get_functiondef('kit_kit_build_finish(uuid, integer, text)'::regprocedure) not like '%SB-%', null);

  -- -------------------------------------------------------------------------------------------- 12. Guard, rights
  out := out || pg_temp.chk('guard: kit_0063_clean names a stock box when one exists',
    kit_0063_clean() like '%stock box T-XS-1%', to_jsonb(kit_0063_clean()));
  select string_agg(p, ', ') into bad from unnest(array[
    'kit_0063_clean()', 'kit_code_kind(text)', 'kit_old_code(text)', 'kit_floor_tee(text)', 'kit_desk_stack(text)',
    'kit_stock_prefix(text, text)', 'kit_stock_box_next(uuid, text, text)', 'kit_bib_file_letter(text)',
    'kit_bib_file_prefix(text)', 'kit_bib_file_range(text, integer)', 'kit_location_rename(uuid, text, text, text)',
    'kit_zone_create(uuid, text, integer, text, text)']) p
  where has_function_privilege('anon', p, 'execute') or has_function_privilege('authenticated', p, 'execute');
  out := out || pg_temp.chk('rights: the new functions are service role only', bad is null, to_jsonb(bad));
  out := out || pg_temp.chk('rights: kit_bib_boxes closed to anon',
    not has_table_privilege('anon', 'kit_bib_boxes', 'select'), null);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed%', fails, out;
end $$;
