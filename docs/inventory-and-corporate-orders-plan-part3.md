# Corporate handover (Part 3 of 4): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On 17 Dec the handover desk hands each company its order boxes from its zones. It lists ready orders first,
and a newly ready one flashes and chimes. The desk shows what to count: each box's contents and the totals per item.
It records a short when the rep counts one, and an admin turns the short into a top-up task (or closes it). When an
order's last box goes out, every runner in the order is marked collected and the order is `fulfilled`. The exceptions
desk card says where the company's order is.

**Architecture:** One migration, 0048. A handover part is every order box of the order that waits in a zone
(`staged`) at that moment, as 0045 did for group boxes. The new `kit_corp_handover` reuses 0042's receiver, code and
photo checks and writes `kit_handovers` with a new `order_id`. A new table, `kit_order_shorts`, holds shorts. A top-up
adds a `kit_order_needs` row (`source 'topup'`, already allowed by 0047) and puts it into the order's open task for that
item, or makes a new task. The rest is Part 2's packing and drop, unchanged. The desk reads orders through a new
loader, `src/lib/corporate-handover.ts`. The old group-box functions stay in the database unused (spec 13).

**Tech Stack:** Supabase Postgres (plpgsql, service-role RPCs), Next.js 16 App Router (client components), zod.

**Spec:** [docs/inventory-and-corporate-orders-design.md](inventory-and-corporate-orders-design.md), sections 7, 8, 9,
14–17 and decisions 9, 12, 16. Plus the three answers of 5 Dec below (choices I, K and L).

**How this plan is written:** as for Parts 1 and 2. It gives every table change in full and, for every function, its
inputs, rules and exact messages. The test checks those rules. It also covers each screen's steps and wording.

---

## Ground rules (read first)

- Windows; Git Bash and PowerShell. Files are LF (`core.autocrlf` is true).
- Migrations 0001–0047 are applied to production and frozen: never edit them. This plan adds 0048. Tests
  `supabase/tests/0030`–`0047` are frozen too. 0048 may **replace** earlier functions (`create or replace`) only
  where every earlier test still passes. It adds new functions rather than changing `kit_handover` (both signatures)
  or `kit_override_code`, which the 0041–0045 tests call with group boxes (choice A).
- The user applies migrations **by hand** in the TGCG Supabase SQL editor. Never use the Supabase MCP (another
  project).
- SQL dry runs use PGlite (no Docker):
  ```bash
  cd C:/Users/USER/AppData/Local/Temp/claude/fd0cb19bf8bf7793/b0ca13ce-da3f-45cc-b711-3be9ab6d1bfa/scratchpad/pgl
  node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "<test file>" ...
  ```
  If that folder is gone, rebuild it in this session's scratchpad: `npm i @electric-sql/pglite`. `run2.mjs` applies
  every migration in order, then each extra file, and prints `== <file> ok` or the error. Stub schemas `auth` and
  `storage` and roles `anon`, `authenticated`, `service_role` go first. The seed is paid runners.
- Next.js 16: read the relevant guide in `node_modules/next/dist/docs/` before writing a route handler or page.
- **No runner names or mobiles** on the handover desk, the picker screen or the progress view. The desk sees company
  names, order and box codes, items, sizes, quantities, BIB runs and zones (spec 14), plus the company's receivers
  (name and last 4 digits, as 0042). The exceptions desk card already shows one runner to desk staff; that stays.
- Plain wording ("1 box", "3 boxes"); no `window.confirm`. Destructive or final steps use an in-page orange confirm.
- Commit and push only on the user's go-ahead (Task 12).

## Choices this plan makes

| | Choice | Why |
|---|---|---|
| A | New functions `kit_corp_handover` and `kit_corp_override_code`. `kit_handover` (8 and 9 inputs), `kit_override_code` and `kit_stage` stay as they are, unused by the app. | Spec 13: the 0041–0045 tests build group boxes and call those functions by name. Replacing them would change what those frozen tests see. |
| B | A **part** is every box of the order that is `staged` (in a zone) when the volunteer signs. The volunteer scans each one out, and the set must match exactly (0045's rule). When anything is still to come (a task of the order not done), the first sign-off answers `result 'part'` and changes nothing. The volunteer confirms with the orange **Hand over these 5 now** button. | Spec 7: "the same steps as 0042–0045 … handover in parts with the orange confirm". A task that isn't done is the only way more boxes can still come: a task is done only once all its boxes are dropped (0047). |
| C | The desk's **Stage** tab goes. Dropping a box in a zone (Part 2) is the staging. | Order boxes reach `staged` through `kit_corp_drop`. |
| D | The desk lists **Ready** orders first, oldest ready first, with their zones. Then come **In progress** orders with "4 of 6 items ready" (tasks done of tasks) and, when some boxes already wait, "3 boxes in Z-03". **Handed over** orders come last, greyed out. The list polls every 5 seconds. An order that turns ready between two polls flashes for 10 seconds and chimes once (`chime()` from `expo-client.ts`). Orders that are already ready when the page loads don't flash. | Spec 7. An in-progress order with boxes in a zone can go out as a part. |
| E | **What to count** (one order open): (1) the boxes of this part: box number, code, zone, and each line (item, size, quantity; BIB lines as runs `21043–21057`); (2) a totals table per item, with a row per size for T-shirts: **Due**, **Handed over before**, **In this part**, **Still to come**. "Still to come" = due − handed over − in this part, never below 0. | Spec 7: "the total due per item next to the total in boxes". The rep counts what is in front of them, so the part gets its own column. |
| F | `kit_handovers` gains `order_id` (null for the old group-box rows). | A part belongs to an order. The Kit page and the exceptions desk read the parts through it. |
| G | **Collected:** when a part leaves the order `ready` (every task done) with no box not handed over, the order becomes `fulfilled`. `fulfilled_at` is set only the first time, and `fulfilled_by` each time. Every runner in `kit_order_runners` who isn't checked in becomes `checked_in` (`checked_in_at` now). A runner already checked in keeps their time. An earlier part marks nobody. An open short without a top-up doesn't hold the order back. | Spec 9, which also says a top-up made afterwards changes nothing for the runners. |
| H | **A top-up after fulfilled** sends the order back to `picking` (spec 8: "in progress") and clears `ready_at`. `fulfilled_at` stays. `kit_reg_collected` counts a runner as collected when their order has a `fulfilled_at`, so a later top-up doesn't make collected runners uncollected. | Spec 9: "the runners are already collected, and nothing changes for them". |
| I | **Answered 5 Dec: no BIB shorts.** The short form offers T-shirt, Bag, Bottle, Napkin and Bib clips. A BIB short is refused as `A missing BIB is sorted at the exceptions desk at the expo`. | BIBs are specific numbers, and packing refuses a BIB that was already packed. |
| J | A short is item, size (T-shirts only), quantity and an optional note (up to 200 characters). The quantity is at most what has reached the desk for that item and size, meaning the lines in the order's boxes that are `staged` or `handed_over`. Otherwise: `Only 2 × T-shirt M have reached the desk`. The desk (role `handover`) and admins can record a short. | Spec 7. A short can't be more than the rep was given. |
| K | **Answered 5 Dec: an admin can close a short without a top-up,** with a reason of at least 3 characters. The reason is logged. The short then shows `Closed: <reason>` and isn't an alert any more. A short that has a top-up can't be closed. | For a wrong short, items found later, or stock that ran out. |
| L | **Answered 5 Dec: an admin can record a short from the Kit page too,** on the order's row, with the same form and rules (J). It is marked as from the Kit page (`source 'admin'`). | For a short found after the boxes have left (HR phones the next morning). |
| M | **Make top-up** (admin) adds a need (`source 'topup'`, `short_id`) of the short's quantity. If the order has an open task of that item (`queued`, `offered` or `accepted`), the need goes into it and no task is made. Otherwise a new task of that item is queued. The order goes back to `picking` if it was `ready` or `fulfilled`, and `kit_dispatch` runs. | Spec 8. Two open tasks of one item would pack against the same due count. 0047's packing works per order and item, so the open task simply has more left to pack. |
| N | The picker's task shows a **Top-up** pill when the task was made by a top-up (`kit_order_shorts.task_id`), and so does the offer card. Due, packed and left stay order-wide per item, as in Part 2. | The picker sees why a "done" company is back. No packing rule changes. |
| O | **Admin alert:** the Kit page's Corporate orders card (polling every 5 s since Part 2) shows an orange banner at the top for open shorts ("2 open shorts: Pinecrest Steel 5 × T-shirt M · …"). It chimes once when a new open short appears after the page has loaded. Each order row lists its shorts with **Make top-up** and **Close**. | Spec 7: "the admin is alerted on the Kit page". |
| P | **Override code** for orders (`kit_corp_override_code`): allowed while the company has an order with a box still to go out, or one not yet fulfilled. The codes table, the WhatsApp code and the 15-minute rules are 0042's, unchanged. | Choice A. Codes are per company (`kit_group`), so `sendHandoverCode`, `verifyHandoverCode` and `verifyAdminCode` need no change. |
| Q | The 0041 "runners in no box" question goes. An order's runners are fixed when it is made (spec 3), and late runners stay expo (the Kit page lists them, Part 2). | Nothing to ask at the desk. |
| R | **Exceptions desk card** for a corporate runner: in an order: `Corporate: <company> · order O-0012 · packing` / `… · ready in Z-03, Z-04` / `… · 3 of 5 boxes handed over` (once any part is out and boxes remain) / `Handed over to <receiver> · 18 Dec 18:20` (the part that fulfilled it, with OTP/admin override and the photo button). The runner's company has an order and the runner isn't in it: `Corporate: <company> · not in order O-0012`. No order yet: `Corporate: <company> · no order yet`. "Collected" on the card = `kit_reg_collected` (choice H). | Spec 9's wording, with the two cases it doesn't cover. |
| S | `loadGroupBoxes`, `loadGroupHandoverInfo`, `groupBoxesFor` and the kit route's `stage` and `groups` actions go. The `handover-photo` route and `kit-handover-codes.ts` stay; only `createOverrideCode` calls the new function. | Spec 13; nothing reads group boxes after this part. |
| T | No new label or print kind. | The desk scans the order box labels from Part 2. |

## File map

| File | Status | Responsibility |
|---|---|---|
| `supabase/tests/0048_corporate_handover_test.sql` | create | Checks every rule below, then rolls back by raising the report |
| `supabase/migrations/0048_corporate_handover.sql` | create | `kit_order_shorts`, `kit_handovers.order_id`, `kit_order_needs.short_id`, the functions, rights |
| `src/lib/corporate-handover.ts` | create | Server loaders: the desk's order list, one order's handover view, the Kit page's handover info per company, the exceptions desk's corporate status per runner |
| `src/lib/corporate-shared.ts` | modify | Types: `HandoverOrderRow`, `HandoverOrderView`, `CorpShort`; `CorpOrder` gains `shorts` and `handedOver`; `CorpTaskView` gains `topup` |
| `src/lib/corporate.ts` | modify | `loadCorpOrders` adds shorts and boxes handed over; `loadCorpTask` adds `topup` |
| `src/lib/expo.ts` | modify | `loadPickerState`: the corporate offer carries `topup` |
| `src/lib/kit.ts` | modify | `loadGroupBoxes`, `loadGroupHandoverInfo`, `groupBoxesFor` and their types go; `KitRunnerLookup.groupBox` becomes `corporate` (from `corporate-handover.ts`) |
| `src/lib/kit-handover-codes.ts` | modify | `createOverrideCode` calls `kit_corp_override_code` |
| `src/app/api/admin/kit/route.ts` | modify | `stage` and `groups` go; new `handover-orders`, `handover-order`, `short`; `handover` calls `kit_corp_handover` with `orderId` |
| `src/app/api/admin/kit/corporate/route.ts` | modify | New admin actions `short`, `topup`, `short-close` |
| `src/app/(app)/admin/(protected)/kit/handover/HandoverStation.tsx` | rewrite | The order list, one order's handover with what to count, report short, receiver check, part confirm, sign-off |
| `src/app/(app)/admin/(protected)/kit/handover/ShortForm.tsx` | create | The short form, shared by the desk and the Kit page |
| `src/app/(app)/admin/(protected)/kit/handover/ReceiverCheck.tsx` | modify | Wording only ("Scan every box out" stays; `group` is the company) |
| `src/app/(app)/admin/(protected)/kit/handover/page.tsx` | modify | Title and subtitle |
| `src/app/(app)/admin/(protected)/kit/CorporateOrders.tsx` | modify | Shorts banner and chime; per order: shorts with Make top-up / Close, Report short, boxes handed over |
| `src/app/(app)/admin/(protected)/kit/KitControls.tsx` | modify | `CorporateHandoverControls` reads the new handover info |
| `src/app/(app)/admin/(protected)/kit/page.tsx` | modify | Loads the new handover info; the tile reads "Corporate handover" |
| `src/app/(app)/admin/(protected)/kit/exceptions/ExceptionsDesk.tsx` | modify | The corporate line and pills (choice R) |
| `src/app/(app)/admin/(protected)/kit/picker/CorporateTask.tsx`, `.../picker/PickerStation.tsx` | modify | The Top-up pill (choice N) |

---

## The data (0048)

Every new table: RLS on, no policies. Every new function: execute revoked from `public, anon, authenticated`, granted
to `service_role`. Safe to re-run.

```sql
-- Parts belong to an order (choice F)
alter table kit_handovers add column if not exists order_id uuid references kit_orders (id);
create index if not exists kit_handovers_order_idx on kit_handovers (order_id) where order_id is not null;

-- Shorts (choices I, J, K, L)
create table if not exists kit_order_shorts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references kit_orders (id) on delete cascade,
  item text not null check (item in ('tshirt', 'bag', 'bottle', 'napkin', 'clip')),   -- no BIB (choice I)
  size text check (size in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL')),
  qty int not null check (qty > 0),
  note text check (char_length(note) <= 200),
  source text not null check (source in ('desk', 'admin')),
  reported_by text,
  reported_at timestamptz not null default now(),
  status text not null default 'open' check (status in ('open', 'topped_up', 'closed')),
  task_id uuid references kit_tasks (id),            -- the task the top-up went into
  topped_up_by text,
  topped_up_at timestamptz,
  closed_reason text,
  closed_by text,
  closed_at timestamptz,
  check ((item = 'tshirt') = (size is not null)),
  check ((status = 'topped_up') = (task_id is not null)),
  check (status <> 'closed' or char_length(closed_reason) >= 3)
);
create index if not exists kit_order_shorts_order_idx on kit_order_shorts (order_id);
alter table kit_order_shorts enable row level security;

-- A top-up need names its short (choice M). 0047's unique index covers source 'order' only, so top-ups can repeat.
alter table kit_order_needs add column if not exists short_id uuid references kit_order_shorts (id);
alter table kit_order_needs drop constraint if exists kit_order_needs_short_check;
alter table kit_order_needs add constraint kit_order_needs_short_check check ((source = 'topup') = (short_id is not null));
```

Logging: every change writes a `kit_log` row (`actor` = the email). Actions: `handover` (as 0045, detail with the
order code), `order_fulfilled`, `short`, `topup`, `short-close`, `override_code` (as 0042).

## The functions (0048)

Codes are `upper(trim(…))`. Quantities in messages use `kit_n` (0047), and `<what>` is `kit_corp_what(item, size,
qty)`, for example `5 × T-shirt M` (0047). `<items>` is a list of `kit_inv_item_name` joined by `, ` in Part 2's item
order (`T-shirt, BIB, Bottle, Bag, Napkin, Bib clip set`).

**Helper `kit_corp_reached(p_order uuid, p_item text, p_size text) → int`**: the sum of lines of the order's boxes in
status `staged` or `handed_over` for item and size (size null = every size).

### Handover

**`kit_corp_handover(p_order uuid, p_receiver_id uuid, p_code_id uuid, p_photo_path text, p_codes text[], p_actor
text, p_confirm_part boolean) → jsonb`**. The order row is locked `for update`, then its boxes. `<company>` is
`kit_group`. The checks run in this order:

| Case | Answer |
|---|---|
| not a corporate order | `Order not found` |
| no `staged` box, order `fulfilled` | `<company> is already handed over` |
| no `staged` box otherwise | `No box of <company> is in a zone yet` |
| the scanned codes (distinct, upper) ≠ the staged codes | `Scanned boxes don't match: scan every box of <company> waiting in <zones> out` (zones of the staged boxes, `Z-01, Z-02`) |
| a task of the order not done or cancelled, and not `p_confirm_part` | `{ok:false, result:'part', staged:<n>, toCome:[items], message:'Still to come: <items>. Hand over this box now?'}` (`these <n> boxes now?`); nothing changes |
| receiver not one of the company's (`kit_group_receivers`) | `Pick an authorised receiver of <company>` |
| code: 0045's checks, the same messages | `Verify the WhatsApp code first` · `This code was sent to a different receiver: send a new one` · `This code was already used for a handover` · `The code was verified more than 15 minutes ago: send a new one` |
| photo: 0045's checks, the same messages | `Take a photo of the receiver with the boxes` · `The photo upload wasn't recognised: take it again` |
| handed over, more to come | ok, `Handed over: 3 boxes · still to come: <items>`, `result 'part_done'` |
| handed over, the order complete (choice G) | ok, `Handed over: 1 box. <company> is complete: <n> runners collected`, `result 'fulfilled'`, where n = the order's runners |

Writing: a `kit_handovers` row (`order_id`, `kit_group`, receiver name and mobile, `box_count`, `handed_by`,
`receiver_id`, `verified_by`, `code_id`, `photo_path`); the code's `handover_id`; the part's boxes `handed_over`,
`handed_over_at`, `handover_id`. Then, when the order is `ready` and no box of it is left that isn't `handed_over`:
status `fulfilled`, `fulfilled_at = coalesce(fulfilled_at, now())`, `fulfilled_by`, runners checked in (choice G),
log `order_fulfilled`. Answer fields: `handoverId`, `boxes`, `fulfilled`, `runners` (newly checked in),
`receiverName`, `verifiedBy`.

The log line: `<code> <company> → <receiver> (<mobile>) · 3 boxes · part: <items> to come · OTP · photo` (the
`part:` bit only for a part; `admin override (<by>: <reason>)` in place of `OTP`), as 0045 writes it.

**`kit_corp_override_code(p_event_id uuid, p_group text, p_code_hash text, p_reason text, p_admin text) → jsonb`**:
0042's `kit_override_code` with the order rule (choice P).

| Case | Answer |
|---|---|
| reason under 3 characters | `Enter a reason (at least 3 characters)` |
| no corporate order of that company | `<company> has no order yet` |
| the order is `fulfilled` and every box is `handed_over` | `<company> is already handed over` |
| made | ok, `id` (the row in `kit_handover_codes`, kind `override`, 15 minutes); log `override_code` |

### Shorts and top-ups

**`kit_corp_short_report(p_order uuid, p_item text, p_size text, p_qty int, p_note text, p_source text, p_actor text)
→ jsonb`**

| Case | Answer |
|---|---|
| not a corporate order | `Order not found` |
| item `bib` (choice I) | `A missing BIB is sorted at the exceptions desk at the expo` |
| item not one of the five | `Unknown item` |
| T-shirt without a known size | `Pick the T-shirt size` (any size given for another item is ignored) |
| qty null or < 1 | `Type how many are missing` |
| nothing of it reached the desk | `No <item> [<size>] has reached the desk yet` |
| qty > reached (choice J) | `Only <reached as <what>> have reached the desk` |
| recorded | ok, `shortId`, `Short recorded: <what> for <company>`; log `short` |

`p_source` is `desk` or `admin` (the route sets it); the note is trimmed, cut to 200, and empty becomes null.

**`kit_corp_topup(p_short uuid, p_admin text) → jsonb`** (choice M). The short and its order are locked.

| Case | Answer |
|---|---|
| no such short | `Short not found` |
| `topped_up` | `This short already has a top-up` |
| `closed` | `This short is closed` |
| into an open task | ok, `taskId`, `newTask false`, `Top-up made: <what> for <company>: added to the open <item> task` |
| a new task | ok, `taskId`, `newTask true`, `Top-up made: <what> for <company>: a new <item> task` |

Writing: the need (`source 'topup'`, `short_id`, size, qty, `created_by`); the task (when new: `kind` = item,
`queued`); the short `topped_up`, `task_id`, by, at; the order back to `picking` with `ready_at` null when it was
`ready` or `fulfilled` (choice H); log `topup`; `kit_dispatch`.

**`kit_corp_short_close(p_short uuid, p_reason text, p_admin text) → jsonb`** (choice K)

| Case | Answer |
|---|---|
| reason under 3 characters | `Enter a reason (at least 3 characters)` |
| no such short / topped up / closed | as `kit_corp_topup` |
| closed | ok, `Short closed: <what> for <company>`; `closed_reason`, by, at; log `short-close` |

### Collected

**`kit_reg_collected(p_reg uuid)`** (replaced): 0041's four tests, kept word for word, plus `or exists (select 1 from
kit_order_runners x join kit_orders o on o.id = x.order_id where x.registration_id = p_reg and o.fulfilled_at is not
null)` (choice H).

---

### Task 1: The failing test

**Files:**
- Create: `supabase/tests/0048_corporate_handover_test.sql`

- [x] **Step 1: Write the test script**, in the pattern of the 0047 test (`pg_temp.chk`, `pg_temp.no`, `pg_temp.yes`,
  the live event, one `do` block, raise the report). Test rows use the company `Test 0048 Co`, station `T48`, names
  starting `Test 0048`, picker `test0048-ts@test.local`. Other pickers of the event are paused for the run. Setup:
  - a location, 2 zones (`kit_zone_create`), station `T48` (`kit_print_take`), stock boxes T-shirt M of 10 and L of
    10 put away;
  - 4 paid runners of one race category, `kit_channel 'corporate'`, `kit_group 'Test 0048 Co'`, sizes M, M, L, L,
    `kit_bib false`, `kit_bag false`, `kit_tshirt true` (so the order is one T-shirt task: M 2, L 2), with free BIB
    numbers found as the 0047 test finds them;
  - a receiver (`kit_receiver_add`, mobile `9999900048`); codes and photo paths made as the 0045 test makes them
    (a verified `kit_handover_codes` row per sign-off; `<event>/<uuid>.jpg`);
  - a helper `pg_temp.box(task, stock, qty, picker)`: new box, label check, source, add, close, manifest check (Part
    2's functions), returning the box code. Then `kit_corp_zone` and `kit_corp_drop` in the test itself.

  It checks:
  1. **Shape:** `kit_order_shorts` exists, RLS on; `kit_handovers.order_id` and `kit_order_needs.short_id` exist; both
     `kit_handover` signatures and `kit_override_code` still exist (choice A).
  2. **Nothing in a zone:** order created and accepted; `kit_corp_handover` refused `No box of Test 0048 Co is in a
     zone yet`; an unknown order id refused `Order not found`.
  3. **Part 1:** box 1 = 2 × M, dropped (the task stays accepted: 2 L left). Scanned `{}` and `{box1, KB-99999999}`
     refused (`Scanned boxes don't match: … waiting in <zone> out`); a correct scan answers `result 'part'`,
     `Still to come: T-shirt. Hand over this box now?`, and nothing changed (box `staged`, no `kit_handovers` row);
     with `p_confirm_part`: a wrong receiver refused; an unverified code refused; no photo refused; then ok: `Handed over:
     1 box · still to come: T-shirt`, the box `handed_over` with `handover_id`, the row's `order_id`, the code used,
     no runner checked in, the order still `picking`. The same code again refused (`already used`).
  4. **Shorts:** BIB refused (choice I); Bottle `No Bottle has reached the desk yet`; T-shirt with no size refused; L
     `No T-shirt L has reached the desk yet`; M qty 0 refused; M 3 refused `Only 2 × T-shirt M have reached the desk`;
     M 1 recorded (`source 'desk'`, the note kept).
  5. **Top-up into the open task:** `kit_corp_topup` on that short: `added to the open T-shirt task`, `newTask false`;
     a `topup` need of 1 M with its `short_id`; still one T-shirt task; due M is 3; the short `topped_up` with the
     task. A second top-up refused (`already has a top-up`); closing it refused (same message).
  6. **Close:** another short M 1; close with `ok` refused (reason); close with a reason: ok, `closed`, reason kept;
     top-up on it refused `This short is closed`.
  7. **Ready:** box 2 = 1 × M + 2 × L (one box, two sources), dropped: the task done, the order `ready`.
  8. **Override code:** `kit_corp_override_code` for the company: ok while box 2 waits; `Test 0048 Nobody` refused
     `has no order yet`; a short reason refused.
  9. **Last part:** runner 1 set `checked_in` with `checked_in_at` 1 Jan 2026 beforehand. Scanning box 1 and box 2
     refused (box 1 is already out); box 2 alone: ok, `result 'fulfilled'`, `Handed over: 1 box. Test 0048 Co is
     complete: 4 runners collected`; order `fulfilled` with `fulfilled_at`; all 4 runners checked in, runner 1 still
     at 1 Jan; `kit_reg_collected` true for each; the zone free again (`kit_corp_zone_free`); log `order_fulfilled`.
     Then `kit_corp_handover` again refused `is already handed over`; `kit_corp_override_code` refused the same.
  10. **Late short and top-up after fulfilled (choices H, L):** a short L 1 with `source 'admin'`: ok. Top-up: `a new
      T-shirt task`, `newTask true`; the order `picking`, `ready_at` null, `fulfilled_at` unchanged; runners still
      checked in; `kit_reg_collected` still true; the new task offered to the test picker. Pack 1 × L, zone, drop:
      the order `ready`. The last handover: ok, `fulfilled` again, `fulfilled_at` still the first one.
  11. **Rights:** every new function service role only (`kit_corp_reached`, `kit_corp_handover`,
      `kit_corp_override_code`, `kit_corp_short_report`, `kit_corp_topup`, `kit_corp_short_close`, and the replaced
      `kit_reg_collected`).

  Expected once the migration exists: an error that starts with `TEST REPORT: 0 failed`.

  Written 7 Dec (55 checks). Differences from the list above, none of them a rule change:
  - The "same code again" check is in section 9, not 3. After part 1 no box waits in a zone, so `No box of … is in a
    zone yet` comes first (as the table's order says). In section 9, with box 2 waiting, `c1` is refused `This code
    was already used for a handover`. Section 9 also checks a used photo.
  - `pg_temp.box` takes arrays of stock boxes and quantities, so box 2 (1 × M from one stock box, 2 × L from another)
    is one call.
  - Extra checks: an unknown order and an unknown item or size for a short; an unknown short for top-up; closing twice.

- [x] **Step 2: Run it before the migration exists, to see it fail** (expected: `relation "kit_order_shorts" does not
  exist` or `function kit_corp_handover(…) does not exist`).

  Result 7 Dec: `function kit_corp_handover(uuid, uuid, uuid, text, text[], text, boolean) does not exist`.

### Task 2: Migration 0048

**Files:**
- Create: `supabase/migrations/0048_corporate_handover.sql`

- [x] **Step 1: Write the migration**: header comment (what changes; choices A, B, G, H, I, M, P; "Safe to re-run.
  Service role only."), `begin;`, the data section, the helper and functions, RLS, the revoke/grant loop, `commit;`.

  Written 7 Dec. Beyond the tables above:
  - Two more helpers, service role only like the rest: `kit_corp_to_come(order)` (the items of tasks not done, by
    name, in Part 2's order: the part message and the log use it) and `kit_corp_short_check(short)` (`Short not
    found` / `already has a top-up` / `is closed`, shared by top-up and close).
  - `result 'part'` gives `toCome` as item keys (`["tshirt"]`); the message has the names.
  - `kit_corp_handover` ignores blank scanned codes. When a part neither leaves items to come nor fulfils the order
    (it can't happen: a ready order has every box in a zone or out), it answers `result 'done'`, `Handed over: 2 boxes`.
  - `kit_corp_short_report` takes `T-shirt` or `tshirt` (any case), refuses a source other than `desk` / `admin`
    (`Unknown source`; the route sets it), and says `Only 1 × Bottle has reached the desk` for 1 (plain wording).
  - Log details: `short` `O-0012 Test Co: 1 × T-shirt M (desk) · <note>`; `topup` `O-0012 Test Co: 1 × T-shirt L (new
    task)`; `short-close` `… · <reason>`; `order_fulfilled` `O-0012 for Test Co: 4 runners collected`.
- [x] **Step 2: Run the 0048 test on PGlite.** Expected: `TEST REPORT: 0 failed`. Fix the migration (not the test),
  unless the test is wrong against this plan; write any such case here.

  Result 7 Dec: `TEST REPORT: 0 failed` (55 checks) on the first run. To prove the test can fail, a copy with one
  expected message changed gave `1 failed` on exactly that check.
- [x] **Step 3: Run the earlier tests that still run**: 0030, 0035, 0037, 0038, 0040–0047. Expected, as after 0047:
  0030 = 9 failed, 0035 = 4, 0042 = 1, 0046 = 2 (all known by name), the rest 0. Write any change here with the
  reason. 0041 checks `kit_reg_collected`, which only gains a test (choice H), so it must stay 0.

  Result 7 Dec (PGlite, 0001–0048): 0030 = 9 failed, 0035 = 4, 0042 = 1, 0046 = 2, the same checks by name as in
  Part 2's Task 2. 0037, 0038, 0040, 0043, 0044, 0045, 0047 = 0 failed. **0041 doesn't run, and that is not new:**
  its test calls the 7-input `kit_handover(…, p_name, p_mobile, …)` that 0042 dropped, so it stops with `function
  kit_handover(uuid, text, unknown, unknown, text[], unknown) does not exist`. It does the same on 0001–0047 alone,
  and Part 2 left it out of its list for that reason. "0041 must stay 0" above was wrong. The new `kit_reg_collected`
  is 0041's function word for word plus one more `or exists`, so it can only turn a runner collected who is in a
  corporate order that was fulfilled.
- [x] **Step 4: Run the migration twice** to prove it re-runs, then the 0048 test again: `0 failed`.

  Result 7 Dec: 0048 applied a second time (`ok`), then the 0048 test: `0 failed`.

### Task 3: Server side

**Files:**
- Create: `src/lib/corporate-handover.ts`
- Modify: `src/lib/corporate-shared.ts`, `src/lib/corporate.ts`, `src/lib/expo.ts`, `src/lib/kit.ts`

- [x] **Step 1: `corporate-shared.ts` types:**
  - `CorpShort` {id, item, size, qty, note, source, status, reportedAt, reportedBy, closedReason, taskItem};
  - `HandoverOrderRow` {id, code, company, status, readyAt, zones (staged boxes), tasks {done, total},
    boxes {total, staged, handedOver}, openShorts};
  - `HandoverOrderView` {row, receivers [{id, name, mobileLast4}], part [{code, no, zone, lines [CorpLine-like:
    item, size, qty, bibFrom, bibTo]}], totals [{item, size, due, handedBefore, inPart, toCome}], shorts,
    parts [{receiverName, at, boxes}]};
  - `CorpOrder` gains `shorts: CorpShort[]` and `boxes.handedOver`; `CorpTaskView` gains `topup: boolean`.
- [x] **Step 2: `corporate-handover.ts`** (`server-only`), paged reads as `loadCorpOrders` does:
  - `loadHandoverOrders(eventId)` → `HandoverOrderRow[]`, sorted ready (oldest `ready_at` first), then picking, then
    fulfilled (choice D);
  - `loadHandoverOrder(orderId)` → `HandoverOrderView | null` (choice E). No runner fields;
  - `loadCorpHandoverInfo(eventId)` → per company: receivers (full mobile, admin page only), `openBoxes` (order boxes
    not handed over), `totalBoxes`, `fulfilled`, handovers (id, receiver, verified by, photo, box count) oldest
    first. Same shape as the old `KitGroupHandoverInfo` plus `hasOrder` and `fulfilled`;
  - `corporateStatusFor(regIds)` → per runner `{company, orderCode, state: 'packing' | 'ready' | 'partly' | 'handed' |
    'not_in_order' | 'no_order', zones, boxesOut, boxesTotal, lastHandover {id, receiverName, at (IST), verifiedBy,
    hasPhoto}, collected}` (choice R).
- [x] **Step 3: `corporate.ts`**: `loadCorpOrders` reads `kit_order_shorts` and counts boxes `handed_over`;
  `loadCorpTask` sets `topup` when a short names the task. **`expo.ts`**: `loadPickerState`'s corporate offer carries
  `topup`.
- [x] **Step 4: `kit.ts`**: `loadGroupBoxes`, `loadGroupHandoverInfo`, `groupBoxesFor`, `KitGroupBoxes`,
  `KitGroupHandoverInfo`, `KitRunnerGroupBox` go. `lookupRunner` and `searchDeskRunners` fill `corporate` from
  `corporateStatusFor`. `grep -rn "groupBox\|loadGroupBoxes\|loadGroupHandoverInfo\|KitGroupHandoverInfo" src` shows
  nothing afterwards.

  Done 7 Dec. Differences: `CorpShort` has `taskStatus` (the top-up task's status: packing or done) in place of
  `taskItem`, which would only repeat `item`. `HandoverOrderView` also has `itemsToCome`, and each earlier part its
  `verifiedBy`. `CorpHandoverInfo` and `CorpRunnerStatus` live in `corporate-shared.ts` with the other types.
  `loadHandoverOrder(eventId, orderId)` takes the event, so it finds only that event's orders. A box's BIB lines that
  touch are joined into one run. The grep still finds the Kit page, `KitControls` and `ExceptionsDesk`: Tasks 6 and 7
  change those, and `tsc` fails only in them and in `HandoverStation` (Task 5) until then.

### Task 4: The API

**Files:**
- Modify: `src/app/api/admin/kit/route.ts`, `src/app/api/admin/kit/corporate/route.ts`, `src/lib/kit-handover-codes.ts`

- [x] **Step 1: kit route** (desk actions; `HANDOVER_ACTIONS` lists the volunteer's):

| Action | Roles | Does |
|---|---|---|
| ~~`stage`~~, ~~`groups`~~ | | gone (choices C, S) |
| `handover-orders` | admin, handover | `loadHandoverOrders` |
| `handover-order` | admin, handover | `loadHandoverOrder` (checks the order is the event's) |
| `handover` | admin, handover | the photo `exists` check as today, then `kit_corp_handover` with `orderId`, `confirmPart`; `confirmUnboxed` goes |
| `short` | admin, handover | `kit_corp_short_report` with `p_source 'desk'` |
| `handover-send-code`, `handover-verify-code`, `handover-admin-code` | admin, handover | unchanged |
| `receiver-add`, `receiver-remove`, `override-code`, `handover-photo-url` | admin | unchanged; `override-code` through the new function |

  Every answer that changes the order carries the fresh `loadHandoverOrder`, so the screen redraws from one source.
- [x] **Step 2: `kit-handover-codes.ts`**: `createOverrideCode` calls `kit_corp_override_code`.
- [x] **Step 3: corporate route** (admin): `short` (`p_source 'admin'`), `topup`, `short-close` (reason 3–200). Each
  answers with the fresh `loadCorpOrders`.

  Done 7 Dec. `handover` and `short` first check the order is the event's (`Order not found`), and answer with the
  fresh order (`order`) on a refusal too. `short`, `topup` and `short-close` on the corporate route take `eventId`
  and check the order or short belongs to it. Item and size are checked by the SQL functions, so the desk shows their
  words (`Unknown item`, `Pick the T-shirt size`). Lint is clean on every changed file.

### Task 5: The handover desk

**Files:**
- Rewrite: `src/app/(app)/admin/(protected)/kit/handover/HandoverStation.tsx`
- Create: `src/app/(app)/admin/(protected)/kit/handover/ShortForm.tsx`
- Modify: `.../handover/ReceiverCheck.tsx`, `.../handover/page.tsx`

- [x] **Step 1: Page**: title "Corporate handover", subtitle "Hand each company its boxes from its zones. The rep
  counts against the list before signing."
- [x] **Step 2: Order list** (choice D), polling `handover-orders` every 5 s: a row per order: company (large),
  order code, a pill (`Ready in Z-03, Z-04` green · `In progress: 4 of 6 items ready` amber, plus `3 boxes in Z-03`
  when any wait · `Handed over` grey), and `1 open short` when there is one. A newly ready row flashes (a ring for
  10 s) and `chime()` plays once. Tap opens the order. Empty: "No corporate order yet."
- [x] **Step 3: One order** (choice E), top to bottom:
  1. header: company, order code, back to the list;
  2. **What to count**: the totals table (Due · Handed over before · In this part · Still to come), a row per item and
     per T-shirt size, BIB as one row;
  3. **Scan every box out**: `ScanInput`, `3 of 5` with the bar (as today), and the part's boxes, each with box
     number, code, zone, its lines (`2 × T-shirt M`, `BIB 21043–21057 (15)`) and a To scan / Scanned pill. A code
     not in the part: `<code> isn't waiting for this handover`; scanned twice: `<code> already scanned`;
  4. **Report short** (a button opening `ShortForm` in place; choice J): item (T-shirt, Bag, Bottle, Napkin, Bib clips),
     size when T-shirt, how many, note; **Record short**. The answer shows in the banner; the order's shorts list
     below the form ("Short: 5 × T-shirt M · open").
  5. `ReceiverCheck` (unchanged steps: receiver, code, photo), enabled once every box is scanned;
  6. **Sign off handover**; on `result 'part'` the orange box with the server's message and **Cancel** / **Hand over
     these 5** (0045's look); on ok, the banner (`… (Test Co to Rohan)`) and back to the list.
  No runner details anywhere.
- [x] **Step 4: `ShortForm`**: props `onSubmit({item, size, qty, note})`, `busy`, `error`; T-shirt shows the size
  select (XS–XXXL). The same form serves the Kit page.

  Done 7 Dec. Differences: the open order polls `handover-order` every 5 s too, so boxes dropped meanwhile join the
  part; replies are ordered with `useLatestReply`, and only scans of boxes still in the part count. `ShortForm` also
  takes an optional `onCancel`; it checks item, size and quantity before sending, and its `error` shows the server's
  words under the form (a recorded short goes to the banner). "What to count" also lists the items still being packed
  and the earlier parts (time, boxes, receiver). A fulfilled order opens read-only ("Every box of … is handed over").
  The sign-off answer's `receiverName` names the receiver in the banner. tsc fails only in the Task 6–7 files; lint
  is clean on the four files.

### Task 6: Kit page

**Files:**
- Modify: `src/app/(app)/admin/(protected)/kit/CorporateOrders.tsx`, `.../kit/KitControls.tsx`, `.../kit/page.tsx`

- [x] **Step 1: Shorts alert** (choice O): an orange banner at the top of the Corporate orders card listing open
  shorts by company; a chime when a new short id appears after the first load.
- [x] **Step 2: Per order**: status text adds `Handed over` (fulfilled) and `3 of 5 boxes handed over`; a shorts
  list (`5 × T-shirt M · Desk · 17 Dec 11:20 · note`) with **Make top-up** and **Close** (Close opens a reason field
  in place, then **Close short**); **Report short** opens `ShortForm` (choice L).
- [x] **Step 3: `CorporateHandoverControls`** reads `loadCorpHandoverInfo`: receivers as today; **Override code**
  while the order isn't fully handed over; a pill and photo per part; `3 of 5 boxes handed over` while boxes remain.
  The tile on the Kit page reads "Corporate handover".

  Done 7 Dec. Differences: the order line reads `3 of 5 boxes dropped · 2 of 5 handed over`, and `5 boxes handed
  over` once all are out. A topped-up short shows `Top-up packing` or `Topped up` (its task's state); a closed one
  `Closed: <reason>`; the source reads `Desk` or `Kit page`. Report short is on every order that isn't cancelled.
  The card's poll and its actions are ordered with `useLatestReply`, so a slow poll can't hide a short just made.
  Override code shows while the company has an order not fulfilled, or one with a box still to go out (choice P's
  rule). The PocTable order pill is grey once handed over. tsc fails only in `ExceptionsDesk` (Task 7); lint is clean
  on the three files.

### Task 7: Exceptions desk and picker

**Files:**
- Modify: `src/app/(app)/admin/(protected)/kit/exceptions/ExceptionsDesk.tsx`,
  `.../kit/picker/CorporateTask.tsx`, `.../kit/picker/PickerStation.tsx`

- [x] **Step 1: Exceptions card** (choice R): the corporate pill text from `corporate.state`; when handed: the green
  pill `Handed over to <receiver> · OTP · 18 Dec 18:20` and the photo button; `collected` from
  `corporate.collected`. The corporate note stays: "Corporate runner: the kit goes to the company rep, not through
  this desk."
- [x] **Step 2: Picker**: the **Top-up** pill on the offer card and in the task header (choice N).

  Done 7 Dec. The pill text comes from `corpText()` in `ExceptionsDesk`. Once handed, the orange pill reads
  `Corporate: <company> · order O-0012` and the green pill follows it. The green pill uses the Kit page's wording
  (`· OTP`, `· admin override`, `· not checked`) and no longer names a box. `ready` without a zone reads `· ready`.
  The box count says `1 box` or `N boxes`. The note keeps its Part 2 wording ("… goes in the company's order boxes
  to the company rep on day 0, not through this desk."). The Top-up pill is blue (`info`), so it shows on the orange
  offer card. The `uppercase` class moved to the heading's text span, so the pill reads `Top-up`, not `TOP-UP`.
  `tsc` passes with 0 errors and lint is clean on the three files. `grep -rn "groupBox\|loadGroupBoxes\|
  loadGroupHandoverInfo\|KitGroupHandoverInfo" src` finds nothing.

### Task 8: App checks

- [x] **Step 1:**
```bash
cd "e:/GitHub/Cloned Repo/TGCG"
npx tsc --noEmit
npx eslint <every changed or new file> --max-warnings=0
npx next build --webpack
```
`npx eslint src` fails only on the pre-existing `src/site/` errors, so lint the changed files by path. Turbopack
`npm run build` runs out of memory in this folder only (Part 2, Task 10); Vercel's build is the check for it.

  Done 7 Dec. `tsc` passes with 0 errors. eslint is clean on all 16 changed or new `.ts`/`.tsx` files.
  `next build --webpack` exits 0. Before the checks, the `confirm()` in the exceptions desk's **Mark collected** dialog
  was removed (the dialog already asks for a reason). Older `confirm()` calls are still in PickerStation (empty bin, give
  task back), ReceiverControls (remove receiver), SpecialTasksPanel and StockAdmin. They are outside Part 3.

### Task 9: Browser checks (local, prod data)

Use `localhost`, not `127.0.0.1`. Production data is read only through the app's own API. Test rows are named so
they can be found and deleted.

- [ ] **Step 1 (before 0048 is applied):** the handover desk and the Kit page load and say "Run migration 0048 first"
  where they need it, not a crash.
- [x] **Step 2 (after the user applies 0048; Task 10):** with the user's yes before any write: a test company
  `Test 0048 Co` of 2 new paid runners (corporate), a receiver with the user's own mobile, a test order, packed in 2
  boxes by a picker tab and dropped one at a time. Desk tab (`/v?as=handover`, or admin): the order shows In progress
  with the first box waiting; hand it over as a part (WhatsApp code to the user, or an admin code; photo); report a
  short; Kit page: the banner and chime, Make top-up; picker packs and drops the rest and the top-up; the desk shows
  Ready (flash and chime), hand over the rest: runners checked in, exceptions desk card says "Handed over to …".
  Check: no runner name or mobile on the desk or picker screens.
- [x] **Step 3: Clean up**: the test runners, order, boxes, lines, manifests, needs, shorts, tasks, handovers, codes,
  photos, stock boxes, the zone assignment and print jobs. A SQL block for the user, written at the time with the
  codes made.

  Result 7 Dec: Step 2 passed on production data (test order O-0028, `Test 0048 Co`, runners TGCG-2808/2809). Step 1
  not run: 0048 was live before the check (the four screens load on production data with no errors). Covered: the
  exceptions card in each state (`no order yet` → `1 of 7 boxes handed over` → the green `Handed over to Test 0048
  Rep · admin override · 7 Dec, 11:47 am` pill with Photo, and `Kit already collected`); the desk list (`In progress:
  1 of 6 items ready`, `1 box in Z-01`, then Ready, then Handed over); part 1 of 1 box with an admin code and a
  photo, through the part confirm (`Still to come: … Hand over this box now?`); a short of 3 refused (`Only 2 × Bottle
  have reached the desk`), then 1 recorded; no BIB in the short form; the Kit page banner and **Make top-up** (`a new
  Bottle task`); the **Top-up** pill on the picker's offer card and task header; the last part of 6 boxes, which
  completed the order (`2 runners collected`); the Kit page's per-part pills and photos. No runner name or mobile on
  the desk or picker screens (the receiver's mobile is masked). Admin override codes only, so no WhatsApp was sent.
  Not checked: the desk's flash and chime when an order turns ready, the Kit page's chime on a new short (neither
  page was open at that moment), and the WhatsApp code path.

  Two fixes after the check: (1) the top-up task's table read `Due 3 · Packed 0 · Left 3` while the server allowed
  1: `loadCorpTask` counted packed from this task's boxes only. It now counts the order's boxes of the item
  (`kit_corp_packed`'s rule), and the offer card counts what is left the same way (`3 bottles` became the top-up's
  1). (2) The Kit page's order card keyed its rows by item, so a done task and its top-up task of one item gave a
  duplicate React key and drew the item's lines twice. It now draws one row per item, with a pill per task
  (`Done` · `Top-up: Done`); `CorpOrderTask` gained `id` and `topup`, `CorpShort` gained `taskId`. tsc and lint
  clean after both. Step 3: the clean-up SQL is written (scratchpad `cleanup-0048-browser-check.sql`); the user runs
  it and deletes the 2 photo files it lists from the `kit-handovers` bucket.

  Clean-up 7 Dec: the first run stopped on a foreign key (a handover names its code and a used code names its
  handover; a whole stock box names its order) and rolled back. With the codes' link cleared first and the stock
  boxes deleted before the order, the user ran it: every count 0, and the 2 photos deleted. A run of the 0048 test
  before the clean-up failed with "Task not found" because `Test 0048 Co` still had O-0028 (the test uses the same
  company name); it rolled back.

### Task 10: Production (the user)

- [x] **Step 1:** the user applies 0048. Expected: `Success. No rows returned`.
- [x] **Step 2:** the user runs the 0048 test. Expected: `TEST REPORT: 0 failed`.

  Result 7 Dec: 0048 applied to production; the 0048 test there gave `TEST REPORT: 0 failed (everything rolled back)`.

  0048 drops nothing, and the live app's desk only reads group boxes (none since 0047), so applying 0048 before the
  push changes nothing on the live site.

### Task 11: Spec and memory

- [x] **Step 1:** add decisions 31–33 to the spec's table (5 Dec): 31 "BIB shorts: not at the desk; a missing BIB is
  sorted at the exceptions desk at the expo"; 32 "An admin can close a short without a top-up, with a reason"; 33 "An
  admin can record a short from the Kit page too".
- [x] **Step 2:** update the backlog memory: Part 3 status.

  Result 7 Dec: decisions 31–33 added to the spec's table; the backlog memory has Part 3's status.

### Task 12: Commit and push (on the user's go-ahead only)

- [x] **Step 1:** tick Part 2's Task 14 (done: commit e1ef144, pushed, Vercel build READY, the Kit page shows "No
  corporate order yet.").
- [x] **Step 2: Commit**: the migration, the test, this plan, the Part 2 plan, the spec, and every changed `src/` file
  by path (not `.taste-skill/` or `shots/`). Message `0048: corporate handover: parts from zones, what to count,
  shorts and top-ups, collected`, with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- [x] **Step 3: Push** (deploys production): `git fetch`, then
  `GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never timeout 45 git push origin main`.
- [x] **Step 4: After the deploy:** on www.tgcg.run, the handover desk lists the orders (or "No corporate order
  yet."), with no write.

  Result 7 Dec: committed c3e282a, rebased onto a teammate's 9335460 (CSV export paging) and pushed as 7010d0d;
  the Vercel production build was READY; www.tgcg.run/admin/kit/handover shows "Corporate handover" and "No
  corporate order yet.", no write.

## Schedule

| Day | Work |
|---|---|
| 6 Dec | Tasks 1–2 (test and migration on PGlite) |
| 7 Dec | The user applies 0048 and runs the test; Tasks 3–4 |
| 8–9 Dec | Tasks 5–8 |
| 10 Dec | Task 9 with the user; fixes |
| 11 Dec | Tasks 11–12 (target 13 Dec, two days spare) |
