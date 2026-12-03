-- Test script for 0038_remarks_other_registrations.sql. Run AFTER the migration, in the Supabase
-- SQL editor, while no picker is active and no order is being picked.
--
-- It checks:
--   - the hidden "Other" category (₹0, not active, BIB series 7) and that asking twice gives the same one
--   - Other registrations: a 7xxxx BIB and a registration code; BIB off = no BIB; no seat used; the
--     7xxxx BIB's file; all ticks off = "nothing to collect"
--   - a bag-only order: no picking, ready at once, handover needs 1 bag scan
--   - desk edits: refused without a desk remark and over the limits; with one, an extra T-shirt of
--     another size and 2 bags; both size boxes count down; handover needs 2 bags
--   - a special remark on a ready order sends it back to picking; pickers are never offered the task;
--     take / release / someone else's task; a super-user edit returns a picked T-shirt to its box;
--     an edit that empties the order is refused; done makes the order ready
--   - a new order with a special remark: the super user adds a T-shirt (box -1) and removes the
--     unpicked one (its picker task is cancelled); BIB put away is not enough, done is
--   - a cancelled order keeps the special remark open
-- It uses two real paid expo runners at the test desk TQ, three Other registrations it creates, two
-- test pickers and two test super users (@test.local). Then it RAISES AN ERROR ON PURPOSE: the error
-- message is the report, and raising it rolls back every change. Sequences skip a few numbers.
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

create or replace function pg_temp.cnt(p_event uuid, p_code text)
returns int language sql as $$
  select count from kit_stock where event_id = p_event and code = p_code
$$;

-- Accept a picker task as whoever it was offered to, pick every item, put it away. Answers the last scan.
create or replace function pg_temp.pick_task(p_task uuid)
returns jsonb language plpgsql as $$
declare
  v_email text;
  v_bin text;
  v_bib text;
  v_hole text;
begin
  select p.email into v_email from kit_tasks k join kit_pickers p on p.id = k.picker_id where k.id = p_task;
  if v_email is null then return jsonb_build_object('ok', false, 'message', 'task not offered to anyone'); end if;
  perform kit_accept_task(p_task, v_email);
  for v_bin in select distinct bin_code from kit_order_lines where task_id = p_task and status = 'pending' loop
    perform kit_task_scan(p_task, v_bin, v_email);
    for v_bib in select r.bib_number from kit_order_lines l join registrations r on r.id = l.registration_id
                 where l.task_id = p_task and l.kind = 'bib' and l.bin_code = v_bin and l.status = 'pending' loop
      perform kit_task_scan(p_task, v_bib, v_email);
    end loop;
  end loop;
  select h.label into v_hole from kit_tasks k join kit_orders o on o.id = k.order_id
    join kit_pigeonholes h on h.id = o.pigeonhole_id where k.id = p_task;
  return kit_task_scan(p_task, v_hole, v_email);
end $$;

do $$
declare
  ev uuid;
  a uuid;
  b uuid;
  o1 uuid;
  o2 uuid;
  o3 uuid;
  v_grp uuid;
  v_cat uuid;
  v_acat uuid;
  v_sold int;
  v_code text;      -- a's registration code
  v_size text;      -- a's T-shirt size
  v_xs text;        -- another size for a's extra T-shirt
  v_s text;
  v_bib text;
  v_f int;
  v_order uuid;
  v_hole text;
  v_bt uuid;
  v_tt uuid;
  v_st uuid;
  v_n int;
  v_m int;
  res jsonb;
  out text := '';
  fails int;
begin
  -- 1. Two paid expo runners with a numeric BIB and a T-shirt, on a quiet floor
  select r.id into a from registrations r
  where r.payment_status = 'paid' and r.kit_channel = 'expo' and r.registration_code is not null
    and r.bib_number ~ '^\d+$' and r.tshirt_size is not null and r.payment_method <> 'other'
    and kit_order_blocker(r.id) is null
  order by r.created_at limit 1;
  if a is null then raise exception 'TEST REPORT: cannot run, no eligible expo runner'; end if;
  select event_id, registration_code, upper(tshirt_size), ticket_category_id
    into ev, v_code, v_size, v_acat from registrations where id = a;
  v_xs := case when v_size = 'L' then 'XL' else 'L' end;
  select r.id into b from registrations r
  where r.event_id = ev and r.id <> a and r.payment_status = 'paid' and r.kit_channel = 'expo'
    and r.bib_number ~ '^\d+$' and kit_order_blocker(r.id) is null
  order by r.created_at limit 1;
  if exists (select 1 from kit_pickers where event_id = ev and active) then
    raise exception 'TEST REPORT: cannot run, a picker is active (pause everyone first)';
  end if;
  if exists (select 1 from kit_tasks k join kit_orders o on o.id = k.order_id
             where o.event_id = ev and k.status in ('queued', 'offered', 'accepted')) then
    raise exception 'TEST REPORT: cannot run, an order is being picked (finish or cancel it first)';
  end if;

  -- 2. Test desk, full boxes, two pickers
  perform kit_setup_desks(ev, array['TQ'], 3, 'test');
  perform kit_stock_set(ev, 'BAG-TQ', 30, 'test');
  foreach v_s in array array['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'] loop
    perform kit_stock_set(ev, 'TS-' || v_s, 40, 'test');
  end loop;
  perform kit_picker_set_active(ev, 'p1@test.local', 'P1', true, array['bib']);
  perform kit_picker_set_active(ev, 'p2@test.local', 'P2', true, array['tshirt']);

  -- 3. The Other category
  v_cat := admin_other_category(ev);
  out := out || pg_temp.chk('Other category: hidden, ₹0, series 7',
    (select not is_active and price_inr = 0 and bib_prefix = '7' and hidden_from_picker
     from ticket_categories where id = v_cat), null);
  out := out || pg_temp.chk('asking again gives the same category', admin_other_category(ev) = v_cat, null);
  out := out || pg_temp.chk('super_user column on admin_allowlist',
    exists (select 1 from information_schema.columns
            where table_name = 'admin_allowlist' and column_name = 'super_user'), null);

  -- 4. Other registrations: o1 in a's category with everything, o2 bag only, o3 nothing
  select sold_count into v_sold from ticket_categories where id = v_acat;
  insert into registration_groups (event_id, organizer_full_name, attendee_count, amount_total_inr)
  values (ev, 'Test Other', 3, 0) returning id into v_grp;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             group_id, tshirt_size, accepted_waiver, accepted_rules, kit_channel)
  values (ev, v_acat, 'paid', 0, 'Test Other One', 'other', v_grp, v_size, true, true, 'expo') returning id into o1;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             group_id, accepted_waiver, accepted_rules, kit_channel, kit_bib, kit_tshirt, kit_bag)
  values (ev, v_cat, 'paid', 0, 'Test Other Two', 'other', v_grp, true, true, 'expo', false, false, true)
  returning id into o2;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             group_id, accepted_waiver, accepted_rules, kit_channel, kit_bib, kit_tshirt, kit_bag)
  values (ev, v_cat, 'paid', 0, 'Test Other Three', 'other', v_grp, true, true, 'expo', false, false, false)
  returning id into o3;
  perform assign_booking_code(v_grp);

  select bib_number into v_bib from registrations where id = o1;
  out := out || pg_temp.chk('Other registration: 7xxxx BIB and a registration code',
    v_bib ~ '^7\d{4}$' and (select registration_code is not null from registrations where id = o1), to_jsonb(v_bib));
  out := out || pg_temp.chk('BIB off: no BIB number', (select bib_number is null from registrations where id = o2), null);
  out := out || pg_temp.chk('no race seat used', (select sold_count from ticket_categories where id = v_acat) = v_sold, null);
  v_f := (substring(v_bib from 2)::int - 1) / 100;
  out := out || pg_temp.chk('7xxxx BIB filed by its own number',
    kit_bib_bin(o1) = 'BF-7' || lpad((v_f * 100 + 1)::text, 4, '0') || '-7' || lpad(((v_f + 1) * 100)::text, 4, '0'),
    to_jsonb(kit_bib_bin(o1)));
  out := out || pg_temp.chk('all ticks off: nothing to collect', kit_order_blocker(o3) like '%nothing to collect%',
    to_jsonb(kit_order_blocker(o3)));
  out := out || pg_temp.chk('all ticks off: order refused',
    not (kit_create_order(ev, array[o3], 'TQ', 'test')->>'ok')::boolean, null);

  -- 5. Bag-only order
  res := kit_create_order(ev, array[o2], 'TQ', 'test');
  v_order := (res->>'orderId')::uuid;
  out := out || pg_temp.chk('bag-only order: no lines, ready at once, 1 bag',
    (res->>'ok')::boolean
    and not exists (select 1 from kit_order_lines where order_id = v_order)
    and (select status = 'ready' and bags_by_runner->>(o2::text) = '1' from kit_orders where id = v_order), res);
  select h.label into v_hole from kit_orders o join kit_pigeonholes h on h.id = o.pigeonhole_id where o.id = v_order;
  res := kit_handover(ev, v_hole, 'BAG-TQ', 0, (select registration_code from registrations where id = o2), 'test');
  out := out || pg_temp.chk('bag-only: 0 bag scans refused', res->>'result' = 'bag-count', res);
  res := kit_handover(ev, v_hole, 'BAG-TQ', 1, (select registration_code from registrations where id = o2), 'test');
  out := out || pg_temp.chk('bag-only: handed over, BAG-TQ 29, checked in',
    res->>'result' = 'done' and pg_temp.cnt(ev, 'BAG-TQ') = 29
    and (select checked_in from registrations where id = o2), res);
  out := out || pg_temp.chk('bag-only: now blocked as collected', kit_order_blocker(o2) like '%already collected%', null);

  -- 6. Desk remark and edits (runner a)
  res := kit_create_order(ev, array[a], 'TQ', 'test',
    jsonb_build_object(a::text, jsonb_build_object('bib', 1, 'tshirt', jsonb_build_object(v_size, 1, v_xs, 1), 'bags', 2)));
  out := out || pg_temp.chk('edits refused without a desk remark', not (res->>'ok')::boolean, res);
  res := admin_set_remarks(a, null, 'Give one extra T-shirt and a second bag', 'test');
  out := out || pg_temp.chk('desk remark saved with who and when',
    (res->>'ok')::boolean and (select desk_remark_set_by = 'test' and desk_remark_set_at is not null
                               from registrations where id = a), res);
  res := kit_create_order(ev, array[a], 'TQ', 'test',
    jsonb_build_object(a::text, jsonb_build_object('bib', 1, 'tshirt', jsonb_build_object(v_size, 6), 'bags', 1)));
  out := out || pg_temp.chk('6 T-shirts refused', not (res->>'ok')::boolean and res->>'message' like '%at most 5%', res);
  res := kit_create_order(ev, array[a], 'TQ', 'test',
    jsonb_build_object(a::text, jsonb_build_object('bib', 1, 'tshirt', jsonb_build_object(v_size, 1, v_xs, 1), 'bags', 2)));
  v_order := (res->>'orderId')::uuid;
  out := out || pg_temp.chk('edited order: BIB + ' || v_size || ' + ' || v_xs || ', 2 bags, no special task',
    (res->>'ok')::boolean
    and (select count(*) from kit_order_lines where order_id = v_order and kind = 'tshirt') = 2
    and (select count(*) from kit_order_lines where order_id = v_order and kind = 'bib') = 1
    and (select bags_by_runner->>(a::text) = '2' from kit_orders where id = v_order)
    and not exists (select 1 from kit_tasks where order_id = v_order and kind = 'special'), res);
  select id into v_bt from kit_tasks where order_id = v_order and kind = 'bib';
  select id into v_tt from kit_tasks where order_id = v_order and kind = 'tshirt';
  res := pg_temp.pick_task(v_tt);
  out := out || pg_temp.chk('both T-shirts picked: TS-' || v_size || ' 39, TS-' || v_xs || ' 39',
    res->>'result' = 'done' and pg_temp.cnt(ev, 'TS-' || v_size) = 39 and pg_temp.cnt(ev, 'TS-' || v_xs) = 39, res);
  res := pg_temp.pick_task(v_bt);
  out := out || pg_temp.chk('BIB put away: order ready',
    (select status from kit_orders where id = v_order) = 'ready', res);

  -- 7. Special remark on a ready order
  res := admin_set_remarks(a, 'Hand over the pacer cap too', 'Give one extra T-shirt and a second bag', 'test');
  select id into v_st from kit_tasks where order_id = v_order and kind = 'special' and status = 'queued';
  out := out || pg_temp.chk('special remark on a ready order: back to picking, special task added',
    (res->>'ok')::boolean and v_st is not null and (select status from kit_orders where id = v_order) = 'picking', res);
  perform kit_dispatch(ev);
  out := out || pg_temp.chk('pickers are never offered a special task',
    (select status = 'queued' and picker_id is null from kit_tasks where id = v_st), null);
  res := kit_order_edit(v_order, jsonb_build_object(a::text,
    jsonb_build_object('bib', 1, 'tshirt', jsonb_build_object(v_size, 1), 'bags', 2)), 's1@test.local', false);
  out := out || pg_temp.chk('edit before taking the task refused', not (res->>'ok')::boolean, res);
  res := kit_special_take(v_st, 'S1@test.local');
  out := out || pg_temp.chk('s1 takes the task', (res->>'ok')::boolean
    and (select taken_by from kit_tasks where id = v_st) = 's1@test.local', res);
  res := kit_special_take(v_st, 's2@test.local');
  out := out || pg_temp.chk('s2 can''t take it', not (res->>'ok')::boolean and res->>'message' like 'Already with%', res);
  res := kit_special_release(v_st, 's2@test.local', false);
  out := out || pg_temp.chk('s2 can''t release it', not (res->>'ok')::boolean, res);
  res := kit_order_edit(v_order, jsonb_build_object(a::text,
    jsonb_build_object('bib', 1, 'tshirt', jsonb_build_object(v_size, 1), 'bags', 2)), 's1@test.local', false);
  out := out || pg_temp.chk('s1 removes the picked ' || v_xs || ': TS-' || v_xs || ' back to 40',
    (res->>'ok')::boolean and pg_temp.cnt(ev, 'TS-' || v_xs) = 40
    and (select count(*) from kit_order_lines where order_id = v_order and kind = 'tshirt' and status <> 'cancelled') = 1, res);
  res := kit_order_edit(v_order, jsonb_build_object(a::text,
    jsonb_build_object('bib', 0, 'tshirt', '{}'::jsonb, 'bags', 0)), 's1@test.local', false);
  out := out || pg_temp.chk('an edit that empties the order is refused and changes nothing',
    not (res->>'ok')::boolean
    and (select count(*) from kit_order_lines where order_id = v_order and status <> 'cancelled') = 2
    and (select bags_by_runner->>(a::text) = '2' from kit_orders where id = v_order)
    and pg_temp.cnt(ev, 'TS-' || v_size) = 39, res);
  res := kit_handover(ev, (select code from kit_orders where id = v_order), 'BAG-TQ', 2, v_code, 'test');
  out := out || pg_temp.chk('handover refused while the special task is open',
    res->>'result' = 'not-ready' and res->>'message' like '%special task%', res);
  res := kit_special_done(v_st, 's1@test.local', false);
  out := out || pg_temp.chk('special done: order ready, remark done by s1',
    (res->>'orderReady')::boolean
    and (select special_remark_done_by = 's1@test.local' and special_remark_done_at is not null
         from registrations where id = a), res);
  select h.label into v_hole from kit_orders o join kit_pigeonholes h on h.id = o.pigeonhole_id where o.id = v_order;
  res := kit_handover(ev, v_hole, 'BAG-TQ', 1, v_code, 'test');
  out := out || pg_temp.chk('1 bag for an order of 2: refused', res->>'result' = 'bag-count', res);
  res := kit_handover(ev, v_hole, 'BAG-TQ', 2, v_code, 'test');
  out := out || pg_temp.chk('2 bags: handed over, BAG-TQ 27, 2 pack lines',
    res->>'result' = 'done' and pg_temp.cnt(ev, 'BAG-TQ') = 27
    and (select count(*) from kit_order_lines where order_id = v_order and kind = 'pack' and status = 'done') = 2, res);

  -- 8. A new order with a special remark (o1, size v_size): the super user adds v_xs and removes the unpicked v_size
  res := admin_set_remarks(o1, 'Give a cap', null, 'test');
  out := out || pg_temp.chk('remark with no open order: just saved', (res->>'ok')::boolean, res);
  res := kit_create_order(ev, array[o1], 'TQ', 'test');
  v_order := (res->>'orderId')::uuid;
  out := out || pg_temp.chk('order with BIB, T-shirt and special tasks',
    (res->>'ok')::boolean and (res->>'special')::boolean
    and (select string_agg(kind, ',' order by kind) from kit_tasks where order_id = v_order) = 'bib,special,tshirt', res);
  select id into v_st from kit_tasks where order_id = v_order and kind = 'special';
  select id into v_bt from kit_tasks where order_id = v_order and kind = 'bib';
  select id into v_tt from kit_tasks where order_id = v_order and kind = 'tshirt';
  perform kit_special_take(v_st, 's2@test.local');
  v_n := pg_temp.cnt(ev, 'TS-' || v_xs);
  v_m := pg_temp.cnt(ev, 'TS-' || v_size);
  res := kit_order_edit(v_order, jsonb_build_object(o1::text,
    jsonb_build_object('bib', 1, 'tshirt', jsonb_build_object(v_size, 1, v_xs, 1), 'bags', 1)), 's2@test.local', false);
  out := out || pg_temp.chk('super user adds a ' || v_xs || ': done line, its box -1',
    (res->>'ok')::boolean and pg_temp.cnt(ev, 'TS-' || v_xs) = v_n - 1
    and exists (select 1 from kit_order_lines where order_id = v_order and size = v_xs and status = 'done'
                and task_id = v_st), res);
  res := kit_order_edit(v_order, jsonb_build_object(o1::text,
    jsonb_build_object('bib', 1, 'tshirt', jsonb_build_object(v_xs, 1), 'bags', 1)), 's2@test.local', false);
  out := out || pg_temp.chk('removing the unpicked ' || v_size || ' cancels the empty T-shirt task, its box unchanged',
    (res->>'ok')::boolean and (select status from kit_tasks where id = v_tt) = 'cancelled'
    and pg_temp.cnt(ev, 'TS-' || v_size) = v_m, res);
  res := pg_temp.pick_task(v_bt);
  out := out || pg_temp.chk('BIB put away: still waiting on the special task',
    (select status from kit_orders where id = v_order) = 'picking' and not coalesce((res->>'orderReady')::boolean, false), res);
  res := kit_special_done(v_st, 'nobody@test.local', true);
  out := out || pg_temp.chk('an admin finishes it: order ready', (res->>'orderReady')::boolean, res);
  select h.label into v_hole from kit_orders o join kit_pigeonholes h on h.id = o.pigeonhole_id where o.id = v_order;
  res := kit_handover(ev, v_hole, 'BAG-TQ', 1, (select registration_code from registrations where id = o1), 'test');
  out := out || pg_temp.chk('o1 handed over with 1 bag', res->>'result' = 'done', res);

  -- 9. A cancelled order keeps the remark open
  if b is not null then
    perform admin_set_remarks(b, 'Check ID first', null, 'test');
    res := kit_create_order(ev, array[b], 'TQ', 'test');
    v_order := (res->>'orderId')::uuid;
    res := kit_cancel_order(v_order, 'test cancel', 'test');
    out := out || pg_temp.chk('cancelled order: special task cancelled, remark still open, runner free',
      (res->>'ok')::boolean
      and not exists (select 1 from kit_tasks where order_id = v_order and status in ('queued', 'accepted'))
      and (select special_remark_done_at is null from registrations where id = b)
      and kit_order_blocker(b) is null, res);
  else
    out := out || E'\nSKIP cancelled order keeps the remark open (no second runner)';
  end if;

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
