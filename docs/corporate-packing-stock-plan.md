# Corporate packing counts the stock boxes down: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A T-shirt or PACK scan into a corporate group box takes 1 off its stock box. PACK becomes a counted bag box,
and its label prints again. A size swap is refused once the shirt is packed.

**Architecture:** One migration, 0044, replaces three functions: `kit_scan` (0040) counts down after an accepted T-shirt
or pack item, using 0037's `kit_stock_adjust`; `kit_seed_stock` (0037) adds `PACK` and corporate-only sizes;
`kit_swap_size` (0030) refuses a packed shirt. The migration seeds stock once for events that are already set up. The
app only changes label text: the Pick & pack banner already shows the scan message.

**Tech Stack:** Supabase Postgres (plpgsql, service-role RPCs), Next.js 16 App Router (server component labels page).

**Spec:** [docs/corporate-packing-stock-design.md](corporate-packing-stock-design.md)

---

## Ground rules (read first)

- Windows; Git Bash and PowerShell. Files are CRLF: keep CRLF when creating files (the Write tool and git handle it).
- Migrations 0001–0043 are applied to production and frozen: never edit them. This plan adds 0044.
- The user applies migrations **by hand** in the TGCG Supabase SQL editor. The Supabase MCP points at another project:
  never use it.
- SQL dry runs use PGlite (no Docker):
  ```bash
  cd C:/Users/USER/AppData/Local/Temp/claude/fd0cb19bf8bf7793/b0ca13ce-da3f-45cc-b711-3be9ab6d1bfa/scratchpad/pgl
  node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "<test file>" ...
  ```
  `run2.mjs` applies every migration in the folder, then each extra file, printing `== <file> ok` or the error. A test
  script reports by raising an error that starts `TEST REPORT: <n> failed`.
- Commit and push only on the user's go-ahead (Task 6).

## File map

| File | Status | Responsibility |
|---|---|---|
| `supabase/tests/0044_corporate_packing_stock_test.sql` | create | Checks every rule of the spec, then rolls back by raising the report |
| `supabase/migrations/0044_corporate_packing_stock.sql` | create | `kit_scan`, `kit_seed_stock`, `kit_swap_size` replaced; seeds set-up events |
| `src/app/(app)/admin/(protected)/kit/labels/page.tsx` | modify | PACK label from its stock row; bag carton line text |

---

### Task 1: The failing test

**Files:**
- Create: `supabase/tests/0044_corporate_packing_stock_test.sql`

- [ ] **Step 1: Write the test script**

```sql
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
```

- [ ] **Step 2: Run it before the migration exists, to see it fail**

```bash
cd C:/Users/USER/AppData/Local/Temp/claude/fd0cb19bf8bf7793/b0ca13ce-da3f-45cc-b711-3be9ab6d1bfa/scratchpad/pgl
node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "e:/GitHub/Cloned Repo/TGCG/supabase/tests/0044_corporate_packing_stock_test.sql" 2>&1 | grep -v "^NOTICE" | tail -30
```

Expected: `TEST REPORT: n failed` with n ≥ 8. FAIL lines include `TS-M scan: 20 -> 19` (no count yet), `size swap after
packing: refused`, and `seed: PACK ...`. A PASS for `BIB scan: no stock change` is expected: that is today's behaviour.

---

### Task 2: Migration 0044

**Files:**
- Create: `supabase/migrations/0044_corporate_packing_stock.sql`

- [ ] **Step 1: Write the migration**

`kit_scan` is 0040's version with one new block (marked 0044) after the item is marked scanned, and three keys added
to the return. `kit_seed_stock` is 0037's with the three changes. `kit_swap_size` is 0030's with the packed check.

```sql
-- Corporate packing counts the stock boxes down, and the PACK label is back (docs/corporate-packing-stock-design.md,
-- agreed 3 Dec 2026: same T-shirt size boxes as the expo; PACK is a counted bag box).
--
--   kit_scan        replaced (0040): an accepted T-shirt or pack item takes 1 off TS-<size> or PACK through
--                   kit_stock_adjust (0037), exactly like an expo pick: never below 0, refill alert below the level,
--                   a box that was never seeded is left alone. The count never refuses a scan. The message adds what
--                   is left; the return adds stockCode, stockLeft, stockLow.
--   kit_seed_stock  replaced (0037): TS boxes for the sizes of every paid runner who gets a T-shirt (expo or
--                   corporate); a PACK bag box (no desk) when the event has paid corporate runners or group boxes;
--                   the tidy-up of empty bag boxes of gone desks skips PACK.
--   kit_swap_size   replaced (0030): refused once the runner's T-shirt is packed in a box.
--   seeding         kit_seed_stock runs once for every event that already has stock boxes (desks set up).
--
-- Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. Pick & pack scan
-- ---------------------------------------------------------------------------
create or replace function kit_scan(p_box_code text, p_code text, p_admin text)
returns jsonb as $$
declare
  v_box kit_boxes;
  v_code text := upper(trim(p_code));
  v_item uuid;
  v_total int;
  v_done int;
  v_status text;
  v_shelf text;
  v_other text;
  v_what text;
  v_message text;
  v_added int := 1;
  v_next text;
  v_run record;
  v_other_end text;
  v_filled int;
  v_stock text;
  v_left int;
  v_low boolean := false;
begin
  select * into v_box from kit_boxes where code = upper(trim(p_box_code)) for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Unknown box label');
  end if;
  if v_box.status <> 'open' then
    return jsonb_build_object('ok', false, 'message', 'This box is already ' || replace(v_box.status, '_', ' '));
  end if;

  if v_code like 'TS-%' then
    v_what := 'T-shirt ' || substr(v_code, 4);
    select id into v_item from kit_items
    where box_id = v_box.id and kind = 'tshirt' and size = substr(v_code, 4) and scanned_at is null
    limit 1;
    if v_item is null then
      insert into kit_log (event_id, box_code, action, ok, detail, actor)
      values (v_box.event_id, v_box.code, 'scan', false, 'unexpected ' || v_code, p_admin);
      return jsonb_build_object('ok', false, 'message', 'Not needed: this box has no unscanned ' || v_what);
    end if;
    v_stock := v_code;
  elsif v_code = 'PACK' then
    v_what := 'accessory pack';
    select id into v_item from kit_items
    where box_id = v_box.id and kind = 'pack' and scanned_at is null limit 1;
    if v_item is null then
      insert into kit_log (event_id, box_code, action, ok, detail, actor)
      values (v_box.event_id, v_box.code, 'scan', false, 'unexpected PACK', p_admin);
      return jsonb_build_object('ok', false, 'message', 'Not needed: all accessory packs for this box are already in');
    end if;
    v_stock := 'PACK';
  else
    v_what := 'BIB ' || v_code;
    select i.id into v_item
    from kit_items i join registrations r on r.id = i.registration_id
    where i.box_id = v_box.id and i.kind = 'bib' and upper(r.bib_number) = v_code and i.scanned_at is null
    limit 1;
    if v_item is null then
      -- Say why: already in, belongs to another box, or unknown.
      if exists (
        select 1 from kit_items i join registrations r on r.id = i.registration_id
        where i.box_id = v_box.id and i.kind = 'bib' and upper(r.bib_number) = v_code
      ) then
        return jsonb_build_object('ok', false, 'message', 'BIB ' || v_code || ' is already scanned into this box');
      end if;
      select b.code into v_other
      from kit_items i join registrations r on r.id = i.registration_id join kit_boxes b on b.id = i.box_id
      where i.kind = 'bib' and upper(r.bib_number) = v_code and r.event_id = v_box.event_id limit 1;
      insert into kit_log (event_id, box_code, action, ok, detail, actor)
      values (v_box.event_id, v_box.code, 'scan', false, 'wrong BIB ' || v_code, p_admin);
      return jsonb_build_object('ok', false, 'message',
        case when v_other is not null
          then 'WRONG BOX: BIB ' || v_code || ' belongs in ' || v_other
          else 'Unknown BIB ' || v_code end);
    end if;
  end if;

  update kit_items set scanned_at = now(), scanned_by = p_admin where id = v_item;
  v_message := 'Added ' || v_what;

  -- 0044: the T-shirt or the bag leaves its stock box, like an expo pick. Never refuses the scan.
  if v_stock is not null then
    v_left := kit_stock_adjust(v_box.event_id, v_stock, -1, p_admin);
    if v_left is not null then
      v_low := v_left < kit_stock_threshold(v_box.event_id, case when v_stock = 'PACK' then 'bag' else 'tshirt' end);
      v_message := v_message || ' · ' || v_stock || ': ' || v_left || ' left'
        || case when v_low then ', low: refill alert sent' else '' end;
    end if;
  end if;

  -- Range mode: this BIB is one end of the box's run.
  if v_what like 'BIB %' then
    select * into v_run from kit_box_bib_runs(v_box.id) x
    where x.range_mode and v_code in (x.first_bib, x.last_bib);
    if found then
      v_other_end := case when v_code = v_run.first_bib then v_run.last_bib else v_run.first_bib end;
      if exists (
        select 1 from kit_items i join registrations r on r.id = i.registration_id
        where i.box_id = v_box.id and i.kind = 'bib' and r.bib_number = v_other_end and i.scanned_at is not null
      ) then
        update kit_items i set scanned_at = now(), scanned_by = p_admin
        from registrations r
        where r.id = i.registration_id and i.box_id = v_box.id and i.kind = 'bib' and i.scanned_at is null
          and (case when r.bib_number ~ '^[1-9][0-9]{0,8}$' then r.bib_number::bigint end)
              between v_run.first_bib::bigint and v_run.last_bib::bigint;
        get diagnostics v_filled = row_count;
        v_added := 1 + v_filled;
        v_message := 'Added ' || v_run.first_bib || '–' || v_run.last_bib
          || ': all ' || v_run.bib_count || ' BIBs are in';
        insert into kit_log (event_id, box_code, action, detail, actor)
        values (v_box.event_id, v_box.code, 'scan_range',
          v_run.first_bib || '–' || v_run.last_bib || ': ' || v_added || ' added, '
            || (v_run.scanned_count - 1) || ' already in', p_admin);
      else
        v_next := v_other_end;
        v_message := 'Added BIB ' || v_code || '. Now scan ' || v_other_end || ' to add '
          || v_run.first_bib || '–' || v_run.last_bib || ' (' || v_run.bib_count || ' BIBs)';
      end if;
    end if;
  end if;

  select count(*), count(scanned_at) into v_total, v_done from kit_items where box_id = v_box.id;
  v_status := 'open';
  if v_done = v_total then
    v_status := 'ready';
    if v_box.kind = 'expo_bag' then
      v_shelf := kit_shelf_address(v_box.registration_id);
    end if;
    update kit_boxes set status = 'ready', ready_at = now(), shelf_address = v_shelf where id = v_box.id;
    insert into kit_log (event_id, box_code, action, detail, actor)
    values (v_box.event_id, v_box.code, 'ready', v_total || ' items', p_admin);
  end if;

  return jsonb_build_object('ok', true, 'message', v_message,
    'scanned', v_done, 'total', v_total, 'status', v_status, 'shelf', v_shelf,
    'added', v_added, 'nextBib', v_next,
    'stockCode', v_stock, 'stockLeft', v_left, 'stockLow', v_low);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 2. Stock boxes: corporate sizes and PACK
-- ---------------------------------------------------------------------------
-- Adds the boxes this event needs and doesn't have yet (all start at 0, so their alerts fire):
-- TS-<size> for every T-shirt size a paid runner who gets a T-shirt has (expo or corporate), BAG-<desk> for every
-- desk with a current pigeonhole, and PACK (corporate group-box bags, no desk) when the event has paid corporate
-- runners or group boxes. A bag box of a desk that is gone is removed when it is empty; PACK is never removed.
create or replace function kit_seed_stock(p_event_id uuid)
returns jsonb as $$
declare
  v_added int := 0;
  v_n int;
  v_code text;
begin
  insert into kit_stock (event_id, code, kind, size)
  select distinct p_event_id, 'TS-' || upper(r.tshirt_size), 'tshirt', upper(r.tshirt_size)
  from registrations r
  where r.event_id = p_event_id and r.payment_status = 'paid' and r.kit_tshirt
    and nullif(trim(r.tshirt_size), '') is not null
  on conflict (event_id, code) do nothing;
  get diagnostics v_n = row_count;
  v_added := v_added + v_n;

  insert into kit_stock (event_id, code, kind, station)
  select distinct p_event_id, 'BAG-' || h.station, 'bag', h.station
  from kit_pigeonholes h
  where h.event_id = p_event_id and h.retired_at is null
  on conflict (event_id, code) do nothing;
  get diagnostics v_n = row_count;
  v_added := v_added + v_n;

  insert into kit_stock (event_id, code, kind)
  select p_event_id, 'PACK', 'bag'
  where exists (select 1 from registrations r
                where r.event_id = p_event_id and r.payment_status = 'paid' and r.kit_channel = 'corporate')
     or exists (select 1 from kit_boxes b where b.event_id = p_event_id and b.kind = 'group_box')
  on conflict (event_id, code) do nothing;
  get diagnostics v_n = row_count;
  v_added := v_added + v_n;

  for v_code in
    delete from kit_stock s
    where s.event_id = p_event_id and s.kind = 'bag' and s.count = 0 and s.station is not null
      and not exists (select 1 from kit_pigeonholes h
                      where h.event_id = p_event_id and h.retired_at is null and h.station = s.station)
    returning s.code
  loop
    update kit_bin_alerts set status = 'resolved', resolved_by = 'system', resolved_at = now()
    where event_id = p_event_id and bin_code = v_code and status = 'open';
  end loop;

  for v_code in select code from kit_stock where event_id = p_event_id loop
    perform kit_stock_check(p_event_id, v_code);
  end loop;

  return jsonb_build_object('ok', true, 'added', v_added);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 3. Size swap: not once the shirt is packed
-- ---------------------------------------------------------------------------
create or replace function kit_swap_size(p_reg_id uuid, p_size text, p_reason text, p_admin text)
returns jsonb as $$
declare
  v_old text;
  v_event uuid;
  v_name text;
  v_size text := upper(trim(p_size));
  v_line kit_order_lines;
  v_packed text;
begin
  if v_size not in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL') then
    return jsonb_build_object('ok', false, 'message', 'Invalid size');
  end if;

  select tshirt_size, event_id, full_name into v_old, v_event, v_name
  from registrations where id = p_reg_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Runner not found');
  end if;
  if v_old is null then
    return jsonb_build_object('ok', false, 'message', 'This runner has no T-shirt (child runner)');
  end if;
  if v_old = v_size then
    return jsonb_build_object('ok', false, 'message', 'Already size ' || v_size);
  end if;

  -- 0044: the shirt is in a box already (Pick & pack counted it out of its size box).
  select b.code into v_packed
  from kit_items i join kit_boxes b on b.id = i.box_id
  where i.registration_id = p_reg_id and i.kind = 'tshirt' and i.scanned_at is not null
  limit 1;
  if v_packed is not null then
    return jsonb_build_object('ok', false, 'message',
      'The T-shirt is already packed in box ' || v_packed || ': the size can''t change now');
  end if;

  select * into v_line from kit_order_lines
  where registration_id = p_reg_id and kind = 'tshirt' and status <> 'cancelled' for update;
  if found then
    if v_line.status = 'done' or v_line.picked_at is not null or v_line.opened_at is not null then
      return jsonb_build_object('ok', false, 'message',
        'The T-shirt is already being picked or packed: cancel the order and create it again');
    end if;
    update kit_order_lines set size = v_size, bin_code = 'TS-' || v_size where id = v_line.id;
  end if;

  update registrations set tshirt_size = v_size where id = p_reg_id;
  update kit_items set size = v_size where registration_id = p_reg_id and kind = 'tshirt';

  insert into kit_log (event_id, action, detail, actor)
  values (v_event, 'exception', 'size swap ' || v_name || ': ' || v_old || ' -> ' || v_size
    || coalesce(' (' || nullif(trim(p_reason), '') || ')', ''), p_admin);

  return jsonb_build_object('ok', true, 'message', 'Size changed ' || v_old || ' → ' || v_size);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 4. Seed the events whose desks are already set up
-- ---------------------------------------------------------------------------
do $$
declare
  e uuid;
begin
  for e in select distinct event_id from kit_stock loop
    perform kit_seed_stock(e);
  end loop;
end $$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_scan(text, text, text)',
    'kit_seed_stock(uuid)',
    'kit_swap_size(uuid, text, text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
```

- [ ] **Step 2: Run the 0044 test on PGlite**

```bash
cd C:/Users/USER/AppData/Local/Temp/claude/fd0cb19bf8bf7793/b0ca13ce-da3f-45cc-b711-3be9ab6d1bfa/scratchpad/pgl
node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "e:/GitHub/Cloned Repo/TGCG/supabase/tests/0044_corporate_packing_stock_test.sql" 2>&1 | grep -v "^NOTICE" | tail -30
```

Expected: `TEST REPORT: 0 failed (everything rolled back)` and 13 PASS lines.

- [ ] **Step 3: Run the earlier kit tests, which must still pass**

```bash
T="e:/GitHub/Cloned Repo/TGCG/supabase/tests"
node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "$T/0037_kit_flow_v2_test.sql" "$T/0038_remarks_other_test.sql" "$T/0039_other_seat_test.sql" "$T/0040_bib_range_scan_test.sql" "$T/0041_corporate_collected_test.sql" "$T/0042_corporate_receiver_check_test.sql" "$T/0043_group_boxes_follow_kit_ticks_test.sql" 2>&1 | grep "TEST REPORT\|^== \|FAIL"
```

Expected: every report says `0 failed`. 0037's test seeds stock: if one of its checks counts the boxes added by
`kit_seed_stock`, a new `PACK` or corporate size may change the number. In that case read the check: if it only
counted boxes, the new number is right (note it in the report to the user). Never edit an applied test file to
pass; tell the user instead.

---

### Task 3: Labels page

**Files:**
- Modify: `src/app/(app)/admin/(protected)/kit/labels/page.tsx:30-38` (bins) and the cartons line (about line 66)

- [ ] **Step 1: Print PACK from its stock row**

Replace:

```tsx
    // T-shirt size boxes. No PACK bin since kit flow v2 (0037): the kit bag comes from each desk's bag box.
    for (const code of KIT_BIN_CODES) {
      if (code === "PACK") continue;
      labels.push({ code, title: code, lines: [`T-shirt size ${code.slice(3)}`, "Size box"], qr: await qr(code) });
    }
    for (const b of (await loadStock(event.id)).filter((s) => s.kind === "bag")) {
      labels.push({ code: b.code, title: b.code, lines: [`Kit bags for desk ${b.station}`, "Scan once per bag at handover"], qr: await qr(b.code) });
    }
```

with:

```tsx
    // T-shirt size boxes. PACK is not a static bin: it prints below from its stock row (0044), only for an event
    // with corporate runners.
    for (const code of KIT_BIN_CODES) {
      if (code === "PACK") continue;
      labels.push({ code, title: code, lines: [`T-shirt size ${code.slice(3)}`, "Size box"], qr: await qr(code) });
    }
    // Bag boxes: one per desk (0037), and PACK for the corporate group boxes (0044, no desk).
    for (const b of (await loadStock(event.id)).filter((s) => s.kind === "bag")) {
      labels.push({
        code: b.code,
        title: b.code,
        lines: b.station
          ? [`Kit bags for desk ${b.station}`, "Scan once per bag at handover"]
          : ["Kit bags for corporate packing", "Scan once per bag into a group box"],
        qr: await qr(b.code),
      });
    }
```

- [ ] **Step 2: Bag carton text**

Replace:

```tsx
        lines: [c.kind === "tshirt" ? `Goes into TS-${c.size}` : "Goes into a desk bag box", "Scan with the box at restock"],
```

with:

```tsx
        lines: [c.kind === "tshirt" ? `Goes into TS-${c.size}` : "Goes into a bag box", "Scan with the box at restock"],
```

- [ ] **Step 3: Check that no other screen prints a bag box's desk**

```bash
cd "/e/GitHub/Cloned Repo/TGCG" && grep -rn "station}" src --include=*.tsx | grep -iv "o\.station\|c\.station\|crate\|hole\|order"
```

Expected: no line that prints a stock box's `station` (the labels page now branches on it). If one shows up, give
it the same `b.station ? ... : ...` branch.

---

### Task 4: App checks

- [ ] **Step 1: Types, lint, build**

```bash
cd "/e/GitHub/Cloned Repo/TGCG"
npx tsc --noEmit -p .
npx eslint "src/app/(app)/admin/(protected)/kit/labels/page.tsx"
npx next build
```

Expected: tsc prints nothing; eslint prints nothing; the build ends with the route list and no error.

---

### Task 5: Production (the user)

- [ ] **Step 1: The user applies 0044** in the TGCG Supabase SQL editor (paste the whole file, Run). Expected:
  "Success. No rows returned".
- [ ] **Step 2: The user runs the 0044 test** (paste `supabase/tests/0044_corporate_packing_stock_test.sql`, Run).
  Expected: an error starting `TEST REPORT: 0 failed`.
- [ ] **Step 3: Check the seeding** (read only):

```sql
select code, kind, station, count from kit_stock
where event_id = '9c02a91b-363b-4503-912b-b7695a474b73' and (code = 'PACK' or kind = 'tshirt')
order by kind, code;
```

Expected: a `PACK` row (bag, no station, 0) and the T-shirt sizes.

---

### Task 6: Commit and push (on the user's go-ahead only)

- [ ] **Step 1: Commit**

```bash
cd "/e/GitHub/Cloned Repo/TGCG"
git fetch
git status --short   # .taste-skill/ and shots/ stay out
git add supabase/migrations/0044_corporate_packing_stock.sql supabase/tests/0044_corporate_packing_stock_test.sql "src/app/(app)/admin/(protected)/kit/labels/page.tsx" docs/corporate-packing-stock-design.md docs/corporate-packing-stock-plan.md
git commit -m "0044: corporate packing counts the stock boxes down; PACK label back

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 2: Push** (deploys production)

```bash
GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never timeout 45 git push origin main
```

- [ ] **Step 3: After the deploy:** open Kit → Labels → Bins on https://www.tgcg.run and check that the PACK label
  shows "Kit bags for corporate packing".
