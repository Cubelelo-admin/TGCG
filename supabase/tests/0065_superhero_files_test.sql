-- Test script for 0065_superhero_files.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it checks series BIB files, Fill a file and SUPERHERO BIBs
-- in files (plan: docs/superhero-files-plan.md):
--   - file codes FA-1…: shape, files per series (saved, locked once a file is filled);
--   - Fill a file: first and last BIB (paid, one race, in order, at most 100 numbers, no BIB in two files), a typed
--     SUPERHERO count, filling again; the file list and the BIBs not in a file yet;
--   - put away: a file is filled first;
--   - a runner's file from the fills; NO-FILE; a fill points waiting lines at its file; a BIB not in a file picked
--     without a file;
--   - SUPERHERO: order lines in SUPERHERO files, dispatch to BIB pickers, the picker's scans, the desk without them,
--     the numbers, corporate SUPERHERO BIBs, the support desk's edit;
--   - removed: KID- stacks, SUPERHERO boxes, refills, Inbound rows; the 0065 guard; print; rights.
-- Test rows are made by actor test0065. Everything is rolled back. Real fills, active pickers and the learned
-- SUPERHERO code are set aside inside the test, so the checks don't depend on them.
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

create or replace function pg_temp.kid(p_ev uuid, p_cat uuid, p_name text, p_channel text default 'expo',
                                       p_group text default null, p_remark text default null)
returns uuid language sql as $$
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name, special_remark)
  values (p_ev, p_cat, 'paid', 0, p_name, 'manual', 'S', true, true, p_channel, p_group, p_group, p_remark)
  returning id
$$;

create or replace function pg_temp.adult(p_ev uuid, p_cat uuid, p_name text, p_bib int, p_bib_tick boolean,
                                         p_tee boolean, p_bag boolean, p_channel text default 'expo',
                                         p_group text default null)
returns uuid language sql as $$
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, bib_number, kit_bib, kit_tshirt, kit_bag,
                             kit_channel, kit_group, poc_name)
  values (p_ev, p_cat, 'paid', 0, p_name, 'manual', 'M', true, true, p_bib::text, p_bib_tick, p_tee, p_bag,
          p_channel, p_group, p_group)
  returning id
$$;

do $$
declare
  ev uuid;
  cat uuid;
  kidcat uuid;
  who text := 'test0065';
  hero text := 'TEST0065-HERO';
  pt text := 'test0065-t@test.local';
  pbib text := 'test0065-bib@test.local';
  pbib2 text := 'test0065-bib2@test.local';
  ptc text;
  ptb text;
  grp text := 'Test 0065 Co';
  res jsonb;
  bad text;
  n int;
  i int;
  out text := '';
  fails int;
  -- BIBs
  sz int;
  v_prefix text;
  v_digits int;
  v_base int;
  v_top int;
  f_lo int;
  v_race text;
  other_bib text;
  other_race text;
  n_kids int;
  u1 int;
  -- runners
  ra uuid; rb uuid; rc uuid; rd uuid; re uuid; rg uuid; rf uuid;
  k1 uuid; k2 uuid; k4 uuid;
  a2 uuid; a3 uuid;
  -- orders, tasks
  desk text;
  hole1 text; hole2 text; holeB1 text; holeB2 text;
  o1 uuid; o2 uuid; o3 uuid; oc uuid; oB1 uuid; oB2 uuid;
  t1 uuid; t2 uuid; tc uuid; tb uuid; tB1 uuid; tB2 uuid;
  s0 int; op0 int;
  v_txt text;
  cb text;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id, bib_prefix into cat, v_prefix from ticket_categories
  where event_id = ev and bib_prefix is not null and not hidden_from_picker and bib_fixed_label is null
  order by sort_order, id limit 1;
  select id into kidcat from ticket_categories where event_id = ev and bib_fixed_label = 'SUPERHERO' limit 1;
  if cat is null or kidcat is null then raise exception 'TEST REPORT: cannot run, no race or SUPERHERO category'; end if;
  sz := kit_bib_folder_size(ev);
  v_race := kit_bib_race_name(v_prefix);

  -- Real state that would steer the checks, set aside inside the test.
  delete from kit_bib_file_fills where event_id = ev;
  update kit_inv_items set code = null where event_id = ev and item = 'superhero';
  update kit_pickers set active = false where event_id = ev;

  -- Two blocks of the folder size in the race with no BIB in use, from the top of its range down.
  v_digits := 5 - length(v_prefix);
  v_base := (v_prefix || repeat('0', v_digits))::int;
  v_top := v_base + (10 ^ v_digits)::int - 1;
  for i in reverse ((v_top - v_base) / sz - 1) .. 0 loop
    f_lo := v_base + i * sz + 1;
    exit when f_lo + 2 * sz - 1 <= v_top
      and not exists (select 1 from registrations where event_id = ev
                      and bib_number in (select g::text from generate_series(f_lo, f_lo + 2 * sz - 1) g));
    f_lo := null;
  end loop;
  if f_lo is null then raise exception 'TEST REPORT: cannot run, no free BIB block'; end if;
  ra := pg_temp.adult(ev, cat, 'Test 0065 A', f_lo + 2, true, true, true);
  rb := pg_temp.adult(ev, cat, 'Test 0065 B', f_lo + 5, true, true, true);
  rc := pg_temp.adult(ev, cat, 'Test 0065 C', f_lo + 7, true, true, true);
  rd := pg_temp.adult(ev, cat, 'Test 0065 Far', f_lo + 2 + sz, true, true, true);
  -- A paid BIB of another race, when the event has one.
  select r.bib_number, kit_bib_race(ev, r.bib_number) into other_bib, other_race
  from registrations r
  where r.event_id = ev and r.payment_status = 'paid' and r.bib_number ~ '^\d{1,9}$'
    and kit_bib_race(ev, r.bib_number) is distinct from v_prefix
  order by r.bib_number limit 1;

  -- -------------------------------------------------------------------------------------------- 1. Codes
  out := out || pg_temp.chk('shapes: FA-1, ff-10, FZ-3 are BIB files; FA-0, F7-1, FM, FA are not',
    kit_code_kind('FA-1') = 'bib_file' and kit_code_kind(' ff-10 ') = 'bib_file' and kit_code_kind('FZ-3') = 'bib_file'
    and kit_code_kind('FA-0') is null and kit_code_kind('F7-1') is null and kit_code_kind('FM') is null
    and kit_code_kind('FA') is null and kit_code_kind('T-XS-1') = 'stock_box' and kit_code_kind('A-1') = 'pigeonhole'
    and kit_code_kind('BIB-2') = 'bib_box' and kit_desk_name_bad('FF'), null);
  res := kit_files_per_series_save(ev, 12, who);
  out := out || pg_temp.chk('files per series: 12 saved', pg_temp.yes(res, 'Files per series: 12')
    and kit_files_per_series(ev) = 12, res);
  out := out || pg_temp.chk('files per series: 0 and 100 refused',
    pg_temp.no(kit_files_per_series_save(ev, 0, who), 'Files per series: 1 to 99')
    and pg_temp.no(kit_files_per_series_save(ev, 100, who), 'Files per series: 1 to 99'), null);
  perform kit_files_per_series_save(ev, 10, who);
  out := out || pg_temp.chk('files: FA-10 is a file, FA-11 isn''t at 10 per series',
    kit_bib_file_ok(ev, 'FA-10') and not kit_bib_file_ok(ev, 'FA-11') and not kit_bib_file_ok(ev, 'T-M'), null);

  -- -------------------------------------------------------------------------------------------- 2. Fill refusals
  res := kit_bib_file_fill(ev, 'T-M-1', null, null, null, who);
  out := out || pg_temp.chk('fill: not a file refused', pg_temp.no(res, 'Scan a BIB file label (FA-1, FB-3…)'), res);
  res := kit_bib_file_fill(ev, 'FA-11', null, null, null, who);
  out := out || pg_temp.chk('fill: a file past the series refused',
    pg_temp.no(res, 'FA-11 isn''t a file: files go up to FA-10 (10 per series)'), res);
  res := kit_bib_file_fill(ev, 'FA-1', null, null, null, who);
  out := out || pg_temp.chk('fill: nothing scanned refused',
    pg_temp.no(res, 'Scan the first and the last BIB (or the SUPERHERO QR)'), res);
  res := kit_bib_file_fill(ev, 'FA-1', (f_lo + 2)::text, null, null, who);
  out := out || pg_temp.chk('fill: one BIB refused', pg_temp.no(res, 'Scan the first and the last BIB'), res);
  res := kit_bib_file_fill(ev, 'FA-1', (f_lo + 2)::text, (f_lo + 7)::text, 5, who);
  out := out || pg_temp.chk('fill: BIBs and a count refused',
    pg_temp.no(res, 'Scan BIBs or type a SUPERHERO count, not both'), res);
  res := kit_bib_file_fill(ev, 'FA-1', 'ABC', (f_lo + 7)::text, null, who);
  out := out || pg_temp.chk('fill: not a number refused', pg_temp.no(res, 'That isn''t a BIB number: ABC'), res);
  res := kit_bib_file_fill(ev, 'FA-1', (f_lo + 1)::text, (f_lo + 7)::text, null, who);
  out := out || pg_temp.chk('fill: a number no paid runner has refused',
    pg_temp.no(res, 'BIB ' || (f_lo + 1) || ' isn''t a paid BIB'), res);
  if other_bib is not null then
    res := kit_bib_file_fill(ev, 'FA-1', (f_lo + 2)::text, other_bib, null, who);
    out := out || pg_temp.chk('fill: two races refused',
      pg_temp.no(res, 'BIB ' || (f_lo + 2) || ' is ' || v_race || ' and BIB ' || other_bib || ' is '
        || kit_bib_race_name(other_race) || ': a file holds one race'), res);
  end if;
  res := kit_bib_file_fill(ev, 'FA-1', (f_lo + 7)::text, (f_lo + 2)::text, null, who);
  out := out || pg_temp.chk('fill: the last before the first refused',
    pg_temp.no(res, 'The last BIB comes before the first: scan the first BIB, then the last'), res);
  res := kit_bib_file_fill(ev, 'FA-1', (f_lo + 2)::text, (f_lo + 2 + sz)::text, null, who);
  out := out || pg_temp.chk('fill: a span over the folder size refused',
    pg_temp.no(res, (f_lo + 2) || '–' || (f_lo + 2 + sz) || ' is ' || (sz + 1) || ' numbers: a file holds at most ' || sz), res);
  res := kit_bib_file_fill(ev, 'FZ-9', null, null, 0, who);
  out := out || pg_temp.chk('fill SUPERHERO: 0 refused', pg_temp.no(res, 'A file holds 1 to ' || sz || ' SUPERHERO BIBs'), res);
  res := kit_bib_file_fill(ev, 'FZ-9', null, null, sz + 1, who);
  out := out || pg_temp.chk('fill SUPERHERO: more than the folder size refused',
    pg_temp.no(res, 'A file holds 1 to ' || sz || ' SUPERHERO BIBs'), res);
  out := out || pg_temp.chk('fill: nothing saved by the refusals',
    not exists (select 1 from kit_bib_file_fills where event_id = ev), null);
  res := kit_stock_place(ev, 'FA-1', 'BIB-61', who);
  out := out || pg_temp.chk('place: an unfilled file refused',
    pg_temp.no(res, 'Fill FA-1 first: scan its first and last BIB'), res);

  -- -------------------------------------------------------------------------------------------- 3. Fills
  res := kit_bib_file_fill(ev, 'fa-1', (f_lo + 2)::text, (f_lo + 7)::text, null, who);
  out := out || pg_temp.chk('fill: FA-1 holds the paid BIBs of the race between first and last',
    pg_temp.yes(res, 'FA-1 filled: ' || (f_lo + 2) || '–' || (f_lo + 7) || ' · 3 BIBs')
    and exists (select 1 from kit_bib_file_fills where event_id = ev and code = 'FA-1' and race = v_prefix
                and first_bib = f_lo + 2 and last_bib = f_lo + 7 and count = 3 and filled_by = who)
    and exists (select 1 from kit_log where event_id = ev and box_code = 'FA-1' and action = 'file-fill'
                and detail = v_race || ' ' || (f_lo + 2) || '–' || (f_lo + 7) || ' · 3 BIBs'), res);
  res := kit_files_per_series_save(ev, 12, who);
  out := out || pg_temp.chk('files per series: locked once a file is filled',
    pg_temp.no(res, 'Files are filled: the files per series can''t change now'), res);
  res := kit_bib_file_fill(ev, 'FA-2', (f_lo + 5)::text, (f_lo + 7)::text, null, who);
  out := out || pg_temp.chk('fill: a BIB already in another file refused',
    pg_temp.no(res, 'BIB ' || (f_lo + 5) || ' is already in FA-1'), res);
  update registrations set bib_number = (f_lo + 8)::text where id = rc;
  res := kit_bib_file_fill(ev, 'FA-1', (f_lo + 2)::text, (f_lo + 8)::text, null, who);
  out := out || pg_temp.chk('fill: filling again replaces the file and is logged',
    pg_temp.yes(res, 'FA-1 filled again: ' || (f_lo + 2) || '–' || (f_lo + 8) || ' · 3 BIBs')
    and (select count(*) from kit_bib_file_fills where event_id = ev and code = 'FA-1') = 1
    and (select last_bib from kit_bib_file_fills where event_id = ev and code = 'FA-1') = f_lo + 8
    and exists (select 1 from kit_log where event_id = ev and box_code = 'FA-1' and action = 'file-fill'
                and detail = 'again: ' || v_race || ' ' || (f_lo + 2) || '–' || (f_lo + 8) || ' · 3 BIBs'), res);

  -- SUPERHERO: the common SUPERHERO QR scanned as the first BIB asks for the count.
  -- FZ-9 gets one more than it already gives out (none, unless real orders name it), FZ-10 five.
  res := kit_bib_file_fill(ev, 'FZ-9', hero, null, null, who);
  out := out || pg_temp.chk('fill SUPERHERO: the SUPERHERO QR before the code is learned is not a BIB',
    pg_temp.no(res, 'That isn''t a BIB number: ' || hero), res);
  perform kit_hero_code_learn(ev, hero, who);
  res := kit_bib_file_fill(ev, 'FZ-9', lower(hero), null, null, who);
  out := out || pg_temp.chk('fill SUPERHERO: the SUPERHERO QR asks for the count',
    pg_temp.no(res, 'SUPERHERO BIBs: type how many went into FZ-9') and res->>'result' = 'hero-count', res);
  res := kit_bib_file_fill(ev, 'FZ-9', hero, '42001', 3, who);
  out := out || pg_temp.chk('fill SUPERHERO: the SUPERHERO QR with a last BIB refused',
    pg_temp.no(res, 'SUPERHERO BIBs need no last BIB: type how many went into FZ-9'), res);
  u1 := kit_hero_used(ev, 'FZ-9');
  res := kit_bib_file_fill(ev, 'FZ-9', hero, null, u1 + 1, who);
  out := out || pg_temp.chk('fill SUPERHERO: a typed count saved',
    pg_temp.yes(res, 'FZ-9 filled: ' || (u1 + 1) || ' SUPERHERO BIB' || case when u1 = 0 then '' else 's' end)
    and exists (select 1 from kit_bib_file_fills where event_id = ev and code = 'FZ-9' and race = 'SUPERHERO'
                and first_bib is null and count = u1 + 1)
    and exists (select 1 from kit_log where event_id = ev and box_code = 'FZ-9' and action = 'file-fill'
                and detail = 'SUPERHERO · ' || (u1 + 1)), res);
  res := kit_bib_file_fill(ev, 'FZ-10', null, null, 5, who);
  out := out || pg_temp.chk('fill SUPERHERO: a count alone works too (FZ-10 with 5)', pg_temp.yes(res, 'FZ-10 filled: 5 SUPERHERO BIBs'), res);

  out := out || pg_temp.chk('list: the filled files, in series order, with their race and count',
    (select array_agg(code) from kit_bib_folder_list(ev)) = array['FA-1', 'FZ-9', 'FZ-10']
    and (select bibs = 3 and categories = array[v_race] from kit_bib_folder_list(ev) where code = 'FA-1')
    and (select bibs = 5 and categories = array['SUPERHERO'] from kit_bib_folder_list(ev) where code = 'FZ-10'),
    (select jsonb_agg(to_jsonb(f)) from kit_bib_folder_list(ev) f));
  select count(*) into n_kids from registrations where event_id = ev and payment_status = 'paid' and bib_number = 'SUPERHERO';

  -- -------------------------------------------------------------------------------------------- 4. Put away, bins
  res := kit_stock_place(ev, 'FA-1', 'BIB-61', who);
  out := out || pg_temp.chk('place: a filled file goes into its BIB box', (res->>'ok')::boolean and res->>'result' = 'put_away', res);
  res := kit_stock_place(ev, 'FZ-9', 'BIB-61', who);
  out := out || pg_temp.chk('place: a SUPERHERO file too', (res->>'ok')::boolean, res);
  out := out || pg_temp.chk('bins: a runner''s file is the file holding their BIB; none = NO-FILE',
    kit_bib_bin(ra) = 'FA-1' and kit_bib_bin(rc) = 'FA-1' and kit_bib_bin(rd) = 'NO-FILE', null);

  -- -------------------------------------------------------------------------------------------- 5. SUPERHERO orders
  k1 := pg_temp.kid(ev, kidcat, 'Test 0065 K1');
  k2 := pg_temp.kid(ev, kidcat, 'Test 0065 K2');
  k4 := pg_temp.kid(ev, kidcat, 'Test 0065 K4', 'expo', null, 'test0065 remark');
  out := out || pg_temp.chk('setup: the test children have BIB SUPERHERO',
    (select bool_and(bib_number = 'SUPERHERO') from registrations where id in (k1, k2, k4)), null);
  select count(*) into n_kids from registrations where event_id = ev and payment_status = 'paid' and bib_number = 'SUPERHERO';
  out := out || pg_temp.chk('not in a file: SUPERHERO = paid children − filled; the race row counts its unfiled BIBs',
    (select u.n from kit_bib_unfiled(ev) u where u.race = 'SUPERHERO') = greatest(n_kids - (u1 + 1 + 5), 0)
    and (select u.n from kit_bib_unfiled(ev) u where u.race = v_race)
        = (select count(*) from registrations r where r.event_id = ev and r.payment_status = 'paid'
           and kit_bib_race(ev, r.bib_number) = v_prefix and kit_bib_bin(r.id) = 'NO-FILE'),
    (select jsonb_agg(to_jsonb(u)) from kit_bib_unfiled(ev) u));

  select station into desk from kit_pigeonholes
  where event_id = ev and retired_at is null and status = 'free'
  group by station having count(*) >= 6 order by station limit 1;
  if desk is null then
    perform kit_setup_desks(ev, array['A'], 8, who);
    desk := 'A';
  end if;
  perform kit_seed_stock(ev);
  update kit_stock set count = 50 where event_id = ev and code = kit_desk_stack(desk);
  a2 := pg_temp.adult(ev, cat, 'Test 0065 Bag', f_lo + 20, false, false, true);
  a3 := pg_temp.adult(ev, cat, 'Test 0065 Bag 2', f_lo + 21, false, false, true);

  s0 := (kit_expo_stock(ev, 'superhero', null)->>'floor')::int;
  op0 := (kit_expo_stock(ev, 'superhero', null)->>'open')::int;
  v_txt := kit_hero_file(ev);
  out := out || pg_temp.chk('orders: the SUPERHERO file with BIBs left is FZ-9', v_txt = 'FZ-9', to_jsonb(v_txt));
  res := kit_create_order(ev, array[k1], desk, who);
  o1 := (res->>'orderId')::uuid;
  hole1 := res->>'crate';
  select id into t1 from kit_tasks where order_id = o1 and kind = 'superhero';
  out := out || pg_temp.chk('orders: a child''s order has one SUPERHERO line in FZ-9 and one SUPERHERO task',
    (res->>'ok')::boolean
    and (select count(*) from kit_order_lines where order_id = o1 and kind = 'superhero' and bin_code = 'FZ-9'
         and status = 'pending' and registration_id = k1) = 1
    and (select count(*) from kit_tasks where order_id = o1) = 1 and t1 is not null, res);
  out := out || pg_temp.chk('orders: heroes_by_runner is 0 and the order is not ready',
    (select (heroes_by_runner->>k1::text)::int = 0 and status = 'picking' from kit_orders where id = o1), null);
  res := kit_create_order(ev, array[k2, a2], desk, who);
  o2 := (res->>'orderId')::uuid;
  hole2 := res->>'crate';
  select id into t2 from kit_tasks where order_id = o2 and kind = 'superhero';
  out := out || pg_temp.chk('orders: FZ-9 has run out, so the next child''s line names FZ-10',
    (select bin_code from kit_order_lines where order_id = o2 and kind = 'superhero') = 'FZ-10', res);
  out := out || pg_temp.chk('numbers: open SUPERHERO BIBs +2, on hand unchanged',
    (kit_expo_stock(ev, 'superhero', null)->>'open')::int = op0 + 2
    and (kit_expo_stock(ev, 'superhero', null)->>'floor')::int = s0, kit_expo_stock(ev, 'superhero', null));

  -- Dispatch
  perform kit_picker_set_active(ev, pt, 'Test 0065 T', true, array['tshirt']);
  out := out || pg_temp.chk('dispatch: not offered to a T-shirt picker', (select status from kit_tasks where id = t1) = 'queued', null);
  perform kit_picker_set_active(ev, pbib, 'Test 0065 Bib', true, array['bib']);
  out := out || pg_temp.chk('dispatch: offered to a BIB picker',
    (select status = 'offered' and picker_id = (select id from kit_pickers where event_id = ev and email = pbib)
     from kit_tasks where id = t1), null);
  perform kit_accept_task(t1, pbib);

  -- Scans (the code is set aside again for the first check)
  update kit_inv_items set code = null where event_id = ev and item = 'superhero';
  res := kit_expo_scan(t1, hero, pbib);
  out := out || pg_temp.chk('scan: the SUPERHERO code not learned refused',
    pg_temp.no(res, 'The SUPERHERO BIB code isn''t learned: an admin learns it on Inventory → Items'), res);
  perform kit_hero_code_learn(ev, hero, who);
  res := kit_expo_scan(t1, hero, pbib);
  out := out || pg_temp.chk('scan: the SUPERHERO BIB before the file refused',
    pg_temp.no(res, 'Scan file FZ-9 first') and res->>'result' = 'bin-first', res);
  res := kit_expo_scan(t1, 'FA-1', pbib);
  out := out || pg_temp.chk('scan: a file of race BIBs refused',
    pg_temp.no(res, 'Wrong file: FA-1') and res->>'result' = 'wrong-file', res);
  res := kit_expo_scan(t1, 'fz-10', pbib);
  out := out || pg_temp.chk('scan: another SUPERHERO file accepted; the line moves to it',
    pg_temp.yes(res, 'File FZ-10 open')
    and (select bin_code = 'FZ-10' and opened_at is not null from kit_order_lines where order_id = o1 and kind = 'superhero'), res);
  res := kit_expo_scan(t1, 'NOT-A-HERO', pbib);
  out := out || pg_temp.chk('scan: a wrong code refused', pg_temp.no(res, 'That isn''t the SUPERHERO BIB') and res->>'result' = 'wrong-hero', res);
  res := kit_expo_scan(t1, lower(hero), pbib);
  out := out || pg_temp.chk('scan: the SUPERHERO code picks one',
    pg_temp.yes(res, 'SUPERHERO BIB 1 of 1 picked') and res->>'result' = 'hero'
    and (select picked_at is not null from kit_order_lines where order_id = o1 and kind = 'superhero'), res);
  res := kit_expo_scan(t1, hero, pbib);
  out := out || pg_temp.chk('scan: one more refused', pg_temp.no(res, 'All SUPERHERO BIBs are picked'), res);
  res := kit_expo_scan(t1, hole1, pbib);
  out := out || pg_temp.chk('scan: the pigeonhole finishes the task; the order is ready',
    (res->>'ok')::boolean and res->>'result' = 'done'
    and (select status from kit_tasks where id = t1) = 'done' and (select status from kit_orders where id = o1) = 'ready', res);

  -- Handover
  res := kit_expo_handover(ev, hole1, '', 0, '', 0, (select registration_code from registrations where id = k1), who);
  out := out || pg_temp.chk('handover: a child''s order: pigeonhole and the runner''s QR, no SUPERHERO step',
    (res->>'ok')::boolean and (select status from kit_orders where id = o1) = 'fulfilled', res);
  out := out || pg_temp.chk('dispatch: the next SUPERHERO task goes to the free BIB picker',
    (select status from kit_tasks where id = t2) = 'offered', null);
  perform kit_accept_task(t2, pbib);
  perform kit_expo_scan(t2, 'FZ-10', pbib);
  perform kit_expo_scan(t2, hero, pbib);
  perform kit_expo_scan(t2, hole2, pbib);
  res := kit_expo_handover(ev, hole2, '', 0, '', 0, (select registration_code from registrations where id = a2), who);
  out := out || pg_temp.chk('handover: a kit is still scanned (A-0 refused when missing)',
    pg_temp.no(res, 'Scan the bag box ' || kit_desk_stack(desk)), res);
  res := kit_expo_handover(ev, hole2, kit_desk_stack(desk), 1, hero, 7, (select registration_code from registrations where id = a2), who);
  out := out || pg_temp.chk('handover: kit + child, the SUPERHERO inputs ignored; the kit stack drops by 1',
    (res->>'ok')::boolean and (select status from kit_orders where id = o2) = 'fulfilled'
    and (select count from kit_stock where event_id = ev and code = kit_desk_stack(desk)) = 49
    and not exists (select 1 from kit_order_lines where order_id = o2 and bin_code like 'KID-%'), res);
  out := out || pg_temp.chk('numbers: on hand −2 after two picks, open back where it was, no boxes',
    (kit_expo_stock(ev, 'superhero', null)->>'floor')::int = s0 - 2
    and (kit_expo_stock(ev, 'superhero', null)->>'open')::int = op0
    and (kit_expo_stock(ev, 'superhero', null)->>'boxes')::int = 0, kit_expo_stock(ev, 'superhero', null));
  out := out || pg_temp.chk('numbers: kit_support_stock gives the same SUPERHERO numbers',
    kit_support_stock(ev)->'superhero' = kit_expo_stock(ev, 'superhero', null), kit_support_stock(ev));

  -- -------------------------------------------------------------------------------------------- 6. BIBs not in a file
  -- The first BIB picker pauses; the second takes these tasks, one at a time (both are queued in the same instant).
  perform kit_picker_set_active(ev, pbib, 'Test 0065 Bib', false);
  re := pg_temp.adult(ev, cat, 'Test 0065 E', f_lo + 30, true, false, false);
  rg := pg_temp.adult(ev, cat, 'Test 0065 G', f_lo + 31, true, false, false);
  res := kit_create_order(ev, array[re], desk, who);
  oB1 := (res->>'orderId')::uuid; holeB1 := res->>'crate';
  select id into tB1 from kit_tasks where order_id = oB1 and kind = 'bib';
  perform kit_picker_set_active(ev, pbib2, 'Test 0065 Bib 2', true, array['bib']);
  res := kit_create_order(ev, array[rg], desk, who);
  oB2 := (res->>'orderId')::uuid; holeB2 := res->>'crate';
  select id into tB2 from kit_tasks where order_id = oB2 and kind = 'bib';
  out := out || pg_temp.chk('no file: a BIB in no file is on the line as NO-FILE',
    (select bin_code from kit_order_lines where order_id = oB1 and kind = 'bib') = 'NO-FILE'
    and (select bin_code from kit_order_lines where order_id = oB2 and kind = 'bib') = 'NO-FILE', null);
  res := kit_bib_file_fill(ev, 'FB-1', (f_lo + 31)::text, (f_lo + 31)::text, null, who);
  out := out || pg_temp.chk('no file: a fill points the waiting line at its file',
    pg_temp.yes(res, 'FB-1 filled: ' || (f_lo + 31) || '–' || (f_lo + 31) || ' · 1 BIB')
    and (select bin_code from kit_order_lines where order_id = oB2 and kind = 'bib') = 'FB-1'
    and (select bin_code from kit_order_lines where order_id = oB1 and kind = 'bib') = 'NO-FILE', res);
  perform kit_accept_task(tB1, pbib2);
  res := kit_expo_scan(tB1, (f_lo + 30)::text, pbib2);
  out := out || pg_temp.chk('no file: the picker scans the BIB itself, no file first',
    pg_temp.yes(res, 'BIB ' || (f_lo + 30) || ' picked'), res);
  res := kit_expo_scan(tB1, holeB1, pbib2);
  out := out || pg_temp.chk('no file: the task finishes', (res->>'ok')::boolean and res->>'result' = 'done', res);
  perform kit_accept_task(tB2, pbib2);
  res := kit_expo_scan(tB2, (f_lo + 31)::text, pbib2);
  out := out || pg_temp.chk('no file: a filed BIB still needs its file first',
    pg_temp.no(res, 'Scan the bin label first'), res);
  res := kit_expo_scan(tB2, 'FB-1', pbib2);
  out := out || pg_temp.chk('no file: its file opens', (res->>'ok')::boolean and res->>'result' = 'opened', res);
  res := kit_expo_scan(tB2, (f_lo + 31)::text, pbib2);
  out := out || pg_temp.chk('no file: then the BIB', pg_temp.yes(res, 'BIB ' || (f_lo + 31) || ' picked'), res);
  perform kit_expo_scan(tB2, holeB2, pbib2);

  -- -------------------------------------------------------------------------------------------- 7. Removed, guard
  out := out || pg_temp.chk('removed: no KID- stack left, kit_seed_stock makes none',
    not exists (select 1 from kit_stock where kind = 'superhero' or code like 'KID-%'), null);
  res := kit_hero_stack_save(ev, 20, who);
  out := out || pg_temp.chk('removed: the SUPERHERO stack size refused',
    pg_temp.no(res, 'SUPERHERO stacks are gone: SUPERHERO BIBs are in files'), res);
  res := kit_stock_box_create(ev, 'superhero', null, 10, 1, false, who);
  out := out || pg_temp.chk('removed: SUPERHERO stock boxes refused',
    pg_temp.no(res, 'SUPERHERO BIBs go in files: use Fill a file'), res);
  res := kit_inbound_list(ev, jsonb_build_array(jsonb_build_object('item', 'SUPERHERO BIB', 'qty', 10, 'boxes', 1)), true, who);
  out := out || pg_temp.chk('removed: SUPERHERO on an Inbound list refused',
    pg_temp.no(res, 'Row 1: SUPERHERO BIBs go in files: use Fill a file'), res);
  out := out || pg_temp.chk('removed: no SUPERHERO row in the Retail need',
    not exists (select 1 from kit_retail_need(ev) where item = 'superhero'), null);
  out := out || pg_temp.chk('guard: kit_0065_clean is null now (every put-away file is filled)', kit_0065_clean() is null,
    to_jsonb(kit_0065_clean()));
  insert into kit_stock_boxes (event_id, code, item, qty_in, qty_left, created_by, location_id)
  values (ev, 'SH-65', 'superhero', 5, 5, who, (select id from kit_locations where event_id = ev order by code limit 1));
  res := kit_refill_box(ev, 'SH-65', kit_desk_stack(desk), 1, who);
  out := out || pg_temp.chk('removed: a SUPERHERO box doesn''t refill the floor',
    pg_temp.no(res, 'SH-65 holds SUPERHERO BIBs: only T-shirt and kit boxes refill the floor'), res);
  insert into kit_bib_boxes (event_id, code) values (ev, 'BIB-65') on conflict do nothing;
  insert into kit_bib_folders (event_id, code, bib_box, put_away_by) values (ev, 'FA-5', 'BIB-65', who);
  out := out || pg_temp.chk('guard: kit_0065_clean names a SUPERHERO stock box and an unfilled put-away file',
    kit_0065_clean() like '%SH-65%' and kit_0065_clean() like '%FA-5%', to_jsonb(kit_0065_clean()));
  delete from kit_stock_boxes where event_id = ev and code = 'SH-65';
  delete from kit_bib_folders where event_id = ev and code = 'FA-5';

  -- -------------------------------------------------------------------------------------------- 8. Corporate
  perform pg_temp.kid(ev, kidcat, 'Test 0065 KC1', 'corporate', grp);
  perform pg_temp.kid(ev, kidcat, 'Test 0065 KC2', 'corporate', grp);
  rf := pg_temp.adult(ev, cat, 'Test 0065 F', f_lo + 40, true, false, false, 'corporate', grp);
  perform kit_picker_set_active(ev, pbib, 'Test 0065 Bib', true, array['bib']);
  res := kit_corp_order_create(ev, grp, who);
  oc := (res->>'orderId')::uuid;
  select id into tc from kit_tasks where order_id = oc and kind = 'superhero';
  select id into tb from kit_tasks where order_id = oc and kind = 'bib';
  out := out || pg_temp.chk('corporate: the order has a SUPERHERO task for 2 and a BIB task',
    (res->>'ok')::boolean and tc is not null and tb is not null and kit_corp_due(oc, 'superhero', null) = 2, res);
  -- Two free BIB pickers, two tasks: whoever was offered each one takes it.
  select p.email into ptc from kit_tasks k join kit_pickers p on p.id = k.picker_id where k.id = tc;
  select p.email into ptb from kit_tasks k join kit_pickers p on p.id = k.picker_id where k.id = tb;
  out := out || pg_temp.chk('corporate: both tasks offered to the BIB pickers',
    ptc is not null and ptb is not null and ptc <> ptb, jsonb_build_array(ptc, ptb));
  perform kit_accept_task(tc, ptc);
  perform kit_accept_task(tb, ptb);
  res := kit_corp_sources(tc);
  out := out || pg_temp.chk('corporate: the sources list the SUPERHERO files with what is left',
    exists (select 1 from jsonb_array_elements(res->'files') e where e->>'code' = 'FZ-10' and (e->>'left')::int = 3)
    and exists (select 1 from jsonb_array_elements(res->'files') e where e->>'code' = 'FZ-9' and e->>'box' = 'BIB-61')
    and not exists (select 1 from jsonb_array_elements(res->'files') e where e->>'code' = 'FA-1'), res);
  perform kit_print_take(ev, 'T65', who);
  res := kit_corp_box_new(tc, 'T65', ptc);
  cb := res->'box'->>'code';
  perform kit_corp_box_label(tc, cb, ptc);
  res := kit_corp_hero(tc, 'FA-1', hero, ptc);
  out := out || pg_temp.chk('corporate: a file of race BIBs refused',
    pg_temp.no(res, 'FA-1 isn''t a SUPERHERO file: scan the one you take from'), res);
  res := kit_corp_hero(tc, 'FZ-10', 'NOT-A-HERO', ptc);
  out := out || pg_temp.chk('corporate: a wrong code refused', pg_temp.no(res, 'That isn''t the SUPERHERO BIB'), res);
  res := kit_corp_hero(tc, 'fz-10', hero, ptc);
  out := out || pg_temp.chk('corporate: one SUPERHERO BIB from FZ-10 packed',
    pg_temp.yes(res, 'SUPERHERO BIB from FZ-10: 1 of 2 packed')
    and exists (select 1 from kit_box_lines l join kit_boxes b on b.id = l.box_id
                where b.order_id = oc and l.how = 'file' and l.folder = 'FZ-10' and l.qty = 1 and l.item = 'superhero'), res);
  res := kit_corp_hero(tc, 'FZ-10', hero, ptc);
  out := out || pg_temp.chk('corporate: the second', pg_temp.yes(res, 'SUPERHERO BIB from FZ-10: 2 of 2 packed'), res);
  res := kit_corp_hero(tc, 'FZ-10', hero, ptc);
  out := out || pg_temp.chk('corporate: a third refused', pg_temp.no(res, 'No more SUPERHERO BIBs are due'), res);
  out := out || pg_temp.chk('corporate: the file counts what was packed from it', kit_hero_used(ev, 'FZ-10') = 4,
    to_jsonb(kit_hero_used(ev, 'FZ-10')));
  res := kit_corp_undo(tc, ptc);
  out := out || pg_temp.chk('corporate: Undo takes the last one back to its file',
    pg_temp.yes(res, 'Undone: 1 × SUPERHERO BIB back to FZ-10') and kit_corp_packed(oc, 'superhero', null) = 1, res);

  res := kit_corp_sources(tb);
  out := out || pg_temp.chk('corporate: a BIB run not in a file shows NO-FILE',
    res->'bib'->0->>'folder' = 'NO-FILE' and (res->'bib'->0->>'from')::int = f_lo + 40, res);
  res := kit_corp_box_new(tb, 'T65', ptb);
  perform kit_corp_box_label(tb, res->'box'->>'code', ptb);
  res := kit_corp_bib(tb, 'NO-FILE', (f_lo + 40)::text, (f_lo + 40)::text, null, ptb);
  out := out || pg_temp.chk('corporate: BIBs not in a file can''t be packed',
    pg_temp.no(res, 'These BIBs aren''t in a file yet: fill their file first'), res);
  perform kit_bib_file_fill(ev, 'FB-2', (f_lo + 40)::text, (f_lo + 40)::text, null, who);
  res := kit_corp_bib(tb, 'FA-1', (f_lo + 40)::text, (f_lo + 40)::text, null, ptb);
  out := out || pg_temp.chk('corporate: a BIB outside the file refused',
    pg_temp.no(res, 'BIB ' || (f_lo + 40) || ' isn''t in file FA-1'), res);
  res := kit_corp_bib(tb, 'FB-2', (f_lo + 40)::text, (f_lo + 40)::text, null, ptb);
  out := out || pg_temp.chk('corporate: once filled, the run from its file',
    (res->>'ok')::boolean and res->>'result' = 'count' and kit_corp_sources(tb)->'bib'->0->>'folder' = 'FB-2', res);

  -- -------------------------------------------------------------------------------------------- 9. Order edit
  res := kit_create_order(ev, array[k4, a3], desk, who);
  o3 := (res->>'orderId')::uuid;
  out := out || pg_temp.chk('edit: the order with a remark has a special task',
    (res->>'ok')::boolean and exists (select 1 from kit_tasks where order_id = o3 and kind = 'special'), res);
  res := kit_order_edit(o3, jsonb_build_object(k4::text, jsonb_build_object('bib', 0, 'bags', 0, 'superhero', 0)), who, true);
  out := out || pg_temp.chk('edit: SUPERHERO 1 → 0 cancels the line and its task',
    (res->>'ok')::boolean
    and not exists (select 1 from kit_order_lines where order_id = o3 and kind = 'superhero' and status <> 'cancelled')
    and (select status from kit_tasks where order_id = o3 and kind = 'superhero') = 'cancelled', res);
  v_txt := kit_hero_file(ev);
  res := kit_order_edit(o3, jsonb_build_object(k4::text, jsonb_build_object('bib', 0, 'bags', 0, 'superhero', 1)), who, true);
  out := out || pg_temp.chk('edit: SUPERHERO 0 → 1 adds a done line from the file with BIBs left',
    (res->>'ok')::boolean
    and exists (select 1 from kit_order_lines where order_id = o3 and kind = 'superhero' and status = 'done'
                and picked_at is not null and bin_code = v_txt), res);

  -- -------------------------------------------------------------------------------------------- 10. Print, rights
  res := kit_print_send(ev, 'T65', 'bib_folder', array['FA-1', 'FA-10', 'FC-4'], who);
  out := out || pg_temp.chk('print: blank file labels up to the files per series', (res->>'ok')::boolean, res);
  res := kit_print_send(ev, 'T65', 'bib_folder', array['FA-11'], who);
  out := out || pg_temp.chk('print: past the series refused', pg_temp.no(res, 'Unknown BIB file FA-11'), res);
  select string_agg(p, ', ') into bad from unnest(array[
    'kit_0065_clean()', 'kit_bib_file_fill(uuid, text, text, text, integer, text)', 'kit_bib_file_ok(uuid, text)',
    'kit_files_per_series(uuid)', 'kit_files_per_series_save(uuid, integer, text)', 'kit_bib_race(uuid, text)',
    'kit_bib_race_name(text)', 'kit_bib_unfiled(uuid)', 'kit_hero_used(uuid, text)', 'kit_hero_file(uuid)',
    'kit_hero_on_hand(uuid)', 'kit_expo_hero_scan(uuid, text, text)', 'kit_corp_hero(uuid, text, text, text)']) p
  where has_function_privilege('anon', p, 'execute') or has_function_privilege('authenticated', p, 'execute');
  out := out || pg_temp.chk('rights: the new functions are service role only', bad is null, to_jsonb(bad));
  out := out || pg_temp.chk('rights: kit_bib_file_fills closed to anon',
    not has_table_privilege('anon', 'kit_bib_file_fills', 'select'), null);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed%', fails, out;
end $$;
