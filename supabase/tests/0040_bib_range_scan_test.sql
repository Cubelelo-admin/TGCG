-- Test script for 0040_bib_range_scan.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It makes its own test runners (paid Other Registrations, so no race seat is used) in the live event, each
-- with a BIB number set by hand from a free block (79700-79999), and its own group boxes. It checks:
--   - a box of 10 BIBs, a box with two runs, a box with a gap and a box with a non-numeric BIB are packed one
--     BIB at a time;
--   - a box of 11+ BIBs in one run fills when both ends are in, in either order, with BIBs already scanned in
--     the middle, with children (no BIB item) in the box; it logs scan_range; a fill can make the box Ready;
--   - a BIB changed while packing splits the run, and then nothing fills;
--   - the old refusals are unchanged;
--   - kit_generate_boxes fills a group's boxes in number order (9999 before 79xxx).
--     That part runs kit_generate_boxes on the live event, so for a moment every unboxed corporate group gets
--     boxes too; it is all rolled back.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change
-- (box codes and registration codes skip a few numbers).
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

-- A paid test runner with this BIB (SUPERHERO for a child), in the test kit group.
create or replace function pg_temp.runner(p_ev uuid, p_cat uuid, p_bib text, p_group text)
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, bib_number, accepted_waiver, accepted_rules, kit_channel, kit_group)
  values (p_ev, p_cat, 'paid', 0, 'Test Range ' || p_bib, 'other', 'M', p_bib, true, true, 'corporate', p_group)
  returning id into v;
  return v;
end $$;

-- A group box holding one runner per BIB; returns the box code.
create or replace function pg_temp.mkbox(p_ev uuid, p_cat uuid, p_bibs text[])
returns text language plpgsql as $$
declare
  v_box uuid;
  v_code text := 'KB-T' || lpad(nextval('kit_box_code_seq')::text, 6, '0');
  b text;
begin
  insert into kit_boxes (event_id, code, kind, kit_group, box_no)
  values (p_ev, v_code, 'group_box', 'Test 0040', 1) returning id into v_box;
  foreach b in array p_bibs loop
    perform kit_add_items(v_box, pg_temp.runner(p_ev, p_cat, b, 'Test 0040'), b, 'M');
  end loop;
  return v_code;
end $$;

-- BIBs base+a .. base+b as text.
create or replace function pg_temp.bibs(p_base int, p_a int, p_b int)
returns text[] language sql as $$ select array(select (p_base + g)::text from generate_series(p_a, p_b) g) $$;

create or replace function pg_temp.bibs_in(p_code text)
returns int language sql as $$
  select count(i.scanned_at)::int from kit_items i join kit_boxes b on b.id = i.box_id
  where b.code = p_code and i.kind = 'bib'
$$;

create or replace function pg_temp.ranged(p_code text)
returns boolean language sql as $$
  select coalesce(bool_or(range_mode), false) from kit_box_bib_runs((select id from kit_boxes where code = p_code))
$$;

do $$
declare
  ev uuid;
  cat uuid;
  base int := 79700;
  bx text;
  res jsonb;
  res2 jsonb;
  g text;
  v_reg uuid;
  v_logs int;
  v_det text;
  out text := '';
  fails int;
  i int;
begin
  -- The live event and one of its race categories (as in 0039).
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id into cat from ticket_categories where event_id = ev and bib_prefix is not null and not hidden_from_picker
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no race category'; end if;
  if exists (select 1 from registrations where event_id = ev
             and bib_number in (select (base + g2)::text from generate_series(0, 299) g2)
                 or (event_id = ev and bib_number in ('9999', 'TST0040A'))) then
    raise exception 'TEST REPORT: cannot run, test BIBs 79700-79999 / 9999 / TST0040A are taken';
  end if;

  -- 1. Small box: 10 in a row, one BIB at a time.
  bx := pg_temp.mkbox(ev, cat, pg_temp.bibs(base, 0, 9));
  res := kit_scan(bx, (base + 0)::text, 'test');
  res2 := kit_scan(bx, (base + 9)::text, 'test');
  out := out || pg_temp.chk('10 BIBs: no range mode, ends add 1 each',
    not pg_temp.ranged(bx) and (res->>'added')::int = 1 and res->>'nextBib' is null
    and (res2->>'added')::int = 1 and pg_temp.bibs_in(bx) = 2, jsonb_build_array(res, res2));

  -- 2. Range box: 15 in a row, first then last.
  bx := pg_temp.mkbox(ev, cat, pg_temp.bibs(base, 20, 34));
  out := out || pg_temp.chk('15 in a row: one run, range mode',
    (select count(*) = 1 and bool_and(range_mode) and min(bib_count) = 15
     from kit_box_bib_runs((select id from kit_boxes where code = bx))), null);
  res := kit_scan(bx, (base + 20)::text, 'test');
  out := out || pg_temp.chk('first end: adds 1, asks for the last',
    (res->>'ok')::boolean and (res->>'added')::int = 1 and res->>'nextBib' = (base + 34)::text
    and res->>'message' like '%Now scan ' || (base + 34) || '%' and pg_temp.bibs_in(bx) = 1, res);
  res := kit_scan(bx, (base + 34)::text, 'test');
  select count(*), min(detail) into v_logs, v_det from kit_log where box_code = bx and action = 'scan_range';
  out := out || pg_temp.chk('last end: fills the run, logs scan_range',
    (res->>'ok')::boolean and (res->>'added')::int = 14 and pg_temp.bibs_in(bx) = 15
    and res->>'message' like '%all 15 BIBs are in' and res->>'status' = 'open'
    and v_logs = 1 and v_det = (base + 20) || '–' || (base + 34) || ': 14 added, 1 already in'
    and not exists (select 1 from kit_items i join kit_boxes b on b.id = i.box_id
                    where b.code = bx and i.kind = 'bib' and i.scanned_by is distinct from 'test'),
    jsonb_build_array(res, v_det));
  res := kit_scan(bx, (base + 27)::text, 'test');
  res2 := kit_scan(bx, (base + 34)::text, 'test');
  out := out || pg_temp.chk('after the fill: middle and end are already scanned',
    not (res->>'ok')::boolean and res->>'message' like '%already scanned%'
    and not (res2->>'ok')::boolean and res2->>'message' like '%already scanned%', jsonb_build_array(res, res2));

  -- 3. Reverse order, at the threshold (11).
  bx := pg_temp.mkbox(ev, cat, pg_temp.bibs(base, 40, 50));
  res := kit_scan(bx, (base + 50)::text, 'test');
  res2 := kit_scan(bx, (base + 40)::text, 'test');
  out := out || pg_temp.chk('11 in a row, last then first: fills',
    res->>'nextBib' = (base + 40)::text and (res2->>'added')::int = 10 and pg_temp.bibs_in(bx) = 11,
    jsonb_build_array(res, res2));

  -- 4. Middle BIBs first.
  bx := pg_temp.mkbox(ev, cat, pg_temp.bibs(base, 60, 74));
  res := kit_scan(bx, (base + 65)::text, 'test');
  out := out || pg_temp.chk('middle BIB alone: adds 1, no prompt',
    (res->>'added')::int = 1 and res->>'nextBib' is null and res->>'message' = 'Added BIB ' || (base + 65), res);
  perform kit_scan(bx, (base + 66)::text, 'test');
  perform kit_scan(bx, (base + 60)::text, 'test');
  res := kit_scan(bx, (base + 74)::text, 'test');
  select min(detail) into v_det from kit_log where box_code = bx and action = 'scan_range';
  out := out || pg_temp.chk('then both ends: last adds 12, log says 3 already in',
    (res->>'added')::int = 12 and pg_temp.bibs_in(bx) = 15
    and v_det = (base + 60) || '–' || (base + 74) || ': 12 added, 3 already in', jsonb_build_array(res, v_det));

  -- 5. Two runs (12 + 8) in one box: one BIB at a time.
  bx := pg_temp.mkbox(ev, cat, pg_temp.bibs(base, 80, 91) || pg_temp.bibs(base, 100, 107));
  res := kit_scan(bx, (base + 80)::text, 'test');
  res2 := kit_scan(bx, (base + 91)::text, 'test');
  out := out || pg_temp.chk('runs of 12 + 8: no range mode',
    not pg_temp.ranged(bx) and (select count(*) = 2 from kit_box_bib_runs((select id from kit_boxes where code = bx)))
    and (res2->>'added')::int = 1 and pg_temp.bibs_in(bx) = 2, jsonb_build_array(res, res2));

  -- 6. A gap: 15 BIBs, one number missing.
  bx := pg_temp.mkbox(ev, cat, pg_temp.bibs(base, 120, 126) || pg_temp.bibs(base, 128, 135));
  perform kit_scan(bx, (base + 120)::text, 'test');
  res := kit_scan(bx, (base + 135)::text, 'test');
  out := out || pg_temp.chk('gap: no range mode',
    not pg_temp.ranged(bx) and (res->>'added')::int = 1 and pg_temp.bibs_in(bx) = 2, res);

  -- 7. Children don't count and don't break the run.
  bx := pg_temp.mkbox(ev, cat, pg_temp.bibs(base, 140, 150) || array['SUPERHERO', 'SUPERHERO', 'SUPERHERO']);
  perform kit_scan(bx, (base + 140)::text, 'test');
  res := kit_scan(bx, (base + 150)::text, 'test');
  out := out || pg_temp.chk('11 BIBs + 3 children: range mode, fills, box still open',
    pg_temp.ranged(bx) and pg_temp.bibs_in(bx) = 11 and res->>'status' = 'open'
    and (select count(*) = 11 from kit_items i join kit_boxes b on b.id = i.box_id where b.code = bx and i.kind = 'bib'),
    res);

  -- 8. A non-numeric BIB keeps the box out of range mode.
  bx := pg_temp.mkbox(ev, cat, pg_temp.bibs(base, 160, 170) || array['TST0040A']);
  perform kit_scan(bx, (base + 160)::text, 'test');
  res := kit_scan(bx, (base + 170)::text, 'test');
  res2 := kit_scan(bx, 'tst0040a', 'test');
  out := out || pg_temp.chk('11 in a row + TST0040A: no range mode, the label scans alone',
    not pg_temp.ranged(bx) and (res->>'added')::int = 1 and (res2->>'ok')::boolean and pg_temp.bibs_in(bx) = 3,
    jsonb_build_array(res, res2));

  -- 9. A BIB changed while packing splits the run.
  bx := pg_temp.mkbox(ev, cat, pg_temp.bibs(base, 180, 194));
  perform kit_scan(bx, (base + 180)::text, 'test');
  update registrations set bib_number = (base + 199)::text where event_id = ev and bib_number = (base + 187)::text;
  res := kit_scan(bx, (base + 194)::text, 'test');
  out := out || pg_temp.chk('BIB changed mid-box: run split, last end adds 1',
    not pg_temp.ranged(bx) and (res->>'added')::int = 1 and pg_temp.bibs_in(bx) = 2, res);

  -- 10. A fill that completes the box makes it Ready.
  bx := pg_temp.mkbox(ev, cat, pg_temp.bibs(base, 200, 210));
  for i in 1..11 loop
    perform kit_scan(bx, 'TS-M', 'test');
    perform kit_scan(bx, 'PACK', 'test');
  end loop;
  perform kit_scan(bx, (base + 200)::text, 'test');
  res := kit_scan(bx, (base + 210)::text, 'test');
  out := out || pg_temp.chk('fill completes the box: Ready, logged',
    res->>'status' = 'ready' and (res->>'scanned')::int = 33 and (res->>'total')::int = 33
    and (select status from kit_boxes where code = bx) = 'ready'
    and exists (select 1 from kit_log where box_code = bx and action = 'ready'), res);

  -- 11. Refusals unchanged.
  res := kit_scan(bx, (base + 205)::text, 'test');
  out := out || pg_temp.chk('box not open: refused',
    not (res->>'ok')::boolean and res->>'message' = 'This box is already ready', res);
  bx := pg_temp.mkbox(ev, cat, pg_temp.bibs(base, 220, 234));
  res := kit_scan(bx, (base + 5)::text, 'test');
  out := out || pg_temp.chk('BIB of another box: WRONG BOX',
    not (res->>'ok')::boolean and res->>'message' like 'WRONG BOX: BIB ' || (base + 5) || ' belongs in KB-T%', res);
  res := kit_scan(bx, '79699999', 'test');
  out := out || pg_temp.chk('unknown BIB: refused',
    not (res->>'ok')::boolean and res->>'message' = 'Unknown BIB 79699999', res);
  out := out || pg_temp.chk('refusals left the range box untouched', pg_temp.bibs_in(bx) = 0, null);

  -- 12. kit_generate_boxes: true number order.
  v_reg := pg_temp.runner(ev, cat, '9999', 'Test 0040 Sort');
  select kit_group into g from registrations where id = v_reg;
  for i in 260..279 loop
    perform pg_temp.runner(ev, cat, (base + i)::text, g);
  end loop;
  perform kit_generate_boxes(ev);
  out := out || pg_temp.chk('generate: 9999 in box 1, highest 79xxx in box 2',
    (select b.box_no from kit_items i join kit_boxes b on b.id = i.box_id
     where i.registration_id = v_reg and i.kind = 'bib') = 1
    and (select b.box_no from kit_items i join kit_boxes b on b.id = i.box_id
         join registrations r on r.id = i.registration_id
         where r.event_id = ev and r.bib_number = (base + 279)::text and i.kind = 'bib') = 2,
    (select jsonb_agg(jsonb_build_object('bib', r.bib_number, 'box', b.box_no) order by b.box_no, r.bib_number)
     from kit_items i join kit_boxes b on b.id = i.box_id join registrations r on r.id = i.registration_id
     where b.kit_group = g and i.kind = 'bib'));

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
