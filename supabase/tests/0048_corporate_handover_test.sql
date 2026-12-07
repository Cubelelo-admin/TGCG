-- Test script for 0048_corporate_handover.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it walks Part 3, the corporate handover:
--   - the new table and columns; the old group-box functions still there;
--   - a test company of 4 paid corporate runners (T-shirts only: M 2, L 2), one T-shirt task, a receiver;
--   - nothing in a zone; a first part (box 1, 2 × M) with the part question, the receiver, code and photo checks;
--   - shorts (no BIB, nothing more than reached the desk), a top-up into the open task, a short closed;
--   - box 2 makes the order ready; the override code; the last part: fulfilled, every runner collected;
--   - a late short after fulfilled: a new task, the order back to packing, the runners still collected; the last
--     box out again; rights.
-- Test rows use names starting "Test 0048", the company "Test 0048 Co", station T48. Other pickers of the event are
-- paused for the run. The test runners get free BIB numbers at the top of their category's range.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change
-- (order, box, stock box, location and registration codes skip a few numbers).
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

-- One packed box of a task (Part 2's steps): new box, label check, then for each stock box a source and an add,
-- close, manifest check. Returns the box code; raises if a step fails.
create or replace function pg_temp.box(p_task uuid, p_stock text[], p_qty int[], p_picker text)
returns text language plpgsql as $$
declare
  res jsonb;
  v_box text;
  i int;
begin
  res := kit_corp_box_new(p_task, 'T48', p_picker);
  if not (res->>'ok')::boolean then raise exception 'pg_temp.box: %', res; end if;
  v_box := res->'box'->>'code';
  res := kit_corp_box_label(p_task, v_box, p_picker);
  if not (res->>'ok')::boolean then raise exception 'pg_temp.box: %', res; end if;
  for i in 1 .. array_length(p_stock, 1) loop
    res := kit_corp_source(p_task, p_stock[i], p_picker);
    if not (res->>'ok')::boolean then raise exception 'pg_temp.box: %', res; end if;
    res := kit_corp_add(p_task, p_qty[i], null, p_picker);
    if not (res->>'ok')::boolean then raise exception 'pg_temp.box: %', res; end if;
  end loop;
  res := kit_corp_box_close(p_task, 'T48', p_picker);
  if not (res->>'ok')::boolean then raise exception 'pg_temp.box: %', res; end if;
  res := kit_corp_box_check(p_task, res->'manifest'->>'code', v_box, p_picker);
  if not (res->>'ok')::boolean then raise exception 'pg_temp.box: %', res; end if;
  return v_box;
end $$;

-- A WhatsApp code row for this receiver, verified a minute ago (as the 0045 test makes them).
create or replace function pg_temp.otp(p_ev uuid, p_group text, p_rcv uuid)
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into kit_handover_codes (event_id, kit_group, kind, receiver_id, mobile, code_hash, expires_at, verified_at)
  values (p_ev, p_group, 'otp', p_rcv, (select mobile from kit_group_receivers where id = p_rcv), 'test',
          now() + interval '10 minutes', now() - interval '1 minute')
  returning id into v;
  return v;
end $$;

create or replace function pg_temp.photo(p_ev uuid) returns text language sql as $$
  select p_ev::text || '/' || gen_random_uuid()::text || '.jpg'
$$;

do $$
declare
  ev uuid;
  cat uuid;
  who text := 'test0048';
  pk text := 'test0048-ts@test.local';
  res jsonb;
  ok boolean;
  v_n int;
  -- BIBs
  v_prefix text;
  v_digits int;
  v_lo int;
  v_top int;
  b0 int;
  -- runners and company
  r1 uuid; r2 uuid; r3 uuid; r4 uuid;
  grp text;
  -- order, task, stock, boxes, zone
  o uuid;
  ocode text;
  t_ts uuid;
  t_new uuid;
  la text;
  sbM text; sbL text;
  bx1 text; bx2 text; bx3 text;
  zn text;
  -- receiver, codes, photos
  rcv uuid;
  c1 uuid; c2 uuid; c3 uuid; c_bad uuid;
  ph1 text; ph2 text; ph3 text;
  h1 uuid;
  -- shorts
  s1 uuid; s2 uuid; s3 uuid;
  v_ful timestamptz;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id, bib_prefix into cat, v_prefix from ticket_categories
  where event_id = ev and bib_prefix is not null and not hidden_from_picker and bib_fixed_label is null
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no race category'; end if;

  -- Four free BIB numbers in a row, at the top of the category's range.
  v_digits := 5 - length(v_prefix);
  v_lo := (v_prefix || repeat('0', v_digits))::int;
  v_top := v_lo + (10 ^ v_digits)::int - 1;
  for v_n in reverse (v_top - 3) .. (v_lo + 1) loop
    if not exists (select 1 from registrations where event_id = ev
                   and bib_number in (select (v_n + g)::text from generate_series(0, 3) g)) then
      b0 := v_n;
      exit;
    end if;
  end loop;
  if b0 is null then raise exception 'TEST REPORT: cannot run, no 4 free BIB numbers'; end if;

  update kit_pickers set active = false where event_id = ev;          -- only the test picker takes offers

  -- -------------------------------------------------------------------------------------------- 1. Shape
  out := out || pg_temp.chk('kit_order_shorts exists, RLS on',
    to_regclass('kit_order_shorts') is not null
    and (select relrowsecurity from pg_class where oid = to_regclass('kit_order_shorts')), null);
  out := out || pg_temp.chk('kit_handovers.order_id and kit_order_needs.short_id exist',
    exists (select 1 from pg_attribute where attrelid = 'kit_handovers'::regclass and attname = 'order_id'
            and not attisdropped)
    and exists (select 1 from pg_attribute where attrelid = 'kit_order_needs'::regclass and attname = 'short_id'
                and not attisdropped), null);
  out := out || pg_temp.chk('the old kit_handover (both) and kit_override_code are still there',
    to_regprocedure('kit_handover(uuid, text, uuid, uuid, text, text[], text, boolean, boolean)') is not null
    and to_regprocedure('kit_handover(uuid, text, uuid, uuid, text, text[], text, boolean)') is not null
    and to_regprocedure('kit_override_code(uuid, text, text, text, text)') is not null, null);

  -- -------------------------------------------------------------------------------------------- Setup
  res := kit_location_create(ev, array['Test 0048 Shelf A'], who);
  la := res->'codes'->>0;
  perform kit_zone_create(ev, 2, 'small', who);
  perform kit_print_take(ev, 'T48', who);
  res := kit_stock_box_create(ev, 'tshirt', 'M', 10, 1, false, who); sbM := res->'codes'->>0;
  res := kit_stock_box_create(ev, 'tshirt', 'L', 10, 1, false, who); sbL := res->'codes'->>0;
  perform kit_stock_place(ev, c, la, who) from unnest(array[sbM, sbL]) c;

  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             bib_number, kit_bib, kit_bag, kit_tshirt)
  values (ev, cat, 'paid', 0, 'Test 0048 One', 'manual', 'M', true, true, 'corporate', 'Test 0048 Co', 'Test 0048 Co',
          (b0)::text, false, false, true)
  returning id, kit_group into r1, grp;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             bib_number, kit_bib, kit_bag, kit_tshirt)
  values (ev, cat, 'paid', 0, 'Test 0048 Two', 'manual', 'M', true, true, 'corporate', grp, grp,
          (b0 + 1)::text, false, false, true)
  returning id into r2;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             bib_number, kit_bib, kit_bag, kit_tshirt)
  values (ev, cat, 'paid', 0, 'Test 0048 Three', 'manual', 'L', true, true, 'corporate', grp, grp,
          (b0 + 2)::text, false, false, true)
  returning id into r3;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             bib_number, kit_bib, kit_bag, kit_tshirt)
  values (ev, cat, 'paid', 0, 'Test 0048 Four', 'manual', 'L', true, true, 'corporate', grp, grp,
          (b0 + 3)::text, false, false, true)
  returning id into r4;

  rcv := (kit_receiver_add(ev, grp, 'Test 0048 Rep', '9999900048', who)->>'id')::uuid;
  out := out || pg_temp.chk('setup: 4 runners, a receiver', rcv is not null
    and (select count(*) from registrations where id in (r1, r2, r3, r4) and not checked_in) = 4, to_jsonb(grp));

  -- -------------------------------------------------------------------------------------------- 2. Nothing in a zone
  res := kit_corp_order_create(ev, grp, who);
  o := (res->>'orderId')::uuid;
  ocode := res->>'code';
  select id into t_ts from kit_tasks where order_id = o and kind = 'tshirt';
  perform kit_picker_set_active(ev, pk, 'Test 0048 Ts', true, array['tshirt']);
  res := kit_accept_task(t_ts, pk);
  out := out || pg_temp.chk('the order: one T-shirt task, accepted by the test picker',
    (select count(*) from kit_tasks where order_id = o) = 1 and (res->>'ok')::boolean
    and kit_corp_due(o, 'tshirt', 'M') = 2 and kit_corp_due(o, 'tshirt', 'L') = 2, res);
  c1 := pg_temp.otp(ev, grp, rcv);
  ph1 := pg_temp.photo(ev);
  res := kit_corp_handover(o, rcv, c1, ph1, array[]::text[], who, true);
  out := out || pg_temp.chk('handover: nothing in a zone refused',
    pg_temp.no(res, 'No box of ' || grp || ' is in a zone yet'), res);
  res := kit_corp_handover(gen_random_uuid(), rcv, c1, ph1, array[]::text[], who, true);
  out := out || pg_temp.chk('handover: an unknown order refused', pg_temp.no(res, 'Order not found'), res);

  -- -------------------------------------------------------------------------------------------- 3. Part 1
  bx1 := pg_temp.box(t_ts, array[sbM], array[2], pk);
  res := kit_corp_zone(t_ts, pk);
  zn := res->>'zone';
  res := kit_corp_drop(t_ts, zn, bx1, pk);
  out := out || pg_temp.chk('part 1: box 1 (2 × M) dropped, the task goes on',
    res->>'result' = 'dropped' and (select status from kit_tasks where id = t_ts) = 'accepted', res);
  res := kit_corp_handover(o, rcv, c1, ph1, array[]::text[], who, true);
  out := out || pg_temp.chk('part 1: nothing scanned refused',
    pg_temp.no(res, 'Scanned boxes don''t match: scan every box of ' || grp || ' waiting in ' || zn || ' out'), res);
  res := kit_corp_handover(o, rcv, c1, ph1, array[bx1, 'KB-99999999'], who, true);
  out := out || pg_temp.chk('part 1: an extra box refused',
    pg_temp.no(res, 'Scanned boxes don''t match: scan every box of ' || grp || ' waiting in ' || zn || ' out'), res);
  res := kit_corp_handover(o, rcv, c1, ph1, array[lower(bx1), bx1], who, false);
  out := out || pg_temp.chk('part 1: the part question, nothing changed',
    not (res->>'ok')::boolean and res->>'result' = 'part' and (res->>'staged')::int = 1
    and res->>'message' = 'Still to come: T-shirt. Hand over this box now?'
    and (select status from kit_boxes where code = bx1) = 'staged'
    and not exists (select 1 from kit_handovers where order_id = o), res);
  res := kit_corp_handover(o, gen_random_uuid(), c1, ph1, array[bx1], who, true);
  out := out || pg_temp.chk('part 1: a receiver not of the company refused',
    pg_temp.no(res, 'Pick an authorised receiver of ' || grp), res);
  insert into kit_handover_codes (event_id, kit_group, kind, receiver_id, mobile, code_hash, expires_at)
  values (ev, grp, 'otp', rcv, '9999900048', 'test', now() + interval '10 minutes')
  returning id into c_bad;
  res := kit_corp_handover(o, rcv, c_bad, ph1, array[bx1], who, true);
  out := out || pg_temp.chk('part 1: an unverified code refused', pg_temp.no(res, 'Verify the WhatsApp code first'), res);
  res := kit_corp_handover(o, rcv, c1, null, array[bx1], who, true);
  out := out || pg_temp.chk('part 1: no photo refused',
    pg_temp.no(res, 'Take a photo of the receiver with the boxes'), res);
  res := kit_corp_handover(o, rcv, c1, ph1, array[bx1], who, true);
  h1 := (res->>'handoverId')::uuid;
  out := out || pg_temp.chk('part 1: handed over, more to come',
    pg_temp.yes(res, 'Handed over: 1 box · still to come: T-shirt') and res->>'result' = 'part_done'
    and (res->>'boxes')::int = 1 and not (res->>'fulfilled')::boolean, res);
  out := out || pg_temp.chk('part 1: the box out, the row has the order, the code used',
    (select status = 'handed_over' and handover_id = h1 and handed_over_at is not null from kit_boxes where code = bx1)
    and (select order_id = o and kit_group = grp and box_count = 1 and receiver_id = rcv and verified_by = 'otp'
         and code_id = c1 and photo_path = ph1 from kit_handovers where id = h1)
    and (select handover_id = h1 from kit_handover_codes where id = c1)
    and exists (select 1 from kit_log where event_id = ev and action = 'handover'
                and detail = ocode || ' ' || grp || ' → Test 0048 Rep (9999900048) · 1 box · part: T-shirt to come · OTP · photo'),
    null);
  out := out || pg_temp.chk('part 1: no runner checked in, the order still picking',
    not exists (select 1 from registrations where id in (r1, r2, r3, r4) and checked_in)
    and (select status from kit_orders where id = o) = 'picking', null);

  -- -------------------------------------------------------------------------------------------- 4. Shorts
  res := kit_corp_short_report(o, 'bib', null, 1, null, 'desk', who);
  out := out || pg_temp.chk('short: BIB refused',
    pg_temp.no(res, 'A missing BIB is sorted at the exceptions desk at the expo'), res);
  res := kit_corp_short_report(o, 'medal', null, 1, null, 'desk', who);
  out := out || pg_temp.chk('short: an unknown item refused', pg_temp.no(res, 'Unknown item'), res);
  res := kit_corp_short_report(gen_random_uuid(), 'bottle', null, 1, null, 'desk', who);
  out := out || pg_temp.chk('short: an unknown order refused', pg_temp.no(res, 'Order not found'), res);
  res := kit_corp_short_report(o, 'bottle', null, 1, null, 'desk', who);
  out := out || pg_temp.chk('short: nothing of the item reached the desk',
    pg_temp.no(res, 'No Bottle has reached the desk yet'), res);
  res := kit_corp_short_report(o, 'tshirt', null, 1, null, 'desk', who);
  out := out || pg_temp.chk('short: a T-shirt with no size refused', pg_temp.no(res, 'Pick the T-shirt size'), res);
  res := kit_corp_short_report(o, 'tshirt', 'XXXXL', 1, null, 'desk', who);
  out := out || pg_temp.chk('short: an unknown size refused', pg_temp.no(res, 'Pick the T-shirt size'), res);
  res := kit_corp_short_report(o, 'tshirt', 'L', 1, null, 'desk', who);
  out := out || pg_temp.chk('short: L not reached yet', pg_temp.no(res, 'No T-shirt L has reached the desk yet'), res);
  res := kit_corp_short_report(o, 'tshirt', 'M', 0, null, 'desk', who);
  out := out || pg_temp.chk('short: 0 refused', pg_temp.no(res, 'Type how many are missing'), res);
  res := kit_corp_short_report(o, 'tshirt', 'M', 3, null, 'desk', who);
  out := out || pg_temp.chk('short: more than reached refused',
    pg_temp.no(res, 'Only 2 × T-shirt M have reached the desk'), res);
  res := kit_corp_short_report(o, ' TShirt ', ' m ', 1, '  One short in box 1  ', 'desk', who);
  s1 := (res->>'shortId')::uuid;
  out := out || pg_temp.chk('short: M 1 recorded, from the desk, the note kept',
    pg_temp.yes(res, 'Short recorded: 1 × T-shirt M for ' || grp)
    and (select item = 'tshirt' and size = 'M' and qty = 1 and source = 'desk' and status = 'open'
         and note = 'One short in box 1' and reported_by = who from kit_order_shorts where id = s1)
    and exists (select 1 from kit_log where event_id = ev and action = 'short'), res);

  -- -------------------------------------------------------------------------------------------- 5. Top-up, open task
  res := kit_corp_topup(s1, who);
  out := out || pg_temp.chk('top-up: into the open T-shirt task',
    pg_temp.yes(res, 'Top-up made: 1 × T-shirt M for ' || grp || ': added to the open T-shirt task')
    and not (res->>'newTask')::boolean and (res->>'taskId')::uuid = t_ts, res);
  out := out || pg_temp.chk('top-up: a topup need of 1 M with its short, still one task, M due 3',
    exists (select 1 from kit_order_needs where order_id = o and source = 'topup' and short_id = s1
            and item = 'tshirt' and size = 'M' and qty = 1)
    and (select count(*) from kit_tasks where order_id = o) = 1 and kit_corp_due(o, 'tshirt', 'M') = 3
    and (select status = 'topped_up' and task_id = t_ts and topped_up_by = who and topped_up_at is not null
         from kit_order_shorts where id = s1)
    and exists (select 1 from kit_log where event_id = ev and action = 'topup'), null);
  res := kit_corp_topup(s1, who);
  out := out || pg_temp.chk('top-up: twice refused', pg_temp.no(res, 'This short already has a top-up'), res);
  res := kit_corp_short_close(s1, 'Found it later', who);
  out := out || pg_temp.chk('close: a topped-up short refused', pg_temp.no(res, 'This short already has a top-up'), res);
  res := kit_corp_topup(gen_random_uuid(), who);
  out := out || pg_temp.chk('top-up: an unknown short refused', pg_temp.no(res, 'Short not found'), res);

  -- -------------------------------------------------------------------------------------------- 6. Close
  res := kit_corp_short_report(o, 'tshirt', 'M', 1, null, 'desk', who);
  s2 := (res->>'shortId')::uuid;
  res := kit_corp_short_close(s2, 'ok', who);
  out := out || pg_temp.chk('close: a short reason refused', pg_temp.no(res, 'Enter a reason (at least 3 characters)'), res);
  res := kit_corp_short_close(s2, '  Rep found it  ', who);
  out := out || pg_temp.chk('close: closed, the reason kept',
    pg_temp.yes(res, 'Short closed: 1 × T-shirt M for ' || grp)
    and (select status = 'closed' and closed_reason = 'Rep found it' and closed_by = who and closed_at is not null
         from kit_order_shorts where id = s2)
    and exists (select 1 from kit_log where event_id = ev and action = 'short-close'), res);
  res := kit_corp_topup(s2, who);
  out := out || pg_temp.chk('top-up: a closed short refused', pg_temp.no(res, 'This short is closed'), res);
  res := kit_corp_short_close(s2, 'Again', who);
  out := out || pg_temp.chk('close: twice refused', pg_temp.no(res, 'This short is closed'), res);

  -- -------------------------------------------------------------------------------------------- 7. Ready
  bx2 := pg_temp.box(t_ts, array[sbM, sbL], array[1, 2], pk);
  res := kit_corp_drop(t_ts, zn, bx2, pk);
  out := out || pg_temp.chk('box 2 (1 × M, 2 × L) dropped: the task done, the order ready',
    res->>'result' = 'task_done' and (select status from kit_orders where id = o) = 'ready', res);

  -- -------------------------------------------------------------------------------------------- 8. Override code
  res := kit_corp_override_code(ev, grp, 'hash', 'Rep lost phone', who);
  out := out || pg_temp.chk('override: made while box 2 waits',
    (res->>'ok')::boolean
    and (select kind = 'override' and kit_group = grp and reason = 'Rep lost phone' and created_by = who
         and expires_at > now() + interval '14 minutes' from kit_handover_codes where id = (res->>'id')::uuid)
    and exists (select 1 from kit_log where event_id = ev and action = 'override_code'), res);
  res := kit_corp_override_code(ev, 'Test 0048 Nobody', 'hash', 'Rep lost phone', who);
  out := out || pg_temp.chk('override: a company with no order refused',
    pg_temp.no(res, 'Test 0048 Nobody has no order yet'), res);
  res := kit_corp_override_code(ev, grp, 'hash', 'no', who);
  out := out || pg_temp.chk('override: a short reason refused',
    pg_temp.no(res, 'Enter a reason (at least 3 characters)'), res);

  -- -------------------------------------------------------------------------------------------- 9. Last part
  update registrations set checked_in = true, checked_in_at = '2026-01-01 10:00+05:30' where id = r1;
  c2 := pg_temp.otp(ev, grp, rcv);
  ph2 := pg_temp.photo(ev);
  res := kit_corp_handover(o, rcv, c2, ph2, array[bx1, bx2], who, false);
  out := out || pg_temp.chk('last part: a box already out refused',
    pg_temp.no(res, 'Scanned boxes don''t match: scan every box of ' || grp || ' waiting in ' || zn || ' out'), res);
  res := kit_corp_handover(o, rcv, c1, ph2, array[bx2], who, false);
  out := out || pg_temp.chk('last part: a used code refused', pg_temp.no(res, 'This code was already used for a handover'), res);
  res := kit_corp_handover(o, rcv, c2, ph1, array[bx2], who, false);
  out := out || pg_temp.chk('last part: a used photo refused',
    pg_temp.no(res, 'The photo upload wasn''t recognised: take it again'), res);
  res := kit_corp_handover(o, rcv, c2, ph2, array[bx2], who, false);
  out := out || pg_temp.chk('last part: no question, fulfilled',
    pg_temp.yes(res, 'Handed over: 1 box. ' || grp || ' is complete: 4 runners collected')
    and res->>'result' = 'fulfilled' and (res->>'fulfilled')::boolean and (res->>'runners')::int = 3, res);
  select fulfilled_at into v_ful from kit_orders where id = o;
  out := out || pg_temp.chk('last part: the order fulfilled, every runner checked in, runner 1 keeps 1 Jan',
    (select status = 'fulfilled' and fulfilled_at is not null and fulfilled_by = who from kit_orders where id = o)
    and (select count(*) from registrations where id in (r1, r2, r3, r4) and checked_in and checked_in_at is not null) = 4
    and (select checked_in_at from registrations where id = r1) = '2026-01-01 10:00+05:30'::timestamptz
    and (select bool_and(kit_reg_collected(x)) from unnest(array[r1, r2, r3, r4]) x)
    and exists (select 1 from kit_log where event_id = ev and action = 'order_fulfilled'), null);
  out := out || pg_temp.chk('last part: the zone is free again',
    kit_corp_zone_free((select id from kit_zones where event_id = ev and code = zn)), null);
  c3 := pg_temp.otp(ev, grp, rcv);
  ph3 := pg_temp.photo(ev);
  res := kit_corp_handover(o, rcv, c3, ph3, array[bx2], who, false);
  out := out || pg_temp.chk('after: handover refused', pg_temp.no(res, grp || ' is already handed over'), res);
  res := kit_corp_override_code(ev, grp, 'hash', 'Rep lost phone', who);
  out := out || pg_temp.chk('after: override refused', pg_temp.no(res, grp || ' is already handed over'), res);

  -- -------------------------------------------------------------------------------------------- 10. Late short
  res := kit_corp_short_report(o, 'tshirt', 'L', 1, null, 'admin', who);
  s3 := (res->>'shortId')::uuid;
  out := out || pg_temp.chk('late short: from the Kit page',
    (res->>'ok')::boolean and (select source from kit_order_shorts where id = s3) = 'admin', res);
  res := kit_corp_topup(s3, who);
  t_new := (res->>'taskId')::uuid;
  out := out || pg_temp.chk('late top-up: a new T-shirt task',
    pg_temp.yes(res, 'Top-up made: 1 × T-shirt L for ' || grp || ': a new T-shirt task')
    and (res->>'newTask')::boolean and t_new <> t_ts
    and (select kind = 'tshirt' from kit_tasks where id = t_new), res);
  out := out || pg_temp.chk('late top-up: the order picking again, fulfilled_at kept, runners still collected',
    (select status = 'picking' and ready_at is null and fulfilled_at = v_ful from kit_orders where id = o)
    and (select count(*) from registrations where id in (r1, r2, r3, r4) and checked_in) = 4
    and (select bool_and(kit_reg_collected(x)) from unnest(array[r1, r2, r3, r4]) x), null);
  out := out || pg_temp.chk('late top-up: the new task offered to the test picker',
    (select status = 'offered' and picker_id = (select id from kit_pickers where event_id = ev and email = pk)
     from kit_tasks where id = t_new), null);
  perform kit_accept_task(t_new, pk);
  bx3 := pg_temp.box(t_new, array[sbL], array[1], pk);
  res := kit_corp_zone(t_new, pk);
  res := kit_corp_drop(t_new, res->>'zone', bx3, pk);
  out := out || pg_temp.chk('late top-up: packed and dropped, the order ready',
    res->>'result' = 'task_done' and (select status from kit_orders where id = o) = 'ready', res);
  c3 := pg_temp.otp(ev, grp, rcv);
  res := kit_corp_handover(o, rcv, c3, ph3, array[bx3], who, false);
  out := out || pg_temp.chk('late top-up: handed over, fulfilled again, fulfilled_at the first one',
    pg_temp.yes(res, 'Handed over: 1 box. ' || grp || ' is complete: 4 runners collected')
    and res->>'result' = 'fulfilled' and (res->>'runners')::int = 0
    and (select status = 'fulfilled' and fulfilled_at = v_ful from kit_orders where id = o)
    and (select count(*) from kit_handovers where order_id = o) = 3, res);

  -- -------------------------------------------------------------------------------------------- 11. Rights
  select count(*) into v_n from (values
    ('kit_corp_reached(uuid, text, text)'),
    ('kit_corp_handover(uuid, uuid, uuid, text, text[], text, boolean)'),
    ('kit_corp_override_code(uuid, text, text, text, text)'),
    ('kit_corp_short_report(uuid, text, text, int, text, text, text)'),
    ('kit_corp_topup(uuid, text)'),
    ('kit_corp_short_close(uuid, text, text)'),
    ('kit_reg_collected(uuid)')) fn(sig)
  where has_function_privilege('service_role', fn.sig, 'execute')
    and not has_function_privilege('anon', fn.sig, 'execute')
    and not has_function_privilege('authenticated', fn.sig, 'execute');
  out := out || pg_temp.chk('the functions: service role only (7)', v_n = 7, to_jsonb(v_n));

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
