# Inventory (Part 1 of 4): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stock can come in on 16 Dec. Inbound makes labelled stock boxes, puts them away on racks and shelves, moves
them and corrects their counts. An admin sets up items and lot sizes, learns the T-shirt codes, makes locations,
zones and BIB folder labels. A print station laptop prints every label on the A6 printer as soon as a phone sends it.

**Architecture:** One migration, 0046. It adds the roles `inbound` and `print`, eight service-role tables and the
functions that change them (each answers `{ok, message, …}` like every kit function). It also adds the BIB folder
size to `kit_stock_settings`, and `kit_bib_bin` reads it. A new API route, `/api/admin/kit/inventory`, serves the
inbound screen, the print station and the new admin cards. Two new volunteer screens (Inbound, Print station) live in
the volunteer app. Stock & desks gets the setup cards. The Labels page becomes a list of label kinds, with A4 sheets
and A6 labels.

**Tech Stack:** Supabase Postgres (plpgsql, service-role RPCs), Next.js 16 App Router (client components), zod,
`qrcode`.

**Spec:** [docs/inventory-and-corporate-orders-design.md](inventory-and-corporate-orders-design.md), sections 1, 2,
11, 12 and 14, and decisions 6, 11, 13, 15, 17, 18, 21, 24–29.

**How this plan is written:** Part 1 is about five times the size of 0045, so the plan doesn't paste every line.
It gives every table in full and every function's inputs, rules and exact messages. The test checks those rules. It
also covers each screen's steps and wording. The code is written task by task against this contract.

---

## Ground rules (read first)

- Windows; Git Bash and PowerShell. Files are LF (`core.autocrlf` is true; git keeps them LF in the index).
- Migrations 0001–0045 are applied to production and frozen: never edit them. This plan adds 0046. Applied tests are
  frozen too: never edit `supabase/tests/0030`–`0045`. The 0041 test is unrunnable (known).
- The user applies migrations **by hand** in the TGCG Supabase SQL editor. The Supabase MCP points at another project:
  never use it.
- SQL dry runs use PGlite (no Docker):
  ```bash
  cd C:/Users/USER/AppData/Local/Temp/claude/fd0cb19bf8bf7793/b0ca13ce-da3f-45cc-b711-3be9ab6d1bfa/scratchpad/pgl
  node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "<test file>" ...
  ```
  `run2.mjs` applies every migration in the folder, then each extra file, printing `== <file> ok` or the error. A test
  script reports by raising an error that starts `TEST REPORT: <n> failed`.
- Next.js 16: read the relevant guide in `node_modules/next/dist/docs/` before writing a route handler or page.
- No runner names or mobiles anywhere in this part. Labels carry codes, items, sizes, BIB ranges and location names
  only. Inbound and print volunteers see no registrations.
- Plain wording ("1 box", "3 boxes"); no `window.confirm` in the new screens.
- Commit and push only on the user's go-ahead (Task 13).

## Choices this plan makes (not spelled out in the spec)

| | Choice | Why |
|---|---|---|
| A | A stock box is put away when it has a location. The statuses stay the spec's three: `stock`, `whole`, `empty`. | "Only counts as stock once put away" needs no fourth status. Pickers (Part 2) take only `stock` boxes that have a location. |
| B | Put away and move are one scan pair on one tab: box, then location. The answer says "put away at …" or "moved from … to …". | Same two scans; one tab fewer to get wrong. |
| C | Old labels go in the part that retires them. Part 1 removes only the per-runner expo bag labels (unused since the on-demand expo, 0030). Group-box labels go in Part 2; size-bin and carton labels go in Part 4. | The expo still scans size bins and cartons until Part 4 ships. |
| D | The BIB folder size can't change once a folder is put away, or while an expo order is open. | A picker's BIB line stores its folder code; a new size would change the codes under it. |
| E | `kit_bib_bin` caps the last folder of a prefix at its top number: `BF-42901-42999`, not today's `BF-42901-42100`. | Today's code overflows the padding (`lpad('1000', 3)` = `100`). Only the 901–999 folder of a 2-digit prefix changes, and no expo order is open now. |
| F | The folder list is worked out in SQL (`kit_bib_folder_list`, from `kit_bib_bin`). The TypeScript copy `bibBinCode` is deleted. | One rule in one place; the folder size now lives in the database. |
| G | The station claims a job (`printing`) before printing it. A job still `printing` after 60 seconds goes back to `waiting`. | A laptop that reloads mid-print prints the label again instead of losing it. A second copy is harmless; a missing one stops the picker. |
| H | T-shirt codes are stored trimmed and upper-cased. A plain number or one of our own label codes is refused. | Some scanners change case. A number is a BIB barcode. |
| I | Only an admin learns T-shirt codes, in Stock & desks. | The spec's refusal says "learn it in Stock & desks". |
| J | Locations and zones can't be renamed or deleted in Part 1. | Not in the spec; not needed by 16 Dec. A wrong one is simply not used. |
| K | `kit` is in the items list (lot sizes) now, but inbound can't create kit boxes. | Kit boxes come from **Make kits** (Part 4). |
| L | The print job kinds include `order_box` and `manifest` already. `kit_print_send` refuses them until 0047. | 0047 replaces the function; the table's check needs no change then. |

## File map

| File | Status | Responsibility |
|---|---|---|
| `supabase/tests/0046_inventory_test.sql` | create | Checks every rule below, then rolls back by raising the report |
| `supabase/migrations/0046_inventory.sql` | create | Roles, tables, folder size, functions, rights |
| `src/lib/inventory-shared.ts` | create | Client-safe: items, names, sizes, label and print types |
| `src/lib/inventory.ts` | create | Server loaders: items, codes, locations, zones, folders, stock, stations, jobs, label data |
| `src/app/api/admin/kit/inventory/route.ts` | create | Every Part 1 action, with role checks |
| `src/app/(app)/admin/(protected)/kit/inventory-client.ts` | create | `postInventory`, the remembered print station, job status polling |
| `src/app/(app)/admin/(protected)/kit/labels/A6Label.tsx` | create | One A6 label, inline styles (prints the same on the Labels page and the station) |
| `src/app/(app)/admin/(protected)/kit/print/PrintStation.tsx` | create | The laptop page: name, poll, print, mark printed |
| `src/app/(app)/admin/(protected)/kit/print/PrintPicker.tsx` | create | Phone side: choose the station, show each job's state |
| `src/app/(app)/admin/(protected)/kit/inbound/InboundStation.tsx` | create | Create, Put away or move, Correct, Stock |
| `src/app/(app)/admin/(protected)/kit/stock/InventoryAdmin.tsx` | create | Items, T-shirt codes, Locations, Zones, BIB folders, Stock boxes cards |
| `src/app/(app)/admin/(protected)/kit/stock/page.tsx` | modify | Loads and shows the new cards |
| `src/app/(app)/admin/(protected)/kit/stock/StockAdmin.tsx` | modify | The BIB-file link moves to the new folder labels |
| `src/app/(app)/admin/(protected)/kit/labels/page.tsx` | modify | Label kinds list; new kinds; A4 / A6; expo bag labels removed |
| `src/app/(app)/admin/(protected)/kit/page.tsx` | modify | Label links |
| `src/lib/expo.ts` | modify | `loadBibFileLabels` and `bibBinCode` removed (replaced by `loadBibFolders`) |
| `src/lib/admin-auth.ts` | modify | Roles `inbound` and `print` |
| `src/app/api/admin/volunteers/route.ts` | modify | Accepts the two roles |
| `src/app/(app)/admin/(protected)/assets/VolunteersCard.tsx` | modify | Role options, labels and tones |
| `src/app/(app)/v/VolunteerApp.tsx` | modify | Titles, hints and screens for the two roles |

---

## The data (0046)

Every table: RLS on, no policies (service role only). Every function: execute revoked from `public, anon,
authenticated`, granted to `service_role`. Safe to re-run (`if not exists`, `create or replace`).

```sql
-- Roles
alter table admin_allowlist drop constraint if exists admin_allowlist_role_check;
alter table admin_allowlist add constraint admin_allowlist_role_check
  check (role in ('admin', 'desk', 'picker', 'handover', 'restock', 'inbound', 'print'));

-- BIB folder size (spec 2): default 100 keeps today's codes.
alter table kit_stock_settings
  add column if not exists bib_folder_size int not null default 100 check (bib_folder_size between 10 and 1000);

create table if not exists kit_inv_items (
  event_id uuid not null references events (id) on delete cascade,
  item text not null check (item in ('tshirt', 'bib', 'bag', 'bottle', 'napkin', 'clip', 'kit')),
  lot_sizes int[] not null default '{}',                 -- presets offered at inbound, e.g. {50,100}
  weigh boolean not null default false,
  unit_g numeric(10, 3) check (unit_g > 0),             -- one item's weight, e.g. a clip set 12.5
  tolerance_pct numeric(5, 2) not null default 2 check (tolerance_pct between 0 and 50),
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (event_id, item),
  check (not weigh or unit_g is not null),
  check (not weigh or item not in ('tshirt', 'bib'))
);

create table if not exists kit_tshirt_codes (
  event_id uuid not null references events (id) on delete cascade,
  code text not null,                                   -- upper(trim(scan))
  size text not null check (size in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL')),
  learned_by text,
  learned_at timestamptz not null default now(),
  primary key (event_id, code),
  unique (event_id, size)                               -- decision 25: one code per size
);

create sequence if not exists kit_location_seq;
create table if not exists kit_locations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  code text not null unique,                            -- LOC-0001
  name text not null check (length(name) between 1 and 60),
  created_by text,
  created_at timestamptz not null default now()
);
create unique index if not exists kit_locations_name_idx on kit_locations (event_id, lower(name));

create sequence if not exists kit_stock_box_seq;
create table if not exists kit_stock_boxes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  code text not null unique,                            -- SB-000123
  item text not null check (item in ('tshirt', 'bag', 'bottle', 'napkin', 'clip', 'kit')),
  size text check (size in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL')),
  qty_in int not null check (qty_in between 1 and 10000),
  qty_left int not null check (qty_left between 0 and 100000),
  location_id uuid references kit_locations (id),       -- null = not put away yet
  status text not null default 'stock' check (status in ('stock', 'whole', 'empty')),
  created_by text,
  created_at timestamptz not null default now(),
  put_away_by text,
  put_away_at timestamptz,
  check ((item = 'tshirt') = (size is not null))
);
create index if not exists kit_stock_boxes_item_idx on kit_stock_boxes (event_id, item, size, status);

create table if not exists kit_bib_folders (
  event_id uuid not null references events (id) on delete cascade,
  code text not null,                                   -- BF-21001-21100 (a row only once put away)
  location_id uuid not null references kit_locations (id),
  put_away_by text,
  put_away_at timestamptz not null default now(),
  primary key (event_id, code)
);

create table if not exists kit_zones (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  code text not null,                                   -- Z-01
  size_tag text not null check (size_tag in ('large', 'medium', 'small')),
  order_id uuid references kit_orders (id),             -- Part 2: the order holding it
  created_by text,
  created_at timestamptz not null default now(),
  unique (event_id, code)
);

create table if not exists kit_print_stations (
  event_id uuid not null references events (id) on delete cascade,
  name text not null check (name ~ '^[A-Z0-9]{1,6}$'),  -- P1
  last_seen_at timestamptz not null default now(),
  last_seen_by text,
  primary key (event_id, name)
);

create table if not exists kit_print_jobs (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  station text not null,
  kind text not null check (kind in ('stock_box', 'location', 'zone', 'bib_folder', 'order_box', 'manifest')),
  ref text not null,                                    -- the code; the station draws the label from it
  status text not null default 'waiting' check (status in ('waiting', 'printing', 'printed')),
  sent_by text,
  sent_at timestamptz not null default now(),
  taken_at timestamptz,
  printed_at timestamptz
);
create index if not exists kit_print_jobs_queue_idx on kit_print_jobs (event_id, station, status, sent_at);
```

Logging: every change writes a `kit_log` row (`box_code` = the code, `actor` = the email), as the kit functions do
today. Actions: `inv-item`, `tshirt-code`, `location`, `zone`, `stock-create`, `put-away`, `move`, `stock-correct`,
`folder-size`. Print jobs are not logged (the jobs table is the log).

## The functions (0046)

Item names in messages (`kit_inv_item_name`): T-shirt, BIB, Bag, Bottle, Napkin, Bib clip set, Kit. Codes are
`upper(trim(…))` before every lookup. Every lookup is by code **and** event.

### Helpers

| Function | Does |
|---|---|
| `kit_inv_item_name(p_item text) → text` | The names above |
| `kit_bib_folder_size(p_event_id uuid) → int` | `kit_stock_settings.bib_folder_size`, 100 when the event has no row |
| `kit_bib_folder_code(p_prefix text, p_bib text, p_size int) → text` | The folder rule on its own (testable): `BF-<prefix><from>-<prefix><to>`, from = `file × size + 1`, to = `least((file + 1) × size, 10^digits − 1)`, digits = `5 − length(prefix)` (choice E) |
| `kit_bib_bin(p_reg uuid) → text` | Replaces 0038's: same rules (7xxxx by its own number, `BF-MISC` for no BIB / SUPERHERO / no prefix / not a number), then `kit_bib_folder_code(prefix, bib, kit_bib_folder_size(event))` |
| `kit_bib_folder_list(p_event_id uuid) → table (code, bibs, expo, corporate, categories text[])` | One row per folder holding a paid runner's BIB (not SUPERHERO), with how many are expo and corporate |

### Admin setup

**`kit_inv_item_save(p_event_id, p_item, p_lot_sizes int[], p_weigh, p_unit_g numeric, p_tolerance_pct numeric, p_admin)`**

| Case | Answer |
|---|---|
| unknown item | `Unknown item` |
| a lot size outside 1–10000, or more than 6 | `Lot sizes are 1 to 10000, at most 6 of them` |
| weigh on a T-shirt or BIB | `T-shirts and BIBs carry a code: they are scanned, not weighed` |
| weigh with no unit weight > 0 | `Type the weight of one <name> in grams` |
| tolerance outside 0–50 | `The tolerance must be between 0% and 50%` |
| saved (lots de-duplicated and sorted) | ok, `Saved: <name>` |

**`kit_tshirt_code_learn(p_event_id, p_size, p_code, p_admin)`**

| Case | Answer |
|---|---|
| unknown size | `Unknown size` |
| empty, or longer than 200 | `Scan the QR on the T-shirt` |
| digits only | `That is a number, like a BIB barcode: scan the QR on the T-shirt` |
| starts with one of our prefixes (`SB- LOC- BF- Z- KB- MF- TS- BAG- CT- O-`) | `That is one of our labels: scan the QR on the T-shirt` |
| the code is another size's | `This code is already size <size>` |
| the same code, same size | ok, `Already learned: size <size>` |
| the size had another code | ok, `Size <size>: code replaced` (the old row is deleted) |
| new | ok, `Size <size> learned` |

**`kit_location_create(p_event_id, p_names text[], p_admin)`**: names trimmed, empty ones dropped.

| Case | Answer |
|---|---|
| none left, or more than 100 | `Type 1 to 100 location names, one per line` |
| a name longer than 60 | `Location names are at most 60 characters` |
| a name twice in the list, or already a location (any case) | `<name> already exists` |
| made | ok, `codes` (`LOC-0001`, …), `3 locations added` / `1 location added` |

**`kit_zone_create(p_event_id, p_count int, p_size_tag text, p_admin)`**

| Case | Answer |
|---|---|
| count outside 1–50 | `Add 1 to 50 zones at a time` |
| unknown size tag | `Size is large, medium or small` |
| made: numbered on from the event's highest zone, two digits (`Z-01` … `Z-99`, then `Z-100`) | ok, `codes`, `4 zones added` |

**`kit_bib_folder_size_save(p_event_id, p_size int, p_admin)`**

| Case | Answer |
|---|---|
| outside 10–1000 | `The folder size must be between 10 and 1000` |
| same as now | ok, `The folder size is already <n>` |
| a folder of the event is put away | `BIB folders are already put away at size <n>: the size can't change now` |
| an expo order is `picking` or `ready` | `Expo orders are open: change the folder size when none is` |
| saved (the settings row is made with today's other values if missing) | ok, `BIB folders now hold <n> numbers: print the new folder labels` |

### Inbound

**`kit_stock_box_create(p_event_id, p_item, p_size, p_lot int, p_count int, p_admin)`**

| Case | Answer |
|---|---|
| `bib` | `BIBs stay in their folders: no stock boxes` |
| `kit` | `Kit boxes are made with Make kits` |
| unknown item | `Unknown item` |
| T-shirt with no or unknown size | `Pick the T-shirt size` |
| a size on another item | the size is ignored (stored null) |
| lot outside 1–10000 | `A box holds 1 to 10000` |
| count outside 1–200 | `Make 1 to 200 boxes at a time` |
| made: `qty_in = qty_left = lot`, no location, `stock` | ok, `codes`, `10 boxes of 50 × T-shirt M made` / `1 box of 20 × Bottle made` |

**`kit_stock_place(p_event_id, p_box text, p_location text, p_actor)`**: put away or move (choice B).

| Case | Answer |
|---|---|
| the location scan isn't `LOC-…` | `Scan a location label (LOC-…) after the box` |
| unknown location | `Unknown location <code>` |
| **SB-:** unknown | `Unknown stock box <code>` |
| `whole` | `<code> went out whole in an order: it isn't stock any more` |
| `empty` | `<code> is empty: it can't be put away` |
| already there | ok, `result 'same'`, `<code> is already at <name>` |
| no location yet | ok, `result 'put_away'`, `<code> put away at <name>`; sets `put_away_at`, `put_away_by` |
| elsewhere | ok, `result 'moved'`, `<code> moved from <old> to <name>` |
| **BF-:** not a folder of `kit_bib_folder_list` | `<code> is not a BIB folder of this event (folders of <n>)` |
| new / same / elsewhere | as above, with `BIB folder <code>`; upserts `kit_bib_folders` |
| anything else | `Scan a stock box (SB-…) or BIB folder (BF-…) label` |

SB answers also carry `item`, `size`, `qtyLeft`, so the screen can show what the box holds.

**`kit_stock_box_correct(p_event_id, p_box text, p_count int, p_reason text, p_actor)`**

| Case | Answer |
|---|---|
| reason under 3 characters | `A reason is required` |
| count outside 0–100000 | `Type the counted number` |
| unknown box | `Unknown stock box <code>` |
| `whole` | `<code> went out whole in an order: correct the order box instead` |
| same count | ok, `<code> already holds <n>` |
| corrected: status `empty` at 0, `stock` above 0 | ok, `<code>: <old> → <new>`; log detail `<old> → <new> · <reason>` |

### Print station

**`kit_print_send(p_event_id, p_station text, p_kind text, p_refs text[], p_actor)`**

| Case | Answer |
|---|---|
| station never seen | `Print station <name> isn't set up: open the print station page on the laptop first` |
| `order_box` / `manifest` (choice L) | `This label kind comes with corporate packing` |
| unknown kind | `Unknown label kind` |
| refs empty or more than 200 | `Send 1 to 200 labels at a time` |
| a ref that isn't this event's (stock box, location, zone; a folder not in the list) | `Unknown <kind word> <code>` |
| queued | ok, `jobs` [{id, ref}], `Sent 3 labels to P1` |

**`kit_print_take(p_event_id, p_station text, p_actor)`**: the station's poll, every 2 seconds.

1. Upserts `kit_print_stations` (`last_seen_at = now()`, `last_seen_by`). A name not matching `^[A-Z0-9]{1,6}$`
   answers `Station names are 1 to 6 letters or digits`.
2. Puts back to `waiting` any of this station's jobs `printing` for over 60 seconds (choice G).
3. Claims the oldest `waiting` job (`for update skip locked`): `printing`, `taken_at = now()`.
4. Answers ok with `job` {id, kind, ref}, or `job` null.

**`kit_print_done(p_job uuid, p_station text)`**: `printing` → `printed`, `printed_at`. Another station's job, or a
job not `printing`: `This job isn't being printed here` (the station just carries on).

---

### Task 1: The failing test

**Files:**
- Create: `supabase/tests/0046_inventory_test.sql`

- [ ] **Step 1: Write the test script**, in the pattern of the 0045 test: `pg_temp.chk`, the live event (the
  event with the most race categories), every change inside one `do` block, then
  `raise exception 'TEST REPORT: % failed%', fails, out`. Test rows use names starting `Test 0046`.

  It checks:
  1. **Roles:** an `admin_allowlist` row with role `inbound`, and one with `print`, can be inserted; `porter` is
     refused by the check.
  2. **Folder code:** `kit_bib_folder_code('42', '42137', 100)` = `BF-42101-42200`; `('42', '42950', 100)` =
     `BF-42901-42999`; `('42', '42137', 200)` = `BF-42001-42200`; `('5', '50001', 100)` = `BF-50001-50100`.
     `kit_bib_folder_size` of an event with no settings row is 100.
  3. **Items:** each refusal in the table; a save of `clip` with lots `{20, 10, 20}`, weigh, 12.5 g, 2% stores
     `{10, 20}`; saving again updates the same row.
  4. **T-shirt codes:** `42137` refused as a number; `SB-000001` refused as our label; learn `test0046-m` for M
     (stored `TEST0046-M`); the same again says "Already learned"; the same code for L refused naming M; a new code
     for M replaces the old (one row for M).
  5. **Locations:** two names made, codes `LOC-` + 4 digits, the message says 2; a name already made, in another
     case, refused; the same name twice in one list refused; 101 names refused.
  6. **Zones:** 3 small zones made with consecutive codes after the event's highest; 0 and 51 refused; `huge`
     refused.
  7. **Stock boxes:** `bib`, `kit`, T-shirt with no size, lot 0 and count 201 refused; 3 boxes of 50 × M made, each
     `SB-` + 6 digits, `qty_in = qty_left = 50`, no location, `stock`; a bottle box sent with a size stores null.
  8. **Put away / move:** a location scanned first (the box arg is `LOC-…`) refused; an unknown location refused;
     put away (result, message, location and `put_away_at` set); the same again says "already at"; moved (result,
     message, new location, `put_away_at` unchanged); a `whole` box and an `empty` box refused (status set directly).
  9. **BIB folders:** a paid test runner (gets a BIB from the trigger); its `kit_bib_bin` folder is put away and then
     moved; `BF-00001-00002` refused naming the folder size.
  10. **Correct:** a short reason refused; a `whole` box refused; 50 → 48 (message, `qty_left`, log detail); 48 → 0
      makes it `empty`; 0 → 5 makes it `stock`; the same count says "already holds".
  11. **Folder size:** with the test folder put away, refused. With it deleted: if an expo order is open in the live
      event, the open-orders refusal; otherwise saved as 200, and the test runner's `kit_bib_bin` now has a 200-number
      folder.
  12. **Print:** sending to a station never seen refused; `kit_print_take` for `T46` answers `job` null and makes the
      station; `t 46` refused as a name; 2 stock box labels sent; take → the first (`printing`); take → the second;
      done with another station refused; done → `printed`; a job `printing` for 61 seconds (taken_at moved back) is
      taken again; an unknown stock box ref refused; `order_box` refused.
  13. **Rights:** every new function is not executable by `anon` or `authenticated`, and is by `service_role`
      (`has_function_privilege`).

  Expected output once the migration exists: an error that starts with `TEST REPORT: 0 failed`.

- [ ] **Step 2: Run it before the migration exists, to see it fail**

```bash
cd C:/Users/USER/AppData/Local/Temp/claude/fd0cb19bf8bf7793/b0ca13ce-da3f-45cc-b711-3be9ab6d1bfa/scratchpad/pgl
node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "e:/GitHub/Cloned Repo/TGCG/supabase/tests/0046_inventory_test.sql"
```

Expected: an error such as `function kit_bib_folder_code(unknown, unknown, integer) does not exist`.

### Task 2: Migration 0046

**Files:**
- Create: `supabase/migrations/0046_inventory.sql`

- [ ] **Step 1: Write the migration**: the header comment (what changes, choices D, E and G, "Safe to re-run.
  Service role only."), `begin;`, the data section above, the helpers, the functions, RLS on for the 8 tables, the
  revoke/grant loop over every new function signature (plus `kit_bib_bin(uuid)` again), `commit;`.
- [ ] **Step 2: Run the 0046 test on PGlite.** Expected: `TEST REPORT: 0 failed`. Fix the migration (not the test)
  until it is, unless the test is wrong against this plan.
- [ ] **Step 3: Run the earlier kit tests** that still run: 0030, 0035, 0037, 0038, 0040, 0042–0045. Expected: the same
  results as before 0046 (0042 says `1 failed`, as known since 0043). `kit_bib_bin` changed: 0030's and 0038's
  folder checks must still pass.
- [ ] **Step 4: Run the migration twice** (append it as an extra file) to prove it re-runs.

### Task 3: Shared types and server loaders

**Files:**
- Create: `src/lib/inventory-shared.ts`, `src/lib/inventory.ts`
- Modify: `src/lib/expo.ts`

- [ ] **Step 1: `inventory-shared.ts`** (no `server-only`; screens import it):
  `INV_ITEMS = ["tshirt", "bib", "bag", "bottle", "napkin", "clip", "kit"]`, `StockItem` (the six without `bib`),
  `CREATE_ITEMS` (`tshirt, bag, bottle, napkin, clip`), `ITEM_NAME` (same names as `kit_inv_item_name`),
  `SIZES` (re-export of `TSHIRT_SIZES_ORDER`), `PrintKind`, `PrintJobState` (`waiting | printing | printed`),
  `LabelData` `{ code, kind, title, subtitle?, lines: string[], qr: string }`.
- [ ] **Step 2: `inventory.ts`** (`server-only`), all through the service client:
  - `loadInvItems(eventId)`: every item, with defaults (no lots, no weigh, 2%) for one with no row.
  - `loadTshirtCodes(eventId)`: size → code, learned by, when; in size order.
  - `loadLocations(eventId)`: code, name, how many stock boxes and folders are there.
  - `loadZones(eventId)`: code, size tag, order code (none yet).
  - `loadBibFolders(eventId)`: `kit_bib_folder_list` + `kit_bib_folders` + location names; the category label
    worked out as `loadBibFileLabels` does today (the words the categories share); `BF-MISC` last.
  - `loadStockSummary(eventId)`: per item and size: boxes and items in store (put away, `stock`), boxes and items
    waiting to be put away, boxes `whole`, boxes `empty`.
  - `loadStockBox(eventId, code)`: one box with its location name (the Correct tab).
  - `loadPrintStations(eventId)`: name, last seen, `online` = seen in the last 10 seconds.
  - `loadPrintJobs(eventId, ids)`: id, ref, status, sent_at (the phone's status line).
  - `labelFor(eventId, kind, ref) → LabelData | null`: stock box (`SB-000123`, "50 × T-shirt M", "Stock box"),
    location (`LOC-0001`, its name, "Location"), zone (`Z-03`, "Zone", "Large"), BIB folder ("BIB 21001–21100", the
    category, "BIB folder"). QR from `qrcode` at 600 px (sharp at 4 inches). No runner data.
- [ ] **Step 3: `expo.ts`**: delete `bibBinCode` and `loadBibFileLabels` and their types (only the Labels page used
  them; Task 9 moves it to `loadBibFolders`). Check with `grep -rn "bibBinCode\|loadBibFileLabels" src`.

### Task 4: Roles

**Files:**
- Modify: `src/lib/admin-auth.ts`, `src/app/api/admin/volunteers/route.ts`,
  `src/app/(app)/admin/(protected)/assets/VolunteersCard.tsx`, `src/app/(app)/v/VolunteerApp.tsx`

- [ ] **Step 1:** `AdminRole` and `VOLUNTEER_ROLES` gain `inbound` and `print`. The allowlist cache key stays (no
  field is added).
- [ ] **Step 2:** the volunteers route's `role` enum gains both. Nothing else there changes (desk and items stay
  desk/picker only).
- [ ] **Step 3:** `VolunteersCard`: options `Inbound (stock boxes, put away)` and `Print station (laptop)`; labels
  `Inbound`, `Print`; tones. The "who sees what" note gains: "inbound sees stock boxes and locations; print station
  only prints labels".
- [ ] **Step 4:** `VolunteerApp`: `ROLE_TITLE` `inbound: "Inbound"`, `print: "Print station"`. Hints:
  inbound "Make stock box labels, put each box away (box, then location), and correct a count." print "Leave this
  page open: labels print as phones send them." Render `InboundStation` and `PrintStation`. The print view uses the
  wide layout (`max-w-5xl`) and has no special-tasks panel.

### Task 5: The API

**Files:**
- Create: `src/app/api/admin/kit/inventory/route.ts`

- [ ] **Step 1:** same shape as `/api/admin/kit/expo`: `runtime = "nodejs"`, `getAdminSession`, a zod
  discriminated union on `action`, an `allowed(role, action)` table, business refusals as 200 `{ok:false, message}`,
  server errors as 500 "Server error: try again". The actor is always the session email, never the body.

| Action | Roles | Does |
|---|---|---|
| `inv-setup` | admin | items, codes, locations, zones, folders, folder size, stock summary (the Stock & desks cards refresh with it) |
| `item-save` | admin | `kit_inv_item_save` |
| `tshirt-learn` | admin | `kit_tshirt_code_learn` (code up to 200) |
| `locations-add` | admin | `kit_location_create` |
| `zones-add` | admin | `kit_zone_create` |
| `folder-size` | admin | `kit_bib_folder_size_save` |
| `inbound-board` | admin, inbound | items (names, lot presets), locations, stock summary |
| `stock-create` | admin, inbound | `kit_stock_box_create`, then `kit_print_send` of the new codes to `station` when one is given |
| `stock-place` | admin, inbound | `kit_stock_place` |
| `stock-lookup` | admin, inbound | `loadStockBox` |
| `stock-correct` | admin, inbound | `kit_stock_box_correct` |
| `print-stations` | admin, inbound, picker | `loadPrintStations` (pickers need it in Part 2) |
| `print-send` | admin, inbound | `kit_print_send` (reprint; send locations / zones / folders from the admin cards) |
| `print-status` | admin, inbound, picker | `loadPrintJobs` for up to 200 ids |
| `print-take` | admin, print | `kit_print_take`, then `labelFor` of the job (a job whose label can't be drawn is marked printed and skipped, with a console error) |
| `print-done` | admin, print | `kit_print_done` |

### Task 6: Client helpers and the A6 label

**Files:**
- Create: `src/app/(app)/admin/(protected)/kit/inventory-client.ts`,
  `src/app/(app)/admin/(protected)/kit/labels/A6Label.tsx`

- [ ] **Step 1: `inventory-client.ts`**: `postInventory` (same rules as `postExpo`: never throws; 401/403 messages);
  `usePrintStation()` keeps the chosen station in `localStorage` (`tgcg-print-station`);
  `usePrintJobs()` holds the jobs sent from this phone and polls `print-status` every 2 seconds while any is not
  printed. A job's line reads `Printing…` (waiting or printing), `Printed`, or after 30 seconds still waiting,
  `Print station not answering: check the laptop`.
- [ ] **Step 2: `A6Label.tsx`**: one 4 × 6 inch portrait label, **inline styles only** (the station prints it inside
  an iframe with no Tailwind). Top: the title, large (company or item; up to 2 lines, then cut). Middle: the QR,
  about 3.2 inches. Under it: the code in monospace, large. Bottom: the lines. Black on white; no colour.

### Task 7: Print station (laptop)

**Files:**
- Create: `src/app/(app)/admin/(protected)/kit/print/PrintStation.tsx`

- [ ] **Step 1: Name.** First open: "Name this print station" (letters and digits, up to 6, default `P1`), kept in
  `localStorage` (`tgcg-print-name`). A **Change name** button in the corner.
- [ ] **Step 2: Poll.** `print-take` every 2 seconds (`usePoll`, which pauses in a background tab: the page says
  "Keep this tab in front"). One job at a time: render its `A6Label` into a hidden iframe whose document has
  `@page { size: 4in 6in; margin: 0 }`, wait for the QR image to load, call `iframe.contentWindow.print()`, then
  `print-done`, then take the next. A failed take shows "Can't reach the server: retrying…".
- [ ] **Step 3: Screen.** Big status ("Ready: waiting for labels" / "Printing SB-000123"), today's count printed,
  the last 10 jobs (code, kind, time), and a **Test print** button that prints a sample label with no job.
- [ ] **Step 4: Setup help** (a collapsible card on the page): make the A6 printer the Windows default with 4 × 6
  paper; then start Chrome from a desktop shortcut whose target is
  `"C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk-printing --user-data-dir=C:\tgcg-print --app=https://www.tgcg.run/v`
  (the separate `--user-data-dir` makes the flag work even when another Chrome window is open). Sign in with the
  print volunteer's login once. Run **Test print**: it must print with no dialog.

### Task 8: Inbound screen (phone)

**Files:**
- Create: `src/app/(app)/admin/(protected)/kit/print/PrintPicker.tsx`,
  `src/app/(app)/admin/(protected)/kit/inbound/InboundStation.tsx`

- [ ] **Step 1: `PrintPicker`**: a compact row "Prints on **P1** · online" with **Change**, which opens a list of
  stations (online first, offline ones greyed with "last seen 14:02"). No station yet: "Pick a print station".
  Below it, the jobs from `usePrintJobs` (the last 5).
- [ ] **Step 2: Tabs** (`SegmentedControl`): **Create**, **Put away**, **Correct**, **Stock**. `PrintPicker` on top.
- [ ] **Step 3: Create.** Item (T-shirt, Bag, Bottle, Napkin, Bib clips); size for T-shirts; lot size as the item's
  presets (buttons) plus a typed number; how many boxes. The button reads "Make 10 boxes of 50". On ok: the banner
  says the function's message plus "Printing on P1", and the jobs show. No station picked: the button is disabled
  with "Pick a print station first".
- [ ] **Step 4: Put away.** One `ScanInput`. First scan: a box (`SB-` / `BF-`): the banner shows what it is
  ("SB-000123 · 50 × T-shirt M · not put away" from `stock-lookup`; a folder shows its range) and the label says
  "Now scan the location". Second scan: `stock-place`. A `LOC-` scanned first: "Scan the box first, then the
  location". **Clear** drops a half-done pair. A done pair buzzes once on ok and twice on a refusal.
- [ ] **Step 5: Correct.** Scan a box; it shows its item, size, `qty_left`, location and status. Type the counted
  number and a reason; **Save count**. **Reprint label** sends the box's label again.
- [ ] **Step 6: Stock.** The stock summary from `inbound-board`: per item and size, items in store, boxes in store,
  and "4 boxes not put away" in orange.

### Task 9: Stock & desks and the Labels page

**Files:**
- Create: `src/app/(app)/admin/(protected)/kit/stock/InventoryAdmin.tsx`
- Modify: `src/app/(app)/admin/(protected)/kit/stock/page.tsx`, `.../stock/StockAdmin.tsx`,
  `.../labels/page.tsx`, `src/app/(app)/admin/(protected)/kit/page.tsx`

- [ ] **Step 1: `InventoryAdmin`** cards, above the existing ones:
  - **Items**: one row per item: lot sizes (comma separated), Weigh (switch; disabled for T-shirt and BIB), unit
    weight (g), tolerance (%); **Save** per row.
  - **T-shirt codes**: per size, the learned code (or "not learned") and when. Pick a size, scan a sample shirt
    (`ScanInput`, so a USB scanner or the camera works).
  - **Locations**: a textarea, one name per line, **Add**; the list (code, name, boxes there); **Print labels**
    sends them to a station, or **A4 sheet** opens the Labels page.
  - **Zones**: how many, size tag, **Add**; the list; print as above.
  - **BIB folders**: folder size (**Save**); every folder with its BIB range, expo and corporate counts, and location
    ("not put away" in orange); print as above. A note: "Reprint after registrations close: a folder appears once a
    paid runner's BIB is in it."
  - **Stock boxes**: the stock summary (as the inbound Stock tab), with a link to `/v?as=inbound`.
  - Sending to a station uses `PrintPicker` (the admin's own remembered station).
- [ ] **Step 2: `stock/page.tsx`**: loads the setup with `Promise.all` and renders `InventoryAdmin`. Subtitle:
  "Items, stock boxes and labels for inbound; desks and expo counts below."
- [ ] **Step 3: `StockAdmin`**: the "Size-box, bag-box and BIB-file labels" link becomes "Size-box and bag-box labels";
  BIB folders now print from their own card.
- [ ] **Step 4: Labels page.** With no `type`: a list of label kinds, each with **A4 sheet** and **A6 labels**:
  Locations, Zones, BIB folders, Stock boxes (the ones not put away), Pigeonholes, Size and bag boxes (until Part 4),
  Cartons (until Part 4), Group boxes (until Part 2). New types: `locations`, `zones`, `folders`, `stockboxes`.
  `format=a6` prints one `A6Label` per page (`@page { size: 4in 6in; margin: 0 }`, a page break after each);
  `format=a4` keeps today's sticker grid. The `bins` type no longer prints BIB files. The `bags` type (per-runner
  expo bag labels) is removed (choice C).
- [ ] **Step 5: Kit page links**: remove "Print bag labels"; "Print bin & box labels" becomes "Labels" (the list).

### Task 10: App checks

- [ ] **Step 1: Types, lint, build**

```bash
cd "e:/GitHub/Cloned Repo/TGCG"
npx tsc --noEmit && npx eslint src --max-warnings=0 && npm run build
```

Expected: no errors. (`npm run build` needs the env vars in `.env.local`, as before.)

### Task 11: Browser checks (local)

Use `localhost`, not `127.0.0.1` (the app doesn't hydrate there). Production data is read only by the app's own API.

- [ ] **Step 1:** before 0046 is applied, the new pages load and show a plain message ("Run migration 0046 first"),
  not a crash. Every loader returns empty on a missing table, as `loadStock` does.
- [x] **Step 2 (after the user applies 0046; Task 12):** as admin: add 2 locations and 2 zones; learn a size code by
  typing; open `/v?as=print` in one tab (named `T1`) and `/v?as=inbound` in another; create 2 test boxes; the print
  tab prints them (to **Save as PDF** without kiosk printing; check the PDF is 4 × 6 with a readable QR); put one
  away; move it; correct it; reprint it. The Labels page A6 and A4 for locations look right.
  Done 5 Dec: LOC-0004/0005, Z-01/02, size M = TEST0046-M, SB-000005/000006, 3 jobs at T1; every label PDF one
  4 × 6 page, QR read back. Fixed: Test print was dropped while a poll was in flight; a segmented control with
  no value (inbound T-shirt size) showed the first segment selected; A4 labels cut long titles (location names,
  BIB ranges) to one line.
- [ ] **Step 3: Clean up** the test boxes, locations and zones made in Step 2 (a small SQL block the user runs; the
  plan's Task 12 lists it).

### Task 12: Production (the user)

- [ ] **Step 1: The user applies 0046** in the TGCG Supabase SQL editor (paste the whole file, Run). Expected:
  `Success. No rows returned`.
- [ ] **Step 2: The user runs the 0046 test** (paste `supabase/tests/0046_inventory_test.sql`, Run). Expected: an
  error starting `TEST REPORT: 0 failed`.
- [ ] **Step 3 (optional):** the 0045 test should still say `0 failed`.
- [ ] **Step 4:** after the browser checks, the clean-up block for any test rows made through the screens (codes
  given at the time).

### Task 13: Commit and push (on the user's go-ahead only)

- [ ] **Step 1: Commit**

```bash
cd "e:/GitHub/Cloned Repo/TGCG"
git add supabase/migrations/0046_inventory.sql supabase/tests/0046_inventory_test.sql \
  docs/inventory-and-corporate-orders-design.md docs/inventory-and-corporate-orders-plan-part1.md \
  src/lib/inventory-shared.ts src/lib/inventory.ts src/lib/expo.ts src/lib/admin-auth.ts \
  src/app/api/admin/kit/inventory/route.ts src/app/api/admin/volunteers/route.ts \
  "src/app/(app)/admin/(protected)/kit" "src/app/(app)/admin/(protected)/assets/VolunteersCard.tsx" \
  "src/app/(app)/v/VolunteerApp.tsx" "src/app/(app)/v/page.tsx" src/components/ds/SegmentedControl.tsx
git status --short   # nothing from .taste-skill/ or shots/
git commit -m "0046: inventory: stock boxes, locations, zones, BIB folders, print station

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 2: Push** (deploys production)

```bash
git fetch
GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never timeout 45 git push origin main
```

- [ ] **Step 3: After the deploy:** on https://www.tgcg.run open Kit → Stock & desks (the new cards load) and the
  Labels page. Then set up the real items, lot sizes, locations, zones and the print station laptop (Task 7 Step 4)
  before 16 Dec.
