-- Test script for 0072_shared_order_boxes.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event it packs a small test order the way Health Potli is packed: 4 corporate runners with a kit bag
-- only (4 bags, 4 bottles, 4 napkins, 4 bib clip sets), one picker per item, and checks:
--   - Leave open: refused with items left or an empty box; the box stays open with no task and the task is done;
--   - New box refused while a box of the order is left open;
--   - Take: the left-open box; this task's empty box is cancelled; a box another picker holds, which finishes their
--     task; a box of another order refused;
--   - Undo takes back this task's item only;
--   - the last item: Leave open refused, its own drop can't finish the task while a box is left open (take_left), it
--     takes that box, closes it, and the order is ready with 2 boxes (bags, napkins and clips in one);
--   - the order box label reads "Mixed" in the app (not checked here); rights.
-- Test rows use names starting "Test 0072" and pickers test0072-…@test.local; other pickers of the event are paused, and
-- its orders being picked set aside (so dispatch offers the test pickers only test tasks), for the run. Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change
-- (box, stock box, location, zone and registration codes skip a few numbers).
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

-- Put a stock box away: at the location given, or at its item's home location (0069) when it has one.
create or replace function pg_temp.place(p_ev uuid, p_box text, p_loc text, p_who text) returns jsonb
language plpgsql as $$
declare
  res jsonb;
begin
  res := kit_stock_place(p_ev, p_box, p_loc, p_who);
  if not (res->>'ok')::boolean and res ? 'home' then
    perform kit_location_create(p_ev, array[res->>'home'], p_who);       -- refused when it exists already
    res := kit_stock_place(p_ev, p_box, res->>'home', p_who);
  end if;
  return res;
end;
$$;

do $$
declare
  ev uuid;
  cat uuid;
  who text := 'test0072';
  grp text := 'Test 0072 Co';
  res jsonb;
  bad text;
  n int;
  o uuid;
  t_bag uuid; t_bot uuid; t_nap uuid; t_clip uuid;
  pbag text := 'test0072-bag@test.local';
  pbot text := 'test0072-bot@test.local';
  pnap text := 'test0072-nap@test.local';
  pclip text := 'test0072-clip@test.local';
  loc text;
  sbBag text; sbBot text; sbNap text; sbClip text;
  cbA text; cbB text; cbD text;
  mf text;
  zone text;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id into cat from ticket_categories
  where event_id = ev and not hidden_from_picker and bib_fixed_label is null
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no category'; end if;

  update kit_pickers set active = false where event_id = ev;          -- only the test pickers take offers
  update kit_orders set status = 'cancelled' where event_id = ev and status = 'picking';   -- and only test tasks

  -- -------------------------------------------------------------------------------------------- Setup
  res := kit_location_create(ev, array['SHELF72'], who);
  loc := res->'codes'->>0;
  if loc is null then raise exception 'TEST REPORT: cannot run, location: %', res; end if;
  res := kit_zone_create(ev, 'Q', 1, 'small', who);
  zone := res->'codes'->>0;
  perform kit_print_take(ev, 'T72', who);
  res := kit_stock_box_create(ev, 'bag', null, 10, 1, false, who);    sbBag := res->'codes'->>0;
  res := kit_stock_box_create(ev, 'bottle', null, 10, 1, false, who); sbBot := res->'codes'->>0;
  res := kit_stock_box_create(ev, 'napkin', null, 10, 1, false, who); sbNap := res->'codes'->>0;
  res := kit_stock_box_create(ev, 'clip', null, 10, 1, false, who);   sbClip := res->'codes'->>0;
  perform pg_temp.place(ev, sbBag, loc, who);
  perform pg_temp.place(ev, sbBot, loc, who);
  perform pg_temp.place(ev, sbNap, loc, who);
  perform pg_temp.place(ev, sbClip, loc, who);
  out := out || pg_temp.chk('setup: 4 stock boxes put away',
    (select count(*) from kit_stock_boxes where event_id = ev and code in (sbBag, sbBot, sbNap, sbClip)
       and location_id is not null and not for_expo) = 4,
    jsonb_build_array(loc, sbBag, sbBot, sbNap, sbClip));

  for n in 1..4 loop
    insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                               tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag,
                               kit_channel, kit_group, poc_name)
    values (ev, cat, 'paid', 0, 'Test 0072 R' || n, 'manual', 'M', true, true, false, false, true,
            'corporate', grp, grp);
  end loop;
  perform kit_picker_set_active(ev, pbag, 'Test 0072 Bag', true, array['bag']);
  perform kit_picker_set_active(ev, pbot, 'Test 0072 Bottle', true, array['bottle']);
  perform kit_picker_set_active(ev, pnap, 'Test 0072 Napkin', true, array['napkin']);
  perform kit_picker_set_active(ev, pclip, 'Test 0072 Clip', true, array['clip']);
  res := kit_corp_order_create(ev, grp, who);
  o := (res->>'orderId')::uuid;
  select id into t_bag from kit_tasks where order_id = o and kind = 'bag';
  select id into t_bot from kit_tasks where order_id = o and kind = 'bottle';
  select id into t_nap from kit_tasks where order_id = o and kind = 'napkin';
  select id into t_clip from kit_tasks where order_id = o and kind = 'clip';
  out := out || pg_temp.chk('setup: the order has 4 tasks of 4 each',
    (res->>'ok')::boolean and (select count(*) from kit_tasks where order_id = o) = 4
    and kit_corp_due(o, 'bag', null) = 4 and kit_corp_due(o, 'clip', null) = 4, res);
  perform kit_accept_task(t_bag, pbag);
  perform kit_accept_task(t_bot, pbot);
  perform kit_accept_task(t_nap, pnap);
  perform kit_accept_task(t_clip, pclip);
  out := out || pg_temp.chk('setup: each picker holds their task',
    (select count(*) from kit_tasks where order_id = o and status = 'accepted') = 4, null);

  -- -------------------------------------------------------------------------------------------- 1. Before sharing
  -- Bottle packs its own box first (box 1); napkin opens a box and leaves it empty (box 2).
  res := kit_corp_box_new(t_bot, 'T72', pbot);
  cbD := res->'box'->>'code';
  perform kit_corp_box_label(t_bot, cbD, pbot);
  perform kit_corp_source(t_bot, sbBot, pbot);
  perform kit_corp_add(t_bot, 4, null, pbot);
  res := kit_corp_box_close(t_bot, 'T72', pbot);
  mf := res->'manifest'->>'code';
  res := kit_corp_box_check(t_bot, mf, cbD, pbot);
  out := out || pg_temp.chk('bottle: its own box packed', (res->>'ok')::boolean, res);
  res := kit_corp_box_new(t_nap, 'T72', pnap);
  cbB := res->'box'->>'code';
  res := kit_corp_box_leave(t_nap, pnap);
  out := out || pg_temp.chk('leave: refused before the label is scanned', pg_temp.no(res, 'Scan the box label first'), res);
  perform kit_corp_box_label(t_nap, cbB, pnap);
  res := kit_corp_box_leave(t_nap, pnap);
  out := out || pg_temp.chk('leave: refused for an empty box', pg_temp.no(res, 'Nothing in this box yet'), res);

  -- -------------------------------------------------------------------------------------------- 2. Leave open
  res := kit_corp_box_new(t_bag, 'T72', pbag);
  cbA := res->'box'->>'code';
  perform kit_corp_box_label(t_bag, cbA, pbag);
  perform kit_corp_source(t_bag, sbBag, pbag);
  perform kit_corp_add(t_bag, 2, null, pbag);
  res := kit_corp_box_leave(t_bag, pbag);
  out := out || pg_temp.chk('leave: refused while some of the item is left',
    pg_temp.no(res, '2 × Bag still to pack: pack them first, or close the box'), res);
  perform kit_corp_add(t_bag, 2, null, pbag);
  res := kit_corp_box_leave(t_bag, pbag);
  out := out || pg_temp.chk('leave: the box stays open for the next item and the bag task is done',
    (res->>'ok')::boolean and res->>'result' = 'task_done'
    and res->>'message' = 'Box ' || (select box_no from kit_boxes where code = cbA) || ' (' || cbA
      || ') is left open for the next item. Task done: Bag for ' || grp
    and (select task_id is null and status = 'open' and source_id is null from kit_boxes where code = cbA)
    and (select status from kit_tasks where id = t_bag) = 'done'
    and not exists (select 1 from kit_pickers where event_id = ev and email = pbag and current_task_id is not null), res);
  out := out || pg_temp.chk('leave: logged', exists (select 1 from kit_log where box_code = cbA and action = 'box-leave'), null);
  out := out || pg_temp.chk('leave: kit_corp_left_open finds it', (kit_corp_left_open(o)).code = cbA, null);

  -- -------------------------------------------------------------------------------------------- 3. New box refused
  res := kit_corp_box_new(t_clip, 'T72', pclip);
  out := out || pg_temp.chk('new box: refused while a box of the order is left open',
    pg_temp.no(res, 'Box ' || (select box_no from kit_boxes where code = cbA) || ' (' || cbA
      || ') is left open for the next item: add to it first (Add to a box, then scan its label)'), res);
  res := kit_corp_drop(t_clip, 'ZQ-1', cbA, pclip);
  out := out || pg_temp.chk('drop: a box left open is refused in words',
    not (res->>'ok')::boolean and res->>'message' is not null, res);

  -- -------------------------------------------------------------------------------------------- 4. Take
  res := kit_corp_box_take(t_nap, 'CB-999999999', pnap);
  out := out || pg_temp.chk('take: an unknown box refused', pg_temp.no(res, 'CB-999999999 isn''t a box of this order'), res);
  res := kit_corp_box_take(t_nap, lower(cbA), pnap);
  out := out || pg_temp.chk('take: the box left open, with the empty box cancelled',
    (res->>'ok')::boolean
    and res->>'message' = cbB || ' is cancelled: throw its label away. Box '
      || (select box_no from kit_boxes where code = cbA) || ' (' || cbA || ') is yours now with 4 × Bag in it.'
    and (select task_id = t_nap and status = 'open' and label_checked_at is not null from kit_boxes where code = cbA)
    and not exists (select 1 from kit_boxes where code = cbB)
    and exists (select 1 from kit_log where box_code = cbB and action = 'box-cancel')
    and exists (select 1 from kit_log where box_code = cbA and action = 'box-take'), res);
  res := kit_corp_box_take(t_nap, cbA, pnap);
  out := out || pg_temp.chk('take: again is harmless', pg_temp.yes(res, cbA || ' is already your open box'), res);
  res := kit_corp_undo(t_nap, pnap);
  out := out || pg_temp.chk('undo: another item''s line isn''t undone',
    pg_temp.no(res, 'No Napkin to undo in this box: the rest is other items')
    and kit_corp_packed(o, 'bag', null) = 4, res);
  perform kit_corp_source(t_nap, sbNap, pnap);
  perform kit_corp_add(t_nap, 4, null, pnap);
  res := kit_corp_undo(t_nap, pnap);
  out := out || pg_temp.chk('undo: this item''s line is',
    pg_temp.yes(res, 'Undone: 4 × Napkin back to ' || sbNap) and kit_corp_packed(o, 'napkin', null) = 0
    and kit_corp_packed(o, 'bag', null) = 4, res);
  perform kit_corp_source(t_nap, sbNap, pnap);
  res := kit_corp_add(t_nap, 4, null, pnap);
  out := out || pg_temp.chk('napkins in, in the same box as the bags',
    (res->>'ok')::boolean
    and (select count(distinct item) from kit_box_lines l join kit_boxes b on b.id = l.box_id where b.code = cbA) = 2, res);

  -- Clip takes the box from the napkin picker, who still holds it: the napkin task is done.
  res := kit_corp_box_take(t_clip, cbA, pclip);
  out := out || pg_temp.chk('take: a box another picker holds; their task finishes',
    (res->>'ok')::boolean and (res->>'taskDone')::boolean
    and res->>'message' like '% is yours now with 4 × Bag, 4 × Napkin in it. The Napkin task is done.'
    and (select status from kit_tasks where id = t_nap) = 'done'
    and (select task_id from kit_boxes where code = cbA) = t_clip, res);
  perform kit_corp_source(t_clip, sbClip, pclip);
  perform kit_corp_add(t_clip, 4, null, pclip);
  res := kit_corp_box_leave(t_clip, pclip);
  out := out || pg_temp.chk('leave: clip leaves it open (bottle is still packing)',
    (res->>'ok')::boolean and res->>'result' = 'task_done' and (select status from kit_tasks where id = t_clip) = 'done', res);

  -- -------------------------------------------------------------------------------------------- 5. The last item
  res := kit_corp_zone(t_bot, pbot);
  zone := coalesce(res->>'zone', zone);    -- 0073: no zone is given out; the test zone, free, is used
  res := kit_corp_drop(t_bot, zone, cbD, pbot);
  out := out || pg_temp.chk('last item: its own drop can''t finish the task while a box is left open',
    (res->>'ok')::boolean and res->>'result' = 'take_left'
    and (select status from kit_tasks where id = t_bot) = 'accepted'
    and (select status from kit_orders where id = o) = 'picking', res);
  res := kit_corp_box_take(t_bot, cbA, pbot);
  out := out || pg_temp.chk('last item: takes the box left open',
    (res->>'ok')::boolean and (select task_id from kit_boxes where code = cbA) = t_bot, res);
  res := kit_corp_box_leave(t_bot, pbot);
  out := out || pg_temp.chk('last item: Leave open refused', pg_temp.no(res, 'Yours is the last item of this order: close the box'), res);
  res := kit_corp_box_close(t_bot, 'T72', pbot);
  mf := res->'manifest'->>'code';
  perform kit_corp_box_check(t_bot, mf, cbA, pbot);
  res := kit_corp_drop(t_bot, zone, cbA, pbot);
  out := out || pg_temp.chk('last item: closed, checked and dropped: task done, order ready',
    (res->>'ok')::boolean and res->>'result' = 'task_done'
    and (select status from kit_orders where id = o) = 'ready', res);
  out := out || pg_temp.chk('the order went out in 2 boxes: bags, napkins and clips together, bottles apart',
    (select count(*) from kit_boxes where order_id = o) = 2
    and (select string_agg(item || ':' || q, ',' order by item) from (
           select l.item, sum(l.qty) q from kit_box_lines l join kit_boxes b on b.id = l.box_id where b.code = cbA
           group by l.item) x) = 'bag:4,clip:4,napkin:4'
    and (select status from kit_boxes where code = cbA) = 'staged', null);

  -- -------------------------------------------------------------------------------------------- 6. Rights
  select string_agg(p, ', ') into bad from unnest(array[
    'kit_corp_box_take(uuid, text, text)', 'kit_corp_box_leave(uuid, text)', 'kit_corp_left_open(uuid)',
    'kit_corp_undo(uuid, text)', 'kit_corp_box_new(uuid, text, text)', 'kit_corp_task_finish(uuid, text)',
    'kit_corp_drop(uuid, text, text, text)']) p
  where has_function_privilege('anon', p, 'execute') or has_function_privilege('authenticated', p, 'execute');
  out := out || pg_temp.chk('rights: service role only', bad is null, to_jsonb(bad));

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed%', fails, out;
end $$;
