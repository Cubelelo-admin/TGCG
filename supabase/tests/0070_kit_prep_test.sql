-- Test script for 0070_kit_prep.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It checks: tgcg-2026 has KIT-PREP; kit_box_location sends a Retail bag, bottle, napkin or clip box to KIT-PREP and a
-- Corporate one to BAG / BOTTLE / NAPKIN / CLIP, while T-shirt and kit boxes keep their 0069 homes; put away refuses a
-- Retail part box anywhere but KIT-PREP (naming it) and a Corporate one at KIT-PREP; a box switched between Retail and
-- Corporate after put away is moved to its new home by the same scan, and refused back at the old one; KIT-PREP can't
-- be renamed; rights stay service role only.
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
  p text;
begin
  select id into ev from events where slug = 'tgcg-2026';
  if ev is null then raise exception 'TEST REPORT: cannot run, no tgcg-2026 event'; end if;

  -- 1. The location.
  out := out || pg_temp.chk('tgcg-2026 has KIT-PREP',
    exists (select 1 from kit_locations where event_id = ev and code = 'KIT-PREP'), null);
  out := out || pg_temp.chk('KIT-PREP is a fixed location', kit_location_fixed('kit-prep'), null);
  out := out || pg_temp.chk('the 0069 fixed locations still are',
    kit_location_fixed('TSHIRT-M') and kit_location_fixed('BAG') and kit_location_fixed('BIB') and kit_location_fixed('KIT'), null);

  -- 2. The homes.
  foreach p in array array['bag', 'bottle', 'napkin', 'clip'] loop
    out := out || pg_temp.chk('a Retail ' || p || ' box goes to KIT-PREP', kit_box_location(p, null, true) = 'KIT-PREP',
      to_jsonb(kit_box_location(p, null, true)));
    out := out || pg_temp.chk('a Corporate ' || p || ' box goes to ' || upper(p), kit_box_location(p, null, false) = upper(p),
      to_jsonb(kit_box_location(p, null, false)));
  end loop;
  out := out || pg_temp.chk('Retail and Corporate T-shirt M boxes both go to TSHIRT-M',
    kit_box_location('tshirt', 'M', true) = 'TSHIRT-M' and kit_box_location('tshirt', 'M', false) = 'TSHIRT-M', null);
  out := out || pg_temp.chk('a kit box goes to KIT', kit_box_location('kit', null, true) = 'KIT', null);
  out := out || pg_temp.chk('a null Retail flag counts as Corporate', kit_box_location('bag', null, null) = 'BAG', null);
  out := out || pg_temp.chk('SUPERHERO still has no home', kit_box_location('superhero', null, true) is null, null);

  -- 3. Put away. Test boxes in the 9xx range, deleted with the rollback.
  insert into kit_stock_boxes (event_id, code, item, size, qty_in, qty_left, for_expo, created_by)
  values (ev, 'BG-951', 'bag', null, 10, 10, true, 'test0070'),
         (ev, 'WB-951', 'bottle', null, 10, 10, false, 'test0070'),
         (ev, 'T-M-951', 'tshirt', 'M', 10, 10, true, 'test0070');

  res := kit_stock_place(ev, 'BG-951', 'BAG', 'test0070');
  out := out || pg_temp.chk('a Retail bag box at BAG is refused, naming KIT-PREP',
    not (res->>'ok')::boolean and res->>'message' = 'BG-951 goes to KIT-PREP, not BAG' and res->>'home' = 'KIT-PREP', res);
  res := kit_stock_place(ev, 'BG-951', 'KIT', 'test0070');
  out := out || pg_temp.chk('and at KIT (finished kits) too', not (res->>'ok')::boolean and res->>'home' = 'KIT-PREP', res);
  out := out || pg_temp.chk('and is not put away',
    (select location_id is null from kit_stock_boxes where event_id = ev and code = 'BG-951'), null);
  res := kit_stock_place(ev, 'BG-951', 'kit-prep', 'test0070');
  out := out || pg_temp.chk('a Retail bag box at KIT-PREP (typed in lower case) is put away',
    (res->>'ok')::boolean and res->>'result' = 'put_away'
    and (select l.code = 'KIT-PREP' from kit_stock_boxes b join kit_locations l on l.id = b.location_id
         where b.event_id = ev and b.code = 'BG-951'), res);

  res := kit_stock_place(ev, 'WB-951', 'KIT-PREP', 'test0070');
  out := out || pg_temp.chk('a Corporate bottle box at KIT-PREP is refused, naming BOTTLE',
    not (res->>'ok')::boolean and res->>'message' = 'WB-951 goes to BOTTLE, not KIT-PREP', res);
  res := kit_stock_place(ev, 'WB-951', 'BOTTLE', 'test0070');
  out := out || pg_temp.chk('a Corporate bottle box at BOTTLE is put away', (res->>'ok')::boolean, res);

  res := kit_stock_place(ev, 'T-M-951', 'KIT-PREP', 'test0070');
  out := out || pg_temp.chk('a Retail T-shirt box at KIT-PREP is refused (T-shirts aren''t kit parts)',
    not (res->>'ok')::boolean and res->>'home' = 'TSHIRT-M', res);
  res := kit_stock_place(ev, 'T-M-951', 'TSHIRT-M', 'test0070');
  out := out || pg_temp.chk('a Retail T-shirt box at TSHIRT-M is put away', (res->>'ok')::boolean, res);

  -- 4. Switched after put away: the box now belongs elsewhere; the same scan moves it there.
  res := kit_stock_box_retail(ev, 'BG-951', false, 'test0070');
  out := out || pg_temp.chk('BG-951 (unopened) switches to Corporate', (res->>'ok')::boolean, res);
  res := kit_stock_place(ev, 'BG-951', 'KIT-PREP', 'test0070');
  out := out || pg_temp.chk('Corporate BG-951 at KIT-PREP is refused now, naming BAG',
    not (res->>'ok')::boolean and res->>'home' = 'BAG', res);
  res := kit_stock_place(ev, 'BG-951', 'BAG', 'test0070');
  out := out || pg_temp.chk('and moves to BAG',
    (res->>'ok')::boolean and res->>'result' = 'moved' and res->>'message' = 'BG-951 moved from KIT-PREP to BAG', res);
  res := kit_stock_box_retail(ev, 'WB-951', true, 'test0070');
  out := out || pg_temp.chk('WB-951 switches to Retail', (res->>'ok')::boolean, res);
  res := kit_stock_place(ev, 'WB-951', 'KIT-PREP', 'test0070');
  out := out || pg_temp.chk('and moves from BOTTLE to KIT-PREP',
    (res->>'ok')::boolean and res->>'message' = 'WB-951 moved from BOTTLE to KIT-PREP', res);

  -- 5. Rename.
  res := kit_location_rename(ev, 'KIT-PREP', 'KITTING', 'test0070');
  out := out || pg_temp.chk('KIT-PREP can''t be renamed', not (res->>'ok')::boolean, res);

  -- 6. Rights.
  out := out || pg_temp.chk('anon can''t run kit_box_location',
    not has_function_privilege('anon', 'kit_box_location(text, text, boolean)', 'execute'), null);
  out := out || pg_temp.chk('authenticated can''t run kit_stock_place',
    not has_function_privilege('authenticated', 'kit_stock_place(uuid, text, text, text)', 'execute'), null);
  out := out || pg_temp.chk('service_role can run both',
    has_function_privilege('service_role', 'kit_box_location(text, text, boolean)', 'execute')
    and has_function_privilege('service_role', 'kit_stock_place(uuid, text, text, text)', 'execute'), null);

  fails := (length(out) - length(replace(out, 'FAIL ', ''))) / 5;
  raise exception 'TEST REPORT: % failed%', fails, out;
end $$;
