-- Test script for 0057_saved_kit_hold.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it checks that a saved Change kit holds its extras:
--   - the helper and the stock's fourth number;
--   - the desk order and the kit save both take the kit_support:{event} lock, the save before its row lock;
--   - held: counted in free, a second desk can't take the last one; the held runner may save again, not more;
--   - held stops when the order is made, comes back on cancel, ends on collect and on Back to the usual kit;
--   - a size swap holds nothing (but still needs a free one);
--   - the BIB can't change here;
--   - rights.
-- Test rows use names starting "Test 0057" and desk TH (pigeonholes TH1-TH3). For the run: live pickers are paused,
-- live open expo orders set cancelled, live saved kits cleared, the event's floor counts set to 0 and its T-shirt,
-- kit and SUPERHERO stock boxes marked empty. Everything is rolled back.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change
-- (order and registration codes skip a few numbers).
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

-- A paid expo test runner. Returns the id. (A paid runner gets a BIB number from the triggers.)
create or replace function pg_temp.reg(p_event uuid, p_cat uuid, p_name text, p_size text, p_bib boolean)
returns uuid language plpgsql as $$
declare
  v uuid;
begin
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag, kit_channel)
  values (p_event, p_cat, 'paid', 0, p_name, 'manual', p_size, true, true, p_bib, true, true, 'expo')
  returning id into v;
  return v;
end $$;

-- A kit's items, for short.
create or replace function pg_temp.k(p_tshirt jsonb, p_bags int, p_hero int, p_bib int default 0)
returns jsonb language sql as $$
  select jsonb_build_object('bib', p_bib, 'tshirt', p_tshirt, 'bags', p_bags, 'superhero', p_hero)
$$;

-- {floor, boxes, open, held, free} as a compact text for the checks: "1/0/0/1/0".
create or replace function pg_temp.st(p_event uuid, p_item text, p_size text) returns text language sql as $$
  select concat_ws('/', s->>'floor', s->>'boxes', s->>'open', s->>'held', s->>'free')
  from (select kit_expo_stock(p_event, p_item, p_size) s) x
$$;

-- This session holds the transaction-level advisory lock kit_support:{event} (one bigint key: objid = its low 32 bits).
create or replace function pg_temp.lock_held(p_event uuid) returns boolean language sql as $$
  select exists (select 1 from pg_locks
                 where locktype = 'advisory' and pid = pg_backend_pid() and granted and objsubid = 1
                   and objid::bigint = (hashtext('kit_support:' || p_event::text)::bigint & 4294967295))
$$;

do $$
declare
  ev uuid;
  cat uuid;
  who text := 'test0057';
  res jsonb;
  st jsonb;
  v_def text;
  rA uuid; rB uuid; rS uuid; rS2 uuid; rBib uuid;
  o uuid;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id into cat from ticket_categories
  where event_id = ev and bib_prefix is not null and not hidden_from_picker and bib_fixed_label is null
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no race category'; end if;

  -- The run's own world (all rolled back).
  update kit_pickers set active = false where event_id = ev;
  update kit_orders set status = 'cancelled' where event_id = ev and kind = 'expo' and status in ('picking', 'ready');
  update registrations set kit_items = null where event_id = ev and kit_items is not null;
  res := kit_setup_desks(ev, array['TH'], 3, who);
  if not (res->>'ok')::boolean then raise exception 'TEST REPORT: cannot run, desks: %', res; end if;
  insert into kit_stock (event_id, code, kind, size)
  select ev, 'TS-' || s, 'tshirt', s from unnest(array['M', 'L']) s
  on conflict (event_id, code) do nothing;
  update kit_stock set count = 0 where event_id = ev and kind in ('tshirt', 'bag', 'superhero');
  update kit_stock_boxes set status = 'empty', qty_left = 0
  where event_id = ev and item in ('tshirt', 'kit', 'superhero') and status = 'stock';
  perform kit_stock_set(ev, 'TS-M', 10, who);
  perform kit_stock_set(ev, 'TS-L', 1, who);
  perform kit_stock_set(ev, 'BAG-TH', 2, who);
  perform kit_stock_set(ev, 'KID-TH', 1, who);

  -- Runners: usual kit T-shirt M + Kit; rBib's has the BIB too.
  rA   := pg_temp.reg(ev, cat, 'Test 0057 A', 'M', false);
  rB   := pg_temp.reg(ev, cat, 'Test 0057 B', 'M', false);
  rS   := pg_temp.reg(ev, cat, 'Test 0057 Swap', 'M', false);
  rS2  := pg_temp.reg(ev, cat, 'Test 0057 Swap 2', 'M', false);
  rBib := pg_temp.reg(ev, cat, 'Test 0057 Bib', 'M', true);
  if (select count(*) from registrations where id in (rS2, rBib) and bib_number is not null) <> 2 then
    raise exception 'TEST REPORT: cannot run, the test runners got no BIB number';
  end if;

  -- -------------------------------------------------------------------------------------------- 1. Shape
  out := out || pg_temp.chk('new helper kit_expo_held(uuid, text, text)',
    to_regprocedure('kit_expo_held(uuid, text, text)') is not null, null);
  st := kit_expo_stock(ev, 'tshirt', 'L');
  out := out || pg_temp.chk('kit_expo_stock: floor, boxes, open, held, free; L = 1/0/0/0/1',
    (select array_agg(k order by k) from jsonb_object_keys(st) k) = array['boxes', 'floor', 'free', 'held', 'open']
    and pg_temp.st(ev, 'tshirt', 'L') = '1/0/0/0/1', st);

  -- -------------------------------------------------------------------------------------------- 2. One lock, taken first
  out := out || pg_temp.chk('lock: not held before the first desk order', not pg_temp.lock_held(ev), null);
  res := kit_desk_order(ev, array[rB], 'TH', who);
  out := out || pg_temp.chk('lock: the desk order takes kit_support:{event}',
    (res->>'ok')::boolean and pg_temp.lock_held(ev), res);
  perform kit_cancel_order((res->>'orderId')::uuid, 'test 0057', who);
  v_def := pg_get_functiondef('kit_desk_order(uuid, uuid[], text, text)'::regprocedure);
  out := out || pg_temp.chk('lock: kit_desk_order takes it before it makes the order',
    strpos(v_def, 'pg_advisory_xact_lock(hashtext(''kit_support:''') > 0
    and strpos(v_def, 'pg_advisory_xact_lock(hashtext(''kit_support:''') < strpos(v_def, 'kit_create_order('), null);
  v_def := pg_get_functiondef('kit_support_kit_save(uuid, jsonb, text, text)'::regprocedure);
  out := out || pg_temp.chk('lock: kit_support_kit_save takes it before the runner''s row lock',
    strpos(v_def, 'pg_advisory_xact_lock(hashtext(''kit_support:''') > 0
    and strpos(v_def, 'pg_advisory_xact_lock(hashtext(''kit_support:''') < strpos(v_def, 'for update'), null);

  -- -------------------------------------------------------------------------------------------- 3. Held
  res := kit_support_kit_save(rA, pg_temp.k('{"M": 1, "L": 1}', 1, 0), null, who);
  out := out || pg_temp.chk('A saves M + L: one L held, no M held; L free 0',
    pg_temp.yes(res, 'Saved: Test 0057 A collects T-shirt M · T-shirt L · Kit. Send them to the desk.')
    and kit_expo_held(ev, 'tshirt', 'L') = 1 and kit_expo_held(ev, 'tshirt', 'M') = 0
    and pg_temp.st(ev, 'tshirt', 'L') = '1/0/0/1/0' and kit_expo_available(ev, 'tshirt', 'L') = 0, res);
  st := kit_support_stock(ev);
  out := out || pg_temp.chk('the editor''s numbers carry held', (st->'tshirt'->'L'->>'held')::int = 1, st);
  res := kit_support_kit_save(rB, pg_temp.k('{"M": 1, "L": 1}', 1, 0), null, who);
  out := out || pg_temp.chk('B can''t take the L A holds',
    pg_temp.no(res, 'Not enough T-shirt L: 0 free (floor 1 + boxes 0 − 0 for open orders − 1 held by saved kits); this kit needs 1 more')
    and (select kit_items is null from registrations where id = rB), res);
  res := kit_support_kit_save(rA, pg_temp.k('{"M": 1, "L": 1}', 1, 0), 'same again', who);
  out := out || pg_temp.chk('A saves the same kit again: nothing goes up, saved', (res->>'ok')::boolean, res);
  res := kit_support_kit_save(rA, pg_temp.k('{"M": 1, "L": 2}', 1, 0), null, who);
  out := out || pg_temp.chk('A can''t take a second L',
    pg_temp.no(res, 'Not enough T-shirt L: 0 free (floor 1 + boxes 0 − 0 for open orders − 1 held by saved kits); this kit needs 1 more'),
    res);
  res := kit_support_kit_save(rA, pg_temp.k('{"M": 1, "L": 1}', 2, 1), null, who);
  out := out || pg_temp.chk('A adds a kit and a SUPERHERO BIB: one of each held',
    (res->>'ok')::boolean and kit_expo_held(ev, 'kit', null) = 1 and kit_expo_held(ev, 'superhero', null) = 1
    and pg_temp.st(ev, 'kit', null) = '2/0/0/1/1' and pg_temp.st(ev, 'superhero', null) = '1/0/0/1/0', res);

  -- -------------------------------------------------------------------------------------------- 4. Order, cancel
  res := kit_desk_order(ev, array[rA], 'TH', who);
  o := (res->>'orderId')::uuid;
  out := out || pg_temp.chk('the order made: nothing held, the order''s need instead',
    (res->>'ok')::boolean and kit_expo_held(ev, 'tshirt', 'L') = 0 and kit_expo_held(ev, 'kit', null) = 0
    and kit_expo_held(ev, 'superhero', null) = 0
    and pg_temp.st(ev, 'tshirt', 'L') = '1/0/1/0/0' and pg_temp.st(ev, 'kit', null) = '2/0/2/0/0'
    and pg_temp.st(ev, 'superhero', null) = '1/0/1/0/0', res);
  res := kit_support_kit_save(rB, pg_temp.k('{"M": 1, "L": 1}', 1, 0), null, who);
  out := out || pg_temp.chk('a save sees the order (nothing held: 0051''s words)',
    pg_temp.no(res, 'Not enough T-shirt L: 0 free (floor 1 + boxes 0 − 1 for open orders); this kit needs 1 more'), res);
  perform kit_cancel_order(o, 'test 0057', who);
  out := out || pg_temp.chk('the order cancelled: held again',
    kit_expo_held(ev, 'tshirt', 'L') = 1 and kit_expo_held(ev, 'kit', null) = 1
    and pg_temp.st(ev, 'tshirt', 'L') = '1/0/0/1/0', null);

  -- -------------------------------------------------------------------------------------------- 5. Collected, back to usual
  res := kit_desk_order(ev, array[rA], 'TH', who);
  update kit_orders set status = 'fulfilled', fulfilled_at = now(), fulfilled_by = who
  where id = (res->>'orderId')::uuid;
  out := out || pg_temp.chk('collected: nothing held, L free again',
    (res->>'ok')::boolean and kit_reg_collected(rA) and kit_expo_held(ev, 'tshirt', 'L') = 0
    and kit_expo_held(ev, 'kit', null) = 0 and pg_temp.st(ev, 'tshirt', 'L') = '1/0/0/0/1', res);
  res := kit_support_kit_save(rB, pg_temp.k('{"M": 1, "L": 1}', 1, 0), null, who);
  out := out || pg_temp.chk('B now takes the L', (res->>'ok')::boolean and kit_expo_held(ev, 'tshirt', 'L') = 1, res);
  res := kit_support_kit_save(rB, null, null, who);
  out := out || pg_temp.chk('B back to the usual kit: nothing held',
    pg_temp.yes(res, 'Back to the usual kit: T-shirt M · Kit')
    and (select kit_items is null from registrations where id = rB) and kit_expo_held(ev, 'tshirt', 'L') = 0, res);

  -- -------------------------------------------------------------------------------------------- 6. A size swap
  res := kit_support_kit_save(rS, pg_temp.k('{"L": 1}', 1, 0), null, who);
  out := out || pg_temp.chk('swap M → L: the usual kit becomes L, nothing held, L still free',
    (res->>'ok')::boolean
    and (select tshirt_size = 'L' and kit_items is null from registrations where id = rS)
    and kit_expo_held(ev, 'tshirt', 'L') = 0 and pg_temp.st(ev, 'tshirt', 'L') = '1/0/0/0/1', res);
  perform kit_support_kit_save(rB, pg_temp.k('{"M": 1, "L": 1}', 1, 0), null, who);
  res := kit_support_kit_save(rS2, pg_temp.k('{"L": 1}', 1, 0), null, who);
  out := out || pg_temp.chk('a swap still needs a free L',
    pg_temp.no(res, 'Not enough T-shirt L: 0 free (floor 1 + boxes 0 − 0 for open orders − 1 held by saved kits); this kit needs 1 more')
    and (select tshirt_size = 'M' from registrations where id = rS2), res);

  -- -------------------------------------------------------------------------------------------- 7. BIB
  res := kit_support_kit_save(rBib, pg_temp.k('{"M": 1}', 1, 0, 0), null, who);
  out := out || pg_temp.chk('BIB off refused', pg_temp.no(res, 'The BIB is set in Edit registration'), res);
  res := kit_support_kit_save(rS2, pg_temp.k('{"M": 1}', 1, 0, 1), null, who);
  out := out || pg_temp.chk('BIB on refused', pg_temp.no(res, 'The BIB is set in Edit registration'), res);
  out := out || pg_temp.chk('the refusals changed nothing',
    (select count(*) from registrations where id in (rBib, rS2) and kit_items is null) = 2, null);
  res := kit_support_kit_save(rBib, pg_temp.k('{"M": 1}', 2, 0, 1), null, who);
  out := out || pg_temp.chk('the usual BIB kept, a kit added: saved, one kit held',
    pg_temp.yes(res, 'Saved: Test 0057 Bib collects BIB · T-shirt M · Kit × 2. Send them to the desk.')
    and kit_expo_held(ev, 'kit', null) = 1, res);

  -- -------------------------------------------------------------------------------------------- 8. Rights
  select coalesce(jsonb_agg(fn.sig), '[]'::jsonb) into res
  from (values
    ('kit_expo_held(uuid, text, text)'),
    ('kit_expo_stock(uuid, text, text)'),
    ('kit_desk_order(uuid, uuid[], text, text)'),
    ('kit_support_kit_save(uuid, jsonb, text, text)')) fn(sig)
  where case when to_regprocedure(fn.sig) is null then true
             else not has_function_privilege('service_role', fn.sig, 'execute')
                  or has_function_privilege('anon', fn.sig, 'execute')
                  or has_function_privilege('authenticated', fn.sig, 'execute') end;
  out := out || pg_temp.chk('the new and replaced functions: service role only (4)', res = '[]'::jsonb, res);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
