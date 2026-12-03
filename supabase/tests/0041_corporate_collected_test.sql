-- Test script for 0041_corporate_collected.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It makes two test groups in the live event (paid Other Registrations, so no race seat is used), with
-- group boxes already staged, and hands them over. It checks:
--   - a group with a paid runner in no box is refused (result 'unboxed', count) and nothing changes;
--   - with the confirm, every runner in the boxes is checked in (a child too), an earlier check-in keeps its
--     time, and the unboxed runner and other groups are untouched; log and counts are right;
--   - kit_reg_collected sees the handover, and the expo blocker says "kit already collected";
--   - a group with no unboxed runner goes without the confirm; a second handover is refused;
--   - the 0041 backfill checks runners in at the box's handover time and changes nothing when run again.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change
-- (BIBs, registration codes and box codes skip a few numbers).
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

-- A paid corporate test runner in this group; p_child makes a SUPERHERO child (T-shirt only).
create or replace function pg_temp.runner(p_ev uuid, p_cat uuid, p_name text, p_group text, p_child boolean default false)
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, bib_number, accepted_waiver, accepted_rules, kit_channel, kit_group)
  values (p_ev, p_cat, 'paid', 0, p_name, 'other', 'M', case when p_child then 'SUPERHERO' end, true, true,
          'corporate', p_group)
  returning id into v;
  return v;
end $$;

-- A staged group box for these runners; returns the box code.
create or replace function pg_temp.box(p_ev uuid, p_group text, p_no int, p_regs uuid[])
returns text language plpgsql as $$
declare
  v_box uuid;
  v_code text := 'KB-T' || lpad(nextval('kit_box_code_seq')::text, 6, '0');
  r uuid;
begin
  insert into kit_boxes (event_id, code, kind, kit_group, box_no, status, ready_at, staged_at)
  values (p_ev, v_code, 'group_box', p_group, p_no, 'staged', now(), now()) returning id into v_box;
  foreach r in array p_regs loop
    perform kit_add_items(v_box, r, (select bib_number from registrations where id = r), 'M');
  end loop;
  return v_code;
end $$;

do $$
declare
  ev uuid;
  cat uuid;
  ga text;
  gb text;
  a1 uuid; a2 uuid; a3 uuid; a4 uuid; a5 uuid; kid uuid; loose uuid; b1 uuid;
  bx1 text; bx2 text; bxb text;
  res jsonb;
  v_old timestamptz := now() - interval '3 days';
  v_det text;
  v_at timestamptz;
  v_n int;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id into cat from ticket_categories where event_id = ev and bib_prefix is not null and not hidden_from_picker
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no race category'; end if;

  -- Group A: box 1 = a1, a2, child; box 2 = a3, a4 (a4 already checked in 3 days ago); 'loose' paid, in no box.
  a1 := pg_temp.runner(ev, cat, 'Test Corp One', 'Test 0041 A');
  select kit_group into ga from registrations where id = a1;
  a2 := pg_temp.runner(ev, cat, 'Test Corp Two', ga);
  kid := pg_temp.runner(ev, cat, 'Test Corp Kid', ga, true);
  a3 := pg_temp.runner(ev, cat, 'Test Corp Three', ga);
  a4 := pg_temp.runner(ev, cat, 'Test Corp Four', ga);
  update registrations set checked_in = true, checked_in_at = v_old where id = a4;
  loose := pg_temp.runner(ev, cat, 'Test Corp Loose', ga);
  bx1 := pg_temp.box(ev, ga, 1, array[a1, a2, kid]);
  bx2 := pg_temp.box(ev, ga, 2, array[a3, a4]);
  -- Group B: one boxed runner, nobody unboxed.
  b1 := pg_temp.runner(ev, cat, 'Test Corp Bee', 'Test 0041 B');
  select kit_group into gb from registrations where id = b1;
  bxb := pg_temp.box(ev, gb, 1, array[b1]);

  -- 1. Unboxed runner: refused until confirmed.
  res := kit_handover(ev, ga, 'Test Receiver', '9000000041', array[bx1, lower(bx2)], 'test');
  out := out || pg_temp.chk('unboxed runner: refused with result and count, nothing changed',
    not (res->>'ok')::boolean and res->>'result' = 'unboxed' and (res->>'count')::int = 1
    and res->>'message' like '1 runner of % is in no box%'
    and (select bool_and(status = 'staged') from kit_boxes where code in (bx1, bx2))
    and not exists (select 1 from kit_handovers where kit_group = ga)
    and (select count(*) from registrations where id in (a1, a2, kid, a3) and checked_in) = 0, res);

  -- 2. Confirmed.
  res := kit_handover(ev, ga, 'Test Receiver', '9000000041', array[bx1, bx2], 'test', true);
  select detail into v_det from kit_log where event_id = ev and action = 'handover' and detail like ga || ' → %'
  order by id desc limit 1;
  out := out || pg_temp.chk('confirmed: handed over, counts and message',
    (res->>'ok')::boolean and (res->>'boxes')::int = 2 and (res->>'runners')::int = 5 and (res->>'unboxed')::int = 1
    and res->>'message' = 'Handed over: 2 boxes, 5 runners'
    and (select bool_and(status = 'handed_over') from kit_boxes where code in (bx1, bx2)), res);
  out := out || pg_temp.chk('log detail names boxes, runners and the unboxed one',
    v_det = ga || ' → Test Receiver (9000000041) · 2 boxes, 5 runners, 1 in no box', to_jsonb(v_det));
  out := out || pg_temp.chk('every boxed runner checked in, the child too',
    (select count(*) from registrations where id in (a1, a2, kid, a3, a4) and checked_in) = 5
    and (select checked_in_at > now() - interval '1 minute' from registrations where id = kid), null);
  out := out || pg_temp.chk('an earlier check-in keeps its time',
    (select checked_in_at from registrations where id = a4) = v_old, null);
  out := out || pg_temp.chk('the unboxed runner and the other group are untouched',
    (select not checked_in from registrations where id = loose)
    and (select not checked_in from registrations where id = b1)
    and (select status from kit_boxes where code = bxb) = 'staged', null);

  -- 3. Collected everywhere.
  out := out || pg_temp.chk('kit_reg_collected: boxed yes, unboxed no',
    kit_reg_collected(a1) and kit_reg_collected(kid) and not kit_reg_collected(loose) and not kit_reg_collected(b1), null);
  update registrations set kit_channel = 'expo' where id = a1;
  out := out || pg_temp.chk('expo blocker: kit already collected',
    kit_order_blocker(a1) like '%kit already collected', to_jsonb(kit_order_blocker(a1)));

  -- 4. Second handover refused; a group with nobody unboxed needs no confirm.
  res := kit_handover(ev, ga, 'Test Receiver', '9000000041', array[bx1, bx2], 'test', true);
  out := out || pg_temp.chk('second handover of the same group: refused',
    not (res->>'ok')::boolean and res->>'message' like '%not staged (or already handed over)', res);
  res := kit_handover(ev, gb, 'Test Bee', '9000000042', array[bxb], 'test');
  out := out || pg_temp.chk('group with nobody unboxed: no confirm needed',
    (res->>'ok')::boolean and (res->>'runners')::int = 1 and (res->>'unboxed')::int = 0
    and res->>'message' = 'Handed over: 1 box, 1 runner'
    and (select checked_in from registrations where id = b1), res);

  -- 5. The 0041 backfill (same statement as the migration).
  update registrations set checked_in = false, checked_in_at = null where id = a2;
  update kit_boxes set handed_over_at = now() - interval '1 hour' where code = bx1;
  update registrations r
  set checked_in = true, checked_in_at = coalesce(x.handed_over_at, now())
  from (
    select i.registration_id, min(b.handed_over_at) as handed_over_at
    from kit_items i join kit_boxes b on b.id = i.box_id
    where b.kind = 'group_box' and b.status = 'handed_over'
    group by i.registration_id
  ) x
  where r.id = x.registration_id and r.checked_in is not true;
  select checked_in_at into v_at from registrations where id = a2;
  out := out || pg_temp.chk('backfill: checked in at the box''s handover time',
    (select checked_in from registrations where id = a2)
    and v_at = (select handed_over_at from kit_boxes where code = bx1), to_jsonb(v_at));
  update registrations r
  set checked_in = true, checked_in_at = coalesce(x.handed_over_at, now())
  from (
    select i.registration_id, min(b.handed_over_at) as handed_over_at
    from kit_items i join kit_boxes b on b.id = i.box_id
    where b.kind = 'group_box' and b.status = 'handed_over'
    group by i.registration_id
  ) x
  where r.id = x.registration_id and r.checked_in is not true;
  get diagnostics v_n = row_count;
  out := out || pg_temp.chk('backfill run again: changes nothing', v_n = 0, to_jsonb(v_n));

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
