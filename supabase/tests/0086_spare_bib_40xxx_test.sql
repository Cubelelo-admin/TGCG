-- Test script for 0086_spare_bib_40xxx.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It checks: kit_bib_spare_ok (40000/40999 yes, 41000/39999/4000 no); for a runner whose BIB was never printed, the
-- picker's BIB task refuses another runner's BIB, an unprinted number and a free number outside 40xxx, and takes a free
-- 40xxx BIB: the runner's BIB becomes it, the line is picked, kit_log has 'bib-spare'.
-- It makes a real desk order for that runner, a test picker and an accepted task, then rolls everything back:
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
  reg uuid;
  old_bib text;
  other_bib text;
  spare text;
  st text;
  res jsonb;
  ord uuid;
  task uuid;
  picker uuid;
  got text;
  n int;
  fails int;
begin
  select id into ev from events where slug = 'tgcg-2026';
  if ev is null then raise exception 'TEST REPORT: cannot run, no tgcg-2026 event'; end if;

  out := out || pg_temp.chk('kit_bib_spare_ok: 40000 yes, 40999 yes, 41000 no, 39999 no, 4000 no, null no',
    kit_bib_spare_ok('40000') and kit_bib_spare_ok('40999') and not kit_bib_spare_ok('41000')
      and not kit_bib_spare_ok('39999') and not kit_bib_spare_ok('4000') and not kit_bib_spare_ok(null));

  -- A runner whose BIB was never printed and who can be ordered now; else a paid runner given such a number here.
  select r.id into reg from registrations r
  where r.event_id = ev and r.payment_status = 'paid' and kit_bib_unprinted(r.bib_number) and kit_order_blocker(r.id) is null
  order by r.bib_number limit 1;
  if reg is null then
    select r.id into reg from registrations r
    where r.event_id = ev and r.payment_status = 'paid' and r.bib_number ~ '^\d{5}$' and r.kit_channel is distinct from 'corporate'
      and kit_order_blocker(r.id) is null and coalesce((kit_default_items(r.id)->>'bib')::int, 0) > 0
    limit 1;
    select n2::text into got from generate_series(39999, 30061, -1) n2
    where not exists (select 1 from registrations where event_id = ev and bib_number = n2::text) limit 1;
    update registrations set bib_number = got where id = reg;
  end if;
  if reg is null then raise exception 'TEST REPORT: cannot run, no paid runner to test with'; end if;
  select bib_number into old_bib from registrations where id = reg;
  out := out || pg_temp.chk('the test runner''s BIB is unprinted and not held', kit_bib_unprinted(old_bib) and kit_bib_hold(reg) is null,
    jsonb_build_object('bib', old_bib, 'hold', kit_bib_hold(reg)));

  select station into st from kit_pigeonholes where event_id = ev and order_id is null and retired_at is null limit 1;
  res := kit_desk_order(ev, array[reg], st, 'test0086');
  out := out || pg_temp.chk('the desk makes their order', coalesce((res->>'ok')::boolean, false), res);
  select id into ord from kit_orders where event_id = ev and code = res->>'code';
  select id into task from kit_tasks where order_id = ord and kind = 'bib';
  out := out || pg_temp.chk('the order has a BIB task', task is not null, res);
  if task is null then
    fails := (length(out) - length(replace(out, 'FAIL ', ''))) / 5;
    raise exception 'TEST REPORT: % failed%', fails, out;
  end if;

  insert into kit_pickers (event_id, email, name, active) values (ev, 'test0086@test.invalid', 'Test 0086', true)
  returning id into picker;
  update kit_tasks set status = 'accepted', picker_id = picker, accepted_at = now() where id = task;

  select bib_number into other_bib from registrations where event_id = ev and id <> reg and bib_number ~ '^\d{5}$' limit 1;
  res := kit_task_scan(task, other_bib, 'test0086@test.invalid');
  out := out || pg_temp.chk('another runner''s BIB is refused', not coalesce((res->>'ok')::boolean, true)
    and res->>'result' = 'wrong-bib', res);
  out := out || pg_temp.chk('their BIB is unchanged after the refusal',
    (select bib_number from registrations where id = reg) = old_bib, null);

  res := kit_task_scan(task, '30099', 'test0086@test.invalid');
  out := out || pg_temp.chk('an unprinted number is refused', not coalesce((res->>'ok')::boolean, true), res);

  select n2::text into got from generate_series(49999, 41000, -1) n2
  where not exists (select 1 from registrations where event_id = ev and bib_number = n2::text) limit 1;
  res := kit_task_scan(task, got, 'test0086@test.invalid');
  out := out || pg_temp.chk('a free number outside 40xxx is refused', not coalesce((res->>'ok')::boolean, true)
    and res->>'message' like '%not a 40xxx spare%', res);
  out := out || pg_temp.chk('their BIB is unchanged after that',
    (select bib_number from registrations where id = reg) = old_bib, null);

  select n2::text into spare from generate_series(40999, 40000, -1) n2
  where not exists (select 1 from registrations where event_id = ev and bib_number = n2::text) limit 1;
  res := kit_task_scan(task, ' ' || spare || ' ', 'test0086@test.invalid');
  out := out || pg_temp.chk('a free 40xxx BIB is taken', coalesce((res->>'ok')::boolean, false) and res->>'result' = 'bib', res);
  out := out || pg_temp.chk('their BIB is now the spare',
    (select bib_number from registrations where id = reg) = spare, to_jsonb(spare));
  select count(*) into n from kit_order_lines where task_id = task and kind = 'bib' and picked_at is not null;
  out := out || pg_temp.chk('the BIB line is picked', n = 1, to_jsonb(n));
  out := out || pg_temp.chk('kit_log has bib-spare "old → spare"',
    exists (select 1 from kit_log where event_id = ev and action = 'bib-spare' and detail like '%' || old_bib || ' → ' || spare || '%'), null);

  res := kit_task_scan(task, spare, 'test0086@test.invalid');
  out := out || pg_temp.chk('the spare scanned again reads "already picked"', res->>'result' = 'already', res);

  fails := (length(out) - length(replace(out, 'FAIL ', ''))) / 5;
  raise exception 'TEST REPORT: % failed%', fails, out;
end $$;
