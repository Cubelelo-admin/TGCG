-- Test script for 0037_kit_flow_v2.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It checks:
--   - kit_setup_desks: a test desk TQ gets TQ1-TQ3 (small) + TQ4 (large), every other pigeonhole is
--     retired, a second run changes nothing; stock boxes BAG-TQ and TS-<size> are seeded
--   - settings 40 / 30 / 30% give alert levels 12 T-shirts and 9 bags; an empty box has an open alert
--   - cartons: bad size / count refused; refills refused for the wrong kind, the wrong size, an
--     unknown carton or box and a used carton; a good refill (codes in either order) adds the
--     carton's quantity and resolves the alert
--   - a new order has a BIB task and a T-shirt task, no pack task or pack line, and never lands in a
--     retired pigeonhole
--   - T-shirt counts: a pick takes one off the size box, a decline puts it back, a cancelled order
--     puts it back; a picker's "bin empty" flag is resolved by the next refill
--   - kit_handover: wrong bag box, wrong bag count and a QR that isn't in the order are refused and
--     change nothing; the right three scans (lower case, spaces) hand over, take the bag off BAG-TQ,
--     record a done pack line, check the runner in and free the pigeonhole
--   - corrections below the level raise the alert; a lower alert level resolves it
-- It uses one or two real paid expo runners (not collected, not in an order) at the test desk TQ and
-- three test pickers (@test.local). Then it RAISES AN ERROR ON PURPOSE: the error message is the test
-- report, and raising it rolls back every change (pigeonholes, stock, cartons, orders, pickers, log).
-- The order and carton number sequences skip a few numbers.
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed". Paste it back to Claude.
-- Run it while no real picker is active and no order is being picked.

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

create or replace function pg_temp.cnt(p_event uuid, p_code text)
returns int language sql as $$
  select count from kit_stock where event_id = p_event and code = p_code
$$;

create or replace function pg_temp.alert_open(p_event uuid, p_code text)
returns boolean language sql as $$
  select exists (select 1 from kit_bin_alerts where event_id = p_event and bin_code = p_code and status = 'open')
$$;

-- The email of the picker a task is with (null when queued).
create or replace function pg_temp.holder(p_task uuid)
returns text language sql as $$
  select p.email from kit_tasks k left join kit_pickers p on p.id = k.picker_id where k.id = p_task
$$;

do $$
declare
  ev uuid;
  a uuid;
  b uuid;
  res jsonb;
  v_code text;      -- runner a's registration code (their QR)
  v_bib text;
  v_size text;      -- runner a's T-shirt size, e.g. M
  v_ts text;        -- TS-M
  v_other text;     -- another size, for the wrong-size carton
  v_bsize text;     -- runner b's T-shirt box
  v_order uuid;
  v_bt uuid;        -- BIB task
  v_tt uuid;        -- T-shirt task
  v_tp text;        -- who holds the T-shirt task
  v_bib_bin text;
  v_ct1 text;       -- T-shirt cartons of a's size
  v_ct2 text;
  v_cb text;        -- bag carton
  v_cx text;        -- T-shirt carton of another size
  v_station text;
  v_n int;
  out text := '';
  fails int;
begin
  -- 1. One paid expo runner with a numeric BIB, a T-shirt and a registration code; a quiet floor
  select r.id into a from registrations r
  where r.payment_status = 'paid' and r.kit_channel = 'expo' and r.registration_code is not null
    and r.bib_number ~ '^\d+$' and r.tshirt_size is not null
    and kit_order_blocker(r.id) is null
  order by r.created_at limit 1;
  if a is null then
    raise exception 'TEST REPORT: cannot run, no eligible expo runner';
  end if;
  select event_id, registration_code, bib_number, upper(tshirt_size) into ev, v_code, v_bib, v_size
  from registrations where id = a;
  v_ts := 'TS-' || v_size;
  v_other := case when v_size = 'XXXL' then 'XS' else 'XXXL' end;
  select r.id into b from registrations r
  where r.event_id = ev and r.id <> a and r.payment_status = 'paid' and r.kit_channel = 'expo'
    and r.tshirt_size is not null and kit_order_blocker(r.id) is null
  order by r.created_at limit 1;
  if exists (select 1 from kit_pickers where event_id = ev and active) then
    raise exception 'TEST REPORT: cannot run, a picker is active (pause everyone first)';
  end if;
  if exists (select 1 from kit_tasks k join kit_orders o on o.id = k.order_id
             where o.event_id = ev and k.status in ('queued', 'offered', 'accepted')) then
    raise exception 'TEST REPORT: cannot run, an order is being picked (finish or cancel it first)';
  end if;

  -- 2. Desks
  res := kit_setup_desks(ev, array['tq'], 3, 'test');
  out := out || pg_temp.chk('setup TQ: 4 pigeonholes added', (res->>'ok')::boolean and (res->>'added')::int = 4, res);
  out := out || pg_temp.chk('TQ1-TQ3 small, TQ4 large, station TQ',
    (select string_agg(label || ':' || size, ',' order by label) from kit_pigeonholes
     where event_id = ev and station = 'TQ') = 'TQ1:small,TQ2:small,TQ3:small,TQ4:large', null);
  out := out || pg_temp.chk('every other pigeonhole retired',
    not exists (select 1 from kit_pigeonholes where event_id = ev and retired_at is null and station <> 'TQ'), null);
  res := kit_setup_desks(ev, array['TQ'], 3, 'test');
  out := out || pg_temp.chk('second run: nothing added or retired',
    (res->>'added')::int = 0 and (res->>'retired')::int = 0, res);
  out := out || pg_temp.chk('stock boxes BAG-TQ and ' || v_ts || ' seeded',
    pg_temp.cnt(ev, 'BAG-TQ') is not null and pg_temp.cnt(ev, v_ts) is not null, null);
  out := out || pg_temp.chk('bad desk name refused', not (kit_setup_desks(ev, array['A1'], 3, 'test')->>'ok')::boolean, null);

  -- 3. Settings and alert levels
  res := kit_stock_save_settings(ev, 40, 30, 30, 'test');
  out := out || pg_temp.chk('settings 40 / 30 / 30% saved', (res->>'ok')::boolean, res);
  out := out || pg_temp.chk('alert levels: 12 T-shirts, 9 bags',
    kit_stock_threshold(ev, 'tshirt') = 12 and kit_stock_threshold(ev, 'bag') = 9, null);
  out := out || pg_temp.chk('alert level 0% refused', not (kit_stock_save_settings(ev, 40, 30, 0, 'test')->>'ok')::boolean, null);
  perform kit_stock_set(ev, v_ts, 0, 'test');
  perform kit_stock_set(ev, 'BAG-TQ', 0, 'test');
  out := out || pg_temp.chk('empty boxes have an open alert',
    pg_temp.alert_open(ev, v_ts) and pg_temp.alert_open(ev, 'BAG-TQ'), null);

  -- 4. Cartons
  res := kit_create_cartons(ev, 'tshirt', lower(v_size), 40, 2, 'test');
  out := out || pg_temp.chk('2 T-shirt cartons of 40', (res->>'ok')::boolean and jsonb_array_length(res->'codes') = 2, res);
  v_ct1 := res->'codes'->>0;
  v_ct2 := res->'codes'->>1;
  res := kit_create_cartons(ev, 'bag', null, 30, 1, 'test');
  out := out || pg_temp.chk('1 bag carton of 30', (res->>'ok')::boolean, res);
  v_cb := res->'codes'->>0;
  res := kit_create_cartons(ev, 'tshirt', v_other, 10, 1, 'test');
  v_cx := res->'codes'->>0;
  out := out || pg_temp.chk('carton codes look like CT-000123', v_ct1 ~ '^CT-\d{6}$' and v_cb ~ '^CT-\d{6}$', null);
  out := out || pg_temp.chk('bad size refused', not (kit_create_cartons(ev, 'tshirt', 'Q', 40, 1, 'test')->>'ok')::boolean, null);
  out := out || pg_temp.chk('0 cartons refused', not (kit_create_cartons(ev, 'bag', null, 30, 0, 'test')->>'ok')::boolean, null);

  -- 5. Refills
  res := kit_refill(ev, v_cb, v_ts, 'r@test.local');
  out := out || pg_temp.chk('bag carton into a T-shirt box: wrong box', not (res->>'ok')::boolean and res->>'message' like 'Wrong box%', res);
  res := kit_refill(ev, v_ct1, 'BAG-TQ', 'r@test.local');
  out := out || pg_temp.chk('T-shirt carton into a bag box: wrong box', not (res->>'ok')::boolean, res);
  res := kit_refill(ev, v_cx, v_ts, 'r@test.local');
  out := out || pg_temp.chk('carton of another size: wrong box', not (res->>'ok')::boolean, res);
  res := kit_refill(ev, 'CT-999999', v_ts, 'r@test.local');
  out := out || pg_temp.chk('unknown carton refused', not (res->>'ok')::boolean and res->>'message' like 'Unknown carton%', res);
  res := kit_refill(ev, v_ct1, 'TS-NOPE', 'r@test.local');
  out := out || pg_temp.chk('unknown box refused', not (res->>'ok')::boolean and res->>'message' like 'Unknown box%', res);
  out := out || pg_temp.chk('refused refills changed nothing',
    pg_temp.cnt(ev, v_ts) = 0 and pg_temp.cnt(ev, 'BAG-TQ') = 0
    and not exists (select 1 from kit_cartons where event_id = ev and status = 'used'
                    and code in (v_ct1, v_ct2, v_cb, v_cx)), null);
  res := kit_refill(ev, lower(v_ts), lower(v_ct1), 'R@test.local');   -- box first, lower case
  out := out || pg_temp.chk('refill ' || v_ts || ' (box scanned first): 40, alert resolved',
    (res->>'ok')::boolean and (res->>'count')::int = 40 and not (res->>'alertOpen')::boolean
    and not pg_temp.alert_open(ev, v_ts), res);
  out := out || pg_temp.chk('carton marked used into ' || v_ts,
    (select status = 'used' and used_into = v_ts and used_by = 'r@test.local' from kit_cartons where code = v_ct1), null);
  res := kit_refill(ev, v_ct1, v_ts, 'r@test.local');
  out := out || pg_temp.chk('same carton again refused', not (res->>'ok')::boolean and pg_temp.cnt(ev, v_ts) = 40, res);
  res := kit_refill(ev, v_cb, 'BAG-TQ', 'r@test.local');
  out := out || pg_temp.chk('refill BAG-TQ: 30, alert resolved',
    (res->>'ok')::boolean and pg_temp.cnt(ev, 'BAG-TQ') = 30 and not pg_temp.alert_open(ev, 'BAG-TQ'), res);

  -- 6. A retired pigeonhole is never used
  select station into v_station from kit_pigeonholes where event_id = ev and retired_at is not null limit 1;
  if v_station is not null and b is not null then
    res := kit_create_order(ev, array[b], v_station, 'test');
    out := out || pg_temp.chk('order at a retired desk (' || v_station || ') refused', not (res->>'ok')::boolean, res);
  else
    out := out || E'\nSKIP order at a retired desk (no retired pigeonhole or no second runner)';
  end if;

  -- 7. The order: BIB + T-shirt, no pack
  perform kit_picker_set_active(ev, 'p1@test.local', 'P1', true, array['bib']);
  perform kit_picker_set_active(ev, 'p2@test.local', 'P2', true, array['tshirt']);
  perform kit_picker_set_active(ev, 'p3@test.local', 'P3', true, array['tshirt']);
  res := kit_create_order(ev, array[a], 'TQ', 'test');
  out := out || pg_temp.chk('order created in TQ1', (res->>'ok')::boolean and res->>'crate' = 'TQ1', res);
  v_order := (res->>'orderId')::uuid;
  out := out || pg_temp.chk('tasks: bib + tshirt only',
    (select string_agg(kind, ',' order by kind) from kit_tasks where order_id = v_order) = 'bib,tshirt', null);
  out := out || pg_temp.chk('no pack line', not exists (select 1 from kit_order_lines where order_id = v_order and kind = 'pack'), null);
  select id into v_bt from kit_tasks where order_id = v_order and kind = 'bib';
  select id into v_tt from kit_tasks where order_id = v_order and kind = 'tshirt';
  select bin_code into v_bib_bin from kit_order_lines where task_id = v_bt;
  v_tp := pg_temp.holder(v_tt);
  out := out || pg_temp.chk('T-shirt task offered to P2 or P3', v_tp in ('p2@test.local', 'p3@test.local'), to_jsonb(v_tp));

  -- 8. T-shirt counts
  perform kit_accept_task(v_tt, v_tp);
  res := kit_task_scan(v_tt, v_ts, v_tp);
  out := out || pg_temp.chk('T-shirt picked: ' || v_ts || ' 40 -> 39', (res->>'ok')::boolean and pg_temp.cnt(ev, v_ts) = 39, res);
  res := kit_decline_task(v_tt, v_tp);
  out := out || pg_temp.chk('declined after the pick: back to 40', (res->>'ok')::boolean and pg_temp.cnt(ev, v_ts) = 40, res);
  v_tp := pg_temp.holder(v_tt);
  out := out || pg_temp.chk('re-offered to the other T-shirt picker', v_tp in ('p2@test.local', 'p3@test.local'), to_jsonb(v_tp));
  perform kit_accept_task(v_tt, v_tp);
  perform kit_task_scan(v_tt, v_ts, v_tp);
  out := out || pg_temp.chk('picked again: 39', pg_temp.cnt(ev, v_ts) = 39, null);
  res := kit_bin_empty(v_tt, v_ts, v_tp);
  out := out || pg_temp.chk('picker flags ' || v_ts || ' empty: open alert by the picker',
    (res->>'ok')::boolean and exists (select 1 from kit_bin_alerts where event_id = ev and bin_code = v_ts
                                      and status = 'open' and raised_by = v_tp), res);
  res := kit_task_scan(v_tt, 'TQ1', v_tp);
  out := out || pg_temp.chk('T-shirt put away, count stays 39', res->>'result' = 'done' and pg_temp.cnt(ev, v_ts) = 39, res);
  res := kit_refill(ev, v_ct2, v_ts, 'r@test.local');
  out := out || pg_temp.chk('next refill: 79 and the picker''s flag resolved',
    (res->>'ok')::boolean and pg_temp.cnt(ev, v_ts) = 79 and not pg_temp.alert_open(ev, v_ts), res);

  -- 9. BIB task -> ready
  perform kit_accept_task(v_bt, 'p1@test.local');
  perform kit_task_scan(v_bt, v_bib_bin, 'p1@test.local');
  perform kit_task_scan(v_bt, v_bib, 'p1@test.local');
  res := kit_task_scan(v_bt, 'TQ1', 'p1@test.local');
  out := out || pg_temp.chk('BIB put away: order ready', (res->>'orderReady')::boolean
    and (select status from kit_orders where id = v_order) = 'ready', res);

  -- 10. Handover
  res := kit_handover(ev, 'TQ1', 'BAG-ZZ', 1, v_code, 'test');
  out := out || pg_temp.chk('wrong bag box refused', res->>'result' = 'wrong-bag', res);
  res := kit_handover(ev, 'TQ1', 'BAG-TQ', 0, v_code, 'test');
  out := out || pg_temp.chk('no bag scanned: bag-count', res->>'result' = 'bag-count', res);
  res := kit_handover(ev, 'TQ1', 'BAG-TQ', 2, v_code, 'test');
  out := out || pg_temp.chk('2 bags for 1 runner: bag-count', res->>'result' = 'bag-count', res);
  res := kit_handover(ev, 'TQ1', 'BAG-TQ', 1, 'NOT-A-RUNNER', 'test');
  out := out || pg_temp.chk('QR not in the order: wrong-runner', res->>'result' = 'wrong-runner', res);
  out := out || pg_temp.chk('refusals changed nothing',
    (select status from kit_orders where id = v_order) = 'ready' and pg_temp.cnt(ev, 'BAG-TQ') = 30
    and not exists (select 1 from kit_order_lines where order_id = v_order and kind = 'pack'), null);
  res := kit_handover(ev, ' tq1 ', 'bag-tq', 1, lower(v_code), 'test');
  out := out || pg_temp.chk('3 scans hand over: 1 bag, 29 left',
    (res->>'ok')::boolean and res->>'result' = 'done' and (res->>'bags')::int = 1 and (res->>'bagsLeft')::int = 29
    and res->'registrationIds' ? a::text, res);
  out := out || pg_temp.chk('order fulfilled, TQ1 free, runner checked in',
    (select status from kit_orders where id = v_order) = 'fulfilled'
    and (select status from kit_pigeonholes where event_id = ev and label = 'TQ1') = 'free'
    and (select checked_in from registrations where id = a), null);
  out := out || pg_temp.chk('done pack line from BAG-TQ',
    exists (select 1 from kit_order_lines where order_id = v_order and kind = 'pack' and status = 'done' and bin_code = 'BAG-TQ'), null);
  out := out || pg_temp.chk('T-shirt count unchanged by handover (79)', pg_temp.cnt(ev, v_ts) = 79, null);
  res := kit_handover(ev, 'TQ1', 'BAG-TQ', 1, v_code, 'test');
  out := out || pg_temp.chk('again: no open order', res->>'result' = 'no-order', res);

  -- 11. Corrections and the alert level
  perform kit_stock_set(ev, 'BAG-TQ', 9, 'test');
  out := out || pg_temp.chk('9 bags = the level: no alert', not pg_temp.alert_open(ev, 'BAG-TQ'), null);
  perform kit_stock_set(ev, 'BAG-TQ', 8, 'test');
  out := out || pg_temp.chk('8 bags: alert open', pg_temp.alert_open(ev, 'BAG-TQ'), null);
  perform kit_stock_save_settings(ev, 40, 30, 20, 'test');
  out := out || pg_temp.chk('alert level 20% (6 bags): alert resolved', not pg_temp.alert_open(ev, 'BAG-TQ'), null);
  out := out || pg_temp.chk('negative count refused', not (kit_stock_set(ev, 'BAG-TQ', -1, 'test')->>'ok')::boolean, null);

  -- 12. A cancelled order puts the T-shirt back
  if b is not null then
    select 'TS-' || upper(tshirt_size) into v_bsize from registrations where id = b;
    perform kit_stock_set(ev, v_bsize, 50, 'test');
    res := kit_create_order(ev, array[b], 'TQ', 'test');
    v_order := (res->>'orderId')::uuid;
    select id into v_tt from kit_tasks where order_id = v_order and kind = 'tshirt';
    v_tp := pg_temp.holder(v_tt);
    perform kit_accept_task(v_tt, v_tp);
    perform kit_task_scan(v_tt, v_bsize, v_tp);
    v_n := pg_temp.cnt(ev, v_bsize);
    res := kit_cancel_order(v_order, 'test cancel', 'test');
    out := out || pg_temp.chk('second runner: pick 50 -> 49, cancel -> 50',
      v_n = 49 and (res->>'ok')::boolean and pg_temp.cnt(ev, v_bsize) = 50, jsonb_build_object('afterPick', v_n, 'res', res));
  else
    out := out || E'\nSKIP cancelled order puts the T-shirt back (no second runner)';
  end if;

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
