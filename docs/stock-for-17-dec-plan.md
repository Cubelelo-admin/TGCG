# Stock for 17 Dec (0050): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On 17 Dec, inbound, corporate packing and kit making run in parallel from the same stock. Any item can be
Retail (for the expo), and the app shows the retail need for each item and size: the expo runners' kits plus 5%
spare. Inbound marks new boxes Retail until that need is met, typed or from a packing list file. An admin moves an
unopened box between Retail and Corporate. Corporate pick suggestions are last in, first out. An admin can mark
corporate orders Pack first. The kit prep team makes kits from Retail bags, bottles, napkins and bib clip sets, and
puts the kit boxes away at the Kits location.

**Architecture:** One migration, 0050. Retail is 0047's `for_expo` column, now allowed on every item (a kit box is
always Retail). New functions work out the retail need and what Retail holds, make inbound boxes from a list of rows
(one row when typed, many from a packing list) and mark each one, move a box, mark Pack first, and run a kit build
(start, take from a box, undo, finish, cancel). `kit_corp_sources` (the picker's "where to take from") and
`kit_dispatch` are replaced. 0047's stock box functions stay as they are for the frozen tests; the app stops
calling them. The app gains the Retail card in Stock & desks, a packing list upload and a Make kits tab on the
inbound screen, a Retail/Corporate move for admins, and Pack first on the Kit page.

**Tech Stack:** Supabase Postgres (plpgsql, service-role RPCs), Next.js 16 App Router (client components), zod,
SheetJS (`xlsx`, already used by the bulk registration upload) to read the packing list.

**Spec:** [docs/inventory-and-corporate-orders-design.md](inventory-and-corporate-orders-design.md), decisions 34–41
(8 Dec) and section 16, part 4a. Decisions 42–47 are 0051 and 0052.

**Approved 8 Dec** as written. The user's answers: the last Retail box may pass the need (choice D, yes); moving a
box is for admins only, so inbound volunteers lose the T-shirt For expo button (choice E, yes); the spare % stays a
setting (choice B). The supplier's packing list format isn't known yet: the user shares a sample later, and only the
header mapping of choice G changes then.

**How this plan is written:** as for 0049. It gives every table change in full and, for every function, its inputs,
rules and exact messages. The test checks those rules. It also covers each screen's steps and wording.

---

## Ground rules (read first)

- Windows; Git Bash and PowerShell. Files are LF (`core.autocrlf` is true).
- Migrations 0001–0049 are applied to production and frozen: never edit them. This plan adds 0050. Tests
  `supabase/tests/0030`–`0049` are frozen too. 0050 may **replace** an earlier function (`create or replace`) only
  where every earlier test still passes. It adds new functions rather than changing one a frozen test pins:
  0047's 7-input `kit_stock_box_create` and `kit_stock_box_set_expo` still refuse a Retail bottle (`Only T-shirt
  boxes are set aside for the expo`, checked by the 0047 and 0049 tests), so they stay as they are (choice A).
- The user applies migrations **by hand** in the TGCG Supabase SQL editor. Never use the Supabase MCP (another
  project).
- SQL dry runs use PGlite (no Docker). Rebuild the runner in this session's scratchpad if it is gone:
  `npm i @electric-sql/pglite`; `run2.mjs` applies every migration in order, then each extra file, and prints
  `== <file> ok` or the error. Stub schemas `auth` and `storage` and roles `anon`, `authenticated`, `service_role` go
  first. The seed is paid runners of the live event plus a Child Runner (Below 12) category (as for 0049).
  ```bash
  node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "<test file>" ...
  ```
- Next.js 16: read the relevant guide in `node_modules/next/dist/docs/` before writing a route handler or page.
- **No runner names or mobiles** anywhere in this part: the Retail card shows counts, the inbound and kit screens
  show codes, items, sizes and quantities. Plain wording; no `window.confirm` (cancelling a kit build asks inline).
- Never change prices or tax.
- Production writes (browser checks, cleanup) only after the user's yes. Commit and push only on the user's
  go-ahead (Task 12). Never commit `.taste-skill/` or `shots/`.

## Choices this plan makes

| | Choice | Why |
|---|---|---|
| A | **Retail is `for_expo`.** The column keeps its name; the app says **Retail** and **Corporate**. The table check `kit_stock_boxes_for_expo_check` becomes `item <> 'kit' or for_expo` (any item may be Retail; a kit box always is). 0047's 7-input `kit_stock_box_create` and `kit_stock_box_set_expo` are not replaced: they still refuse a non-T-shirt Retail box, the 0047 and 0049 tests check that, and the app no longer calls them. Corporate packing's refusal stays 0047's `SB-… is set aside for the expo` (the 0047 test checks it). | Decision 37. A new name for the column would change every 0047 function for no gain. |
| B | **Retail need** (`kit_retail_need`): for each item and size, the paid expo runners (`kit_channel = 'expo'`) who get it by `kit_default_items`: T-shirts per size; bag, bottle, napkin, bib clip set and kit = runners with a PACK (`bags` 1); SUPERHERO BIB = children with `superhero` 1. Need = `ceil(runners × (100 + spare) / 100)`. The spare is `kit_stock_settings.retail_spare_pct`, default 5, 0–50, saved by an admin in the Retail card. Expo runners with a T-shirt but no size yet are counted apart (`noSize`) and in no size's need. | Decision 37: "the expo runners' kits plus 5% spare". A setting, so the spare can change without a migration. The need moves as runners register or move to corporate. |
| C | **What Retail holds** (`kit_retail_have`): the `qty_left` of Retail boxes still `stock` (put away or not), plus what kit builds took out of Retail boxes. For `kit`: the `qty_left` of kit boxes. Making kits moves items into kits; it doesn't lower what Retail holds of them. 0051 replaces this function to add desk refills. | So the inbound rule (D) doesn't mark more boxes Retail once the bags are already in kits. |
| D | **Inbound marks boxes itself.** `kit_inbound_list` makes every box of a list of rows; each box is Retail while what Retail holds of its item and size is below the need at that moment, and Corporate after. The last Retail box may pass the need by less than one box (better over than short at the expo). Inbound can't choose; an admin moves a box after (E). One function for typing (one row) and for the packing list (many rows), with a dry run that answers the same split without making anything. A lock per event keeps two phones from both filling the same need. | Decisions 36 and 37: "inbound marks boxes Retail until the need is met". One rule in one place; the dry run is the packing list preview. |
| E | **Moving a box** (`kit_stock_box_retail`), admins only: an unopened box, meaning `stock`, nothing ever taken from it (no box line, no kit build line) and not the box a picker or a kit build is counting from. A count correction doesn't open a box. Kit boxes don't move. The answer gives the new Retail total against the need, and asks to reprint the label. The 0047 T-shirt For expo button on the inbound Correct tab goes; inbound volunteers can no longer flip a box. | Decision 38 says an admin. A label that says Retail on a Corporate box would send it to the wrong shelf, hence the reprint. |
| F | **Labels** say **RETAIL** or **CORPORATE** as the subtitle (15 pt, under the title), and `Supplier box 17` when the packing list gave one. A kit box reads `50 × Kit`, `RETAIL`, `Kit box · MK-0004`. | The volunteers shelve by the label. |
| G | **Packing list file:** CSV or Excel, read in the browser with SheetJS. Header row needed, any case: `item`, `size`, `qty` (also `quantity`, `qty per box`), `boxes` (also `box count`; default 1), `ref` (also `box`, `box no`, `supplier box`; optional, up to 40 characters). Item names are read by `kit_item_key`: `tshirt`, `T-shirt`, `T shirt`, `SUPERHERO BIB`, `bag`, `bottle`, `napkin`, `clip`, `Bib clips`, `Bib clip set`, plurals too. Sizes: XS to XXXL, and `2XL`, `3XL`. A mixed-size box is one row per size. At most 300 rows and 500 boxes per list. **Download template** gives the header and two example rows. | Decision 36. The supplier's own format isn't known yet: if it differs, only the header mapping changes. |
| H | **Pick suggestions, last in, first out** (`kit_corp_sources` replaced). Same answer shape. Whole boxes: Corporate, put away, `stock`, unopened, `qty_left` between 1 and what is left, newest `put_away_at` first (then the highest code), each taken while it fits the running balance. The rest: a Corporate box already open, newest first, preferring one that covers the rest; with none open, the newest unopened box not in the whole list. `part` gains `open` (true/false). Only a suggestion: packing still takes any Corporate box. | Decision 39. The 0047 test's sources case still gives its answer (M: part = the 10-box; L: the 2-box whole): checked in Task 2. |
| I | **Pack first:** `kit_orders.pack_first_at`. `kit_corp_pack_first(order, on, admin)` sets it to now (or clears it). `kit_dispatch` (0049's, replaced) offers corporate tasks in the order `pack_first_at` (nulls last), then `queued_at`, then id. Tasks already offered or accepted aren't taken back. A top-up of a Pack first order is first too (it belongs to the order). | Decision 40: several orders, in the order marked. Expo dispatch is unchanged. |
| J | **Kit builds:** a build (`MK-0001`) is N kits made by one person; one open build per person. The volunteer scans a Retail box of bags, bottles, napkins or bib clip sets and types how many (or **Take all**), weighing allowed as in packing; each item counts up to N. **Undo last** puts the last lot back. **Finish** needs all four items at N and a kit box size: it makes `ceil(N / size)` kit stock boxes (`SB-` codes, item `kit`, Retail, `build_id`), the last one holding the rest, and sends their labels to the print station. **Cancel** puts every lot back. The kit boxes are put away with the usual Put away tab, at the Kits location (not enforced). | Decision 41 and spec section 10. `SB-` codes so put away, correct, move and print work on kit boxes unchanged. |
| K | **Roles:** the Retail board, inbound lists and kit builds: inbound volunteers and admins. Moving a box, the spare %, Pack first: admins. An admin can cancel anyone's open build. | Decisions 38 and 40; spec section 14 gives Make kits to the `inbound` role. |
| L | **Not in this part:** kit boxes refilling desks, refills from stock boxes, T-shirt QR picking, cartons, the support desk, SUPERHERO BIBs on any order (0051); alerts, the TV and the floor board (0052). | Section 16. |

## File map

| File | Status | Responsibility |
|---|---|---|
| `supabase/tests/0050_stock_for_17_dec_test.sql` | create | Checks every rule below, then rolls back by raising the report |
| `supabase/migrations/0050_stock_for_17_dec.sql` | create | Columns, the two kit build tables, the functions, rights |
| `src/lib/inventory-shared.ts`, `src/lib/inventory.ts` | modify | Retail board types and loader, kit build state, Retail in the stock summary and box detail, the labels |
| `src/lib/packing-list.ts` | create | Reads a CSV or Excel packing list into rows (browser only), the template |
| `src/lib/corporate-shared.ts`, `src/lib/corporate.ts` | modify | `CorpSource.open`, `CorpOrder.packFirst` |
| `src/app/api/admin/kit/inventory/route.ts` | modify | `retail-board`, `inbound-list`, `stock-retail`, `retail-spare`, `kit-build-*`; `stock-create` goes through `kit_inbound_list` |
| `src/app/api/admin/kit/corporate/route.ts` | modify | `pack-first` |
| `kit/inbound/InboundStation.tsx`, new `kit/inbound/PackingList.tsx`, new `kit/inbound/MakeKits.tsx` | modify / create | Create (typed, with the Retail line), Packing list, Correct (admin move), Make kits, Stock |
| `src/app/(app)/v/VolunteerApp.tsx` | modify | Passes `isAdmin` to the inbound screen |
| `kit/stock/InventoryAdmin.tsx`, `kit/stock/page.tsx` | modify | The Retail card |
| `kit/CorporateOrders.tsx` | modify | Pack first on each order |
| `kit/picker/CorporateTask.tsx` | modify | "open box" / "open this box" on the suggestion |

---

## The data (0050)

Every new function: execute revoked from `public, anon, authenticated`, granted to `service_role`. Safe to re-run.

```sql
-- Retail for every item; a kit box is always Retail (choice A).
alter table kit_stock_boxes drop constraint if exists kit_stock_boxes_for_expo_check;
alter table kit_stock_boxes add constraint kit_stock_boxes_for_expo_check check (item <> 'kit' or for_expo);
alter table kit_stock_boxes add column if not exists supplier_ref text
  check (supplier_ref is null or length(supplier_ref) between 1 and 40);           -- choice G

-- The spare (choice B) and Pack first (choice I).
alter table kit_stock_settings add column if not exists retail_spare_pct int not null default 5
  check (retail_spare_pct between 0 and 50);
alter table kit_orders add column if not exists pack_first_at timestamptz;

-- Kit builds (choice J).
create sequence if not exists kit_kit_build_seq;
create table if not exists kit_kit_builds (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  code text not null unique,                                 -- MK-0001
  qty int not null check (qty between 1 and 5000),          -- N kits
  status text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  source_id uuid references kit_stock_boxes (id),            -- the Retail box being counted from
  lot int check (lot between 1 and 10000),                   -- the kit box size, set at finish
  created_by text not null,
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create unique index if not exists kit_kit_builds_open_idx on kit_kit_builds (event_id, created_by)
  where status = 'open';                                     -- one open build per person

create table if not exists kit_kit_build_lines (
  id uuid primary key default gen_random_uuid(),
  build_id uuid not null references kit_kit_builds (id) on delete cascade,
  stock_box_id uuid not null references kit_stock_boxes (id),
  item text not null check (item in ('bag', 'bottle', 'napkin', 'clip')),
  qty int not null check (qty between 1 and 10000),
  how text not null check (how in ('typed', 'weighed')),
  grams numeric(12, 2),
  added_by text not null,
  added_at timestamptz not null default now()
);
create index if not exists kit_kit_build_lines_box_idx on kit_kit_build_lines (stock_box_id);

alter table kit_stock_boxes add column if not exists build_id uuid references kit_kit_builds (id);  -- kit boxes

alter table kit_kit_builds enable row level security;
alter table kit_kit_build_lines enable row level security;
```

**The check's name:** 0047 named it `kit_stock_boxes_for_expo_check`, so `drop … if exists` finds it. Task 2 Step 1
confirms on PGlite that no other check on `kit_stock_boxes` mentions `for_expo`.

Logging: every change writes a `kit_log` row (`actor` = the email). Actions: `stock-create` (0046's, plus
`· Retail` or `· Corporate` and `· supplier box 17`), `retail` (`Corporate → Retail`), `pack-first` (`marked` or
`cleared`), `kit-build` (`start 200`, `+100 × Bottle from SB-000123`, `undo …`, `done: 4 kit boxes of 50`,
`cancelled`), `stock` (`settings: retail spare 5%`).

## The functions (0050)

Codes are `upper(trim(…))`. `kit_corp_no(msg)` is 0047's `{ok:false, message}`.

### Retail need and holdings (choices B, C)

**`kit_retail_need(p_event_id uuid) → table (item text, size text, runners int, need int)`**: one row per item
(and T-shirt size) with runners above 0; `tshirt` rows per size; `bag`, `bottle`, `napkin`, `clip` and `kit` the
PACK count; `superhero` the children. `bib` is not listed (BIBs are in folders).

**`kit_retail_have(p_event_id uuid, p_item text, p_size text) → int`**: choice C.

**`kit_retail_board(p_event_id uuid) → jsonb`**:

```json
{ "sparePct": 5, "noSize": 3,
  "rows": [ { "item": "tshirt", "size": "M", "runners": 400, "need": 420, "have": 380,
              "retailBoxes": 8, "retailLeft": 380, "corporateBoxes": 12, "corporateLeft": 600,
              "waitingBoxes": 2 } ],
  "openBuilds": [ { "code": "MK-0004", "qty": 200, "by": "<email>" } ] }
```

Rows: every item and size with a need or with stock boxes, in the order T-shirt (by size), SUPERHERO BIB, Bag,
Bottle, Napkin, Bib clip set, Kit. `retailLeft` / `corporateLeft`: `qty_left` of `stock` boxes, put away or not;
`waitingBoxes`: boxes not put away. For `kit`, `have` = kits in kit boxes. `openBuilds` shows the build code, N and
the email of whoever runs it (a volunteer's own email, never a runner's).

**`kit_retail_spare_save(p_event_id uuid, p_pct int, p_admin text) → jsonb`**

| Case | Answer |
|---|---|
| null or not 0–50 | `The spare is 0 to 50%` |
| saved | ok, `Saved: retail need = expo runners + 5%`; log `stock` |

### Inbound (choices D, G)

**`kit_item_key(p_name text) → text`**: lower case, letters only, then: `tshirt`, `tshirts`, `tee` → `tshirt`;
`superhero`, `superherobib`, `superherobibs` → `superhero`; `bag`, `bags`, `kitbag`, `kitbags` → `bag`; `bottle`,
`bottles` → `bottle`; `napkin`, `napkins` → `napkin`; `clip`, `clips`, `bibclip`, `bibclips`, `bibclipset`,
`bibclipsets` → `clip`; `kit`, `kits` → `kit`; `bib`, `bibs` → `bib`; anything else null.

**`kit_inbound_list(p_event_id uuid, p_rows jsonb, p_dry boolean, p_admin text) → jsonb`**. `p_rows` is an array of
`{row, item, size, qty, boxes, ref}` (strings or numbers; `row` is the file's line number, or the position when
missing). Every row is checked first; any refusal makes nothing.

| Case | Answer |
|---|---|
| not an array, or empty | `The list is empty` |
| over 300 rows | `At most 300 rows at a time` |
| item unknown | `Row 3: unknown item "cap"` |
| `bib` | `Row 3: BIBs stay in their folders: no stock boxes` |
| `kit` | `Row 3: kit boxes are made with Make kits` |
| T-shirt, size missing or unknown | `Row 3: T-shirt size? (XS to XXXL)` |
| size on another item | `Row 3: only T-shirts have a size` |
| qty not a whole number 1–10000 | `Row 3: a box holds 1 to 10000` |
| boxes not a whole number 1–200 (empty = 1) | `Row 3: 1 to 200 boxes` |
| ref over 40 characters | `Row 3: the supplier box number is over 40 characters` |
| all boxes over 500 | `That list makes 620 boxes: at most 500 at a time` |
| fine, dry | ok, no box made, no code used: `42 boxes: 30 Retail, 12 Corporate`, `rows` |
| fine | ok, `42 boxes made: 30 Retail, 12 Corporate` (or `4 boxes of 50 × T-shirt M made: 3 Retail, 1 Corporate` for one row), `rows`, `codes` |

`rows` answers each row as `{row, item, size, qty, boxes, retail}` (`retail` = how many of its boxes are Retail);
`codes` lists `{code, retail}` in the order made. The split is worked out with a running tally per item and size,
started from `kit_retail_have` and the need, so a dry run and a real run of the same list on the same stock agree. A
real run takes `pg_advisory_xact_lock(hashtext('kit_inbound:' || event))` first. Each box: 0046's insert (`SB-`
code, `qty_in` = `qty_left` = qty) with `for_expo` and `supplier_ref`, and 0046's `stock-create` log line plus the
Retail or Corporate part.

### Moving a box (choice E)

**`kit_stock_box_retail(p_event_id uuid, p_box text, p_retail boolean, p_admin text) → jsonb`**

| Case | Answer |
|---|---|
| unknown | `Unknown stock box SB-000999` |
| a kit box | `Kit boxes are always Retail` |
| `whole` or `empty` | `SB-000123 isn't stock any more` |
| something was taken from it, or a picker or kit build is counting from it | `SB-000123 is already open: only an unopened box moves between Retail and Corporate` |
| already there | ok, `SB-000123 is already Retail` (or `Corporate`) |
| moved | ok, `SB-000123 is Retail now: reprint its label. Retail T-shirt M: 430 of 420 needed`; log `retail` |

### Pick suggestions and Pack first (choices H, I)

**`kit_corp_sources(p_task uuid)`** (replaced): 0047's, with choice H for the item sizes; the BIB part unchanged.

**`kit_corp_pack_first(p_order uuid, p_on boolean, p_admin text) → jsonb`**

| Case | Answer |
|---|---|
| not a corporate order | `Not a corporate order` |
| `fulfilled` or `cancelled` | `O-0012 is handed over: nothing left to pack` (or `is cancelled`) |
| on, already marked | ok, `O-0012 is already Pack first` |
| on | ok, `O-0012 packs first (2 orders marked)`; log `pack-first` `marked` |
| off, not marked | ok, `O-0012 isn't marked` |
| off | ok, `O-0012 packs in turn again`; log `pack-first` `cleared` |

**`kit_dispatch(p_event_id)`** (replaced): 0049's, with the corporate loop ordered `o.pack_first_at nulls last,
k.queued_at, k.id`. Nothing else changes.

### Kit builds (choice J)

Each function but start reads the build `for update`. Common refusals, in this order:

| Case | Answer |
|---|---|
| no such build, or another person's (start, source, add, undo, finish) | `This isn't your kit build` |
| `done` | `MK-0004 is finished` |
| `cancelled` | `MK-0004 is cancelled` |

**`kit_kit_build_start(p_event_id uuid, p_qty int, p_actor text) → jsonb`**

| Case | Answer |
|---|---|
| N null or not 1–5000 | `Type how many kits: 1 to 5000` |
| the person has an open build | `You have MK-0003 open (200 kits): finish or cancel it` |
| started | ok, `MK-0004: 200 kits. Scan a Retail box of bags, bottles, napkins or bib clip sets`, `build` |

**`kit_kit_build_source(p_build uuid, p_box text, p_actor text) → jsonb`**

| Case | Answer |
|---|---|
| unknown | `Unknown stock box SB-000999` |
| another item | `SB-000123 holds T-shirt M: kits take bags, bottles, napkins and bib clip sets` |
| Corporate | `SB-000123 is Corporate stock: kits are made from Retail boxes only` |
| not put away | `SB-000123 isn't put away yet: put it away first` |
| `empty` or nothing left | `SB-000123 is empty` |
| the item already at N | `All 200 Bottles are in` |
| fine | ok, `Taking from SB-000123 (100 left)`, `item`, `qtyLeft`, `needed` (N − taken) |

**`kit_kit_build_add(p_build uuid, p_qty int, p_grams numeric, p_actor text) → jsonb`**

| Case | Answer |
|---|---|
| no box scanned | `Scan the Retail box you take from` |
| qty null or below 1 | `Type how many` |
| more than the box holds | `SB-000123 has only 40 left` |
| more than still needed | `Only 60 more Bottles are needed` |
| grams given: 0047's weighing rules and messages (`… isn't set up for weighing`, `The weight says about 978, you typed 1,000: count again or weigh again`) | |
| added | ok, `+100 × Bottle: 100 of 200`, the four counts; the box goes down, `empty` at 0 (and stops being the source) |

**`kit_kit_build_undo(p_build uuid, p_actor text) → jsonb`**: nothing added → `Nothing to undo`; else ok, `Undone:
100 × Bottle back in SB-000123` (the box back to `stock`).

**`kit_kit_build_finish(p_build uuid, p_lot int, p_actor text) → jsonb`**

| Case | Answer |
|---|---|
| an item below N | `Not all in yet: Bottle 180 of 200, Napkin 0 of 200` |
| size null or not 1–10000 | `A kit box holds 1 to 10000` |
| more than 200 boxes | `That makes 250 kit boxes: pick a bigger box size` |
| done | ok, `200 kits made: 4 kit boxes of 50. Put them away at the Kits location`, `codes` (`45 kits` reads `1 kit box of 45`; `210` in 50s reads `5 kit boxes (the last holds 10)`) |

**`kit_kit_build_cancel(p_build uuid, p_actor text, p_is_admin boolean) → jsonb`**: another person's build and not
an admin → `This isn't your kit build`; not open → as above; else every lot goes back to its box (`stock` again),
the lines are deleted, the build `cancelled`: ok, `MK-0004 cancelled: everything is back in its boxes`.

**`kit_kit_build_state(p_event_id uuid, p_actor text) → jsonb`**: the person's open build or null: `{id, code, qty,
counts {bag, bottle, napkin, clip}, source {code, item, qtyLeft} | null, lines [{stock, item, qty}] (last 10)}`.

---

### Task 1: The failing test

**Files:**
- Create: `supabase/tests/0050_stock_for_17_dec_test.sql`

- [x] **Step 1: Write the test script**, in the pattern of the 0049 test (`pg_temp.chk`, `pg_temp.no`, `pg_temp.yes`,
  the live event, one `do` block, raise the report). Test rows use names starting `Test 0050`, companies `Test 0050
  Co A` and `Co B`, station `T50`, pickers `test0050-ts@test.local` (items `tshirt`) and `test0050-in@test.local`
  (the kit builds). Other pickers of the event are paused for the run. Live stock makes the need and the holdings
  unknown in advance, so checks on them read the board first and check the change.

  It checks:
  1. **Shape:** the new columns (`supplier_ref`, `build_id`, `retail_spare_pct` default 5, `pack_first_at`), the two
     tables; a Retail bottle row inserts, a Corporate kit row is refused (sub-blocks that roll back). 0047's 7-input
     `kit_stock_box_create` still refuses a Retail bottle, and `kit_stock_box_set_expo` still exists.
  2. **Need:** 6 expo test runners (4 with T-shirt M and a PACK, 1 with T-shirt M only, 1 child): the board's
     T-shirt M runners +5, bag, bottle, napkin, clip and kit +4, SUPERHERO BIB +1; each row's need =
     `ceil(runners × 105 / 100)`. A runner moved to corporate drops out. A T-shirt runner with no size counts in
     `noSize`. `kit_retail_spare_save` 51 refused, 0 → need = runners, then back.
  3. **Item names:** `kit_item_key` of `T-shirt`, ` t shirts `, `SUPERHERO BIB`, `Bib clips`, `Bib clip set`,
     `Bottles` and `cap` (null).
  4. **Inbound list:** every refusal of the table, each with its row number, and nothing made by a refused list.
     With the T-shirt M gap (need − have) read from the board, a list of one row of `gap` and one more row: the
     dry run answers 1 Retail, 1 Corporate and makes nothing (the `SB-` sequence unchanged); the real run makes the
     same split, `supplier_ref` saved, the log lines say Retail and Corporate. Afterwards the board's M `have` =
     need. A row of 3 boxes when the gap is 70 and the size 50: 2 Retail, 1 Corporate.
  5. **Move:** each refusal of the table (a kit box, an empty box, a box with a box line, a box a picker counts
     from); a fresh Corporate box → Retail (message with the totals) and back.
  6. **Last in, first out:** `Test 0050 Co A` (5 corporate runners, T-shirt L only): 5 × L due. Three Corporate L
     boxes of 2, put away 3, 2 and 1 minutes ago (`put_away_at` set by hand: one transaction gives them all the same
     time), a Retail L box of 2 and a Corporate L box not put away. Whole = the two newest (rest 1), part = the
     oldest, `open false`. After 1 is counted from the oldest into an order box: part = it, `open true`. The Retail
     box and the box not put away are never listed.
  7. **Pack first:** `Co A` then `Co B` created, a free T-shirt picker: unmarked, `Co A`'s task is offered first.
     Its offer declined back; `Co B` marked: `Co B` offered first. Both marked (`Co B` first): `Co B`, then `Co A`.
     Each message of the table; a fulfilled order refused.
  8. **Kit builds:** Retail boxes of bags, bottles, napkins, clips (put away), a Corporate bottle box, a Retail
     T-shirt box, a Retail clip box not put away. Start 0 refused, 3 ok, a second start refused. Each source refusal.
     Bag: 3 ok. Bottle: 4 refused (`Only 3 more…`), 3 ok. Undo: bottles back. Finish refused (`Not all in yet…`).
     The rest in (clips weighed: off by more than the tolerance refused, then right). Finish with size 2: 2 kit
     boxes (2 and 1), Retail, `build_id` set, codes `SB-`. The board's bag `have` unchanged by the build; kit `have`
     +3. A second build, then cancel: every box back as before. Another person's build: refused for them, cancelled
     by an admin.
  9. **Rights:** every new or replaced function service role only.

  Expected once the migration exists: an error that starts with `TEST REPORT: 0 failed`.

  Written 8 Dec (93 checks). Differences from the list above, none of them a rule change:
  - Order: Pack first (5) comes before last in, first out (6), whose task it uses; Move (7) comes after, so it can
    use a box with something taken and a box a picker counts from.
  - Live stock: before a check counts an item and size, the event's other `stock` boxes of it are marked empty for
    the run (rolled back). The spare is set to 5 first. `pg_temp.row` reads one row of the board.
  - 4: the exact-need case uses XXXL (2 test runners, so its need is at least 3): one row of the need, then a row
    of 5 typed `3XL` with supplier box ` S-17 ` and an empty `boxes`. The half-need case uses M (3 boxes: 2 Retail,
    1 Corporate). Extra refusals: not an array, an unknown size, qty `2.5`, 0 boxes.
  - 5: three orders A, B, C (A queued 1000 days back, so no live task comes before it); C then B marked; three
    T-shirt pickers made active in turn get C, B, A. Extra: a cancelled-order message isn't tested (no flow cancels a
    corporate order).
  - 6: boxes of 3, not 2 (with 2s the rest after counting is 0, so there is nothing to check): whole = the newest,
    part = the next newest (`open false`); after 1 is counted from the oldest, part = that open box.
  - 7: extra: a box corrected to 1 still moves (a correction doesn't open it); a box a kit build counts from is
    refused (in 8).
  - 8: over 200 kit boxes is a real build of 201 from boxes of 300 (size 1 refused, size 201 makes one box). Extra:
    another person can't use a build; add before a box; the box emptied stops being the source; state; the open
    build on the board; cancel twice.

- [x] **Step 2: Run it before the migration exists, to see it fail** (expected: `column "supplier_ref" does not
  exist` or `function kit_retail_board(uuid) does not exist`).

  Result 8 Dec (PGlite, 0001–0049): `function kit_retail_board(uuid) does not exist` (the test's `pg_temp.row`
  helper is made before the `do` block). The PGlite runner was rebuilt in this session's scratchpad (pgcrypto loaded
  from PGlite's contrib); its seed adds 52 paid runners (40 expo, 12 corporate in two companies) and 3 expo
  children to 0002's event. Before 0050 the earlier tests gave 0030 = 9, 0035 = 4, 0042 = 1, 0046 = 2, the rest 0.

### Task 2: Migration 0050

**Files:**
- Create: `supabase/migrations/0050_stock_for_17_dec.sql`

- [x] **Step 1: Write the migration:** header comment (what changes; choices A–L in short; "Safe to re-run. Service
  role only."), `begin;`, the data section, the functions, the revoke/grant loop, `commit;`. First, on PGlite, list
  the checks on `kit_stock_boxes` (`pg_get_constraintdef`) and confirm only `kit_stock_boxes_for_expo_check` names
  `for_expo`.

  Result 8 Dec: only `kit_stock_boxes_for_expo_check` (`NOT for_expo OR item = 'tshirt'`) names it. Small additions,
  none a rule change: helpers `kit_retail_split` (`3 Retail, 1 Corporate`; `Retail` / `all Retail` when one side
  only), `kit_kit_noun`, `kit_kit_build_counts`, `kit_kit_build_check`; build lines and builds take
  `clock_timestamp()` (undo finds the last line, and the board lists builds in order, even within one transaction),
  and so does `pack_first_at` (two marks in one go keep their order); the supplier and spare checks are named, so a
  re-run replaces them; a dry run answers no `codes`. Wording: a finish whose last box is smaller names the size too
  (`3 kits made: 2 kit boxes of 2 (the last holds 1)`), one box reads `Put it away…`; a build of 1 reads `The Bag
  is in` and `Only 1 more Bag is needed`.
- [x] **Step 2: Run the 0050 test on PGlite.** Expected: `TEST REPORT: 0 failed`. Fix the migration (not the test),
  unless the test is wrong against this plan; write any such case here. Prove the test can fail: a copy with one
  expected message changed gives `1 failed`.

  Result 8 Dec: `TEST REPORT: 0 failed`, 93 PASS lines, on the first run. A copy expecting `Kit boxes are Retail`
  gave `1 failed` (`FAIL move: a kit box refused`).
- [x] **Step 3: Run the earlier tests that still run**: 0030, 0035, 0037, 0038, 0040, 0042–0049. Expected, as after
  0049: 0030 = 9 failed, 0035 = 4, 0042 = 1, 0046 = 2 (the same checks by name), the rest 0. 0047 matters most: it
  checks `kit_corp_sources` (choice H must give its answer) and `kit_dispatch`. Write any change here with the reason.

  Result 8 Dec: 0030 = 9 failed, 0035 = 4, 0042 = 1, 0046 = 2; 0037, 0038, 0040, 0043–0045, 0047, 0048, 0049 = 0.
  The FAIL names are the same with and without 0050 (`diff`: none).
- [x] **Step 4: Run the migration twice** to prove it re-runs, then the 0050 test again: `0 failed`.

  Result 8 Dec: 0001–0050, the seed, 0050 again, then the test: `TEST REPORT: 0 failed`.

### Task 3: Shared types and loaders

**Files:**
- Modify: `src/lib/inventory-shared.ts`, `src/lib/inventory.ts`, `src/lib/corporate-shared.ts`, `src/lib/corporate.ts`
- Create: `src/lib/packing-list.ts`

- [x] **Step 1: Retail types** (`inventory-shared.ts`): `RetailRow`, `RetailBoard` (as `kit_retail_board`),
  `KitBuild` (as `kit_kit_build_state`), `InboundRow` / `InboundAnswer` (as `kit_inbound_list`), and
  `retailState(row)`: `short` (have < need: "Short by 40"), `met`, `over` ("40 over"), `none` (no need).
- [x] **Step 2: Loaders** (`inventory.ts`): `loadRetailBoard(eventId)` and `loadKitBuild(eventId, email)` (null
  before 0050, so the screens say "Run migration 0050 first"). `StockLine` renames `expoBoxes`/`expoQty` to
  `retailBoxes`/`retailQty`; `StockBoxDetail` gains `retail`, `supplierRef`, `opened` (a box line or kit build line
  exists). `stockBoxLabel` takes `retail` and `supplierRef` (choice F); a kit box reads `Kit box · MK-…`.
- [x] **Step 3: Packing list** (`packing-list.ts`, browser only): `readPackingList(file)` loads SheetJS on demand (as
  `BulkUploadButton` does), takes the first sheet, maps the header (choice G) and answers `{rows, error}`; an
  unknown or missing column names itself (`No "qty" column: the header row needs item, size, qty, boxes`).
  `packingListTemplate()` gives the CSV text.
- [x] **Step 4: Corporate:** `CorpSource` gains `open?: boolean`; `CorpOrder` gains `packFirst: number | null` (its
  place among marked open orders, 1 first), read from `pack_first_at` in `loadCorpOrders`.

  Done 8 Dec. Also: `fmt` (en-IN numbers), `retailRow(board, item, size)`, `KIT_PARTS`, `InboundRowIn` (what the
  screens send); `StockBoxDetail` gains `buildCode` (the kit box label); `loadWaitingStockBoxes` returns what the
  label needs (`StockBoxLabelInfo`). SheetJS is imported on demand in `packing-list.ts` (`BulkUploadButton` imports it
  statically; the inbound phone screen stays light). Excel's formatted numbers (`1,000`, `50.00`) are cleaned before
  sending; a file over 300 rows is refused in the browser with the function's words. Before 0050 the loaders answer
  null; 0050 is applied, so the "Run migration 0050 first" notes only guard a server error.

### Task 4: The API

**Files:**
- Modify: `src/app/api/admin/kit/inventory/route.ts`, `src/app/api/admin/kit/corporate/route.ts`

- [x] **Step 1: inventory route.** New actions:
  - `retail-board` (inbound, admins) → `loadRetailBoard`; `inbound-board` also returns `retail`.
  - `inbound-list` (inbound, admins): `rows` (up to 300 of `{row, item, size, qty, boxes, ref}`, strings up to 60
    characters), `dry`, `station` → `kit_inbound_list`; a real run sends the codes to the station as `stock-create`
    does, and answers `print` the same way.
  - `stock-create` keeps its body (the `forExpo` field is ignored) and calls `kit_inbound_list` with one row, so the
    phone screens already open keep working.
  - `stock-retail` (admins) → `kit_stock_box_retail`; `retail-spare` (admins) → `kit_retail_spare_save`.
  - `kit-build` (state), `kit-build-start`, `-source`, `-add`, `-undo`, `-finish` (with `station`: the kit box
    labels print as `stock-create`'s), `-cancel` (inbound, admins; `p_is_admin` from the session role). Every answer
    that changes a build carries the fresh state.
  - `stock-expo` stays for admins only (nothing calls it after Task 5).
- [x] **Step 2: corporate route.** `pack-first` (admins): `orderId`, `on` → `kit_corp_pack_first`.

  Done 8 Dec. `stock-create` and `inbound-list` share one branch; `stock-create` still answers `codes` as a list of
  codes (the 0046 shape) for screens opened before the push. The kit-build steps check the build is the event's
  before calling (an admin's cancel reaches any build). `pack-first` checks the order is the event's and answers the
  fresh `orders`. The admin-only set is now `ADMIN_ONLY` (setup, `stock-retail`, `retail-spare`, `stock-expo`).

### Task 5: The inbound screen

**Files:**
- Modify: `kit/inbound/InboundStation.tsx`, `src/app/(app)/v/VolunteerApp.tsx`
- Create: `kit/inbound/PackingList.tsx`

- [x] **Step 1: Tabs:** Create · Put away · Correct · Make kits · Stock. `VolunteerApp` passes `isAdmin`.
- [x] **Step 2: Create, typed:** the For expo checkbox goes. Under the size (or the item), the Retail line for that
  item and size from the board: `Retail T-shirt M: 380 of 420 needed: the next 40 go to Retail` (orange while
  short), or `Retail met (420 of 420): new boxes go to Corporate`. An optional field **Supplier box no.** The
  answer's banner gives the split (`4 boxes of 50 × T-shirt M made: 3 Retail, 1 Corporate`) and lists each code with
  a **Retail** or **Corporate** pill, so the boxes go to the right shelf. The board reloads after each make.
- [x] **Step 3: Create, packing list** (`PackingList.tsx`): a switch **Type** / **Packing list** at the top of
  Create. Packing list: **Choose file** (CSV or Excel) and **Download template**. After reading, the dry run; the
  preview lists each row (`Row 2 · 50 × T-shirt M · 4 boxes · 3 Retail, 1 Corporate`) and the totals, or the first
  refusal in red. **Make 42 boxes** runs it for real; labels print as for typing. A new file replaces the preview.
- [x] **Step 4: Correct:** the box card shows a **Retail** or **Corporate** pill on every item (and `Supplier box
  17`). For an admin, on an unopened box: **Move to Corporate** / **Move to Retail**; the answer's banner keeps
  **Reprint label** next to it. Inbound volunteers see the pill only.
- [x] **Step 5: Stock:** "of which 380 for expo" reads "of which 380 Retail", for every item.

  Done 8 Dec (tsc and eslint clean; browser checks are Task 9). Typed Create now calls `inbound-list` with one row
  (with the supplier box no.). The Retail line reads `Retail T-shirt M: 380 of 420 needed. New boxes go to Retail
  until 40 more are in.` (orange), `Retail met (420 of 420): new boxes go to Corporate.`, or `No expo runner needs …`;
  under the Make button, `Expected: 1 Retail, 3 Corporate` worked out from the board (the server decides). The
  shared pieces (`splitText`, `SidePill`, `MadeList`, `madeAlert`) live in `PackingList.tsx`. Correct: an admin on an
  opened box sees "This box is open: only an unopened box moves …" instead of the button.

### Task 6: Make kits

**Files:**
- Create: `kit/inbound/MakeKits.tsx`

- [x] **Step 1: No open build:** `Kits: 1,200 made of 2,310 needed` (the board's kit row), **How many kits?** and
  **Start**. An admin also sees the open builds of others (code, N, email) with **Cancel** (inline confirm: "Put
  everything from MK-0004 back?" **Yes, cancel** / **Keep it**).
- [x] **Step 2: Open build:** `MK-0004 · 200 kits`; four rows, Bag, Bottle, Napkin, Bib clip set, each `180 of 200`
  with a tick at 200. A scan box "Scan a Retail box (SB-…)". After a box: `Taking from SB-000123 · Bottle · 100
  left`, **How many**, and **Take all 100** (or **Take 60**, what is still needed, when the box holds more), plus
  **Weight (g)** when the item is weighed. **Undo last** under the rows. **Cancel build** asks inline.
- [x] **Step 3: Finish:** once all four rows read 200, **Kit box size** (the kit item's presets, or typed) and
  **Make 4 kit boxes** (the count shown from N and the size). The labels print at the phone's station; the banner
  says `200 kits made: 4 kit boxes of 50. Put them away at the Kits location` and lists the codes; the tab is back
  at step 1.

  Done 8 Dec (tsc and eslint clean). **Take all N** / **Take N** shows for weighed items too (it sends the weight
  if typed). The last 5 lots are listed under Undo last. Finish needs a print station, as Create does.

### Task 7: Stock & desks, the Kit page and the picker

**Files:**
- Modify: `kit/stock/InventoryAdmin.tsx`, `kit/stock/page.tsx`, `kit/CorporateOrders.tsx`,
  `kit/picker/CorporateTask.tsx`

- [x] **Step 1: Retail card** (Stock & desks, after Items): "Retail for the expo: the expo runners' kits plus 5%
  spare. Inbound marks new boxes Retail until the need is met." A table: Item · Expo runners · Need · Retail ·
  Corporate · State (`Short by 40` orange, `Met` green, `40 over` grey). Kit row: Need, Made. Under it: `3 expo
  runners have no T-shirt size yet` when so, **Spare %** with its own **Save**, and "Move a box between Retail and
  Corporate on the inbound screen, Correct tab."
- [x] **Step 2: Kit page, Pack first:** each order not handed over gets **Pack first** (outline); a marked one shows
  the pill `Pack first · 1` and **Unmark**. The card's text adds "Pack first orders are offered to pickers before
  the rest, in the order marked."
- [x] **Step 3: Picker:** the suggestion's part reads `count from · open box · 40 in it` or `count from · open this
  box · 50 in it`; the heading comment says newest first.

  Done 8 Dec (tsc and eslint clean). The Retail card's text takes the live spare (`plus 5% spare`); its State column
  uses the design system's pills (Short orange, Met green, over grey; `No need` as plain text). The kit row's Retail
  reads `1,200 made` with Corporate blank. The page loads the board with the rest; after **Save** the card reloads it
  (`retail-board`). Before 0050 the card says "Run migration 0050 first". Pack first shows on orders that are Packing
  or Ready (the function refuses handed-over and cancelled ones); a refusal shows as an orange pill under the header.

### Task 8: App checks

- [x] **Step 1:**
```bash
cd "e:/GitHub/Cloned Repo/TGCG"
npx tsc --noEmit
npx eslint <every changed or new file> --max-warnings=0
npx next build --webpack
```
Then `grep -rn "forExpo\|for expo\|For expo" src` and check each hit is the ignored `stock-create` field, the
admin-only `stock-expo`, or Retail wording.

  Done 8 Dec: tsc clean, eslint clean on all 15 changed or new `src/` files, `next build --webpack` passes. The grep's
  hits are the route's ignored `forExpo` on `stock-create`, the admin-only `stock-expo`, and comments about 0047;
  `src/lib/kit.ts:31` is an unrelated "expo runners" comment.

### Task 9: Browser checks (local, prod data)

Use `localhost`, not `127.0.0.1`. Production data is read only through the app's own API. Test rows are named so
they can be found and deleted. Mock the OTP routes.

- [ ] **Step 1 (before 0050 is applied):** Stock & desks, the inbound screen (each tab) and the Kit page load and say
  "Run migration 0050 first" where they need it, not a crash.
- [x] **Step 2 (after the user applies 0050; Task 10), with the user's yes before any write:**
  1. Stock & desks: the Retail card's runner counts match the expo runners (cross-checked against the Kit page).
  2. Inbound, typed: one box of a small size (say XXXL) shows the Retail line and is marked as the need says.
  3. Inbound, packing list: a 3-row test file; the preview, then Make; the labels say RETAIL / CORPORATE (print
     station to PDF).
  4. Correct as admin: move a fresh box to the other side and back; a box with something taken refused.
  5. Make kits: a build of 2 from test Retail boxes, finish with size 2; the kit box label; put away at a test Kits
     location.
  6. Kit page: Pack first on a test corporate order; a picker tab is offered its task first.

  Done 8 Dec (Claude in Chrome, localhost, prod data; labels read through `print-take` as test station T50, since a
  station page opens Chrome's print dialog). 1: expo 3,456 = 30 SUPERHERO + 3,426 PACK; T-shirts 3,425 (one adult
  expo runner has no T-shirt), no "no size" line. 2: SB-000071 2 × T-shirt XXXL, Retail, label RETAIL + supplier box.
  3: 3-row CSV, preview all Retail, SB-000072–74 RETAIL labels. 4: SB-000072 to Corporate (reprint CORPORATE) and
  back; after a build took 1, the card shows "This box is open…" and the server refuses. 5: SB-000075 bags; MK-0005
  of 2 from 72–75, finish size 2 → SB-000076 `2 × Kit / RETAIL / Kit box · MK-0005`, put away at LOC-0016. 6: test
  runners TGCG-3475/3476 (Other, POC Test 0050 Co A/B), O-0039 then O-0040; O-0040 marked `Pack first · 1`; the
  admin's picker row (all items) was offered O-0040's T-shirt task first; paused, unmarked. Two fixes after the run
  (tsc, eslint, build clean; not re-checked in the browser, each needs a write): the move's answer is an orange
  banner that stays (a "done" banner fades in 3 s, and it asks for a new label); Make kits reloads the board before
  the Start screen shows when a build ends (finished or cancelled), so a finished build is never listed with Cancel.
- [x] **Step 3: Clean up:** (run by the user 8 Dec: every count 0, `archived_2` = 2; `spare_pct` NULL = no settings row, so the default 5 applies) a SQL block for the user, written at the time with the codes made, in foreign-key order:
  kit boxes made by builds (`build_id`) after their builds' lines, then builds, test stock boxes after any box line or
  build line that points at them, test orders as 0049's cleanup, test locations, print station and its jobs, the
  test runners through `delete_registration`, the spare back to 5. A check query follows.

### Task 10: Production (the user)

- [x] **Step 1:** the user applies 0050. Expected: `Success. No rows returned`.
- [x] **Step 2:** the user runs the 0050 test. Expected: `TEST REPORT: 0 failed`.

  Done 8 Dec (the user): 0050 applied, the test `0 failed`. Task 9 Step 1 (before 0050) no longer applies.

  0050 drops nothing. Applied before the push, the live app is unchanged except that the live inbound screen's
  For expo still works for T-shirts (0047's function), and corporate tasks are offered in the same order until an
  order is marked Pack first.

### Task 11: Spec and memory

- [x] **Step 1:** `docs/inventory-and-corporate-orders-design.md`: status line (0050 live), section 16 part 4a
  links this plan (already), section 15 lists `kit_kit_build_lines` and the new columns.
- [x] **Step 2:** update the backlog memory: 0050 status.

### Task 12: Commit and push (on the user's go-ahead only)

- [x] **Step 1: Commit**: the migration, the test, this plan, the spec, and every changed `src/` file by path (not
  `.taste-skill/` or `shots/`). Message `0050: stock for 17 Dec: Retail for every item, packing lists, LIFO, Pack
  first, make kits`, with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- [x] **Step 2: Push** (deploys production): `git fetch`, rebase if the teammate pushed, then
  `GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never timeout 45 git push origin main`.
  Done 8 Dec: commit cde60c3, pushed `d35cc5b..cde60c3` (no teammate commits to rebase on).
- [x] **Step 3: After the deploy:** on www.tgcg.run, Stock & desks shows the Retail card, with no write.

  Done 8 Dec: deploy Ready; the Retail card shows on www.tgcg.run (Kit 0 made, spare 5%).

## Schedule

| Day | Work |
|---|---|
| 8 Dec | Spec update and this plan (approval) |
| 9 Dec | Tasks 1–2 (test and migration on PGlite); the user applies 0050 and runs the test; Tasks 3–4 |
| 10 Dec | Tasks 5–8 |
| 11 Dec | Task 9 with the user; fixes; cleanup; Tasks 11–12. **0050 live.** Then the 0051 plan |
| 12–13 Dec | 0051 Expo for 18 Dec, live 13 Dec |
| 14–15 Dec | 0052 Alerts and screens, live 15 Dec |
| 15–16 Dec | Rehearsal |
