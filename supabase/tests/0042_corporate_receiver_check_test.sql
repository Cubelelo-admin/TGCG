-- Test script for 0042_corporate_receiver_check.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It makes two test groups in the live event (paid Other Registrations, so no race seat is used), with group
-- boxes already staged, adds receivers, and inserts code rows directly (the code hash check lives in the Node
-- route). It checks:
--   - receivers: bad name or mobile, a duplicate mobile and a 4th receiver are refused; an unknown group is
--     refused; the same mobile in another group is fine; add and remove are logged;
--   - override codes: a short reason, a group with no boxes are refused; a good one is logged;
--   - kit_handover refuses a receiver of another group, a missing / unverified / other group's / other
--     receiver's / stale / used code, a missing, foreign or reused photo path;
--   - the unboxed confirm (0041) comes after those checks and doesn't use up the code;
--   - with an OTP: receiver copied, verified_by, code_id, photo_path, code used, runners checked in, log line;
--   - with an override: verified_by 'override', the reason in the log;
--   - removing a receiver after the handover keeps the handover's copy of the name and mobile;
--   - RLS on the new tables, functions service-role only, the bucket is private.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change
-- (BIBs, registration codes and box codes skip a few numbers).
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

-- A paid corporate test runner in this group.
create or replace function pg_temp.runner(p_ev uuid, p_cat uuid, p_name text, p_group text)
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group)
  values (p_ev, p_cat, 'paid', 0, p_name, 'other', 'M', true, true, 'corporate', p_group)
  returning id into v;
  return v;
end $$;

-- A staged group box for these runners; returns the box code.
create or replace function pg_temp.box(p_ev uuid, p_group text, p_no int, p_regs uuid[])
returns text language plpgsql as $$
declare
  v_box uuid;
  v_code text := 'KB-T' || lpad(nextval('kit_box_code_seq')::text, 6, '0');
  r uuid;
begin
  insert into kit_boxes (event_id, code, kind, kit_group, box_no, status, ready_at, staged_at)
  values (p_ev, v_code, 'group_box', p_group, p_no, 'staged', now(), now()) returning id into v_box;
  foreach r in array p_regs loop
    perform kit_add_items(v_box, r, (select bib_number from registrations where id = r), 'M');
  end loop;
  return v_code;
end $$;

-- A WhatsApp code row, verified p_ago ago (null = not verified).
create or replace function pg_temp.otp(p_ev uuid, p_group text, p_rcv uuid, p_ago interval)
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into kit_handover_codes (event_id, kit_group, kind, receiver_id, mobile, code_hash, expires_at, verified_at)
  values (p_ev, p_group, 'otp', p_rcv, (select mobile from kit_group_receivers where id = p_rcv), 'test',
          now() + interval '10 minutes', now() - p_ago)
  returning id into v;
  return v;
end $$;

create or replace function pg_temp.photo(p_ev uuid) returns text language sql as $$
  select p_ev::text || '/' || gen_random_uuid()::text || '.jpg'
$$;

do $$
declare
  ev uuid;
  ev2 uuid;
  cat uuid;
  ga text := 'Test 0042 A';
  gb text := 'Test 0042 B';
  a1 uuid; a2 uuid; loose uuid; b1 uuid;
  bxa text; bxb text;
  ra1 uuid; ra2 uuid; ra3 uuid; rb1 uuid;
  c uuid; c_ok uuid; c_ov uuid;
  ph text;
  res jsonb;
  v_det text;
  v_n int;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id into cat from ticket_categories where event_id = ev and bib_prefix is not null and not hidden_from_picker
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no race category'; end if;
  select id into ev2 from events where id <> ev limit 1;

  -- Group A: one box (a1, a2) and 'loose', paid but in no box. Group B: one box (b1).
  a1 := pg_temp.runner(ev, cat, 'Test Recv One', ga);
  select kit_group into ga from registrations where id = a1;  -- after any case normalising trigger
  a2 := pg_temp.runner(ev, cat, 'Test Recv Two', ga);
  loose := pg_temp.runner(ev, cat, 'Test Recv Loose', ga);
  bxa := pg_temp.box(ev, ga, 1, array[a1, a2]);
  b1 := pg_temp.runner(ev, cat, 'Test Recv Bee', gb);
  select kit_group into gb from registrations where id = b1;
  bxb := pg_temp.box(ev, gb, 1, array[b1]);

  -- 1. Receivers.
  res := kit_receiver_add(ev, ga, ' Test Rep One ', '9000004201', 'test');
  ra1 := (res->>'id')::uuid;
  out := out || pg_temp.chk('receiver added, name trimmed, logged',
    (res->>'ok')::boolean and (select name from kit_group_receivers where id = ra1) = 'Test Rep One'
    and exists (select 1 from kit_log where event_id = ev and action = 'receiver_add'
                and detail = ga || ': Test Rep One (9000004201)'), res);
  res := kit_receiver_add(ev, ga, 'X', '9000004202', 'test');
  out := out || pg_temp.chk('one-letter name: refused',
    not (res->>'ok')::boolean and res->>'message' = 'Enter the receiver''s name', res);
  res := kit_receiver_add(ev, ga, 'Test Rep Bad', '1234567890', 'test');
  out := out || pg_temp.chk('bad mobile: refused',
    not (res->>'ok')::boolean and res->>'message' = 'Enter a 10-digit mobile number', res);
  res := kit_receiver_add(ev, ga, 'Test Rep Dup', '9000004201', 'test');
  out := out || pg_temp.chk('duplicate mobile in the group: refused',
    not (res->>'ok')::boolean and res->>'message' = '9000004201 is already a receiver of ' || ga, res);
  res := kit_receiver_add(ev, 'Test 0042 Nobody', 'Test Rep', '9000004209', 'test');
  out := out || pg_temp.chk('unknown group: refused',
    not (res->>'ok')::boolean and res->>'message' = 'No corporate group named Test 0042 Nobody', res);
  ra2 := (kit_receiver_add(ev, ga, 'Test Rep Two', '9000004202', 'test')->>'id')::uuid;
  ra3 := (kit_receiver_add(ev, ga, 'Test Rep Three', '9000004203', 'test')->>'id')::uuid;
  res := kit_receiver_add(ev, ga, 'Test Rep Four', '9000004204', 'test');
  out := out || pg_temp.chk('a 4th receiver: refused',
    ra2 is not null and ra3 is not null and not (res->>'ok')::boolean
    and res->>'message' = ga || ' already has 3 receivers: remove one first', res);
  res := kit_receiver_add(ev, gb, 'Test Rep Bee', '9000004201', 'test');
  rb1 := (res->>'id')::uuid;
  out := out || pg_temp.chk('same mobile in another group: allowed', (res->>'ok')::boolean, res);
  res := kit_receiver_remove(ra3, 'test');
  out := out || pg_temp.chk('receiver removed and logged',
    (res->>'ok')::boolean and not exists (select 1 from kit_group_receivers where id = ra3)
    and exists (select 1 from kit_log where event_id = ev and action = 'receiver_remove'
                and detail = ga || ': Test Rep Three (9000004203)'), res);
  res := kit_receiver_remove(ra3, 'test');
  out := out || pg_temp.chk('removing it again: not found',
    not (res->>'ok')::boolean and res->>'message' = 'Receiver not found', res);

  -- 2. Override codes.
  res := kit_override_code(ev, gb, 'hash', ' no ', 'test');
  out := out || pg_temp.chk('override with a short reason: refused',
    not (res->>'ok')::boolean and res->>'message' = 'Enter a reason (at least 3 characters)', res);
  res := kit_override_code(ev, 'Test 0042 Nobody', 'hash', 'rep phone dead', 'test');
  out := out || pg_temp.chk('override for a group with no boxes: refused',
    not (res->>'ok')::boolean and res->>'message' = 'No boxes for this group', res);
  res := kit_override_code(ev, gb, 'hash', 'rep phone dead', 'admin@test');
  c_ov := (res->>'id')::uuid;
  out := out || pg_temp.chk('override code made: 15 minutes, logged',
    (res->>'ok')::boolean
    and (select kind = 'override' and reason = 'rep phone dead' and created_by = 'admin@test'
            and expires_at between now() + interval '14 minutes' and now() + interval '16 minutes'
         from kit_handover_codes where id = c_ov)
    and exists (select 1 from kit_log where event_id = ev and action = 'override_code'
                and detail = gb || ': rep phone dead'), res);

  -- 3. Handover refusals (group A; a verified fresh code and a photo unless the case says otherwise).
  c_ok := pg_temp.otp(ev, ga, ra1, interval '1 minute');
  ph := pg_temp.photo(ev);
  res := kit_handover(ev, ga, rb1, c_ok, ph, array[bxa], 'test');
  out := out || pg_temp.chk('receiver of another group: refused',
    not (res->>'ok')::boolean and res->>'message' = 'Pick an authorised receiver of ' || ga, res);
  res := kit_handover(ev, ga, null, c_ok, ph, array[bxa], 'test');
  out := out || pg_temp.chk('no receiver: refused',
    not (res->>'ok')::boolean and res->>'message' = 'Pick an authorised receiver of ' || ga, res);
  res := kit_handover(ev, ga, ra1, null, ph, array[bxa], 'test');
  out := out || pg_temp.chk('no code: refused',
    not (res->>'ok')::boolean and res->>'message' = 'Verify the WhatsApp code first', res);
  c := pg_temp.otp(ev, ga, ra1, null);
  res := kit_handover(ev, ga, ra1, c, ph, array[bxa], 'test');
  out := out || pg_temp.chk('unverified code: refused',
    not (res->>'ok')::boolean and res->>'message' = 'Verify the WhatsApp code first', res);
  c := pg_temp.otp(ev, gb, rb1, interval '1 minute');
  res := kit_handover(ev, ga, ra1, c, ph, array[bxa], 'test');
  out := out || pg_temp.chk('code of another group: refused',
    not (res->>'ok')::boolean and res->>'message' = 'Verify the WhatsApp code first', res);
  c := pg_temp.otp(ev, ga, ra2, interval '1 minute');
  res := kit_handover(ev, ga, ra1, c, ph, array[bxa], 'test');
  out := out || pg_temp.chk('code sent to another receiver: refused',
    not (res->>'ok')::boolean and res->>'message' = 'This code was sent to a different receiver: send a new one', res);
  c := pg_temp.otp(ev, ga, ra1, interval '16 minutes');
  res := kit_handover(ev, ga, ra1, c, ph, array[bxa], 'test');
  out := out || pg_temp.chk('code verified 16 minutes ago: refused',
    not (res->>'ok')::boolean and res->>'message' = 'The code was verified more than 15 minutes ago: send a new one', res);
  res := kit_handover(ev, ga, ra1, c_ok, null, array[bxa], 'test');
  out := out || pg_temp.chk('no photo: refused',
    not (res->>'ok')::boolean and res->>'message' = 'Take a photo of the receiver with the boxes', res);
  res := kit_handover(ev, ga, ra1, c_ok, coalesce(ev2, gen_random_uuid())::text || '/' || gen_random_uuid() || '.jpg',
                      array[bxa], 'test');
  out := out || pg_temp.chk('photo path under another event: refused',
    not (res->>'ok')::boolean and res->>'message' = 'The photo upload wasn''t recognised: take it again', res);
  res := kit_handover(ev, ga, ra1, c_ok, ev::text || '/../x.jpg', array[bxa], 'test');
  out := out || pg_temp.chk('odd photo path: refused',
    not (res->>'ok')::boolean and res->>'message' = 'The photo upload wasn''t recognised: take it again', res);
  out := out || pg_temp.chk('after every refusal: nothing handed over, code unused',
    not exists (select 1 from kit_handovers where kit_group = ga)
    and (select status from kit_boxes where code = bxa) = 'staged'
    and (select handover_id is null from kit_handover_codes where id = c_ok), null);

  -- 4. Unboxed confirm, then success with the same code.
  res := kit_handover(ev, ga, ra1, c_ok, ph, array[lower(bxa)], 'test');
  out := out || pg_temp.chk('unboxed runner: refused with result and count, code not used',
    not (res->>'ok')::boolean and res->>'result' = 'unboxed' and (res->>'count')::int = 1
    and (select handover_id is null from kit_handover_codes where id = c_ok), res);
  res := kit_handover(ev, ga, ra1, c_ok, ph, array[bxa], 'test', true);
  out := out || pg_temp.chk('OTP handover: accepted with message, receiver and method',
    (res->>'ok')::boolean and res->>'message' = 'Handed over: 1 box, 2 runners'
    and res->>'receiverName' = 'Test Rep One' and res->>'verifiedBy' = 'otp', res);
  out := out || pg_temp.chk('handover row: receiver copied, verified_by, code_id, photo_path',
    exists (select 1 from kit_handovers where kit_group = ga and receiver_name = 'Test Rep One'
            and receiver_mobile = '9000004201' and receiver_id = ra1 and verified_by = 'otp'
            and code_id = c_ok and photo_path = ph and box_count = 1), null);
  out := out || pg_temp.chk('code marked used; runners checked in; the unboxed one not',
    (select handover_id = (res->>'handoverId')::uuid from kit_handover_codes where id = c_ok)
    and (select count(*) from registrations where id in (a1, a2) and checked_in) = 2
    and (select not checked_in from registrations where id = loose), null);
  select detail into v_det from kit_log where event_id = ev and action = 'handover' and detail like ga || ' → %'
  order by id desc limit 1;
  out := out || pg_temp.chk('log line: receiver, counts, OTP, photo',
    v_det = ga || ' → Test Rep One (9000004201) · 1 boxes, 2 runners, 1 in no box · OTP · photo', to_jsonb(v_det));

  -- 5. Group B with the override code; the used code and photo can't be reused.
  res := kit_handover(ev, gb, rb1, c_ok, pg_temp.photo(ev), array[bxb], 'test');
  out := out || pg_temp.chk('group A''s used code on group B: refused',
    not (res->>'ok')::boolean and res->>'message' = 'Verify the WhatsApp code first', res);
  update kit_handover_codes set verified_at = now() where id = c_ov;
  res := kit_handover(ev, gb, rb1, c_ov, ph, array[bxb], 'test');
  out := out || pg_temp.chk('photo already used by another handover: refused',
    not (res->>'ok')::boolean and res->>'message' = 'The photo upload wasn''t recognised: take it again', res);
  res := kit_handover(ev, gb, rb1, c_ov, pg_temp.photo(ev), array[bxb], 'test');
  select detail into v_det from kit_log where event_id = ev and action = 'handover' and detail like gb || ' → %'
  order by id desc limit 1;
  out := out || pg_temp.chk('override handover: accepted, verified_by override, reason in the log',
    (res->>'ok')::boolean and res->>'verifiedBy' = 'override'
    and exists (select 1 from kit_handovers where kit_group = gb and verified_by = 'override' and code_id = c_ov)
    and v_det = gb || ' → Test Rep Bee (9000004201) · 1 boxes, 1 runners · admin override (admin@test: rep phone dead) · photo',
    jsonb_build_object('res', res, 'log', v_det));
  update kit_boxes set status = 'staged' where code = bxb;
  res := kit_handover(ev, gb, rb1, c_ov, pg_temp.photo(ev), array[bxb], 'test');
  out := out || pg_temp.chk('the used override code: refused',
    not (res->>'ok')::boolean and res->>'message' = 'This code was already used for a handover', res);
  res := kit_override_code(ev, ga, 'hash', 'rep phone dead', 'test');
  out := out || pg_temp.chk('override for a group already handed over: refused',
    not (res->>'ok')::boolean and res->>'message' = ga || ' is already handed over', res);

  -- 6. Removing a receiver after the handover.
  perform kit_receiver_remove(ra1, 'test');
  out := out || pg_temp.chk('receiver removed after handover: the handover keeps its copy',
    exists (select 1 from kit_handovers where kit_group = ga and receiver_id is null
            and receiver_name = 'Test Rep One' and receiver_mobile = '9000004201')
    and (select receiver_id is null from kit_handover_codes where id = c_ok), null);

  -- 7. Posture.
  out := out || pg_temp.chk('RLS on, no policies on the new tables',
    (select bool_and(relrowsecurity) from pg_class where relname in ('kit_group_receivers', 'kit_handover_codes'))
    and not exists (select 1 from pg_policies where tablename in ('kit_group_receivers', 'kit_handover_codes')), null);
  select count(*) into v_n from (values
    ('kit_receiver_add(uuid, text, text, text, text)'),
    ('kit_receiver_remove(uuid, text)'),
    ('kit_override_code(uuid, text, text, text, text)'),
    ('kit_handover(uuid, text, uuid, uuid, text, text[], text, boolean)')) f(sig)
  where has_function_privilege('service_role', f.sig, 'execute')
    and not has_function_privilege('anon', f.sig, 'execute')
    and not has_function_privilege('authenticated', f.sig, 'execute');
  out := out || pg_temp.chk('functions: service role only', v_n = 4, to_jsonb(v_n));
  out := out || pg_temp.chk('one corporate kit_handover; the 0041 version is gone',
    to_regprocedure('kit_handover(uuid, text, text, text, text[], text, boolean)') is null
    and (select count(*) from pg_proc where proname = 'kit_handover') = 2, null);
  out := out || pg_temp.chk('bucket kit-handovers is private',
    exists (select 1 from storage.buckets where id = 'kit-handovers' and not public), null);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
