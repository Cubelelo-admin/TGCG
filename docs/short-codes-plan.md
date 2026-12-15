# Short codes + BIB boxes (0063) Implementation Plan

> **For agentic workers:** steps use checkbox (`- [ ]`) syntax for tracking. Tick each step when it is done and add a Progress row.

**Goal:** every label that gets scanned carries a short code from the user's sheet (T-XS-3, BG-1, FA-12, BIB-2, A-0, A-3, ZA-1, CB-4, MF-7, TSHIRT…), printed huge with its contents small; the QR holds the same code. BIB files go into BIB boxes and boxes go to a location; the picker sees "BIB → BIB-2 → FA-12 → 42153". Desks show their colour in the app.

**Design:** `docs/short-codes-design.md` (approved 14 Dec 2026). Part 1 of 3: 0063 here; 0064 Kits role and 0065 SUPERHERO in files get their own plans.

**Architecture:**
- **One code per thing** (design §3). Migration 0063 changes the generators, converts the few set-up rows that exist (pigeonholes, floor stock, open bin alerts) and adds the BIB box table.
- **One place knows the code shapes**, on each side: `kit_code_kind(code)` in SQL and `codeKind(code)` in `src/lib/codes.ts`. Every prefix test (`like 'SB-%'`, `/^LOC-/`, `startsWith("MF-")`…) is replaced by a call to one of them.
- **Worked-out codes stay worked out**: BIB files (from paid registrations), pigeonholes, desk stacks and T-shirt floor boxes are computed. BIB boxes are like files: BIB-1 to BIB-999 are valid without a row; the row appears on first put-away.
- Labels: the code is the big line everywhere; contents move to the small line.

**Tech stack:** Supabase Postgres (plpgsql, service role only), Next.js 16.3 App Router, React 19.2, Dock design system, zod in route handlers.

**Testing:**
- **SQL:** the 0063 test is written first (Task 2), run on PGlite before and after the migration. The runner is `C:/Users/USER/AppData/Local/Temp/claude/s/922161602591/scratchpad/run2.mjs` (applies every migration in order, then the seed, then the test). The user runs the cleanup, applies 0063 and runs the test on production (Task 16).
- **App:** per task `npx tsc --noEmit` and `npx eslint --max-warnings=0 <files>`; then `npx next build --webpack`; then read-only browser checks on `http://localhost:3000` (Task 17).

**Deploy order: 0063 and the code go together.** Old code can't read new codes and the new code can't make old ones. Order on 15 Dec:
1. the user runs the cleanup (Task 1);
2. the user applies 0063 and runs its test;
3. push right away (Vercel deploys in about 2 minutes). Between 2 and 3, Inbound, put-away and corporate packing refuse or misread: nobody uses them before 16 Dec evening.

**Before Task 1:** the uncommitted Inbound screen + notification bell work (11 files) is committed on its own, with the user's yes, so 0063's changes to the same files stay separate.

Short paths: `kit/…` = `src/app/(app)/admin/(protected)/kit/…`, `inventory/…` = `src/app/(app)/admin/(protected)/inventory/…`, `labels/…` = `src/app/(app)/admin/(protected)/labels/…`, `practice/…` = `src/app/(app)/v/practice/…`.

---

## Ground rules

- Never edit migrations 0001–0062 or their tests. No Supabase writes from Claude: the user runs every production SQL by hand.
- Files stay LF: check with Python; edit CRLF files via Python with `newline=''` and write LF back.
- No `window.confirm`. Codes are never monospace.
- The user's email goes into no file, commit or SQL: tests use `test0063`.
- Dev server `http://localhost:3000` (never `127.0.0.1`) reads production: browser checks are read only (no Print, no put-away, no Save).
- `git fetch` before the push; ask before commit and again before push.

## Choices this plan makes

| | Choice | Why |
|---|---|---|
| A | **Stock box number = highest number of that prefix in the event + 1**, under `lock table kit_stock_boxes in share row exclusive mode`, in one helper `kit_stock_box_next(event, item, size)`. Prefixes: T-shirt `T-<size>`, bag `BG`, bottle `WB`, napkin `NK`, bib clip `BC`, kit `KIT`, SUPERHERO `SH` (until 0065). | Per-item series from 1 with no gaps; zones already work this way. |
| B | **`kit_stock_boxes.code` and `kit_locations.code` become unique per event** (the global unique constraints are dropped, `(event_id, code)` added). `kit_boxes.code` and `kit_manifests.code` stay globally unique and CB- / MF- count from the global highest. | Raigarh can have its own TSHIRT and T-XS-1. Boxes and manifests have only one live event; keeping their constraint is less change. |
| C | **Code shapes** (upper case, numbers without leading zeros): stock box `^(T-(XS\|S\|M\|L\|XL\|XXL\|XXXL)\|BG\|WB\|NK\|BC\|KIT\|SH)-[1-9]\d*$`; floor box `^T-(XS\|S\|M\|L\|XL\|XXL\|XXXL)$`; BIB file `^F([A-EM]\|\d{1,2})-[1-9]\d*$`; BIB box `^BIB-[1-9]\d{0,2}$`; zone `^Z[A-Z]-[1-9]\d*$`; desk stack `^[A-Z]-0$`; pigeonhole `^[A-Z]-[1-9]\d*$`; corporate box `^CB-[1-9]\d*$`; manifest `^MF-[1-9]\d*$`; `PACK`. A location is any code in `kit_locations`. | Two-letter and longer prefixes never match the one-letter pigeonhole shape; checked in the 0063 test. |
| D | **Desks are one letter** (`kit_setup_desks` refuses `^[A-Z]{2,3}$` from now on). | A desk called "BG" would make pigeonhole BG-1 a bag box. Today's desks are A, B, C. |
| E | **A location's code is its name**: 2–16 characters, `^[A-Z][A-Z0-9]*(-[A-Z0-9]+)*$`, refused if `kit_code_kind` gives it a kind or it is PACK. `name` stores the same text. The 7 named on the sheet are added to TGCG 2026 by the migration. **Rename** (new `kit_location_rename`) is allowed while nothing is stored there; otherwise "Move what's at TSHIRT first". | The user: "the admin can create or modify these". A printed label must keep scanning: renaming an empty place is safe. |
| F | **Zones: `kit_zone_create(event, row, count, size, by)`** numbers per row (ZA-1, ZA-2, then ZB-1). The 4-input version is dropped. `kit_corp_zone_num` sorts by row then number. | Rows A, B, C (the user's answer). |
| G | **BIB file codes**: prefix 42 → FA, 21 → FB, 10 → FC, 6 → FD, 3 → FE, any other prefix p → `F<p>` (e.g. F7-1); the number is the folder index + 1. BF-MISC becomes **FM-1**. `kit_bib_file_range(code, size)` turns a code back into its first and last BIB; TS `fileRange` mirrors it. | Same folders as today, new names. The range can no longer be read off the code, so one function does it each side. |
| H | **BIB boxes: table `kit_bib_boxes (event_id, code, location_id, …)`**; `kit_bib_folders` gets `bib_box text` and `location_id` becomes nullable (one of the two is set). Put-away pairs: stock box → location; **file → BIB box**; BIB box → location. A file scanned onto a location is refused: "FA-12 goes into a BIB box: scan its BIB-… label". A file's location is its box's location. | The user's flow: box → file → BIB. |
| I | **Desk stack `<desk>-0`, pigeonhole `<desk>-<n>`, T-shirt floor box `T-<size>`**, via `kit_desk_stack(station)` and `kit_floor_tee(size)`. Every function that wrote `'BAG-'||…` or `'TS-'||…` is redefined to call them. KID- stacks stay until 0065. | One rule per code, used everywhere. |
| J | **Our-label check**: `kit_tshirt_code_learn` and `kit_hero_code_learn` refuse a code when `kit_code_kind` gives it a kind, it is a location, or it has an old prefix (SB- LOC- BF- Z- KB- TS- BAG- KID- CT- O-). | Old printed labels may still be around. |
| K | **Print kind `bib_box`** added to `kit_print_jobs.kind` and `kit_print_send`; and **`floor_box`** (T-XS…), **`desk_stack`** and **`pigeonhole`** stay on the Labels page A4/4×6 print path as today (no print job kinds). | The Labels page already prints desk labels without jobs. |
| L | **0063 refuses to run if any stock box, BIB folder put-away, corporate order box or kit build exists** ("run the cleanup first"). | The new codes assume a clean start; nothing real exists before 16 Dec. |
| M | **Desk colours** `deskColour(station)`: A red, B blue, C green, D orange, E purple, others grey; shown as a dot and tinted pill on the desk header, the picker's put-it-in step and the floor board desk rows. | Design §8. Print stays black. |
| N | Old tests that assert old codes (0030, 0035, 0037, 0046, 0047, 0049, 0050, 0051, 0054, 0055, 0062) **fail by design** after 0063; noted in Progress, not edited. | Migrations and their tests are frozen. |

## File map

| File | Change |
|---|---|
| `handoff/cleanup_2026_12_15_1_dryrun.sql`, `…_2_clear.sql` (memory folder) | new: the pre-0063 cleanup (Task 1) |
| `supabase/tests/0063_short_codes_test.sql` | new: the test (Task 2) |
| `supabase/migrations/0063_short_codes.sql` | new (Tasks 3–6) |
| `src/lib/codes.ts` | new: `codeKind`, `fileCode`, `fileRange`, `deskStack`, `floorTee`, `deskColour`, `isOldCode` (Task 7) |
| `src/lib/inventory-shared.ts`, `src/lib/inventory.ts` | `PrintKind` + `bib_box`; folder range via `fileRange`; `loadBibBoxes`; BF-MISC → FM-1; `labelFor` BIB boxes (Task 8) |
| `src/app/api/admin/kit/inventory/route.ts` | `locations-add` (codes), `location-rename`, `zones-add` (row), `bib-boxes`; `stock-lookup` for BIB boxes (Task 8) |
| `src/lib/label-face.ts`, `src/components/…/A6Label.tsx`, `labels/page.tsx` | code big, contents small; BIB box, floor box faces; Labels kinds (Task 9) |
| `kit/inbound/InboundViews.tsx`, `kit/inbound/InboundStation.tsx` | put-away pairs via `codeKind` (Task 10) |
| `kit/restock/RestockStation.tsx`, `kit/restock/RestockView.tsx` | codes via `codeKind` / `floorTee` / `deskStack` (Task 10) |
| `kit/picker/CorporateTask.tsx`, `kit/handover/HandoverStation.tsx` | MF / CB / zone / stock box via `codeKind`; BIB path (Task 10) |
| `kit/desk/DeskStation.tsx`, `src/lib/expo.ts`, `src/lib/expo-page.ts`, `kit/floor/FloorBoard.tsx` | desk stack / pigeonhole codes; colours (Task 11) |
| `src/lib/expo.ts` (`loadPickerState`), `kit/picker/TaskScreen.tsx`, `kit/picker/steps.ts` | BIB path and desk colour on the picker (Task 11) |
| `inventory/StorageTab.tsx`, `inventory/DesksTab.tsx`, `inventory/overview.ts` | locations by code + rename; zone row; BIB files Box column; BIB boxes card (Task 12) |
| `practice/practice-codes.ts`, `practice/scripts/*.ts(x)` | new codes in every practice (Task 13) |
| `docs/short-codes-plan.md`, `docs/short-codes-design.md` | this plan, the design |

---

## Task 1: The pre-0063 cleanup (user runs it)

**Files:** Create `C:/Users/USER/.claude/projects/e--GitHub-Cloned-Repo-TGCG/handoff/cleanup_2026_12_15_1_dryrun.sql` and `…_2_clear.sql`.

- [x] **Step 1:** the dry run, read only, one result table for TGCG 2026 (`events.slug = 'tgcg-2026'`): counts and codes of `kit_stock_boxes`, `kit_refills`, `kit_kit_builds` (+ their lines), `kit_bib_folders`, `kit_boxes` of kind `order_box` (+ `kit_box_lines`, `kit_manifests`), `kit_print_jobs`, `kit_locations`, `kit_zones`, `kit_log` rows since `2026-12-14 12:00+05:30`; and a must-be-0 row for every one of these tables in other events.
- [x] **Step 2:** the clear, one `do $$` block, all or nothing:
  - stops if another event has any row in those tables, or if a stock box's `created_at` is before the 14 Dec cleanup ran (then it isn't a manual test: "stopped, nothing changed: <codes>");
  - deletes, in this order: `kit_refills`, kit build lines and `kit_kit_builds`, `kit_box_lines` / `kit_manifests` / `kit_boxes` (order boxes), `kit_stock_boxes`, `kit_bib_folders`, `kit_print_jobs`, `kit_zones` (free ones), `kit_locations` (empty ones), `kit_log` rows of those codes;
  - keeps registrations, desks, pigeonholes, floor stock, settings, print stations, T-shirt and SUPERHERO codes, volunteers.
  - Ends with a read-only report where every "must be" row is 0.
- [x] **Step 3:** LF check; give both files to the user. **The user runs the dry run, sends the result, then runs the clear.** Never `cleanup_test_data.sql`.

## Task 2: The 0063 test, failing first

**Files:** Create `supabase/tests/0063_short_codes_test.sql`

- [x] **Step 1:** write it in the house style (the `pg_temp.chk` helper, a report raised as an error, everything rolled back; actor `test0063`; the live event = TGCG 2026). Checks:
  1. **Shapes:** `kit_code_kind` for 30 sample codes, one table: `T-XS-1 stock_box`, `T-XXXL-12 stock_box`, `BG-1`, `WB-3`, `NK-2`, `BC-9`, `KIT-4`, `SH-1` stock_box; `T-XS`, `T-XXXL` floor_box; `FA-1`, `FE-3`, `FM-1`, `F7-2` bib_file; `BIB-1`, `BIB-999` bib_box; `ZA-1`, `ZC-12` zone; `A-0`, `C-0` desk_stack; `A-1`, `C-30` pigeonhole; `CB-1` order_box; `MF-1` manifest; `PACK` pack; and null for `BIB-1000`, `T-XS-0`, `A-01`, `SB-000178`, `TSHIRT`, `42153`.
  2. **No overlap:** every sample gets exactly one kind (the function is a `case`, so this checks the order: `BG-1` is not a pigeonhole, `T-XS-1` not a floor box).
  3. **Stock boxes:** `kit_stock_box_create` for 2 × T-shirt XS, 1 × bag, 1 × T-shirt M returns `T-XS-1, T-XS-2`, `BG-1`, `T-M-1`; again for XS gives `T-XS-3`; `kit_inbound_list` (not dry) continues the series; `kit_kit_build_finish` makes `KIT-1`; another event's T-XS-1 doesn't clash (insert one by hand in a second test event).
  4. **Locations:** the 7 exist for TGCG 2026 (`TSHIRT BOTTLE BIB CLIP NAPKIN BAG KIT`); `kit_location_create` with `TABLE-2` ok, `table 2` refused (shape), `A-1` refused (a pigeonhole), `PACK` refused, `TSHIRT` refused (exists); rename `TABLE-2` → `TABLE-3` ok and logged; rename `TSHIRT` while a box is there refused.
  5. **Zones:** `kit_zone_create(ev, 'A', 2, 'large', …)` gives `ZA-1, ZA-2`; then `'B', 1` gives `ZB-1`; again `'A', 1` gives `ZA-3`; row `AA` refused; `kit_corp_zone_num` orders `ZA-1 < ZA-3 < ZB-1`.
  6. **BIB files:** `kit_bib_folder_code('42','42153',100) = 'FA-2'`; `('21','21001',100) = 'FB-1'`; `('3','30101',100) = 'FE-2'`; `('6','60100',100) = 'FD-1'` and `('6','60101',100) = 'FD-2'` (prefix 6 pads to 4 digits: 60001–60100 is FD-1); `kit_bib_file_range('FD-2',100) = (60101, 60200)`; `kit_bib_file_range('FA-2',100) = (42101, 42200)`; at size 50 `FA-2 = 42051–42100`; a SUPERHERO / no-prefix BIB bins to `FM-1`; `kit_bib_folder_list` codes all match the file shape; the 3 spare Other files are FE-1..FE-3.
  7. **Put-away:** stock box → `TSHIRT` ok; file `FA-1` → `BIB-2` ok (creates the BIB box row); `FA-1` → `TSHIRT` refused with "goes into a BIB box"; `BIB-2` → `BIB` ok; moving `BIB-2` to `KIT` moves the file's location with it (the folder list / sources show KIT); `BIB-1000` refused; `TSHIRT` → `BIB-2` refused.
  8. **Print:** `kit_print_send(…,'bib_box', array['BIB-2'])` ok; `'BIB-0'` refused; kind check accepts `bib_box`.
  9. **Desks:** `kit_setup_desks(ev, array['A','B'], 3)` labels `A-1..A-3`, `B-1..B-3`; `array['AB']` refused; `kit_seed_stock` gives `T-XS`…`T-XXXL`, `A-0`, `B-0`, `PACK`; no `TS-` or `BAG-` code left in `kit_stock`, `kit_order_lines.bin_code`, open `kit_bin_alerts`.
  10. **Corporate:** `kit_corp_box_new` on a test corporate order gives a `CB-n` code with n = global highest + 1; `kit_corp_box_close` gives `MF-m`; `kit_corp_bib` accepts `FA-1` with first/last BIBs inside 42001–42100 and refuses one outside; `kit_corp_sources` BIB runs carry `box` and `location`.
  11. **Learn guards:** `kit_tshirt_code_learn` refuses `T-XS-1`, `FA-1`, `TSHIRT`, `SB-000001`; accepts a plain product code.
  12. **Guard:** 0063's "run the cleanup first" check is a named function `kit_0063_clean()` returning the blocking codes or null; with a stock box present it returns it.
  13. **Rights:** every new function is service role only (`has_function_privilege('anon', …) = false`).
- [x] **Step 2:** run on PGlite before the migration:
  `node C:/Users/USER/AppData/Local/Temp/claude/s/922161602591/scratchpad/run2.mjs supabase/migrations C:/Users/USER/AppData/Local/Temp/claude/s/922161602591/scratchpad/seed.sql supabase/tests/0063_short_codes_test.sql`
  Expected: an error on the missing `kit_code_kind`, not a 0-failed report.

## Task 3: 0063, part 1: guard, helpers, tables

**Files:** Create `supabase/migrations/0063_short_codes.sql`

- [x] **Step 1:** header comment (what, why, deploy order, choices A–N) and the guard:

```sql
create or replace function kit_0063_clean() returns text as $$
  select string_agg(x, ', ') from (
    select 'stock box ' || code as x from kit_stock_boxes
    union all select 'BIB folder ' || code from kit_bib_folders
    union all select 'order box ' || code from kit_boxes where kind = 'order_box'
    union all select 'kit build ' || code from kit_kit_builds
  ) t
$$ language sql stable;

do $$ begin
  if kit_0063_clean() is not null then
    raise exception '0063 stopped, nothing changed: run the cleanup first (%)', left(kit_0063_clean(), 300);
  end if;
end $$;
```

- [x] **Step 2:** the shape function (choice C) and the small helpers:

```sql
create or replace function kit_code_kind(p_code text) returns text as $$
  select case
    when c ~ '^(T-(XS|S|M|L|XL|XXL|XXXL)|BG|WB|NK|BC|KIT|SH)-[1-9]\d*$' then 'stock_box'
    when c ~ '^T-(XS|S|M|L|XL|XXL|XXXL)$' then 'floor_box'
    when c ~ '^F([A-EM]|\d{1,2})-[1-9]\d*$' then 'bib_file'
    when c ~ '^BIB-[1-9]\d{0,2}$' then 'bib_box'
    when c ~ '^Z[A-Z]-[1-9]\d*$' then 'zone'
    when c ~ '^CB-[1-9]\d*$' then 'order_box'
    when c ~ '^MF-[1-9]\d*$' then 'manifest'
    when c = 'PACK' then 'pack'
    when c ~ '^[A-Z]-0$' then 'desk_stack'
    when c ~ '^[A-Z]-[1-9]\d*$' then 'pigeonhole'
  end
  from (select upper(trim(coalesce(p_code, ''))) as c) t
$$ language sql immutable;

create or replace function kit_old_code(p_code text) returns boolean as $$
  select upper(trim(coalesce(p_code, ''))) ~ '^(SB|LOC|BF|Z|KB|TS|BAG|KID|CT)-'
$$ language sql immutable;

create or replace function kit_floor_tee(p_size text) returns text as $$
  select 'T-' || upper(trim(p_size))
$$ language sql immutable;

create or replace function kit_desk_stack(p_station text) returns text as $$
  select upper(trim(p_station)) || '-0'
$$ language sql immutable;

create or replace function kit_stock_prefix(p_item text, p_size text) returns text as $$
  select case lower(p_item)
    when 'tshirt' then 'T-' || upper(p_size) when 'bag' then 'BG' when 'bottle' then 'WB'
    when 'napkin' then 'NK' when 'clip' then 'BC' when 'kit' then 'KIT' when 'superhero' then 'SH' end
$$ language sql immutable;

-- Next code of the item's series in the event (choice A). Callers are inside one transaction; the lock keeps two
-- makers from taking the same number.
create or replace function kit_stock_box_next(p_event_id uuid, p_item text, p_size text) returns text as $$
declare
  v_prefix text := kit_stock_prefix(p_item, p_size);
  v_max int;
begin
  lock table kit_stock_boxes in share row exclusive mode;
  select coalesce(max(substring(code from '-(\d+)$')::int), 0) into v_max
  from kit_stock_boxes where event_id = p_event_id and code ~ ('^' || v_prefix || '-[1-9]\d*$');
  return v_prefix || '-' || (v_max + 1);
end;
$$ language plpgsql;
```

- [x] **Step 3:** BIB file code and range (choice G). `kit_bib_folder_code` keeps its signature and stays immutable:

```sql
create or replace function kit_bib_file_letter(p_prefix text) returns text as $$
  select case p_prefix when '42' then 'A' when '21' then 'B' when '10' then 'C' when '6' then 'D' when '3' then 'E'
                       else p_prefix end
$$ language sql immutable;

create or replace function kit_bib_file_prefix(p_letter text) returns text as $$
  select case p_letter when 'A' then '42' when 'B' then '21' when 'C' then '10' when 'D' then '6' when 'E' then '3'
                       else p_letter end
$$ language sql immutable;

create or replace function kit_bib_folder_code(p_prefix text, p_bib text, p_size int)
returns text as $$
  select 'F' || kit_bib_file_letter(p_prefix) || '-'
         || ((substring(p_bib from length(p_prefix) + 1)::int - 1) / coalesce(p_size, 100) + 1)
$$ language sql immutable;

-- First and last BIB of a file code at a folder size; null for FM-1 or a bad code. The last file of a prefix stops
-- at its top number, as 0046 did.
create or replace function kit_bib_file_range(p_code text, p_size int, out lo int, out hi int) as $$
declare
  v_m text[] := regexp_match(upper(trim(coalesce(p_code, ''))), '^F([A-E]|\d{1,2})-([1-9]\d*)$');
  v_prefix text;
  v_digits int;
  v_size int := coalesce(p_size, 100);
begin
  if v_m is null then return; end if;
  v_prefix := kit_bib_file_prefix(v_m[1]);
  v_digits := 5 - length(v_prefix);
  lo := (v_prefix || lpad(((v_m[2]::int - 1) * v_size + 1)::text, v_digits, '0'))::int;
  hi := (v_prefix || lpad(least(v_m[2]::int * v_size, (10 ^ v_digits)::int - 1)::text, v_digits, '0'))::int;
end;
$$ language plpgsql immutable;
```

  Then redefine `kit_bib_bin` (copy 0054:143 body) with `'BF-MISC'` → `'FM-1'`.
- [x] **Step 4:** constraints and tables:

```sql
alter table kit_stock_boxes drop constraint if exists kit_stock_boxes_code_key;
alter table kit_stock_boxes add constraint kit_stock_boxes_event_code_key unique (event_id, code);
alter table kit_locations drop constraint if exists kit_locations_code_key;
alter table kit_locations add constraint kit_locations_event_code_key unique (event_id, code);
alter table kit_locations add constraint kit_locations_code_shape
  check (code ~ '^[A-Z][A-Z0-9]*(-[A-Z0-9]+)*$' and length(code) between 2 and 16) not valid;

alter table kit_stock_boxes drop constraint if exists kit_stock_boxes_item_check;
alter table kit_stock_boxes add constraint kit_stock_boxes_item_check
  check (item in ('tshirt', 'bag', 'bottle', 'napkin', 'clip', 'kit', 'superhero'));

create table if not exists kit_bib_boxes (
  event_id uuid not null references events (id) on delete cascade,
  code text not null check (code ~ '^BIB-[1-9]\d{0,2}$'),
  location_id uuid references kit_locations (id),
  put_away_by text,
  put_away_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (event_id, code)
);
alter table kit_bib_boxes enable row level security;

alter table kit_bib_folders alter column location_id drop not null;
alter table kit_bib_folders add column if not exists bib_box text;
alter table kit_bib_folders add constraint kit_bib_folders_box_fk
  foreign key (event_id, bib_box) references kit_bib_boxes (event_id, code);
alter table kit_bib_folders add constraint kit_bib_folders_one_place
  check ((location_id is null) <> (bib_box is null));

alter table kit_print_jobs drop constraint if exists kit_print_jobs_kind_check;
alter table kit_print_jobs add constraint kit_print_jobs_kind_check
  check (kind in ('stock_box', 'location', 'zone', 'bib_folder', 'bib_box', 'order_box', 'manifest'));
```

  Before writing the `drop constraint` names, confirm them on PGlite with `select conname from pg_constraint where conrelid = 'kit_stock_boxes'::regclass` (and for `kit_locations`, `kit_print_jobs`); the item check name must match the latest one (0049 changed it). If a name differs, use the real one.

## Task 4: 0063, part 2: stock boxes, locations, zones, put-away, print, learn guards

**Files:** Modify `supabase/migrations/0063_short_codes.sql`. Each redefinition below copies the latest body verbatim and changes only the lines named.

- [x] **Step 1:** `kit_stock_box_create` (copy 0049:1013): replace the two lines `v_n := nextval('kit_stock_box_seq'); v_code := 'SB-' || …` with `v_code := kit_stock_box_next(p_event_id, v_item, v_size);`; drop `v_n`.
- [x] **Step 2:** `kit_inbound_list` (copy 0050:201): same replacement at 0050:312–313.
- [x] **Step 3:** `kit_kit_build_finish` (copy 0050:749): same at 0050:779–780 with `kit_stock_box_next(b.event_id, 'kit', null)`.
- [x] **Step 4:** `kit_location_create(p_event_id, p_names, p_admin)` (copy 0046:316). Changes: each name is `upper(btrim(x))`; a name failing the shape → "TABLE 2: use letters, numbers and dashes, 2 to 16 characters (e.g. TABLE-2)"; `kit_code_kind(n) is not null or n = 'PACK'` → "A-1 is a pigeonhole code: pick another name" (word from the kind: stock box, floor box, BIB file, BIB box, zone, desk stack, pigeonhole, corporate box, manifest, the packing-bag box); insert `code = name = n`; the sequence is not used.
- [x] **Step 5:** new `kit_location_rename(p_event_id uuid, p_code text, p_new text, p_admin text) returns jsonb`: same checks as Step 4 on `p_new`; unknown code → "Unknown location X"; refused when any `kit_stock_boxes` or `kit_bib_boxes` row has this `location_id`: "Move what's at TSHIRT first"; else update `code`, `name`; log `location-rename` "TSHIRT → TEES"; `{ok, code, message: 'TSHIRT is now TEES: print its new label'}`.
- [x] **Step 6:** the 7 locations for TGCG 2026:

```sql
insert into kit_locations (event_id, code, name, created_by)
select e.id, n, n, '0063' from events e
cross join unnest(array['TSHIRT', 'BOTTLE', 'BIB', 'CLIP', 'NAPKIN', 'BAG', 'KIT']) n
where e.slug = 'tgcg-2026'
on conflict do nothing;
```

  (Existing LOC- locations were deleted by the 14 Dec cleanup; if any remains, the clear in Task 1 deleted it when empty. `alter table … validate constraint kit_locations_code_shape` runs after this insert.)
- [x] **Step 7:** zones (choice F): `drop function if exists kit_zone_create(uuid, int, text, text);` then

```sql
create or replace function kit_zone_create(p_event_id uuid, p_row text, p_count int, p_size_tag text, p_admin text)
returns jsonb as $$
declare
  v_row text := upper(trim(coalesce(p_row, '')));
  v_tag text := lower(trim(coalesce(p_size_tag, '')));
  v_max int;
  v_code text;
  v_codes text[] := '{}';
begin
  if v_row !~ '^[A-Z]$' then
    return jsonb_build_object('ok', false, 'message', 'Pick a row: one letter, A to Z');
  end if;
  if p_count is null or p_count not between 1 and 50 then
    return jsonb_build_object('ok', false, 'message', 'Add 1 to 50 zones at a time');
  end if;
  if v_tag not in ('large', 'medium', 'small') then
    return jsonb_build_object('ok', false, 'message', 'Size is large, medium or small');
  end if;
  lock table kit_zones in share row exclusive mode;
  select coalesce(max(substring(code from '-(\d+)$')::int), 0) into v_max
  from kit_zones where event_id = p_event_id and code ~ ('^Z' || v_row || '-[1-9]\d*$');
  for i in 1 .. p_count loop
    v_code := 'Z' || v_row || '-' || (v_max + i);
    insert into kit_zones (event_id, code, size_tag, created_by) values (p_event_id, v_code, v_tag, p_admin);
    insert into kit_log (event_id, box_code, action, detail, actor) values (p_event_id, v_code, 'zone', v_tag, p_admin);
    v_codes := v_codes || v_code;
  end loop;
  return jsonb_build_object('ok', true, 'codes', to_jsonb(v_codes), 'message',
    p_count || case when p_count = 1 then ' zone added in row ' else ' zones added in row ' end || v_row);
end;
$$ language plpgsql;

create or replace function kit_corp_zone_num(p_code text) returns int as $$
  select coalesce((ascii(m[1]) - 64) * 10000 + m[2]::int, 2147483647)
  from (select regexp_match(p_code, '^Z([A-Z])-(\d+)$') m) t
$$ language sql immutable;
```

- [x] **Step 8:** `kit_stock_place` (copy 0046:477), rewritten around kinds (choice H):
  - `v_kb := kit_code_kind(v_box)`; `v_kl := kit_code_kind(v_loc)`;
  - **stock box** (`v_kb = 'stock_box'`): target must be a location (`kit_locations` row with `code = v_loc`); the 0046 body for SB- stays (status checks, put-away / move, log).
  - **BIB file** (`'bib_file'`): if the target is a location → "FA-12 goes into a BIB box: scan its BIB-… label"; target must be `'bib_box'`; the file must be in `kit_bib_folder_list` (as 0046); upsert `kit_bib_boxes (event_id, code)` (no location); upsert `kit_bib_folders` with `bib_box = v_loc, location_id = null`; result `put_away` / `moved` ("FA-12 moved from BIB-1 to BIB-2") / `same`.
  - **BIB box** (`'bib_box'`): target must be a location; upsert `kit_bib_boxes` with `location_id`, `put_away_at/by`; put-away / move / same as for stock boxes ("BIB-2 put away at BIB").
  - anything else → "Scan a stock box, BIB file or BIB box label first".
  - The settings row `for share` lock stays on the file branch.
- [x] **Step 9:** `kit_print_send` (copy 0047:1448): kind list adds `'bib_box'`; a `bib_box` ref is valid when `kit_code_kind(r) = 'bib_box'`; message word "BIB box".
- [x] **Step 10:** `kit_tshirt_code_learn` (copy 0049:204) and `kit_hero_code_learn` (copy 0049:165): replace the `~ '^(SB|LOC|…)-'` test with `kit_code_kind(v_code) is not null or kit_old_code(v_code) or v_code ~ '^O-\d+$' or exists (select 1 from kit_locations where event_id = p_event_id and code = v_code)`.
- [x] **Step 11:** `kit_other_folders_save` (copy 0062:111): the `'^BF-3(\d{4})-'` parse becomes `(kit_bib_file_range(f.code, v_size)).lo` for codes `like 'FE-%'`; `kit_bib_folder_list` (0062:29) needs no change (it calls `kit_bib_bin` and `kit_bib_folder_code`), but its "Other" test `prefix = '3'` is unchanged; check the spares come out FE-1..FE-3 in the test.

## Task 5: 0063, part 3: corporate

- [x] **Step 1:** `kit_corp_box_new` (copy 0047:778): replace `v_code := 'KB-' || lpad(nextval('kit_box_code_seq')::text, 6, '0');` with

```sql
  lock table kit_boxes in share row exclusive mode;
  select 'CB-' || (coalesce(max(substring(code from '^CB-(\d+)$')::int), 0) + 1) into v_code
  from kit_boxes where code ~ '^CB-[1-9]\d*$';
```

- [x] **Step 2:** `kit_corp_box_close` (copy 0047:1120): replace `v_code := 'MF-' || substring(v_box.code from 4) || '-' || v_no;` with

```sql
  lock table kit_manifests in share row exclusive mode;
  select 'MF-' || (coalesce(max(substring(code from '^MF-(\d+)$')::int), 0) + 1) into v_code
  from kit_manifests where code ~ '^MF-[1-9]\d*$';
```

- [x] **Step 3:** `kit_corp_bib` (copy 0047:1010): replace the `'^BF-\d{5}-\d{5}$'` test and the two `substring` lines with

```sql
  if kit_code_kind(v_folder) <> 'bib_file'
     or not exists (select 1 from kit_bib_folder_list(v_order.event_id) f where f.code = v_folder) then
    return kit_corp_no('Unknown BIB file ' || v_folder);
  end if;
  select r.lo, r.hi into v_lo, v_hi from kit_bib_file_range(v_folder, kit_bib_folder_size(v_order.event_id)) r;
```

  and "isn't in folder" → "isn't in file".
- [x] **Step 4:** `kit_corp_sources` (copy 0050:383): the BIB run's joins become

```sql
    left join kit_bib_folders f on f.event_id = v_order.event_id and f.code = runs.folder
    left join kit_bib_boxes bb on bb.event_id = f.event_id and bb.code = f.bib_box
    left join kit_locations l on l.id = coalesce(bb.location_id, f.location_id);
```

  and the object adds `'box', f.bib_box`.

## Task 6: 0063, part 4: desks, floor stock, data, rights

- [x] **Step 1:** `kit_setup_desks` (copy 0055:38): desk shape `'^[A-Z]$'` with "A desk is one letter, A to Z"; label `s || '-' || i` (both places: insert and `v_labels`).
- [x] **Step 2:** replace `'TS-' || x` with `kit_floor_tee(x)` and `'BAG-' || x` with `kit_desk_stack(x)` in copies of: `kit_seed_stock` (0049:658), `kit_build_lines` (0049:332), `kit_order_edit` (0049:360), `kit_swap_size` (0044:223), `kit_expo_handover` (0049:489, the `v_box` line only; `v_stack` KID- stays), `kit_expo_stock` (0057:66), `kit_refill_box` (0051:659). In `kit_expo_scan` (0051:566) `v_code like 'TS-%'` becomes `kit_code_kind(v_code) = 'floor_box'`. Check `kit_refill_sources` (0051:633) and `kit_tshirt_stock_trg` (0037:209) for literals: grep the copies for `TS-`, `BAG-` and `SB-` before moving on; none may remain outside comments.
- [x] **Step 3:** convert the rows that exist (no orders after the cleanup, but desks and floor stock do):

```sql
update kit_pigeonholes set label = regexp_replace(label, '^([A-Z])(\d+)$', '\1-\2') where label ~ '^[A-Z]\d+$';
update kit_order_lines set bin_code = kit_floor_tee(substring(bin_code from 4)) where bin_code ~ '^TS-';
update kit_order_lines set bin_code = kit_desk_stack(substring(bin_code from 5)) where bin_code ~ '^BAG-';
update kit_bin_alerts set bin_code = kit_floor_tee(substring(bin_code from 4)) where bin_code ~ '^TS-';
update kit_bin_alerts set bin_code = kit_desk_stack(substring(bin_code from 5)) where bin_code ~ '^BAG-';
update kit_refills set floor_code = kit_floor_tee(substring(floor_code from 4)) where floor_code ~ '^TS-';
update kit_refills set floor_code = kit_desk_stack(substring(floor_code from 5)) where floor_code ~ '^BAG-';
update kit_stock set code = kit_floor_tee(size) where code ~ '^TS-';
update kit_stock set code = kit_desk_stack(station) where code ~ '^BAG-';
alter table kit_locations validate constraint kit_locations_code_shape;
```

  Pigeonholes of desks with 2–3 letters (none today) keep their labels; `kit_setup_desks` refuses them from now on.
- [x] **Step 4:** rights: `revoke all on function … from public, anon, authenticated; grant execute … to service_role;` for every new function (`kit_0063_clean`, `kit_code_kind`, `kit_old_code`, `kit_floor_tee`, `kit_desk_stack`, `kit_stock_prefix`, `kit_stock_box_next`, `kit_bib_file_letter`, `kit_bib_file_prefix`, `kit_bib_file_range`, `kit_location_rename`, the 5-input `kit_zone_create`) and `revoke all on kit_bib_boxes from anon, authenticated`.
- [x] **Step 5:** PGlite with the migration, then the test (same command as Task 2). Expected: `== 0063_short_codes.sql ok`, then `TEST REPORT: 0 failed`. Fix the migration, not the expectations, unless the test is wrong (say so in Progress).
- [x] **Step 6:** run the 0046–0062 tests after it and record which fail, each only on old codes (choice N).
- [x] **Step 7:** LF check on both files.

## Task 7: `src/lib/codes.ts`

**Files:** Create `src/lib/codes.ts` (no server imports: client and server use it)

- [x] **Step 1:** write it:

```ts
/** Label codes since 0063 (docs/short-codes-design.md). Same rules as kit_code_kind in SQL. */
export type CodeKind =
  | "stock_box" | "floor_box" | "bib_file" | "bib_box" | "zone"
  | "order_box" | "manifest" | "pack" | "desk_stack" | "pigeonhole";

const SIZES = "(XS|S|M|L|XL|XXL|XXXL)";
const RULES: [CodeKind, RegExp][] = [
  ["stock_box", new RegExp(`^(T-${SIZES}|BG|WB|NK|BC|KIT|SH)-[1-9]\\d*$`)],
  ["floor_box", new RegExp(`^T-${SIZES}$`)],
  ["bib_file", /^F([A-EM]|\d{1,2})-[1-9]\d*$/],
  ["bib_box", /^BIB-[1-9]\d{0,2}$/],
  ["zone", /^Z[A-Z]-[1-9]\d*$/],
  ["order_box", /^CB-[1-9]\d*$/],
  ["manifest", /^MF-[1-9]\d*$/],
  ["pack", /^PACK$/],
  ["desk_stack", /^[A-Z]-0$/],
  ["pigeonhole", /^[A-Z]-[1-9]\d*$/],
];

export const normCode = (raw: string) => raw.trim().toUpperCase();

/** The kind of one of our labels, or null (a location, a runner pass, a BIB, a product barcode). */
export function codeKind(raw: string): CodeKind | null {
  const c = normCode(raw);
  for (const [kind, re] of RULES) if (re.test(c)) return kind;
  return null;
}

/** A label printed before 0063 (SB-000178, LOC-0001, BF-42001-42100, Z-01, KB-…, TS-M, BAG-A, CT-…). */
export const isOldCode = (raw: string) => /^(SB|LOC|BF|Z|KB|TS|BAG|KID|CT)-/.test(normCode(raw));

export const floorTee = (size: string) => `T-${size.toUpperCase()}`;
export const deskStack = (station: string) => `${station.toUpperCase()}-0`;

const LETTER: Record<string, string> = { "42": "A", "21": "B", "10": "C", "6": "D", "3": "E" };
const PREFIX: Record<string, string> = Object.fromEntries(Object.entries(LETTER).map(([p, l]) => [l, p]));

/** First and last BIB of a file (FA-2 at 100 → 42101–42200); null for FM-1 or a bad code. Same as kit_bib_file_range. */
export function fileRange(code: string, size: number): { from: number; to: number } | null {
  const m = /^F([A-E]|\d{1,2})-([1-9]\d*)$/.exec(normCode(code));
  if (!m) return null;
  const prefix = PREFIX[m[1]] ?? m[1];
  const digits = 5 - prefix.length;
  const n = Number(m[2]);
  const pad = (v: number) => Number(prefix + String(v).padStart(digits, "0"));
  return { from: pad((n - 1) * size + 1), to: pad(Math.min(n * size, 10 ** digits - 1)) };
}

/** The race a file holds: "42K", "21K", "10K", "6K", "Others", "Misc". */
export function fileRace(code: string): string {
  const l = /^F([A-Z]|\d{1,2})-/.exec(normCode(code))?.[1];
  return { A: "42K", B: "21K", C: "10K", D: "6K", E: "Others", M: "Misc" }[l ?? ""] ?? "";
}

/** Desk colours in the app (design §8). */
export type DeskColour = { name: string; dot: string; tint: string; text: string };
const COLOURS: Record<string, DeskColour> = {
  A: { name: "Red", dot: "bg-red-500", tint: "bg-red-50", text: "text-red-700" },
  B: { name: "Blue", dot: "bg-blue-500", tint: "bg-blue-50", text: "text-blue-700" },
  C: { name: "Green", dot: "bg-green-600", tint: "bg-green-50", text: "text-green-700" },
  D: { name: "Orange", dot: "bg-orange-500", tint: "bg-orange-50", text: "text-orange-700" },
  E: { name: "Purple", dot: "bg-purple-500", tint: "bg-purple-50", text: "text-purple-700" },
};
const GREY: DeskColour = { name: "", dot: "bg-gray-400", tint: "bg-gray-50", text: "text-gray-700" };
export const deskColour = (station: string | null | undefined) => COLOURS[(station ?? "").toUpperCase()] ?? GREY;
```

  Check the Dock tokens first (`src/components/ds`, globals.css): if the design system has its own red/blue/green tokens, use those class names instead of Tailwind's palette.
- [x] **Step 2:** `npx tsc --noEmit` and `npx eslint --max-warnings=0 src/lib/codes.ts`.

## Task 8: Inventory data and API

**Files:** `src/lib/inventory-shared.ts`, `src/lib/inventory.ts`, `src/app/api/admin/kit/inventory/route.ts`

- [x] **Step 1:** `PrintKind` adds `"bib_box"`. `folderRange(code)` (inventory-shared.ts:168) becomes `folderRange(code, size)` calling `fileRange`; update every caller to pass the event's folder size (the route's `stock-lookup` at :398 loads it with `loadBibFolderSize`).
- [x] **Step 2:** `inventory.ts`: `BF-MISC` special cases (:302, :322, :627, :681) → `FM-1`; `loadBibFolders` adds `box` (from `kit_bib_folders.bib_box`) and takes the location through the box; new `loadBibBoxes(eventId)` → `{ code, location: string | null, files: string[] }[]` from `kit_bib_boxes` + `kit_bib_folders`; `labelFor` handles `bib_box` (a valid shape needs no row).
- [x] **Step 3:** route: `locations-add` keeps `names` (now codes); new `location-rename` `{ eventId, code, to }` → `kit_location_rename` (admin, `needEdit("inventory")`); `zones-add` adds `row: z.string().trim().length(1)` → the 5-input RPC; new `bib-boxes` read action → `loadBibBoxes`; `stock-lookup` answers a BIB box (`{ bibBox: { code, location, files } }`) and a BIB file with its box. Every `startsWith("BF-")` here becomes `codeKind(x) === "bib_file"`.
- [x] **Step 4:** tsc + eslint on the three files.

## Task 9: Labels

**Files:** `src/lib/label-face.ts`, the A6 label component (`A6Label.tsx`, find with Glob), `labels/page.tsx`, `src/lib/corporate.ts` (`orderBoxLabel`, `manifestLabel`), `src/lib/inventory.ts` (`stockBoxLabel`)

- [x] **Step 1:** every face puts the code on the big line and the contents on the small line:
  - stock box: big `T-XS-3`; small `T-shirt XS · 50 pcs` (kit box: `Kit · 50 · MK-0004`); band RETAIL / CORPORATE stays;
  - BIB file: big `FA-12`; small `BIB 42001–42100 · 42K` (`fileRange` + `fileRace`; the folder size comes with the label data);
  - BIB box (new face): big `BIB-2`; small `BIB box`;
  - location: big `TSHIRT`; small `Location`;
  - zone: big `ZA-1`; small `Zone · row A · large`;
  - pigeonhole: big `A-3`; small `Pigeonhole · Desk A`; desk stack: big `A-0`; small `Kit stack · Desk A`;
  - floor box (new face): big `T-XS`; small `T-shirt XS · expo floor`;
  - order box: big `CB-4`; small `Acme Labs · BOX 4 · T-shirts`; manifest: big `MF-7`; small `O-0612 · CB-4 · Manifest`.
  - The small code beside the QR goes (it now repeats the big line).
- [x] **Step 2:** the Test print kind (`label-face.ts:165` samples) gets the new sample codes (`SAMPLE-` prefix stays so they scan as Unknown).
- [x] **Step 3:** Labels page kinds: add **BIB boxes** (from / to numbers, default 1–20) and **Expo T-shirt boxes** (the 7 sizes); "BIB folders" → **BIB files**; notes use the new codes (`T-XS-1`, `TSHIRT`, `ZA-1`, `A-1`, `A-0`).
- [x] **Step 4:** tsc + eslint on the touched files.

## Task 10: Scans on Inbound, Restock, Corporate, Handover

- [x] **Step 1:** `kit/inbound/InboundViews.tsx`: put-away first scan accepts `codeKind ∈ {stock_box, bib_file, bib_box}`; the second asks by kind: stock box or BIB box → "Location label (TSHIRT, BIB…)"; BIB file → "BIB box label (BIB-…)". Replace `/^(SB|BF)-/` (:511, :527) and `/^LOC-/` (:515). An old code gets "That's an old label (SB-…): reprint it" (`isOldCode`). Labels in the ScanInput say the new codes.
- [x] **Step 2:** `kit/inbound/InboundStation.tsx:94, :243`: stock box vs BIB file via `codeKind`; the reprint path handles `bib_box`.
- [x] **Step 3:** `kit/restock/RestockStation.tsx:12` `STOCK_BOX` → `codeKind(v) === "stock_box"`; :178 and `RestockView.tsx:33, :87` use `floorTee(size)` and `deskStack(station)` ("Scan the desk's kit stack (A-0)").
- [x] **Step 4:** `kit/picker/CorporateTask.tsx`: :180 `/^Z-/` → `codeKind === "zone"`; :191 BF → `bib_file`; :226 SB → `stock_box`; :232 MF → `manifest`; the BIB run line shows "BIB → BIB-2 → FA-12 · 42001–42013" from the new `box` field.
- [x] **Step 5:** `kit/handover/HandoverStation.tsx:122`: exact match stays; its help text says CB-…
- [x] **Step 6:** tsc + eslint on the touched files.

## Task 11: Desk, picker path, floor board, colours

- [x] **Step 1:** `src/lib/expo.ts:44` `bagBoxCode` → re-export `deskStack` from codes.ts (keep the name to limit churn); `kit/desk/DeskStation.tsx`:
  - `HANDOVER_CODE` = pigeonhole or order code: `codeKind(v) === "pigeonhole" || /^O-\d+$/i.test(v)`;
  - `STOCK_CODE` = `codeKind(v) === "desk_stack" || /^KID-[A-Z]$/i.test(v) || /^CT-\d+$/i.test(v)`;
  - `bagBox` → `deskStack`; :779 "Wrong kit stack: …" / "Kits for desk A come from A-0".
  - The header shows the desk with its colour (dot + tint, "Desk A · Red").
- [x] **Step 2:** `FloorBoard.tsx:631` and `expo-page.ts:299`: `deskStack(station)`; desk rows get the colour dot.
- [x] **Step 3:** picker path: `loadPickerState` (`src/lib/expo.ts:870–989`) loads, for the task's BIB bins, `kit_bib_folders (code, bib_box, location_id)`, `kit_bib_boxes (code, location_id)` and location codes, and gives each BIB bin `path: { location: string | null, box: string | null }`. `TaskScreen.tsx:280–314` / `steps.ts:68–72` show "BIB → BIB-2 → FA-12" above the scan ("Not put away yet" when unknown), and the put-it-in step shows the pigeonhole with the desk colour ("Put it in A-3", red tint).
- [x] **Step 4:** `inventory/DesksTab.tsx:192` and the expo route :199 pigeonhole tests → `codeKind`; help text: one-letter desks, labels A-1…, stack A-0.
- [x] **Step 5:** tsc + eslint on the touched files.

## Task 12: Inventory Storage tab

**Files:** `inventory/StorageTab.tsx`, `inventory/overview.ts`, `inventory/page.tsx`

- [x] **Step 1:** **Locations** card: "Add" takes codes, one per line (placeholder `TSHIRT`, help "Letters, numbers and dashes, 2 to 16, e.g. TABLE-2. The code is printed on the label."); each row gets **Rename** (Dock `Modal` with one field and Save; the RPC's refusal shows in the card banner). Help text drops "Rack A · Shelf 2" and LOC-0001.
- [x] **Step 2:** **Zones** card: the add form gets **Row** (a Dock `Select` A–Z, default A) beside count and size; help "Numbered per row: ZA-1, ZA-2, then ZB-1".
- [x] **Step 3:** **BIB files** card (was BIB folders): columns File (FA-12), BIBs (42001–42100), Race, Box (BIB-2 or "—"), Location (through the box); the Spare tag stays.
- [x] **Step 4:** new **BIB boxes** card under it: Box, Location, Files (comma list, "+ N more" past 6); empty state "No BIB boxes yet: print BIB box labels on the Labels page, then put files in them on Inbound → Put away."
- [x] **Step 5:** `overview.ts:9, :13` texts use T-XS / A-0.
- [x] **Step 6:** tsc + eslint.

## Task 13: Practice runs

- [x] **Step 1:** `practice/practice-codes.ts`: `Z-03` → `ZA-3`; `KB-000901/2` → `CB-901`, `CB-902` (displayed); `LOC-0007` / "Rack A" → `TSHIRT`; `TS-M` → `T-M`; `PRACTICE-…` codes keep their prefix (they must never match a real code); wrong codes `KB-000777` → `CB-777`, `LOC-9999` → `TABLEX`.
- [x] **Step 2:** `practice/scripts/data.ts` (`TS-M` → `T-M`, `MK-0007` stays, Z-03 → ZA-3) and `scripts/inbound.tsx`, `handover.tsx`, `restock.tsx`, `picker.tsx`, `desk.tsx`: every shown code and coach line ("put SB-000901 away on Rack A" → "put T-M-1 away at TSHIRT"; desk "BAG-A" → "A-0"; pigeonhole "A1" → "A-1"). Grep `practice/` for `SB-|LOC-|BF-|KB-|TS-|BAG-|Z-0|Rack` afterwards: none left except inside `PRACTICE-` codes.
- [x] **Step 3:** tsc + eslint on `practice/`.

## Task 14: Sweep for old codes

- [x] **Step 1:** `grep -rnE "SB-|LOC-|BF-|KB-|'TS-|\"TS-|\`TS-|BAG-|Z-0|\bRack\b|rack" src` and go through every hit: code, help text, comments. Allowed afterwards: `isOldCode`, `KID-` (until 0065), `CT-` (old cartons), comments that name the 0063 change.
- [x] **Step 2:** `KIT_BIN_CODES` (`src/lib/kit.ts:195`, unused) is deleted.

## Task 15: Whole checks

- [x] **Step 1:** `npx tsc --noEmit` → no output.
- [x] **Step 2:** `npx eslint --max-warnings=0` on every touched path → clean.
- [x] **Step 3:** `npx next build --webpack` → "Compiled successfully".
- [x] **Step 4:** LF check on every touched file with Python.

## Task 16: Production (the user)

- [x] **Step 1:** the user runs the Task 1 dry run, sends the result; then the clear.
- [x] **Step 2:** the user applies `0063_short_codes.sql` in the SQL editor, then runs `supabase/tests/0063_short_codes_test.sql`. Expected: `TEST REPORT: 0 failed`.
- [x] **Step 3:** commit (ask, `git fetch` first) and push (ask again) right after Step 2.

## Task 17: Browser checks, read only (localhost:3000, after 0063 is on production)

- [x] **Step 1:** Inventory → Storage: the 7 locations, zone row picker, BIB files with FA-/FE- codes and Box column, BIB boxes empty state. No Save, no Add.
- [x] **Step 2:** Labels: each kind previews with the code big (T-XS-1 sample, FA-1, BIB-1, TSHIRT, ZA-1, A-1, A-0, T-XS). No Print.
- [x] **Step 3:** `/v?as=inbound` Put away: scan field wording; typing `SB-000178` says old label; typing `FA-1` then `TSHIRT` is refused with the BIB box message (refusals change nothing).
- [x] **Step 4:** `/v?as=desk` header colour; `/v?as=picker` idle; floor board desk dots.
- [x] **Step 5:** each practice run (`/v` practice, admin preview) through its first screens: new codes shown.

## Task 18: Commit and push

- [x] **Step 1:** `git fetch`; show `git status`; ask the user to commit: code, 0063 + test, this plan, the design doc. Never `.env.local`, `.mcp.json`, `.taste-skill/`, `shots/`, `.playwright-mcp/`, `AGENTS.md`, `CLAUDE.md`.
- [x] **Step 2:** ask again, then push; check the Vercel deploy is READY; tick Task 16 Step 3 and this task.

---

## Progress

| Date | Tasks | Notes |
|---|---|---|
| 2026-12-14 | 1 | Cleanup files written to the handoff folder (`cleanup_2026_12_15_1_dryrun.sql`, `cleanup_2026_12_15_2_clear.sql`), checked on PGlite with a fixture (every count 1 → 0), LF. Not run yet: the user runs them (Task 16). |
| 2026-12-14 | 2–6 | 0063 + its test: `TEST REPORT: 0 failed` (73 checks) on PGlite. Deviations from the choices: desk names are 1 to 3 letters minus the names that look like another label (`kit_desk_name_bad`: BG WB NK BC KIT SH BIB CB MF T, ZA–ZZ, FA–FZ) instead of one letter, so the older tests' TY/TB/TH desks keep working; the 4-input `kit_zone_create` is kept as a wrapper that adds to row A (instead of dropped); desk colour D is orange and others grey (Dock has no purple tint). |
| 2026-12-14 | 4 (Step 6) | Older tests with and without 0063 on PGlite. Same result: 0031–0033, 0035–0036, 0039–0043, 0045, 0052–0053, 0056, 0058–0061. More failures with 0063, all by design (they assert the old codes or old location names): 0030 (18 → 20), 0037 (2 → 29), 0038 (3 → 10), 0044 (0 → 1, TS-XXXL), 0046 (2 → 39), 0047 (0 → 51, KB-/MF-/Z-/BF-), 0048 and 0049 (stop at a put-away to a "Rack" location name), 0050 (0 → 28, SB-), 0051 (14 → 49), 0054 (0 → 3, BF-3/BF-7 → FE-1/F7-), 0055 (0 → 9, TP1 → TP-1 and the new desk-name message), 0057 (0 → 15, floor stock TS-L → T-L), 0062 (0 → 9, BF-3… → FE-…). Checked by hand: the spare-file drop guard still refuses while a file row exists (a file in a BIB box counts). |
| 2026-12-14 | 7–15 | `src/lib/codes.ts`; Inventory data + API; labels; scans on Inbound, Restock, Corporate, Handover; desk (`isHandoverCode`, `isStockCode`, A-0 wording, `DeskTag` "Desk A · Red" shared with the picker's drop step), picker BIB path (`PickerBin.path`, "BIB → BIB-2 → FC-3"), floor board and Desks tab colour dots; Storage tab (location codes + Rename modal, zone Row select, BIB files with Race/Box/Location, BIB boxes card); practice runs (codes and coach lines; the printed PRACTICE- codes unchanged); sweep (KIT_BIN_CODES deleted). `npx tsc --noEmit` clean, eslint clean on every touched file, `npx next build --webpack` compiled successfully, all touched files LF. |
| 2026-12-15 | 16 (Steps 1–2) | The user ran the dry run, the clear, 0063 and its test on production: all passed. Read-only check from here: 7 locations, pigeonholes A-1…, floor stock T-M / A-0 / PACK, no stock boxes, kit_bib_boxes empty. |
| 2026-12-15 | 16 (Step 3), 18 | Committed and pushed as cf763eb at the user's "commit and push"; Vercel production deploy READY. |
| 2026-12-15 | 17 | Read-only checks on localhost against production: Storage (7 locations with Rename, zone help ZA-1/ZB-1, 60 BIB files FA-/FB-… with Box and Location columns, BIB boxes empty state); Labels test print (T-M-1, WB-3, BC-1, KIT-4, TSHIRT, ZA-1, FE-1, FM-1, BIB-12, T-XXXL, CB-12, MF-12, A-0, A-12); /v Inbound put away: SB-000178 = old label, FA-1 then TSHIRT = "FA-1 goes into a BIB box"; /v desk: Desk A · Red chip, A-0 stack; floor board desk dots + colour names, A-0/B-0/C-0; practice runs: desk (B-4 → B-0 → pass), restock (fetch T-M-4 from TSHIRT), inbound (T-M-1..3); picker practice stopped before its ring (it sends a real push). Nothing saved. |
