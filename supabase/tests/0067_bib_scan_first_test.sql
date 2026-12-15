-- Test script for 0067_bib_scan_first.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it checks that a BIB picker scans the BIB straight
-- away: a BIB of the task is picked without its file scanned first; a stray scan reads "Wrong BIB"; scanning the
-- file is still accepted; the task finishes at the pigeonhole. Then a child's SUPERHERO BIB: the SUPERHERO QR picks
-- it without the file, and the line keeps its file. Rights stay service role only.
-- Test rows are made by actor test0067. Real fills, active pickers and the learned SUPERHERO code are set aside
-- inside the test. Everything is rolled back: it RAISES AN ERROR ON PURPOSE and the error message is the report.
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

create or replace function pg_temp.adult(p_ev uuid, p_cat uuid, p_name text, p_bib int)
returns uuid language sql as $$
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, bib_number, kit_bib, kit_tshirt, kit_bag,
                             kit_channel)
  values (p_ev, p_cat, 'paid', 0, p_name, 'manual', 'M', true, true, p_bib::text, true, false, false, 'expo')
  returning id
$$;

do $$
declare
  ev uuid;
  cat uuid;
  kidcat uuid;
  who text := 'test0067';
  hero text := 'TEST0067-HERO';
  pbib text := 'test0067-bib@test.local';
  res jsonb;
  bad text;
  i int;
  out text := '';
  fails int;
  sz int;
  v_prefix text;
  v_digits int;
  v_base int;
  v_top int;
  f_lo int;
  u1 int;
  ra uuid; rb uuid; k1 uuid;
  desk text;
  hole1 text; hole2 text;
  o1 uuid; o2 uuid;
  t1 uuid; t2 uuid;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id, bib_prefix into cat, v_prefix from ticket_categories
  where event_id = ev and bib_prefix is not null and not hidden_from_picker and bib_fixed_label is null
  order by sort_order, id limit 1;
  select id into kidcat from ticket_categories where event_id = ev and bib_fixed_label = 'SUPERHERO' limit 1;
  if cat is null or kidcat is null then raise exception 'TEST REPORT: cannot run, no race or SUPERHERO category'; end if;
  sz := kit_bib_folder_size(ev);

  delete from kit_bib_file_fills where event_id = ev;
  update kit_inv_items set code = null where event_id = ev and item = 'superhero';
  update kit_pickers set active = false where event_id = ev;

  -- A block of the folder size in the race with no BIB in use, from the top of its range down.
  v_digits := 5 - length(v_prefix);
  v_base := (v_prefix || repeat('0', v_digits))::int;
  v_top := v_base + (10 ^ v_digits)::int - 1;
  for i in reverse ((v_top - v_base) / sz - 1) .. 0 loop
    f_lo := v_base + i * sz + 1;
    exit when f_lo + sz - 1 <= v_top
      and not exists (select 1 from registrations where event_id = ev
                      and bib_number in (select g::text from generate_series(f_lo, f_lo + sz - 1) g));
    f_lo := null;
  end loop;
  if f_lo is null then raise exception 'TEST REPORT: cannot run, no free BIB block'; end if;
  ra := pg_temp.adult(ev, cat, 'Test 0067 A', f_lo + 2);
  rb := pg_temp.adult(ev, cat, 'Test 0067 B', f_lo + 5);
  res := kit_bib_file_fill(ev, 'FA-1', (f_lo + 2)::text, (f_lo + 5)::text, null, who);
  out := out || pg_temp.chk('setup: FA-1 filled', (res->>'ok')::boolean, res);
  perform kit_stock_place(ev, 'FA-1', 'BIB-61', who);
  perform kit_hero_code_learn(ev, hero, who);
  u1 := kit_hero_used(ev, 'FZ-9');
  res := kit_bib_file_fill(ev, 'FZ-9', null, null, u1 + 3, who);
  out := out || pg_temp.chk('setup: FZ-9 filled with SUPERHERO BIBs', (res->>'ok')::boolean, res);
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel)
  values (ev, kidcat, 'paid', 0, 'Test 0067 K1', 'manual', 'S', true, true, 'expo')
  returning id into k1;

  select station into desk from kit_pigeonholes
  where event_id = ev and retired_at is null and status = 'free'
  group by station having count(*) >= 4 order by station limit 1;
  if desk is null then
    perform kit_setup_desks(ev, array['A'], 8, who);
    desk := 'A';
  end if;
  perform kit_seed_stock(ev);

  res := kit_create_order(ev, array[ra, rb], desk, who);
  o1 := (res->>'orderId')::uuid; hole1 := res->>'crate';
  select id into t1 from kit_tasks where order_id = o1 and kind = 'bib';
  res := kit_create_order(ev, array[k1], desk, who);
  o2 := (res->>'orderId')::uuid; hole2 := res->>'crate';
  select id into t2 from kit_tasks where order_id = o2 and kind = 'superhero';
  out := out || pg_temp.chk('setup: a BIB task with 2 lines in FA-1 and a SUPERHERO task in FZ-9',
    t1 is not null and t2 is not null
    and (select count(*) from kit_order_lines where task_id = t1 and bin_code = 'FA-1' and opened_at is null) = 2
    and (select bin_code from kit_order_lines where task_id = t2) = 'FZ-9', res);

  perform kit_picker_set_active(ev, pbib, 'Test 0067 Bib', true, array['bib']);
  perform kit_accept_task(t1, pbib);
  out := out || pg_temp.chk('setup: the BIB picker has the BIB task', (select status from kit_tasks where id = t1) = 'accepted', null);

  -- BIB task: no file first
  res := kit_expo_scan(t1, (f_lo + 2)::text, pbib);
  out := out || pg_temp.chk('bib: the BIB is picked without its file scanned first',
    pg_temp.yes(res, 'BIB ' || (f_lo + 2) || ' picked') and res->>'result' = 'bib'
    and (select picked_at is not null and opened_at is not null from kit_order_lines where task_id = t1 and registration_id = ra), res);
  res := kit_expo_scan(t1, (f_lo + 2)::text, pbib);
  out := out || pg_temp.chk('bib: the same BIB again: already picked', pg_temp.no(res, 'BIB ' || (f_lo + 2) || ' is already picked'), res);
  res := kit_expo_scan(t1, '987654321', pbib);
  out := out || pg_temp.chk('bib: a stray number reads Wrong BIB',
    pg_temp.no(res, 'Wrong BIB: 987654321') and res->>'result' = 'wrong-bib', res);
  res := kit_expo_scan(t1, 'T-M-1', pbib);
  out := out || pg_temp.chk('bib: a stock box label still reads Wrong bin', res->>'result' = 'wrong-bin', res);
  res := kit_expo_scan(t1, 'fa-1', pbib);
  out := out || pg_temp.chk('bib: scanning the file is still accepted',
    pg_temp.yes(res, 'File FA-1 found') and res->>'result' = 'opened', res);
  res := kit_expo_scan(t1, hole1, pbib);
  out := out || pg_temp.chk('bib: the pigeonhole before every BIB refused', res->>'result' = 'not-all-picked', res);
  res := kit_expo_scan(t1, (f_lo + 5)::text, pbib);
  out := out || pg_temp.chk('bib: the second BIB picked', pg_temp.yes(res, 'BIB ' || (f_lo + 5) || ' picked'), res);
  res := kit_expo_scan(t1, hole1, pbib);
  out := out || pg_temp.chk('bib: the pigeonhole finishes the task',
    (res->>'ok')::boolean and res->>'result' = 'done' and (select status from kit_tasks where id = t1) = 'done', res);

  -- SUPERHERO task: no file first
  if (select status from kit_tasks where id = t2) = 'offered' then perform kit_accept_task(t2, pbib); end if;
  out := out || pg_temp.chk('hero: the BIB picker has the SUPERHERO task', (select status from kit_tasks where id = t2) = 'accepted', null);
  res := kit_expo_scan(t2, lower(hero), pbib);
  out := out || pg_temp.chk('hero: the SUPERHERO QR picks without the file; the line keeps FZ-9',
    pg_temp.yes(res, 'SUPERHERO BIB 1 of 1 picked')
    and (select picked_at is not null and bin_code = 'FZ-9' from kit_order_lines where task_id = t2), res);
  res := kit_expo_scan(t2, hero, pbib);
  out := out || pg_temp.chk('hero: one more refused', pg_temp.no(res, 'All SUPERHERO BIBs are picked'), res);
  res := kit_expo_scan(t2, hole2, pbib);
  out := out || pg_temp.chk('hero: the pigeonhole finishes the task', (res->>'ok')::boolean and res->>'result' = 'done', res);

  -- Rights
  select string_agg(p, ', ') into bad from unnest(array[
    'kit_task_scan(uuid, text, text)', 'kit_expo_hero_scan(uuid, text, text)']) p
  where has_function_privilege('anon', p, 'execute') or has_function_privilege('authenticated', p, 'execute');
  out := out || pg_temp.chk('rights: the scan functions stay service role only', bad is null, to_jsonb(bad));

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed%', fails, out;
end $$;
