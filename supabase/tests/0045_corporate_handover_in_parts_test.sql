-- Test script for 0045_corporate_handover_in_parts.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It makes two test groups in the live event (paid Other Registrations, so no race seat is used), adds a
-- receiver, and inserts code rows directly (the code hash check lives in the Node route). Group A has 5 boxes
-- (3 staged, 1 ready, 1 open) and a runner in no box; group B has one open box. It checks:
--   - no box staged, a non-staged box scanned, a staged box left out: refused;
--   - with boxes to come: result 'part' with the boxes' numbers and states, before the receiver check, and
--     nothing changed;
--   - the "in no box" confirm still applies on a part;
--   - a confirmed part: only its boxes handed over and only their runners collected, boxesLeft, message, log,
--     box_count;
--   - the next part needs a new code and a new photo; the last part asks nothing; then "already handed over";
--   - a late box goes out as one more part;
--   - the 8-input wrapper answers like p_confirm_part = false;
--   - both versions are service role only.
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

-- A group box in this state (open, ready or staged) holding these runners' items; returns the box code.
create or replace function pg_temp.box(p_ev uuid, p_group text, p_no int, p_regs uuid[], p_status text)
returns text language plpgsql as $$
declare
  v_box uuid;
  v_code text := 'KB-T' || lpad(nextval('kit_box_code_seq')::text, 6, '0');
  r uuid;
begin
  insert into kit_boxes (event_id, code, kind, kit_group, box_no, status, ready_at, staged_at)
  values (p_ev, v_code, 'group_box', p_group, p_no, p_status,
          case when p_status <> 'open' then now() end, case when p_status = 'staged' then now() end)
  returning id into v_box;
  foreach r in array p_regs loop
    perform kit_add_items(v_box, r, (select bib_number from registrations where id = r), 'M');
  end loop;
  return v_code;
end $$;

-- A WhatsApp code row for this receiver, verified a minute ago.
create or replace function pg_temp.otp(p_ev uuid, p_group text, p_rcv uuid)
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into kit_handover_codes (event_id, kit_group, kind, receiver_id, mobile, code_hash, expires_at, verified_at)
  values (p_ev, p_group, 'otp', p_rcv, (select mobile from kit_group_receivers where id = p_rcv), 'test',
          now() + interval '10 minutes', now() - interval '1 minute')
  returning id into v;
  return v;
end $$;

create or replace function pg_temp.photo(p_ev uuid) returns text language sql as $$
  select p_ev::text || '/' || gen_random_uuid()::text || '.jpg'
$$;

do $$
declare
  ev uuid;
  cat uuid;
  g text := 'Test 0045 A';
  gb text := 'Test 0045 B';
  r1 uuid; r2 uuid; r3 uuid; r4 uuid; r5 uuid; r6 uuid; loose uuid; rb uuid; rb2 uuid;
  b1 text; b2 text; b3 text; b4 text; b5 text; b6 text; bb text; bb2 text;
  rcv uuid;
  c1 uuid; c2 uuid; c3 uuid;
  ph1 text; ph2 text;
  h1 uuid;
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

  -- Group A: boxes 1-3 staged (r1-r3), box 4 ready (r4), box 5 open (r5); 'loose' is paid but in no box.
  r1 := pg_temp.runner(ev, cat, 'Test Part One', g);
  select kit_group into g from registrations where id = r1;  -- after any case normalising trigger
  r2 := pg_temp.runner(ev, cat, 'Test Part Two', g);
  r3 := pg_temp.runner(ev, cat, 'Test Part Three', g);
  r4 := pg_temp.runner(ev, cat, 'Test Part Four', g);
  r5 := pg_temp.runner(ev, cat, 'Test Part Five', g);
  loose := pg_temp.runner(ev, cat, 'Test Part Loose', g);
  b1 := pg_temp.box(ev, g, 1, array[r1], 'staged');
  b2 := pg_temp.box(ev, g, 2, array[r2], 'staged');
  b3 := pg_temp.box(ev, g, 3, array[r3], 'staged');
  b4 := pg_temp.box(ev, g, 4, array[r4], 'ready');
  b5 := pg_temp.box(ev, g, 5, array[r5], 'open');
  rcv := (kit_receiver_add(ev, g, 'Test Rep Part', '9000004501', 'test')->>'id')::uuid;
  c1 := pg_temp.otp(ev, g, rcv);
  ph1 := pg_temp.photo(ev);

  -- Group B: one open box.
  rb := pg_temp.runner(ev, cat, 'Test Part Bee', gb);
  select kit_group into gb from registrations where id = rb;
  bb := pg_temp.box(ev, gb, 1, array[rb], 'open');

  -- 1. Which boxes.
  res := kit_handover(ev, gb, null, null, null, array[bb], 'test', true, true);
  out := out || pg_temp.chk('no box staged: refused',
    not (res->>'ok')::boolean
    and res->>'message' = 'No box of ' || gb || ' is staged yet: stage the ready boxes first', res);

  res := kit_handover(ev, g, rcv, c1, ph1, array[b1, b2, b3, b4], 'test', true, true);
  out := out || pg_temp.chk('a ready box scanned with the staged ones: refused',
    not (res->>'ok')::boolean
    and res->>'message' = 'Scanned boxes do not match: scan every staged box of this group out', res);
  res := kit_handover(ev, g, rcv, c1, ph1, array[b1, b2], 'test', true, true);
  out := out || pg_temp.chk('a staged box left out: refused',
    not (res->>'ok')::boolean
    and res->>'message' = 'Scanned boxes do not match: scan every staged box of this group out', res);

  -- 2. The part question.
  res := kit_handover(ev, g, rcv, c1, ph1, array[b1, b2, b3], 'test', true, false);
  out := out || pg_temp.chk('boxes to come: result part with their numbers and states',
    not (res->>'ok')::boolean and res->>'result' = 'part' and (res->>'staged')::int = 3
    and res->'toCome' = '[{"boxNo": 4, "status": "ready"}, {"boxNo": 5, "status": "open"}]'::jsonb
    and res->>'message' = '2 boxes of ' || g || ' are not staged yet (#4 ready, #5 open). Hand over these 3 now?', res);
  res := kit_handover(ev, g, null, null, null, array[lower(b1), b2, b3], 'test', false, false);
  out := out || pg_temp.chk('the part question comes before the receiver, code and photo checks',
    res->>'result' = 'part', res);
  out := out || pg_temp.chk('after the part question: nothing handed over, code unused',
    not exists (select 1 from kit_handovers where kit_group = g)
    and (select count(*) from kit_boxes where code in (b1, b2, b3) and status = 'staged') = 3
    and (select handover_id is null from kit_handover_codes where id = c1), null);

  -- 3. The "in no box" confirm still applies on a part.
  res := kit_handover(ev, g, rcv, c1, ph1, array[b1, b2, b3], 'test', false, true);
  out := out || pg_temp.chk('part confirmed, a runner in no box: result unboxed, code unused',
    not (res->>'ok')::boolean and res->>'result' = 'unboxed' and (res->>'count')::int = 1
    and (select handover_id is null from kit_handover_codes where id = c1), res);

  -- 4. A confirmed part.
  res := kit_handover(ev, g, rcv, c1, ph1, array[b1, b2, b3], 'test', true, true);
  h1 := (res->>'handoverId')::uuid;
  out := out || pg_temp.chk('part handed over: message and boxesLeft',
    (res->>'ok')::boolean and res->>'message' = 'Handed over: 3 boxes, 3 runners · 2 boxes to come'
    and (res->>'boxesLeft')::int = 2 and (res->>'boxes')::int = 3, res);
  out := out || pg_temp.chk('only the part''s boxes handed over',
    (select count(*) from kit_boxes where code in (b1, b2, b3) and status = 'handed_over' and handover_id = h1) = 3
    and (select status from kit_boxes where code = b4) = 'ready'
    and (select status from kit_boxes where code = b5) = 'open', null);
  out := out || pg_temp.chk('only the part''s runners collected',
    (select count(*) from registrations where id in (r1, r2, r3) and checked_in) = 3
    and (select count(*) from registrations where id in (r4, r5, loose) and checked_in is true) = 0, null);
  out := out || pg_temp.chk('handover row: box_count 3',
    (select box_count from kit_handovers where id = h1) = 3, null);
  select detail into v_det from kit_log where event_id = ev and action = 'handover' and detail like g || ' → %'
  order by id desc limit 1;
  out := out || pg_temp.chk('log line says the boxes to come',
    v_det = g || ' → Test Rep Part (9000004501) · 3 boxes, 3 runners, 1 in no box · part: 2 boxes to come · OTP · photo',
    to_jsonb(v_det));

  -- 5. The next part needs its own code and photo.
  update kit_boxes set status = 'staged', staged_at = now() where code = b4;
  ph2 := pg_temp.photo(ev);
  res := kit_handover(ev, g, rcv, c1, ph2, array[b4], 'test', true, true);
  out := out || pg_temp.chk('next part with the used code: refused',
    not (res->>'ok')::boolean and res->>'message' = 'This code was already used for a handover', res);
  c2 := pg_temp.otp(ev, g, rcv);
  res := kit_handover(ev, g, rcv, c2, ph1, array[b4], 'test', true, true);
  out := out || pg_temp.chk('next part with the used photo: refused',
    not (res->>'ok')::boolean and res->>'message' = 'The photo upload wasn''t recognised: take it again', res);

  -- 6. The last part: no part question.
  update kit_boxes set status = 'staged', ready_at = now(), staged_at = now() where code = b5;
  res := kit_handover(ev, g, rcv, c2, ph2, array[b4, b5], 'test', true, false);
  out := out || pg_temp.chk('last part: no part question, boxesLeft 0, plain message',
    (res->>'ok')::boolean and res->>'message' = 'Handed over: 2 boxes, 2 runners' and (res->>'boxesLeft')::int = 0, res);
  out := out || pg_temp.chk('two handovers; the first part''s boxes keep their handover',
    (select count(*) from kit_handovers where kit_group = g) = 2
    and (select count(*) from kit_boxes where code in (b1, b2, b3) and handover_id = h1) = 3
    and (select count(*) from registrations where id in (r4, r5) and checked_in) = 2, null);

  res := kit_handover(ev, g, rcv, c2, ph2, array[b1], 'test', true, true);
  out := out || pg_temp.chk('all handed over: refused',
    not (res->>'ok')::boolean and res->>'message' = g || ' is already handed over', res);

  -- 7. A late box goes out as one more part.
  r6 := pg_temp.runner(ev, cat, 'Test Part Late', g);
  b6 := pg_temp.box(ev, g, 6, array[r6], 'staged');
  c3 := pg_temp.otp(ev, g, rcv);
  res := kit_handover(ev, g, rcv, c3, pg_temp.photo(ev), array[b6], 'test', true, false);
  out := out || pg_temp.chk('late box: handed over as a third part',
    (res->>'ok')::boolean and (res->>'boxesLeft')::int = 0
    and (select count(*) from kit_handovers where kit_group = g) = 3
    and (select checked_in from registrations where id = r6), res);

  -- 8. The 8-input wrapper answers like p_confirm_part = false.
  rb2 := pg_temp.runner(ev, cat, 'Test Part Bee Two', gb);
  bb2 := pg_temp.box(ev, gb, 2, array[rb2], 'staged');
  res := kit_handover(ev, gb, null, null, null, array[bb2], 'test', true);
  out := out || pg_temp.chk('8 inputs: result part',
    res->>'result' = 'part' and res->>'message' = '1 box of ' || gb || ' is not staged yet (#1 open). Hand over this box now?', res);

  -- 9. Posture.
  select count(*) into v_n from (values
    ('kit_handover(uuid, text, uuid, uuid, text, text[], text, boolean, boolean)'),
    ('kit_handover(uuid, text, uuid, uuid, text, text[], text, boolean)')) f(sig)
  where has_function_privilege('service_role', f.sig, 'execute')
    and not has_function_privilege('anon', f.sig, 'execute')
    and not has_function_privilege('authenticated', f.sig, 'execute');
  out := out || pg_temp.chk('both versions: service role only', v_n = 2, to_jsonb(v_n));

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
