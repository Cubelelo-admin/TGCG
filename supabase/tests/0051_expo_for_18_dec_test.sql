-- Test script for 0051_expo_for_18_dec.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it walks the expo flow of 18 Dec:
--   - the new columns and table; the frozen functions still there;
--   - desk remarks: the desk refuses an open one, the support desk closes it, a changed remark reopens;
--   - the support desk's kit: refusals, the size swap shortcut, extras, back to the usual kit, the stock check;
--   - T-shirt QR picking, a BIB task passed through, the saved kit at handover;
--   - refills from stock boxes, Undo, Corporate boxes once corporate is packed, suggestions, the retail holdings;
--   - SUPERHERO BIBs on a corporate order;
--   - the remarks list, resolved beforehand;
--   - rights.
-- Test rows use names starting "Test 0051", company "Test 0051 Co", desk TX (pigeonholes TX1-TX5), print station
-- T51, pickers test0051-ts/bib/bib2@test.local, restocker test0051-rs@test.local. Live pickers are paused, live open
-- expo orders are set cancelled and live corporate orders out of packing for the run; the event's other stock boxes
-- of an item and size the run counts are marked empty first, and the live T-shirt codes of M, L and XS are replaced by
-- test codes. Everything is rolled back.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change
-- (order, box, stock box and registration codes skip a few numbers).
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

create or replace function pg_temp.cnt(p_event uuid, p_code text) returns int language sql as $$
  select count from kit_stock where event_id = p_event and code = p_code
$$;

create or replace function pg_temp.alert_open(p_event uuid, p_code text) returns boolean language sql as $$
  select exists (select 1 from kit_bin_alerts where event_id = p_event and bin_code = p_code and status = 'open')
$$;

create or replace function pg_temp.hole(p_order uuid) returns text language sql as $$
  select h.label from kit_orders o join kit_pigeonholes h on h.id = o.pigeonhole_id where o.id = p_order
$$;

-- The event's other stock boxes of an item and size leave the count for the run (rolled back at the end).
create or replace function pg_temp.clear(p_event uuid, p_item text, p_size text) returns void language sql as $$
  update kit_stock_boxes set status = 'empty', qty_left = 0
  where event_id = p_event and item = p_item and size is not distinct from p_size and status = 'stock'
$$;

-- A paid (or not) test runner. Returns the id.
create or replace function pg_temp.reg(p_event uuid, p_cat uuid, p_name text, p_size text, p_bib boolean,
                                       p_tshirt boolean, p_bag boolean, p_group text default null,
                                       p_status text default 'paid')
returns uuid language plpgsql as $$
declare
  v uuid;
begin
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag,
                             kit_channel, kit_group)
  values (p_event, p_cat, p_status::payment_status, 0, p_name, 'manual', p_size, true, true, p_bib, p_tshirt, p_bag,
          case when p_group is null then 'expo' else 'corporate' end, p_group)
  returning id into v;
  return v;
end $$;

-- A stock box made with 0049's function, Retail when asked, put away (p_ago back) when a location is given.
create or replace function pg_temp.sb(p_event uuid, p_item text, p_size text, p_qty int, p_retail boolean,
                                      p_loc text, p_ago interval default null)
returns text language plpgsql as $$
declare
  res jsonb;
  v_code text;
begin
  res := kit_stock_box_create(p_event, p_item, p_size, p_qty, 1, false, 'test0051');
  v_code := res->'codes'->>0;
  if v_code is null then raise exception 'pg_temp.sb: %', res; end if;
  if p_retail then update kit_stock_boxes set for_expo = true where code = v_code; end if;
  if p_loc is not null then
    perform kit_stock_place(p_event, v_code, p_loc, 'test0051');
    if p_ago is not null then update kit_stock_boxes set put_away_at = now() - p_ago where code = v_code; end if;
  end if;
  return v_code;
end $$;

-- A kit's items, for short.
create or replace function pg_temp.k(p_tshirt jsonb, p_bags int, p_hero int, p_bib int default 0)
returns jsonb language sql as $$
  select jsonb_build_object('bib', p_bib, 'tshirt', p_tshirt, 'bags', p_bags, 'superhero', p_hero)
$$;

do $$
declare
  ev uuid;
  cat uuid;
  kcat uuid;
  who text := 'test0051';
  pts text := 'test0051-ts@test.local';
  pbib text := 'test0051-bib@test.local';
  pbib2 text := 'test0051-bib2@test.local';
  prs text := 'test0051-rs@test.local';
  grp text := 'Test 0051 Co';
  res jsonb;
  st jsonb;
  v_n int;
  v_m int;
  v_txt text;
  la text;
  loc uuid;
  -- runners
  rR uuid; rOK uuid; rU uuid; rC1 uuid; rC2 uuid; rC3 uuid; rD uuid; rK uuid; rX uuid; rL3 uuid; rA uuid; rB uuid;
  rQ uuid; rS uuid; rT uuid;
  -- orders and tasks
  o uuid; ocode text; oL3 uuid; oA uuid; oB uuid; oQ uuid;
  tA uuid; tB uuid; tH uuid; tH2 uuid;
  v_hole text;
  -- stock
  sL text; sCL text; sM text; sMw text; sBot text; sC text; sE text; sXXXL text; sH text; sHr text;
  sM2 text; sM3 text; sM4 text;
  sK text := 'SB-T51K';
  hb text; mf text; zn text;
  h0 int; h1 int; k0 int; b0 int; kid0 int;
  v_before int;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id into cat from ticket_categories
  where event_id = ev and bib_prefix is not null and not hidden_from_picker and bib_fixed_label is null
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no race category'; end if;
  select id into kcat from ticket_categories where event_id = ev and bib_fixed_label = 'SUPERHERO'
  order by sort_order, id limit 1;

  -- The run's own world (all rolled back).
  update kit_pickers set active = false where event_id = ev;
  update kit_orders set status = 'cancelled' where event_id = ev and kind = 'expo' and status in ('picking', 'ready');
  update kit_orders set status = 'ready' where event_id = ev and kind = 'corporate' and status = 'picking';
  res := kit_location_create(ev, array['Test 0051 Shelf'], who);
  la := res->'codes'->>0;
  select id into loc from kit_locations where code = la;
  perform kit_zone_create(ev, 2, 'small', who);
  perform kit_print_take(ev, 'T51', who);
  perform kit_stock_save_settings(ev, 40, 30, 30, who);                 -- alert below 12 T-shirts, 9 kits
  perform pg_temp.clear(ev, 'tshirt', s) from unnest(array['M', 'L', 'XXXL']) s;
  perform pg_temp.clear(ev, i, null) from unnest(array['kit', 'superhero']) i;
  delete from kit_tshirt_codes where event_id = ev and size in ('M', 'L', 'XS');
  insert into kit_tshirt_codes (event_id, code, size, learned_by)
  values (ev, 'T0051-M', 'M', who), (ev, 'T0051-L', 'L', who), (ev, 'T0051-XS', 'XS', who);
  insert into kit_inv_items (event_id, item, lot_sizes, code) values (ev, 'superhero', '{}', 'TEST 0051 HERO')
  on conflict (event_id, item) do update set code = excluded.code;

  -- Runners.
  rR  := pg_temp.reg(ev, cat, 'Test 0051 Remark', 'M', false, true, true);
  rOK := pg_temp.reg(ev, cat, 'Test 0051 Fine', 'M', false, true, true);
  rU  := pg_temp.reg(ev, cat, 'Test 0051 Unpaid', 'M', false, true, true, null, 'pending');
  rD  := pg_temp.reg(ev, cat, 'Test 0051 Done', 'M', false, true, true);
  rX  := pg_temp.reg(ev, cat, 'Test 0051 X', 'M', false, true, false);
  rL3 := pg_temp.reg(ev, cat, 'Test 0051 L3', 'L', false, true, false);
  rA  := pg_temp.reg(ev, cat, 'Test 0051 Shirts', 'M', false, true, false);
  rB  := pg_temp.reg(ev, cat, 'Test 0051 Bib', null, true, false, false);
  rQ  := pg_temp.reg(ev, cat, 'Test 0051 Queue', 'M', false, true, true);
  rS  := pg_temp.reg(ev, cat, 'Test 0051 Special', 'M', false, true, true);
  rT  := pg_temp.reg(ev, cat, 'Test 0051 Ticks Off', 'M', false, false, false);
  rC1 := pg_temp.reg(ev, cat, 'Test 0051 Co 1', null, false, false, true, grp);
  rC2 := pg_temp.reg(ev, cat, 'Test 0051 Co 2', null, false, false, true, grp);
  rC3 := pg_temp.reg(ev, cat, 'Test 0051 Co 3', null, false, false, true, grp);
  if kcat is not null then
    rK := pg_temp.reg(ev, kcat, 'Test 0051 Kid', null, true, true, true);
  end if;

  -- Desk TX (TX1-TX4 small, TX5 large) with its floor counts.
  res := kit_setup_desks(ev, array['TX'], 4, who);
  if not (res->>'ok')::boolean then raise exception 'TEST REPORT: cannot run, desks: %', res; end if;
  insert into kit_stock (event_id, code, kind, size)
  select ev, 'TS-' || s, 'tshirt', s from unnest(array['M', 'L']) s
  on conflict (event_id, code) do nothing;
  perform kit_stock_set(ev, 'TS-M', 10, who);
  perform kit_stock_set(ev, 'TS-L', 10, who);
  perform kit_stock_set(ev, 'BAG-TX', 10, who);
  if kcat is not null then perform kit_stock_set(ev, 'KID-TX', 10, who); end if;

  -- The company's order: 3 runners with a kit each, so 4 pack tasks nobody of the run picks; it stays packing.
  res := kit_corp_order_create(ev, grp, who);
  o := (res->>'orderId')::uuid;
  ocode := res->>'code';
  if o is null then raise exception 'TEST REPORT: cannot run, corporate order: %', res; end if;

  -- -------------------------------------------------------------------------------------------- 1. Shape
  out := out || pg_temp.chk('new columns: kit_items, desk_remark_done_by, _at, _note',
    (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'registrations'
     and column_name in ('kit_items', 'desk_remark_done_by', 'desk_remark_done_at', 'desk_remark_done_note')) = 4, null);
  out := out || pg_temp.chk('new table: kit_refills, RLS on',
    exists (select 1 from pg_class where relname = 'kit_refills' and relrowsecurity), null);
  out := out || pg_temp.chk('a corporate need may come from an edit',
    exists (select 1 from pg_constraint where conname = 'kit_order_needs_source_check'
            and pg_get_constraintdef(oid) like '%edit%'), null);
  out := out || pg_temp.chk('the frozen functions are still there',
    to_regprocedure('kit_task_scan(uuid, text, text)') is not null
    and to_regprocedure('kit_create_order(uuid, uuid[], text, text, jsonb)') is not null
    and to_regprocedure('kit_refill(uuid, text, text, text)') is not null
    and to_regprocedure('kit_create_cartons(uuid, text, text, int, int, text)') is not null
    and to_regprocedure('kit_swap_size(uuid, text, text, text)') is not null, null);
  v_txt := kit_check_items(rA, pg_temp.k('{}', 0, 1));
  out := out || pg_temp.chk('kit_check_items (0049) still refuses an adult''s SUPERHERO BIB',
    v_txt = 'Test 0051 Shirts isn''t a child runner: no SUPERHERO BIB', to_jsonb(v_txt));

  -- -------------------------------------------------------------------------------------------- 2. Desk remarks and the kit
  perform admin_set_remarks(rR, null, 'Wants size L', who);
  select count(*) into v_n from kit_orders where event_id = ev;
  res := kit_desk_order(ev, array[rOK, rR], 'TX', who);
  out := out || pg_temp.chk('desk: a runner with an open desk remark refuses the whole order',
    pg_temp.no(res, 'Test 0051 Remark has a desk remark: send them to the support desk') and res->>'result' = 'support'
    and res->>'registrationId' = rR::text and (select count(*) from kit_orders where event_id = ev) = v_n, res);
  res := kit_support_remark_close(rR, repeat('x', 201), who);
  out := out || pg_temp.chk('close: a long note refused', pg_temp.no(res, 'The note is at most 200 characters'), res);
  res := kit_support_remark_close(rR, null, who);
  out := out || pg_temp.chk('close: closed, by whom, note "No change needed", logged',
    pg_temp.yes(res, 'Remark closed: send Test 0051 Remark to the desk')
    and (select desk_remark_done_by = who and desk_remark_done_at is not null and desk_remark_done_note = 'No change needed'
         from registrations where id = rR)
    and exists (select 1 from kit_log where event_id = ev and action = 'support' and actor = who), res);
  res := kit_support_remark_close(rR, null, who);
  out := out || pg_temp.chk('close: twice refused', pg_temp.no(res, 'No open desk remark'), res);
  perform admin_set_remarks(rR, null, 'Wants size L please', who);
  out := out || pg_temp.chk('a changed remark is open again (trigger)',
    (select desk_remark_done_by is null and desk_remark_done_at is null and desk_remark_done_note is null
     from registrations where id = rR), null);

  -- Refusals.
  res := kit_support_kit_save(gen_random_uuid(), pg_temp.k('{}', 1, 0), null, who);
  out := out || pg_temp.chk('kit: no such runner', pg_temp.no(res, 'Runner not found'), res);
  res := kit_support_kit_save(rU, pg_temp.k('{}', 1, 0), null, who);
  out := out || pg_temp.chk('kit: not paid', pg_temp.no(res, 'Test 0051 Unpaid: not paid'), res);
  res := kit_support_kit_save(rC1, pg_temp.k('{}', 1, 1), null, who);
  out := out || pg_temp.chk('kit: a corporate runner',
    pg_temp.no(res, 'Test 0051 Co 1 is a corporate runner: the kit goes with the company order'), res);
  insert into kit_orders (event_id, code, station, status, kind, bags_by_runner, created_by)
  values (ev, 'O-T51D', 'TX', 'fulfilled', 'expo', jsonb_build_object(rD::text, 1), who);
  res := kit_support_kit_save(rD, pg_temp.k('{}', 1, 0), null, who);
  out := out || pg_temp.chk('kit: collected', pg_temp.no(res, 'Test 0051 Done: kit already collected'), res);
  res := kit_support_kit_save(rR, '{"bib": 0, "tshirt": {}, "bags": 1, "cap": 1}', null, who);
  out := out || pg_temp.chk('kit: an unknown item', pg_temp.no(res, 'Unknown item cap'), res);
  res := kit_support_kit_save(rR, pg_temp.k('{"M": 6}', 1, 0), null, who);
  out := out || pg_temp.chk('kit: 6 T-shirts', pg_temp.no(res, 'Test 0051 Remark: at most 5 T-shirts'), res);
  res := kit_support_kit_save(rR, pg_temp.k('{"M": 1}', 6, 0), null, who);
  out := out || pg_temp.chk('kit: 6 kits', pg_temp.no(res, 'Test 0051 Remark: 0 to 5 kits'), res);
  res := kit_support_kit_save(rR, pg_temp.k('{"M": 1}', 1, 6), null, who);
  out := out || pg_temp.chk('kit: 6 SUPERHERO BIBs', pg_temp.no(res, 'Test 0051 Remark: 0 to 5 SUPERHERO BIBs'), res);
  res := kit_support_kit_save(rR, pg_temp.k('{}', 0, 0), null, who);
  out := out || pg_temp.chk('kit: nothing in it',
    pg_temp.no(res, 'Nothing in the kit: for no kit at all, untick BIB, T-shirt and kit in Registrations'), res);
  res := kit_support_kit_save(rR, pg_temp.k('{"M": 1}', 1, 0), repeat('x', 201), who);
  out := out || pg_temp.chk('kit: a long reason', pg_temp.no(res, 'The reason is at most 200 characters'), res);
  if kcat is not null then
    res := kit_support_kit_save(rK, pg_temp.k('{"M": 1}', 0, 1), null, who);
    out := out || pg_temp.chk('kit: a child gets no T-shirt', pg_temp.no(res, 'Test 0051 Kid is a child runner: no T-shirt'), res);
  end if;
  out := out || pg_temp.chk('kit: refusals changed nothing',
    (select kit_items is null and tshirt_size = 'M' and desk_remark_done_at is null from registrations where id = rR), null);

  -- The size swap shortcut.
  res := kit_support_kit_save(rR, pg_temp.k('{"L": 1}', 1, 0), null, who);
  out := out || pg_temp.chk('swap M → L: T-shirt size L, no saved kit, the remark closed with the change',
    pg_temp.yes(res, 'Saved: Test 0051 Remark collects T-shirt L · Kit. Send them to the desk.')
    and (select tshirt_size = 'L' and kit_items is null and desk_remark_done_by = who
                and desk_remark_done_note = 'T-shirt M → L' from registrations where id = rR)
    and kit_default_items(rR) = pg_temp.k('{"L": 1}', 1, 0)
    and exists (select 1 from kit_log where event_id = ev and action = 'support'
                and detail = 'kit ' || (select registration_code from registrations where id = rR) || ': T-shirt M → L'),
    res);
  res := kit_desk_order(ev, array[rOK, rR], 'TX', who);
  out := out || pg_temp.chk('desk: with the remark closed the order is made',
    (res->>'ok')::boolean and (select count(*) from kit_order_lines where order_id = (res->>'orderId')::uuid
                                and kind = 'tshirt' and size = 'L') = 1, res);
  perform kit_cancel_order((res->>'orderId')::uuid, 'test 0051', who);   -- frees TX1 again

  -- Ticks off, but a saved kit.
  out := out || pg_temp.chk('blocker: all ticks off = nothing to collect',
    kit_order_blocker(rT) like '%nothing to collect%', to_jsonb(kit_order_blocker(rT)));
  res := kit_support_kit_save(rT, pg_temp.k('{}', 1, 0), 'came for a kit', who);
  out := out || pg_temp.chk('blocker: a saved kit counts, not the ticks',
    pg_temp.yes(res, 'Saved: Test 0051 Ticks Off collects Kit. Send them to the desk.')
    and kit_order_blocker(rT) is null
    and (select kit_items = pg_temp.k('{}', 1, 0) from registrations where id = rT), res);
  res := kit_support_kit_save(rT, null, null, who);
  out := out || pg_temp.chk('back to the usual kit: nothing saved', pg_temp.yes(res, 'Back to the usual kit: Nothing')
    and (select kit_items is null from registrations where id = rT), res);

  -- -------------------------------------------------------------------------------------------- 3. Stock check
  perform kit_stock_set(ev, 'TS-L', 1, who);
  sL := pg_temp.sb(ev, 'tshirt', 'L', 4, true, la);
  res := kit_support_kit_save(rL3, pg_temp.k('{"L": 3}', 0, 0), null, who);
  out := out || pg_temp.chk('stock: 3 × L when 5 are free',
    pg_temp.yes(res, 'Saved: Test 0051 L3 collects T-shirt L × 3. Send them to the desk.'), res);
  res := kit_desk_order(ev, array[rL3], 'TX', who);
  oL3 := (res->>'orderId')::uuid;
  update kit_tasks set queued_at = now() + interval '1 hour' where order_id = oL3;   -- offered after the run's others
  st := kit_support_stock(ev);
  out := out || pg_temp.chk('stock: L = floor 1 + boxes 4 − 3 for the open order = 2 free; Corporate boxes out',
    st->'tshirt'->'L' = '{"floor": 1, "boxes": 4, "open": 3, "free": 2}'::jsonb
    and kit_expo_available(ev, 'tshirt', 'L') = 2 and not (st->>'corporateBoxes')::boolean, st);
  res := kit_support_kit_save(rL3, pg_temp.k('{"L": 1}', 0, 0), null, who);
  out := out || pg_temp.chk('stock: a runner in an open order',
    pg_temp.no(res, 'Test 0051 L3 is in open order ' || (select code from kit_orders where id = oL3) || ': cancel it first')
    and res->>'result' = 'in-order' and res->>'orderId' = oL3::text, res);
  res := kit_support_kit_save(rX, pg_temp.k('{"L": 3}', 0, 0), null, who);
  out := out || pg_temp.chk('stock: 3 more L refused with the numbers',
    pg_temp.no(res, 'Not enough T-shirt L: 2 free (floor 1 + boxes 4 − 3 for open orders); this kit needs 3 more'), res);
  res := kit_support_kit_save(rX, pg_temp.k('{"L": 2}', 0, 0), null, who);
  out := out || pg_temp.chk('stock: 2 L fit (M → L × 2 checks only L)',
    pg_temp.yes(res, 'Saved: Test 0051 X collects T-shirt L × 2. Send them to the desk.'), res);
  sCL := pg_temp.sb(ev, 'tshirt', 'L', 10, false, la);
  out := out || pg_temp.chk('stock: a Corporate box doesn''t count while the company packs',
    kit_expo_available(ev, 'tshirt', 'L') = 2 and kit_corp_packing(ev), null);
  update kit_orders set status = 'ready' where id = o;
  st := kit_support_stock(ev);
  out := out || pg_temp.chk('stock: it counts once every corporate order is packed',
    (st->'tshirt'->'L'->>'boxes')::int = 14 and (st->'tshirt'->'L'->>'free')::int = 12
    and (st->>'corporateBoxes')::boolean and not kit_corp_packing(ev), st);
  update kit_orders set status = 'picking' where id = o;

  -- -------------------------------------------------------------------------------------------- 4. Extras, T-shirt QR picking
  v_n := (select coalesce(sum(runners), 0) from kit_retail_need(ev) where item = 'kit');
  v_m := (select coalesce(sum(runners), 0) from kit_retail_need(ev) where item = 'tshirt' and size = 'M');
  res := kit_support_kit_save(rA, pg_temp.k('{"M": 2, "L": 1}', 2, 2), 'two shirts, two kits', who);
  out := out || pg_temp.chk('extras on an adult: saved',
    pg_temp.yes(res, 'Saved: Test 0051 Shirts collects T-shirt M × 2 · T-shirt L · Kit × 2 · 2 SUPERHERO BIBs. Send them to the desk.')
    and kit_default_items(rA) = pg_temp.k('{"M": 2, "L": 1}', 2, 2), res);
  out := out || pg_temp.chk('extras: the retail need follows (kit +2, T-shirt M +1)',
    (select coalesce(sum(runners), 0) from kit_retail_need(ev) where item = 'kit') = v_n + 2
    and (select coalesce(sum(runners), 0) from kit_retail_need(ev) where item = 'tshirt' and size = 'M') = v_m + 1, null);
  res := kit_desk_order(ev, array[rA], 'TX', who);
  oA := (res->>'orderId')::uuid;
  v_hole := pg_temp.hole(oA);
  out := out || pg_temp.chk('extras: the desk''s order has 3 T-shirt lines, 2 kits, 2 SUPERHERO BIBs',
    (res->>'ok')::boolean
    and (select count(*) from kit_order_lines where order_id = oA and kind = 'tshirt') = 3
    and (select bags_by_runner->>(rA::text) = '2' and heroes_by_runner->>(rA::text) = '2' from kit_orders where id = oA),
    res);
  select id into tA from kit_tasks where order_id = oA and kind = 'tshirt';
  perform kit_picker_set_active(ev, pts, 'Test 0051 Ts', true, array['tshirt']);
  out := out || pg_temp.chk('QR: the T-shirt task offered to the T-shirt picker',
    (select status = 'offered' and picker_id = (select id from kit_pickers where event_id = ev and email = pts)
     from kit_tasks where id = tA), null);
  res := kit_expo_scan(tA, 'T0051-M', pts);
  out := out || pg_temp.chk('QR: before accepting refused', pg_temp.no(res, 'Accept the task first'), res);
  perform kit_accept_task(tA, pts);
  res := kit_expo_scan(tA, 'ts-m', pts);
  out := out || pg_temp.chk('QR: the bin label refused',
    res->>'result' = 'bin-label' and pg_temp.no(res, 'Scan the shirt''s QR, not the bin label')
    and res->>'hint' = 'Each shirt has a QR on its tag.' and pg_temp.cnt(ev, 'TS-M') = 10, res);
  res := kit_expo_scan(tA, ' t0051-m ', pts);
  out := out || pg_temp.chk('QR: an M picked, TS-M 9',
    res->>'result' = 'shirt' and pg_temp.yes(res, 'Size M: 1 of 2 picked') and res->>'hint' = 'Next: another size M'
    and pg_temp.cnt(ev, 'TS-M') = 9, res);
  res := kit_expo_scan(tA, 'T0051-M', pts);
  out := out || pg_temp.chk('QR: the second M, TS-M 8, next L',
    pg_temp.yes(res, 'Size M: 2 of 2 picked') and res->>'hint' = 'Next: size L' and pg_temp.cnt(ev, 'TS-M') = 8, res);
  res := kit_expo_scan(tA, 'T0051-M', pts);
  out := out || pg_temp.chk('QR: a third M refused',
    res->>'result' = 'not-needed' and pg_temp.no(res, 'This order needs no more size M') and res->>'hint' = 'Put it back.'
    and pg_temp.cnt(ev, 'TS-M') = 8, res);
  res := kit_expo_scan(tA, 'T0051-XS', pts);
  out := out || pg_temp.chk('QR: a size the order doesn''t need refused',
    res->>'result' = 'not-needed' and pg_temp.no(res, 'This order needs no more size XS'), res);
  res := kit_expo_scan(tA, 'NOPE-0051', pts);
  out := out || pg_temp.chk('QR: an unknown code refused',
    res->>'result' = 'unknown-shirt' and pg_temp.no(res, 'Unknown T-shirt code: learn it in Stock & desks')
    and res->>'hint' = 'Put it back and tell the supervisor.', res);
  res := kit_expo_scan(tA, v_hole, pts);
  out := out || pg_temp.chk('QR: the pigeonhole before everything is picked (0035)', res->>'result' = 'not-all-picked', res);
  res := kit_expo_scan(tA, case when v_hole = 'TX5' then 'TX4' else 'TX5' end, pts);
  out := out || pg_temp.chk('QR: another pigeonhole (0035)', res->>'result' = 'wrong-pigeonhole', res);
  res := kit_expo_scan(tA, 'T0051-L', pts);
  out := out || pg_temp.chk('QR: the L, TS-L 0, then the pigeonhole',
    pg_temp.yes(res, 'Size L: 1 of 1 picked') and res->>'hint' = 'All picked: scan pigeonhole ' || v_hole || '.'
    and pg_temp.cnt(ev, 'TS-L') = 0, res);
  res := kit_expo_scan(tA, v_hole, pts);
  out := out || pg_temp.chk('QR: put away, the order ready',
    res->>'result' = 'done' and (select status from kit_orders where id = oA) = 'ready', res);

  -- The saved kit at handover: 2 kits, 2 SUPERHERO BIBs.
  b0 := pg_temp.cnt(ev, 'BAG-TX');
  res := kit_expo_handover(ev, v_hole, 'BAG-TX', 1, 'TEST 0051 HERO', 2,
                           (select registration_code from registrations where id = rA), who);
  out := out || pg_temp.chk('handover: 1 kit scan for 2 refused', pg_temp.no(res, 'This order needs 2 bags, not 1'), res);
  res := kit_expo_handover(ev, v_hole, 'BAG-TX', 2, 'TEST 0051 HERO', 2,
                           (select registration_code from registrations where id = rA), who);
  out := out || pg_temp.chk('handover: 2 kits and 2 SUPERHERO BIBs handed over',
    (res->>'ok')::boolean and (res->>'bags')::int = 2 and (res->>'heroes')::int = 2
    and pg_temp.cnt(ev, 'BAG-TX') = b0 - 2, res);

  -- A BIB task passes through to 0035.
  res := kit_desk_order(ev, array[rB], 'TX', who);
  oB := (res->>'orderId')::uuid;
  select id into tB from kit_tasks where order_id = oB and kind = 'bib';
  perform kit_picker_set_active(ev, pbib, 'Test 0051 Bib', true, array['bib']);
  perform kit_accept_task(tB, pbib);
  res := kit_expo_scan(tB, (select bin_code from kit_order_lines where task_id = tB limit 1), pbib);
  out := out || pg_temp.chk('QR: a BIB task''s bin opens as before (0035)', res->>'result' = 'opened', res);

  -- -------------------------------------------------------------------------------------------- 5. Refills
  sM  := pg_temp.sb(ev, 'tshirt', 'M', 20, true, la);
  sMw := pg_temp.sb(ev, 'tshirt', 'M', 5, true, null);
  sBot := pg_temp.sb(ev, 'bottle', null, 10, true, la);
  sC  := pg_temp.sb(ev, 'tshirt', 'M', 10, false, la);
  sE  := pg_temp.sb(ev, 'tshirt', 'M', 3, true, la);
  update kit_stock_boxes set status = 'empty', qty_left = 0 where code = sE;
  sXXXL := pg_temp.sb(ev, 'tshirt', 'XXXL', 5, true, la);
  delete from kit_stock where event_id = ev and code = 'TS-XXXL';
  insert into kit_stock_boxes (event_id, code, item, qty_in, qty_left, for_expo, location_id, put_away_at, created_by)
  values (ev, sK, 'kit', 6, 6, true, loc, now(), who);
  if kcat is not null then sHr := pg_temp.sb(ev, 'superhero', null, 10, true, la); end if;

  res := kit_refill_box(ev, 'SB-999999', null, 1, prs);
  out := out || pg_temp.chk('refill: unknown', pg_temp.no(res, 'Unknown stock box SB-999999'), res);
  res := kit_refill_box(ev, sBot, null, 1, prs);
  out := out || pg_temp.chk('refill: a bottle box',
    pg_temp.no(res, sBot || ' holds Bottles: only T-shirt, kit and SUPERHERO BIB boxes refill the floor'), res);
  res := kit_refill_box(ev, sMw, null, 1, prs);
  out := out || pg_temp.chk('refill: not put away', pg_temp.no(res, sMw || ' isn''t put away yet: put it away first'), res);
  res := kit_refill_box(ev, sE, null, 1, prs);
  out := out || pg_temp.chk('refill: empty', pg_temp.no(res, sE || ' is empty'), res);
  res := kit_refill_box(ev, sC, null, 1, prs);
  out := out || pg_temp.chk('refill: Corporate while the company packs',
    pg_temp.no(res, sC || ' is Corporate stock: refills take Retail boxes until every corporate order is packed'), res);
  res := kit_refill_box(ev, sXXXL, null, 1, prs);
  out := out || pg_temp.chk('refill: no floor count for the size',
    pg_temp.no(res, 'No floor count TS-XXXL yet: an admin sets up the desks in Stock & desks'), res);
  res := kit_refill_box(ev, sK, null, 1, prs);
  out := out || pg_temp.chk('refill: a kit box needs the desk''s kit stack', pg_temp.no(res, 'Scan the desk''s kit stack (BAG-A)'), res);
  res := kit_refill_box(ev, sK, 'BAG-ZZ', 1, prs);
  out := out || pg_temp.chk('refill: not a kit stack', pg_temp.no(res, 'BAG-ZZ isn''t a desk''s kit stack'), res);
  res := kit_refill_box(ev, sK, 'TS-M', 1, prs);
  out := out || pg_temp.chk('refill: a T-shirt count isn''t a kit stack', pg_temp.no(res, 'TS-M isn''t a desk''s kit stack'), res);
  if kcat is not null then
    res := kit_refill_box(ev, sHr, null, 1, prs);
    out := out || pg_temp.chk('refill: a SUPERHERO box needs the desk''s stack',
      pg_temp.no(res, 'Scan the desk''s SUPERHERO stack (KID-A)'), res);
    res := kit_refill_box(ev, sHr, 'BAG-TX', 1, prs);
    out := out || pg_temp.chk('refill: a kit stack isn''t a SUPERHERO stack',
      pg_temp.no(res, 'BAG-TX isn''t a desk''s SUPERHERO stack'), res);
  end if;
  res := kit_refill_box(ev, sM, null, 0, prs);
  out := out || pg_temp.chk('refill: 0', pg_temp.no(res, 'Type how many'), res);
  res := kit_refill_box(ev, sM, null, 21, prs);
  out := out || pg_temp.chk('refill: more than the box', pg_temp.no(res, sM || ' has only 20 left'), res);
  out := out || pg_temp.chk('refill: refusals changed nothing',
    not exists (select 1 from kit_refills where event_id = ev)
    and (select qty_left from kit_stock_boxes where code = sM) = 20, null);

  h0 := kit_retail_have(ev, 'tshirt', 'M');
  k0 := kit_retail_have(ev, 'kit', null);
  perform kit_stock_set(ev, 'TS-M', 3, who);
  res := kit_refill_box(ev, ' ' || lower(sM) || ' ', null, 5, prs);
  out := out || pg_temp.chk('refill: 5 T-shirts M, still low',
    pg_temp.yes(res, 'TS-M +5 from ' || sM || ': now 8') and (res->>'count')::int = 8
    and (res->>'alertOpen')::boolean and (res->>'boxLeft')::int = 15
    and (select qty_left = 15 and status = 'stock' from kit_stock_boxes where code = sM)
    and exists (select 1 from kit_refills where stock_box_id = (select id from kit_stock_boxes where code = sM)
                and floor_code = 'TS-M' and qty = 5 and refilled_by = prs)
    and exists (select 1 from kit_log where event_id = ev and action = 'stock'
                and detail = 'refill TS-M +5 from ' || sM || ' = 8'), res);
  res := kit_refill_box(ev, sM, null, 15, prs);
  out := out || pg_temp.chk('refill: the whole box, the box empty, the alert resolved',
    pg_temp.yes(res, 'TS-M +15 from ' || sM || ': now 23') and not (res->>'alertOpen')::boolean
    and (select qty_left = 0 and status = 'empty' from kit_stock_boxes where code = sM)
    and not pg_temp.alert_open(ev, 'TS-M'), res);
  out := out || pg_temp.chk('refill: what Retail holds of T-shirt M is unchanged',
    kit_retail_have(ev, 'tshirt', 'M') = h0, jsonb_build_object('before', h0, 'after', kit_retail_have(ev, 'tshirt', 'M')));
  if kcat is not null then
    kid0 := pg_temp.cnt(ev, 'KID-TX');
    res := kit_refill_box(ev, sHr, ' kid-tx ', 3, prs);
    out := out || pg_temp.chk('refill: 3 SUPERHERO BIBs to KID-TX',
      pg_temp.yes(res, 'KID-TX +3 from ' || sHr || ': now ' || (kid0 + 3)), res);
  end if;
  b0 := pg_temp.cnt(ev, 'BAG-TX');
  res := kit_refill_box(ev, sK, ' bag-tx ', 4, prs);
  out := out || pg_temp.chk('refill: 4 kits to BAG-TX; kits held unchanged',
    pg_temp.yes(res, 'BAG-TX +4 from ' || sK || ': now ' || (b0 + 4)) and kit_retail_have(ev, 'kit', null) = k0, res);

  res := kit_refill_undo(ev, pts);
  out := out || pg_temp.chk('undo: someone else''s refill isn''t theirs', pg_temp.no(res, 'Nothing to undo'), res);
  res := kit_refill_undo(ev, prs);
  out := out || pg_temp.chk('undo: the kits back in the box',
    pg_temp.yes(res, 'Undone: 4 back in ' || sK || '. BAG-TX now ' || b0)
    and (select qty_left = 6 and status = 'stock' from kit_stock_boxes where code = sK)
    and pg_temp.cnt(ev, 'BAG-TX') = b0
    and (select undone_by = prs and undone_at is not null from kit_refills
         where stock_box_id = (select id from kit_stock_boxes where code = sK)), res);
  if kcat is not null then
    res := kit_refill_undo(ev, prs);
    out := out || pg_temp.chk('undo: the SUPERHERO BIBs back', pg_temp.yes(res, 'Undone: 3 back in ' || sHr || '. KID-TX now ' || kid0), res);
  end if;
  perform kit_stock_set(ev, 'TS-M', 10, who);
  res := kit_refill_undo(ev, prs);
  out := out || pg_temp.chk('undo: the floor holds less than the refill',
    pg_temp.no(res, 'TS-M has only 10 now: an admin corrects the counts in Stock & desks'), res);
  update kit_refills set refilled_at = refilled_at - interval '16 minutes' where event_id = ev and refilled_by = prs;
  res := kit_refill_undo(ev, prs);
  out := out || pg_temp.chk('undo: after 15 minutes, nothing', pg_temp.no(res, 'Nothing to undo'), res);

  update kit_orders set status = 'ready' where id = o;
  res := kit_refill_box(ev, sC, null, 2, prs);
  out := out || pg_temp.chk('refill: a Corporate box once every corporate order is packed',
    pg_temp.yes(res, 'TS-M +2 from ' || sC || ': now 12'), res);
  update kit_orders set status = 'picking' where id = o;

  sM2 := pg_temp.sb(ev, 'tshirt', 'M', 10, true, la, interval '5 minutes');
  sM3 := pg_temp.sb(ev, 'tshirt', 'M', 10, true, la, interval '3 minutes');
  sM4 := pg_temp.sb(ev, 'tshirt', 'M', 10, true, la, interval '1 minute');
  h1 := kit_retail_have(ev, 'tshirt', 'M');
  perform kit_refill_box(ev, sM2, null, 5, prs);
  out := out || pg_temp.chk('refill: a refill keeps what Retail holds', kit_retail_have(ev, 'tshirt', 'M') = h1, null);
  res := kit_refill_sources(ev, 'ts-m');
  out := out || pg_temp.chk('sources: the open box first, then the newest put away; no Corporate, empty or waiting box',
    (select jsonb_agg(x->>'code') from jsonb_array_elements(res) x) = jsonb_build_array(sM2, sM4, sM3)
    and (res->0->>'open')::boolean and not (res->1->>'open')::boolean and (res->0->>'qty')::int = 5
    and res->0->>'location' is not null and (res->0->>'retail')::boolean, res);
  res := kit_refill_sources(ev, 'TS-NOPE');
  out := out || pg_temp.chk('sources: an unknown floor code', res = '[]'::jsonb, res);
  res := kit_stock_box_retail(ev, sM2, false, who);
  out := out || pg_temp.chk('move: a box refilled from is open',
    pg_temp.no(res, sM2 || ' is already open: only an unopened box moves between Retail and Corporate'), res);

  -- -------------------------------------------------------------------------------------------- 6. Corporate SUPERHERO BIBs
  res := kit_corp_heroes(oA, 1, who);
  out := out || pg_temp.chk('heroes: not a corporate order', pg_temp.no(res, 'Not a corporate order'), res);
  res := kit_corp_heroes(o, -1, who);
  out := out || pg_temp.chk('heroes: -1', pg_temp.no(res, 'SUPERHERO BIBs: 0 to 1000'), res);
  res := kit_corp_heroes(o, null, who);
  out := out || pg_temp.chk('heroes: empty', pg_temp.no(res, 'SUPERHERO BIBs: 0 to 1000'), res);
  res := kit_corp_heroes(o, 0, who);
  out := out || pg_temp.chk('heroes: 0 unchanged', pg_temp.yes(res, ocode || ' already has 0 SUPERHERO BIBs'), res);
  perform kit_picker_set_active(ev, pbib2, 'Test 0051 Bib 2', true, array['bib']);
  res := kit_corp_heroes(o, 2, who);
  select id into tH from kit_tasks where order_id = o and kind = 'superhero';
  out := out || pg_temp.chk('heroes: 0 → 2, a new task offered to a free BIB picker, an edit need, logged',
    pg_temp.yes(res, ocode || ': 0 → 2 SUPERHERO BIBs. 2 to pack: a new SUPERHERO BIB task')
    and kit_corp_due(o, 'superhero', null) = 2
    and exists (select 1 from kit_order_needs where order_id = o and item = 'superhero' and source = 'edit' and qty = 2)
    and (select status = 'offered' and picker_id = (select id from kit_pickers where event_id = ev and email = pbib2)
         from kit_tasks where id = tH)
    and exists (select 1 from kit_log where event_id = ev and action = 'corp-heroes' and detail = ocode || ' ' || grp || ': 0 → 2'),
    res);
  res := kit_corp_heroes(o, 3, who);
  out := out || pg_temp.chk('heroes: 2 → 3 into the open task',
    pg_temp.yes(res, ocode || ': 2 → 3 SUPERHERO BIBs. 1 to pack: added to the open SUPERHERO BIB task')
    and kit_corp_due(o, 'superhero', null) = 3
    and (select count(*) from kit_tasks where order_id = o and kind = 'superhero') = 1, res);
  perform kit_accept_task(tH, pbib2);
  sH := pg_temp.sb(ev, 'superhero', null, 10, false, la);
  res := kit_corp_box_new(tH, 'T51', pbib2);
  hb := res->'box'->>'code';
  perform kit_corp_box_label(tH, hb, pbib2);
  perform kit_corp_source(tH, sH, pbib2);
  perform kit_corp_add(tH, 1, null, pbib2);
  res := kit_corp_box_close(tH, 'T51', pbib2);
  mf := res->'manifest'->>'code';
  res := kit_corp_box_check(tH, mf, hb, pbib2);
  out := out || pg_temp.chk('heroes: 1 packed', pg_temp.yes(res, hb || ' packed'), res);
  res := kit_corp_heroes(o, 0, who);
  out := out || pg_temp.chk('heroes: below what is packed refused',
    pg_temp.no(res, ocode || ' has 1 SUPERHERO BIB packed: 1 is the least'), res);
  res := kit_corp_heroes(o, 1, who);
  out := out || pg_temp.chk('heroes: 3 → 1, the newest needs lowered first',
    pg_temp.yes(res, ocode || ': 3 → 1 SUPERHERO BIB') and kit_corp_due(o, 'superhero', null) = 1
    and (select count(*) from kit_order_needs where order_id = o and item = 'superhero') = 1, res);
  res := kit_corp_zone(tH, pbib2);
  zn := res->>'zone';
  res := kit_corp_drop(tH, zn, hb, pbib2);
  out := out || pg_temp.chk('heroes: the box dropped finishes the task; the pack tasks keep the order packing',
    res->>'result' = 'task_done' and (select status from kit_tasks where id = tH) = 'done'
    and (select status from kit_orders where id = o) = 'picking', res);
  res := kit_corp_heroes(o, 2, who);
  select id into tH2 from kit_tasks where order_id = o and kind = 'superhero' and id <> tH;
  out := out || pg_temp.chk('heroes: 1 → 2 after the task is done: a new task',
    pg_temp.yes(res, ocode || ': 1 → 2 SUPERHERO BIBs. 1 to pack: a new SUPERHERO BIB task') and tH2 is not null, res);
  res := kit_corp_heroes(o, 1, who);
  out := out || pg_temp.chk('heroes: 2 → 1: the new task has nothing to pack, cancelled, its picker free',
    pg_temp.yes(res, ocode || ': 2 → 1 SUPERHERO BIB. The SUPERHERO BIB task is cancelled: nothing left to pack')
    and (select status from kit_tasks where id = tH2) = 'cancelled'
    and (select current_task_id is null from kit_pickers where event_id = ev and email = pbib2), res);
  update kit_orders set status = 'fulfilled', fulfilled_at = now() where id = o;
  update registrations set checked_in = true, checked_in_at = now() where id in (rC1, rC2, rC3);
  res := kit_corp_heroes(o, 2, who);
  out := out || pg_temp.chk('heroes: a handed-over order goes back to packing, its runners stay collected',
    (res->>'ok')::boolean and (select status from kit_orders where id = o) = 'picking'
    and (select bool_and(checked_in) from registrations where id in (rC1, rC2, rC3)), res);

  -- -------------------------------------------------------------------------------------------- 7. Remarks list
  perform admin_set_remarks(rQ, null, 'Bring ID, wants no T-shirt', who);
  perform admin_set_remarks(rS, 'Pin the BIB for them', null, who);
  perform admin_set_remarks(rC1, null, 'Check sizes', who);
  res := kit_support_remarks(ev, 'open');
  out := out || pg_temp.chk('list: open has the open remark with its kit and no order; not the closed one',
    exists (select 1 from jsonb_array_elements(res->'rows') x
            where x->>'id' = rQ::text and (x->'desk'->>'open')::boolean and x->'desk'->>'text' = 'Bring ID, wants no T-shirt'
              and x->'kit' = pg_temp.k('{"M": 1}', 1, 0) and x->'order' = 'null'::jsonb
              and x->>'name' = 'Test 0051 Queue' and x->>'channel' = 'expo')
    and not exists (select 1 from jsonb_array_elements(res->'rows') x where x->>'id' = rR::text)
    and (res->>'open')::int = (select count(*) from registrations where event_id = ev and payment_status = 'paid'
                               and nullif(trim(coalesce(desk_remark, '')), '') is not null and desk_remark_done_at is null),
    res);
  res := kit_support_remarks(ev, 'closed');
  out := out || pg_temp.chk('list: closed has the swap with its note',
    exists (select 1 from jsonb_array_elements(res->'rows') x
            where x->>'id' = rR::text and not (x->'desk'->>'open')::boolean
              and x->'desk'->>'note' = 'T-shirt M → L' and x->'desk'->>'doneBy' = who), res);
  res := kit_support_remarks(ev, 'all');
  select min(n) filter (where x->>'id' = rS::text), max(n) filter (where x->>'id' in (rQ::text, rR::text))
  into v_n, v_m
  from jsonb_array_elements(res->'rows') with ordinality t(x, n);
  out := out || pg_temp.chk('list: all, the special-only remark last, read only; no phones',
    v_n > v_m
    and exists (select 1 from jsonb_array_elements(res->'rows') x
                where x->>'id' = rS::text and x->'desk' = 'null'::jsonb and x->'special'->>'text' = 'Pin the BIB for them'
                  and not (x->'special'->>'done')::boolean)
    and res::text not like '%"phone"%', jsonb_build_object('special', v_n, 'desk', v_m));
  res := kit_support_kit_save(rQ, pg_temp.k('{}', 1, 0), null, who);
  out := out || pg_temp.chk('beforehand: the kit changed before the runner comes, the remark closed',
    pg_temp.yes(res, 'Saved: Test 0051 Queue collects Kit. Send them to the desk.')
    and (select desk_remark_done_note = 'T-shirt M 1 → 0' from registrations where id = rQ), res);
  res := kit_desk_order(ev, array[rQ], 'TX', who);
  oQ := (res->>'orderId')::uuid;
  out := out || pg_temp.chk('beforehand: the desk orders with no refusal and the saved kit',
    (res->>'ok')::boolean and not exists (select 1 from kit_order_lines where order_id = oQ)
    and (select bags_by_runner->>(rQ::text) = '1' and status = 'ready' from kit_orders where id = oQ), res);
  res := kit_support_remark_close(rC1, 'Told HR', who);
  out := out || pg_temp.chk('list: a corporate runner''s remark closes with a note',
    pg_temp.yes(res, 'Remark closed')
    and (select desk_remark_done_note = 'Told HR' from registrations where id = rC1), res);

  -- -------------------------------------------------------------------------------------------- 8. Rights
  select coalesce(jsonb_agg(fn.sig), '[]') into res from (values
    ('kit_expo_scan(uuid, text, text)'),
    ('kit_desk_order(uuid, uuid[], text, text)'),
    ('kit_default_items(uuid)'),
    ('kit_order_blocker(uuid)'),
    ('kit_kit_text(jsonb)'),
    ('kit_kit_diff(jsonb, jsonb)'),
    ('kit_support_check_items(uuid, jsonb)'),
    ('kit_expo_available(uuid, text, text)'),
    ('kit_support_stock(uuid)'),
    ('kit_support_kit_save(uuid, jsonb, text, text)'),
    ('kit_support_remark_close(uuid, text, text)'),
    ('kit_support_remarks(uuid, text)'),
    ('kit_desk_remark_reopen()'),
    ('kit_corp_packing(uuid)'),
    ('kit_refill_sources(uuid, text)'),
    ('kit_refill_box(uuid, text, text, int, text)'),
    ('kit_refill_undo(uuid, text)'),
    ('kit_retail_have(uuid, text, text)'),
    ('kit_stock_box_retail(uuid, text, boolean, text)'),
    ('kit_corp_heroes(uuid, int, text)')) fn(sig)
  where case when to_regprocedure(fn.sig) is null then true
             else not has_function_privilege('service_role', fn.sig, 'execute')
                  or has_function_privilege('anon', fn.sig, 'execute')
                  or has_function_privilege('authenticated', fn.sig, 'execute') end;
  out := out || pg_temp.chk('the new and replaced functions: service role only (20)', res = '[]'::jsonb, res);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
