-- Test script for 0055_one_pigeonhole_size.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it checks the single pigeonhole size:
--   - every pigeonhole is one size, and a new one gets it;
--   - kit_setup_desks takes one number per desk (1 to 30), adds and retires to match, a busy one keeps its order;
--   - kit_create_order puts a single or a group in any free pigeonhole of the desk, by number (TP4 before TP10),
--     and says "No free pigeonhole at TP" when there is none;
--   - rights.
-- Test rows use names starting "Test 0055" and desk TP. Live pickers are paused for the run (setting up TP alone
-- retires the live desks' pigeonholes for the run too). Everything is rolled back.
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

create or replace function pg_temp.hole(p_order uuid) returns text language sql as $$
  select h.label from kit_orders o join kit_pigeonholes h on h.id = o.pigeonhole_id where o.id = p_order
$$;

-- The desk's current pigeonholes, by number: 'TP1,TP2,…'.
create or replace function pg_temp.holes(p_event uuid, p_desk text) returns text language sql as $$
  select string_agg(label, ',' order by length(label), label) from kit_pigeonholes
  where event_id = p_event and station = p_desk and retired_at is null
$$;

-- A paid expo test runner with a T-shirt (M) and a kit bag. Returns the id.
create or replace function pg_temp.reg(p_event uuid, p_cat uuid, p_name text) returns uuid language plpgsql as $$
declare
  v uuid;
begin
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag, kit_channel)
  values (p_event, p_cat, 'paid', 0, p_name, 'manual', 'M', true, true, false, true, true, 'expo')
  returning id into v;
  return v;
end $$;

do $$
declare
  ev uuid;
  cat uuid;
  who text := 'test0055';
  res jsonb;
  v_n int;
  v_txt text;
  r1 uuid; r2 uuid; r3 uuid; r4 uuid; r5 uuid; r6 uuid; r7 uuid;
  o1 uuid; o2 uuid; o3 uuid; o5 uuid;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id into cat from ticket_categories
  where event_id = ev and bib_prefix is not null and not hidden_from_picker and bib_fixed_label is null
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no race category'; end if;

  -- -------------------------------------------------------------------------------------------- 1. Shape
  select count(*) into v_n from kit_pigeonholes where size <> 'large';
  out := out || pg_temp.chk('every pigeonhole is one size', v_n = 0, to_jsonb(v_n));
  out := out || pg_temp.chk('a new pigeonhole gets that size by default',
    (select column_default from information_schema.columns
     where table_schema = 'public' and table_name = 'kit_pigeonholes' and column_name = 'size') like '''large''%', null);
  v_txt := pg_get_function_arguments(to_regprocedure('kit_setup_desks(uuid, text[], int, text)'));
  out := out || pg_temp.chk('kit_setup_desks takes p_holes (default 4)', v_txt like '%p_holes integer DEFAULT 4%',
    to_jsonb(v_txt));

  -- The run's own world (all rolled back).
  update kit_pickers set active = false where event_id = ev;

  -- -------------------------------------------------------------------------------------------- 2. Desks
  out := out || pg_temp.chk('0 pigeonholes refused',
    pg_temp.no(kit_setup_desks(ev, array['TP'], 0, who), 'Pigeonholes per desk: 1 to 30'), null);
  out := out || pg_temp.chk('31 pigeonholes refused',
    pg_temp.no(kit_setup_desks(ev, array['TP'], 31, who), 'Pigeonholes per desk: 1 to 30'), null);
  out := out || pg_temp.chk('a bad desk name still refused',
    pg_temp.no(kit_setup_desks(ev, array['T1'], 3, who), 'Desk names are 1 to 3 letters: T1'), null);

  res := kit_setup_desks(ev, array['tp'], 3, who);
  out := out || pg_temp.chk('3 per desk: TP1-TP3, added 3',
    (res->>'ok')::boolean and (res->>'added')::int = 3 and pg_temp.holes(ev, 'TP') = 'TP1,TP2,TP3', res);
  out := out || pg_temp.chk('the message says how many each',
    res->>'message' like 'Desks TP ready with 3 pigeonholes each: 3 added, %', res);
  select count(*) into v_n from kit_pigeonholes where event_id = ev and station = 'TP' and size <> 'large';
  out := out || pg_temp.chk('all of one size', v_n = 0, to_jsonb(v_n));
  res := kit_setup_desks(ev, array['TP'], 3, who);
  out := out || pg_temp.chk('again: nothing added or retired',
    (res->>'added')::int = 0 and (res->>'retired')::int = 0, res);

  -- -------------------------------------------------------------------------------------------- 3. Orders
  r1 := pg_temp.reg(ev, cat, 'Test 0055 One');
  r2 := pg_temp.reg(ev, cat, 'Test 0055 Group A');
  r3 := pg_temp.reg(ev, cat, 'Test 0055 Group B');
  r4 := pg_temp.reg(ev, cat, 'Test 0055 Three');
  r5 := pg_temp.reg(ev, cat, 'Test 0055 Four');
  r6 := pg_temp.reg(ev, cat, 'Test 0055 Group C');
  r7 := pg_temp.reg(ev, cat, 'Test 0055 Group D');

  res := kit_create_order(ev, array[r1], 'TP', who);
  o1 := (res->>'orderId')::uuid;
  out := out || pg_temp.chk('a single runner gets TP1', pg_temp.hole(o1) = 'TP1', res);
  res := kit_create_order(ev, array[r2, r3], 'tp', who);
  o2 := (res->>'orderId')::uuid;
  out := out || pg_temp.chk('a group gets the next free one, TP2 (no large one needed)', pg_temp.hole(o2) = 'TP2', res);
  res := kit_create_order(ev, array[r4], 'TP', who);
  o3 := (res->>'orderId')::uuid;
  out := out || pg_temp.chk('a single runner gets TP3', pg_temp.hole(o3) = 'TP3', res);
  res := kit_create_order(ev, array[r5], 'TP', who);
  out := out || pg_temp.chk('full desk: a single runner told no free pigeonhole',
    pg_temp.no(res, 'No free pigeonhole at TP: wait for one to be handed over'), res);
  res := kit_create_order(ev, array[r6, r7], 'TP', who);
  out := out || pg_temp.chk('full desk: a group told the same',
    pg_temp.no(res, 'No free pigeonhole at TP: wait for one to be handed over'), res);

  -- -------------------------------------------------------------------------------------------- 4. Fewer, then more
  res := kit_setup_desks(ev, array['TP'], 2, who);
  out := out || pg_temp.chk('down to 2: TP3 retired, still holding its order',
    (res->>'retired')::int = 1 and (res->>'busyRetired')::int = 1 and pg_temp.holes(ev, 'TP') = 'TP1,TP2'
    and pg_temp.hole(o3) = 'TP3', res);
  out := out || pg_temp.chk('the message says it holds an order until handover',
    res->>'message' like '%1 still hold an order until it is handed over%', res);

  res := kit_setup_desks(ev, array['TP'], 12, who);
  out := out || pg_temp.chk('up to 12: TP1-TP12, TP3 back and 9 new',
    (res->>'added')::int = 10 and pg_temp.holes(ev, 'TP') = 'TP1,TP2,TP3,TP4,TP5,TP6,TP7,TP8,TP9,TP10,TP11,TP12', res);
  res := kit_create_order(ev, array[r5], 'TP', who);
  o5 := (res->>'orderId')::uuid;
  out := out || pg_temp.chk('the next order goes by number: TP4, not TP10', pg_temp.hole(o5) = 'TP4', res);
  res := kit_create_order(ev, array[r6, r7], 'TP', who);
  out := out || pg_temp.chk('a group then gets TP5', pg_temp.hole((res->>'orderId')::uuid) = 'TP5', res);

  -- -------------------------------------------------------------------------------------------- 5. Rights
  select coalesce(jsonb_agg(fn.sig), '[]'::jsonb) into res
  from (values
    ('kit_setup_desks(uuid, text[], int, text)'),
    ('kit_create_order(uuid, uuid[], text, text, jsonb)')) fn(sig)
  where case when to_regprocedure(fn.sig) is null then true
             else not has_function_privilege('service_role', fn.sig, 'execute')
                  or has_function_privilege('anon', fn.sig, 'execute')
                  or has_function_privilege('authenticated', fn.sig, 'execute') end;
  out := out || pg_temp.chk('the replaced functions: service role only (2)', res = '[]'::jsonb, res);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
