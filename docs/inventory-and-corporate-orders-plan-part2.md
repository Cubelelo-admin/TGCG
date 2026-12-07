# Corporate packing (Part 2 of 4): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the evening of 16 Dec, an admin creates one order for each company. Pickers pack each item into labelled
order boxes from the stock boxes, with every label checked by a scan, and drop the boxes into the company's zone. The
Kit page shows each order's progress, item by item. The old group-box flow is gone and its test data deleted.

**Architecture:** One migration, 0047. A corporate order is a `kit_orders` row with `kind = 'corporate'`, station
`CORP` and no pigeonhole. It holds its needs, its runners and one task per item. Tasks are offered by the expo's
`kit_dispatch`, which gains a corporate rule. Order boxes are `kit_boxes` rows of a new kind, `order_box`. Their
contents are `kit_box_lines`, taken from `kit_stock_boxes` or from BIB folders. A trigger on `registrations` locks the
runners of an order. A new API route, `/api/admin/kit/corporate`, serves the Kit page and the picker's packing
screen. The print station prints the two new label kinds (order box, manifest).

**Tech Stack:** Supabase Postgres (plpgsql, service-role RPCs), Next.js 16 App Router (client components), zod,
`qrcode`.

**Spec:** [docs/inventory-and-corporate-orders-design.md](inventory-and-corporate-orders-design.md), sections 3–6,
11–13 and 15–17, decisions 1–5, 7, 8, 10, 12, 14, 15, 17, 18, 20, 28. Plus the answer of 5 Dec below (choice M).

**How this plan is written:** as for Part 1. It gives every table change in full and, for every function, its inputs,
rules and exact messages. The test checks those rules. It also covers each screen's steps and wording.

---

## Ground rules (read first)

- Windows; Git Bash and PowerShell. Files are LF (`core.autocrlf` is true).
- Migrations 0001–0046 are applied to production and frozen: never edit them. This plan adds 0047. Tests
  `supabase/tests/0030`–`0046` are frozen too. 0047 may **replace** earlier functions (`create or replace`), as every
  part has done. It never changes an earlier function's signature in a way that breaks an earlier test. Where an input is
  added, the old signature stays as a wrapper (as 0045 did for `kit_handover`).
- The user applies migrations **by hand** in the TGCG Supabase SQL editor. Never use the Supabase MCP (another
  project).
- SQL dry runs use PGlite (no Docker):
  ```bash
  cd C:/Users/USER/AppData/Local/Temp/claude/fd0cb19bf8bf7793/b0ca13ce-da3f-45cc-b711-3be9ab6d1bfa/scratchpad/pgl
  node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "<test file>" ...
  ```
  If that folder is gone, rebuild it in this session's scratchpad: `npm i @electric-sql/pglite`. `run2.mjs` applies
  every migration in order, then each extra file, and prints `== <file> ok` or the error. Stub schemas `auth` and
  `storage` and roles `anon`, `authenticated`, `service_role` go first. The seed is paid runners
  (`update registrations set payment_status = 'paid'`).
- Next.js 16: read the relevant guide in `node_modules/next/dist/docs/` before writing a route handler or page.
- **No runner names or mobiles** on the picker screen, labels, manifests or the progress view. Pickers see company
  names, quantities, BIB numbers and stock locations only (spec 14).
- Plain wording ("1 box", "3 boxes"); no `window.confirm`.
- Commit and push only on the user's go-ahead (Task 14).

## Choices this plan makes (not spelled out in the spec)

| | Choice | Why |
|---|---|---|
| A | A corporate order is a `kit_orders` row: `kind 'corporate'`, `kit_group` = the company, station `CORP`, no pigeonhole. Its code comes from the same `O-` sequence as expo orders. A unique index allows one corporate order per company. | Spec 15. One code series means a code never names two orders. |
| B | The company is the POC name (`kit_group`), as today. The order's runners are its **paid** runners with channel `corporate`, excluding any already checked in. The preview shows how many were left out ("2 already collected: left out"). | Only the 3 Dec test runners are checked in. Packing for them again would give out items twice. |
| C | The locks are a trigger on `registrations`. For a runner in a corporate order it refuses a change to `bib_number`, `tshirt_size`, `kit_bib`, `kit_tshirt`, `kit_bag`, `kit_channel`, `kit_group` or `ticket_category_id` (a category change re-issues the BIB), and it refuses a delete. The error text starts with `KIT LOCK: `, and the API routes show the rest as the message. Check-in, remarks, name and phone stay editable. | A trigger catches every path at once: the admin edit, the category change, `delete_registration`, `kit_swap_size` and set-channel. |
| D | A corporate task's `kind` is its item: `bib`, `tshirt`, `bag`, `bottle`, `napkin`, `clip`. Once accepted, it can't be declined ("This task stays with you until it is done: ask a supervisor to release it"). A supervisor release keeps its boxes, and the next picker carries on from them. | Spec 4: the task stays with the picker who accepted it. A big task must not lose its open box. |
| E | Picker items: `pack` is replaced by `bag`, `bottle`, `napkin` and `clip`, both in `admin_allowlist.picker_items` and in `kit_pickers.specialties`. The check allows `bib, tshirt, bag, bottle, napkin, clip`. | Spec 4. Expo pickers have done BIB and T-shirt only since 0037, so no `pack` task is ever offered. |
| F | Order box statuses: `open` (being filled), then `closed` (manifest printed, not yet checked), then `ready` (packed: manifest and label scanned), then `staged` (dropped in a zone). `closed` is new in the check. `handed_over` comes in Part 3. | Each status is one step on the screen, so a reload resumes at the right step. |
| G | Nothing goes into a box before its label is checked. A whole stock box goes only into an empty order box, and nothing else goes in after it: the next step is Close. | The label goes on the stock box itself. A whole box is full. |
| H | A stock box that goes out whole keeps its `qty_left` (the order box holds them now). Its status becomes `whole`, so it no longer counts as stock. | Undo puts it back as it was. |
| I | T-shirt scans from one stock box run into one lot. **Undo last** takes back the whole lot. A typed quantity is its own lot. | One line per 50 shirts, not 50 lines. The picker sees the lot's count before undoing. |
| J | A BIB lot lies inside the scanned folder. A run that crosses two folders is packed as two lots. First and last can be scanned in either order. | The folder is scanned to prove where the BIBs came from. |
| K | `kit_zones` gains `assigned_at`. A zone is free when no box waits in it (`staged`). The order's zone in use is its latest assigned zone. The first free zone is the lowest number. | Spec 6. Zones hold boxes, not orders, once handed over (Part 3). |
| L | "Packed" for the due check counts every line of the order's boxes, open ones included, so nothing is packed beyond what is due. A task is done when its packed count equals its due count and every box of the task is `staged`. | Spec 5 and 6. |
| M | **Answered 5 Dec:** a T-shirt stock box can be marked **For expo**, when it is made or later on the inbound Correct tab, and the mark can be cleared there. Corporate packing never suggests such a box and refuses a scan of one: `SB-000123 is set aside for the expo`. Other items aren't marked. | Spec decision 10: expo T-shirts are set aside first. |
| N | `kit_order_check_ready` and `kit_cancel_order` leave corporate orders alone. Cancel answers `Corporate orders can't be cancelled`. | Spec 3 and decision 12. Without this, the expo's readiness check would mark a corporate order ready at once, because it has no expo lines. |
| O | Between Part 2 and Part 3 the handover desk lists no boxes: the group boxes are deleted, and Part 3 points the desk at order boxes in zones. Receivers stay. | No real handover happens before 17 Dec. Part 3 is due on 13 Dec. |
| P | The manifest's "packed by" is the picker's name (`kit_pickers.name`), or the email before the `@` when there is no name. | Spec 5; a volunteer, not a runner. |
| Q | A queued corporate task with no active picker for its item waits. The progress view says "Waiting: no active picker has Bottle". | No overflow to other pickers (spec 4). The supervisor sees why. |
| R | The order box label says `Box 3`, not `Box 3 of 7`. | The total isn't known until the task ends. |

## File map

| File | Status | Responsibility |
|---|---|---|
| `supabase/tests/0047_corporate_orders_test.sql` | create | Checks every rule below, then rolls back by raising the report |
| `supabase/migrations/0047_corporate_orders.sql` | create | Old test data out, tables and columns, lock trigger, functions, rights |
| `src/lib/corporate.ts` | create | Server loaders: order preview, orders and progress, a picker's task with its sources, labels for order boxes and manifests |
| `src/lib/corporate-shared.ts` | create | Client-safe types: `CorpTaskView`, `CorpSource`, `CorpBoxView`, `CorpOrderProgress`, step names |
| `src/lib/kit-lock.ts` | create | `lockMessage(error)`: the text after `KIT LOCK: `, or null |
| `src/app/api/admin/kit/corporate/route.ts` | create | Every Part 2 action, with role checks |
| `src/app/(app)/admin/(protected)/kit/picker/CorporateTask.tsx` | create | The picker's packing screen |
| `src/app/(app)/admin/(protected)/kit/CorporateOrders.tsx` | create | Kit page: Create order (preview, confirm) per company; progress per order and item |
| `src/app/(app)/admin/(protected)/kit/picker/PickerStation.tsx` | modify | A corporate task renders `CorporateTask`; the offer card names the company and item |
| `src/app/(app)/admin/(protected)/kit/page.tsx` | modify | Corporate orders card; group-box KPIs, the "no box yet" card, and the manifest and group-box label links go |
| `src/app/(app)/admin/(protected)/kit/KitControls.tsx` | modify | `GenerateBoxesButton`, `ResetBoxesButton` and the Manifest link go; Create order joins `PocTable`; set-channel refuses a company with an order |
| `src/app/(app)/admin/(protected)/kit/exceptions/ExceptionsDesk.tsx` | modify | "Create bag" and "Pack" go |
| `src/app/(app)/admin/(protected)/kit/pick/` | delete | Pick & pack (group boxes) |
| `src/app/(app)/admin/(protected)/AdminShell.tsx` | modify | The sidebar's **Pick** item goes |
| `src/app/(app)/admin/(protected)/kit/manifest/` | delete | Per-box runner manifest |
| `src/app/(app)/admin/(protected)/kit/labels/page.tsx` | modify | The `groups` kind goes |
| `src/app/(app)/admin/(protected)/kit/labels/A6Label.tsx` | modify | A manifest layout (a contents table) |
| `src/app/(app)/admin/(protected)/kit/inbound/InboundStation.tsx` | modify | **For expo** on Create (T-shirts) and on Correct |
| `src/app/(app)/admin/(protected)/kit/print/PrintStation.tsx` | modify | Draws `order_box` and `manifest` jobs |
| `src/app/api/admin/kit/route.ts` | modify | `generate`, `box`, `scan` and `reset` go; set-channel checks for an order; `lockMessage` on swap-size |
| `src/app/api/admin/kit/expo/route.ts` | modify | `lockMessage` where a runner changes; the picker's task carries the order kind |
| `src/app/api/admin/kit/inventory/route.ts` | modify | `stock-create` takes `forExpo`; new `stock-expo`; `labelFor` handles the two new kinds |
| `src/app/api/admin/registrations/[id]/route.ts` | modify | `lockMessage` on edit, category change and delete (409 with the message) |
| `src/lib/expo.ts` | modify | Expo-only filters (list below); `loadPickerState` returns the order kind, company and item |
| `src/lib/kit.ts` | modify | `loadBox`, `loadManifest` and `groupBoxesFor` go (check the callers with grep) |
| `src/lib/inventory.ts`, `inventory-shared.ts` | modify | `loadZones` order codes; stock summary counts For-expo boxes apart; label kinds |
| `src/lib/admin-auth.ts`, `src/app/api/admin/volunteers/route.ts`, `.../assets/VolunteersCard.tsx` | modify | Picker items: BIB, T-shirt, Bag, Bottle, Napkin, Bib clips |

---

## The data (0047)

Every new table: RLS on, no policies. Every new function: execute revoked from `public, anon, authenticated`, granted
to `service_role`. Safe to re-run.

### First: delete the old corporate test data (spec 13)

At the top of the migration, before any change, a `do` block counts, deletes, then `raise notice`s the counts. It runs
only while no `order_box` exists: once corporate packing has begun, a re-run skips it (notice `0047: order boxes
exist, the clean-up is skipped`), so a re-run never touches real data.

```sql
-- counts reported: group boxes, their items, handovers, handover codes, corporate runners checked in
update kit_handover_codes set handover_id = null where handover_id is not null;   -- they point at each other
delete from kit_handovers;        -- every code and handover so far is a group box's (0042-0045)
delete from kit_handover_codes;
delete from kit_items where box_id in (select id from kit_boxes where kind = 'group_box');
delete from kit_boxes where kind = 'group_box';
```

`kit_group_receivers`, `kit_log` and runners' `checked_in` stay. No `kit_log` row is written for the clean-up: the
notice is the record. It reads, for example: `0047: deleted 1 group box, 4 items, 1 handover, 3 codes; 2 corporate
runners are checked in: check them by hand`.

### Tables and columns

```sql
-- Orders (choice A)
alter table kit_orders add column if not exists kind text not null default 'expo';
alter table kit_orders drop constraint if exists kit_orders_kind_check;
alter table kit_orders add constraint kit_orders_kind_check check (kind in ('expo', 'corporate'));
alter table kit_orders add column if not exists kit_group text;
alter table kit_orders drop constraint if exists kit_orders_corporate_check;
alter table kit_orders add constraint kit_orders_corporate_check
  check ((kind = 'corporate') = (kit_group is not null));
create unique index if not exists kit_orders_corporate_idx on kit_orders (event_id, kit_group) where kind = 'corporate';

-- Tasks (choice D)
alter table kit_tasks drop constraint if exists kit_tasks_kind_check;
alter table kit_tasks add constraint kit_tasks_kind_check
  check (kind in ('bib', 'tshirt', 'pack', 'special', 'bag', 'bottle', 'napkin', 'clip'));

-- Picker items (choice E): the old check goes first (it allows only bib, tshirt, pack), then the data, then the new check
alter table admin_allowlist drop constraint if exists admin_allowlist_picker_items_check;   -- 0033's name
update admin_allowlist set picker_items = (select array_agg(distinct i order by i) from unnest(
  array_remove(picker_items, 'pack') || case when 'pack' = any (picker_items)
    then array['bag', 'bottle', 'napkin', 'clip'] else '{}' end) i)
where 'pack' = any (picker_items);
update kit_pickers set specialties = <same expression on specialties> where 'pack' = any (specialties);
alter table admin_allowlist add constraint admin_allowlist_picker_items_check
  check (picker_items <@ array['bib', 'tshirt', 'bag', 'bottle', 'napkin', 'clip']::text[]
         and (role = 'picker' or cardinality(picker_items) = 0));
alter table kit_pickers alter column specialties set default array['bib', 'tshirt'];

-- Order boxes (choice F)
alter table kit_boxes drop constraint if exists kit_boxes_kind_check;
alter table kit_boxes add constraint kit_boxes_kind_check check (kind in ('expo_bag', 'group_box', 'order_box'));
alter table kit_boxes drop constraint if exists kit_boxes_status_check;
alter table kit_boxes add constraint kit_boxes_status_check
  check (status in ('open', 'closed', 'ready', 'staged', 'handed_over', 'collected'));
alter table kit_boxes add column if not exists order_id uuid references kit_orders (id);
alter table kit_boxes add column if not exists task_id uuid references kit_tasks (id);
alter table kit_boxes add column if not exists zone_id uuid references kit_zones (id);
alter table kit_boxes add column if not exists label_checked_at timestamptz;
alter table kit_boxes add column if not exists source_id uuid references kit_stock_boxes (id);  -- the stock box being counted from
alter table kit_boxes add column if not exists packed_by text;
alter table kit_boxes add column if not exists packed_at timestamptz;
alter table kit_boxes add column if not exists staged_by text;
create index if not exists kit_boxes_order_idx on kit_boxes (order_id) where order_id is not null;
-- The constraint names above are the ones Postgres gave the inline checks in 0025: confirm with
-- select conname from pg_constraint where conrelid = 'kit_boxes'::regclass;

-- Zones (choice K)
alter table kit_zones add column if not exists assigned_at timestamptz;

-- For expo (choice M)
alter table kit_stock_boxes add column if not exists for_expo boolean not null default false;
alter table kit_stock_boxes drop constraint if exists kit_stock_boxes_for_expo_check;
alter table kit_stock_boxes add constraint kit_stock_boxes_for_expo_check check (not for_expo or item = 'tshirt');

create table if not exists kit_order_needs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references kit_orders (id) on delete cascade,
  item text not null check (item in ('bib', 'tshirt', 'bag', 'bottle', 'napkin', 'clip')),
  size text check (size in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL')),
  qty int not null check (qty > 0),
  source text not null default 'order' check (source in ('order', 'topup')),   -- top-ups come in Part 3
  created_by text,
  created_at timestamptz not null default now(),
  check ((item = 'tshirt') = (size is not null))
);
create unique index if not exists kit_order_needs_idx on kit_order_needs (order_id, item, coalesce(size, ''))
  where source = 'order';

create table if not exists kit_order_runners (
  order_id uuid not null references kit_orders (id) on delete cascade,
  registration_id uuid not null references registrations (id),          -- no cascade: a runner in an order isn't deleted
  primary key (order_id, registration_id),
  unique (registration_id)
);

create table if not exists kit_box_lines (
  id bigint generated always as identity primary key,
  box_id uuid not null references kit_boxes (id) on delete cascade,
  stock_box_id uuid references kit_stock_boxes (id),                  -- null for BIBs
  item text not null check (item in ('bib', 'tshirt', 'bag', 'bottle', 'napkin', 'clip')),
  size text,
  qty int not null check (qty > 0),
  how text not null check (how in ('whole', 'scan', 'typed', 'weighed', 'bib')),
  grams numeric(12, 2),
  bib_from int, bib_to int, folder text,                              -- BIB lots
  added_by text,
  added_at timestamptz not null default now(),
  check ((item = 'bib') = (how = 'bib')),
  check (how <> 'bib' or (bib_from is not null and bib_to >= bib_from and folder is not null)),
  check (how <> 'weighed' or grams > 0)
);
create index if not exists kit_box_lines_box_idx on kit_box_lines (box_id);

create table if not exists kit_manifests (
  id uuid primary key default gen_random_uuid(),
  box_id uuid not null references kit_boxes (id) on delete cascade,
  no int not null,
  code text not null unique,                                          -- MF-000123-1 (the box's digits, then no)
  current boolean not null default true,
  created_by text,
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  unique (box_id, no)
);
create unique index if not exists kit_manifests_current_idx on kit_manifests (box_id) where current;
```

Logging: every change writes a `kit_log` row (`box_code` = the box or stock box code, `actor` = the email). Actions:
`corp-order`, `box-new`, `box-label`, `box-whole`, `box-add`, `box-bib`, `box-undo`, `box-close`, `box-packed`,
`box-reopen`, `zone-take`, `box-drop`, `task-done`, `order_ready` (the expo's name), `for-expo`.

Four new tables: `kit_order_needs`, `kit_order_runners`, `kit_box_lines`, `kit_manifests`.

### The lock (choice C)

```sql
create or replace function kit_corp_lock() returns trigger as $$
declare v_code text; v_group text; v_what text;
begin
  select o.code, o.kit_group into v_code, v_group
  from kit_order_runners r join kit_orders o on o.id = r.order_id where r.registration_id = old.id;
  if v_code is null then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'DELETE' then
    raise exception 'KIT LOCK: % is in order % of %: they can''t be deleted', old.registration_code, v_code, v_group;
  end if;
  v_what := case
    when new.bib_number is distinct from old.bib_number or new.ticket_category_id is distinct from old.ticket_category_id
      then 'BIB and category'
    when new.tshirt_size is distinct from old.tshirt_size then 'T-shirt size'
    when (new.kit_bib, new.kit_tshirt, new.kit_bag) is distinct from (old.kit_bib, old.kit_tshirt, old.kit_bag)
      then 'kit items'
    when (new.kit_channel, new.kit_group) is distinct from (old.kit_channel, old.kit_group) then 'channel'
  end;
  if v_what is not null then
    raise exception 'KIT LOCK: % is in order % of %: % can''t change', old.registration_code, v_code, v_group, v_what;
  end if;
  return new;
end;
$$ language plpgsql;
create trigger kit_corp_lock before update or delete on registrations for each row execute function kit_corp_lock();
-- (drop trigger if exists first, so it re-runs)
```

`lockMessage(error)` in `src/lib/kit-lock.ts` returns the text after `KIT LOCK: ` from a PostgREST error message, or
null. A route that gets one answers `409 {ok:false, message}`.

## The functions (0047)

Every packing function takes `(p_task uuid, …, p_email text)` and starts with the same guard, in this order:

| Case | Answer |
|---|---|
| no such task | `Task not found` |
| its order isn't corporate | `This isn't a corporate task` |
| not `accepted`, or not this picker's (`kit_pickers.email`) | `Accept the task first` |

The task row is locked `for update` for the whole call, as `kit_task_scan` does. "The open box" is the task's box in
status `open`, `closed` or `ready` with the highest `box_no` (at most one such box exists, see `kit_corp_box_new`).
Codes are `upper(trim(…))`. Quantities in messages use a thousands separator (`1,000`): `to_char(n, 'FM999,999')`.
`<item>` below is `kit_inv_item_name(item)`.

**Due and packed** (helpers, choice L):

| Function | Does |
|---|---|
| `kit_corp_due(p_order uuid, p_item text, p_size text) → int` | the sum of the order's needs for item and size (size null = every size) |
| `kit_corp_packed(p_order uuid, p_item text, p_size text) → int` | the sum of lines in the order's boxes for item and size (open boxes included) |

### Order

**`kit_corp_order_preview(p_event_id uuid, p_group text) → jsonb`**: no writes.

The runners: paid, `kit_channel = 'corporate'`, `kit_group = p_group` (choice B). For each, `kit_default_items(id)`.

| Case | Answer |
|---|---|
| no such runner | `<group> has no corporate runners` |
| the company has an order | `<group> already has order <code>` |
| otherwise | ok, `runners` (counted), `leftOut` (already checked in), `noBib` (gets a BIB, has no `bib_number`), `noSize` (gets a T-shirt, has no size), `bibRuns` [{from, to, count}] in number order, `tshirts` {size: n} in size order, `pack` (runners with `bags > 0`), `tasks` (how many would be made), `canCreate` = `noBib = 0 and noSize = 0 and tasks > 0` |

A BIB run is a series of consecutive numbers among the order's BIBs. The `bags` value of `kit_default_items` counts as
one PACK, so one bag, bottle, napkin and clip set each.

**`kit_corp_order_create(p_event_id uuid, p_group text, p_admin text) → jsonb`**: re-runs the preview inside a lock
(`pg_advisory_xact_lock(hashtext('kit_corp_order:' || p_event_id || p_group))`).

| Case | Answer |
|---|---|
| the preview refuses | its message |
| `noBib > 0` | `<n> runners of <group> have no BIB number yet: fix them first` (`1 runner … has`) |
| `noSize > 0` | `<n> runners of <group> have no T-shirt size yet: fix them first` |
| `tasks = 0` | `Nothing to pack for <group>` |
| created | ok, `orderId`, `code`, `O-0031 created for <group>: 6 tasks` (`1 task`) |

Creating it writes the order (`kind 'corporate'`, `kit_group`, station `CORP`, status `picking`), one need per item
and size, one `kit_order_runners` row per runner, and one task per item that has a need, with T-shirts as one task.
Then `kit_dispatch(p_event_id)`.

### Dispatch, decline, release

**`kit_dispatch`** (replaced): the expo loop is unchanged but limited to `o.kind = 'expo'`. A second loop offers
queued tasks of `picking` corporate orders. It has the same 60-second offer, decline break and ordering, but only to
pickers whose `specialties` include the task's kind, with **no** 90-second overflow (spec 4). Corporate tasks go
first, because corporate packing finishes before the expo opens.

**`kit_decline_task`** (replaced): for a corporate task that is `accepted`, it answers `This task stays with you until it
is done: ask a supervisor to release it`. Everything else is unchanged.

**`kit_release_task`** (replaced): unchanged for expo. For a corporate task it keeps the task's boxes as they are and
logs `released <item> task of <order code>`.

**`kit_order_check_ready`** (replaced): adds `and o.kind = 'expo'` (choice N).
**`kit_cancel_order`** (replaced): a corporate order answers `Corporate orders can't be cancelled`.

### Packing

**`kit_corp_sources(p_task uuid) → jsonb`**: no guard (read only; the loader calls it). For each size still due (one
group for non-T-shirt items):

- `left` = due − packed;
- `whole`: stock boxes of that item and size, `stock`, put away, not `for_expo`, with `0 < qty_left ≤ left`, largest
  first. As many are taken as fit into `left` in turn, and the list stops there;
- `part`: of the rest, the one box with the smallest `qty_left ≥` what is still left after those whole boxes, or else
  the largest box. This is the "covers the rest best" box;
- each with `code`, `qtyLeft`, `location` (name);
- for `bib`: the order's BIB runs not yet packed, each split by folder: `from`, `to`, `count`, `folder`, `location`
  (or `not put away`).

**`kit_corp_box_new(p_task, p_station text, p_email)`**

| Case | Answer |
|---|---|
| guard | as above |
| nothing left to pack for the task | `Everything due is packed: drop the boxes` |
| the task has a box `open` or `closed` | `Box <n> (<code>) isn't finished: close it first` |
| the station isn't set up (`kit_print_stations`) | the `kit_print_send` message |
| made | ok, `box` {code, no}, `job` {id, ref}, `Box <n> (<code>): label sent to <station>` |

The box: `kind 'order_box'`, `KB-` from `kit_box_code_seq`, `box_no` = the order's highest + 1, `order_id`, `task_id`,
`kit_group`, status `open`. The label is sent as `kit_print_send(event, station, 'order_box', array[code], email)`.

**`kit_corp_box_label(p_task, p_code text, p_email)`**: the label check.

| Case | Answer |
|---|---|
| no open box | `Make a new box first` |
| the code isn't the open box's | `Wrong label: this box is <code>` |
| already checked | ok, `Label already checked` |
| checked | ok, `Label checked: <code>`; sets `label_checked_at` |

Every fill function below first checks the task's last unfinished box (`kit_corp_fill_check`):

| Case | Answer |
|---|---|
| no `open` or `closed` box | `Make a new box first` |
| the box is `closed` | `Box <n> is closed: reopen it to add more` |
| the label isn't checked | `Scan the box label first` |

**`kit_corp_take_whole(p_task, p_stock text, p_email)`**: a whole stock box (choice G).

| Case | Answer |
|---|---|
| the box already has lines | `This box already has items: a whole stock box needs a new box` |
| *stock box checks* (shared by `kit_corp_source`) | |
| not an `SB-` code of this event | `Unknown stock box <code>` |
| another item | `<code> holds <item>: this task is <task item>` |
| nothing more due for that size (T-shirts) or item | `No more size <size> is due` / `No more <item> is due` |
| `for_expo` (choice M) | `<code> is set aside for the expo` |
| no location | `<code> isn't put away yet: put it away first` |
| `whole` | `<code> already went out whole` |
| `empty` or `qty_left = 0` | `<code> is empty` |
| *then* `qty_left > left` | `This box holds <q>, only <left> are due: open a new box and take <left>` |
| taken | ok, `<code>: <q> × <item> [<size>] in box <n>`; one line `how 'whole'`; stock box `whole` (choice H) |

**`kit_corp_source(p_task, p_stock text, p_email)`**: picks the stock box to count from. It runs the stock box checks
(not the `qty_left > left` one), and refuses `The box holds a whole stock box: close it` if the open box has a `whole`
line. It sets `kit_boxes.source_id`. Ok: `Taking from <code> (<q> left)`, with `item`, `size`, `qtyLeft`.

**`kit_corp_add(p_task, p_qty int, p_grams numeric, p_email)`**: a typed or weighed quantity from the source.

| Case | Answer |
|---|---|
| no source | `Scan the stock box you take from` |
| qty < 1 | `Type how many` |
| qty > the source's `qty_left` | `<code> has only <n> left` |
| qty > what is still due (for the source's size) | `Only <n> more [size <size>] are due`; when none is: `No more size <size> is due` / `No more <item> is due` |
| grams given, item not set to weigh | `<item> isn't set up for weighing` |
| grams ≤ 0 | `Type the weight in grams` |
| `abs(grams / unit_g − qty) > qty × tolerance_pct / 100` | `The weight says about <round(grams / unit_g)>, you typed <qty>: count again or weigh again` |
| added | ok, `+<qty> <item> [size]: <packed> of <due> packed`; a line (`typed` or `weighed`, with grams); the source's `qty_left` goes down; `empty` at 0 (and `source_id` cleared) |

**`kit_corp_shirt(p_task, p_code text, p_email)`**: one T-shirt scan (choice I).

| Case | Answer |
|---|---|
| task isn't `tshirt` | `This task isn't T-shirts` |
| no source | `Scan the stock box you take from` |
| unknown code | `Unknown T-shirt code: learn it in Stock & desks` |
| size ≠ the source's | `This shirt is size <s>, the stock box is <size>` |
| no more due | `No more size <s> is due` |
| source empty | `<code> is empty: scan the next stock box` |
| added | ok, `result 'shirt'`, `Size <s>: <packed> of <due>`; +1 on the box's last line when it is `scan` from the same source, else a new line; the source −1 |

**`kit_corp_bib(p_task, p_folder text, p_first text, p_last text, p_count int, p_email)`**: one BIB lot (choice J).
`p_count` null means check only: it answers the count and writes nothing.

| Case | Answer |
|---|---|
| task isn't `bib` | `This task isn't BIBs` |
| folder not in `kit_bib_folder_list` | `Unknown BIB folder <code>` |
| a BIB not digits | `Scan the BIB barcode` |
| a BIB not in that folder (`kit_bib_bin` rule) | `BIB <n> isn't in folder <folder>` |
| a BIB not this order's | `BIB <n> isn't in this order` |
| first and last in different runs | `<a> and <b> aren't one run: BIB <gap> isn't in this order` (the first missing number) |
| any BIB between them already packed | `BIB <n> is already packed (box <box_no>)` |
| check only | ok, `result 'count'`, `count`, `BIB <a>–<b>: <count> BIBs. Count them and type the number` |
| `p_count` ≠ count | `That run holds <count> BIBs, you typed <p_count>: count again` |
| added | ok, `+<count> BIBs (<a>–<b>): <packed> of <due> packed`; a line `how 'bib'` |

**`kit_corp_undo(p_task, p_email)`**: the open box's last line is removed and given back to its stock box (`qty_left`
+= qty; status back to `stock`). Nothing to undo: `Nothing to undo in this box`. Ok: `Undone: <qty> × <item> [size]
back to <stock code>` (BIBs: `Undone: BIB <a>–<b>`).

**`kit_corp_box_close(p_task, p_station, p_email)`**

| Case | Answer |
|---|---|
| no open box (status `open`) | `No open box to close` |
| no lines | `Nothing in this box yet` |
| closed | ok, `manifest` {code}, `job`, `Box <n> closed: manifest sent to <station>`; status `closed`; a manifest `no` = last + 1, `current`; older ones not current; `source_id` cleared |

**`kit_corp_box_check(p_task, p_manifest text, p_box text, p_email)`**: manifest first, then the box label.

| Case | Answer |
|---|---|
| unknown manifest | `Unknown manifest <code>` |
| manifest of another box | `Manifest is for <its box>, not this box` |
| the box isn't this task's | `<code> isn't a box of this task` |
| the box is `open` (checked before the manifest's age: an open box has no current manifest) | `Close the box first` |
| not the box's current manifest | `This manifest is old: scan the newest one (<code>)` |
| the box is past `closed` | `<code> is already packed` |
| packed | ok, `<code> packed`; status `ready`, `packed_by`, `packed_at`; manifest `checked_at` |

**`kit_corp_box_reopen(p_task, p_box text, p_email)`**: a `closed` or `ready` box of this task, when the task has no
other unfinished box. `staged`: `<code> is in zone <zone>: it can't reopen`. Ok: `<code> is open again: closing it
prints a new manifest`; status `open`; every manifest not current.

### Zones and drop

**`kit_corp_zone(p_task, p_email)`**: the order's zone in use (choice K). If it has none, it takes the first free zone
(`order_id`, `assigned_at`). No zone free: `No free zone: ask an admin to add zones`. Ok: `zone`, `Drop the boxes in
<zone>`. `assigned_at` takes `clock_timestamp()`, not `now()`: two zones taken in one transaction must not tie, or
"the latest" could be the old one (the test's zone-full step found this).

**`kit_corp_zone_full(p_task, p_email)`**: gives the order the next free zone. Ok: `<zone> is full: use <next> now`.

**`kit_corp_drop(p_task, p_zone text, p_box text, p_email)`**

| Case | Answer |
|---|---|
| the order has no zone yet | `Take a zone first: tap Drop boxes` |
| zone isn't the order's zone in use | `Wrong zone: this order goes to <zone>` |
| box not of this order | `<code> isn't a box of this order` |
| another task's box | `<code> belongs to the <item> task: its picker drops it` |
| box `open` / `closed` | `<code> isn't packed yet: close it and check its manifest` |
| box `staged` there already | ok, `<code> is already in <zone>` |
| dropped | ok, `<code> dropped in <zone>`; status `staged`, `zone_id`, `staged_at`, `staged_by` |

After a drop, **task done**: when packed = due for the task's item and every box of the task is `staged`, the task is
`done` (`done_at`), the picker is freed (`current_task_id` null, `free_since`), and `result 'task_done'`, `Task done:
<item> for <group>`. Then **order ready**: when every task of the order is `done`, the order is `ready`, `ready_at`,
logged `order_ready`, and `kit_dispatch` runs.

### For expo and printing

**`kit_stock_box_create(p_event_id, p_item, p_size, p_lot, p_count, p_for_expo boolean, p_admin)`**: 0046's function
with `p_for_expo` (`For expo` only on T-shirts: `Only T-shirt boxes are set aside for the expo`). The 6-input version
stays as a wrapper with `false`. The message gains ` for the expo` when set.

**`kit_stock_box_set_expo(p_event_id, p_box text, p_for_expo boolean, p_actor)`**

| Case | Answer |
|---|---|
| unknown | `Unknown stock box <code>` |
| not a T-shirt box | `Only T-shirt boxes are set aside for the expo` |
| not `stock` | `<code> isn't stock any more` |
| set / cleared | ok, `<code> is set aside for the expo` / `<code> is stock for corporate too` |

**`kit_print_send`** (replaced): takes `order_box` (an `order_box` of the event) and `manifest` (a manifest code of a
box of the event). The ref words are `order box` and `manifest`. The rest is unchanged.

---

### Task 1: The failing test

**Files:**
- Create: `supabase/tests/0047_corporate_orders_test.sql`

- [x] **Step 1: Write the test script**, in the pattern of the 0046 test (`pg_temp.chk`, `pg_temp.no`, `pg_temp.yes`, the
  live event, one `do` block, raise the report). Test rows use the company `Test 0047 Co`, station `T47`, names starting
  `Test 0047`. Setup: 2 locations, 2 zones (on from the highest), T-shirt codes for M and L, items set up (clip: weigh,
  12.5 g, 2%), the print station `T47` (via `kit_print_take`), a test picker with every item, active. Five paid test runners
  of one race category with `kit_channel 'corporate'`, `kit_group 'Test 0047 Co'`: sizes M, M, M, L, L, so their BIBs
  come from the trigger in a row. One of them is checked in (left out). One more runner of the same company
  registers after the order (stays expo).

  It checks:
  1. **Clean-up and shape:** no `group_box` left; the new columns and tables exist; `kit_orders` kinds; `closed` is a
     box status.
  2. **Picker items:** an allowlist picker with `{pack}` is not possible any more (check refuses); a picker with `{bag,
     clip}` is fine.
  3. **Preview:** the checked-in runner is one of the M runners, so: 4 runners, 1 left out, T-shirts {M: 2, L: 2},
     pack 4, tasks 6, and `bibRuns` as the BIBs came (the left-out runner's BIB makes a gap when it sits between
     others). With a runner's size set to null (before the order): `noSize 1` and create refused with the message.
  4. **Create:** ok, the message; needs, runners and 6 tasks; a second create refused (`already has order`);
     dispatch offered a task to the test picker.
  5. **Locks:** for an order runner, changing `tshirt_size`, `bib_number`, `kit_bag`, `kit_channel` and deleting each
     raise an error starting `KIT LOCK: ` and naming the order; changing `full_name` or `checked_in` works; the late
     runner can still change size.
  6. **Expo kept apart:** `kit_order_check_ready` on the corporate order leaves it `picking`; `kit_cancel_order`
     refused; the expo `kit_dispatch` doesn't offer a corporate task to a picker without that item, even after 90 s
     (`queued_at` moved back).
  7. **Decline and release:** decline while offered works; once accepted, decline refused with the message; release
     keeps the task's boxes.
  8. **T-shirt task:** box new (label job sent); a fill before the label check refused; the wrong label refused;
     label checked. Stock: an M box of 2 `for_expo` (refused by name), an M box not put away (refused), an L box of 50
     (whole refused: holds 50, only <n> due), an M box of 10. Source M; a scan of the L code refused (`size L, the
     stock box is M`); M scans up to the due count, then one more refused; undo takes back the lot (stock back);
     scans again; source L; typed quantity over due refused; typed exact; close; manifest check with the old manifest
     after a reopen refused; check with the current one: `ready`.
  9. **Whole box:** a bottle box of exactly the due count put away: whole into a new box (`whole`, `qty_left` kept);
     a second source scan into that box refused; close, check.
  10. **Weighing:** clip (12.5 g, 2%), from a clip box of 100; the order is due 4. Qty 4 with 60 g (4.8, off by
      0.8 > 0.08) is refused with `about 5, you typed 4`; 50 g is accepted (`weighed`, grams 50). Napkin, not set to
      weigh: grams refused.
  11. **BIBs:** folder check; a BIB of another folder refused; a BIB not in the order refused; a gap refused naming
      the gap (make the left-out runner's BIB the gap); check-only answers the count and writes nothing; a wrong typed
      count refused; the right count added; the same run again refused as already packed.
  12. **Zones and drop:** zone taken (the first free); a wrong zone refused; an open box refused; drop; drop again
      says already; zone full gives the next; the task is done after its last drop and the picker is freed; when every
      task is done the order is `ready`.
  13. **For expo:** create with `p_for_expo` on a bottle refused; on a T-shirt ok; set and clear on a box; the
      6-input `kit_stock_box_create` still works.
  14. **Print:** `order_box` and `manifest` jobs accepted for this event's codes; an unknown order box refused.
  15. **Rights:** the 4 new tables RLS on; every new function service role only.

  Expected once the migration exists: an error that starts with `TEST REPORT: 0 failed`.

- [x] **Step 2: Run it before the migration exists, to see it fail** (expected: `function kit_corp_order_preview(…)
  does not exist`).

  Done 5 Dec. The written test has 16 sections and 135 checks (zones and drop got their own section).

### Task 2: Migration 0047

**Files:**
- Create: `supabase/migrations/0047_corporate_orders.sql`

- [x] **Step 1: Write the migration**: header comment (what changes; choices A, C, D, F, K, M, N; "Safe to re-run.
  Service role only."), `begin;`, the clean-up notice and deletes, the data section, the lock trigger, the helpers and
  functions, RLS on the 4 tables, the revoke/grant loop (every new signature, the replaced ones too), `commit;`.
- [x] **Step 2: Run the 0047 test on PGlite.** Expected: `TEST REPORT: 0 failed`. Fix the migration (not the test),
  unless the test is wrong against this plan.

  Result 5 Dec: the first run had 5 fails, all from one cause: `kit_corp_zone` and `kit_corp_zone_full` stamped
  `assigned_at = now()`, so the old and the new zone tied in one transaction and the drop kept the old zone. Fixed in
  the migration with `clock_timestamp()`. Then `TEST REPORT: 0 failed` (135 checks). The test needed no change.
- [x] **Step 3: Run the earlier tests that still run**: 0030, 0035, 0037, 0038, 0040, 0042–0046. Expected: the same as
  before 0047, except where 0047 deletes what an old test builds on. The 0040, 0042–0045 tests make group boxes
  themselves, so they still run. Write any change in result into the plan with the reason. (Baseline: 0030 = 9
  failed and 0035 = 4 failed on PGlite before 0046 too; 0042 = 1 known.)

  Result 5 Dec (PGlite, 0001–0047): 0030 = 9 failed, 0035 = 4 failed, 0042 = 1 failed: the same checks by name as on
  0001–0046 alone. 0037, 0038, 0040, 0043, 0044, 0045 = 0 failed. **0046 = 2 failed, expected:** `print: order box
  labels refused until corporate packing` and `print: manifests refused until corporate packing`. 0047 makes
  `kit_print_send` take those two kinds, so the test's `SB-` ref is now refused as `Unknown order box SB-000001` /
  `Unknown manifest SB-000001` instead. The 0046 test is frozen and stays as it is.
- [x] **Step 4: Run the migration twice** to prove it re-runs.

  Result 5 Dec: 0047 applied a second time after all the tests above (`ok`), then the 0047 test again: `0 failed`.

### Task 3: Server side

**Files:**
- Create: `src/lib/corporate-shared.ts`, `src/lib/corporate.ts`, `src/lib/kit-lock.ts`
- Modify: `src/lib/expo.ts`, `src/lib/inventory.ts`, `src/lib/inventory-shared.ts`

- [x] **Step 1: `kit-lock.ts`**: `lockMessage(error: { message?: string } | null): string | null`.
- [x] **Step 2: `corporate.ts`** (`server-only`):
  - `loadCorpOrders(eventId)`: every corporate order with its company, code, status, created at, ready at, zones,
    and per item and size: due, packed, dropped (in `staged` boxes), the task's status and picker name, `waiting`
    reason (choice Q). Also the companies with corporate runners and no order, with their runner count, and per
    company the late runners (paid, same POC, not in the order).
  - `loadCorpTask(taskId)`: company, order code, item, due / packed / left per size, `kit_corp_sources`, the open box
    (code, no, status, label checked, source, lines), the task's boxes (code, no, status, zone), the order's zone in
    use. No runner fields.
  - `orderBoxLabel(code)` → `LabelData`: title the company, the box code and QR, lines: order code, item, `Box 3`.
  - `manifestLabel(code)` → `LabelData` with `table` rows (item, size, quantity) and lines: total, `Packed by <name>`,
    the time (IST).
- [x] **Step 3: `expo.ts`**, expo-only filters (`kind = 'expo'`): `findOpenOrder`, `loadFloorBoard` (open orders and
  fulfilled counts), `loadSpecialTasks`, `loadDeskBoard` (already by station; add it anyway). `loadPickerState`: the
  task gains `orderKind`, `company`, `item`; a corporate task skips the expo lines query.
- [x] **Step 4: `inventory.ts`**: `loadZones` gets the order code from `kit_zones.order_id` (choice K) and whether the
  zone is free; the stock summary shows T-shirt items `for expo` apart; `labelFor` handles `order_box` and `manifest`
  through `corporate.ts`. `inventory-shared.ts`: `LabelData.table?`.

  Result 5 Dec: done; checked by Tasks 10 and 11.

### Task 4: Picker items and roles

**Files:**
- Modify: `src/lib/admin-auth.ts`, `src/app/api/admin/volunteers/route.ts`,
  `src/app/(app)/admin/(protected)/assets/VolunteersCard.tsx`, `src/lib/expo.ts` (`ExpoKind`)

- [x] **Step 1:** the picker item list becomes `bib, tshirt, bag, bottle, napkin, clip`, with labels BIB, T-shirt, Bag,
  Bottle, Napkin, Bib clips. The volunteers route's enum follows. The card's note: "Corporate tasks go only to pickers
  with that item."
- [x] **Step 2:** the admin's own Start ticks (expo route `set-active`) show the same six.

  Result 5 Dec: done; checked by Tasks 10 and 11.

### Task 5: The API

**Files:**
- Create: `src/app/api/admin/kit/corporate/route.ts`
- Modify: `src/app/api/admin/kit/route.ts`, `src/app/api/admin/kit/expo/route.ts`,
  `src/app/api/admin/kit/inventory/route.ts`, `src/app/api/admin/registrations/[id]/route.ts`

- [x] **Step 1: the corporate route**, in the shape of the inventory route (zod union on `action`, `allowed(role,
  action)`, refusals as 200 `{ok:false}`, server errors 500 "Server error: try again", actor = session email). Picker
  actions also check that the task is the session's (the SQL guard does it; the route passes the email).

| Action | Roles | Does |
|---|---|---|
| `orders` | admin | `loadCorpOrders` |
| `preview` | admin | `kit_corp_order_preview` |
| `create` | admin | `kit_corp_order_create` |
| `task` | admin, picker | `loadCorpTask` |
| `box-new` | admin, picker | `kit_corp_box_new` (with the phone's station) |
| `box-label` | admin, picker | `kit_corp_box_label` |
| `whole` | admin, picker | `kit_corp_take_whole` |
| `source` | admin, picker | `kit_corp_source` |
| `add` | admin, picker | `kit_corp_add` |
| `shirt` | admin, picker | `kit_corp_shirt` |
| `bib` | admin, picker | `kit_corp_bib` (count optional) |
| `undo` | admin, picker | `kit_corp_undo` |
| `close` | admin, picker | `kit_corp_box_close` |
| `check` | admin, picker | `kit_corp_box_check` |
| `reopen` | admin, picker | `kit_corp_box_reopen` |
| `reprint` | admin, picker | `kit_print_send` of `order_box` or `manifest`, for a box of the picker's task (admin: any) |
| `zone` | admin, picker | `kit_corp_zone` |
| `zone-full` | admin, picker | `kit_corp_zone_full` |
| `drop` | admin, picker | `kit_corp_drop` |

  Every answer that changes the task carries the fresh `loadCorpTask`, so the screen redraws from one source.
- [x] **Step 2: kit route**: `generate`, `box`, `scan`, `reset` and their zod cases go. `set-channel` first checks for
  a corporate order of that company: `<company> has an order: its runners can't change channel`. `swap-size` and
  `desk-collect` map `lockMessage`.
- [x] **Step 3: registrations `[id]` route**: PATCH (edit, category change) and DELETE map `lockMessage` to 409.
- [x] **Step 4: inventory route**: `stock-create` takes `forExpo` (T-shirts only in the zod refine); new `stock-expo`
  (admin, inbound) → `kit_stock_box_set_expo`; `stock-lookup` returns `forExpo`.
- [x] **Step 5:** `grep -rn "kit_generate_boxes\|kit_scan\|loadBox\|loadManifest\|groupBoxesFor\|kit/pick\|kit/manifest" src`
  shows nothing left except the handover desk's own calls (Part 3).

  Result 5 Dec: done; the Step 5 grep shows only the desk's `groupBoxesFor` in `kit.ts` (Part 3) and `kit/picker`.

### Task 6: Labels and the print station

**Files:**
- Modify: `src/app/(app)/admin/(protected)/kit/labels/A6Label.tsx`, `.../kit/print/PrintStation.tsx`,
  `.../kit/labels/page.tsx`, `src/lib/inventory-shared.ts`

- [x] **Step 1: `A6Label`**: when `table` is set (manifest), the QR shrinks to about 1.8 inches at the top right, the
  company and box code sit top left, and the table (item, size, quantity; up to 8 rows, then `+ 3 more lines`) fills
  the middle. The total, packed by and time are at the bottom. Order box labels use the normal layout with the
  company as the title.
- [x] **Step 2: `PrintStation`**: nothing changes in the loop (it draws whatever `print-take` returns); its "last 10"
  list names the two new kinds.
- [x] **Step 3: Labels page**: the `groups` kind and its query go.

  Result 5 Dec: done; order box label and manifest checked on the print station in Task 11.

### Task 7: The picker's packing screen

**Files:**
- Create: `src/app/(app)/admin/(protected)/kit/picker/CorporateTask.tsx`
- Modify: `src/app/(app)/admin/(protected)/kit/picker/PickerStation.tsx`

- [x] **Step 1: Offer card**: a corporate offer reads "**<Company>** · <item> · O-0031", with due counts ("1,000
  bottles"; T-shirts "212 T-shirts, 7 sizes"). Accept and decline as today.
- [x] **Step 2: Header**: company (large), order code, item; `PrintPicker`; due, packed and left (a row per size for
  T-shirts). No runner names anywhere.
- [x] **Step 3: Where to take from**: the sources list (whole boxes, then the part box, each with code, count and
  location). BIBs: each run with folder and location.
- [x] **Step 4: The box steps**, one at a time, driven by the open box's status. One `ScanInput` reads every scan, and
  the step decides what it means:
  1. No open box: **New box** (disabled with "Pick a print station first" without one). Then "Scan the label that
     just printed" (`box-label`).
  2. Label checked, empty box: two buttons, **Whole stock box** (then scan it, `whole`) and **Count into this box**
     (then scan the stock box, `source`). BIB task: "Scan the BIB folder", then the first and last BIB, then the
     count field ("Count them and type the number") with **Add**.
  3. Counting: T-shirts: each scan is a shirt (`shirt`), with a big running count for the size; or **Type a
     quantity**. Bags and bottles: quantity field and **Add**. Weighable items: quantity and grams fields. A scan of
     another `SB-` code switches the source. **Undo last** shows the last lot ("Undo 24 × T-shirt M").
  4. **Close box** → "Scan the manifest that just printed, then the box label" (two scans; the first must be `MF-`).
  5. Packed: **New box**, or **Drop boxes** when nothing is left to pack.
  - **Reprint label** and **Reprint manifest** sit under the step; **Reopen** on a closed or packed box.
- [x] **Step 5: Drop**: "Take the boxes to **Z-03**". Scan the zone, then each packed box; the list ticks them off.
  **Zone full** asks nothing more (choice: no confirm) and shows the next zone. When the task is done: "Task done:
  T-shirts for <company>" and the picker goes back to waiting for offers.
- [x] **Step 6:** buzz once on ok, twice on a refusal (as the inbound screen). Every refusal shows the SQL message.

  Result 5 Dec: done; after Task 11 the alert slot keeps its height and the whole-box scan step got its own label.

### Task 8: Inbound: For expo

**Files:**
- Modify: `src/app/(app)/admin/(protected)/kit/inbound/InboundStation.tsx`

- [x] **Step 1: Create**: for T-shirts, a **For expo** switch. The button reads "Make 10 boxes of 50 for the expo".
- [x] **Step 2: Correct**: a T-shirt box shows "For expo" or "Corporate too", with **Set aside for expo** / **Use for
  corporate too**.
- [x] **Step 3: Stock**: T-shirt rows show "of which 400 for expo".

  Result 5 Dec: done; checked by Tasks 10 and 11.

### Task 9: Kit page: orders and progress

**Files:**
- Create: `src/app/(app)/admin/(protected)/kit/CorporateOrders.tsx`
- Modify: `src/app/(app)/admin/(protected)/kit/page.tsx`, `.../kit/KitControls.tsx`

- [x] **Step 1: `PocTable`**: each corporate company with no order gets **Create order**. It opens an in-page panel
  with the preview (runners, left out, BIB runs, T-shirts per size, PACK items, tasks) and **Create order O-…**
  (disabled with the reason when `canCreate` is false: "3 runners have no T-shirt size: fix them first"). A company with
  an order shows its code and status instead, and its channel toggle is disabled ("Has an order").
- [x] **Step 2: Corporate orders card** (polls `orders` every 5 seconds): one row per order: company, code, status
  (`Packing`, `Ready in Z-03, Z-04`), and per item: due, packed, dropped, a bar, and the task state ("Offered to
  Ravi", "Packing: Ravi", "Waiting: no active picker has Bottle", "Done"). Late runners: "2 runners of <company>
  registered after its order: they collect at the expo".
- [x] **Step 3: Remove**: `GenerateBoxesButton`, `ResetBoxesButton`, the Manifest link, the group-box KPIs, the "no box
  yet" card, and the manifest and group-box label links. `CorporateHandoverControls` (receivers, override code, photo)
  stays for Part 3.
- [x] **Step 4: Exceptions desk**: "Create bag" and "Pack" go.
- [x] **Step 5: delete** `kit/pick/` and `kit/manifest/`; fix every link to them (grep). Known: the sidebar's **Pick**
  item (`AdminShell.tsx`, key `kit-pick`), the Kit page's "Pick & pack" tile (`kit/page.tsx`), the exceptions desk's
  "Pack" link.

  Result 5 Dec: done; after Task 11 the preview's T-shirt sizes are sorted.

### Task 10: App checks

- [x] **Step 1:**
```bash
cd "e:/GitHub/Cloned Repo/TGCG"
npx tsc --noEmit && npm run build
npx eslint <every changed or new file> --max-warnings=0
```
`npx eslint src` fails only on the pre-existing `src/site/` errors, so lint the changed files by path.

  Result 5 Dec: `tsc` clean; eslint clean on every changed file; `npx next build --webpack` passes. Turbopack
  `npm run build` crashes in this folder only (PostCSS subprocess out of memory, with `node_modules`/`.next` shared
  with a running `next dev`) and passes on a fresh worktree with its own `npm ci`: the environment, not the code.

### Task 11: Browser checks (local, prod data)

Use `localhost`. Production data is read only through the app's own API. Test rows are named so they can be found
and deleted.

- [ ] **Step 1 (before 0047 is applied):** the Kit page and the picker screen load and say "Run migration 0047 first"
  where they need it, not a crash.
- [x] **Step 2 (after the user applies 0047; Task 12):** with the user's yes before any write, set up a test company:
  2 paid test runners moved to corporate under `Test 0047 Co` (the parked TGCG-0869/0870 are checked in, so they are
  left out: use them to see "left out", or make 2 new ones). Admin `/v?as=print` tab named `T1`; picker tab. Create the
  order; accept the tasks; pack a T-shirt box by scans (typed code), a whole bottle box, weighed clips, a BIB run;
  check labels and manifest PDFs (4 × 6, QR readable, no runner names); drop into a zone; see the order go ready and
  the progress card.
- [x] **Step 3: Clean up**: the test order and its boxes, lines, manifests, needs, runners and tasks, the stock boxes,
  the zone assignment and the print jobs. A SQL block for the user, written at the time with the codes made.

  Result 5 Dec: Step 2 passed on production data (test order O-0026). Step 1 not run: 0047 was live before the
  check. Three fixes after it: the CorporateTask alert slot keeps its height, the whole-box scan step's label, the
  preview's T-shirt sizes sorted. Step 3: the user ran the clean-up SQL on production, every count 0.

### Task 12: Production (the user)

- [x] **Step 1:** the user applies 0047. Expected: `Success. No rows returned`, and the notice with the deleted
  counts (Messages tab).
- [x] **Step 2:** the user runs the 0047 test. Expected: `TEST REPORT: 0 failed`.

  Done 5 Dec on production: `TEST REPORT: 0 failed`. 0047 drops no function, so the live app's old group-box
  actions keep running until Task 5 removes them; the live app stopped writing the `pack` picker item in 0037, so
  the new picker-items check refuses nothing it sends.
- [ ] **Step 3 (optional):** the 0046 test now says `2 failed`, both expected (the order box and manifest print checks:
  see Task 2 Step 3). Any other fail is new and must be looked at.

### Task 13: Spec and memory

- [x] **Step 1:** add decision 30 to the spec's table: "Expo T-shirt boxes are marked For expo at inbound; corporate
  packing refuses them" (5 Dec).

### Task 14: Commit and push (on the user's go-ahead only)

- [x] **Step 1: Commit**: the migration, the test, the plan, the spec, and every changed `src/` file by path (not
  `.taste-skill/` or `shots/`). Message `0047: corporate orders: tasks, packing with label checks, manifests, zones`,
  with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- [x] **Step 2: Push** (deploys production): `git fetch`, then
  `GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never timeout 45 git push origin main`.
- [x] **Step 3: After the deploy:** on www.tgcg.run, the Kit page shows the Corporate orders card and Create order per
  company, with no write.

  Result 5 Dec: committed and pushed as e1ef144; the Vercel build was READY; the Kit page shows "No corporate order
  yet." (ticked 7 Dec, with Part 3's commit).

## Schedule

| Day | Work |
|---|---|
| 6 Dec | Tasks 1–2 (test and migration on PGlite) |
| 7 Dec | The user applies 0047 and runs the test; Tasks 3–5 |
| 8–9 Dec | Tasks 6–10 |
| 10 Dec | Task 11 with the user; fixes |
| 11 Dec | Commit and push (target) |
