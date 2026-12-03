-- Test script for 0044_corporate_packing_stock.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It makes a test corporate group in the live event (paid Other Registrations, so no race seat is used) with two
-- open group boxes, sets the event's stock counts it needs, and checks:
--   - a TS-M scan into a group box takes 1 off TS-M, and the message says what is left;
--   - a PACK scan takes 1 off PACK; a BIB scan touches no stock;
--   - going below the refill level opens the alert and the message says so; a box at 0 still accepts the scan;
--   - a size with no stock box: the scan is accepted, with no count;
--   - a size swap is refused once the runner's shirt is packed, and works before;
--   - kit_seed_stock adds PACK and corporate-only sizes, keeps an empty PACK, and adds no PACK to an event with no
--     corporate runners;
--   - a bag carton refills PACK;
--   - the functions are service-role only.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change
-- (BIBs, registration codes and box codes skip a few numbers).
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

-- A paid corporate test runner in this group, with this T-shirt size.
create or replace function pg_temp.runner(p_ev uuid, p_cat uuid, p_name text, p_group text, p_size text)
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group)
  values (p_ev, p_cat, 'paid', 0, p_name, 'other', p_size, true, true, 'corporate', p_group)
  returning id into v;
  return v;
end $$;

-- An open group box holding these runners' items (kit_add_items, 0043 rules); returns the box code.
create or replace function pg_temp.box(p_ev uuid, p_group text, p_no int, p_regs uuid[])
returns text language plpgsql as $$
declare
  v_box uuid;
  v_code text := 'KB-T' || lpad(nextval('kit_box_code_seq')::text, 6, '0');
  r uuid;
begin
  insert into kit_boxes (event_id, code, kind, kit_group, box_no)
  values (p_ev, v_code, 'group_box', p_group, p_no) returning id into v_box;
  foreach r in array p_regs loop
    perform kit_add_items(v_box, r, (select bib_number from registrations where id = r),
                          (select tshirt_size from registrations where id = r));
  end loop;
  return v_code;
end $$;

-- Sets a stock box to a count (creating it if needed) and settles its alert, like a counted correction.
create or replace function pg_temp.stock(p_ev uuid, p_code text, p_count int)
returns void language plpgsql as $$
begin
  insert into kit_stock (event_id, code, kind, size, count)
  values (p_ev, p_code, case when p_code like 'TS-%' then 'tshirt' else 'bag' end,
          case when p_code like 'TS-%' then substr(p_code, 4) end, p_count)
  on conflict (event_id, code) do update set count = excluded.count;
  perform kit_stock_check(p_ev, p_code, 'test', true);
end $$;

create or replace function pg_temp.left_in(p_ev uuid, p_code text)
returns int language sql as $$
  select count from kit_stock where event_id = p_ev and code = p_code
$$;

do $$
declare
  ev uuid;
  ev2 uuid;
  cat uuid;
  g text := 'Test 0044 A';
  a uuid; b uuid; x uuid; c uuid;
  bx text; bx2 text;
  v_bib text;
  res jsonb;
  v_n int;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id into cat from ticket_categories where event_id = ev and bib_prefix is not null and not hidden_from_picker
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no race category'; end if;

  -- Known box sizes: T-shirt level ceil(40 x 30%) = 12, bag level ceil(30 x 30%) = 9.
  insert into kit_stock_settings (event_id, tshirt_cap, bag_cap, threshold_pct)
  values (ev, 40, 30, 30)
  on conflict (event_id) do update set tshirt_cap = 40, bag_cap = 30, threshold_pct = 30;

  -- One box: a and b (size M), x (size XXXL). All adults, so 3 BIBs, 3 T-shirts, 3 packs.
  a := pg_temp.runner(ev, cat, 'Test Pack One', g, 'M');
  select kit_group into g from registrations where id = a;  -- after any case normalising trigger
  b := pg_temp.runner(ev, cat, 'Test Pack Two', g, 'M');
  x := pg_temp.runner(ev, cat, 'Test Pack Xxxl', g, 'XXXL');
  bx := pg_temp.box(ev, g, 1, array[a, b, x]);
  perform pg_temp.stock(ev, 'TS-M', 20);
  perform pg_temp.stock(ev, 'PACK', 20);
  delete from kit_stock where event_id = ev and code = 'TS-XXXL';

  -- 1. Counting.
  res := kit_scan(bx, 'TS-M', 'test');
  out := out || pg_temp.chk('TS-M scan: 20 -> 19, message says what is left',
    (res->>'ok')::boolean and pg_temp.left_in(ev, 'TS-M') = 19
    and res->>'message' = 'Added T-shirt M · TS-M: 19 left'
    and res->>'stockCode' = 'TS-M' and (res->>'stockLeft')::int = 19 and not (res->>'stockLow')::boolean, res);

  res := kit_scan(bx, 'PACK', 'test');
  out := out || pg_temp.chk('PACK scan: 20 -> 19',
    (res->>'ok')::boolean and pg_temp.left_in(ev, 'PACK') = 19
    and res->>'message' = 'Added accessory pack · PACK: 19 left', res);

  select bib_number into v_bib from registrations where id = a;
  res := kit_scan(bx, v_bib, 'test');
  out := out || pg_temp.chk('BIB scan: no stock change',
    (res->>'ok')::boolean and res->>'message' = 'Added BIB ' || v_bib and res->>'stockCode' is null
    and pg_temp.left_in(ev, 'TS-M') = 19 and pg_temp.left_in(ev, 'PACK') = 19,
    jsonb_build_object('res', res, 'bib', v_bib));

  -- 2. Refill level and zero.
  perform pg_temp.stock(ev, 'TS-M', 12);
  res := kit_scan(bx, 'TS-M', 'test');
  out := out || pg_temp.chk('below the refill level: alert opens, message says so',
    (res->>'ok')::boolean and pg_temp.left_in(ev, 'TS-M') = 11
    and res->>'message' = 'Added T-shirt M · TS-M: 11 left, low: refill alert sent'
    and (res->>'stockLow')::boolean
    and exists (select 1 from kit_bin_alerts where event_id = ev and bin_code = 'TS-M' and status = 'open'), res);

  perform pg_temp.stock(ev, 'PACK', 0);
  res := kit_scan(bx, 'PACK', 'test');
  out := out || pg_temp.chk('PACK at 0: scan accepted, count stays 0',
    (res->>'ok')::boolean and pg_temp.left_in(ev, 'PACK') = 0
    and res->>'message' = 'Added accessory pack · PACK: 0 left, low: refill alert sent', res);

  -- 3. A size with no stock box.
  res := kit_scan(bx, 'TS-XXXL', 'test');
  out := out || pg_temp.chk('no TS-XXXL box: scan accepted, no count',
    (res->>'ok')::boolean and res->>'message' = 'Added T-shirt XXXL' and res->>'stockLeft' is null
    and not (res->>'stockLow')::boolean
    and not exists (select 1 from kit_stock where event_id = ev and code = 'TS-XXXL'), res);

  -- 4. Size swap. Both M shirts in bx are packed now (two TS-M scans).
  res := kit_swap_size(a, 'L', 'test', 'test');
  out := out || pg_temp.chk('size swap after packing: refused',
    not (res->>'ok')::boolean
    and res->>'message' = 'The T-shirt is already packed in box ' || bx || ': the size can''t change now'
    and (select tshirt_size from registrations where id = a) = 'M', res);

  c := pg_temp.runner(ev, cat, 'Test Pack Three', g, 'M');
  bx2 := pg_temp.box(ev, g, 2, array[c]);
  res := kit_swap_size(c, 'L', 'test', 'test');
  out := out || pg_temp.chk('size swap before packing: works, the box item becomes L',
    (res->>'ok')::boolean
    and (select size from kit_items where registration_id = c and kind = 'tshirt') = 'L', res);

  -- 5. Seeding.
  delete from kit_stock where event_id = ev and code = 'PACK';
  perform kit_seed_stock(ev);
  out := out || pg_temp.chk('seed: PACK (a bag box, no desk, at 0) and the corporate-only TS-XXXL are added',
    exists (select 1 from kit_stock where event_id = ev and code = 'PACK' and kind = 'bag'
            and station is null and size is null and count = 0)
    and exists (select 1 from kit_stock where event_id = ev and code = 'TS-XXXL' and kind = 'tshirt'), null);

  perform kit_seed_stock(ev);
  out := out || pg_temp.chk('re-seed keeps the empty PACK',
    exists (select 1 from kit_stock where event_id = ev and code = 'PACK'), null);

  select e.id into ev2 from events e
  where e.id <> ev
    and not exists (select 1 from registrations r where r.event_id = e.id and r.payment_status = 'paid'
                    and r.kit_channel = 'corporate')
    and not exists (select 1 from kit_boxes k where k.event_id = e.id and k.kind = 'group_box')
  limit 1;
  if ev2 is null then
    out := out || pg_temp.chk('event with no corporate runners: no PACK (skipped, no such event)', true);
  else
    delete from kit_stock where event_id = ev2 and code = 'PACK';
    perform kit_seed_stock(ev2);
    out := out || pg_temp.chk('event with no corporate runners: no PACK',
      not exists (select 1 from kit_stock where event_id = ev2 and code = 'PACK'), null);
  end if;

  -- 6. Refill.
  insert into kit_cartons (event_id, code, kind, qty, created_by) values (ev, 'CT-T0044', 'bag', 5, 'test');
  res := kit_refill(ev, 'CT-T0044', 'PACK', 'test');
  out := out || pg_temp.chk('a bag carton refills PACK: 0 -> 5',
    (res->>'ok')::boolean and pg_temp.left_in(ev, 'PACK') = 5, res);

  -- 7. Posture.
  select count(*) into v_n from (values
    ('kit_scan(text, text, text)'),
    ('kit_seed_stock(uuid)'),
    ('kit_swap_size(uuid, text, text, text)')) f(sig)
  where has_function_privilege('service_role', f.sig, 'execute')
    and not has_function_privilege('anon', f.sig, 'execute')
    and not has_function_privilege('authenticated', f.sig, 'execute');
  out := out || pg_temp.chk('functions: service role only', v_n = 3, to_jsonb(v_n));

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
