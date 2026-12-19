-- Test script for 0087_bib_file_extras.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It makes its own test event (two BIB files, three runners, an open expo order with a waiting BIB line) and checks:
-- a BIB outside every run reads NO-FILE and counts as unfiled; kit_bib_file_extra_add puts it in a file (kit_bib_bin,
-- the waiting line's bin and kit_bib_unfiled follow, kit_log has 'file-extra'); an extra wins over a run; a file that
-- isn't filled, a SUPERHERO file and a non-number are refused; kit_bib_file_extra_remove takes it out again (and the
-- line follows back); a file's fill deleted takes its extras with it. Everything is rolled back:
-- it RAISES AN ERROR ON PURPOSE and the error message is the report.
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
  cat uuid;
  r_in uuid;      -- 60005, inside FA-1's run
  r_out uuid;     -- 40901, outside every run
  ord uuid;
  line uuid;
  res jsonb;
  n int;
  fails int;
begin
  insert into events (slug, name, event_date, code_prefix)
  values ('test-0087-' || substr(md5(random()::text), 1, 8), 'Test 0087', current_date, 'T87')
  returning id into ev;
  insert into ticket_categories (event_id, "group", name, price_inr, bib_prefix)
  values (ev, 'non_competitive', 'Test 6K', 0, '6') returning id into cat;
  insert into registrations (event_id, ticket_category_id, amount_inr, full_name, payment_status, bib_number)
  values (ev, cat, 0, 'In Run', 'paid', '60005') returning id into r_in;
  insert into registrations (event_id, ticket_category_id, amount_inr, full_name, payment_status, bib_number)
  values (ev, cat, 0, 'Spare Runner', 'paid', '40901') returning id into r_out;
  insert into kit_bib_file_fills (event_id, code, race, first_bib, last_bib, count, filled_by)
  values (ev, 'FA-1', '6', 60001, 60010, 1, 'test'), (ev, 'FA-2', '6', 60011, 60020, 0, 'test'),
         (ev, 'FA-3', 'SUPERHERO', null, null, 3, 'test');
  insert into kit_orders (event_id, code, station, kind, status)
  values (ev, 'O-T87', 'A', 'expo', 'picking') returning id into ord;
  insert into kit_order_lines (order_id, registration_id, kind, bin_code, status)
  values (ord, r_out, 'bib', kit_bib_bin(r_out), 'pending') returning id into line;

  out := out || pg_temp.chk('before: 60005 in FA-1, 40901 NO-FILE',
    kit_bib_bin(r_in) = 'FA-1' and kit_bib_bin(r_out) = 'NO-FILE',
    jsonb_build_object('in', kit_bib_bin(r_in), 'out', kit_bib_bin(r_out)));
  select coalesce(sum(u.n), 0) into n from kit_bib_unfiled(ev) u where u.race <> 'SUPERHERO';
  out := out || pg_temp.chk('before: 1 numbered BIB unfiled', n = 1, to_jsonb(n));

  res := kit_bib_file_extra_add(ev, ' fa-2 ', '40901', 'test');
  out := out || pg_temp.chk('add 40901 to FA-2: ok, 1 waiting line moved',
    (res->>'ok')::boolean and (res->>'linesMoved')::int = 1 and res->>'runner' = 'Spare Runner', res);
  out := out || pg_temp.chk('after add: 40901 in FA-2', kit_bib_bin(r_out) = 'FA-2', to_jsonb(kit_bib_bin(r_out)));
  out := out || pg_temp.chk('after add: the waiting line reads FA-2',
    (select bin_code from kit_order_lines where id = line) = 'FA-2',
    to_jsonb((select bin_code from kit_order_lines where id = line)));
  select coalesce(sum(u.n), 0) into n from kit_bib_unfiled(ev) u where u.race <> 'SUPERHERO';
  out := out || pg_temp.chk('after add: nothing numbered unfiled', n = 0, to_jsonb(n));
  out := out || pg_temp.chk('after add: kit_log has file-extra for FA-2',
    exists (select 1 from kit_log where event_id = ev and action = 'file-extra' and box_code = 'FA-2'
            and detail like 'BIB 40901 (Spare Runner) put in FA-2 outside its run 60011–60020%'));

  res := kit_bib_file_extra_add(ev, 'FA-2', '60005', 'test');
  out := out || pg_temp.chk('an extra wins over a run: 60005 in FA-2', (res->>'ok')::boolean and kit_bib_bin(r_in) = 'FA-2',
    jsonb_build_object('res', res, 'bin', kit_bib_bin(r_in)));

  res := kit_bib_file_extra_add(ev, 'FA-9', '40902', 'test');
  out := out || pg_temp.chk('refused: FA-9 is not filled', not (res->>'ok')::boolean, res);
  res := kit_bib_file_extra_add(ev, 'FA-3', '40902', 'test');
  out := out || pg_temp.chk('refused: FA-3 holds SUPERHERO BIBs', not (res->>'ok')::boolean, res);
  res := kit_bib_file_extra_add(ev, 'FA-2', 'abc', 'test');
  out := out || pg_temp.chk('refused: abc is not a BIB number', not (res->>'ok')::boolean, res);

  res := kit_bib_file_extra_remove(ev, '40901', 'test');
  out := out || pg_temp.chk('remove 40901: ok, from FA-2, 1 line moved',
    (res->>'ok')::boolean and res->>'code' = 'FA-2' and (res->>'linesMoved')::int = 1, res);
  out := out || pg_temp.chk('after remove: 40901 NO-FILE, the line too',
    kit_bib_bin(r_out) = 'NO-FILE' and (select bin_code from kit_order_lines where id = line) = 'NO-FILE');
  res := kit_bib_file_extra_remove(ev, '40901', 'test');
  out := out || pg_temp.chk('remove again: ok, nothing to take out', (res->>'ok')::boolean and res->>'code' is null, res);

  delete from kit_bib_file_fills where event_id = ev and code = 'FA-2';
  out := out || pg_temp.chk('FA-2 fill deleted: its extras go, 60005 back in FA-1',
    not exists (select 1 from kit_bib_file_extras where event_id = ev) and kit_bib_bin(r_in) = 'FA-1',
    to_jsonb(kit_bib_bin(r_in)));

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (% checks)%', fails,
    (length(out) - length(replace(out, E'\n', ''))), out;
end;
$$;
