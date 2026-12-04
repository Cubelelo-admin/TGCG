# Corporate handover in parts: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A company can be handed over in parts: each handover takes every box of the group that is staged right now,
after the volunteer confirms in an orange box that the rest come later.

**Architecture:** One migration, 0045, adds a 9-input `kit_handover` (0043's logic plus the part rules and
`p_confirm_part`) and turns 0043's 8-input version into a wrapper that calls it with `p_confirm_part = false`. The API
passes `confirmPart`. The handover screen scans only staged boxes and shows the part question; the Kit page lists every
handover of a group.

**Tech Stack:** Supabase Postgres (plpgsql, service-role RPCs), Next.js 16 App Router (client components), zod.

**Spec:** [docs/corporate-handover-in-parts-design.md](corporate-handover-in-parts-design.md)

---

## Ground rules (read first)

- Windows; Git Bash and PowerShell. Files are CRLF: keep CRLF when creating files (the Write tool and git handle it).
- Migrations 0001–0044 are applied to production and frozen: never edit them. This plan adds 0045. Applied tests are
  frozen too: never edit `supabase/tests/0041`–`0044`.
- The user applies migrations **by hand** in the TGCG Supabase SQL editor. The Supabase MCP points at another project:
  never use it.
- SQL dry runs use PGlite (no Docker):
  ```bash
  cd C:/Users/USER/AppData/Local/Temp/claude/fd0cb19bf8bf7793/b0ca13ce-da3f-45cc-b711-3be9ab6d1bfa/scratchpad/pgl
  node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "<test file>" ...
  ```
  `run2.mjs` applies every migration in the folder, then each extra file, printing `== <file> ok` or the error. A test
  script reports by raising an error that starts `TEST REPORT: <n> failed`.
- The handover volunteer never sees runner details or full mobiles: the part question shows box numbers and states
  only.
- Commit and push only on the user's go-ahead (Task 8).

## File map

| File | Status | Responsibility |
|---|---|---|
| `supabase/tests/0045_corporate_handover_in_parts_test.sql` | create | Checks every rule of the spec, then rolls back by raising the report |
| `supabase/migrations/0045_corporate_handover_in_parts.sql` | create | 9-input `kit_handover` with parts; 8-input version becomes a wrapper |
| `src/app/api/admin/kit/route.ts` | modify | `handover` action takes `confirmPart`, passes `p_confirm_part` |
| `src/app/(app)/admin/(protected)/kit/handover/HandoverStation.tsx` | modify | Group list counts, staged-only scan-out, box states, part confirm box |
| `src/lib/kit.ts` | modify | `KitGroupHandoverInfo`: `handovers` list and `totalBoxes` |
| `src/app/(app)/admin/(protected)/kit/KitControls.tsx` | modify | One pill and Photo per handover; "3 of 5 boxes handed over" |

---

### Task 1: The failing test

**Files:**
- Create: `supabase/tests/0045_corporate_handover_in_parts_test.sql`

- [ ] **Step 1: Write the test script**

```sql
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
```

- [ ] **Step 2: Run it before the migration exists, to see it fail**

```bash
cd C:/Users/USER/AppData/Local/Temp/claude/fd0cb19bf8bf7793/b0ca13ce-da3f-45cc-b711-3be9ab6d1bfa/scratchpad/pgl
node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "e:/GitHub/Cloned Repo/TGCG/supabase/tests/0045_corporate_handover_in_parts_test.sql" 2>&1 | grep -v "^== seed"
```

Expected: no `TEST REPORT` line; the error says `function kit_handover(uuid, text, unknown, unknown, unknown, text[],
unknown, boolean, boolean) does not exist` (the 9-input version isn't there yet).

---

### Task 2: Migration 0045

**Files:**
- Create: `supabase/migrations/0045_corporate_handover_in_parts.sql`

- [ ] **Step 1: Write the migration**

Notes before the code:
- The 9-input version is created **first**: the 8-input wrapper is `language sql`, and Postgres checks its body when it
  is created, so the function it calls must exist.
- The 9-input version has **no default** on `p_confirm_part`. With a default, an 8-input call would match both versions
  and Postgres would refuse it as ambiguous.
- The wrapper keeps 0043's exact inputs **and its `default false`** (Postgres refuses `create or replace` that drops a
  default), so its grants and the 0042/0043 tests' signature lookups keep working.
- Which boxes are in the part is decided under the same `for update` lock as 0043; the update uses
  `code = any(v_expected)`, so a box staged by someone else during the call can't slip in.

```sql
-- Corporate handover in parts (gap 5 of the corporate walkthrough, agreed 4 Dec 2026).
--
-- Until now a company was handed over all at once: kit_handover (0043) refused while any of its boxes was not
-- staged, and once handed over, a box added later could never go out.
--
--   kit_handover (9 inputs)  new: a handover is every box of the group that is staged right now (a "part"). If
--                            open or ready boxes are still to come, it first answers result 'part' and changes
--                            nothing; the volunteer confirms with p_confirm_part. Only the part's boxes and their
--                            runners change. Receiver, code, photo and "in no box" checks are 0043's, on every part.
--   kit_handover (8 inputs)  kept as a wrapper: the 9-input one with p_confirm_part = false. The 0042 and 0043
--                            tests look it up by its exact inputs, and the screen live before the push calls it.
--
-- Safe to re-run. Service role only, like every kit function.

begin;

create or replace function kit_handover(
  p_event_id uuid, p_group text, p_receiver_id uuid, p_code_id uuid, p_photo_path text,
  p_codes text[], p_admin text, p_confirm_unboxed boolean, p_confirm_part boolean
) returns jsonb as $$
declare
  v_total int;
  v_out int;
  v_expected text[];
  v_part int;
  v_given text[];
  v_left int;
  v_to_come jsonb;
  v_to_come_text text;
  v_unboxed int;
  v_runners int;
  v_id uuid;
  v_rcv kit_group_receivers%rowtype;
  v_code kit_handover_codes%rowtype;
  v_photo text := nullif(trim(coalesce(p_photo_path, '')), '');
begin
  perform 1 from kit_boxes
    where event_id = p_event_id and kind = 'group_box' and kit_group = p_group for update;

  select count(*), count(*) filter (where status = 'handed_over') into v_total, v_out
  from kit_boxes where event_id = p_event_id and kind = 'group_box' and kit_group = p_group;
  if v_total = 0 then
    return jsonb_build_object('ok', false, 'message', 'No boxes for this group');
  end if;
  if v_out = v_total then
    return jsonb_build_object('ok', false, 'message', p_group || ' is already handed over');
  end if;

  -- This part: every staged box of the group.
  select array_agg(code order by code) into v_expected
  from kit_boxes where event_id = p_event_id and kind = 'group_box' and kit_group = p_group and status = 'staged';
  if v_expected is null then
    return jsonb_build_object('ok', false, 'message',
      'No box of ' || p_group || ' is staged yet: stage the ready boxes first');
  end if;
  v_part := array_length(v_expected, 1);

  select array_agg(distinct upper(trim(c)) order by upper(trim(c))) into v_given from unnest(p_codes) c;
  if v_given is distinct from v_expected then
    return jsonb_build_object('ok', false, 'message',
      'Scanned boxes do not match: scan every staged box of this group out');
  end if;

  -- Boxes still to come (open or ready). Box numbers and states only: no runner details.
  select count(*),
         coalesce(jsonb_agg(jsonb_build_object('boxNo', box_no, 'status', status) order by box_no, code), '[]'::jsonb),
         string_agg('#' || coalesce(box_no::text, '?') || ' ' || status, ', ' order by box_no, code)
  into v_left, v_to_come, v_to_come_text
  from kit_boxes
  where event_id = p_event_id and kind = 'group_box' and kit_group = p_group
    and status not in ('staged', 'handed_over');
  if v_left > 0 and not coalesce(p_confirm_part, false) then
    return jsonb_build_object('ok', false, 'result', 'part', 'staged', v_part, 'toCome', v_to_come,
      'message', v_left || case when v_left = 1 then ' box of ' else ' boxes of ' end || p_group
        || case when v_left = 1 then ' is' else ' are' end || ' not staged yet (' || v_to_come_text || '). Hand over '
        || case when v_part = 1 then 'this box' else 'these ' || v_part end || ' now?');
  end if;

  -- The receiver: one of the group's authorised receivers.
  select * into v_rcv from kit_group_receivers
  where id = p_receiver_id and event_id = p_event_id and kit_group = p_group;
  if v_rcv.id is null then
    return jsonb_build_object('ok', false, 'message', 'Pick an authorised receiver of ' || p_group);
  end if;

  -- The code: verified for this group (and, for a WhatsApp code, for this receiver), fresh and unused.
  -- Locked, so two taps on Sign off can't both use it. Each part needs its own code.
  select * into v_code from kit_handover_codes
  where id = p_code_id and event_id = p_event_id and kit_group = p_group
  for update;
  if v_code.id is null or v_code.verified_at is null then
    return jsonb_build_object('ok', false, 'message', 'Verify the WhatsApp code first');
  end if;
  if v_code.kind = 'otp' and v_code.receiver_id is distinct from v_rcv.id then
    return jsonb_build_object('ok', false, 'message', 'This code was sent to a different receiver: send a new one');
  end if;
  if v_code.handover_id is not null then
    return jsonb_build_object('ok', false, 'message', 'This code was already used for a handover');
  end if;
  if v_code.verified_at < now() - interval '15 minutes' then
    return jsonb_build_object('ok', false, 'message',
      'The code was verified more than 15 minutes ago: send a new one');
  end if;

  -- The photo: uploaded by /api/admin/kit/handover-photo as <event_id>/<uuid>.jpg, used once.
  if v_photo is null then
    return jsonb_build_object('ok', false, 'message', 'Take a photo of the receiver with the boxes');
  end if;
  if v_photo !~ ('^' || p_event_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$')
     or exists (select 1 from kit_handovers where photo_path = v_photo) then
    return jsonb_build_object('ok', false, 'message', 'The photo upload wasn''t recognised: take it again');
  end if;

  -- Paid runners of this group who were never boxed (0041), leaving out those with nothing to collect (0043).
  select count(*) into v_unboxed
  from registrations r
  where r.event_id = p_event_id and r.payment_status = 'paid' and r.kit_channel = 'corporate'
    and r.kit_group = p_group
    and not exists (select 1 from kit_items i where i.registration_id = r.id)
    and kit_items_count(kit_default_items(r.id)) > 0;
  if v_unboxed > 0 and not coalesce(p_confirm_unboxed, false) then
    return jsonb_build_object('ok', false, 'result', 'unboxed', 'count', v_unboxed,
      'message', v_unboxed || ' runner' || case when v_unboxed = 1 then ' of ' || p_group || ' is' else 's of '
        || p_group || ' are' end || ' in no box and will not be marked collected. Hand over anyway?');
  end if;

  insert into kit_handovers (event_id, kit_group, receiver_name, receiver_mobile, box_count, handed_by,
                             receiver_id, verified_by, code_id, photo_path)
  values (p_event_id, p_group, v_rcv.name, v_rcv.mobile, v_part, p_admin,
          v_rcv.id, v_code.kind, v_code.id, v_photo)
  returning id into v_id;

  update kit_handover_codes set handover_id = v_id where id = v_code.id;

  -- Only this part's boxes.
  update kit_boxes set status = 'handed_over', handed_over_at = now(), handover_id = v_id
  where event_id = p_event_id and kind = 'group_box' and kit_group = p_group and code = any(v_expected);

  -- Every runner in those boxes has collected (children have only a T-shirt item). An earlier check-in
  -- keeps its time. Runners in boxes still to come wait for their own part.
  select count(distinct i.registration_id) into v_runners
  from kit_items i join kit_boxes b on b.id = i.box_id
  where b.handover_id = v_id;

  update registrations set checked_in = true, checked_in_at = now()
  where checked_in is not true
    and id in (select i.registration_id from kit_items i join kit_boxes b on b.id = i.box_id
               where b.handover_id = v_id);

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'handover',
    p_group || ' → ' || v_rcv.name || ' (' || v_rcv.mobile || ') · ' || v_part
      || ' boxes, ' || v_runners || ' runners'
      || case when v_unboxed > 0 then ', ' || v_unboxed || ' in no box' else '' end
      || case when v_left > 0 then ' · part: ' || v_left || case when v_left = 1 then ' box' else ' boxes' end
              || ' to come' else '' end
      || case when v_code.kind = 'otp' then ' · OTP'
              else ' · admin override (' || coalesce(v_code.created_by, '?') || ': ' || v_code.reason || ')' end
      || ' · photo',
    p_admin);

  return jsonb_build_object('ok', true,
    'message', 'Handed over: ' || v_part || ' box' || case when v_part = 1 then '' else 'es' end
      || ', ' || v_runners || ' runner' || case when v_runners = 1 then '' else 's' end
      || case when v_left > 0 then ' · ' || v_left || case when v_left = 1 then ' box' else ' boxes' end
              || ' to come' else '' end,
    'handoverId', v_id, 'boxes', v_part, 'runners', v_runners, 'unboxed', v_unboxed, 'boxesLeft', v_left,
    'receiverName', v_rcv.name, 'verifiedBy', v_code.kind);
end;
$$ language plpgsql;

-- 0043's 8-input version becomes a wrapper (same inputs and default, so create or replace keeps its rights).
-- The 9-input version has no default on p_confirm_part, so an 8-input call is never ambiguous.
create or replace function kit_handover(
  p_event_id uuid, p_group text, p_receiver_id uuid, p_code_id uuid, p_photo_path text,
  p_codes text[], p_admin text, p_confirm_unboxed boolean default false
) returns jsonb as $$
  select kit_handover(p_event_id, p_group, p_receiver_id, p_code_id, p_photo_path, p_codes, p_admin,
                      p_confirm_unboxed, false)
$$ language sql;

do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_handover(uuid, text, uuid, uuid, text, text[], text, boolean, boolean)',
    'kit_handover(uuid, text, uuid, uuid, text, text[], text, boolean)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
```

- [ ] **Step 2: Run the 0045 test on PGlite**

```bash
cd C:/Users/USER/AppData/Local/Temp/claude/fd0cb19bf8bf7793/b0ca13ce-da3f-45cc-b711-3be9ab6d1bfa/scratchpad/pgl
node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "e:/GitHub/Cloned Repo/TGCG/supabase/tests/0045_corporate_handover_in_parts_test.sql" 2>&1 | grep "TEST REPORT\|FAIL"
```

Expected: `TEST REPORT: 0 failed (everything rolled back)`. If a check fails, fix the migration, not the test (unless
the test contradicts the spec).

- [ ] **Step 3: Run the earlier kit tests**

```bash
T="e:/GitHub/Cloned Repo/TGCG/supabase/tests"
node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "$T/0040_bib_range_scan_test.sql" "$T/0042_corporate_receiver_check_test.sql" "$T/0043_group_boxes_follow_kit_ticks_test.sql" "$T/0044_corporate_packing_stock_test.sql" 2>&1 | grep "TEST REPORT\|^== \|FAIL"
```

Expected:
- 0040, 0043, 0044: `0 failed`.
- 0042: `1 failed`, and the only FAIL line is `one corporate kit_handover; the 0041 version is gone`. It counts
  `kit_handover` functions and expects 2; the wrapper makes 3 (agreed with the user on 4 Dec 2026). Any other FAIL is a
  real problem.
- 0041's test has been unrunnable since 0042: leave it out.

---

### Task 3: API

**Files:**
- Modify: `src/app/api/admin/kit/route.ts` (the `handover` schema, about line 30; the `handover` case, about line 205)

- [ ] **Step 1: Accept `confirmPart`**

Replace:

```ts
    // 0041: hand over although some paid runners of the group are in no box (they stay not collected).
    confirmUnboxed: z.boolean().optional(),
  }),
```

with:

```ts
    // 0041: hand over although some paid runners of the group are in no box (they stay not collected).
    confirmUnboxed: z.boolean().optional(),
    // 0045: hand over the staged boxes although other boxes of the group are still open or ready.
    confirmPart: z.boolean().optional(),
  }),
```

- [ ] **Step 2: Pass it to the 9-input function**

Replace:

```ts
        p_admin: session.email,
        p_confirm_unboxed: body.confirmUnboxed ?? false,
      });
```

with:

```ts
        p_admin: session.email,
        p_confirm_unboxed: body.confirmUnboxed ?? false,
        p_confirm_part: body.confirmPart ?? false,
      });
```

Always sending `p_confirm_part` makes PostgREST pick the 9-input version.

---

### Task 4: Handover screen

**Files:**
- Modify: `src/app/(app)/admin/(protected)/kit/handover/HandoverStation.tsx`

- [ ] **Step 1: Import the box status type and add the box pill helper**

Replace:

```tsx
import type { KitGroupBoxes } from "@/lib/kit";
```

with:

```tsx
import type { KitBoxStatus, KitGroupBoxes } from "@/lib/kit";
```

Then, right after the `stagedCount` helper (before `const groupColumns`), add:

```tsx
/** 0045: a box's state in the scan-out list. Only staged boxes are scanned; the rest go out in a later part. */
function boxPill(status: KitBoxStatus, isOut: boolean) {
  if (status === "staged") {
    return isOut ? <StatusPill tone="active">Scanned</StatusPill> : <StatusPill tone="pending">To scan</StatusPill>;
  }
  if (status === "handed_over") return <StatusPill tone="info">Handed over</StatusPill>;
  return <StatusPill tone="warning">{status === "ready" ? "Ready" : "Open"}</StatusPill>;
}
```

- [ ] **Step 2: Part state**

Replace:

```tsx
  const [unboxed, setUnboxed] = useState<{ count: number; text: string } | null>(null);
```

with:

```tsx
  const [unboxed, setUnboxed] = useState<{ count: number; text: string } | null>(null);
  // 0045: the server's part question (boxes still to come), and whether the volunteer said yes to it.
  const [part, setPart] = useState<{ staged: number; text: string } | null>(null);
  const [partConfirmed, setPartConfirmed] = useState(false);
```

- [ ] **Step 3: Scan out only the staged boxes**

Replace:

```tsx
  const selected = groups.find((g) => g.group === group);
  const expected = selected?.boxes.map((b) => b.code) ?? [];
  const notStaged = selected?.boxes.filter((b) => b.status !== "staged") ?? [];
  const allScanned = expected.length > 0 && expected.every((c) => scanned.includes(c));

  function scanOut(raw: string) {
    const code = raw.trim().toUpperCase();
    if (!selected) return setBanner({ ok: false, text: "Pick the group first" });
    if (!expected.includes(code)) return setBanner({ ok: false, text: `${code} is not a box of ${selected.group}` });
```

with:

```tsx
  const selected = groups.find((g) => g.group === group);
  // 0045: a handover (a part) is every box of the group that is staged right now.
  const expected = selected?.boxes.filter((b) => b.status === "staged").map((b) => b.code) ?? [];
  const toCome = selected?.boxes.filter((b) => b.status !== "staged" && b.status !== "handed_over").length ?? 0;
  const allScanned = expected.length > 0 && expected.every((c) => scanned.includes(c));

  function scanOut(raw: string) {
    const code = raw.trim().toUpperCase();
    if (!selected) return setBanner({ ok: false, text: "Pick the group first" });
    const box = selected.boxes.find((b) => b.code === code);
    if (!box) return setBanner({ ok: false, text: `${code} is not a box of ${selected.group}` });
    if (box.status === "handed_over") return setBanner({ ok: false, text: `Box #${box.boxNo} is already handed over` });
    if (box.status !== "staged") return setBanner({ ok: false, text: `Box #${box.boxNo} is not staged` });
```

(The rest of `scanOut` stays: "already scanned", then `N of M boxes scanned out`.)

- [ ] **Step 4: Sign off with the part question**

Replace the whole `signOff` function:

```tsx
  async function signOff(confirmUnboxed = false) {
    if (!check) return;
    setBusy(true);
    const res = await postKit<{ result?: string; count?: number }>({
      action: "handover",
      eventId,
      group,
      receiverId: check.receiverId,
      codeId: check.codeId,
      photoPath: check.photoPath,
      boxCodes: scanned,
      confirmUnboxed,
    });
    setBusy(false);
    // Paid runners of this group in no box (0041): the volunteer sees only the count and confirms.
    if (!res.ok && res.result === "unboxed") {
      setBanner(null);
      return setUnboxed({ count: res.count ?? 0, text: res.message ?? "Some runners are in no box. Hand over anyway?" });
    }
    setUnboxed(null);
```

with:

```tsx
  async function signOff(confirmUnboxed = false, confirmPart = partConfirmed) {
    if (!check) return;
    setBusy(true);
    const res = await postKit<{ result?: string; count?: number; staged?: number }>({
      action: "handover",
      eventId,
      group,
      receiverId: check.receiverId,
      codeId: check.codeId,
      photoPath: check.photoPath,
      boxCodes: scanned,
      confirmUnboxed,
      confirmPart,
    });
    setBusy(false);
    // 0045: other boxes of the group are still open or ready. The volunteer sees box numbers and states only,
    // and confirms handing over the staged ones now.
    if (!res.ok && res.result === "part") {
      setBanner(null);
      setPartConfirmed(false);
      return setPart({
        staged: res.staged ?? scanned.length,
        text: res.message ?? "Some boxes of this group are not staged yet. Hand over the staged ones now?",
      });
    }
    setPart(null);
    // Paid runners of this group in no box (0041): the volunteer sees only the count and confirms. The server asks
    // this after the part question, so a yes to the part is kept for the next send.
    if (!res.ok && res.result === "unboxed") {
      setBanner(null);
      setPartConfirmed(confirmPart);
      return setUnboxed({ count: res.count ?? 0, text: res.message ?? "Some runners are in no box. Hand over anyway?" });
    }
    setUnboxed(null);
    setPartConfirmed(false);
```

(The rest of `signOff` stays as it is.)

- [ ] **Step 5: Reset the part state when the group changes**

In the group `<select>`'s `onChange`, replace:

```tsx
                setBanner(null);
                setUnboxed(null);
              }}
```

with:

```tsx
                setBanner(null);
                setUnboxed(null);
                setPart(null);
                setPartConfirmed(false);
              }}
```

- [ ] **Step 6: Group list shows how many boxes are out**

Replace:

```tsx
              {groups.map((g) => {
                const done = g.boxes.every((b) => b.status === "handed_over");
                return (
                  <option key={g.group} value={g.group} disabled={done}>
                    {g.group} ({g.boxes.length} boxes{done ? ", handed over" : ""})
                  </option>
                );
              })}
```

with:

```tsx
              {groups.map((g) => {
                const out = g.boxes.filter((b) => b.status === "handed_over").length;
                const done = out === g.boxes.length;
                return (
                  <option key={g.group} value={g.group} disabled={done}>
                    {g.group} ({g.boxes.length} boxes{done ? ", handed over" : out > 0 ? `, ${out} handed over` : ""})
                  </option>
                );
              })}
```

- [ ] **Step 7: The not-staged block becomes "nothing staged yet"**

Replace:

```tsx
          {selected && notStaged.length > 0 && (
            <div
              role="status"
              className="flex items-start gap-3 rounded-8 bg-tint-orange px-4 py-3 text-14 font-medium text-on-tint-orange"
            >
              <Icon name="warning" size={20} className="mt-px shrink-0" />
              <p className="min-w-0">
                {notStaged.length} box(es) not staged yet: {notStaged.map((b) => `#${b.boxNo} (${b.status})`).join(", ")}.
                Finish and stage them before handover.
              </p>
            </div>
          )}

          {selected && notStaged.length === 0 && (
```

with:

```tsx
          {selected && expected.length === 0 && (
            <div
              role="status"
              className="flex items-start gap-3 rounded-8 bg-tint-orange px-4 py-3 text-14 font-medium text-on-tint-orange"
            >
              <Icon name="warning" size={20} className="mt-px shrink-0" />
              <p className="min-w-0">No box of {selected.group} is staged yet: stage the ready boxes first.</p>
            </div>
          )}

          {selected && expected.length > 0 && (
```

- [ ] **Step 8: Scan-out pill and box list**

Replace:

```tsx
                  {allScanned && <StatusPill tone="active">All boxes scanned</StatusPill>}
```

with:

```tsx
                  {allScanned && (
                    <StatusPill tone="active">{toCome > 0 ? "All staged boxes scanned" : "All boxes scanned"}</StatusPill>
                  )}
```

and replace:

```tsx
                        <StatusPill tone={isOut ? "active" : "pending"}>{isOut ? "Scanned" : "To scan"}</StatusPill>
```

with:

```tsx
                        {boxPill(b.status, isOut)}
```

- [ ] **Step 9: The orange part box**

Replace:

```tsx
              {unboxed ? (
```

with:

```tsx
              {part ? (
                <div
                  role="alert"
                  className="space-y-3 rounded-8 bg-tint-orange px-4 py-3 text-14 font-medium text-on-tint-orange"
                >
                  <p className="flex items-start gap-3">
                    <Icon name="warning" size={20} className="mt-px shrink-0" />
                    <span className="min-w-0">{part.text}</span>
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button onClick={() => setPart(null)} disabled={busy} className="h-12! w-full">
                      Cancel
                    </Button>
                    <Button variant="dark" onClick={() => signOff(false, true)} disabled={busy} className="h-12! w-full">
                      <Icon name="handover" size={18} />
                      {part.staged === 1 ? "Hand over this box" : `Hand over these ${part.staged}`}
                    </Button>
                  </div>
                </div>
              ) : unboxed ? (
```

and in the "in no box" box, replace its Cancel:

```tsx
                    <Button onClick={() => setUnboxed(null)} disabled={busy} className="h-12! w-full">
```

with:

```tsx
                    <Button
                      onClick={() => {
                        setUnboxed(null);
                        setPartConfirmed(false);
                      }}
                      disabled={busy}
                      className="h-12! w-full"
                    >
```

("Hand over anyway" stays `signOff(true)`: its `confirmPart` defaults to `partConfirmed`, which is true when the
volunteer already said yes to the part.)

- [ ] **Step 10: Check nothing still uses `notStaged`**

```bash
cd "/e/GitHub/Cloned Repo/TGCG" && grep -n "notStaged" "src/app/(app)/admin/(protected)/kit/handover/HandoverStation.tsx"
```

Expected: no output.

---

### Task 5: Kit page lists every handover

**Files:**
- Modify: `src/lib/kit.ts:286-322` (`KitGroupHandoverInfo`, `loadGroupHandoverInfo`)
- Modify: `src/app/(app)/admin/(protected)/kit/KitControls.tsx` (imports; `CorporateHandoverControls`, about line 210)

- [ ] **Step 1: The info type and loader**

Replace:

```ts
/** Per corporate group, for the admin Kit page: receivers (full mobile), open boxes and the handover. */
export interface KitGroupHandoverInfo {
  receivers: { id: string; name: string; mobile: string }[];
  openBoxes: number;
  handover: { id: string; receiverName: string; verifiedBy: "otp" | "override" | null; hasPhoto: boolean } | null;
}
```

with:

```ts
/** Per corporate group, for the admin Kit page: receivers (full mobile), boxes and the handovers. */
export interface KitGroupHandoverInfo {
  receivers: { id: string; name: string; mobile: string }[];
  /** Boxes not handed over yet. */
  openBoxes: number;
  /** 0045: every box of the group, for "3 of 5 boxes handed over". */
  totalBoxes: number;
  /** 0045: one per part, oldest first. */
  handovers: {
    id: string;
    receiverName: string;
    verifiedBy: "otp" | "override" | null;
    hasPhoto: boolean;
    boxCount: number;
  }[];
}
```

Then in `loadGroupHandoverInfo` replace:

```ts
  const get = (g: string) => (out[g] ??= { receivers: [], openBoxes: 0, handover: null });

  for (const g of await loadGroupBoxes(eventId)) {
    get(g.group).openBoxes = g.boxes.filter((b) => b.status !== "handed_over").length;
  }
```

with:

```ts
  const get = (g: string) => (out[g] ??= { receivers: [], openBoxes: 0, totalBoxes: 0, handovers: [] });

  for (const g of await loadGroupBoxes(eventId)) {
    get(g.group).openBoxes = g.boxes.filter((b) => b.status !== "handed_over").length;
    get(g.group).totalBoxes = g.boxes.length;
  }
```

replace:

```ts
      .select("id, kit_group, receiver_name, verified_by, photo_path, handed_at")
```

with:

```ts
      .select("id, kit_group, receiver_name, verified_by, photo_path, box_count, handed_at")
```

and replace:

```ts
  for (const h of handovers ?? []) {
    get(h.kit_group as string).handover = {
      id: h.id as string,
      receiverName: h.receiver_name as string,
      verifiedBy: (h.verified_by as "otp" | "override" | null) ?? null,
      hasPhoto: !!h.photo_path,
    };
  }
```

with:

```ts
  // Ordered by handed_at, so the parts come oldest first.
  for (const h of handovers ?? []) {
    get(h.kit_group as string).handovers.push({
      id: h.id as string,
      receiverName: h.receiver_name as string,
      verifiedBy: (h.verified_by as "otp" | "override" | null) ?? null,
      hasPhoto: !!h.photo_path,
      boxCount: Number(h.box_count),
    });
  }
```

- [ ] **Step 2: One pill and Photo per handover**

In `KitControls.tsx` replace:

```tsx
import { useState } from "react";
```

with:

```tsx
import { Fragment, useState } from "react";
```

and replace the whole `CorporateHandoverControls`:

```tsx
/** 0042: who may collect, the override code while boxes are still to go out, and the photo once handed over. */
function CorporateHandoverControls({ eventId, group, info }: { eventId: string; group: string; info?: KitGroupHandoverInfo }) {
  const h = info?.handover ?? null;
  return (
    <>
      <ReceiversButton eventId={eventId} group={group} receivers={info?.receivers ?? []} />
      {(info?.openBoxes ?? 0) > 0 && <OverrideCodeButton eventId={eventId} group={group} />}
      {h && (
        <StatusPill tone="active">
          Handed to {h.receiverName}
          {h.verifiedBy === "otp" ? " · OTP" : h.verifiedBy === "override" ? " · admin override" : " · not checked"}
        </StatusPill>
      )}
      {h?.hasPhoto && <HandoverPhotoButton handoverId={h.id} />}
    </>
  );
}
```

with:

```tsx
/**
 * 0042: who may collect, the override code while boxes are still to go out, and the photo once handed over.
 * 0045: a group can go out in parts, so one pill and photo per handover, and how many boxes are out so far.
 */
function CorporateHandoverControls({ eventId, group, info }: { eventId: string; group: string; info?: KitGroupHandoverInfo }) {
  const handovers = info?.handovers ?? [];
  const open = info?.openBoxes ?? 0;
  const total = info?.totalBoxes ?? 0;
  return (
    <>
      <ReceiversButton eventId={eventId} group={group} receivers={info?.receivers ?? []} />
      {open > 0 && <OverrideCodeButton eventId={eventId} group={group} />}
      {handovers.map((h) => (
        <Fragment key={h.id}>
          <StatusPill tone="active">
            Handed to {h.receiverName}
            {h.verifiedBy === "otp" ? " · OTP" : h.verifiedBy === "override" ? " · admin override" : " · not checked"}
            {` · ${h.boxCount} box${h.boxCount === 1 ? "" : "es"}`}
          </StatusPill>
          {h.hasPhoto && <HandoverPhotoButton handoverId={h.id} />}
        </Fragment>
      ))}
      {handovers.length > 0 && open > 0 && (
        <StatusPill tone="warning">
          {total - open} of {total} boxes handed over
        </StatusPill>
      )}
    </>
  );
}
```

- [ ] **Step 3: Check nothing else reads the old `handover` field**

```bash
cd "/e/GitHub/Cloned Repo/TGCG" && grep -rn "info?\.handover\b\|\.handover\b" src --include=*.tsx --include=*.ts | grep -v "action\|\"handover\"\|kit/handover"
```

Expected: no line that reads `KitGroupHandoverInfo.handover`. If one shows up, change it to the `handovers` list.

---

### Task 6: App checks

- [ ] **Step 1: Types, lint, build**

```bash
cd "/e/GitHub/Cloned Repo/TGCG"
npx tsc --noEmit -p .
npx eslint src/app/api/admin/kit/route.ts "src/app/(app)/admin/(protected)/kit/handover/HandoverStation.tsx" src/lib/kit.ts "src/app/(app)/admin/(protected)/kit/KitControls.tsx"
npx next build
```

Expected: tsc prints nothing; eslint prints nothing; the build ends with the route list and no error.

---

### Task 7: Production (the user)

- [ ] **Step 1: The user applies 0045** in the TGCG Supabase SQL editor (paste the whole file, Run). Expected:
  "Success. No rows returned".
- [ ] **Step 2: The user runs the 0045 test** (paste `supabase/tests/0045_corporate_handover_in_parts_test.sql`, Run).
  Expected: an error starting `TEST REPORT: 0 failed`.
- [ ] **Step 3 (optional): the 0043 test** should still say `0 failed`. The 0042 test, if run, says `1 failed`: only
  `one corporate kit_handover; the 0041 version is gone` (expected, see Task 2 Step 3).

The live screen keeps working between Step 1 and the push: it calls the 8-input version, which now asks the part
question; the old screen shows that as a red banner, and it only lets the volunteer sign off when every box is staged
anyway, so there is no part to ask about.

---

### Task 8: Commit and push (on the user's go-ahead only)

- [ ] **Step 1: Commit**

```bash
cd "/e/GitHub/Cloned Repo/TGCG"
git fetch
git status --short   # .taste-skill/ and shots/ stay out
git add supabase/migrations/0045_corporate_handover_in_parts.sql supabase/tests/0045_corporate_handover_in_parts_test.sql src/app/api/admin/kit/route.ts "src/app/(app)/admin/(protected)/kit/handover/HandoverStation.tsx" src/lib/kit.ts "src/app/(app)/admin/(protected)/kit/KitControls.tsx" docs/corporate-handover-in-parts-design.md docs/corporate-handover-in-parts-plan.md
git commit -m "0045: corporate handover in parts

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 2: Push** (deploys production)

```bash
GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never timeout 45 git push origin main
```

- [ ] **Step 3: After the deploy** (looking only, no handover): on https://www.tgcg.run open Kit → Handover → Day-0
  handover. The group list shows box counts, picking a group with nothing staged shows "No box of … is staged yet",
  and a group with staged boxes lists every box with its state. On the Kit page, a handed-over group still shows its
  pill, now with "· N boxes".
