-- Test script for 0069_item_locations.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It checks: tgcg-2026 has the 7 T-shirt size locations (TSHIRT-XS … TSHIRT-XXXL); kit_item_location maps every item
-- (and SUPERHERO has no home); put away refuses a stock box or BIB box at any location but its own, keeps a refused box
-- where it was, and puts it away at its own; a missing home location says to add it; BIB files still go into BIB
-- boxes; the 13 fixed locations can't be renamed, other locations still can; tgcg-2026's files are series FA–FE, recorded in BIB-1 … BIB-5; other files are
-- refused with the range; a file kept in a box goes back into that box only (and makes no stray box); the series and
-- files per series can't drop below a file in a box; rights stay service role only.
-- Everything is rolled back: it RAISES AN ERROR ON PURPOSE and the error message is the report.
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

do $$
declare
  out text := '';
  ev uuid;
  res jsonb;
  fails int;
  sz text;
  at_m uuid;
  per int;
begin
  select id into ev from events where slug = 'tgcg-2026';
  if ev is null then raise exception 'TEST REPORT: cannot run, no tgcg-2026 event'; end if;

  -- 1. The locations.
  foreach sz in array array['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'] loop
    out := out || pg_temp.chk('tgcg-2026 has TSHIRT-' || sz,
      exists (select 1 from kit_locations where event_id = ev and code = 'TSHIRT-' || sz), null);
  end loop;
  out := out || pg_temp.chk('the old TSHIRT location is still there',
    exists (select 1 from kit_locations where event_id = ev and code = 'TSHIRT'), null);

  -- 2. The homes.
  out := out || pg_temp.chk('a T-shirt M goes to TSHIRT-M', kit_item_location('tshirt', 'M') = 'TSHIRT-M',
    to_jsonb(kit_item_location('tshirt', 'M')));
  out := out || pg_temp.chk('a T-shirt xxxl (any case) goes to TSHIRT-XXXL', kit_item_location('tshirt', 'xxxl') = 'TSHIRT-XXXL',
    to_jsonb(kit_item_location('tshirt', 'xxxl')));
  out := out || pg_temp.chk('bag, bottle, napkin, clip, kit go to their own',
    kit_item_location('bag', null) = 'BAG' and kit_item_location('bottle', null) = 'BOTTLE'
    and kit_item_location('napkin', null) = 'NAPKIN' and kit_item_location('clip', null) = 'CLIP'
    and kit_item_location('kit', null) = 'KIT', null);
  out := out || pg_temp.chk('SUPERHERO and unknown items have no home',
    kit_item_location('superhero', null) is null and kit_item_location('mug', null) is null, null);

  -- 3. Put away. Test boxes in the 9xx range, deleted with the rollback.
  insert into kit_stock_boxes (event_id, code, item, size, qty_in, qty_left, created_by)
  values (ev, 'T-M-901', 'tshirt', 'M', 10, 10, 'test0069'),
         (ev, 'BG-901', 'bag', null, 10, 10, 'test0069'),
         (ev, 'T-XXXL-901', 'tshirt', 'XXXL', 10, 10, 'test0069');

  res := kit_stock_place(ev, 'T-M-901', 'TSHIRT-S', 'test0069');
  out := out || pg_temp.chk('T-M-901 at TSHIRT-S is refused, naming its home',
    not (res->>'ok')::boolean and res->>'message' = 'T-M-901 goes to TSHIRT-M, not TSHIRT-S' and res->>'home' = 'TSHIRT-M', res);
  out := out || pg_temp.chk('and is not put away',
    (select location_id is null from kit_stock_boxes where event_id = ev and code = 'T-M-901'), null);
  res := kit_stock_place(ev, 'T-M-901', 'TSHIRT', 'test0069');
  out := out || pg_temp.chk('T-M-901 at the old TSHIRT is refused', not (res->>'ok')::boolean, res);
  res := kit_stock_place(ev, 'T-M-901', 'BAG', 'test0069');
  out := out || pg_temp.chk('T-M-901 at BAG is refused', not (res->>'ok')::boolean, res);
  res := kit_stock_place(ev, 'T-M-901', 'tshirt-m', 'test0069');
  out := out || pg_temp.chk('T-M-901 at TSHIRT-M (typed in lower case) is put away',
    (res->>'ok')::boolean and res->>'result' = 'put_away'
    and (select l.code = 'TSHIRT-M' from kit_stock_boxes b join kit_locations l on l.id = b.location_id
         where b.event_id = ev and b.code = 'T-M-901'), res);
  select location_id into at_m from kit_stock_boxes where event_id = ev and code = 'T-M-901';
  res := kit_stock_place(ev, 'T-M-901', 'TSHIRT-L', 'test0069');
  out := out || pg_temp.chk('a move to TSHIRT-L is refused and the box stays at TSHIRT-M',
    not (res->>'ok')::boolean and (select location_id = at_m from kit_stock_boxes where event_id = ev and code = 'T-M-901'), res);
  res := kit_stock_place(ev, 'T-M-901', 'TSHIRT-M', 'test0069');
  out := out || pg_temp.chk('TSHIRT-M again is "already at"', (res->>'ok')::boolean and res->>'result' = 'same', res);

  res := kit_stock_place(ev, 'BG-901', 'TSHIRT-M', 'test0069');
  out := out || pg_temp.chk('a bag box at TSHIRT-M is refused',
    not (res->>'ok')::boolean and res->>'message' = 'BG-901 goes to BAG, not TSHIRT-M', res);
  res := kit_stock_place(ev, 'BG-901', 'BAG', 'test0069');
  out := out || pg_temp.chk('a bag box at BAG is put away', (res->>'ok')::boolean, res);

  res := kit_stock_place(ev, 'BIB-901', 'KIT', 'test0069');
  out := out || pg_temp.chk('a BIB box at KIT is refused, and no BIB box row is made',
    not (res->>'ok')::boolean and res->>'message' = 'BIB-901 goes to BIB, not KIT'
    and not exists (select 1 from kit_bib_boxes where event_id = ev and code = 'BIB-901'), res);
  res := kit_stock_place(ev, 'BIB-901', 'BIB', 'test0069');
  out := out || pg_temp.chk('a BIB box at BIB is put away', (res->>'ok')::boolean, res);

  res := kit_stock_place(ev, 'FA-1', 'TSHIRT-M', 'test0069');
  out := out || pg_temp.chk('a BIB file still goes into a BIB box only',
    not (res->>'ok')::boolean and res->>'message' like 'FA-1 goes into a BIB box%', res);

  res := kit_stock_place(ev, 'T-M-901', 'NOWHERE-9', 'test0069');
  out := out || pg_temp.chk('an unknown location is still "Unknown location"',
    not (res->>'ok')::boolean and res->>'message' = 'Unknown location NOWHERE-9', res);

  delete from kit_locations where event_id = ev and code = 'TSHIRT-XXXL';
  res := kit_stock_place(ev, 'T-XXXL-901', 'TSHIRT-M', 'test0069');
  out := out || pg_temp.chk('a missing home says to add it',
    not (res->>'ok')::boolean and res->>'message' = 'T-XXXL-901 goes to TSHIRT-XXXL: add that location first (Inventory → Storage)', res);

  -- 4. Renames.
  res := kit_location_rename(ev, 'TSHIRT-M', 'TSHIRT-MED', 'test0069');
  out := out || pg_temp.chk('TSHIRT-M can''t be renamed', not (res->>'ok')::boolean
    and exists (select 1 from kit_locations where event_id = ev and code = 'TSHIRT-M'), res);
  res := kit_location_rename(ev, 'BIB', 'BIBS', 'test0069');
  out := out || pg_temp.chk('BIB can''t be renamed', not (res->>'ok')::boolean, res);
  res := kit_location_rename(ev, 'NAPKIN', 'NAPKINS', 'test0069');
  out := out || pg_temp.chk('NAPKIN can''t be renamed', not (res->>'ok')::boolean, res);
  insert into kit_locations (event_id, code, name, created_by) values (ev, 'TABLE-T9', 'TABLE-T9', 'test0069');
  res := kit_location_rename(ev, 'TABLE-T9', 'TABLE-T8', 'test0069');
  out := out || pg_temp.chk('another location can still be renamed', (res->>'ok')::boolean, res);
  res := kit_location_rename(ev, 'TSHIRT', 'TSHIRT-OLD', 'test0069');
  out := out || pg_temp.chk('the old TSHIRT can be renamed (it has no rule)', (res->>'ok')::boolean, res);

  -- 5. BIB files and boxes: tgcg-2026 has series FA–FE, recorded in BIB-1 … BIB-5.
  per := kit_files_per_series(ev);
  out := out || pg_temp.chk('tgcg-2026 has 5 series', kit_file_series(ev) = 5, to_jsonb(kit_file_series(ev)));
  out := out || pg_temp.chk('the range reads FA-1 to FE-' || per, kit_file_range(ev) = 'FA-1 to FE-' || per, to_jsonb(kit_file_range(ev)));
  out := out || pg_temp.chk('FE-1 and FA-' || per || ' are files; FF-1 and FA-' || (per + 1) || ' are not',
    kit_bib_file_ok(ev, 'FE-1') and kit_bib_file_ok(ev, 'fa-' || per) and not kit_bib_file_ok(ev, 'FF-1')
    and not kit_bib_file_ok(ev, 'FA-' || (per + 1)), null);
  out := out || pg_temp.chk('BIB-1 to BIB-5 exist',
    (select count(*) from kit_bib_boxes where event_id = ev and code in ('BIB-1', 'BIB-2', 'BIB-3', 'BIB-4', 'BIB-5')) = 5, null);
  out := out || pg_temp.chk('all ' || (5 * per) || ' files are recorded, each in its series'' box',
    (select count(*) from kit_bib_folders where event_id = ev and put_away_by = '0069') = 5 * per
    and (select bib_box from kit_bib_folders where event_id = ev and code = 'FA-1') = 'BIB-1'
    and (select bib_box from kit_bib_folders where event_id = ev and code = 'FE-' || per) = 'BIB-5'
    and not exists (select 1 from kit_bib_folders where event_id = ev and put_away_by = '0069'
                    and bib_box <> 'BIB-' || (ascii(substring(code from 2 for 1)) - 64)), null);

  res := kit_bib_file_fill(ev, 'FF-1', '42001', '42002', null, 'test0069');
  out := out || pg_temp.chk('Fill a file refuses FF-1, naming the range',
    not (res->>'ok')::boolean and res->>'message' = 'FF-1 isn''t a file of this event: files are FA-1 to FE-' || per, res);
  res := kit_stock_place(ev, 'FF-1', 'BIB-1', 'test0069');
  out := out || pg_temp.chk('Put away refuses FF-1, naming the range',
    not (res->>'ok')::boolean and res->>'message' = 'FF-1 isn''t a BIB file of this event: files are FA-1 to FE-' || per, res);
  res := kit_stock_place(ev, 'FA-1', 'BIB-1', 'test0069');
  out := out || pg_temp.chk('an empty file still has to be filled first',
    not (res->>'ok')::boolean and res->>'message' like 'Fill FA-1 first%', res);

  insert into kit_bib_file_fills (event_id, code, race, first_bib, last_bib, count, filled_by)
  values (ev, 'FA-2', '42', 42001, 42010, 10, 'test0069');
  res := kit_stock_place(ev, 'FA-2', 'BIB-2', 'test0069');
  out := out || pg_temp.chk('the box scan after a fill refuses another box',
    not (res->>'ok')::boolean and res->>'home' = 'BIB-1'
    and res->>'message' = 'FA-2 belongs in BIB-1, not BIB-2: put it back in BIB-1'
    and (select bib_box from kit_bib_folders where event_id = ev and code = 'FA-2') = 'BIB-1', res);
  res := kit_stock_place(ev, 'FA-2', 'BIB-77', 'test0069');
  out := out || pg_temp.chk('and makes no stray BIB box row',
    not (res->>'ok')::boolean and not exists (select 1 from kit_bib_boxes where event_id = ev and code = 'BIB-77'), res);
  res := kit_stock_place(ev, 'FA-2', 'BIB-1', 'test0069');
  out := out || pg_temp.chk('its own box confirms it ("already in BIB-1")',
    (res->>'ok')::boolean and res->>'result' = 'same' and res->>'message' = 'FA-2 is already in BIB-1', res);

  res := kit_file_series_save(ev, 4, 'test0069');
  out := out || pg_temp.chk('series can''t drop below files in a box', not (res->>'ok')::boolean and kit_file_series(ev) = 5, res);
  res := kit_files_per_series_save(ev, per - 1, 'test0069');
  out := out || pg_temp.chk('files per series can''t drop below files in a box',
    not (res->>'ok')::boolean and kit_files_per_series(ev) = per, res);
  res := kit_file_series_save(ev, 6, 'test0069');
  out := out || pg_temp.chk('series can grow (FF-1 is then a file)',
    (res->>'ok')::boolean and kit_file_series(ev) = 6 and kit_bib_file_ok(ev, 'FF-1'), res);
  res := kit_file_series_save(ev, 27, 'test0069');
  out := out || pg_temp.chk('series stays 1 to 26', not (res->>'ok')::boolean, res);

  -- 6. Rights.
  out := out || pg_temp.chk('rights: kit_item_location and kit_location_fixed are service role only',
    not has_function_privilege('anon', 'kit_item_location(text, text)', 'execute')
    and not has_function_privilege('authenticated', 'kit_item_location(text, text)', 'execute')
    and not has_function_privilege('anon', 'kit_location_fixed(text)', 'execute')
    and not has_function_privilege('anon', 'kit_file_series_save(uuid, integer, text)', 'execute')
    and not has_function_privilege('authenticated', 'kit_bib_file_ok(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'kit_file_range(uuid)', 'execute')
    and has_function_privilege('service_role', 'kit_item_location(text, text)', 'execute'), null);
  out := out || pg_temp.chk('rights: kit_stock_place and kit_location_rename stay service role only',
    not has_function_privilege('anon', 'kit_stock_place(uuid, text, text, text)', 'execute')
    and not has_function_privilege('authenticated', 'kit_stock_place(uuid, text, text, text)', 'execute')
    and not has_function_privilege('anon', 'kit_location_rename(uuid, text, text, text)', 'execute')
    and has_function_privilege('service_role', 'kit_stock_place(uuid, text, text, text)', 'execute'), null);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed%', fails, out;
end $$;
