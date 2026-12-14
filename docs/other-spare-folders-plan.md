# Spare Other BIB folders Implementation Plan

> **For agentic workers:** steps use checkbox (`- [ ]`) syntax for tracking. Tick each step when it is done and add a Progress row.

**Goal:** The BIB folder list always holds the first N folders of the Other series (BF-30001-30100 onward, N default 3, 0–20), empty or not. They can be printed, put away and scanned like any folder. Admins set N on Inventory → Storage → BIB folders.

**Design:** `docs/other-spare-folders-design.md` (approved 13 Dec 2026). The user's answers: 3 folders; a number admins can change.

**Architecture:** migration 0062 does four things:
- adds `kit_stock_settings.other_spare_folders` (default 3, check 0–20);
- adds `kit_other_spare_folders(event)`;
- replaces 0054's `kit_bib_folder_list` with one that appends the empty spares and names every 3-series folder "Other";
- adds `kit_other_folders_save(event, count, by)`.

Every reader of the list picks up the spares with no change: put-away (`kit_stock_place`), `kit_print_send`, the corporate folder scan, `loadBibFolders`, `labelFor`.

The app side:
- `loadOtherSpareFolders` reads N; it answers 3 when there is no row, before 0062 or on a failure.
- The inventory API gets an `other-folders` action.
- The BIB folders card's settings panel gets a second field, and an empty folder shows a **Spare** tag.

**Tech stack:** Supabase Postgres (plpgsql and sql functions, service role only), Next.js 16.3 App Router, React 19.2 client components, the Dock design system (`TextField`, `Button`, `StatusPill`), zod in the route handler.

**Testing note:** there is no JS test runner.
- **SQL:** the 0062 test is written first (Task 1) and run on PGlite before and after the migration (Task 2). The user applies 0062 to production and runs the test there (Task 6).
- **App:**
  - per task, `npx tsc --noEmit` and `npx eslint --max-warnings=0 <files>`;
  - then `npx next build --webpack`;
  - then read-only browser checks on `http://localhost:3000` (Task 7).

**Commit:** one, at Task 8, only after the user's yes and a `git fetch`. It holds the code, 0062 and its test, this plan, the design doc, and the uncommitted Task 8 ticks in `docs/readable-labels-plan.md`.

**Deploy order:** either order is safe.
- Before 0062:
  - `loadOtherSpareFolders` answers 3 (column missing: 42703, not logged);
  - the list stays as today;
  - only Save on the new field fails ("function not found").
- After 0062 and before the deploy: the spares appear in the list and on the Labels page; the field just isn't there yet.

Short paths: `inventory/…` = `src/app/(app)/admin/(protected)/inventory/…`, `labels/…` = `src/app/(app)/admin/(protected)/labels/…`.

---

## Ground rules

- Never edit migrations 0001–0061 or their tests. No Supabase MCP writes: the user applies 0062 and runs its test.
- Files stay LF: check with Python, and edit via Python with `newline=''` where a file is CRLF in the tree.
- No `window.confirm`. Codes are never monospace.
- The user's email goes into no file, commit or SQL: tests use `test0062`.
- Dev server: `http://localhost:3000`, never `127.0.0.1`. It uses the production database, so browser checks are read only:
  - **no Save** on the folder settings;
  - no Print to the station;
  - no put-away.
- Other people push to `main`: `git fetch` before the push.

## Choices this plan makes

| | Choice | Why |
|---|---|---|
| A | **The spares live inside `kit_bib_folder_list`**, not in a new table or in TypeScript. | One source: put-away, the print check, the corporate scan, the Labels page and Inventory all read it. |
| B | **A spare is `kit_bib_folder_code('3', 30000 + (g − 1) × size + 1, size)`** for g = 1..N, skipped when its first number passes 9999. | Same codes as a filled folder at any size; the 3 series ends at 39999. |
| C | **A folder is "Other" when its BIBs carry prefix 3** (`bool_and(prefix = '3')` for filled folders; always for spares). Its categories are `{Other}`. | Other Registrations hold any race category, so their own categories would read "2 categories" etc. The label and table read "Other", before and after the folder fills. |
| D | **`kit_other_folders_save` compares the list before and after** the change, inside a sub-block. If a put-away folder drops out, it raises, the sub-block rolls the update back, and the answer names the highest such folder and the smallest N that keeps it. | Covers every case (size, filled folders) without working out ranges twice. |
| E | **The save locks the settings row `for update`**; put-away already takes it `for share`. | A put-away can't slip in between the two lists. |
| F | **One settings panel, two fields** ("Numbers per folder", "Spare Other folders"). Save sends only the fields that changed: folder size first, then spares, and stops at the first refusal. | No new card. Each answer shows in the card's banner, as today. |
| G | **`other-folders` is admin-only by role** (`ADMIN_ONLY`), with `ACTION_PAGE["other-folders"] = needEdit("inventory")` for staff. | Same as `folder-size`. |
| H | **An empty folder shows `StatusPill tone="pending"` "Spare"** in the Runners column, instead of "0 expo · 0 corporate". | Grey, quiet, and true for a spare; a filled one reads as today. |

## File map

| File | Change |
|---|---|
| `supabase/tests/0062_other_spare_folders_test.sql` | new: the 0062 test (Task 1) |
| `supabase/migrations/0062_other_spare_folders.sql` | new: column, check, three functions, rights (Task 2) |
| `src/lib/inventory.ts` | `loadOtherSpareFolders`; the `loadBibFolders` comment (Task 3) |
| `src/app/api/admin/kit/inventory/route.ts` | the `other-folders` action (Task 3) |
| `inventory/page.tsx` | load N for the Storage tab (Task 4) |
| `inventory/StorageTab.tsx` | settings panel with two fields, Spare tag, help text (Task 4) |
| `labels/page.tsx` | the BIB folders note (Task 4) |
| `docs/other-spare-folders-plan.md`, `docs/other-spare-folders-design.md` | this plan, the design |

---

## Task 1: The 0062 test, failing first

**Files:** Create `supabase/tests/0062_other_spare_folders_test.sql`

- [x] **Step 1:** write the test:

```sql
-- Test script for 0062_other_spare_folders.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it checks the spare Other BIB folders
-- (design: docs/other-spare-folders-design.md; plan: docs/other-spare-folders-plan.md):
--   - the shape: kit_stock_settings.other_spare_folders, int, not null, default 3, check 0-20; kit_other_spare_folders;
--   - kit_bib_folder_list: race folders as 0054 made them; the first N Other folders always listed, named Other,
--     empty ones with 0 BIBs; N = 0 lists only filled ones; the spares follow the folder size; none past 39999;
--   - an empty spare can be put away and printed;
--   - kit_other_folders_save: refuses null, -1, 21; refuses dropping a put-away folder; stores; "already";
--     one kit_log line per change; a missing settings row is created;
--   - rights.
-- The event's settings, folders put away, a test location and a test print station are changed for the run, by
-- actor test0062. Everything is rolled back.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change.
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

-- 0054's list, as it was: the race folders must not change.
create or replace function pg_temp.old_list(p_event_id uuid)
returns table (code text, bibs int, expo int, corporate int, categories text[]) language sql as $$
  with sz as (select kit_bib_folder_size(p_event_id) as n),
  rr as (
    select r.bib_number as bib, r.kit_channel as channel, tc.name as category,
           case when r.bib_number ~ '^[37]\d{4}$' then left(r.bib_number, 1) else tc.bib_prefix end as prefix
    from registrations r join ticket_categories tc on tc.id = r.ticket_category_id
    where r.event_id = p_event_id and r.payment_status = 'paid'
      and r.bib_number is not null and r.bib_number <> 'SUPERHERO'
  )
  select case when rr.prefix is null or rr.bib !~ '^\d+$' then 'BF-MISC'
              else kit_bib_folder_code(rr.prefix, rr.bib, sz.n) end,
         count(*)::int,
         (count(*) filter (where rr.channel is distinct from 'corporate'))::int,
         (count(*) filter (where rr.channel = 'corporate'))::int,
         array_agg(distinct rr.category order by rr.category)
  from rr cross join sz
  group by 1
$$;

-- Paid BIBs from p_lo to p_hi (the 3 series).
create or replace function pg_temp.paid_in(p_event_id uuid, p_lo int, p_hi int) returns int language sql as $$
  select count(*)::int from registrations
  where event_id = p_event_id and payment_status = 'paid' and bib_number ~ '^3\d{4}$'
    and bib_number::int between p_lo and p_hi
$$;

do $$
declare
  ev uuid;
  who text := 'test0062';
  res jsonb;
  ok boolean;
  n int;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  if ev is null then raise exception 'TEST REPORT: cannot run, no event'; end if;

  delete from kit_bib_folders where event_id = ev;
  delete from kit_stock_settings where event_id = ev;
  insert into kit_stock_settings (event_id) values (ev);

  -- -------------------------------------------------------------------------------------------- 1. Shape
  out := out || pg_temp.chk('other_spare_folders: int, not null, default 3',
    exists (select 1 from information_schema.columns where table_name = 'kit_stock_settings'
            and column_name = 'other_spare_folders' and data_type = 'integer' and is_nullable = 'NO'
            and column_default = '3'), null);
  out := out || pg_temp.chk('a new settings row reads 3, folder size 100',
    (select other_spare_folders = 3 and bib_folder_size = 100 from kit_stock_settings where event_id = ev), null);
  begin
    update kit_stock_settings set other_spare_folders = 21 where event_id = ev;
    ok := false;
  exception when check_violation then
    ok := true;
  end;
  out := out || pg_temp.chk('21 written directly breaks the check', ok, null);
  out := out || pg_temp.chk('kit_other_spare_folders: 3', kit_other_spare_folders(ev) = 3, null);
  delete from kit_stock_settings where event_id = ev;
  out := out || pg_temp.chk('kit_other_spare_folders with no row: 3', kit_other_spare_folders(ev) = 3, null);
  insert into kit_stock_settings (event_id) values (ev);

  -- -------------------------------------------------------------------------------------------- 2. Race folders
  select count(*) into n from (
    (select * from kit_bib_folder_list(ev) where code not like 'BF-3%'
     except select * from pg_temp.old_list(ev) where code not like 'BF-3%')
    union all
    (select * from pg_temp.old_list(ev) where code not like 'BF-3%'
     except select * from kit_bib_folder_list(ev) where code not like 'BF-3%')) d;
  out := out || pg_temp.chk('race folders as 0054 made them', n = 0, to_jsonb(n));

  -- -------------------------------------------------------------------------------------------- 3. Spares, 3 of 100
  out := out || pg_temp.chk('BF-30001-30100, BF-30101-30200, BF-30201-30300 listed with their BIB counts',
    (select count(*) from kit_bib_folder_list(ev) f
     where (f.code = 'BF-30001-30100' and f.bibs = pg_temp.paid_in(ev, 30001, 30100))
        or (f.code = 'BF-30101-30200' and f.bibs = pg_temp.paid_in(ev, 30101, 30200))
        or (f.code = 'BF-30201-30300' and f.bibs = pg_temp.paid_in(ev, 30201, 30300))) = 3,
    (select jsonb_agg(f) from kit_bib_folder_list(ev) f where f.code like 'BF-3%'));
  out := out || pg_temp.chk('every 3-series folder is named Other',
    not exists (select 1 from kit_bib_folder_list(ev) f where f.code like 'BF-3%' and f.categories <> array['Other']),
    (select jsonb_agg(f) from kit_bib_folder_list(ev) f where f.code like 'BF-3%'));
  out := out || pg_temp.chk('an empty folder: 0 expo, 0 corporate',
    not exists (select 1 from kit_bib_folder_list(ev) f where f.bibs = 0 and (f.expo <> 0 or f.corporate <> 0)), null);

  -- -------------------------------------------------------------------------------------------- 4. None
  update kit_stock_settings set other_spare_folders = 0 where event_id = ev;
  out := out || pg_temp.chk('N = 0: only filled 3-series folders',
    not exists (select 1 from kit_bib_folder_list(ev) f where f.bibs = 0)
    and (select count(*) from kit_bib_folder_list(ev) f where f.code like 'BF-3%')
        = (select count(*) from pg_temp.old_list(ev) f where f.code like 'BF-3%'), null);

  -- -------------------------------------------------------------------------------------------- 5. Folder size
  update kit_stock_settings set other_spare_folders = 3, bib_folder_size = 50 where event_id = ev;
  out := out || pg_temp.chk('size 50: BF-30001-30050, BF-30051-30100, BF-30101-30150',
    (select count(*) from kit_bib_folder_list(ev) f
     where f.code in ('BF-30001-30050', 'BF-30051-30100', 'BF-30101-30150')) = 3, null);
  update kit_stock_settings set other_spare_folders = 20, bib_folder_size = 1000 where event_id = ev;
  out := out || pg_temp.chk('size 1000, 20 spares: 10 folders, the last BF-39001-39999',
    (select count(*) from kit_bib_folder_list(ev) f where f.code like 'BF-3%') = 10
    and exists (select 1 from kit_bib_folder_list(ev) f where f.code = 'BF-39001-39999')
    and not exists (select 1 from kit_bib_folder_list(ev) f where f.code like 'BF-3%' and f.code > 'BF-39001-39999'),
    (select jsonb_agg(f.code) from kit_bib_folder_list(ev) f where f.code like 'BF-3%'));
  update kit_stock_settings set other_spare_folders = 5, bib_folder_size = 100 where event_id = ev;

  -- -------------------------------------------------------------------------------------------- 6. Put away, print
  insert into kit_locations (event_id, code, name, created_by) values (ev, 'LOC-T062', 'Test 0062 shelf', who);
  res := kit_stock_place(ev, 'BF-30401-30500', 'LOC-T062', who);
  out := out || pg_temp.chk('an empty spare (BF-30401-30500) can be put away',
    (res->>'ok')::boolean
    and exists (select 1 from kit_bib_folders where event_id = ev and code = 'BF-30401-30500'), res);
  insert into kit_print_stations (event_id, name, last_seen_by) values (ev, 'T062', who);
  res := kit_print_send(ev, 'T062', 'bib_folder', array['BF-30401-30500'], who);
  out := out || pg_temp.chk('an empty spare can be printed', (res->>'ok')::boolean, res);
  res := kit_stock_place(ev, 'BF-30601-30700', 'LOC-T062', who);
  out := out || pg_temp.chk('a folder past the spares is still refused',
    not (res->>'ok')::boolean and res->>'message' like 'BF-30601-30700 is not a BIB folder%', res);

  -- -------------------------------------------------------------------------------------------- 7. Save
  res := kit_other_folders_save(ev, null, who);
  out := out || pg_temp.chk('null refused', not (res->>'ok')::boolean and res->>'message' = 'Spare Other folders: 0 to 20', res);
  res := kit_other_folders_save(ev, -1, who);
  out := out || pg_temp.chk('-1 refused', not (res->>'ok')::boolean and res->>'message' = 'Spare Other folders: 0 to 20', res);
  res := kit_other_folders_save(ev, 21, who);
  out := out || pg_temp.chk('21 refused, value still 5',
    not (res->>'ok')::boolean and kit_other_spare_folders(ev) = 5, res);
  res := kit_other_folders_save(ev, 3, who);
  out := out || pg_temp.chk('dropping a put-away folder refused, value still 5, not touched',
    not (res->>'ok')::boolean
    and res->>'message' = 'BF-30401-30500 is put away: keep at least 5 spare Other folders'
    and (select other_spare_folders = 5 and updated_by is distinct from who from kit_stock_settings where event_id = ev),
    res);
  res := kit_other_folders_save(ev, 6, who);
  out := out || pg_temp.chk('6 stored',
    (res->>'ok')::boolean and res->>'message' = 'Spare Other folders now 6: print the new folder labels'
    and (select other_spare_folders = 6 and updated_by = who from kit_stock_settings where event_id = ev), res);
  res := kit_other_folders_save(ev, 6, who);
  out := out || pg_temp.chk('the same value: ok, already',
    (res->>'ok')::boolean and res->>'message' = 'Spare Other folders are already 6', res);
  delete from kit_bib_folders where event_id = ev and code = 'BF-30401-30500';
  res := kit_other_folders_save(ev, 0, who);
  out := out || pg_temp.chk('0 stored once nothing is put away',
    (res->>'ok')::boolean
    and res->>'message' = 'No spare Other folders now: a folder appears once an Other BIB is in it'
    and kit_other_spare_folders(ev) = 0, res);
  select count(*) into n from kit_log where event_id = ev and action = 'other-folders' and actor = who;
  out := out || pg_temp.chk('one kit_log line per change (2)',
    n = 2 and exists (select 1 from kit_log where event_id = ev and action = 'other-folders' and actor = who
                      and detail = 'spare Other folders 5 → 6'), to_jsonb(n));

  -- -------------------------------------------------------------------------------------------- 8. No row
  delete from kit_stock_settings where event_id = ev;
  res := kit_other_folders_save(ev, 4, who);
  out := out || pg_temp.chk('no settings row: created with 4, folder size keeps its default 100',
    (res->>'ok')::boolean
    and (select other_spare_folders = 4 and bib_folder_size = 100 from kit_stock_settings where event_id = ev), res);

  -- -------------------------------------------------------------------------------------------- 9. Rights
  out := out || pg_temp.chk('kit_other_folders_save: service role only',
    not has_function_privilege('anon', 'kit_other_folders_save(uuid, int, text)', 'execute')
    and not has_function_privilege('authenticated', 'kit_other_folders_save(uuid, int, text)', 'execute')
    and has_function_privilege('service_role', 'kit_other_folders_save(uuid, int, text)', 'execute'), null);
  out := out || pg_temp.chk('kit_other_spare_folders: service role only',
    not has_function_privilege('anon', 'kit_other_spare_folders(uuid)', 'execute')
    and has_function_privilege('service_role', 'kit_other_spare_folders(uuid)', 'execute'), null);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
```

- [x] **Step 2:** run it on PGlite before the migration:
  `node C:/Users/USER/AppData/Local/Temp/claude/s/922161602591/scratchpad/run2.mjs supabase/migrations C:/Users/USER/AppData/Local/Temp/claude/s/922161602591/scratchpad/seed.sql supabase/tests/0062_other_spare_folders_test.sql`
  Expected: `== 0062_other_spare_folders_test.sql ERROR: …`, failing on the missing column or function. Not a 0-failed report.

## Task 2: Migration 0062, then PGlite to 0 failed

**Files:** Create `supabase/migrations/0062_other_spare_folders.sql`

- [x] **Step 1:** write the migration:

```sql
-- Spare Other BIB folders (design: docs/other-spare-folders-design.md; plan: docs/other-spare-folders-plan.md,
-- 13 Dec 2026).
--
-- Other Registrations take BIBs from 30001 up (0054), mostly at the expo, so their folders must exist before they do.
-- The folder list always holds the first N folders of the 3 series, empty or not. Set per event on Inventory ->
-- Storage -> BIB folders.
--
--   kit_stock_settings       other_spare_folders int not null default 3, check 0-20.
--   new                      kit_other_spare_folders(event): N, 3 when there is no row.
--   kit_bib_folder_list      0054's, plus the empty spares (0 BIBs); every 3-series folder's categories are {Other}.
--   new                      kit_other_folders_save(event, count, by): saves N, one kit_log line per change; refuses
--                            to drop a folder that is put away.
--
-- Put-away, the print check and the corporate folder scan read kit_bib_folder_list, so they take the spares as they
-- are. Safe to re-run. Service role only, like every kit function.

begin;

alter table kit_stock_settings add column if not exists other_spare_folders int not null default 3;
alter table kit_stock_settings drop constraint if exists kit_stock_settings_other_spare_folders_check;
alter table kit_stock_settings add constraint kit_stock_settings_other_spare_folders_check
  check (other_spare_folders between 0 and 20);

create or replace function kit_other_spare_folders(p_event_id uuid) returns int as $$
  select coalesce((select other_spare_folders from kit_stock_settings where event_id = p_event_id), 3)
$$ language sql stable;

-- 0054's list (same rules as kit_bib_bin), plus the first N folders of the 3 series when no BIB is in them yet.
create or replace function kit_bib_folder_list(p_event_id uuid)
returns table (code text, bibs int, expo int, corporate int, categories text[]) as $$
  with sz as (select kit_bib_folder_size(p_event_id) as n),
  rr as (
    select r.bib_number as bib, r.kit_channel as channel, tc.name as category,
           case when r.bib_number ~ '^[37]\d{4}$' then left(r.bib_number, 1) else tc.bib_prefix end as prefix
    from registrations r join ticket_categories tc on tc.id = r.ticket_category_id
    where r.event_id = p_event_id and r.payment_status = 'paid'
      and r.bib_number is not null and r.bib_number <> 'SUPERHERO'
  ),
  used as (
    select case when rr.prefix is null or rr.bib !~ '^\d+$' then 'BF-MISC'
                else kit_bib_folder_code(rr.prefix, rr.bib, sz.n) end as folder,
           count(*)::int as n_bibs,
           (count(*) filter (where rr.channel is distinct from 'corporate'))::int as n_expo,
           (count(*) filter (where rr.channel = 'corporate'))::int as n_corp,
           array_agg(distinct rr.category order by rr.category) as cats,
           bool_and(rr.prefix = '3' and rr.bib ~ '^\d+$') as other
    from rr cross join sz
    group by 1
  ),
  spare as (
    select kit_bib_folder_code('3', (30000 + (g - 1) * sz.n + 1)::text, sz.n) as folder
    from sz cross join generate_series(1, kit_other_spare_folders(p_event_id)) g
    where (g - 1) * sz.n + 1 <= 9999
  ),
  allf as (
    select u.folder, u.n_bibs, u.n_expo, u.n_corp, u.cats, coalesce(u.other, false) as other from used u
    union all
    select s.folder, 0, 0, 0, null::text[], true from spare s
    where not exists (select 1 from used u where u.folder = s.folder)
  )
  select a.folder, a.n_bibs, a.n_expo, a.n_corp, case when a.other then array['Other'] else a.cats end
  from allf a
  order by 1
$$ language sql stable;

create or replace function kit_other_folders_save(p_event_id uuid, p_count int, p_admin text) returns jsonb as $$
declare
  v_old int;
  v_before text[];
  v_after text[];
  v_drop text;
begin
  if p_count is null or p_count not between 0 and 20 then
    return jsonb_build_object('ok', false, 'message', 'Spare Other folders: 0 to 20');
  end if;
  -- Lock the settings row (made with today's other values if missing): a folder put away waits for this.
  insert into kit_stock_settings (event_id) values (p_event_id) on conflict (event_id) do nothing;
  select other_spare_folders into v_old from kit_stock_settings where event_id = p_event_id for update;
  if v_old = p_count then
    return jsonb_build_object('ok', true, 'message', 'Spare Other folders are already ' || p_count);
  end if;

  select coalesce(array_agg(f.code), '{}') into v_before from kit_bib_folder_list(p_event_id) f;
  begin
    update kit_stock_settings set other_spare_folders = p_count, updated_by = p_admin, updated_at = now()
    where event_id = p_event_id;
    select coalesce(array_agg(f.code), '{}') into v_after from kit_bib_folder_list(p_event_id) f;
    select b.code into v_drop from kit_bib_folders b
    where b.event_id = p_event_id and b.code = any (v_before) and not (b.code = any (v_after))
    order by b.code desc limit 1;
    if v_drop is not null then
      raise exception 'drop';   -- undoes the update above; v_drop keeps its value
    end if;
  exception when raise_exception then
    return jsonb_build_object('ok', false, 'message', v_drop || ' is put away: keep at least '
      || ((substring(v_drop from '^BF-3(\d{4})-')::int - 1) / kit_bib_folder_size(p_event_id) + 1)
      || ' spare Other folders');
  end;

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'other-folders', 'spare Other folders ' || v_old || ' → ' || p_count, p_admin);
  return jsonb_build_object('ok', true, 'message',
    case when p_count = 0 then 'No spare Other folders now: a folder appears once an Other BIB is in it'
         else 'Spare Other folders now ' || p_count || ': print the new folder labels' end);
end;
$$ language plpgsql;

revoke execute on function kit_other_spare_folders(uuid) from public, anon, authenticated;
grant execute on function kit_other_spare_folders(uuid) to service_role;
revoke execute on function kit_other_folders_save(uuid, int, text) from public, anon, authenticated;
grant execute on function kit_other_folders_save(uuid, int, text) to service_role;

commit;
```

- [x] **Step 2:** run PGlite with the migration (the runner applies every migration in order, 0062 included), then the test:
  `node C:/Users/USER/AppData/Local/Temp/claude/s/922161602591/scratchpad/run2.mjs supabase/migrations C:/Users/USER/AppData/Local/Temp/claude/s/922161602591/scratchpad/seed.sql supabase/tests/0062_other_spare_folders_test.sql`
  Expected: `== 0062_other_spare_folders.sql ok`, then `TEST REPORT: 0 failed`. Fix the migration, never the expectations, unless the test itself is wrong. If it is, say so in the Progress row.
- [x] **Step 3:** run the 0046, 0047, 0054 and 0061 tests after it, to see that nothing they check has moved. Expected: the same results as before 0062. 0054's test checks the 3 series and could list the new empty spares: if it fails only on a spare, note it in the Progress row as a failure by design (as 0038's three were after 0054).
- [x] **Step 4:** check LF on both new files with Python.

## Task 3: The loader and the API

**Files:** Modify `src/lib/inventory.ts`, `src/app/api/admin/kit/inventory/route.ts`

- [x] **Step 1:** in `src/lib/inventory.ts`, after `loadBibFolderSize`, add:

```ts
/** How many Other folders (BF-30001-30100 on) are always listed, empty or not (0062); 3 with no row or before 0062. */
export async function loadOtherSpareFolders(eventId: string): Promise<number> {
  const { data, error } = await createServiceClient()
    .from("kit_stock_settings")
    .select("other_spare_folders")
    .eq("event_id", eventId)
    .maybeSingle();
  quiet(error, "loadOtherSpareFolders");
  return (data as { other_spare_folders?: number } | null)?.other_spare_folders ?? 3;
}
```

  Change the comment on `loadBibFolders` to: `/** Every folder holding a paid runner's BIB, plus the spare Other folders (kit_bib_folder_list), with where it is put away. BF-MISC last. */`
- [x] **Step 2:** in `route.ts`:
  - after the `folder-size` schema line, add `z.object({ action: z.literal("other-folders"), eventId, count: int }),`;
  - add `"other-folders",` after `"folder-size",` in `ADMIN_ONLY`;
  - add `"other-folders": needEdit("inventory"),` after `"folder-size": needEdit("inventory"),` in `ACTION_PAGE`;
  - after the `folder-size` case, add:

```ts
      case "other-folders":
        return rpc("kit_other_folders_save", { p_event_id: body.eventId, p_count: body.count, p_admin: email });
```

- [x] **Step 3:** `npx tsc --noEmit`, then `npx eslint --max-warnings=0 src/lib/inventory.ts src/app/api/admin/kit/inventory/route.ts`. Check LF.

## Task 4: The BIB folders card and the Labels note

**Files:** Modify `inventory/page.tsx`, `inventory/StorageTab.tsx`, `labels/page.tsx`

- [x] **Step 1:** in `inventory/page.tsx`:
  - import `loadOtherSpareFolders`;
  - in the `storage` case, load it beside `loadBibFolderSize`:

```tsx
      const [ready, locations, zones, folders, folderSize, spareFolders] = await Promise.all([
        inventoryReady(),
        loadLocations(eventId),
        loadZones(eventId),
        loadBibFolders(eventId),
        loadBibFolderSize(eventId),
        loadOtherSpareFolders(eventId),
      ]);
      if (!ready) return <NotReady />;
      return (
        <StorageTab
          key={list}
          eventId={eventId}
          list={list}
          locations={locations}
          zones={zones}
          folders={folders}
          folderSize={folderSize}
          spareFolders={spareFolders}
        />
      );
```

- [x] **Step 2:** in `StorageTab.tsx`:
  - add `spareFolders: number` to the props (beside `folderSize`) and pass it on: `<FoldersCard eventId={eventId} folders={folders} folderSize={folderSize} spareFolders={spareFolders} />`;
  - in `FoldersCard`, take `spareFolders` and make these changes:
    - the help's first paragraph: `BIBs stay in folders of a number range. Each folder gets a QR label and a location, put away like a stock box. A folder appears once a paid runner's BIB is in it; the first {spareFolders} Other folders (BF-30001 on) are always here, for Other Registrations at the expo. Reprint after registrations close.` When `spareFolders` is 0, drop the middle sentence's second half: `A folder appears once a paid runner's BIB is in it.`;
    - `addLabel={`Numbers per folder: ${folderSize} · Spare Other folders: ${spareFolders}`}`;
    - `renderAdd={(close) => <FolderSettings eventId={eventId} folderSize={folderSize} spareFolders={spareFolders} action={action} close={close} />}`;
    - the Runners cell: `{f.bibs === 0 ? <StatusPill tone="pending">Spare</StatusPill> : `${f.expo} expo · ${f.corporate} corporate`}`;
  - replace `FolderSize` with:

```tsx
function FolderSettings({
  eventId,
  folderSize,
  spareFolders,
  action,
  close,
}: {
  eventId: string;
  folderSize: number;
  spareFolders: number;
  action: Action;
  close: () => void;
}) {
  const [size, setSize] = useState(String(folderSize));
  const [spares, setSpares] = useState(String(spareFolders));
  const n = int(size);
  const s = int(spares);
  const changed = (n !== null && n !== folderSize) || (s !== null && s !== spareFolders);
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <TextField label="Numbers per folder" inputMode="numeric" value={size} onChange={(e) => setSize(e.target.value)} className="sm:w-40" />
      <TextField label="Spare Other folders" inputMode="numeric" value={spares} onChange={(e) => setSpares(e.target.value)} className="sm:w-40" />
      <div className="flex gap-2">
        <Button onClick={close}>Cancel</Button>
        <Button
          variant="dark"
          disabled={action.busy || n === null || s === null || !changed}
          onClick={async () => {
            if (n !== null && n !== folderSize) {
              const res = await action.run({ action: "folder-size", eventId, size: n });
              if (!res.ok) return;
            }
            if (s !== null && s !== spareFolders) {
              const res = await action.run({ action: "other-folders", eventId, count: s });
              if (!res.ok) return;
            }
            close();
          }}
        >
          {action.busy ? "Saving…" : "Save"}
        </Button>
      </div>
    </div>
  );
}
```

- [x] **Step 3:** in `labels/page.tsx`, change the folders note to: `"One per folder holding a paid runner's BIB, plus the spare Other folders (BF-30001 on). Reprint after registrations close."`
- [x] **Step 4:** `npx tsc --noEmit`, then `npx eslint --max-warnings=0` on the three files. Check LF.

## Task 5: Whole checks

- [x] **Step 1:** `npx tsc --noEmit` and `npx eslint --max-warnings=0` on every changed file.
- [x] **Step 2:** `npx next build --webpack > <scratchpad>/build-folders.log`. Expected: exit 0.

## Task 6: 0062 on production (the user)

- [x] **Step 1:** the user runs `supabase/migrations/0062_other_spare_folders.sql` in the Supabase SQL editor, then `supabase/tests/0062_other_spare_folders_test.sql`. Expected: an error that starts with `TEST REPORT: 0 failed`.
- [x] **Step 2:** read only: `kit_bib_folder_list` on the live event returns 58 + the spares. BF-30001-30100 holds the 3 rehearsal runners until the cleanup; BF-30101-30200 and BF-30201-30300 are empty.

## Task 7: Browser checks (read only, `http://localhost:3000`, admin)

- [x] **Step 1:** Inventory → Storage → BIB folders:
  - the 3 Other folders are listed, named "Other";
  - the empty ones show the grey Spare tag;
  - the help text and the "Numbers per folder: 100 · Spare Other folders: 3" button read right;
  - opening the panel shows both fields, with Save disabled until a value changes. Cancel only.
- [x] **Step 2:** Labels → BIB folders → A6 labels: 60 labels (57 race + 3 Other); the 3 Other ones read "BIB FOLDER / 30001 / to / 30100 / Other" and so on, and none runs past the 4 × 6 box.
- [x] **Step 3:** no console errors. Nothing is saved, printed or put away.

## Task 8: Commit and push (after the user's yes)

- [x] **Step 1:** `git fetch`, then commit:
  - 0062 and its test;
  - `src/lib/inventory.ts`, the inventory route, `inventory/page.tsx`, `inventory/StorageTab.tsx`, `labels/page.tsx`;
  - `docs/other-spare-folders-design.md`, `docs/other-spare-folders-plan.md`, `docs/readable-labels-plan.md`.

  The message ends with the Co-Authored-By line. Rebase onto `origin/main` if it moved, then push.
- [x] **Step 2:** wait for the Vercel deploy to be READY. Live check: Inventory → Storage → BIB folders shows the spares and the new button, with no console errors.

## Task 9: The user's checks

- [ ] **Step 1:** after the rehearsal cleanup, print Labels → BIB folders → A6 labels on P1. That is 57 race folders and 3 Other folders (60).
- [ ] **Step 2:** put one Other folder away on Inventory → Put away: expect "BIB folder BF-30001-30100 is put away at …".

---

## Spec coverage

| Design | Task |
|---|---|
| 2: the first N Other folders always listed, empty ones with 0 BIBs | 2 (list), 1 (sections 3, 4) |
| 2: every reader takes them (Labels, Inventory, put-away, print check, corporate scan) | 2 (one list), 1 (section 6), 7 |
| 2: Other folders always named "Other" | 2 (choice C), 1 (section 3), 7 Step 2 |
| 2: N a setting, 0–20, logged, admins / Edit on Inventory | 2, 3, 4, 1 (section 7) |
| 2: lowering refused while a dropped folder is put away | 2 (choice D), 1 (section 7) |
| 2: spares follow the folder size; none past 39999 | 2 (choice B), 1 (section 5) |
| 2: Spare tag, help text, Labels note | 4, 7 |
| 4: safe before 0062 | 3 (loader answers 3) |

## Progress

| Date | Step | Result |
|---|---|---|
| 13 Dec 2026 | Plan written | approved by the user |
| 13 Dec 2026 | Tasks 1–2 | test failed first (column missing); with 0062: `TEST REPORT: 0 failed` (26 checks) on PGlite; ad hoc: a paid BIB 30005 fills BF-30001-30100 (1 BIB, 1 corporate, Other, listed once); 0047, 0054, 0061 tests 0 failed; 0046 test 2 failed (order box and manifest print), the same without 0062 and in the earlier baseline (by design since 0047); LF |
| 13 Dec 2026 | Tasks 3–5 | tsc, eslint clean on all 5 files; LF (inventory.ts and labels/page.tsx were CRLF after the rebase, written back LF); `next build --webpack` exit 0; before 0062 on production (localhost, read only): 58 folders as before, button "Numbers per folder: 100 · Spare Other folders: 3", help text right, panel shows both fields with Save disabled (Cancel only), no console errors |
| 14 Dec 2026 | Tasks 6–7 | the user ran 0062 and its test on production: `TEST REPORT: 0 failed`; read only: setting 3, 60 folders (58 + BF-30101-30200 and BF-30201-30300 empty; BF-30001-30100 holds the 3 rehearsal runners), nothing put away, no test0062 rows left; localhost (read only): Inventory BIB folders 60, the 2 empty ones tagged Spare, button "Numbers per folder: 100 · Spare Other folders: 3"; Labels → BIB folders → A6: 60 labels (57 race + 3 Other; the plan's 61 was wrong, the 58 before 0062 already held BF-30001-30100; it stays 60 after the cleanup), none past the box, Other ones read "Other"; no console errors |
| 14 Dec 2026 | Task 8 | PUSHED dad0941; Vercel deploy Ready; live www.tgcg.run Inventory → BIB folders: 60, the 2 empty Other folders tagged Spare, button "Numbers per folder: 100 · Spare Other folders: 3", no console errors |
