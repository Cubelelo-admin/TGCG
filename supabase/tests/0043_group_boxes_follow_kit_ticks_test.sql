-- Test script for 0043_group_boxes_follow_kit_ticks.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It makes a test group in the live event (paid Other Registrations, so no race seat is used) with one runner
-- per case, generates boxes, and checks:
--   - a full runner gets BIB, T-shirt and pack; no size: no T-shirt; T-shirt off: no T-shirt; BIB off: no BIB;
--     kit bag off: no pack; a child: T-shirt only; all three off: not boxed at all;
--   - packing the box: once its items are in, it turns Ready (no unscannable "TS-?" left);
--   - kit_handover's "in no box" count leaves out the nothing-to-collect runner, still counts a real one;
--   - the tidy-up (same block as the migration): an open box loses unscanned items the ticks don't give and
--     turns Ready when the rest is in; a box left empty is removed; scanned items and staged boxes are untouched.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change
-- (BIBs, registration codes and box codes skip a few numbers). kit_generate_boxes also boxes any real
-- corporate runner still without a box; that is rolled back too.
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

-- A paid corporate test runner (Other Registration) with these ticks and size; p_child makes a SUPERHERO child.
create or replace function pg_temp.runner(p_ev uuid, p_cat uuid, p_name text, p_group text, p_size text,
                                          p_bib boolean, p_tshirt boolean, p_bag boolean, p_child boolean default false)
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, bib_number, accepted_waiver, accepted_rules, kit_channel, kit_group,
                             kit_bib, kit_tshirt, kit_bag)
  values (p_ev, p_cat, 'paid', 0, p_name, 'other', p_size, case when p_child then 'SUPERHERO' end, true, true,
          'corporate', p_group, p_bib, p_tshirt, p_bag)
  returning id into v;
  return v;
end $$;

-- The kinds of a runner's items, sorted, e.g. 'bib,pack,tshirt:M'.
create or replace function pg_temp.items(p_reg uuid) returns text language sql as $$
  select coalesce(string_agg(kind || coalesce(':' || size, ''), ',' order by kind), '')
  from kit_items where registration_id = p_reg
$$;

-- The tidy-up block of the migration, as a function so the test can run it.
create or replace function pg_temp.tidy() returns void language plpgsql as $$
declare
  b record;
  v_removed int;
  v_total int;
  v_done int;
begin
  for b in select id, code, event_id from kit_boxes where kind = 'group_box' and status = 'open' order by code loop
    delete from kit_items i
    using registrations r
    where i.box_id = b.id and i.scanned_at is null and r.id = i.registration_id
      and ((i.kind = 'tshirt' and (not r.kit_tshirt or i.size is null or trim(i.size) = ''))
        or (i.kind = 'bib' and not r.kit_bib)
        or (i.kind = 'pack' and not r.kit_bag));
    get diagnostics v_removed = row_count;
    continue when v_removed = 0;

    select count(*), count(scanned_at) into v_total, v_done from kit_items where box_id = b.id;
    if v_total = 0 then
      delete from kit_boxes where id = b.id;
      insert into kit_log (event_id, box_code, action, detail, actor)
      values (b.event_id, b.code, 'fix_items', v_removed || ' item(s) the kit ticks don''t give; box empty, removed', '0043');
    elsif v_done = v_total then
      update kit_boxes set status = 'ready', ready_at = now() where id = b.id;
      insert into kit_log (event_id, box_code, action, detail, actor)
      values (b.event_id, b.code, 'fix_items', v_removed || ' item(s) the kit ticks don''t give; every other item in, ready', '0043');
    else
      insert into kit_log (event_id, box_code, action, detail, actor)
      values (b.event_id, b.code, 'fix_items', v_removed || ' item(s) the kit ticks don''t give, removed', '0043');
    end if;
  end loop;
end $$;

-- An old-style (pre-0043) group box with raw items; p_scanned lists the kinds already scanned.
create or replace function pg_temp.old_box(p_ev uuid, p_group text, p_no int, p_status text) returns uuid
language plpgsql as $$
declare v uuid;
begin
  insert into kit_boxes (event_id, code, kind, kit_group, box_no, status)
  values (p_ev, 'KB-T' || lpad(nextval('kit_box_code_seq')::text, 6, '0'), 'group_box', p_group, p_no, p_status)
  returning id into v;
  return v;
end $$;

do $$
declare
  ev uuid;
  cat uuid;
  g text := 'Test 0043 A';
  g2 text := 'Test 0043 B';
  r_full uuid; r_nosize uuid; r_noshirt uuid; r_nobib uuid; r_nobag uuid; r_kid uuid; r_none uuid; r_late uuid; r_bibkept uuid;
  t1 uuid; t2 uuid; t3 uuid; t4 uuid;
  bx uuid; bx_empty uuid; bx_staged uuid;
  v_bib text;
  rcv uuid; c uuid;
  res jsonb;
  v_n int;
  v_box text;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id into cat from ticket_categories where event_id = ev and bib_prefix is not null and not hidden_from_picker
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no race category'; end if;

  -- 1. Generate: one runner per case.
  r_full := pg_temp.runner(ev, cat, 'Test Tick Full', g, 'M', true, true, true);
  select kit_group into g from registrations where id = r_full;
  r_nosize := pg_temp.runner(ev, cat, 'Test Tick No Size', g, null, true, true, true);
  r_noshirt := pg_temp.runner(ev, cat, 'Test Tick Shirt Off', g, 'L', true, false, true);
  r_nobib := pg_temp.runner(ev, cat, 'Test Tick Bib Off', g, 'S', false, true, true);
  r_nobag := pg_temp.runner(ev, cat, 'Test Tick Bag Off', g, 'XL', true, true, false);
  r_kid := pg_temp.runner(ev, cat, 'Test Tick Kid', g, 'XS', true, true, true, true);
  r_none := pg_temp.runner(ev, cat, 'Test Tick Nothing', g, 'M', false, false, false);
  -- BIB unticked after the number was given: the number stays, the box gets no BIB.
  r_bibkept := pg_temp.runner(ev, cat, 'Test Tick Bib Kept', g, 'M', true, true, true);
  update registrations set kit_bib = false where id = r_bibkept;
  res := kit_generate_boxes(ev);

  out := out || pg_temp.chk('full runner: BIB, T-shirt, pack',
    pg_temp.items(r_full) = 'bib,pack,tshirt:M', to_jsonb(pg_temp.items(r_full)));
  out := out || pg_temp.chk('no T-shirt size: no T-shirt item (no "TS-?")',
    pg_temp.items(r_nosize) = 'bib,pack', to_jsonb(pg_temp.items(r_nosize)));
  out := out || pg_temp.chk('T-shirt unticked: no T-shirt',
    pg_temp.items(r_noshirt) = 'bib,pack', to_jsonb(pg_temp.items(r_noshirt)));
  out := out || pg_temp.chk('BIB unticked: no BIB (and no BIB number for an Other Registration)',
    pg_temp.items(r_nobib) = 'pack,tshirt:S' and (select bib_number is null from registrations where id = r_nobib),
    to_jsonb(pg_temp.items(r_nobib)));
  out := out || pg_temp.chk('BIB unticked but the runner keeps a BIB number: no BIB in the box',
    pg_temp.items(r_bibkept) = 'pack,tshirt:M' and (select bib_number is not null from registrations where id = r_bibkept),
    jsonb_build_object('items', pg_temp.items(r_bibkept), 'bib', (select bib_number from registrations where id = r_bibkept)));
  out := out || pg_temp.chk('kit bag unticked: no pack',
    pg_temp.items(r_nobag) = 'bib,tshirt:XL', to_jsonb(pg_temp.items(r_nobag)));
  out := out || pg_temp.chk('child: T-shirt only',
    pg_temp.items(r_kid) = 'tshirt:XS', to_jsonb(pg_temp.items(r_kid)));
  out := out || pg_temp.chk('all three unticked: not boxed',
    pg_temp.items(r_none) = '', to_jsonb(pg_temp.items(r_none)));
  out := out || pg_temp.chk('one box for the group',
    (select count(*) from kit_boxes where event_id = ev and kind = 'group_box' and kit_group = g) = 1, null);
  out := out || pg_temp.chk('generate again: nothing new for the group',
    (kit_generate_boxes(ev)->>'groupBoxes') is not null
    and (select count(*) from kit_boxes where event_id = ev and kind = 'group_box' and kit_group = g) = 1, null);

  -- 2. Packing the box: every item can be scanned, then it is Ready.
  select code, id into v_box, bx from kit_boxes where event_id = ev and kind = 'group_box' and kit_group = g;
  for v_bib in select reg.bib_number from kit_items i join registrations reg on reg.id = i.registration_id
               where i.box_id = bx and i.kind = 'bib' loop
    perform kit_scan(v_box, v_bib, 'test');
  end loop;
  for v_bib in select 'TS-' || size from kit_items where box_id = bx and kind = 'tshirt' loop
    perform kit_scan(v_box, v_bib, 'test');
  end loop;
  for v_n in select 1 from kit_items where box_id = bx and kind = 'pack' loop
    perform kit_scan(v_box, 'PACK', 'test');
  end loop;
  out := out || pg_temp.chk('box packs completely and turns Ready',
    (select status from kit_boxes where id = bx) = 'ready'
    and not exists (select 1 from kit_items where box_id = bx and scanned_at is null),
    (select jsonb_agg(kind || ':' || coalesce(size, '?')) from kit_items where box_id = bx and scanned_at is null));

  -- 3. Handover's "in no box" count: the nothing-to-collect runner doesn't count; a late real one does.
  update kit_boxes set status = 'staged', staged_at = now() where id = bx;
  rcv := (kit_receiver_add(ev, g, 'Test Tick Rep', '9000004301', 'test')->>'id')::uuid;
  insert into kit_handover_codes (event_id, kit_group, kind, receiver_id, mobile, code_hash, expires_at, verified_at)
  values (ev, g, 'otp', rcv, '9000004301', 'test', now() + interval '10 minutes', now()) returning id into c;
  r_late := pg_temp.runner(ev, cat, 'Test Tick Late', g, 'M', true, true, true);
  res := kit_handover(ev, g, rcv, c, ev::text || '/' || gen_random_uuid() || '.jpg', array[v_box], 'test');
  out := out || pg_temp.chk('unboxed count: the late runner only, not the nothing-to-collect one',
    not (res->>'ok')::boolean and res->>'result' = 'unboxed' and (res->>'count')::int = 1, res);
  delete from registrations where id = r_late;
  res := kit_handover(ev, g, rcv, c, ev::text || '/' || gen_random_uuid() || '.jpg', array[v_box], 'test');
  out := out || pg_temp.chk('without the late runner: handed over with no confirm',
    (res->>'ok')::boolean and (res->>'unboxed')::int = 0 and (res->>'runners')::int = 7, res);
  out := out || pg_temp.chk('the nothing-to-collect runner is not checked in by the handover',
    (select checked_in is not true from registrations where id = r_none), null);

  -- 4. Tidy-up of boxes made before 0043 (group B, items inserted the old way).
  t1 := pg_temp.runner(ev, cat, 'Test Tidy No Size', g2, null, true, true, true);
  select kit_group into g2 from registrations where id = t1;
  t2 := pg_temp.runner(ev, cat, 'Test Tidy Shirt Off', g2, 'L', true, false, true);
  t3 := pg_temp.runner(ev, cat, 'Test Tidy Only Shirt', g2, null, false, true, false);
  t4 := pg_temp.runner(ev, cat, 'Test Tidy Staged', g2, null, false, true, false);
  -- Box 1 (open): t1 = scanned BIB + scanned pack + unscanned shirt with no size; t2 = scanned BIB + pack,
  -- unscanned shirt L although unticked; a scanned no-size shirt stays (scanned items are never removed).
  bx := pg_temp.old_box(ev, g2, 1, 'open');
  insert into kit_items (box_id, registration_id, kind, size, scanned_at) values
    (bx, t1, 'bib', null, now()), (bx, t1, 'pack', null, now()), (bx, t1, 'tshirt', null, null),
    (bx, t2, 'bib', null, now()), (bx, t2, 'pack', null, now()), (bx, t2, 'tshirt', 'L', null);
  -- Box 2 (open): only t3's no-size shirt: it becomes empty and is removed.
  bx_empty := pg_temp.old_box(ev, g2, 2, 'open');
  insert into kit_items (box_id, registration_id, kind, size) values (bx_empty, t3, 'tshirt', null);
  -- Box 3 (staged): a no-size shirt in a box already staged is left alone.
  bx_staged := pg_temp.old_box(ev, g2, 3, 'staged');
  insert into kit_items (box_id, registration_id, kind, size) values (bx_staged, t4, 'tshirt', '');
  perform pg_temp.tidy();
  out := out || pg_temp.chk('tidy: unscanned items the ticks don''t give removed, scanned ones kept',
    pg_temp.items(t1) = 'bib,pack' and pg_temp.items(t2) = 'bib,pack',
    jsonb_build_object('t1', pg_temp.items(t1), 't2', pg_temp.items(t2)));
  out := out || pg_temp.chk('tidy: the box with every remaining item in turns Ready, logged',
    (select status from kit_boxes where id = bx) = 'ready'
    and exists (select 1 from kit_log where box_code = (select code from kit_boxes where id = bx)
                and action = 'fix_items' and detail like '2 item(s)%ready'), null);
  out := out || pg_temp.chk('tidy: a box left empty is removed',
    not exists (select 1 from kit_boxes where id = bx_empty), null);
  out := out || pg_temp.chk('tidy: a staged box is untouched',
    (select status from kit_boxes where id = bx_staged) = 'staged'
    and exists (select 1 from kit_items where box_id = bx_staged), null);
  select count(*) into v_n from kit_log where action = 'fix_items' and created_at > now() - interval '1 minute';
  perform pg_temp.tidy();
  out := out || pg_temp.chk('tidy run again: changes nothing',
    (select count(*) from kit_log where action = 'fix_items' and created_at > now() - interval '1 minute') = v_n, null);

  -- 5. Posture.
  select count(*) into v_n from (values
    ('kit_add_items(uuid, uuid, text, text)'),
    ('kit_generate_boxes(uuid, integer)'),
    ('kit_handover(uuid, text, uuid, uuid, text, text[], text, boolean)')) f(sig)
  where has_function_privilege('service_role', f.sig, 'execute')
    and not has_function_privilege('anon', f.sig, 'execute')
    and not has_function_privilege('authenticated', f.sig, 'execute');
  out := out || pg_temp.chk('functions: service role only', v_n = 3, to_jsonb(v_n));

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
