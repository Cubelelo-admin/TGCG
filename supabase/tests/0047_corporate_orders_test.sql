-- Test script for 0047_corporate_orders.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it walks Part 2, corporate packing:
--   - the clean-up, the new columns and tables, the picker items;
--   - a test company of 5 paid corporate runners (one already checked in) and one who registers later:
--     preview, create, the runner locks, the expo kept apart;
--   - dispatch (only pickers with the item, no 90 s overflow), decline, release;
--   - packing every item: label checks, whole stock boxes, shirt scans, typed and weighed counts, BIB runs, undo,
--     manifests, reopen; zones, drop, task done, order ready; For expo; print kinds; rights.
-- Test rows use names and codes starting "Test 0047" / "TEST0047" / station T47. Other pickers of the event are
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

do $$
declare
  ev uuid;
  cat uuid;
  who text := 'test0047';
  res jsonb;
  ok boolean;
  err text;
  v_n int;
  v_txt text;
  -- BIBs
  v_prefix text;
  v_digits int;
  v_lo int;
  v_top int;
  b0 int;
  f text;
  v_fl int;
  -- runners
  r1 uuid; r2 uuid; r3 uuid; r4 uuid; r5 uuid; r6 uuid;
  grp text;
  rc1 text;
  -- order
  o uuid;
  ocode text;
  t_ts uuid; t_bib uuid; t_bot uuid; t_bag uuid; t_nap uuid; t_clip uuid;
  -- pickers
  pa text := 'test0047-a@test.local';
  pb text := 'test0047-b@test.local';
  pbib text := 'test0047-bib@test.local';
  pbot text := 'test0047-bot@test.local';
  pbag text := 'test0047-bag@test.local';
  pnap text := 'test0047-nap@test.local';
  pclip text := 'test0047-clip@test.local';
  -- places and stock
  la text;
  sbM text; sbMx text; sbMn text; sbL50 text; sbL2 text;
  sbB2 text; sbB10 text; sbC text; sbN text; sbG text;
  -- boxes
  tb1 text; bb2 text; bb3 text; cb text; nb text; ib text; gb text;
  mf1 text; mf2 text;
  zexp text; znext text;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id, bib_prefix into cat, v_prefix from ticket_categories
  where event_id = ev and bib_prefix is not null and not hidden_from_picker and bib_fixed_label is null
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no race category'; end if;

  -- Six free BIB numbers in a row, at the top of the category's range.
  v_digits := 5 - length(v_prefix);
  v_lo := (v_prefix || repeat('0', v_digits))::int;
  v_top := v_lo + (10 ^ v_digits)::int - 1;
  for v_n in reverse (v_top - 5) .. (v_lo + 1) loop
    if not exists (select 1 from registrations where event_id = ev
                   and bib_number in (select (v_n + g)::text from generate_series(0, 5) g)) then
      b0 := v_n;
      exit;
    end if;
  end loop;
  if b0 is null then raise exception 'TEST REPORT: cannot run, no 6 free BIB numbers'; end if;

  update kit_pickers set active = false where event_id = ev;          -- only the test pickers take offers

  -- -------------------------------------------------------------------------------------------- 1. Shape
  out := out || pg_temp.chk('clean-up: no group box left',
    not exists (select 1 from kit_boxes where kind = 'group_box'), null);
  out := out || pg_temp.chk('the 4 new tables exist',
    to_regclass('kit_order_needs') is not null and to_regclass('kit_order_runners') is not null
    and to_regclass('kit_box_lines') is not null and to_regclass('kit_manifests') is not null, null);
  out := out || pg_temp.chk('box status closed and kind order_box allowed',
    (select pg_get_constraintdef(oid) from pg_constraint where conname = 'kit_boxes_status_check') like '%closed%'
    and (select pg_get_constraintdef(oid) from pg_constraint where conname = 'kit_boxes_kind_check') like '%order_box%', null);
  out := out || pg_temp.chk('every order is expo or corporate',
    not exists (select 1 from kit_orders where kind not in ('expo', 'corporate')), null);

  -- -------------------------------------------------------------------------------------------- 2. Picker items
  begin
    insert into admin_allowlist (email, role, picker_items) values ('test0047-p1@test.local', 'picker', '{pack}');
    ok := false;
  exception when check_violation then ok := true;
  end;
  out := out || pg_temp.chk('picker item pack refused by the check', ok, null);
  begin
    insert into admin_allowlist (email, role, picker_items) values ('test0047-p2@test.local', 'picker', '{bag,clip}');
    ok := true; err := null;
  exception when others then ok := false; err := sqlerrm;
  end;
  out := out || pg_temp.chk('picker items bag and clip accepted', ok, to_jsonb(err));
  res := kit_picker_items_changed('test0047-p2@test.local', array['bottle', 'napkin']);
  out := out || pg_temp.chk('kit_picker_items_changed takes the new items', (res->>'ok')::boolean, res);
  res := kit_picker_items_changed('test0047-p2@test.local', array['pack']);
  out := out || pg_temp.chk('kit_picker_items_changed refuses pack', pg_temp.no(res, 'Unknown item'), res);

  -- -------------------------------------------------------------------------------------------- Setup
  res := kit_location_create(ev, array['Test 0047 Shelf A'], who);
  la := res->'codes'->>0;
  perform kit_zone_create(ev, 2, 'small', who);
  perform kit_print_take(ev, 'T47', who);
  perform kit_inv_item_save(ev, 'clip', '{100}', true, 12.5, 2, who);
  perform kit_inv_item_save(ev, 'napkin', '{100}', false, null, 2, who);
  delete from kit_tshirt_codes where event_id = ev and (size in ('M', 'L') or code like 'TEST0047%');
  perform kit_tshirt_code_learn(ev, 'M', 'TEST0047-M', who);
  perform kit_tshirt_code_learn(ev, 'L', 'TEST0047-L', who);

  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             bib_number, checked_in)
  values (ev, cat, 'paid', 0, 'Test 0047 One', 'manual', 'M', true, true, 'corporate', 'Test 0047 Co', 'Test 0047 Co',
          (b0)::text, false)
  returning id, kit_group, registration_code into r1, grp, rc1;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             bib_number, checked_in)
  values (ev, cat, 'paid', 0, 'Test 0047 Two', 'manual', 'M', true, true, 'corporate', grp, grp, (b0 + 1)::text, false)
  returning id into r2;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             bib_number, checked_in)
  values (ev, cat, 'paid', 0, 'Test 0047 Three', 'manual', 'M', true, true, 'corporate', grp, grp, (b0 + 2)::text, true)
  returning id into r3;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             bib_number, checked_in)
  values (ev, cat, 'paid', 0, 'Test 0047 Four', 'manual', 'L', true, true, 'corporate', grp, grp, (b0 + 3)::text, false)
  returning id into r4;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name,
                             bib_number, checked_in)
  values (ev, cat, 'paid', 0, 'Test 0047 Five', 'manual', 'L', true, true, 'corporate', grp, grp, (b0 + 4)::text, false)
  returning id into r5;
  out := out || pg_temp.chk('setup: the test runners kept the BIBs given',
    (select count(*) from registrations where id in (r1, r2, r3, r4, r5)
     and bib_number::int between b0 and b0 + 4) = 5, to_jsonb(b0));

  -- -------------------------------------------------------------------------------------------- 3. Preview
  res := kit_corp_order_preview(ev, 'Test 0047 Nobody');
  out := out || pg_temp.chk('preview: a company with no corporate runners refused',
    pg_temp.no(res, 'Test 0047 Nobody has no corporate runners'), res);
  update registrations set tshirt_size = null where id = r1;
  res := kit_corp_order_preview(ev, grp);
  out := out || pg_temp.chk('preview: a runner with no size counted, cannot create',
    (res->>'noSize')::int = 1 and not (res->>'canCreate')::boolean, res);
  res := kit_corp_order_create(ev, grp, who);
  out := out || pg_temp.chk('create: refused while a runner has no size',
    pg_temp.no(res, '1 runner of ' || grp || ' has no T-shirt size yet: fix them first')
    and not exists (select 1 from kit_orders where kind = 'corporate' and kit_group = grp), res);
  update registrations set tshirt_size = 'M' where id = r1;
  res := kit_corp_order_preview(ev, grp);
  out := out || pg_temp.chk('preview: 4 runners, 1 left out, M 2, L 2, pack 4, 6 tasks, BIBs 4',
    (res->>'ok')::boolean and (res->>'runners')::int = 4 and (res->>'leftOut')::int = 1
    and (res->>'noBib')::int = 0 and (res->>'noSize')::int = 0 and (res->>'bibs')::int = 4
    and res->'tshirts' = '{"M": 2, "L": 2}'::jsonb and (res->>'pack')::int = 4 and (res->>'tasks')::int = 6
    and (res->>'canCreate')::boolean, res);
  out := out || pg_temp.chk('preview: BIB runs split by the left-out runner',
    res->'bibRuns' = jsonb_build_array(jsonb_build_object('from', b0, 'to', b0 + 1, 'count', 2),
                                       jsonb_build_object('from', b0 + 3, 'to', b0 + 4, 'count', 2)), res->'bibRuns');

  -- -------------------------------------------------------------------------------------------- 4. Create
  res := kit_corp_order_create(ev, grp, who);
  o := (res->>'orderId')::uuid;
  ocode := res->>'code';
  out := out || pg_temp.chk('create: made, 6 tasks',
    pg_temp.yes(res, ocode || ' created for ' || grp || ': 6 tasks') and ocode ~ '^O-\d{4,}$', res);
  out := out || pg_temp.chk('create: a corporate order, station CORP, no pigeonhole, picking',
    (select kind = 'corporate' and kit_group = grp and station = 'CORP' and pigeonhole_id is null and status = 'picking'
     from kit_orders where id = o), null);
  out := out || pg_temp.chk('create: needs bib 4, M 2, L 2, bag/bottle/napkin/clip 4 each',
    kit_corp_due(o, 'bib', null) = 4 and kit_corp_due(o, 'tshirt', 'M') = 2 and kit_corp_due(o, 'tshirt', 'L') = 2
    and kit_corp_due(o, 'bag', null) = 4 and kit_corp_due(o, 'bottle', null) = 4
    and kit_corp_due(o, 'napkin', null) = 4 and kit_corp_due(o, 'clip', null) = 4
    and (select count(*) from kit_order_needs where order_id = o) = 7, null);
  out := out || pg_temp.chk('create: 4 runners, the checked-in one left out',
    (select count(*) from kit_order_runners where order_id = o) = 4
    and not exists (select 1 from kit_order_runners where registration_id = r3), null);
  out := out || pg_temp.chk('create: 6 queued tasks, one per item',
    (select count(*) from kit_tasks where order_id = o and status = 'queued') = 6
    and (select array_agg(kind order by kind) from kit_tasks where order_id = o)
        = array['bag', 'bib', 'bottle', 'clip', 'napkin', 'tshirt'], null);
  select id into t_ts from kit_tasks where order_id = o and kind = 'tshirt';
  select id into t_bib from kit_tasks where order_id = o and kind = 'bib';
  select id into t_bot from kit_tasks where order_id = o and kind = 'bottle';
  select id into t_bag from kit_tasks where order_id = o and kind = 'bag';
  select id into t_nap from kit_tasks where order_id = o and kind = 'napkin';
  select id into t_clip from kit_tasks where order_id = o and kind = 'clip';
  res := kit_corp_order_create(ev, grp, who);
  out := out || pg_temp.chk('create: a second order refused', pg_temp.no(res, grp || ' already has order ' || ocode), res);

  -- The late runner: same company, after the order (expo, the default).
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, poc_name, bib_number)
  values (ev, cat, 'paid', 0, 'Test 0047 Late', 'manual', 'M', true, true, grp, (b0 + 5)::text)
  returning id into r6;

  -- -------------------------------------------------------------------------------------------- 5. Locks
  begin update registrations set tshirt_size = 'L' where id = r1; err := null;
  exception when others then err := sqlerrm; end;
  out := out || pg_temp.chk('lock: size change refused',
    err = 'KIT LOCK: ' || rc1 || ' is in order ' || ocode || ' of ' || grp || ': T-shirt size can''t change', to_jsonb(err));
  begin update registrations set bib_number = '1' where id = r1; err := null;
  exception when others then err := sqlerrm; end;
  out := out || pg_temp.chk('lock: BIB change refused', err like 'KIT LOCK: %: BIB and category can''t change', to_jsonb(err));
  begin update registrations set kit_bag = false where id = r1; err := null;
  exception when others then err := sqlerrm; end;
  out := out || pg_temp.chk('lock: kit tick change refused', err like 'KIT LOCK: %: kit items can''t change', to_jsonb(err));
  begin update registrations set kit_channel = 'expo', kit_group = null where id = r1; err := null;
  exception when others then err := sqlerrm; end;
  out := out || pg_temp.chk('lock: channel change refused', err like 'KIT LOCK: %: channel can''t change', to_jsonb(err));
  begin delete from registrations where id = r1; err := null;
  exception when others then err := sqlerrm; end;
  out := out || pg_temp.chk('lock: delete refused',
    err = 'KIT LOCK: ' || rc1 || ' is in order ' || ocode || ' of ' || grp || ': they can''t be deleted', to_jsonb(err));
  begin
    update registrations set full_name = 'Test 0047 One B', checked_in = true where id = r1;
    update registrations set checked_in = false where id = r1;
    err := null;
  exception when others then err := sqlerrm; end;
  out := out || pg_temp.chk('lock: name and check-in still change', err is null, to_jsonb(err));
  begin update registrations set tshirt_size = 'L' where id = r6; err := null;
  exception when others then err := sqlerrm; end;
  out := out || pg_temp.chk('lock: the late runner is not locked', err is null, to_jsonb(err));

  -- -------------------------------------------------------------------------------------------- 6. Expo apart
  out := out || pg_temp.chk('expo readiness leaves the corporate order picking',
    not kit_order_check_ready(o, who) and (select status from kit_orders where id = o) = 'picking', null);
  res := kit_cancel_order(o, 'Test reason', who);
  out := out || pg_temp.chk('cancel refused', pg_temp.no(res, 'Corporate orders can''t be cancelled'), res);

  update kit_tasks set queued_at = now() - interval '2 minutes' where id = t_bag;
  perform kit_picker_set_active(ev, pa, 'Test 0047 A', true, array['tshirt']);
  out := out || pg_temp.chk('dispatch: the T-shirt task offered to the T-shirt picker',
    (select status = 'offered' and picker_id = (select id from kit_pickers where event_id = ev and email = pa)
     from kit_tasks where id = t_ts), null);
  perform kit_picker_set_active(ev, pb, 'Test 0047 B', true, array['tshirt']);
  out := out || pg_temp.chk('dispatch: no overflow: the bag task waits, the free T-shirt picker gets nothing',
    (select status from kit_tasks where id = t_bag) = 'queued'
    and (select current_task_id is null from kit_pickers where event_id = ev and email = pb), null);

  -- -------------------------------------------------------------------------------------------- 7. Decline, accept
  res := kit_decline_task(t_ts, pa);
  out := out || pg_temp.chk('decline while offered: ok, offered to the other T-shirt picker',
    (res->>'ok')::boolean
    and (select status = 'offered' and picker_id = (select id from kit_pickers where event_id = ev and email = pb)
         from kit_tasks where id = t_ts), res);
  res := kit_accept_task(t_ts, pb);
  out := out || pg_temp.chk('accept', (res->>'ok')::boolean, res);
  res := kit_decline_task(t_ts, pb);
  out := out || pg_temp.chk('decline once accepted refused',
    pg_temp.no(res, 'This task stays with you until it is done: ask a supervisor to release it'), res);
  res := kit_corp_box_new(t_ts, 'T47', pa);
  out := out || pg_temp.chk('another picker can''t pack it', pg_temp.no(res, 'Accept the task first'), res);
  res := kit_corp_box_new(gen_random_uuid(), 'T47', pb);
  out := out || pg_temp.chk('an unknown task', pg_temp.no(res, 'Task not found'), res);

  perform kit_picker_set_active(ev, pbib, 'Test 0047 Bib', true, array['bib']);
  perform kit_picker_set_active(ev, pbot, 'Test 0047 Bot', true, array['bottle']);
  perform kit_picker_set_active(ev, pbag, 'Test 0047 Bag', true, array['bag']);
  perform kit_picker_set_active(ev, pnap, 'Test 0047 Nap', true, array['napkin']);
  perform kit_picker_set_active(ev, pclip, 'Test 0047 Clip', true, array['clip']);
  ok := (kit_accept_task(t_bib, pbib)->>'ok')::boolean and (kit_accept_task(t_bot, pbot)->>'ok')::boolean
    and (kit_accept_task(t_bag, pbag)->>'ok')::boolean and (kit_accept_task(t_nap, pnap)->>'ok')::boolean
    and (kit_accept_task(t_clip, pclip)->>'ok')::boolean;
  out := out || pg_temp.chk('each item''s picker got and accepted its task', ok, null);

  -- Stock for the run
  res := kit_stock_box_create(ev, 'tshirt', 'M', 10, 1, false, who); sbM := res->'codes'->>0;
  res := kit_stock_box_create(ev, 'tshirt', 'M', 2, 1, true, who); sbMx := res->'codes'->>0;
  res := kit_stock_box_create(ev, 'tshirt', 'M', 5, 1, false, who); sbMn := res->'codes'->>0;
  res := kit_stock_box_create(ev, 'tshirt', 'L', 50, 1, false, who); sbL50 := res->'codes'->>0;
  res := kit_stock_box_create(ev, 'tshirt', 'L', 2, 1, false, who); sbL2 := res->'codes'->>0;
  res := kit_stock_box_create(ev, 'bottle', null, 2, 1, false, who); sbB2 := res->'codes'->>0;
  res := kit_stock_box_create(ev, 'bottle', null, 10, 1, false, who); sbB10 := res->'codes'->>0;
  res := kit_stock_box_create(ev, 'clip', null, 100, 1, false, who); sbC := res->'codes'->>0;
  res := kit_stock_box_create(ev, 'napkin', null, 4, 1, false, who); sbN := res->'codes'->>0;
  res := kit_stock_box_create(ev, 'bag', null, 4, 1, false, who); sbG := res->'codes'->>0;
  perform kit_stock_place(ev, c, la, who) from unnest(array[sbM, sbMx, sbL50, sbL2, sbB2, sbB10, sbC, sbN, sbG]) c;

  -- -------------------------------------------------------------------------------------------- 8. T-shirts
  res := kit_corp_sources(t_ts);
  out := out || pg_temp.chk('sources: M has no whole box, the part box is the 10; L takes the box of 2 whole',
    res->'sizes'->0->>'size' = 'M' and res->'sizes'->0->'whole' = '[]'::jsonb
    and res->'sizes'->0->'part'->>'code' = sbM
    and res->'sizes'->1->>'size' = 'L' and res->'sizes'->1->'whole'->0->>'code' = sbL2
    and jsonb_array_length(res->'sizes'->1->'whole') = 1 and jsonb_typeof(res->'sizes'->1->'part') = 'null', res);

  res := kit_corp_box_new(t_ts, 'NOPE', pb);
  out := out || pg_temp.chk('box: a station never seen refused',
    pg_temp.no(res, 'Print station NOPE isn''t set up: open the print station page on the laptop first'), res);
  res := kit_corp_box_new(t_ts, 't47', pb);
  tb1 := res->'box'->>'code';
  out := out || pg_temp.chk('box: box 1 made, label sent',
    pg_temp.yes(res, 'Box 1 (' || tb1 || '): label sent to T47') and tb1 ~ '^KB-\d{6,}$'
    and exists (select 1 from kit_print_jobs where event_id = ev and station = 'T47' and kind = 'order_box' and ref = tb1)
    and (select kind = 'order_box' and status = 'open' and order_id = o and task_id = t_ts and box_no = 1
         from kit_boxes where code = tb1), res);
  res := kit_corp_box_new(t_ts, 'T47', pb);
  out := out || pg_temp.chk('box: a second box while one is open refused',
    pg_temp.no(res, 'Box 1 (' || tb1 || ') isn''t finished: close it first'), res);
  res := kit_corp_source(t_ts, sbM, pb);
  out := out || pg_temp.chk('box: a fill before the label check refused', pg_temp.no(res, 'Scan the box label first'), res);
  res := kit_corp_box_label(t_ts, 'KB-99999999', pb);
  out := out || pg_temp.chk('label: the wrong label refused', pg_temp.no(res, 'Wrong label: this box is ' || tb1), res);
  res := kit_corp_box_label(t_ts, lower(tb1), pb);
  out := out || pg_temp.chk('label: checked', pg_temp.yes(res, 'Label checked: ' || tb1), res);
  res := kit_corp_box_label(t_ts, tb1, pb);
  out := out || pg_temp.chk('label: again', pg_temp.yes(res, 'Label already checked'), res);

  res := kit_corp_source(t_ts, sbMx, pb);
  out := out || pg_temp.chk('stock: a For-expo box refused', pg_temp.no(res, sbMx || ' is set aside for the expo'), res);
  res := kit_corp_source(t_ts, sbMn, pb);
  out := out || pg_temp.chk('stock: a box not put away refused',
    pg_temp.no(res, sbMn || ' isn''t put away yet: put it away first'), res);
  res := kit_corp_source(t_ts, sbB10, pb);
  out := out || pg_temp.chk('stock: another item refused', pg_temp.no(res, sbB10 || ' holds Bottle: this task is T-shirt'), res);
  res := kit_corp_source(t_ts, 'SB-99999999', pb);
  out := out || pg_temp.chk('stock: unknown refused', pg_temp.no(res, 'Unknown stock box SB-99999999'), res);
  res := kit_corp_take_whole(t_ts, sbL50, pb);
  out := out || pg_temp.chk('whole: more than due refused',
    pg_temp.no(res, 'This box holds 50, only 2 are due: open a new box and take 2'), res);
  res := kit_corp_shirt(t_ts, 'TEST0047-M', pb);
  out := out || pg_temp.chk('shirt: before a source refused', pg_temp.no(res, 'Scan the stock box you take from'), res);
  res := kit_corp_source(t_ts, lower(sbM), pb);
  out := out || pg_temp.chk('source: taking from the M box', pg_temp.yes(res, 'Taking from ' || sbM || ' (10 left)'), res);
  res := kit_corp_shirt(t_ts, 'TEST0047-L', pb);
  out := out || pg_temp.chk('shirt: another size refused', pg_temp.no(res, 'This shirt is size L, the stock box is M'), res);
  res := kit_corp_shirt(t_ts, 'TEST0047-ZZ', pb);
  out := out || pg_temp.chk('shirt: unknown code refused',
    pg_temp.no(res, 'Unknown T-shirt code: learn it in Stock & desks'), res);
  res := kit_corp_shirt(t_ts, ' test0047-m ', pb);
  out := out || pg_temp.chk('shirt: 1 of 2', pg_temp.yes(res, 'Size M: 1 of 2') and res->>'result' = 'shirt', res);
  res := kit_corp_shirt(t_ts, 'TEST0047-M', pb);
  out := out || pg_temp.chk('shirt: 2 of 2, one scan lot, the stock box down to 8',
    pg_temp.yes(res, 'Size M: 2 of 2')
    and (select count(*) = 1 and sum(qty) = 2 and min(how) = 'scan' from kit_box_lines l join kit_boxes b on b.id = l.box_id
         where b.code = tb1)
    and (select qty_left from kit_stock_boxes where code = sbM) = 8, res);
  res := kit_corp_shirt(t_ts, 'TEST0047-M', pb);
  out := out || pg_temp.chk('shirt: a third M refused', pg_temp.no(res, 'No more size M is due'), res);
  res := kit_corp_undo(t_ts, pb);
  out := out || pg_temp.chk('undo: the scan lot goes back',
    pg_temp.yes(res, 'Undone: 2 × T-shirt M back to ' || sbM)
    and (select qty_left from kit_stock_boxes where code = sbM) = 10
    and not exists (select 1 from kit_box_lines l join kit_boxes b on b.id = l.box_id where b.code = tb1), res);
  perform kit_corp_shirt(t_ts, 'TEST0047-M', pb);
  perform kit_corp_shirt(t_ts, 'TEST0047-M', pb);
  res := kit_corp_source(t_ts, sbL2, pb);
  out := out || pg_temp.chk('source: a second size into the same box', (res->>'ok')::boolean, res);
  res := kit_corp_add(t_ts, 3, null, pb);
  out := out || pg_temp.chk('add: more than the box has refused', pg_temp.no(res, sbL2 || ' has only 2 left'), res);
  res := kit_corp_add(t_ts, 0, null, pb);
  out := out || pg_temp.chk('add: 0 refused', pg_temp.no(res, 'Type how many'), res);
  res := kit_corp_add(t_ts, 2, null, pb);
  out := out || pg_temp.chk('add: 2 L typed; the stock box empty, no source',
    pg_temp.yes(res, '+2 T-shirt L: 2 of 2 packed')
    and (select status = 'empty' and qty_left = 0 from kit_stock_boxes where code = sbL2)
    and (select source_id is null from kit_boxes where code = tb1), res);
  res := kit_corp_add(t_ts, 1, null, pb);
  out := out || pg_temp.chk('add: no source refused', pg_temp.no(res, 'Scan the stock box you take from'), res);
  res := kit_corp_box_close(t_ts, 'T47', pb);
  mf1 := res->'manifest'->>'code';
  out := out || pg_temp.chk('close: manifest 1 sent',
    pg_temp.yes(res, 'Box 1 closed: manifest sent to T47') and mf1 = 'MF-' || substring(tb1 from 4) || '-1'
    and (select status from kit_boxes where code = tb1) = 'closed'
    and exists (select 1 from kit_print_jobs where event_id = ev and kind = 'manifest' and ref = mf1), res);
  res := kit_corp_shirt(t_ts, 'TEST0047-M', pb);
  out := out || pg_temp.chk('fill a closed box refused', pg_temp.no(res, 'Box 1 is closed: reopen it to add more'), res);
  res := kit_corp_box_check(t_ts, mf1, 'KB-99999999', pb);
  out := out || pg_temp.chk('check: the manifest of another box refused',
    pg_temp.no(res, 'Manifest is for ' || tb1 || ', not this box'), res);
  res := kit_corp_box_check(t_ts, 'MF-0-1', tb1, pb);
  out := out || pg_temp.chk('check: unknown manifest refused', pg_temp.no(res, 'Unknown manifest MF-0-1'), res);
  res := kit_corp_box_reopen(t_ts, tb1, pb);
  out := out || pg_temp.chk('reopen', pg_temp.yes(res, tb1 || ' is open again: closing it prints a new manifest')
    and (select status from kit_boxes where code = tb1) = 'open', res);
  res := kit_corp_box_check(t_ts, mf1, tb1, pb);
  out := out || pg_temp.chk('check: an open box refused', pg_temp.no(res, 'Close the box first'), res);
  res := kit_corp_box_close(t_ts, 'T47', pb);
  mf2 := res->'manifest'->>'code';
  out := out || pg_temp.chk('close again: manifest 2', mf2 = 'MF-' || substring(tb1 from 4) || '-2'
    and (select count(*) from kit_manifests m join kit_boxes b on b.id = m.box_id where b.code = tb1 and m.current) = 1, res);
  res := kit_corp_box_check(t_ts, mf1, tb1, pb);
  out := out || pg_temp.chk('check: the old manifest refused',
    pg_temp.no(res, 'This manifest is old: scan the newest one (' || mf2 || ')'), res);
  res := kit_corp_box_check(t_ts, lower(mf2), lower(tb1), pb);
  out := out || pg_temp.chk('check: packed',
    pg_temp.yes(res, tb1 || ' packed')
    and (select status = 'ready' and packed_by = pb and packed_at is not null from kit_boxes where code = tb1), res);
  res := kit_corp_box_check(t_ts, mf2, tb1, pb);
  out := out || pg_temp.chk('check: again refused', pg_temp.no(res, tb1 || ' is already packed'), res);
  res := kit_corp_box_new(t_ts, 'T47', pb);
  out := out || pg_temp.chk('box: everything packed', pg_temp.no(res, 'Everything due is packed: drop the boxes'), res);
  out := out || pg_temp.chk('the T-shirt task is still open until its box is dropped',
    (select status from kit_tasks where id = t_ts) = 'accepted', null);

  -- -------------------------------------------------------------------------------------------- 9. Whole box (bottles)
  res := kit_corp_box_new(t_bot, 'T47', pbot);
  bb2 := res->'box'->>'code';
  out := out || pg_temp.chk('bottle: box 2 of the order', pg_temp.yes(res, 'Box 2 (' || bb2 || '): label sent to T47'), res);
  perform kit_corp_box_label(t_bot, bb2, pbot);
  res := kit_corp_take_whole(t_bot, sbB10, pbot);
  out := out || pg_temp.chk('whole: 10 when 4 are due refused',
    pg_temp.no(res, 'This box holds 10, only 4 are due: open a new box and take 4'), res);
  res := kit_corp_take_whole(t_bot, sbB2, pbot);
  out := out || pg_temp.chk('whole: the box of 2 taken whole, its count kept',
    pg_temp.yes(res, sbB2 || ': 2 × Bottle in box 2')
    and (select status = 'whole' and qty_left = 2 from kit_stock_boxes where code = sbB2), res);
  res := kit_corp_source(t_bot, sbB10, pbot);
  out := out || pg_temp.chk('whole: nothing more goes in', pg_temp.no(res, 'The box holds a whole stock box: close it'), res);
  res := kit_corp_undo(t_bot, pbot);
  out := out || pg_temp.chk('whole: undo makes it stock again',
    pg_temp.yes(res, 'Undone: 2 × Bottle back to ' || sbB2)
    and (select status = 'stock' and qty_left = 2 from kit_stock_boxes where code = sbB2), res);
  perform kit_corp_take_whole(t_bot, sbB2, pbot);
  res := kit_corp_take_whole(t_bot, sbB10, pbot);
  out := out || pg_temp.chk('whole: a second whole box in the same box refused',
    pg_temp.no(res, 'This box already has items: a whole stock box needs a new box'), res);
  perform kit_corp_box_close(t_bot, 'T47', pbot);
  res := kit_corp_box_check(t_bot, 'MF-' || substring(bb2 from 4) || '-1', bb2, pbot);
  out := out || pg_temp.chk('bottle box 2 packed', pg_temp.yes(res, bb2 || ' packed'), res);
  res := kit_corp_box_new(t_bot, 'T47', pbot);
  bb3 := res->'box'->>'code';
  perform kit_corp_box_label(t_bot, bb3, pbot);
  perform kit_corp_source(t_bot, sbB10, pbot);
  res := kit_corp_add(t_bot, 3, null, pbot);
  out := out || pg_temp.chk('add: more than due refused', pg_temp.no(res, 'Only 2 more are due'), res);
  res := kit_corp_add(t_bot, 2, null, pbot);
  out := out || pg_temp.chk('add: 2 bottles, 4 of 4', pg_temp.yes(res, '+2 Bottle: 4 of 4 packed')
    and (select qty_left = 8 and status = 'stock' from kit_stock_boxes where code = sbB10), res);
  perform kit_corp_box_close(t_bot, 'T47', pbot);
  perform kit_corp_box_check(t_bot, 'MF-' || substring(bb3 from 4) || '-1', bb3, pbot);

  -- -------------------------------------------------------------------------------------------- 10. Weighing
  res := kit_corp_box_new(t_clip, 'T47', pclip);
  cb := res->'box'->>'code';
  perform kit_corp_box_label(t_clip, cb, pclip);
  perform kit_corp_source(t_clip, sbC, pclip);
  res := kit_corp_add(t_clip, 4, 60, pclip);
  out := out || pg_temp.chk('weigh: 60 g for 4 clip sets refused',
    pg_temp.no(res, 'The weight says about 5, you typed 4: count again or weigh again'), res);
  res := kit_corp_add(t_clip, 4, 0, pclip);
  out := out || pg_temp.chk('weigh: 0 g refused', pg_temp.no(res, 'Type the weight in grams'), res);
  res := kit_corp_add(t_clip, 4, 50, pclip);
  out := out || pg_temp.chk('weigh: 50 g accepted, stored weighed',
    pg_temp.yes(res, '+4 Bib clip set: 4 of 4 packed')
    and exists (select 1 from kit_box_lines l join kit_boxes b on b.id = l.box_id
                where b.code = cb and l.how = 'weighed' and l.grams = 50 and l.qty = 4)
    and (select qty_left from kit_stock_boxes where code = sbC) = 96, res);
  perform kit_corp_box_close(t_clip, 'T47', pclip);
  perform kit_corp_box_check(t_clip, 'MF-' || substring(cb from 4) || '-1', cb, pclip);

  res := kit_corp_box_new(t_nap, 'T47', pnap);
  nb := res->'box'->>'code';
  perform kit_corp_box_label(t_nap, nb, pnap);
  perform kit_corp_source(t_nap, sbN, pnap);
  res := kit_corp_add(t_nap, 4, 10, pnap);
  out := out || pg_temp.chk('weigh: an item not set to weigh refused', pg_temp.no(res, 'Napkin isn''t set up for weighing'), res);
  res := kit_corp_add(t_nap, 4, null, pnap);
  out := out || pg_temp.chk('napkins typed; the stock box empty',
    pg_temp.yes(res, '+4 Napkin: 4 of 4 packed') and (select status from kit_stock_boxes where code = sbN) = 'empty', res);
  perform kit_corp_box_close(t_nap, 'T47', pnap);
  perform kit_corp_box_check(t_nap, 'MF-' || substring(nb from 4) || '-1', nb, pnap);

  -- -------------------------------------------------------------------------------------------- 11. BIBs
  f := kit_bib_bin(r1);
  v_fl := substring(f from '^BF-(\d{5})-')::int;
  res := kit_corp_box_new(t_bib, 'T47', pbib);
  ib := res->'box'->>'code';
  perform kit_corp_box_label(t_bib, ib, pbib);
  res := kit_corp_bib(t_bib, 'BF-00001-00002', b0::text, (b0 + 1)::text, null, pbib);
  out := out || pg_temp.chk('bib: unknown folder refused', pg_temp.no(res, 'Unknown BIB folder BF-00001-00002'), res);
  res := kit_corp_bib(t_bib, f, 'abc', (b0 + 1)::text, null, pbib);
  out := out || pg_temp.chk('bib: not a number refused', pg_temp.no(res, 'Scan the BIB barcode'), res);
  res := kit_corp_bib(t_bib, lower(f), (v_fl - 1)::text, (b0 + 1)::text, null, pbib);
  out := out || pg_temp.chk('bib: a BIB of another folder refused',
    pg_temp.no(res, 'BIB ' || (v_fl - 1) || ' isn''t in folder ' || f), res);
  res := kit_corp_bib(t_bib, f, (b0 + 5)::text, (b0 + 5)::text, null, pbib);
  out := out || pg_temp.chk('bib: the late runner''s BIB isn''t in the order',
    pg_temp.no(res, 'BIB ' || (b0 + 5) || ' isn''t in this order'), res);
  res := kit_corp_bib(t_bib, f, (b0 + 1)::text, (b0 + 3)::text, null, pbib);
  out := out || pg_temp.chk('bib: a gap refused, naming it',
    pg_temp.no(res, (b0 + 1) || ' and ' || (b0 + 3) || ' aren''t one run: BIB ' || (b0 + 2) || ' isn''t in this order'), res);
  res := kit_corp_bib(t_bib, f, b0::text, (b0 + 1)::text, null, pbib);
  out := out || pg_temp.chk('bib: check only answers the count, writes nothing',
    pg_temp.yes(res, 'BIB ' || b0 || '–' || (b0 + 1) || ': 2 BIBs. Count them and type the number')
    and res->>'result' = 'count' and (res->>'count')::int = 2
    and not exists (select 1 from kit_box_lines l join kit_boxes b on b.id = l.box_id where b.code = ib), res);
  res := kit_corp_bib(t_bib, f, b0::text, (b0 + 1)::text, 3, pbib);
  out := out || pg_temp.chk('bib: a wrong count refused', pg_temp.no(res, 'That run holds 2 BIBs, you typed 3: count again'), res);
  res := kit_corp_bib(t_bib, f, b0::text, (b0 + 1)::text, 2, pbib);
  out := out || pg_temp.chk('bib: 2 added',
    pg_temp.yes(res, '+2 BIBs (' || b0 || '–' || (b0 + 1) || '): 2 of 4 packed'), res);
  res := kit_corp_bib(t_bib, f, (b0 + 1)::text, (b0 + 1)::text, 1, pbib);
  out := out || pg_temp.chk('bib: already packed refused',
    pg_temp.no(res, 'BIB ' || (b0 + 1) || ' is already packed (box ' || (select box_no from kit_boxes where code = ib) || ')'), res);
  res := kit_corp_sources(t_bib);
  out := out || pg_temp.chk('bib: sources show the run left, with its folder',
    jsonb_array_length(res->'bib') = 1 and (res->'bib'->0->>'from')::int = b0 + 3 and (res->'bib'->0->>'to')::int = b0 + 4
    and res->'bib'->0->>'folder' = f, res);
  res := kit_corp_bib(t_bib, f, (b0 + 4)::text, (b0 + 3)::text, 2, pbib);
  out := out || pg_temp.chk('bib: last before first works',
    pg_temp.yes(res, '+2 BIBs (' || (b0 + 3) || '–' || (b0 + 4) || '): 4 of 4 packed'), res);
  perform kit_corp_box_close(t_bib, 'T47', pbib);
  perform kit_corp_box_check(t_bib, 'MF-' || substring(ib from 4) || '-1', ib, pbib);

  -- -------------------------------------------------------------------------------------------- 12. Release (bags)
  res := kit_corp_box_new(t_bag, 'T47', pbag);
  gb := res->'box'->>'code';
  perform kit_corp_box_label(t_bag, gb, pbag);
  res := kit_release_task(t_bag, who);
  out := out || pg_temp.chk('release: the task queued, its box kept, the picker paused',
    (res->>'ok')::boolean and (select status from kit_tasks where id = t_bag) = 'queued'
    and (select status = 'open' and task_id = t_bag and label_checked_at is not null from kit_boxes where code = gb)
    and not (select active from kit_pickers where event_id = ev and email = pbag), res);
  perform kit_picker_set_active(ev, pbag, null, true, null);
  res := kit_accept_task(t_bag, pbag);
  out := out || pg_temp.chk('release: offered again and accepted; the open box carries on',
    (res->>'ok')::boolean and (kit_corp_source(t_bag, sbG, pbag)->>'ok')::boolean, res);
  perform kit_corp_add(t_bag, 4, null, pbag);

  -- -------------------------------------------------------------------------------------------- 13. Zones and drop
  res := kit_corp_drop(t_ts, 'Z-01', tb1, pb);
  out := out || pg_temp.chk('drop: before a zone refused', pg_temp.no(res, 'Take a zone first: tap Drop boxes'), res);
  select code into zexp from kit_zones z where z.event_id = ev and kit_corp_zone_free(z.id)
  order by kit_corp_zone_num(z.code), z.code limit 1;
  res := kit_corp_zone(t_ts, pb);
  out := out || pg_temp.chk('zone: the first free zone, now the order''s',
    pg_temp.yes(res, 'Drop the boxes in ' || zexp)
    and (select order_id = o and assigned_at is not null from kit_zones where event_id = ev and code = zexp), res);
  res := kit_corp_zone(t_bot, pbot);
  out := out || pg_temp.chk('zone: another task of the order gets the same zone', pg_temp.yes(res, 'Drop the boxes in ' || zexp), res);
  res := kit_corp_drop(t_ts, 'Z-99999', tb1, pb);
  out := out || pg_temp.chk('drop: the wrong zone refused', pg_temp.no(res, 'Wrong zone: this order goes to ' || zexp), res);
  res := kit_corp_drop(t_ts, zexp, 'KB-99999999', pb);
  out := out || pg_temp.chk('drop: a box not of the order refused', pg_temp.no(res, 'KB-99999999 isn''t a box of this order'), res);
  res := kit_corp_drop(t_ts, zexp, bb2, pb);
  out := out || pg_temp.chk('drop: another task''s box refused',
    pg_temp.no(res, bb2 || ' belongs to the Bottle task: its picker drops it'), res);
  res := kit_corp_drop(t_bag, zexp, gb, pbag);
  out := out || pg_temp.chk('drop: an open box refused',
    pg_temp.no(res, gb || ' isn''t packed yet: close it and check its manifest'), res);
  res := kit_corp_drop(t_ts, lower(zexp), lower(tb1), pb);
  out := out || pg_temp.chk('drop: the last T-shirt box: task done, picker free',
    pg_temp.yes(res, tb1 || ' dropped in ' || zexp || '. Task done: T-shirt for ' || grp)
    and res->>'result' = 'task_done'
    and (select status = 'done' and done_at is not null from kit_tasks where id = t_ts)
    and (select current_task_id is null from kit_pickers where event_id = ev and email = pb)
    and (select status = 'staged' and zone_id is not null and staged_by = pb from kit_boxes where code = tb1), res);
  res := kit_corp_drop(t_bot, zexp, bb2, pbot);
  out := out || pg_temp.chk('drop: a box, the task goes on',
    pg_temp.yes(res, bb2 || ' dropped in ' || zexp) and res->>'result' = 'dropped'
    and (select status from kit_tasks where id = t_bot) = 'accepted', res);
  res := kit_corp_drop(t_bot, zexp, bb2, pbot);
  out := out || pg_temp.chk('drop: again says already', pg_temp.yes(res, bb2 || ' is already in ' || zexp), res);
  res := kit_corp_box_reopen(t_bot, bb2, pbot);
  out := out || pg_temp.chk('reopen: a dropped box refused', pg_temp.no(res, bb2 || ' is in zone ' || zexp || ': it can''t reopen'), res);
  select code into znext from kit_zones z where z.event_id = ev and z.code <> zexp and kit_corp_zone_free(z.id)
  order by kit_corp_zone_num(z.code), z.code limit 1;
  res := kit_corp_zone_full(t_bot, pbot);
  out := out || pg_temp.chk('zone full: the next free zone', pg_temp.yes(res, zexp || ' is full: use ' || znext || ' now'), res);
  out := out || pg_temp.chk('zone full: the first zone isn''t free (a box waits in it)',
    not kit_corp_zone_free((select id from kit_zones where event_id = ev and code = zexp)), null);
  res := kit_corp_drop(t_bot, zexp, bb3, pbot);
  out := out || pg_temp.chk('drop: the old zone refused now', pg_temp.no(res, 'Wrong zone: this order goes to ' || znext), res);
  res := kit_corp_drop(t_bot, znext, bb3, pbot);
  out := out || pg_temp.chk('drop: bottles done', res->>'result' = 'task_done', res);
  perform kit_corp_drop(t_clip, znext, cb, pclip);
  perform kit_corp_drop(t_nap, znext, nb, pnap);
  perform kit_corp_drop(t_bib, znext, ib, pbib);
  out := out || pg_temp.chk('the order is still picking while the bag task is open',
    (select status from kit_orders where id = o) = 'picking'
    and (select count(*) from kit_tasks where order_id = o and status = 'done') = 5, null);
  perform kit_corp_box_close(t_bag, 'T47', pbag);
  perform kit_corp_box_check(t_bag, 'MF-' || substring(gb from 4) || '-1', gb, pbag);
  res := kit_corp_drop(t_bag, znext, gb, pbag);
  out := out || pg_temp.chk('the last drop: the order is ready',
    res->>'result' = 'task_done'
    and (select status = 'ready' and ready_at is not null from kit_orders where id = o)
    and exists (select 1 from kit_log where event_id = ev and action = 'order_ready' and detail = ocode || ' for ' || grp), res);
  out := out || pg_temp.chk('every order box is staged, 7 boxes numbered 1 to 7',
    (select count(*) from kit_boxes where order_id = o and status = 'staged') = 7
    and (select array_agg(box_no order by box_no) from kit_boxes where order_id = o) = array[1, 2, 3, 4, 5, 6, 7], null);
  res := kit_corp_box_new(t_ts, 'T47', pb);
  out := out || pg_temp.chk('a done task can''t pack', pg_temp.no(res, 'Accept the task first'), res);

  -- -------------------------------------------------------------------------------------------- 14. For expo
  res := kit_stock_box_create(ev, 'bottle', null, 10, 1, true, who);
  out := out || pg_temp.chk('for expo: a bottle box refused', pg_temp.no(res, 'Only T-shirt boxes are set aside for the expo'), res);
  res := kit_stock_box_create(ev, 'tshirt', 'S', 2, 1, true, who);
  out := out || pg_temp.chk('for expo: a T-shirt box made for the expo',
    pg_temp.yes(res, '1 box of 2 × T-shirt S made for the expo')
    and (select for_expo from kit_stock_boxes where code = res->'codes'->>0), res);
  res := kit_stock_box_set_expo(ev, sbM, true, who);
  out := out || pg_temp.chk('for expo: set on a box', pg_temp.yes(res, sbM || ' is set aside for the expo')
    and (select for_expo from kit_stock_boxes where code = sbM), res);
  res := kit_stock_box_set_expo(ev, lower(sbM), false, who);
  out := out || pg_temp.chk('for expo: cleared', pg_temp.yes(res, sbM || ' is stock for corporate too'), res);
  res := kit_stock_box_set_expo(ev, sbB10, true, who);
  out := out || pg_temp.chk('for expo: a bottle box refused', pg_temp.no(res, 'Only T-shirt boxes are set aside for the expo'), res);
  res := kit_stock_box_set_expo(ev, sbL2, true, who);
  out := out || pg_temp.chk('for expo: an empty box refused', pg_temp.no(res, sbL2 || ' isn''t stock any more'), res);
  res := kit_stock_box_create(ev, 'bag', null, 20, 1, who);
  out := out || pg_temp.chk('the 6-input stock box create still works',
    pg_temp.yes(res, '1 box of 20 × Bag made') and not (select for_expo from kit_stock_boxes where code = res->'codes'->>0), res);

  -- -------------------------------------------------------------------------------------------- 15. Print
  res := kit_print_send(ev, 'T47', 'order_box', array[lower(tb1)], who);
  out := out || pg_temp.chk('print: an order box label', pg_temp.yes(res, 'Sent 1 label to T47'), res);
  res := kit_print_send(ev, 'T47', 'manifest', array[mf2], who);
  out := out || pg_temp.chk('print: a manifest', pg_temp.yes(res, 'Sent 1 label to T47'), res);
  res := kit_print_send(ev, 'T47', 'order_box', array['KB-99999999'], who);
  out := out || pg_temp.chk('print: unknown order box refused', pg_temp.no(res, 'Unknown order box KB-99999999'), res);
  res := kit_print_send(ev, 'T47', 'manifest', array['MF-0-1'], who);
  out := out || pg_temp.chk('print: unknown manifest refused', pg_temp.no(res, 'Unknown manifest MF-0-1'), res);
  res := kit_print_send(ev, 'T47', 'order_box', array[sbM], who);
  out := out || pg_temp.chk('print: a stock box code as an order box refused', pg_temp.no(res, 'Unknown order box ' || sbM), res);

  -- -------------------------------------------------------------------------------------------- 16. Rights
  select count(*) into v_n from pg_class
  where relnamespace = 'public'::regnamespace and relrowsecurity
    and relname in ('kit_order_needs', 'kit_order_runners', 'kit_box_lines', 'kit_manifests');
  out := out || pg_temp.chk('the 4 new tables: RLS on', v_n = 4, to_jsonb(v_n));
  select count(*) into v_n from (values
    ('kit_corp_order_preview(uuid, text)'),
    ('kit_corp_order_create(uuid, text, text)'),
    ('kit_corp_sources(uuid)'),
    ('kit_corp_box_new(uuid, text, text)'),
    ('kit_corp_box_label(uuid, text, text)'),
    ('kit_corp_take_whole(uuid, text, text)'),
    ('kit_corp_source(uuid, text, text)'),
    ('kit_corp_add(uuid, int, numeric, text)'),
    ('kit_corp_shirt(uuid, text, text)'),
    ('kit_corp_bib(uuid, text, text, text, int, text)'),
    ('kit_corp_undo(uuid, text)'),
    ('kit_corp_box_close(uuid, text, text)'),
    ('kit_corp_box_check(uuid, text, text, text)'),
    ('kit_corp_box_reopen(uuid, text, text)'),
    ('kit_corp_zone(uuid, text)'),
    ('kit_corp_zone_full(uuid, text)'),
    ('kit_corp_drop(uuid, text, text, text)'),
    ('kit_corp_task_finish(uuid, text)'),
    ('kit_stock_box_create(uuid, text, text, int, int, boolean, text)'),
    ('kit_stock_box_create(uuid, text, text, int, int, text)'),
    ('kit_stock_box_set_expo(uuid, text, boolean, text)'),
    ('kit_print_send(uuid, text, text, text[], text)'),
    ('kit_dispatch(uuid)'),
    ('kit_decline_task(uuid, text)'),
    ('kit_release_task(uuid, text)'),
    ('kit_cancel_order(uuid, text, text)'),
    ('kit_picker_items_changed(text, text[])')) fn(sig)
  where has_function_privilege('service_role', fn.sig, 'execute')
    and not has_function_privilege('anon', fn.sig, 'execute')
    and not has_function_privilege('authenticated', fn.sig, 'execute');
  out := out || pg_temp.chk('the public functions: service role only (27)', v_n = 27, to_jsonb(v_n));

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
