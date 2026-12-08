# Child runners in the kit flow (0049): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A child runner (category Child Runner (Below 12), BIB label `SUPERHERO`) gets a SUPERHERO BIB and nothing
else. Corporate orders count children apart and pack their SUPERHERO BIBs like bottles. Each expo desk keeps a counted
`KID-` stack, and the volunteer scans the common SUPERHERO code once per child. Other registrations offer the child
category. A child no longer blocks Create order.

**Architecture:** One migration, 0049. A new item key, `superhero`, joins every item list: inventory items, stock
boxes, order needs, tasks, box lines, shorts, a runner's kit items, expo order lines and desk stock. The runner's kit
items (`kit_default_items`) gain `superhero: 0|1`. Corporate packing is Part 2's, unchanged, because it works on the
task's kind. Expo orders keep a per-runner SUPERHERO count in `heroes_by_runner`, like `bags_by_runner`. A new
handover function, `kit_expo_handover`, adds the SUPERHERO scans. 0038's `kit_handover` stays as it is (frozen tests
call it). The app gains a SUPERHERO step at the desk, the code and stack settings in Stock & desks, and the child
category in Other registrations.

**Tech Stack:** Supabase Postgres (plpgsql, service-role RPCs), Next.js 16 App Router (client components), zod.

**Spec:** [docs/child-runner-kit-design.md](child-runner-kit-design.md), approved 7 Dec as written (decisions 1–8).
The main spec's section 16 moves Part 4 to 0050 (Task 11).

**How this plan is written:** as for Parts 1–3. It gives every table change in full and, for every function, its
inputs, rules and exact messages. The test checks those rules. It also covers each screen's steps and wording.

---

## Ground rules (read first)

- Windows; Git Bash and PowerShell. Files are LF (`core.autocrlf` is true).
- Migrations 0001–0048 are applied to production and frozen: never edit them. This plan adds 0049. Tests
  `supabase/tests/0030`–`0048` are frozen too. 0049 may **replace** earlier functions (`create or replace`) only
  where every earlier test still passes. It adds new functions rather than changing a signature that a frozen test
  calls: 0038's `kit_handover(uuid, text, text, int, text, text)` and 0037's
  `kit_stock_save_settings(uuid, int, int, int, text)` (choices D and E).
- The user applies migrations **by hand** in the TGCG Supabase SQL editor. Never use the Supabase MCP (another
  project).
- SQL dry runs use PGlite (no Docker). Rebuild the runner in this session's scratchpad if it is gone:
  `npm i @electric-sql/pglite`; `run2.mjs` applies every migration in order, then each extra file, and prints
  `== <file> ok` or the error. Stub schemas `auth` and `storage` and roles `anon`, `authenticated`, `service_role` go
  first. The seed is paid runners of the live event, **plus a Child Runner (Below 12) category** (0014 makes it for
  every event that exists when 0014 runs, so the seed's event must exist before the migrations, or the seed adds it).
  ```bash
  node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "<test file>" ...
  ```
- Next.js 16: read the relevant guide in `node_modules/next/dist/docs/` before writing a route handler or page.
- **No runner names or mobiles** on the desk's SUPERHERO step, the picker screen, labels, manifests or the handover
  desk. Plain wording ("1 SUPERHERO BIB", "3 boxes"); no `window.confirm`.
- Never change prices or tax: online registration (₹600 + GST, one child per booking) is not touched.
- Commit and push only on the user's go-ahead (Task 12).

## Choices this plan makes

| | Choice | Why |
|---|---|---|
| A | **A child** is a runner whose BIB is `SUPERHERO`, the rule every kit function already uses (`bib_number = 'SUPERHERO'`, set by the category's fixed label). A child with BIB unticked has no BIB (an Other row) or keeps `SUPERHERO` (online) and gets nothing. | Spec 2 and decision 1. No new column; the label is already the marker. |
| B | **One item key, `superhero`**, everywhere: `kit_inv_items`, `kit_stock_boxes`, `kit_order_needs`, `kit_box_lines`, `kit_tasks.kind`, `kit_order_shorts`, `kit_order_lines.kind`, `kit_stock.kind`, and the kit items JSON. Its name is `SUPERHERO BIB` (`kit_inv_item_name`). | Spec 1. One word, so the packing, short and print code finds it by the same key. |
| C | **Kit items** (`kit_default_items`): `{bib, tshirt, bags, superhero}`. Adult: as today, `superhero 0`. Child: `bib 0`, `tshirt {}` even with a size set, `bags 0`, `superhero` = 1 when BIB is ticked. `kit_check_items` refuses, for a child, a T-shirt (`<name> is a child runner: no T-shirt`) or a bag (`<name> is a child runner: no kit bag`); for an adult, `superhero 1` (`<name> isn't a child runner: no SUPERHERO BIB`). `superhero` is 0 or 1 (`<name>: SUPERHERO BIB is 0 or 1`). `kit_items_count` counts it. | Spec 2. Every caller of the JSON (expo order, edit, corporate preview) then sees the child's one item. |
| D | **Expo handover:** a new function, `kit_expo_handover`, with two more inputs: the SUPERHERO code scanned and how many times. 0038's 6-input `kit_handover` stays as it is, unused by the app (the 0037 and 0038 tests call it). Checks run in this order: 0038's (no order, not ready, bag box, bag count), then the SUPERHERO checks, then the runner's QR. A runner's QR is needed whenever the order hands over anything (a child alone included). | Spec 4. As Part 3's choice A: a new function instead of a changed signature. Today a child-only order goes out with no runner scan at all. |
| E | **Desk stack:** a `kit_stock` row per desk, kind `superhero`, code `KID-<desk>` (KID-A). `kit_stock_settings.hero_cap` (default 20); the alert level is `ceil(hero_cap × threshold_pct / 100)` (6 at 20 and 30%). A new `kit_hero_stack_save(event, cap, admin)` saves the size; 0037's 5-input `kit_stock_save_settings` is unchanged. `kit_seed_stock` (replaced) adds `KID-<desk>` for each current desk when the event has a category with the fixed label `SUPERHERO`, and removes an empty one of a desk that is gone, as it does for bag boxes. The migration adds the stacks for desks already set up. Until Part 4 an admin sets a stack's count with `kit_stock_set`. Cartons stay T-shirts and bags. | Spec 4. Raigarh has no child category, so it gets no `KID-` stacks and no alerts. `kit_refill` already refuses a bag carton into a `KID-` stack (`Wrong box: …`). |
| F | **Expo orders** gain `heroes_by_runner jsonb` (`{reg id: 0|1}`), written by `kit_build_lines` and `kit_order_edit` from the items' `superhero`. Nothing is picked: a child-only order is ready at once, as today. The handover writes one done order line per child, kind `superhero`, bin `KID-<desk>`. `kit_fulfil_order` then checks the child in. Open expo orders get a backfill: 1 for each child of the order (a `bags_by_runner` key) whose BIB is ticked. | Spec 4. As 0038 did for bags. Today a child-only order checks nobody in, because `kit_fulfil_order` checks in runners with a done line. The new line fixes that. |
| G | **The SUPERHERO code** lives in `kit_inv_items.code` on the `superhero` row (allowed on that row only). `kit_hero_code_learn(event, code, admin)` stores it (rules below). `kit_tshirt_code_learn` (replaced) refuses the SUPERHERO code and `KID-` labels too. | Spec 1. One code per event, like one code per T-shirt size (decision 25). |
| H | **Corporate preview and create:** `noSize` and the T-shirt counts leave children out (the bug in spec 3). A new `superhero` count (`3 SUPERHERO BIBs`) adds a `superhero` need and one task. Task order: T-shirt, BIB, SUPERHERO BIB, Bottle, Bag, Napkin, Bib clip set. `canCreate` keeps its rule. A child never counts as "no BIB number yet" (their BIB is `SUPERHERO`, not null). | Spec 3. |
| I | **Dispatch:** a `superhero` task is offered to pickers who have `bib` (`kit_dispatch` replaced: 0047's, with one mapping). The picker items list doesn't change. | Spec 3: "Pickers with the BIB specialty are offered it; no new specialty." |
| J | **Packing:** Part 2's functions, unchanged. They work on the task's kind: scan the stock box, then type the count, or tap Whole box. The SUPERHERO BIB is never weighed: `kit_inv_items` gains the check, and `kit_inv_item_save` refuses it with `SUPERHERO BIBs are counted, not weighed`. `kit_stock_box_create` accepts `superhero` (For expo stays T-shirts only). | Spec 3, "packed like bottles". |
| K | **Wording:** lines read `3 × SUPERHERO BIB` (`kit_corp_what`, Part 2's format) on the manifest, the desk's What to count and the progress view. The spec wrote `SUPERHERO BIB × 3`; every other item reads `<n> × <item>`. | One format on one label. |
| L | **Shorts:** `kit_order_shorts` and `kit_corp_short_report` accept `superhero`; a top-up makes a `superhero` need and task like any item. The short form offers SUPERHERO BIB. `kit_corp_to_come` uses choice H's order. | Spec 3: generic, so decision 31 doesn't apply. |
| M | **Other registrations:** the route accepts the event's child category, the one whose fixed label is `SUPERHERO`. For a child it saves T-shirt size null, `kit_tshirt false`, `kit_bag false`, `kit_channel 'expo'`, no company. The BIB tick stays: ticked gives `SUPERHERO` (`set_bib_number`, unchanged, fixed label first); unticked gives no BIB and nothing to collect. ₹0 as every Other row. | Spec 5, decisions 3–5. |
| N | **Exceptions desk:** a child's kit shows one item, `SUPERHERO BIB`, with its tick; T-shirt and bag aren't offered. | Spec 6. |
| O | **Not touched:** online registration, bulk import, `kit_corp_lock`, the 0041–0045 group-box functions (`kit_add_items` still gives a child a T-shirt there; nothing calls it since Part 3), expo pickers, BIB folders. | Spec 6 and 8. |

## File map

| File | Status | Responsibility |
|---|---|---|
| `supabase/tests/0049_child_runners_test.sql` | create | Checks every rule below, then rolls back by raising the report |
| `supabase/migrations/0049_child_runners.sql` | create | The item key in every check, `heroes_by_runner`, `hero_cap`, `kit_inv_items.code`, the functions, the backfill and `KID-` stacks, rights |
| `src/lib/corporate-shared.ts`, `corporate.ts`, `corporate-handover.ts` | modify | `CorpItem` (picker items + `superhero`), names, order, shorts, `PICKER_FOR`, `CorpPreview.superhero` |
| `src/lib/inventory-shared.ts`, `inventory.ts` | modify | `superhero` in the item lists; `loadHeroCode` |
| `src/lib/expo.ts`, `kit/expo-client.ts`, `kit/picker/steps.ts` | modify | `RunnerItems.superhero`, `defaultItems`, `TaskKind`, `DeskOrder.heroesNeeded` / `heroCode`, stock kind `superhero`, `heroCap` |
| `src/app/api/admin/kit/expo/route.ts`, `.../kit/inventory/route.ts` | modify | `fulfil` → `kit_expo_handover`; `hero-stack`; `hero-learn` |
| `src/app/api/admin/registrations/other/route.ts`, `.../registrations/[id]/route.ts` | modify | The child category in Other registrations and its edit |
| `kit/desk/DeskStation.tsx` | modify | The SUPERHERO step and the `KID-` pill |
| `kit/stock/StockAdmin.tsx`, `kit/stock/InventoryAdmin.tsx`, `kit/inbound/InboundStation.tsx`, `kit/restock/RestockStation.tsx`, `kit/floor/FloorBoard.tsx` | modify | Stack size and counts, the SUPERHERO item and code, inbound boxes, stack levels |
| `kit/CorporateOrders.tsx`, `kit/picker/CorporateTask.tsx`, `kit/picker/PickerStation.tsx`, `kit/handover/ShortForm.tsx`, `kit/handover/HandoverStation.tsx` | modify | Preview row, the SUPERHERO task, shorts, What to count |
| `registrations/OtherRegistrationButton.tsx`, `registrations/EditRegistrationButton.tsx`, `kit/ItemEditor.tsx`, `kit/exceptions/ExceptionsDesk.tsx`, `src/lib/kit.ts` | modify | The child form, the child's item, the exceptions card |

---

## The data (0049)

Every new function: execute revoked from `public, anon, authenticated`, granted to `service_role`. Safe to re-run:
each check constraint is dropped by name first, then added with the new list.

```sql
-- The item key (choice B). Each check gets a fixed name and 'superhero'; the old generated ones are dropped by
-- definition first (see "Constraint names" below).
alter table kit_inv_items drop constraint if exists kit_inv_items_item_check;
alter table kit_inv_items add constraint kit_inv_items_item_check
  check (item in ('tshirt', 'bib', 'bag', 'bottle', 'napkin', 'clip', 'kit', 'superhero'));
alter table kit_inv_items drop constraint if exists kit_inv_items_weigh_check;      -- replaces 0046's unnamed one
alter table kit_inv_items add constraint kit_inv_items_weigh_check
  check (not weigh or item not in ('tshirt', 'bib', 'superhero'));
alter table kit_inv_items add column if not exists code text;                       -- choice G
alter table kit_inv_items drop constraint if exists kit_inv_items_code_check;
alter table kit_inv_items add constraint kit_inv_items_code_check check (code is null or item = 'superhero');

alter table kit_stock_boxes drop constraint if exists kit_stock_boxes_item_check;
alter table kit_stock_boxes add constraint kit_stock_boxes_item_check
  check (item in ('tshirt', 'bag', 'bottle', 'napkin', 'clip', 'kit', 'superhero'));
alter table kit_order_needs drop constraint if exists kit_order_needs_item_check;
alter table kit_order_needs add constraint kit_order_needs_item_check
  check (item in ('bib', 'tshirt', 'bag', 'bottle', 'napkin', 'clip', 'superhero'));
alter table kit_box_lines drop constraint if exists kit_box_lines_item_check;
alter table kit_box_lines add constraint kit_box_lines_item_check
  check (item in ('bib', 'tshirt', 'bag', 'bottle', 'napkin', 'clip', 'superhero'));
alter table kit_order_shorts drop constraint if exists kit_order_shorts_item_check;
alter table kit_order_shorts add constraint kit_order_shorts_item_check
  check (item in ('tshirt', 'bag', 'bottle', 'napkin', 'clip', 'superhero'));
alter table kit_tasks drop constraint if exists kit_tasks_kind_check;
alter table kit_tasks add constraint kit_tasks_kind_check
  check (kind in ('bib', 'tshirt', 'pack', 'special', 'bag', 'bottle', 'napkin', 'clip', 'superhero'));
alter table kit_order_lines drop constraint if exists kit_order_lines_kind_check;
alter table kit_order_lines add constraint kit_order_lines_kind_check
  check (kind in ('bib', 'tshirt', 'pack', 'superhero'));

-- Desk stacks (choice E)
alter table kit_stock drop constraint if exists kit_stock_kind_check;
alter table kit_stock add constraint kit_stock_kind_check check (kind in ('tshirt', 'bag', 'superhero'));
alter table kit_stock_settings add column if not exists hero_cap int not null default 20
  check (hero_cap between 1 and 10000);

-- Expo orders (choice F)
alter table kit_orders add column if not exists heroes_by_runner jsonb not null default '{}'::jsonb;
```

**Constraint names:** the inline checks of 0030, 0037, 0046, 0047 and 0048 got Postgres' generated names. Task 2
Step 1 reads the real names on PGlite (`select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid =
'<table>'::regclass`), and the migration finds each one by its definition, not by a guessed name. It drops every
check on that table whose definition lists the old items, then adds the named one above. The user's production names
are the same, because the same migrations made them.

**Backfill and stacks** (after the functions, so they can use them):

```sql
-- Open expo orders: a child with BIB ticked gets 1 (choice F).
update kit_orders o
set heroes_by_runner = coalesce((
  select jsonb_object_agg(k, case when r.kit_bib and r.bib_number = 'SUPERHERO' then 1 else 0 end)
  from jsonb_object_keys(o.bags_by_runner) k join registrations r on r.id = k::uuid
), '{}'::jsonb)
where o.kind = 'expo' and o.status in ('picking', 'ready') and o.heroes_by_runner = '{}'::jsonb;

-- KID- stacks for desks already set up (choice E), then their alerts.
select kit_seed_hero_stacks(e.id) from events e;
```

Logging: every change writes a `kit_log` row (`actor` = the email). Actions: `hero-code` (learned or replaced),
`stock` (`settings: SUPERHERO stack 20, alert below 6`, as 0037 writes settings), `handover` lines as 0038's
`fulfil`, plus `heroes` in the answer.

## The functions (0049)

`<name>` is the runner's `full_name` (only in admin answers, as 0038 does). Codes are `upper(trim(…))`.

### Items and the code

**`kit_inv_item_name(p_item)`** (replaced): 0046's, plus `superhero` → `SUPERHERO BIB`.

**`kit_inv_item_save(…)`** (replaced): 0046's, plus before the T-shirt/BIB weigh check: `superhero` with weigh →
`SUPERHERO BIBs are counted, not weighed`. Saving lot sizes keeps any learned `code`.

**`kit_hero_code_learn(p_event_id uuid, p_code text, p_admin text) → jsonb`**

| Case | Answer |
|---|---|
| empty, or over 200 characters | `Scan the barcode on a SUPERHERO BIB` |
| one of our labels (`^(SB|LOC|BF|Z|KB|MF|TS|BAG|KID|CT|O)-`) | `That is one of our labels: scan the barcode on a SUPERHERO BIB` |
| a T-shirt code of the event | `That is the T-shirt size M code: scan a SUPERHERO BIB` |
| all digits and a runner of the event has that BIB | `That is BIB 21043 of a runner: scan a SUPERHERO BIB` |
| the same code as stored | ok, `Already learned` |
| stored, a different code before | ok, `SUPERHERO BIB code replaced`; log `hero-code` `replaced (was <old>)` |
| stored, the first | ok, `SUPERHERO BIB code learned`; log `hero-code` `learned` |

It upserts the `superhero` row of `kit_inv_items` (`lot_sizes '{}'` when new). The code `SUPERHERO` itself is
allowed (the runners' label isn't a BIB number).

**`kit_tshirt_code_learn(…)`** (replaced): 0046's, plus `KID` in the label list, and the event's SUPERHERO code →
`That is the SUPERHERO BIB code: scan the QR on the T-shirt`.

**`kit_hero_code(p_event_id) → text`**: the stored code, or null. The desk reads it with the order (Task 4).

### Kit items (choice C)

**`kit_default_items(p_reg)`** (replaced):

```sql
select jsonb_build_object(
  'bib', case when r.kit_bib and r.bib_number is not null and r.bib_number <> 'SUPERHERO' then 1 else 0 end,
  'tshirt', case when r.kit_tshirt and r.tshirt_size is not null and r.bib_number is distinct from 'SUPERHERO'
                 then jsonb_build_object(upper(r.tshirt_size), 1) else '{}'::jsonb end,
  'bags', case when r.kit_bag and r.bib_number is distinct from 'SUPERHERO' then 1 else 0 end,
  'superhero', case when r.kit_bib and r.bib_number = 'SUPERHERO' then 1 else 0 end)
from registrations r where r.id = p_reg
```

**`kit_check_items(p_reg, p_items)`** (replaced): 0038's checks in their order, `superhero` added to the known keys,
and then:

| Case | Answer |
|---|---|
| `superhero` not 0 or 1 | `<name>: SUPERHERO BIB is 0 or 1` |
| an adult with `superhero 1` | `<name> isn't a child runner: no SUPERHERO BIB` |
| a child with a T-shirt quantity over 0 | `<name> is a child runner: no T-shirt` |
| a child with bags over 0 | `<name> is a child runner: no kit bag` |

(A child with `bib 1` is already refused by 0038: `<name> has no BIB number`.)

**`kit_items_count(p_items)`** (replaced): 0038's sum plus `superhero`.

### Expo orders (choices D, F)

**`kit_build_lines(p_order, p_reg, p_status, p_items)`** (replaced): 0038's, plus `heroes_by_runner || {reg: items'
superhero}` next to the bags.

**`kit_order_edit(…)`** (replaced): 0038's, plus per runner `heroes_by_runner || {reg: superhero}`; the "empty" test
also counts heroes (`Nothing left in the order: cancel it instead` only when no line, no bag and no SUPERHERO BIB).

`kit_create_order` is not replaced: it reads `kit_default_items`, `kit_check_items`, `kit_items_count` and
`kit_build_lines`, which now carry `superhero`. A child-only order has no lines, so `kit_order_check_ready` makes it
ready at once (as today).

**`kit_expo_handover(p_event_id uuid, p_code text, p_bag_code text, p_bags int, p_hero_code text, p_heroes int,
p_runner_code text, p_admin text) → jsonb`**. 0038's `kit_handover` body, with `<n>` = the sum of
`heroes_by_runner` and `<stack>` = `KID-<station>`. Checks in this order:

| Case | Answer (`result`) |
|---|---|
| 0038's: no open order · not ready · wrong bag box · bag count | 0038's messages and results, unchanged |
| n > 0, no code learned | `no-hero-code`: `The SUPERHERO BIB code isn't learned yet: an admin learns it in Stock & desks` |
| n > 0, nothing scanned | `wrong-hero`: `Scan the SUPERHERO BIB`, hint `Scan the barcode on a SUPERHERO BIB once for each child.` |
| n > 0, another code | `wrong-hero`: `That isn't the SUPERHERO BIB code` (same hint) |
| `p_heroes` ≠ n | `hero-count`: `This order needs 2 SUPERHERO BIBs, not 1` (`1 SUPERHERO BIB`), same hint |
| the runner's QR, needed when the order has a line, a bag or a SUPERHERO BIB | 0038's `wrong-runner` messages |
| handed over | ok, `done`, `Handed over O-0123`, plus `heroes`, `heroesLeft` (the stack's count after) |

Writing, after 0038's pack lines: one order line per child with 1, kind `superhero`, bin `<stack>`, `done`, picked and
done now; `kit_stock_adjust(<stack>, -n)` when n > 0; then `kit_fulfil_order`, as 0038.

### Desk stacks (choice E)

**`kit_stock_threshold(p_event_id, p_kind)`** (replaced): 0037's, plus `superhero` → `hero_cap` (default 20).

**`kit_seed_hero_stacks(p_event_id) → int`**: when the event has a category with `bib_fixed_label = 'SUPERHERO'`,
adds `KID-<station>` (kind `superhero`, count 0) for each station with a current pigeonhole; deletes an empty
`KID-` stack of a station with none (its open alert resolved, as 0037 does for bags); runs `kit_stock_check` on each
`KID-` stack. Answers the number added.

**`kit_seed_stock(p_event_id)`** (replaced): 0037's, plus `kit_seed_hero_stacks`, counted in `added`.

**`kit_hero_stack_save(p_event_id uuid, p_cap int, p_admin text) → jsonb`**

| Case | Answer |
|---|---|
| cap null or not 1–10000 | `The stack size must be between 1 and 10000` |
| saved | ok, `Saved. Alert below 6 SUPERHERO BIBs` (the new level); every `KID-` stack re-checked; log `stock` |

### Corporate (choices H, I, L)

**`kit_corp_order_preview(p_event_id, p_group)`** (replaced): 0047's, with
- `noSize`: `r.kit_tshirt and r.bib_number is distinct from 'SUPERHERO' and <no size>`;
- the T-shirt counts read `items->'tshirt'`, which is now empty for a child;
- `superhero`: `count(*) filter (where (g.items->>'superhero')::int = 1)`, in the answer as `superhero`;
- `tasks` + 1 when `superhero > 0`.

**`kit_corp_order_create(…)`** (replaced): 0047's, plus a `superhero` need of `superhero` when over 0; task order
`tshirt, bib, superhero, bottle, bag, napkin, clip`.

**`kit_dispatch(p_event_id)`** (replaced): 0047's, with the corporate test `(case when t.kind = 'superhero' then 'bib'
else t.kind end) = any (p.specialties)`. Expo: unchanged.

**`kit_corp_to_come(p_order)`** (replaced): 0048's, with choice H's order.

**`kit_corp_short_report(…)`** (replaced): 0048's, `superhero` in the item list (`superhero` or `SUPERHERO BIB`, any
case, is read as `superhero`).

**`kit_stock_box_create(p_event_id, p_item, p_size, p_lot, p_count, p_for_expo, p_admin)`** (replaced): 0047's 7-input
one, `superhero` in the item list. The 6-input wrapper is unchanged.

---

### Task 1: The failing test

**Files:**
- Create: `supabase/tests/0049_child_runners_test.sql`

- [x] **Step 1: Write the test script**, in the pattern of the 0048 test (`pg_temp.chk`, `pg_temp.no`, `pg_temp.yes`,
  the live event, one `do` block, raise the report). Test rows use names starting `Test 0049`, the company
  `Test 0049 Co`, desk `TN`, station `T49`, picker `test0049-bib@test.local` (items `bib`) and
  `test0049-ts@test.local` (items `tshirt`). Other pickers of the event are paused for the run. Setup: a location, a
  zone, station `T49` (`kit_print_take`), the child category of the live event (fixed label `SUPERHERO`), a race
  category for adults with free BIB numbers found as the 0048 test finds them.

  It checks:
  1. **Shape:** the new columns (`kit_inv_items.code`, `kit_stock_settings.hero_cap` = 20 by default,
     `kit_orders.heroes_by_runner`); each item check accepts `superhero` (an insert into each table inside a
     sub-block that rolls itself back); 0038's 6-input `kit_handover` and 0037's 5-input `kit_stock_save_settings`
     still exist.
  2. **Item and code:** `kit_inv_item_name('superhero')` = `SUPERHERO BIB`; `kit_inv_item_save` with lots `{50,100}`
     ok, with weigh refused (`counted, not weighed`). `kit_hero_code_learn`: empty refused; `SB-000001` refused (our
     labels); the event's T-shirt M code (learned first) refused; an adult test runner's BIB number refused; `TEST
     0049 HERO` learned (`SUPERHERO BIB code learned`); again `Already learned`; `TEST 0049 HERO2` `replaced`; back to
     `TEST 0049 HERO`. `kit_tshirt_code_learn` with that code refused (`That is the SUPERHERO BIB code…`), with
     `KID-A` refused (our labels).
  3. **Kit items:** runners `Test 0049 Adult` (BIB, T-shirt M, bag ticked), `Test 0049 Kid` (child, all ticked, no
     size), `Test 0049 Kid Sized` (child, size M set), `Test 0049 Kid Off` (child, BIB unticked):
     `kit_default_items` = `{bib 1, tshirt {M:1}, bags 1, superhero 0}` / `{0, {}, 0, 1}` / `{0, {}, 0, 1}` /
     `{0, {}, 0, 0}`. `kit_check_items`: kid with T-shirt refused; kid with bags refused; adult with `superhero 1`
     refused; `superhero 2` refused; kid `{superhero 1}` fine. `kit_items_count` of the kid's items = 1.
  4. **Corporate preview and create:** company `Test 0049 Co` = 2 adults (corporate, T-shirt only: `kit_bib false`,
     `kit_bag false`, sizes M and L) and 3 children (corporate, one with a size set, one with BIB unticked). Preview:
     `noSize 0`, `superhero 2`, `tshirts {M 1, L 1}`, `tasks 2`, `canCreate true`. Create: ok, `2 tasks`; needs
     `tshirt M 1`, `tshirt L 1`, `superhero 2`; tasks in order T-shirt then SUPERHERO BIB.
  5. **Dispatch:** the T-shirt picker gets the T-shirt task, never the SUPERHERO task; the BIB picker gets the
     SUPERHERO task.
  6. **Packing like bottles:** a `superhero` stock box of 10 (`kit_stock_box_create`, put away), a For expo
     `superhero` box refused (`Only T-shirt boxes are set aside for the expo`). The BIB picker accepts: Whole box of
     the 10-box refused (`This box holds 10, only 2 are due: …`); new box, label, source, add 3 refused (`Only 2 more
     are due`), add 2 ok (`+2 SUPERHERO BIB: 2 of 2 packed`); close, manifest check, zone, drop: the task done. The
     T-shirt task packed and dropped too (the 0048 test's `pg_temp.box`): the order `ready`.
  7. **Short and top-up:** `kit_corp_short_report` `superhero` 3 refused (`Only 2 × SUPERHERO BIB have reached the
     desk`), 1 ok (`Short recorded: 1 × SUPERHERO BIB for Test 0049 Co`); `kit_corp_topup`: `a new SUPERHERO BIB
     task`; the order `picking`; the BIB picker is offered it.
  8. **Desk stack:** `kit_setup_desks(ev, {'TN'}, 3, 'test')` adds `KID-TN` (count 0, an open alert); a second run
     adds nothing. `kit_hero_stack_save` 0 refused, 20 ok (`Alert below 6 SUPERHERO BIBs`); `kit_stock_set KID-TN
     6`: no alert; 5: alert open; then 20.
  9. **Expo, a child alone:** `kit_create_order(ev, {kid}, 'TN')`: ok, the order `ready` at once, no task,
     `heroes_by_runner {kid: 1}`. `kit_expo_handover` with the code unlearned (`code` set null in the run):
     `no-hero-code`; code back. Then: no scan `Scan the SUPERHERO BIB`; `TEST 0049 HERO2` `That isn't the SUPERHERO
     BIB code`; 2 scans `This order needs 1 SUPERHERO BIB, not 2`; no runner QR refused (`Scan the runner's QR`);
     the right scans (lower case, spaces): ok, `heroes 1`, `heroesLeft 19`; a done `superhero` line at `KID-TN`; the
     kid checked in; the order `fulfilled`; `kit_reg_collected` true.
  10. **Expo, mixed:** `Test 0049 Bag Only` (adult, bag only) + `Test 0049 Kid 2` + `Test 0049 Kid 3` (children):
      ready at once; bags 1, heroes 2. `kit_expo_handover` with 1 bag and 2 SUPERHERO scans: ok; `BAG-TN` −1,
      `KID-TN` 17; 2 `superhero` lines and 1 `pack` line; all three checked in. `Test 0049 Kid Off` alone:
      `kit_create_order` refused (`Nothing to collect in this order`).
  11. **Order edit:** a child with a desk remark and a special remark in an expo order; the special task taken by
      an admin; `kit_order_edit` with `superhero 0` for the child and a bag-only adult's `bags 0`: refused
      (`Nothing left in the order: cancel it instead`); with only `superhero 0`: ok, `heroes_by_runner` 0.
  12. **Other registration BIB:** an `other` row in the child category with BIB ticked gets `SUPERHERO`; unticked,
      no BIB.
  13. **Rights:** every new or replaced function service role only.

  Expected once the migration exists: an error that starts with `TEST REPORT: 0 failed`.

  Written 7 Dec (95 checks). Differences from the list above, none of them a rule change:
  - Runners: `Test 0049 Kid 4` and `Test 0049 Bag Only 2` for section 11 (the section 9 and 10 runners are collected
    by then); the company's are `Test 0049 Co One`, `Co Two`, `Co Kid`, `Co Kid Sized`, `Co Kid Off`. Five adults take
    free BIBs `b0`…`b0+4`; children get `SUPERHERO` from the trigger (checked in setup).
  - 1: `hero_cap` is checked as the column default (`20`), not a row. Extra: the weigh check refuses a weighed
    `superhero` row, the code check refuses a code on `bottle`, and the shape inserts rolled back.
  - 2: extra: `KID-A` refused by `kit_hero_code_learn` too; the refusals store nothing; the log details (`learned`,
    `replaced (was TEST 0049 HERO)`); `SUPERHERO` itself learned (allowed) before going back to `TEST 0049 HERO`;
    saving lot sizes keeps the code.
  - 3: extra: a child with `bib 1` refused (0038's `has no BIB number`); the adult's items pass; the adult counts 3.
  - 4: the task order is checked with `kit_corp_to_come(o) = 'T-shirt, SUPERHERO BIB'`: both tasks come from one
    insert with the same `queued_at`, so time can't order them.
  - 5: the SUPERHERO task is moved 2 minutes up the queue, so the free T-shirt picker is passed over it (not just
    busy).
  - 6: extra: the drop message (`Task done: SUPERHERO BIB for Test 0049 Co`) and `kit_corp_what('superhero', null, 2)
    = '2 × SUPERHERO BIB'` (choice K).
  - 7: the short of 1 is typed ` Superhero BIB ` (the item's name, any case). Extra: the free T-shirt picker isn't
    offered the top-up; to come reads `SUPERHERO BIB`.
  - 8: the test first saves 40 / 30 / 30% with `kit_stock_save_settings`, so the levels don't depend on the live
    settings. Extra: stack size 10 gives `Alert below 3`; the T-shirt and bag settings are kept; the log row. `BAG-TN`
    is set to 30 for section 10.
  - 9: extra: the refusals changed nothing.
  - 10: extra: 1 SUPERHERO scan for 2 children refused (`This order needs 2 SUPERHERO BIBs, not 1`).
  - 11: extra: the refused edit changed nothing; a bag for the child refused in the edit.
  - 12: also checks each row's `kit_default_items`.
  - 13: 21 functions. A missing function counts as failing instead of stopping the test (`to_regprocedure` first).

- [x] **Step 2: Run it before the migration exists, to see it fail** (expected: `column "code" does not exist` or
  `function kit_hero_code_learn(…) does not exist`).

  Result 7 Dec (PGlite, 0001–0048): `column "code" of relation "kit_inv_items" does not exist` (section 2, the first
  use of the column). A scratch copy that stops after section 1 gave: setup PASS; each of the 8 inserts refused by
  that table's current check (`kit_inv_items_item_check`, `kit_stock_boxes_item_check`, `kit_order_needs_item_check`,
  `kit_box_lines_item_check`, `kit_order_shorts_item_check`, `kit_tasks_kind_check`, `kit_order_lines_kind_check`,
  `kit_stock_kind_check`), so after 0049 they test the new lists and nothing else. The weigh check passes before
  0049 only because the item check refuses the row first.

### Task 2: Migration 0049

**Files:**
- Create: `supabase/migrations/0049_child_runners.sql`

- [x] **Step 1: Read the constraint names** on PGlite (see "Constraint names" above), then write the migration:
  header comment (what changes; choices A–O in short; "Safe to re-run. Service role only."), `begin;`, the data
  section, the functions, the backfill and stacks, the revoke/grant loop, `commit;`.

  Result 7 Dec (PGlite, 0001–0048): every item and kind check already has the name the plan gives
  (`kit_inv_items_item_check`, `kit_stock_boxes_item_check`, `kit_order_needs_item_check`, `kit_box_lines_item_check`,
  `kit_order_shorts_item_check`, `kit_tasks_kind_check`, `kit_order_lines_kind_check`, `kit_stock_kind_check`: one
  column, so Postgres named them after it). The one unnamed check is 0046's weigh check, `kit_inv_items_check1`
  (`CHECK (((NOT weigh) OR (item <> ALL (ARRAY['tshirt'::text, 'bib'::text]))))`; `kit_inv_items_check` is the
  unit_g one and stays). The migration's first `do` block drops, per table, every check whose
  `pg_get_constraintdef` matches `^CHECK \(\(item = ANY \(ARRAY\[` (or `kind`, or the weigh pattern), then adds the
  named one. Small additions to the plan's function list, none a rule change: `kit_expo_handover` looks only at
  `kind = 'expo'` orders (a corporate order code can't match it); a stack size whose level is 1 reads `1 SUPERHERO
  BIB`; the short form's ` Superhero  BIB ` is read with runs of spaces folded; the KID- stacks are seeded in a `do`
  block (`perform`), so the SQL editor still answers `Success. No rows returned`.
- [x] **Step 2: Run the 0049 test on PGlite.** Expected: `TEST REPORT: 0 failed`. Fix the migration (not the test),
  unless the test is wrong against this plan; write any such case here. Prove the test can fail: a copy with one
  expected message changed gives `1 failed`.

  Result 7 Dec: `TEST REPORT: 0 failed`, 95 PASS lines, on the first run; the test is unchanged. A copy with
  `That isn't the SUPERHERO BIB code` changed to `That is not …` gave `1 failed` (`FAIL handover: another code`).
  Extra check (not in the test): 0001–0048, then desks A and B and an open expo order with a child and an adult, then
  0049: the order's `heroes_by_runner` = child 1, adult 0; `KID-A` and `KID-B` added at 0 with open alerts; Raigarh
  (no desks) none.
- [x] **Step 3: Run the earlier tests that still run**: 0030, 0035, 0037, 0038, 0040, 0042–0048. Expected, as after
  0048: 0030 = 9 failed, 0035 = 4, 0042 = 1, 0046 = 2 (the same checks by name), the rest 0. 0041 doesn't run (it
  calls a `kit_handover` that 0042 dropped). Write any change here with the reason. 0037 and 0038 matter most:
  they call the replaced `kit_seed_stock`, `kit_default_items`, `kit_build_lines` and `kit_order_edit`.

  Result 7 Dec: 0030 = 9 failed, 0035 = 4, 0042 = 1, 0046 = 2; 0037, 0038, 0040, 0043, 0044, 0045, 0047, 0048 = 0.
  The FAIL names of 0030, 0035, 0042 and 0046 are the same with and without 0049 (`diff` of the two runs: none).
- [x] **Step 4: Run the migration twice** to prove it re-runs, then the 0049 test again: `0 failed`.

  Result 7 Dec: 0001–0049, then 0049 again, then the test: `TEST REPORT: 0 failed`.

### Task 3: Shared types and loaders

**Files:**
- Modify: `src/lib/corporate-shared.ts`, `src/lib/inventory-shared.ts`, `src/lib/inventory.ts`, `src/lib/expo.ts`,
  `src/lib/corporate.ts`, `src/lib/corporate-handover.ts`, `src/app/(app)/admin/(protected)/kit/expo-client.ts`,
  `.../kit/picker/steps.ts`

- [x] **Step 1: Corporate items apart from picker items.** `PICKER_ITEMS` (`corporate-shared.ts:9`) is also the list
  of picker specialties (`admin-auth.ts`, the volunteers route, `PickerStation`, `VolunteersCard`), so `superhero`
  does **not** join it (choice I: no new specialty). New: `CORP_ITEMS = [...PICKER_ITEMS, "superhero"] as const`,
  `CorpItem`, `isCorpItem`. `CORP_ITEM_NAME`, `NOUN` and `CORP_ITEM_ORDER` become `Record<CorpItem, …>` / `CorpItem[]`
  with `superhero`: `SUPERHERO BIB`, `["SUPERHERO BIB", "SUPERHERO BIBs"]`, and the order `tshirt, bib, superhero,
  bottle, bag, napkin, clip` (SQL choice H). A new `CORP_ITEM_LABEL` (`PICKER_ITEM_LABEL` + `superhero: "SUPERHERO
  BIB"`) replaces `PICKER_ITEM_LABEL` wherever a corporate item is named (`CorporateOrders.tsx:188`,
  `HandoverStation.tsx:30` and `:369`, `ShortForm.tsx:72-76`, `CorporateTask.tsx:156`). `SHORT_ITEMS` gains
  `superhero`. Corporate task and line types use `CorpItem`. `corpStep` is unchanged: every item but `bib` takes the
  count path. `PICKER_FOR: Record<CorpItem, PickerItem>` (`superhero → bib`, the rest themselves) names the specialty
  that serves a task.

  Result 7 Dec: as written. `CORP_ITEMS`, `CorpItem`, `isCorpItem`, `CORP_ITEM_LABEL`, `PICKER_FOR` added;
  `CORP_ITEM_NAME`, `NOUN`, `itemNoun` and `CORP_ITEM_ORDER` take `CorpItem`; `CorpLine`, `CorpTaskView`,
  `CorpOrderLine`, `CorpOrderTask`, `HandoverLine`, `HandoverOrderView.totals` / `itemsToCome` use `CorpItem`.
  `SHORT_ITEMS` lists `superhero` second (`tshirt, superhero, bag, …`), so the short form shows it next to T-shirt.
  `PICKER_ITEMS` unchanged. The screens' `PICKER_ITEM_LABEL` → `CORP_ITEM_LABEL` swaps are left to Tasks 5–6 (the
  tsc errors below).
- [x] **Step 2: `corporate.ts` and `corporate-handover.ts`:** `isPickerItem` filters on corporate tasks, needs and
  lines become `isCorpItem` (`corporate.ts:146`, `:387`; `corporate-handover.ts:213`). "Waiting: no active picker has
  <item>" (`corporate.ts:396-399`) names `PICKER_ITEM_LABEL[PICKER_FOR[item]]`, so a SUPERHERO task says `BIB`.
  `CorpPreview` gains `superhero?: number`.

  Result 7 Dec: as written. Also the Kit page's "able" test (`corporate.ts:397`) asks for `PICKER_FOR[item]`, so a
  queued SUPERHERO task reads "Waiting for a free picker" (not stuck) when a BIB picker is active, as kit_dispatch
  serves it.
- [x] **Step 3: `inventory-shared.ts` / `inventory.ts`:** `INV_ITEMS` and `CREATE_ITEMS` gain `superhero`, `ITEM_NAME`
  gains `SUPERHERO BIB`. `loadInvItems` reads `code`; a new `loadHeroCode(eventId)` gives the code or null (from the
  `superhero` row).

  Result 7 Dec: as written; `superhero` comes after `bib` in `INV_ITEMS` and after `tshirt` in `CREATE_ITEMS`.
  `InvItemSetup` gains `code`. `loadHeroCode` reads the `superhero` row (null before 0049 or when not learned).
- [x] **Step 4: `expo.ts`:** `RunnerItems` gains `superhero: 0 | 1`; `defaultItems` (`:108-121`) mirrors choice C
  (a child: no T-shirt even with a size, `superhero` = BIB ticked). `TaskKind` gains `"superhero"` (corporate offers
  reach the picker with that kind), and `KIND_LABEL` (`expo.ts:20` and `expo-client.ts:6`) and `steps.ts`'s `NOUN`
  gain it. `DeskOrder` gains `heroesNeeded` (the sum of `heroes_by_runner`, next to `bagsNeeded` at `:359-362`) and
  `heroCode` (`loadHeroCode`). Stock: the `"tshirt" | "bag"` unions (`:244-255`, `:438`, `:460`, `:487`) gain
  `"superhero"` (cartons stay `"tshirt" | "bag"`); `StockSettings` gains `heroCap` (default 20, read from
  `hero_cap`); `stockThreshold` and `loadStock`'s cap use it for `superhero`. `loadDeskBoard` sets `heroStack`
  (`KID-<station>`) next to `bagBox`. A helper `heroStackCode(station)`.

  Result 7 Dec: as written, with these details:
  - `superhero` isn't a picker specialty, so it doesn't join `ExpoKind`: a new `PickerTaskKind = ExpoKind |
    "superhero"` (a task a picker is offered) and `TaskKind = PickerTaskKind | "special"`. `PickerTask.kind`, both
    `KIND_LABEL`s, `steps.ts`'s `NOUN` / `itemCount` / `takeWhat` and the order-line kind types use it.
  - The desk's runner card hides a child's T-shirt size (`tshirt` null for BIB `SUPERHERO`), as `defaultItems` does.
  - `toDeskOrder` lists a child with a SUPERHERO BIB among the order's runners (they have no line until handover,
    like a bag-only runner), so their QR completes the handover.
  - `heroCode` is read once per board or lookup (`toDeskOrders(rows, heroCode)`).
  - A `StockKind` type and `stockCap(settings, kind)` helper; `loadStock` sorts `KID-` stacks after the bag boxes.
    `loadStockSettings` selects `*`, so the T-shirt and bag settings still load if `hero_cap` were missing.
  - The cartons (`CartonBatch`, the batch rows, `CartonLabel`: the plan's `:487`) stay `"tshirt" | "bag"`.
- [x] **Step 5: special tasks:** the items built at `expo.ts:702-706` carry `superhero` from `heroes_by_runner`.

  Result 7 Dec: as written; the query reads `heroes_by_runner`, and a child in it is one of the task's runners.

  Checks 7 Dec: `npx eslint` on the 8 files: clean. `npx tsc --noEmit`: 11 errors, all in screens Tasks 5–7 rewrite:
  `InboundStation.tsx:22` (Task 5); `CorporateOrders.tsx:188,450`, `HandoverStation.tsx:38,50,88,369`,
  `ShortForm.tsx:74`, `CorporateTask.tsx:156`, `PickerStation.tsx:339` (Task 6); `ItemEditor.tsx:35` (Task 7).

### Task 4: The API

**Files:**
- Modify: `src/app/api/admin/kit/expo/route.ts`, `src/app/api/admin/kit/inventory/route.ts`,
  `src/app/api/admin/registrations/other/route.ts`

- [x] **Step 1: expo route.** `fulfil` takes `heroCode` (nullable) and `heroes` (0–20) as well, and calls
  `kit_expo_handover`. A body without `heroes` answers `This screen is out of date: reload it` (as a missing
  `runnerCode` does today). `runnerItems` (zod, `:45-50`) gains `superhero: 0 | 1` (optional, default 0). New admin
  action `hero-stack` (`cap` 1–10000) → `kit_hero_stack_save`. The picker zod enums (`:43`, and the volunteers
  route's `:34`) don't change.

  Result 7 Dec: as written. A body without `heroes` joins the missing `runnerCode` / `bags` check, with today's
  message, `This screen is out of date: reload the page` (one message for one case; the plan's "reload it" was the
  same intent). `heroCode` is trimmed, up to 200 characters, nullable. `hero-stack` is admin only (in no role's
  list). Until Task 5 the desk screen sends no `heroes`, so its handover answers "out of date": nothing is pushed
  before then.
- [x] **Step 2: inventory route.** New admin action `hero-learn` (`code`) → `kit_hero_code_learn`; `inv-setup`
  returns `heroCode`.

  Result 7 Dec: as written; `hero-learn` is a setup action (admins only).
- [x] **Step 3: Other registrations route** (choice M). The category check at `:61-73` accepts this event's
  categories that aren't hidden **or** whose `bib_fixed_label` is `SUPERHERO`. For a person in that category the
  route saves `tshirt_size` null, `kit_tshirt false`, `kit_bag false`, and ignores a phone, gender or size sent. It
  keeps `kit_bib`, the name, the email and the remarks. The insert is otherwise unchanged (`paid`, `other`, ₹0, `expo`).

  Result 7 Dec: as written. The check reads `hidden_from_picker` and `bib_fixed_label` of the chosen categories; a
  hidden category without the label is still refused (`A chosen category isn't one of this event's races`). The
  WhatsApp check looks at the saved rows, so a child's ignored phone sends nothing. A phone sent for a child must
  still be a valid number to pass the form check (the Task 7 form sends none).

  Checks 7 Dec: `npx eslint` on the 3 routes (and Task 3's files): clean. `npx tsc --noEmit`: the same 11 screen
  errors as after Task 3, none in a route or `src/lib`.

### Task 5: The expo desk and Stock & desks

**Files:**
- Modify: `src/app/(app)/admin/(protected)/kit/desk/DeskStation.tsx`, `.../kit/stock/StockAdmin.tsx`,
  `.../kit/stock/InventoryAdmin.tsx`, `.../kit/inbound/InboundStation.tsx`, `.../kit/restock/RestockStation.tsx`,
  `.../kit/floor/FloorBoard.tsx`

- [x] **Step 1: Handover steps** (`HandoverModal`, `:614-777`): `hole → bags → heroes → runner`. The heroes step shows
  only when `heroesNeeded > 0`: "Scan the SUPERHERO BIB once for each child: 1 of 2". A scan equal to `heroCode`
  (upper, trimmed) counts. Another code reads `That isn't the SUPERHERO BIB code`. With no code learned the step reads
  `The SUPERHERO BIB code isn't learned yet: an admin learns it in Stock & desks`, and the handover can't go on. The
  runner step always needs the QR now (the "child runner alone" skip at `:677` goes, choice D). `handOver` sends
  `heroCode` and `heroes`, and lowers the `KID-` pill's count. The steps list reads `Pigeonhole · Bags 1 · SUPERHERO
  BIBs 2 · Runner`. No runner name on the heroes step.

  Result 7 Dec: as written. The steps list keeps its sentence form ("Scan pigeonhole A1", "Scan bag box BAG-A for each
  bag (0 of 1)", "Scan the SUPERHERO BIB once for each child: 0 of 2", "Scan the runner's QR to hand over"), and the
  subtitle names what to take: `1 kit bag from BAG-A · 2 SUPERHERO BIBs from KID-A`. With no code learned the step
  reads the no-code message in red and a red banner replaces the scan box, so the handover stops there. Extra wrong-scan
  answers: the bag box at the SUPERHERO step (`All 1 bag already scanned`), the SUPERHERO code at the runner step
  (`All 2 SUPERHERO BIBs already scanned`). Also: the desk's first scan refuses `KID-A` and the SUPERHERO code (`… isn't
  a runner or a pigeonhole`); the New order card reads `SUPERHERO BIB` for a child instead of "No T-shirt"; the
  done banner adds `2 SUPERHERO BIBs from KID-A`. The desk's "Review and create" still loses a child's SUPERHERO BIB
  until Task 7 Step 3 fixes `cleanItems` (it is the `ItemEditor.tsx:35` tsc error, so it can't ship unfixed).
- [x] **Step 2: Desk pills:** next to `BAG-A: 12 bags`, `KID-A: 14 SUPERHERO BIBs` (orange with `· restock called`
  below the level), only when the desk has a `KID-` stack.

  Result 7 Dec: as written (`KID-A: 1 SUPERHERO BIB` when 1).
- [x] **Step 3: Stock & desks** (`StockAdmin.tsx`): `DesksCard` text adds "and a SUPERHERO stack (KID-A) when the
  event has child runners". `SettingsCard` gains **SUPERHERO BIBs per desk stack** with its own **Save** (action
  `hero-stack`), since 0037's settings save is unchanged. `StockTable` lists `KID-` stacks with **Set** (the count
  until Part 4).

  Result 7 Dec: as written. The stack size field shows the alert level with the saved %, and its Save is off until the
  number changes. `StockTable` needed no change: it lists every `kit_stock` row, `KID-` stacks included, with Set.
- [x] **Step 4: Items and codes** (`InventoryAdmin.tsx`): the Items card gets a SUPERHERO BIB row (lot sizes; Weigh
  disabled, as for T-shirt and BIB at `:164`). The codes card gets **SUPERHERO BIB code**: the learned code (or
  "Not learned yet") and a `ScanInput` → `hero-learn`, with the answer in the banner.

  Result 7 Dec: as written. The codes card is now titled "Item codes": T-shirt sizes, then a SUPERHERO BIB code
  section. The Items text says SUPERHERO BIBs are counted, not weighed; the item name column is a little wider for
  `SUPERHERO BIB`. The page and `inv-setup` both pass `heroCode`.
- [x] **Step 5: Inbound** (`InboundStation.tsx:22`): `PICK_NAME` gains `superhero: "SUPERHERO BIB"`; no size, no For
  expo.

  Result 7 Dec: as written; size and For expo were already T-shirt only.
- [x] **Step 6: Restock and floor:** `levels()` (`RestockStation.tsx:264-266`) and `FloorBoard`'s stock rows handle
  `superhero` (cap `heroCap`, noun "SUPERHERO BIBs"), so a `KID-` row shows its count. Refilling from it is Part 4.

  Result 7 Dec: as written; the cap already came from `loadStock` (Task 3). A `KID-` alert says "Add SUPERHERO BIBs,
  then an admin sets its count in Stock & desks" on the restock board (not "Scan a carton + this box") and on the
  floor board, since no carton refills it before Part 4.

  Checks 7 Dec: `npx eslint` on the 7 changed files (the 6 above and `stock/page.tsx`): clean. `npx tsc --noEmit`:
  10 errors, all in Task 6 screens (`CorporateOrders.tsx:188,450`, `HandoverStation.tsx:38,50,88,369`,
  `ShortForm.tsx:74`, `CorporateTask.tsx:156`, `PickerStation.tsx:339`) and `ItemEditor.tsx:35` (Task 7). Not
  browser-checked yet (Task 9).

### Task 6: Corporate screens

**Files:**
- Modify: `src/app/(app)/admin/(protected)/kit/CorporateOrders.tsx`, `.../kit/picker/CorporateTask.tsx`,
  `.../kit/picker/PickerStation.tsx`, `.../kit/handover/ShortForm.tsx`, `.../kit/handover/HandoverStation.tsx`

- [x] **Step 1: Preview** (`CreateOrderButton`, `:101-141`): a row **SUPERHERO BIBs** `3 (children)` after T-shirts,
  shown when over 0. The tasks line counts it.

  Result 7 Dec: as written. The tasks number is the SQL's (`tasks` + 1 for SUPERHERO); its line adds
  "(SUPERHERO BIB: a BIB picker)" when there are children, since no picker has a SUPERHERO item. The route passes the
  preview through, so no route change.
- [x] **Step 2: Picker:** the SUPERHERO task takes the count path (`CorporateTask.tsx:213`): "Scan a stock box (SB-…):
  type the quantity below", Whole box as for bottles, named `SUPERHERO BIB` via `CORP_ITEM_NAME`. The offer card and
  task header say `SUPERHERO BIB`, with the **Top-up** pill when it applies.

  Result 7 Dec: the count path, Whole box, box lines (`CORP_ITEM_NAME`) and the Top-up pill already worked by item;
  only the header (`CorporateTask.tsx:156`) changed, to `CORP_ITEM_LABEL` (the plan's Task 3 swap; it keeps "Bib
  clips" for the other items). The offer card (`PickerStation.tsx`) reads `SUPERHERO BIB · O-…` (`KIND_LABEL`) and
  `2 SUPERHERO BIBs` (`isCorpItem` in place of `isPickerItem`, which showed the bin count, 0). The "not my item"
  test stays expo only; its `includes` reads the kind as a string, since only a corporate task is `superhero`.
- [x] **Step 3: Short form and handover desk:** the form's item list gains SUPERHERO BIB (no size). What to count
  shows a `SUPERHERO BIB` row (Due · Handed over before · In this part · Still to come), and box lines read `2 ×
  SUPERHERO BIB`.

  Result 7 Dec: as written. `ShortForm` lists `SHORT_ITEMS` by `CORP_ITEM_LABEL` (SUPERHERO BIB second); size only for
  T-shirt, as before. `HandoverStation`'s `itemText` takes `CorpItem` and `CORP_ITEM_LABEL`, so What to count, box
  lines, shorts and "Still being packed" read it. Both short routes (desk and Kit page) take any item string and
  `kit_corp_short_report` reads it: no route change.
- [x] **Step 4: Kit page order card:** the task pills and lines name it via `CORP_ITEM_NAME` (no other change).

  Result 7 Dec: the lines already used `CORP_ITEM_NAME`; the item heading over the pills and the shorts' text use
  `CORP_ITEM_LABEL` (as Task 3 listed `CorporateOrders.tsx:188` and `:450`), so the other items read as before.

  Checks 7 Dec: `npx eslint` on the 5 files: clean. `npx tsc --noEmit`: 1 error, `ItemEditor.tsx:35` (Task 7).

### Task 7: Registrations and the exceptions desk

**Files:**
- Modify: `src/app/(app)/admin/(protected)/registrations/OtherRegistrationButton.tsx`,
  `.../registrations/EditRegistrationButton.tsx`, `src/app/api/admin/registrations/[id]/route.ts`,
  `.../kit/ItemEditor.tsx`, `.../kit/exceptions/ExceptionsDesk.tsx`, `src/lib/kit.ts`

- [x] **Step 1: Other form** (choice M): the Race select (`:183-189`) adds **Child Runner (Below 12)** (the
  category whose `bib_fixed_label` is `SUPERHERO`; `races` at `:54` keeps it). For a child the person's card shows
  name, email, remarks and the BIB tick, labelled "SUPERHERO BIB". Phone, gender, T-shirt size and the T-shirt and bag
  ticks are hidden and sent as none.

  Result 7 Dec: as written. The page already passes every active category (hidden ones too), so only `races` changed.
  The hidden fields keep what was typed while hidden (switching back to a race shows them again), but a child is sent
  as phone, gender and size `""` and both ticks false. A child's card notes "A child runner gets a SUPERHERO BIB
  only: no T-shirt, no kit bag"; "Nothing to collect" shows when the SUPERHERO BIB is unticked. The intro says a child
  runner gets SUPERHERO.
- [x] **Step 2: Edit registration:** today "child" means `hidden_from_picker && payment_method !== "other"`
  (`[id]/route.ts:159`, `EditRegistrationButton.tsx:50-52`, also `manual-payment.ts:51`, `bulk-registration-schema.ts:183`).
  Read those places first. In the edit screen and its route, a row in the child category counts as a child whatever
  its payment method: the same short form, and "Can't switch a registration into Child Runner" and "Child Runner's
  category can't be changed" apply. Manual payment and bulk import are unchanged (an Other row never reaches them).

  Result 7 Dec: read all four. `manual-payment.ts:51` (hidden category = name only) and the bulk schema (category name
  = Child Runner) are unchanged. Route and screen: child = the category's `bib_fixed_label` is `SUPERHERO`, **or**
  0038's rule (hidden and not Other), so online children are as before and an Other row in the child category is now
  a child. The screen finds the label in its `categories` (every active one), so the list query is unchanged. For an
  Other child the route's Other branch finds no phone, gender, city or size (the child schema drops them), and moving
  into or out of the category is refused by the two existing messages. Extra, for choice N: a child's kit ticks show
  only **SUPERHERO BIB** (the BIB tick) with "A child runner gets a SUPERHERO BIB only…"; the T-shirt and bag ticks
  are hidden and not sent, so they stay as stored (they no longer change a child's kit).
- [x] **Step 3: `ItemEditor`** (choice N): for a child (`bib === "SUPERHERO"`) one stepper, **SUPERHERO BIB** 0–1; no
  BIB, T-shirt or bag rows. `itemsSummary` and `itemCount` count it ("SUPERHERO BIB").

  Result 7 Dec: as written. `cleanItems` keeps `superhero`, so the desk's "Review and create" and the special task
  edit no longer drop a child's SUPERHERO BIB (the `ItemEditor.tsx:35` tsc error). The default for a runner with no
  items has `superhero: 0`.
- [x] **Step 4: Exceptions desk:** `searchDeskRunners` (`kit.ts:98-150`) returns `child` and `kitBib`. A child's
  card shows the pill `SUPERHERO BIB` (or `SUPERHERO BIB: not ticked`) in place of the T-shirt line, and no "No bag
  packed" note.

  Result 7 Dec: as written. `child` = BIB `SUPERHERO` **or** the category's label is `SUPERHERO` (an Other child
  with BIB unticked has no BIB number, and is the one case for "not ticked"). The pill is blue (info); "not ticked"
  red. The T-shirt part of the line under the name goes for a child, and Swap T-shirt is off for a child (no T-shirt
  in their kit, even with a size set).

  Checks 7 Dec: `npx eslint` on the 6 files (the 5 above and `kit.ts`): clean. `npx tsc --noEmit`: 0 errors.

### Task 8: App checks

- [x] **Step 1:**
```bash
cd "e:/GitHub/Cloned Repo/TGCG"
npx tsc --noEmit
npx eslint <every changed or new file> --max-warnings=0
npx next build --webpack
```
Then `grep -rn '"tshirt" | "bag"' src/lib src/app` and check each hit is a carton type. `npx eslint src` fails only
on the pre-existing `src/site/` errors, so lint changed files by path.

  Result 7 Dec: `npx tsc --noEmit`: 0 errors. `npx eslint --max-warnings=0` on all 29 changed `src/` files (19 from
  Tasks 3–5, 10 from Tasks 6–7; no new file): clean. `npx next build --webpack`: exit 0, no warning or error in the
  log. The grep finds 6 hits: `StockKind` (`expo.ts:460`, the desk stock kinds, already with `superhero`) and the
  cartons, `CartonBatch` (`expo.ts:515`), its batch row (`:534`), `CartonLabel` (`:549`) and `CartonsCard`'s kind
  (`StockAdmin.tsx:240`, `:266`). None is missing `superhero`.

### Task 9: Browser checks (local, prod data)

Use `localhost`, not `127.0.0.1`. Production data is read only through the app's own API. Test rows are named so
they can be found and deleted. Mock the OTP routes.

- [x] **Step 1 (before 0049 is applied):** Stock & desks, the desk, the Kit page and Other registrations load and say
  "Run migration 0049 first" where they need it, not a crash.

  Result 7 Dec: 0049 was already applied (Task 10), so this checked that the four screens load on production data
  with 0049 in place: all four return 200 with no console error. Stock & desks lists the SUPERHERO BIB item (Weigh
  off), the SUPERHERO BIB code card ("Not learned yet"), `KID-A`, `KID-B`, `KID-C` (count 0, "Below 6: restock
  called") and the stack-size field ("below 6 SUPERHERO BIBs"). Desk A shows `BAG-A: 0 bags · restock called` and
  `KID-A: 0 SUPERHERO BIBs · restock called`. Other Registration offers Child Runner (Below 12); picking it hides
  phone, gender, size and the T-shirt and bag ticks, and the tick reads SUPERHERO BIB. No write.
- [x] **Step 2 (after the user applies 0049; Task 10), with the user's yes before any write:**
  1. Stock & desks: learn the SUPERHERO code (the user scans a real SUPERHERO BIB, or a test code `TEST0049HERO`),
     set `KID-A` to 20, the stack size 20 (alert below 6).
  2. Other registration: `Test 0049 Kid` (Child Runner, BIB ticked): the card hides phone, size and the T-shirt and
     bag ticks; the row's BIB is `SUPERHERO`; the edit screen shows the child form.
  3. Expo desk A: an order for `Test 0049 Kid` is ready at once; handover: pigeonhole, a wrong code refused, the
     SUPERHERO code once, the runner's QR: handed over, `KID-A` 19, the kid checked in. No runner name on the
     SUPERHERO step.
  4. Corporate: `Test 0049 Co` = 1 adult + 2 children (bulk import, the company's POC name). Preview reads
     `SUPERHERO BIBs 2 (children)` and Create order works. A BIB picker tab is offered the SUPERHERO task, which is
     packed from a test SUPERHERO stock box (inbound) by count and dropped. The desk's What to count reads `SUPERHERO
     BIB`; a short of 1 SUPERHERO BIB; Make top-up gives a new SUPERHERO BIB task.
  5. Exceptions desk: the kid's card shows `SUPERHERO BIB`.

  Result 7–8 Dec, on production through the local app, each write after the user's yes:
  1. Learned `TEST0049HERO` (`SUPERHERO BIB code learned`); `KID-A set to 20` ("OK (alert below 6)"). The stack size
     was already 20 (alert below 6), so it wasn't saved again.
  2. Other Registration `Test 0049 Kid` (TGCG-3029, booking TGCG-G-2859): BIB `SUPERHERO`, no WhatsApp. The card hid
     phone, gender, size and the T-shirt and bag ticks; the edit screen showed the child form (one SUPERHERO BIB
     tick, no phone or size). The Other route sets the POC to the signed-in admin, as it has since 0038.
  3. Desk A: O-0034 ready at once in A1, 0 tasks. The review showed one SUPERHERO BIB stepper. Handover: A1, then a
     wrong code (`That isn't the SUPERHERO BIB code`), `test0049hero` once (`SUPERHERO BIB 1 of 1 ✓`), the QR
     TGCG-3029: `Handed over O-0034`, `KID-A: 19 SUPERHERO BIBs`, the kid checked in. The SUPERHERO step shows no
     name; the modal's runner card above it (0038's "check the name and BIB") still does, as for every order.
  4. **Changed from the plan:** `Test 0049 Co` was made with Other Registration (TGCG-3433 adult, 6KM, T-shirt M
     only; TGCG-3434 and TGCG-3435 children; booking TGCG-G-3254), then each POC edited to `Test 0049 Co`, then
     Make corporate. Bulk import would have sent the adult a WhatsApp, taken a race seat and a race BIB, and counted
     in the money totals. Preview: `SUPERHERO BIBs 2 (children)`, `T-shirts M 1`, `Tasks 2 … (SUPERHERO BIB: a BIB
     picker)`; Create: `O-0035 created for Test 0049 Co: 2 tasks`. Setup for packing (prod had none): location
     LOC-0014 `Test 0049 Shelf`, zone Z-01 (small), print station T49 (no printer; jobs wait). Inbound (`/v`, SUPERHERO
     BIB: no size, no For expo): SB-000043, 10, put away. Picker (BIB only): offered `SUPERHERO BIB · O-0035 ·
     2 SUPERHERO BIBs`, no runner names; KB-001366, label check, Count into this box, SB-000043, 3 refused (`Only 2
     more are due`), 2 added (`+2 SUPERHERO BIB: 2 of 2 packed`, SB 8 left), close, MF-001366-1, check, drop in Z-01:
     `Task done: SUPERHERO BIB for Test 0049 Co`. Handover desk What to count: `SUPERHERO BIB · 2 · 0 · 2 · 0`, box
     line `2 × SUPERHERO BIB`. Short 1 × SUPERHERO BIB (`Short recorded…`); Make top-up: `a new SUPERHERO BIB task`,
     `2 of 3 packed`; the BIB picker was offered it with the **Top-up** pill, then paused (offer back to the queue).
  5. Exceptions desk: TGCG-3029 and both corporate children show the `SUPERHERO BIB` pill, no T-shirt.

  Fixed on the way: the desk review footer read "1 items in total" (now "1 item"), and the exceptions desk offered
  **Mark collected** to an expo runner whose desk order was handed over, adults too (it only knew the old bag box).
  `searchDeskRunners` now asks `kit_reg_collected` for paid expo runners; the kid's card reads "Kit already
  collected." Left as found (pre-0049): the Other form's persons 2+ have unlabelled fields (TextField ids repeat),
  and long waits read as minutes, e.g. "6075:11 ago".

  Checks 8 Dec after the fixes: `npx tsc --noEmit` 0 errors; `npx eslint --max-warnings=0` on the 29 changed `src/`
  files: clean; `npx next build --webpack`: exit 0.
- [x] **Step 3: Clean up:** a SQL block for the user, written at the time with the codes made: clear
  `kit_handover_codes.handover_id` first, delete stock boxes before their order, then lines, manifests, needs,
  shorts, tasks, boxes, the order, the test runners (the delete-registration archive rule applies), the learned code
  if it was a test code, and `KID-` counts set back.

  Result 8 Dec: written, not yet run (the user runs it). One `do` block with guards, in foreign-key order: handover
  codes and handovers, the order box KB-001366 (lines and manifest cascade), pickers' `current_task_id`, zone Z-01,
  both orders O-0034 and O-0035 (tasks, lines, needs, shorts, order runners cascade), then SB-000043 (after the box
  lines that point at it, so not before the order as first written), LOC-0014, print station T49 and its jobs, then
  TGCG-3029 (checked in, so `checked_in` is cleared first), 3433, 3434, 3435 through `delete_registration`; the code
  `TEST0049HERO` cleared, `KID-A` set to 0 with `kit_stock_set` (its alert opens, as before), and the user's picker
  items back to all six. kit_log lines and the two empty booking groups stay as history. A check query follows.

### Task 10: Production (the user)

- [x] **Step 1:** the user applies 0049. Expected: `Success. No rows returned` (and `KID-` stacks for the desks
  already set up, count 0, with their alerts).
- [x] **Step 2:** the user runs the 0049 test. Expected: `TEST REPORT: 0 failed`.

  Result 7 Dec: the user applied 0049 to production and ran the test: `TEST REPORT: 0 failed`.

  0049 drops nothing. The live app still calls 0038's `kit_handover`, which stays, so applying 0049 before the push
  changes nothing on the live desk. The one live change before the push: a child's kit items lose a T-shirt that
  had a size set. That is the rule the spec asks for.

### Task 11: Spec and memory

- [x] **Step 1:** `docs/child-runner-kit-design.md`: status "approved 7 Dec 2026". `docs/inventory-and-corporate-
  orders-design.md` section 16: Part 4 is 0050, and a row for 0049 (child runners).

  Result 8 Dec: as written. The child spec's status also links this plan and notes 0049 applied (7 Dec) and the
  browser checks passed (8 Dec). Section 16 gets a "Child runners · 0049" row before Part 4 (now 0050, its refills
  covering `KID-` stacks too) and a line saying why Part 4 moved. No other doc names 0049 as Part 4.
- [x] **Step 2:** update the backlog memory: 0049 status.

  Result 8 Dec: done. The Task 9 cleanup was run by the user on 8 Dec (as expected; the Deleted registrations page
  lists the 4 test runners with the Task 9 reason).

### Task 12: Commit and push (on the user's go-ahead only)

- [x] **Step 1: Commit**: the migration, the test, this plan, both specs, and every changed `src/` file by path
  (not `.taste-skill/` or `shots/`). Message `0049: child runners: SUPERHERO BIB in corporate orders, desk stacks
  and Other registrations`, with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- [x] **Step 2: Push** (deploys production): `git fetch`, rebase if the teammate pushed, then
  `GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never timeout 45 git push origin main`.

  Result 8 Dec: 34 files committed, rebased on the teammate's 756665d (Raipur course map, no overlap), pushed as
  de8d8c0. Vercel production deployment dpl_7WTmTs6LsvaAar29DTdd8BkpKcLW was BUILDING when the session ended. These
  ticks are committed in `docs: 0049 plan push ticks`.
- [x] **Step 3: After the deploy:** on www.tgcg.run, Stock & desks shows the SUPERHERO code card and the `KID-`
  stacks, with no write.

  Result 8 Dec (read only): the SUPERHERO BIB item row (counted, not weighed), the "SUPERHERO BIB code" card ("Not
  learned yet", as the cleanup left it), stacks KID-A, KID-B and KID-C (desks A–C) at 0 with "Below 6: restock
  called", and "SUPERHERO BIBs per desk stack" 20.

## Schedule

| Day | Work |
|---|---|
| 8 Dec | Tasks 1–2 (test and migration on PGlite) |
| 9 Dec | The user applies 0049 and runs the test; Tasks 3–4 |
| 10 Dec | Tasks 5–8 |
| 11 Dec | Task 9 with the user; fixes; Tasks 11–12 |
| 12–15 Dec | Part 4 (0050), target 15 Dec; live by 16 Dec |
