# Expo for 18 Dec (0051): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On 18 Dec the expo desks open. Pickers scan each T-shirt's own QR instead of a size bin label. Restock
refills the floor (T-shirt size counts, the desks' kit stacks and SUPERHERO stacks) from stock boxes, and cartons are
retired. The expo desk runs only the happy flow: a runner with an open desk remark is sent to the **support desk**
(the exceptions desk, grown). The support desk fixes the runner's kit, only if there is stock for it, closes the
remark and sends the runner back to the desk. It works the other way too: the support desk sees every runner's
remarks in one list and resolves them **beforehand**, changing the kit where the remark asks for it, so the runner
goes straight through the desk when they arrive. An admin or a super user can add or remove SUPERHERO BIBs on any
order, expo or corporate.

**Architecture:** One migration, 0051. Frozen tests pin the old T-shirt bin scan, the desk's item edits, the child-only
SUPERHERO rule and the carton refill, so 0051 adds new functions beside them and the app switches to the new ones:
`kit_expo_scan` (beside `kit_task_scan`), `kit_desk_order` (beside `kit_create_order`), `kit_refill_box` (beside
`kit_refill`), `kit_support_check_items` (beside `kit_check_items`). A support desk kit is saved on the runner
(`registrations.kit_items`), and `kit_default_items` reads it, so the desk's normal order, the retail need and every
count follow it with no other change. Refills are recorded in a new `kit_refills` table, which `kit_retail_have` adds
(0050 choice C said 0051 would). The app gains the shirt-QR picker steps, a stock-box restock screen, the support desk
(admins on the admin side; super users in the volunteer app), and SUPERHERO counts on corporate orders.

**Tech Stack:** Supabase Postgres (plpgsql, service-role RPCs), Next.js 16 App Router (client components), zod.

**Spec:** [docs/inventory-and-corporate-orders-design.md](inventory-and-corporate-orders-design.md), decisions 42, 43
(8 Dec), section 10 (expo changes) and section 16, part 4b. Decisions 44–46 are 0052.

**The user's answers of 8 Dec** (asked while writing this plan; all four as recommended):
1. The support desk fixes the kit **on the runner** (size swap, ticks, extras up to 5 T-shirts and 5 kits,
   SUPERHERO BIBs), stock-checked, and closes the desk remark; the desk's normal order then uses it. A runner already
   in an open expo order: the support desk cancels that order first (with a reason), then fixes. No direct edit of open
   orders.
2. The support desk is for **admins and super users**. Super users work it in the volunteer app and see a runner's
   mobile as the last 4 digits only.
3. SUPERHERO BIBs on any order means **expo and corporate**: expo, 0 to 5 on any runner's kit (adults too) at the
   support desk; corporate, the order's SUPERHERO count changes (adding makes a task, as a top-up does; removing only
   what isn't packed yet).
4. Refills take Retail boxes, and **Corporate boxes too once no corporate order is still packing**. A top-up that
   reopens packing stops Corporate refills again until it is packed.

Added by the user after the first draft (8 Dec):

5. **The other way too:** the support desk sees all the remarks of all the runners, and can resolve them before the
   runner arrives, changing the kit if the remark needs it (choice P).

**Approved 8 Dec** as written, with choice P (the user's instruction 5).

**How this plan is written:** as for 0050. It gives every table change in full and, for every function, its inputs,
rules and exact messages. The test checks those rules. It also covers each screen's steps and wording.

---

## Ground rules (read first)

- Windows; Git Bash and PowerShell. Files are LF (`core.autocrlf` is true).
- Migrations 0001–0050 are applied to production and frozen: never edit them. This plan adds 0051. Tests
  `supabase/tests/0030`–`0050` are frozen too. 0051 may **replace** an earlier function (`create or replace`) only
  where every earlier test still passes. Where a frozen test pins a behaviour 0051 changes, 0051 adds a new function
  and the app calls that instead (choice A).
- The user applies migrations **by hand** in the TGCG Supabase SQL editor. Never use the Supabase MCP (another
  project).
- SQL dry runs use PGlite (no Docker). Rebuild the runner in this session's scratchpad if it is gone, as the 0050
  plan says (`npm i @electric-sql/pglite`; `run2.mjs` applies every migration in order, then each extra file; stub
  schemas `auth`, `storage` and roles `anon`, `authenticated`, `service_role` first; pgcrypto from PGlite's contrib;
  the seed is 0050's: 52 paid runners, 40 expo and 12 corporate in two companies, plus 3 expo children).
  ```bash
  node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "<test file>" ...
  ```
- Next.js 16: read the relevant guide in `node_modules/next/dist/docs/` before writing a route handler or page.
- **No runner names or mobiles** on the picker, restock, label or TV screens. The support desk shows names (it looks
  runners up), and mobiles in full to admins only; a super user sees `······1234`. Plain wording; no `window.confirm`
  (cancelling an order and closing a remark confirm inline).
- Never change prices or tax.
- Production writes (browser checks, cleanup) only after the user's yes. Commit and push only on the user's
  go-ahead (Task 13). Never commit `.taste-skill/` or `shots/`.
- Before Task 1: the 0050 plan's push ticks (`docs/stock-for-17-dec-plan.md`) are still uncommitted. Commit them as
  `docs: 0050 plan push ticks` on the user's yes, or with this plan's commit.

## Choices this plan makes

| | Choice | Why |
|---|---|---|
| A | **New functions beside the pinned ones.** The 0035, 0037 and 0038 tests pin the T-shirt bin pick (`Picked 1 × size M from TS-M`); the 0038 test pins the desk's item edits under a desk remark; the 0049 test pins `Test 0049 Adult isn't a child runner: no SUPERHERO BIB` and `SUPERHERO BIB is 0 or 1`; the 0037 and 0044 tests pin `kit_refill` and `kit_create_cartons`. So `kit_task_scan`, `kit_create_order`, `kit_check_items`, `kit_order_edit`, `kit_refill`, `kit_create_cartons` and `kit_swap_size` stay as they are, and the app stops calling the carton, swap and edit ones. Replaced: `kit_default_items`, `kit_order_blocker`, `kit_retail_have`, `kit_stock_box_retail` (each only gains a case no frozen test makes: a saved kit, or a refill). | The 0050 rule. The frozen tests keep running. |
| B | **T-shirt QR picking** (`kit_expo_scan`). For a T-shirt task, the scan is checked in this order: this order's pigeonhole, another pigeonhole (both as 0035, by passing to `kit_task_scan`); a `TS-` bin label is refused; a learned shirt code picks one pending line of its size (the 0037 trigger takes it off `TS-<size>` as before); a known size the task doesn't need (any more) is refused; anything else is an unknown shirt. BIB tasks pass straight to `kit_task_scan`. Lines keep `bin_code` `TS-<size>`, so the floor counts, the refill alerts and the picker's "bin empty" flag work as before. | Spec section 10, decisions 23 and 25. |
| C | **Picker steps:** a T-shirt task shows one step per size: `Take 2 × size M: scan each shirt's QR`, counting up. No bin label step. The camera line reads `Scan the QR on each size M shirt (1 of 2)`. | The screen matches the scan. |
| D | **Refills from stock boxes** (`kit_refill_box`). The restocker scans a stock box; a T-shirt box refills `TS-<size>`, a kit box a desk's kit stack (`BAG-A`, scanned), a SUPERHERO BIB box a desk's SUPERHERO stack (`KID-A`, scanned). They type how many, or **Whole box**. The box goes down (empty at 0), the floor count goes up and its alert is re-checked (a refill resolves a picker's flag too, as 0037's refill did). Every refill is a `kit_refills` row; **Undo last** takes the person's own last refill back within 15 minutes. Bags, bottles, napkins and bib clip sets don't refill the floor: they go into kits. | Spec section 10, decision 23. A typo of 400 for 40 must be fixable without an admin. |
| E | **Which boxes refill:** put away, `stock`, and Retail (no box a picker or a kit build counts from can qualify: see Task 2); a Corporate box only while no corporate order of the event is `picking` (`kit_corp_packing`). The restock screen suggests boxes for each low floor count: a Retail box already open first (least left), then the newest put away (last in, first out, as decision 39), up to 3, each with its location. | The user's answer 4; decision 39. |
| F | **What Retail holds** (`kit_retail_have`, replaced): 0050's sum plus what refills (not undone) moved to the floor from boxes of that item and size. What reached the floor stays counted, handed over or not, because the need counts every expo runner. A refill from a Corporate box counts too: it went to the expo. | 0050 choice C. Without it, the Retail card would show stock "short" as the floor fills. |
| G | **Cartons retired:** the app drops Create cartons, the carton labels and the carton refill; the route answers `create-cartons` and `refill` with `Cartons are retired: refill from a stock box (SB-…)`. The `kit_cartons` rows and functions stay (history, frozen tests). | Spec section 10. |
| H | **The desk runs the happy flow** (`kit_desk_order`): any ticked runner with an open desk remark refuses the whole order: `<name> has a desk remark: send them to the support desk` (`result` `support`). Otherwise it calls `kit_create_order` with no item edits. The desk screen shows the remark and a **Send to support desk** pill instead of the item editor; the route refuses `items` from any screen with `Item changes are made at the support desk`. | Decision 42. |
| I | **A support desk kit is saved on the runner:** `registrations.kit_items` (`{bib, tshirt: {SIZE: n}, bags, superhero}`, null = the usual kit). `kit_default_items` answers it for an expo runner (a corporate runner never has one: the save refuses them). Two shortcuts keep the data plain: a change that only swaps the one T-shirt's size sets `tshirt_size` and keeps no saved kit; a kit equal to the usual one is stored as null. The desk lookup shows `Kit set by the support desk: …`. | The user's answer 1. One place, so the desk's order, the retail need and the desk lookup all follow it. |
| J | **The stock check** (`kit_expo_available`): for a T-shirt size, a kit, or a SUPERHERO BIB: the floor count (`TS-<size>`; the desks' `BAG-` kit stacks; the desks' `KID-` stacks) plus the qty left in boxes that may refill (choice E), less what open expo orders still need (T-shirt lines not picked yet; kits and SUPERHERO BIBs of orders not handed over). A save is refused when it takes more of something than is available; it checks only what goes **up** (M → L checks L). A BIB needs no check (it is the runner's own). | Decision 42; the user's answer 7 of 8 Dec ("desk floor count + Retail stock boxes of that SKU minus open expo orders' need"). |
| K | **Desk remarks close.** `registrations.desk_remark_done_by`, `desk_remark_done_at`, `desk_remark_done_note` (how it was resolved: the kit change, or the note typed at **Close remark**). The support desk's save closes an open remark; **Close remark** closes it with no kit change. A trigger reopens the remark whenever its text changes (so `admin_set_remarks`, pinned by two tests, is unchanged). Every desk remark set before 0051 starts open; the migration reports how many. | Decision 42. |
| L | **SUPERHERO BIBs on a corporate order** (`kit_corp_heroes`): set the order's SUPERHERO count. Up: a need row (`source` `edit`), into the open SUPERHERO task or a new one, and the order goes back to packing as a top-up does (collected runners stay collected). Down: never below what is packed; needs are lowered newest first; a task left with nothing to pack is cancelled (queued or offered) or finished by 0047's `kit_corp_task_finish` (accepted, all packed and dropped); the order turns ready by the same rule. | The user's answer 3; decision 43. |
| M | **Roles:** the support desk actions (search, change kit, close remark, cancel an expo order, mark collected, SUPERHERO on a corporate order): admins and super users (`admin_allowlist.super_user`, any volunteer role). Refills: restock volunteers and admins. The admin page `Kit → Exceptions` becomes **Support desk** (same URL); the volunteer app shows a **Support desk** tab to super users. A super user sees mobiles as `······1234`. | The user's answer 2. |
| N | **Labels:** the Labels page drops T-shirt size bin labels and cartons; it keeps desk kit stacks (`BAG-A`) and adds desk SUPERHERO stacks (`KID-A`), both scanned at refill. | Spec section 11. |
| P | **Remarks list, resolved beforehand** (`kit_support_remarks`): the support desk's first tab lists every paid runner of the event with a desk remark or a special remark: open desk remarks first (oldest set first), then closed ones. Each row: pass code, name, BIB, category, Expo or Corporate, the desk remark (who set it, when), its state (`Open`, or `Closed by … · 17 Dec 16:05 · T-shirt M → L`), the special remark with its state (read only: it is still done as a special task at the order), the kit the runner collects, and an open order if any. Filters **Open** (default), **Closed**, **All**, and a search box over the list. A row opens the same runner card as the search, so **Change kit** and **Close remark** work before the runner arrives; the saved kit then reaches the desk's order on its own. No mobiles in the list. A corporate runner's desk remark can be closed (with a note) but their kit doesn't change (it went with the company order). | The user's instruction 5. The functions of choices I and K already work with no order yet; this choice adds the list. |
| O | **Not in this part:** push, ringing, alerts, the TV and the floor board (0052). The special remark flow is unchanged. Exchanges after a kit is collected are not built. | Section 16. |

## File map

| File | Status | Responsibility |
|---|---|---|
| `supabase/tests/0051_expo_for_18_dec_test.sql` | create | Checks every rule below, then rolls back by raising the report |
| `supabase/migrations/0051_expo_for_18_dec.sql` | create | Columns, `kit_refills`, the trigger, the functions, rights |
| `src/lib/expo.ts` | modify | `defaultItems` reads the saved kit; `DeskRunner` gains the remark state, the saved kit and the open order; T-shirt picker bins; restock board suggestions and recent refills |
| `src/lib/kit.ts`, new `src/lib/support.ts` | modify / create | The support desk search (masked mobile for super users), the stock numbers, `kitText(items)` |
| `src/lib/corporate-shared.ts`, `src/lib/corporate.ts` | modify | `CorpOrder.heroes` (due, packed) |
| `src/app/api/admin/kit/expo/route.ts` | modify | `task-scan` → `kit_expo_scan`; `create-order` → `kit_desk_order`; `refill-box`, `refill-sources`, `refill-undo`; carton actions retired; the support actions |
| `src/app/api/admin/kit/route.ts` | modify | `swap-size` answers with the support desk's words; `desk-search` and `desk-collect` stay for screens open before the push |
| `kit/picker/steps.ts`, `kit/picker/TaskScreen.tsx` | modify | Shirt QR steps (choice C) |
| `kit/restock/RestockStation.tsx` | modify | Box → floor refills, suggestions, Whole box, Undo last |
| `kit/desk/DeskStation.tsx` | modify | Send to support desk; no item editor; the saved kit shown |
| `kit/exceptions/ExceptionsDesk.tsx`, `kit/exceptions/page.tsx`, new `kit/exceptions/RemarksList.tsx`, new `kit/exceptions/ChangeKit.tsx`, new `kit/exceptions/CorpHeroes.tsx` | modify / create | The support desk: the remarks list, the runner card, Change kit, corporate SUPERHERO BIBs |
| `src/app/(app)/v/VolunteerApp.tsx`, `src/app/(app)/v/page.tsx` | modify | Support desk tab for super users |
| `kit/CorporateOrders.tsx` | modify | SUPERHERO count on each corporate order (admins) |
| `kit/stock/StockAdmin.tsx`, `kit/labels/page.tsx`, `kit/ItemEditor.tsx` | modify | Cartons card out; label kinds; SUPERHERO 0–5 for any runner in the editor's support mode |

---

## The data (0051)

Every new function: execute revoked from `public, anon, authenticated`, granted to `service_role`. Safe to re-run.

```sql
-- The support desk's kit (choice I) and closed desk remarks (choice K).
alter table registrations add column if not exists kit_items jsonb;
alter table registrations drop constraint if exists registrations_kit_items_check;
alter table registrations add constraint registrations_kit_items_check
  check (kit_items is null or jsonb_typeof(kit_items) = 'object');
alter table registrations add column if not exists desk_remark_done_by text;
alter table registrations add column if not exists desk_remark_done_at timestamptz;
alter table registrations add column if not exists desk_remark_done_note text;   -- up to 200 characters (choice P)

-- Refills (choice D).
create table if not exists kit_refills (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  stock_box_id uuid not null references kit_stock_boxes (id),
  floor_code text not null,                                  -- TS-M / BAG-A / KID-A
  qty int not null check (qty between 1 and 10000),
  refilled_by text not null,
  refilled_at timestamptz not null default clock_timestamp(),
  undone_by text,
  undone_at timestamptz
);
create index if not exists kit_refills_box_idx on kit_refills (stock_box_id);
create index if not exists kit_refills_who_idx on kit_refills (event_id, refilled_by, refilled_at desc);
alter table kit_refills enable row level security;

-- A corporate SUPERHERO change is a need of its own (choice L). 0047 made the source check inline: found by its
-- definition, dropped, added again by name.
--   check (source in ('order', 'topup', 'edit'))   named kit_order_needs_source_check
```

**The trigger** `kit_desk_remark_reopen` (before update of `desk_remark` on `registrations`): when the text changes,
`desk_remark_done_by`, `desk_remark_done_at` and `desk_remark_done_note` become null.

**The source check's name:** Task 2 Step 1 lists the checks on `kit_order_needs` on PGlite and confirms only one
names `source`.

Logging: every change writes a `kit_log` row (`actor` = the email). Actions: `stock` (`refill TS-M +40 from SB-000123
= 52`, `refill undone …`), `support` (`kit TGCG-1234: T-shirt M → T-shirt L, Kit × 2 · <reason>`, `remark closed
TGCG-1234`), `corp-heroes` (`O-0012 Pinecrest Steel: 12 → 15`). The migration's notice: `0051: 14 desk remarks are
open: those runners go to the support desk`.

## The functions (0051)

Codes are `upper(trim(…))`. `kit_corp_no(msg)` is 0047's `{ok:false, message}`. A "floor code" is a `kit_stock`
code: `TS-<size>`, `BAG-<desk>` (kind `bag`, station set), `KID-<desk>`.

### T-shirt QR picking (choice B)

**`kit_expo_scan(p_task uuid, p_code text, p_email text) → jsonb`**: same answer shape as 0035
(`{ok, result, message, hint}`).

| Case | Answer |
|---|---|
| not a T-shirt task, or the code is a pigeonhole label of the event | `kit_task_scan`'s answer |
| task not accepted, or not the caller's | `Accept the task first` (0035's) |
| a `TS-` code | `bin-label`, `Scan the shirt's QR, not the bin label`, hint `Each shirt has a QR on its tag.` |
| a learned code, the task has a pending unpicked line of that size | ok, `shirt`, `Size M: 1 of 2 picked`, hint `Next: size L` / `Next: another size M` / `All picked: scan pigeonhole A3.` |
| a learned code, no such line left (or never needed) | `not-needed`, `This order needs no more size M`, hint `Put it back.` |
| anything else | `unknown-shirt`, `Unknown T-shirt code: learn it in Stock & desks`, hint `Put it back and tell the supervisor.` |

One scan picks one line (`picked_at = now()`, `opened_at` too). The task row is locked for the scan, as in 0035.

### The desk and the support desk (choices H–K)

**`kit_desk_order(p_event_id uuid, p_reg_ids uuid[], p_station text, p_admin text) → jsonb`**: a ticked runner of
the event with an open desk remark (text set, `desk_remark_done_at` null) → `<name> has a desk remark: send them to
the support desk`, `result` `support`, `registrationId`; otherwise `kit_create_order(…, null)`'s answer.

**`kit_default_items(p_reg uuid)`** (replaced): an expo runner (`kit_channel = 'expo'`) with `kit_items` set gets
`kit_items` (keys filled: missing = 0 / `{}`); everyone else 0049's answer.

**`kit_order_blocker(p_reg uuid)`** (replaced): 0038's, except "nothing to collect" reads the saved kit when there is
one (`kit_items_count(kit_items) = 0`) instead of the three ticks.

**`kit_support_check_items(p_reg uuid, p_items jsonb) → text`** (null = fine): keys `bib`, `tshirt`, `bags`,
`superhero` only (`Unknown item cap`); BIB 0 or 1, 1 needs a number (`<name> has no BIB number`); T-shirts known sizes,
whole numbers, at most 5 (`<name>: at most 5 T-shirts`); kits 0–5 (`<name>: 0 to 5 kits`); SUPERHERO BIBs 0–5 for
anyone (`<name>: 0 to 5 SUPERHERO BIBs`); a child still gets no T-shirt and no kit (0049's words); all zero →
`Nothing in the kit: for no kit at all, untick BIB, T-shirt and kit in Registrations`.

**`kit_expo_available(p_event_id uuid, p_item text, p_size text) → int`** (`p_item` `tshirt`, `kit` or
`superhero`): choice J, never below 0.

**`kit_support_stock(p_event_id uuid) → jsonb`**: `{tshirt: {M: {floor, boxes, open, free}}, kit: {…}, superhero:
{…}, corporateBoxes: true|false}` for the editor (sizes with a floor count or a box only).

**`kit_support_kit_save(p_reg uuid, p_items jsonb, p_reason text, p_actor text) → jsonb`** (`p_items` null = back to
the usual kit). Refusals in this order:

| Case | Answer |
|---|---|
| no such runner | `Runner not found` |
| not paid | `<name>: not paid` |
| corporate | `<name> is a corporate runner: the kit goes with the company order` |
| collected | `<name>: kit already collected` |
| in an open expo order | `<name> is in open order O-0123: cancel it first` (`result` `in-order`, `orderId`) |
| `kit_support_check_items` | its words |
| more of something than is free | `Not enough T-shirt L: 2 free (floor 1 + boxes 4 − 3 for open orders); this kit needs 3 more` (`Kit`, `SUPERHERO BIB` likewise) |
| reason over 200 characters | `The reason is at most 200 characters` |
| saved | ok, `Saved: <name> collects BIB · T-shirt L · Kit. Send them to the desk.` (`· T-shirt M × 2`, `· 2 SUPERHERO BIBs`, `Nothing but …`); the remark closed if open, its note the change (`T-shirt M → L`, plus `· <reason>`); log `support` |
| back to usual | ok, `Back to the usual kit: BIB · T-shirt M · Kit` |

The save locks the runner row, then a per-event advisory lock (`kit_support:`), so two support desks can't both take
the last L. Shortcut (choice I): when the usual kit and the new one differ only in the one T-shirt's size, it sets
`tshirt_size` and `kit_items` null; when the new kit equals the usual one, `kit_items` null.

**`kit_support_remark_close(p_reg uuid, p_note text, p_actor text) → jsonb`**: no open remark → `No open desk
remark`; note over 200 characters → `The note is at most 200 characters`; ok, `Remark closed: send <name> to the desk`
(a corporate runner: `Remark closed`); the note saved as `desk_remark_done_note` (empty = `No change needed`); log
`support`.

**`kit_support_remarks(p_event_id uuid, p_state text) → jsonb`** (choice P; `p_state` `open`, `closed` or `all`,
anything else `open`): `{open: 14, closed: 3, rows: [...]}` with the counts of desk remarks, and per paid runner with a
desk or special remark: `{id, code, name, bib, category, channel, company, desk: {text, setBy, setAt, open, doneBy,
doneAt, note} | null, special: {text, done} | null, kit (kit_default_items), savedKit (bool), collected,
order: {id, code, status, station} | null}`. `open` lists runners with an open desk remark (oldest set first);
`closed` those with a closed one (newest closed first); `all` both, then runners with only a special remark. At most
500 rows. No mobiles.

### Refills (choices D, E, F)

**`kit_corp_packing(p_event_id uuid) → boolean`**: a corporate order of the event is `picking`.

**`kit_refill_sources(p_event_id uuid, p_floor text) → jsonb`**: for a floor code, up to 3 boxes that may refill it
(choice E): `[{code, qty, location, open, retail}]`, open first (least left), then the newest put away. An unknown
floor code answers `[]`.

**`kit_refill_box(p_event_id uuid, p_box text, p_to text, p_qty int, p_email text) → jsonb`**

| Case | Answer |
|---|---|
| unknown | `Unknown stock box SB-000999` |
| a bag, bottle, napkin or bib clip box | `SB-000123 holds Bottles: only T-shirt, kit and SUPERHERO BIB boxes refill the floor` |
| not put away | `SB-000123 isn't put away yet: put it away first` |
| `empty`, `whole`, or nothing left | `SB-000123 is empty` |
| Corporate, while a corporate order is packing | `SB-000123 is Corporate stock: refills take Retail boxes until every corporate order is packed` |
| T-shirt, no `TS-<size>` floor count | `No floor count TS-M yet: an admin sets up the desks in Stock & desks` |
| kit, `p_to` empty / not a `BAG-` stack | `Scan the desk's kit stack (BAG-A)` / `BAG-Z isn't a desk's kit stack` |
| SUPERHERO BIB, `p_to` empty / not a `KID-` stack | `Scan the desk's SUPERHERO stack (KID-A)` / `KID-Z isn't a desk's SUPERHERO stack` |
| qty null or below 1 | `Type how many` |
| more than the box holds | `SB-000123 has only 40 left` |
| done | ok, `TS-M +40 from SB-000123: now 52`, `count`, `alertOpen`, `boxLeft`; log `stock` |

For a T-shirt box `p_to` is ignored (the box's size names the floor count). The box goes down (`empty` at 0); the
floor count goes up; `kit_stock_check(…, p_any => true)`; a `kit_refills` row.

**`kit_refill_undo(p_event_id uuid, p_email text) → jsonb`**: the person's last refill not undone, made in the last
15 minutes. None → `Nothing to undo`; the floor count is now below its qty → `TS-M has only 10 now: an admin corrects
the counts in Stock & desks`; else the box goes back up (`stock` again), the floor count down, the alert re-checked,
the row marked undone: ok, `Undone: 40 back in SB-000123. TS-M now 12`.

**`kit_retail_have`** (replaced): choice F. **`kit_stock_box_retail`** (replaced): 0050's, with a refill also
counting as opened (`SB-000123 is already open: …`).

### SUPERHERO BIBs on a corporate order (choice L)

**`kit_corp_heroes(p_order uuid, p_qty int, p_actor text) → jsonb`**

| Case | Answer |
|---|---|
| not a corporate order | `Not a corporate order` |
| `cancelled` | `O-0012 is cancelled` |
| qty null or not 0–1000 | `SUPERHERO BIBs: 0 to 1000` |
| unchanged | ok, `O-0012 already has 12 SUPERHERO BIBs` |
| below what is packed | `O-0012 has 8 SUPERHERO BIBs packed: 8 is the least` |
| up | ok, `O-0012: 12 → 15 SUPERHERO BIBs. 3 to pack: added to the open SUPERHERO BIB task` (or `: a new SUPERHERO BIB task`); the order back to packing; log `corp-heroes`; `kit_dispatch` |
| down | ok, `O-0012: 15 → 12 SUPERHERO BIBs` (`… The SUPERHERO BIB task is cancelled: nothing left to pack` / `… The order is ready`); log `corp-heroes` |

---

### Task 1: The failing test

**Files:**
- Create: `supabase/tests/0051_expo_for_18_dec_test.sql`

- [x] **Step 1: Write the test script**, in the pattern of the 0050 test (`pg_temp.chk`, `pg_temp.no`, `pg_temp.yes`,
  the live event, one `do` block, raise the report). Test rows use names starting `Test 0051`, company `Test 0051
  Co`, desk `TQ` (pigeonholes `TQ1`–`TQ4`, floor codes `TS-…`, `BAG-TQ`, `KID-TQ`), pickers
  `test0051-ts@test.local` (items `tshirt`) and `test0051-bib@test.local` (items `bib`), restocker
  `test0051-rs@test.local`. Other pickers of the event are paused for the run. Live stock and live corporate orders
  make counts unknown in advance: the event's other `stock` boxes of an item and size are marked empty before a check
  counts them, and the event's other corporate orders are set out of `picking` for the run (all rolled back).
  T-shirt codes: the live codes of M, L and XS are deleted for the run and test codes `T0051-M`, `T0051-L`,
  `T0051-XS` learned.

  It checks:
  1. **Shape:** the new columns and table; a need of source `edit` inserts (sub-block); the frozen functions still
     answer as before: `kit_task_scan` picks a `TS-` bin label, `kit_check_items` refuses an adult's SUPERHERO BIB,
     `kit_create_order` takes item edits under a desk remark.
  2. **T-shirt QR:** a runner with 2 × M and 1 × L (saved kit) in an order at `TQ`: `kit_expo_scan` before accepting
     refused; `TS-M` refused (`bin-label`); `T0051-M` ×2 ok (`TS-M` −2, hints `Next: another size M`, `Next: size
     L`); a third `T0051-M` and `T0051-XS` refused `not-needed`; `NOPE` `unknown-shirt`; `T0051-L` ok (`All picked:
     scan pigeonhole TQ1.`); `TQ2` `wrong-pigeonhole`; `TQ1` done and the order ready once the BIB task is. A decline
     after one pick puts `TS-M` back (the 0037 trigger). A BIB task passes through unchanged.
  3. **Desk remarks:** a runner with a desk remark: `kit_desk_order` refused (`result` `support`, the whole order);
     `kit_support_remark_close` closes it, then the order is made; the remark text changed → open again (trigger);
     `No open desk remark` when closed.
  4. **Support kit:** each refusal of the table (not paid, corporate, collected, in an open order, bad items, a
     child's T-shirt, SUPERHERO 6, all zero, not enough stock). A swap M → L only: `tshirt_size` L, `kit_items`
     null, the remark closed. Extras (2 × M, 2 kits, 2 SUPERHERO BIBs on an adult): saved, `kit_default_items`
     answers them, `kit_retail_need` follows them (0050 sums the quantities: T-shirt M +1, L +1, Kit +2,
     SUPERHERO BIB +2 over the usual kit); `kit_desk_order` makes 2 T-shirt lines, `bags_by_runner` 2, `heroes_by_runner`
     2; `kit_expo_handover` needs 2 bag and 2 SUPERHERO scans. Back to usual (null). A runner with every tick off but
     a saved kit isn't "nothing to collect".
  5. **Stock check:** `TS-L` set to 1, one Retail L box of 4 put away, an open order needing 3 × L: free = 2; a save
     needing 3 more L refused with the numbers; a Corporate L box of 10 counts only while no corporate order is
     `picking` (`kit_support_stock`'s `corporateBoxes`).
  6. **Refills:** each refusal of the table; a T-shirt box: 5 of 20 → `TS-M` +5, then **Whole box** (15), the box
     `empty`; the floor alert resolved (and a picker's flag); a kit box → `BAG-TQ`, a SUPERHERO box → `KID-TQ`; the
     board's `have` for T-shirt M unchanged by the refills; Undo: the box and floor back; undo when the floor is now
     too low refused; a second person can't undo the first one's refill. A Corporate box refused while the test
     corporate order is packing, taken once it is ready. `kit_refill_sources` order. A refilled box can't move to
     Corporate (`kit_stock_box_retail`).
  7. **Corporate SUPERHERO:** `Test 0051 Co` (3 adults): 0 → 2 (a new task, order `picking`), 2 → 2 unchanged, the
     task packs 1, then 0 refused (`1 packed`), 2 → 1 (packed = due; the task finishes when its box is dropped, the
     order ready); a fulfilled order 1 → 2: back to packing, the runners still checked in.
  8. **Remarks list:** three test runners (an open desk remark, one closed by a kit change, one with a special remark
     only): `kit_support_remarks` `open` lists the first with its kit and no order; `closed` the second with its note
     `T-shirt M → L`; `all` all three, the special-only one last; the counts. Resolved beforehand: a kit change on
     the open one (no order yet) closes it, and `kit_desk_order` then makes its order with the saved kit and no
     refusal. A corporate runner's remark closes with a note; their kit change refused. No row carries a phone.
  9. **Rights:** every new or replaced function service role only.

  Expected once the migration exists: an error that starts with `TEST REPORT: 0 failed`.

  **As written (8 Dec), it differs from the list above in these ways:** the sections run in the order shape, desk
  remarks + support kit, stock check, extras + QR picking + handover, refills, corporate SUPERHERO, remarks list,
  rights (the kit has to be saved before the order is picked). The desk is `TX` (pigeonholes `TX1`–`TX4` small,
  `TX5` large), print station `T51`, and the corporate SUPERHERO task goes to a third picker,
  `test0051-bib2@test.local` (the first BIB picker still holds the BIB task). The shape section checks the frozen
  functions exist and that `kit_check_items` still refuses an adult's SUPERHERO BIB (the 0035, 0038 and 0049 tests
  check the rest). Not in it: the decline after one pick (the 0037 test pins the trigger) and the "in use" refill
  refusal, which can't happen (see Task 2). Extra checks: a desk remark close with a note over 200 characters, an
  unknown item, a reason over 200 characters, a runner already in an open order (`result` `in-order`), a ticks-off
  runner with a saved kit, `kit_refill_sources` for an unknown floor code, and the corporate SUPERHERO task
  cancelled when a cut leaves it nothing to pack.

- [x] **Step 2: Run it before the migration exists, to see it fail** (expected: `function kit_expo_scan(uuid, text,
  text) does not exist` or `column "kit_items" does not exist`). Ran on PGlite (0001–0050 + seed): `function
  kit_desk_order(uuid, uuid[], unknown, text) does not exist`.

### Task 2: Migration 0051

**Files:**
- Create: `supabase/migrations/0051_expo_for_18_dec.sql`

- [x] **Step 1: Write the migration:** header comment (what changes; choices A–O in short; "Safe to re-run. Service
  role only."), `begin;`, the data section, the trigger, the functions, the open desk remarks notice, the
  revoke/grant loop, `commit;`. First, on PGlite, list the checks on `kit_order_needs` and confirm only one names
  `source`.
  Done. Two checks name `source`: the inline `source in ('order', 'topup')` and 0048's
  `kit_order_needs_short_check` (`(source = 'topup') = (short_id is not null)`), so the migration finds the first by
  `^CHECK \(\(source = ANY \(ARRAY\[`; an `edit` need has no short, which the short check allows. Three helpers
  beyond the plan, service role only like the rest: `kit_usual_items` (0049's `kit_default_items`, the kit the ticks
  give), `kit_kit_norm` (every key, sizes upper case, no zero sizes) and `kit_expo_stock` (`{floor, boxes, open,
  free}`, which `kit_expo_available` and `kit_support_stock` read). The "in use by a picker or a kit build" refill
  refusal is left out: a Corporate box is refused while any corporate order is packing (and only a packing order
  has an open box), a Retail box is never a corporate source (0047), and kit builds take only bags, bottles,
  napkins and bib clip sets. Corporate SUPERHERO needs carry `created_at = clock_timestamp()` so "newest first"
  holds within one transaction. A cut that finishes an accepted task adds `The SUPERHERO BIB task is done`.
- [x] **Step 2: Run the 0051 test on PGlite.** Expected: `TEST REPORT: 0 failed`. Fix the migration (not the test),
  unless the test is wrong against this plan; write any such case here. Prove the test can fail: a copy with one
  expected message changed gives `1 failed`.
  `TEST REPORT: 0 failed` (101 checks). One fix on the way: plpgsql reads an `IF` condition up to the first `THEN`,
  so `kit_order_blocker`'s case expression moved into a variable. A copy with `to the desk` changed to `to the DESK`
  gives `1 failed`. No test changes.
- [x] **Step 3: Run the earlier tests that still run**: 0030, 0035, 0037, 0038, 0040, 0042–0050. Expected, as after
  0050: 0030 = 9 failed, 0035 = 4, 0042 = 1, 0046 = 2 (the same checks by name), the rest 0. 0049 (default items,
  item checks, handover) and 0050 (retail have, the move) matter most. Write any change here with the reason.
  Exactly as after 0050: 0030 = 9, 0035 = 4, 0042 = 1, 0046 = 2, the same checks by name; 0037, 0038, 0040,
  0043–0045, 0047–0050 = 0. No change.
- [x] **Step 4: Run the migration twice** to prove it re-runs, then the 0051 test again: `0 failed`. Both runs ok,
  then `TEST REPORT: 0 failed`.

### Task 3: Shared types and loaders

**Files:**
- Modify: `src/lib/expo.ts`, `src/lib/kit.ts`, `src/lib/corporate-shared.ts`, `src/lib/corporate.ts`
- Create: `src/lib/support.ts`

- [x] **Step 1: The saved kit** (`expo.ts`): `defaultItems` takes `kit_items` and `kit_channel` and answers the
  saved kit for an expo runner, as `kit_default_items` does; every select that feeds it reads the two columns.
  `DeskRunner` gains `deskRemarkOpen`, `savedKit` (bool) and `openOrder` (`{id, code, status, station}` or null).
- [x] **Step 2: Picker bins** (`expo.ts`): a T-shirt bin keeps its code (`TS-M`, for the empty flag) and gains
  nothing; `TaskScanResult` gains `shirt`, `bin-label`, `not-needed`, `unknown-shirt`.
- [x] **Step 3: Restock board** (`expo.ts`): each open alert on a floor code carries `sources` (as
  `kit_refill_sources`); the board gains `myLastRefill` (`{floor, box, qty, at}` within 15 minutes, for Undo) and
  `recentRefills` (last 10: floor code, box, qty, time; no names).
- [x] **Step 4: Support desk** (`support.ts`): `searchSupport(eventId, term, isAdmin)` (the desk search plus the
  fields of Step 1; a non-admin gets `phone` as `······1234`), `loadSupportRemarks(eventId, state)` (as
  `kit_support_remarks`), `loadSupportStock(eventId)` (null before 0051),
  `kitText(items)` (`BIB · T-shirt M × 2 · Kit × 2 · 2 SUPERHERO BIBs`, `Nothing`).
- [x] **Step 5: Corporate:** `CorpOrder.heroes` `{due, packed}` from `kit_corp_due` and `kit_corp_packed`.

  As written (8 Dec): `openOrder` sits on the support desk's runner (`SupportRunner`, `support-shared.ts`), not on
  the desk's `DeskRunner` (the desk doesn't need it). `kitText`, `maskPhone` and the types are in a client-safe
  `src/lib/support-shared.ts` (the screens import them); `support.ts` is server-only. `loadSupportStock` answers null
  on any error. `kit.ts` gains `loadDeskRunners(eventId, ids)` for `support-runner`.

### Task 4: The API

**Files:**
- Modify: `src/app/api/admin/kit/expo/route.ts`, `src/app/api/admin/kit/route.ts`

- [x] **Step 1: expo route, pickers and desk.** `task-scan` calls `kit_expo_scan`. `create-order` calls
  `kit_desk_order`; a body with `items` is refused with `Item changes are made at the support desk` (an open desk
  screen from before the push gets the words, not an error).
- [x] **Step 2: expo route, restock.** New `refill-box` (`box`, `to` optional, `qty`), `refill-sources` (`floor`),
  `refill-undo` (restock, admins). `refill` and `create-cartons` answer `Cartons are retired: refill from a stock box
  (SB-…)`.
- [x] **Step 3: expo route, support desk** (admins and super users, a new `SUPPORT_ACTIONS` set checked like
  `SPECIAL_ACTIONS`): `support-search` (`term`), `support-stock`, `support-kit` (`registrationId`, `items` or null,
  `reason`), `support-remark-close` (`registrationId`, `note`), `support-cancel-order` (`orderId`, `reason`; the order
  must be the event's and `expo`; calls `kit_cancel_order`), `support-collect` (`registrationId`, `reason`; calls
  `kit_desk_collect`), `support-remarks` (`state`), `support-runner` (`registrationId`: one runner's card, for a row
  of the list), `corp-heroes` (`orderId`, `qty`). The `items` schema allows `superhero` 0–5 here only.
- [x] **Step 4: kit route.** `swap-size` answers `Size swaps are made with Change kit on the support desk`.
  `desk-search` and `desk-collect` stay for screens open before the push.

  As written (8 Dec): two read-only actions beside the plan's: `refill-box-info` (restock: what a scanned `SB-` box
  holds, for the box card) and `corp-hero-orders` (support desk: open corporate orders by company or order code, for
  the SUPERHERO BIB search).

### Task 5: The picker screen

**Files:**
- Modify: `kit/picker/steps.ts`, `kit/picker/TaskScreen.tsx`

- [x] **Step 1: Steps** (choice C): a T-shirt task's step per size is `shirts` (done when picked = count). The
  step card reads `Take 2 × size M` and `Scan the QR on each shirt`, with `1 of 2` under it; the camera line `Scan
  the QR on each size M shirt (1 of 2)`. BIB steps and the pigeonhole step unchanged.
- [x] **Step 2: Answers:** `shirt` is a done alert (short chime); `bin-label`, `not-needed` and `unknown-shirt` are
  refusals (buzz) with the hint as the line under the title. The **Bin empty** button stays and still flags
  `TS-<size>`.

  As written (8 Dec): also `PickerStation.tsx` (the four answers' tones), `TaskCamera.tsx` and `useBarcodeCamera.ts`:
  every shirt of a size has the same QR, so the camera gets `holdRepeats` (a code kept in view never fires again; it
  must be out of view 2.5 s first) and a T-shirt task's codes are not dropped as "already used". The step card also
  names the bin (`from bin TS-M`).

### Task 6: The restock screen

**Files:**
- Modify: `kit/restock/RestockStation.tsx`

- [x] **Step 1: Scan a box.** The scan box reads `Scan a stock box (SB-…), or a refilled BIB folder's label`. An
  `SB-` scan shows the box card: `SB-000123 · T-shirt M · 40 left · Retail` and where it goes (`→ TS-M`). A kit box
  asks `Scan the desk's kit stack (BAG-A)`, a SUPERHERO box `Scan the desk's SUPERHERO stack (KID-A)`. Then **How
  many** and **Whole box (40)**. **Clear** drops the box.
- [x] **Step 2: Alerts:** each low floor count shows `Take from:` its suggestions (`SB-000123 · open · 12 left ·
  Inbound 1 · Rack A`), or `No box to refill from: tell the supervisor` when there are none. A BIB folder alert keeps
  **Refilled**.
- [x] **Step 3: Undo last** under the banner while the person's last refill is under 15 minutes old: `Undo: TS-M
  +40 from SB-000123`, inline confirm (**Yes, undo** / **Keep it**). The **Recently refilled** card lists refills
  (floor code, box, qty, time).
- [x] **Step 4:** a `CT-` scan answers `Cartons are retired: scan a stock box (SB-…)`.

  As written (8 Dec): a box that isn't a T-shirt, kit or SUPERHERO box, isn't put away or is empty is refused at the
  scan, with the database's words. Scanning a floor code with no box asks for the box first. **Recently refilled**
  also lists BIB folders marked refilled; an undone refill is struck through.

### Task 7: The desk and the support desk

**Files:**
- Modify: `kit/desk/DeskStation.tsx`, `kit/exceptions/ExceptionsDesk.tsx`, `kit/exceptions/page.tsx`,
  `kit/ItemEditor.tsx`, `src/app/(app)/v/VolunteerApp.tsx`, `src/app/(app)/v/page.tsx`
- Create: `kit/exceptions/ChangeKit.tsx`, `kit/exceptions/CorpHeroes.tsx`

- [x] **Step 1: Desk** (choice H): a runner with an open desk remark shows the remark and the orange pill **Send to
  support desk**, and can't be ticked. The **Review and create** dialog and the item editor go. A saved kit shows
  under the runner: `Kit set by the support desk: BIB · T-shirt L · Kit`. A `support` refusal names the runner.
- [x] **Step 2: Support desk page:** title **Support desk**, subtitle "Desk remarks, kit changes, lost passes,
  unpaid runners and kits handed over without a scan. Search by name, mobile, BIB or pass code. Every change is
  logged with who made it." The kit nav label reads Support desk.
- [x] **Step 2a: Remarks tab** (`RemarksList.tsx`, choice P), the first of two tabs, **Remarks** · **Search**. A
  header `14 open desk remarks · 3 closed`, the filter **Open** / **Closed** / **All**, and a box to narrow the list
  by name, pass code or BIB. Each row: name, pass code and BIB; category and an **Expo** or **Corporate** pill; the
  desk remark (orange while open) with `Set by asha · 12 Dec`; when closed, `Closed by ravi · 17 Dec 16:05 · T-shirt
  M → L`; the special remark in grey with `Special task: open` or `done`; the kit (`kitText`); an open order. Tapping
  a row opens its runner card (Step 3) under it; after a save or a close the list reloads and the row moves to Closed.
  It polls every 30 seconds, so remarks added in Registrations show up.
- [x] **Step 3: Runner card:** the desk remark (orange while open, `Closed by … · 18 Dec 11:20` after); the kit the
  runner collects (`kitText`, with `set by the support desk` when saved); an open expo order (`In order O-0123 ·
  picking at desk A`). Buttons: **Change kit**, **Close remark** (open remark only; an optional note, inline
  confirm), **Cancel order** (open expo order only; a reason; inline confirm "Cancel O-0123? Picked items go back to
  the floor." **Yes, cancel** / **Keep it**), **Mark collected** (as today). **Swap size** goes.
- [x] **Step 4: Change kit** (`ChangeKit.tsx`): the item editor in support mode (BIB, T-shirts per size, kits,
  SUPERHERO BIBs 0–5), next to each T-shirt size and Kit and SUPERHERO BIB the free count from `support-stock`
  (`12 free`); **Reason** (optional); **Save** and **Back to the usual kit**. The answer's banner; on save the card
  reloads. A runner in an open order shows only `Cancel O-0123 first` with the button.
- [x] **Step 5: Corporate SUPERHERO BIBs** (`CorpHeroes.tsx`): a second search on the support desk, **Company or
  order code**: each corporate order with `SUPERHERO BIBs: 12 (8 packed)`, a number field and **Save**. The same
  control on the Kit page's corporate orders for admins (`kit/CorporateOrders.tsx`).
- [x] **Step 6: Volunteer app:** a super user (any role) gets a **Support desk** tab beside their role's screen
  (the special tasks tab shows as today); it renders the same `ExceptionsDesk` with `isAdmin` false (masked mobiles,
  no Registrations link).

  As written (8 Dec): the runner card is its own file, `kit/exceptions/SupportRunnerCard.tsx`; the Search tab holds
  the runner search and, below it, the corporate SUPERHERO BIB search. The handover photo button shows to admins only
  (its route is admin-only). The volunteer app's tab shows to admins too (unmasked). The Kit page's corporate orders
  show the SUPERHERO BIB control on each open order with its answer under it.

### Task 8: Stock & desks, labels

**Files:**
- Modify: `kit/stock/StockAdmin.tsx`, `kit/labels/page.tsx`

- [x] **Step 1: Stock & desks:** the Cartons card goes; the floor counts card says "Refilled from stock boxes on the
  restock screen. Correct a count here only after a recount."
- [x] **Step 2: Labels:** kinds **Desk kit stacks** (`BAG-A`) and **Desk SUPERHERO stacks** (`KID-A`), one per
  desk; T-shirt size bins and cartons go.

  As written (8 Dec): the Kit page's "Print carton labels" link became "Print desk kit stack labels"; Stock & desks
  links both stack label kinds; the floor board says "refills it from a stock box"; the unused carton loaders
  (`loadCartonBatches`, `loadCartonLabels`) left `lib/expo.ts`.

### Task 9: App checks

- [ ] **Step 1:**
```bash
cd "e:/GitHub/Cloned Repo/TGCG"
npx tsc --noEmit
npx eslint <every changed or new file> --max-warnings=0
npx next build --webpack
```
Then `grep -rn "carton\|Carton\|swap-size\|kit_task_scan\|kit_create_order" src` and check each hit is the retired
answer, a comment, or the kept `desk-*` route actions.

### Task 10: Browser checks (local, prod data)

Use `localhost`, not `127.0.0.1`. Production data is read only through the app's own API. Test rows are named so
they can be found and deleted. Mock the OTP routes.

- [x] **Step 1 (before 0051 is applied):** the picker, restock, desk and support desk screens load and say "Run
  migration 0051 first" where they need it, not a crash. Done 8 Dec after 0051 was applied, read only: the support
  desk (Remarks with the open remark of TGCG-0869, its runner card, Search, Change kit with free counts, the corporate
  search), the volunteer app's restock (low counts with "No box to refill from"), desk, picker and Support desk tab,
  Stock & desks (no Cartons card) and both stack label kinds load with no console error. The picker hint now names
  the shirt QR.
- [x] **Step 2 (after the user applies 0051; Task 11), with the user's yes before any write:**
  1. Picker: a test expo runner (Other registration, `Test 0051 …`) ordered at a desk; the T-shirt task picked by
     typing the learned code of its size into the scan box; a wrong size refused.
  2. Restock: a test Retail T-shirt box refills `TS-<size>` (5, then Undo); a test kit box refills `BAG-<desk>`.
  3. Desk remark: a test runner with a desk remark refused at the desk; at the support desk, Change kit (a size
     swap), then the desk makes the order. Beforehand: a second test runner's remark resolved from the Remarks tab
     (Change kit) before any desk lookup; the row moves to Closed with its note; the desk then orders with no
     refusal.
  4. Support desk as a super user in the volunteer app: the mobile masked; Close remark; Cancel order.
  5. Corporate SUPERHERO: a test company order 0 → 1 (task made) → 0 (task cancelled).

  Result 8 Dec (the user's yes), all passed. No T-shirt code was learned in production, so the test learned
  `TEST0051-M` / `TEST0051-L`; no location existed, so `LOC-0018` "Test 0051 shelf" was added. Boxes SB-000090
  (10 × T-shirt M) and SB-000091 (5 × SUPERHERO BIB), both Retail. Restock: SB-000090 before put-away refused; a
  `CT-` scan answered "Cartons are retired"; TS-M +5, Undo (inline confirm), +5 again; SB-000091 asked for the KID-
  stack, then KID-A +2; Recently refilled showed the undone row struck through. Runners TGCG-3484..3488 (Other).
  The desk refused TGCG-3485 ("… has a desk remark: send them to the support desk"), an `items` body got "Item
  changes are made at the support desk"; Change kit L → M closed the remark and the desk made O-0047. From the
  Remarks tab: Change kit M 1 → 2 for TGCG-3486 (row moved to Closed with "T-shirt M 1 → 2 · reason"), Close remark
  with a note for TGCG-3487. Cancel order O-0047 from the runner card ("Cancel O-0047 first" shown in Change kit
  while it was open). Picker: O-0048's task "2 × size M from bin TS-M", `TEST0051-L` refused ("This order needs no
  more size L"), two `TEST0051-M` picked, A1 finished it. Corporate: TGCG-3488 into "Test 0051 Co", O-0050, SUPERHERO
  BIBs 0 → 1 (new task) → 0 (task cancelled). O-0048 and O-0049 cancelled through the app. Not done: item 4 as a
  real super user (no super-user login here); masking is covered by the server code path only.
  Seen: the picker's step card says "Bin marked empty" on TS-M while it holds 5, because the floor count's own
  low-level alert (below 12) counts as the bin's empty flag, and that also hides **Bin is empty**. Older than 0051;
  for the next session.
- [x] **Step 3: Clean up:** written 8 Dec (`cleanup_0051.sql`), for the user to run: a SQL block for the user, written at the time with the codes made, in foreign-key order:
  refills, test stock boxes, test orders (as 0050's cleanup), the test runners through `delete_registration`, and
  the floor counts the refills changed set back. A check query follows.

### Task 11: Production (the user)

- [x] **Step 1:** the user applies 0051. Expected: `Success. No rows returned`, and the notice with the number of
  open desk remarks. Applied 8 Dec.
- [x] **Step 2:** the user runs the 0051 test. Expected: `TEST REPORT: 0 failed`. Run 8 Dec ("done").

  0051 drops nothing. Applied before the push, the live app is unchanged: the desk still calls `kit_create_order`
  (remarks not yet refused), pickers still scan bin labels, and restock still takes cartons. The live retail card's
  `have` gains refills (none yet).

### Task 12: Spec and memory

- [x] **Step 1:** `docs/inventory-and-corporate-orders-design.md`: status line (0051 live), section 16 part 4b links
  this plan, section 15 lists `kit_refills` and the new `registrations` columns, section 10 notes the support desk.
- [x] **Step 2:** update the backlog memory: 0051 status.

  Outside the plan (8 Dec, the user's yes): the picker's step card showed **Bin marked empty** and hid **Bin is
  empty** when a floor count only had its low-stock alert open (0037, `raised_by` `system`). Older than 0051. Now
  `src/lib/expo.ts` counts a bin as empty only when a picker flagged it: the alert isn't `system`'s, or it has more
  than one report (a picker's flag on an open low-stock alert adds a report, 0031). App only, no SQL.

### Task 13: Commit and push (on the user's go-ahead only)

- [ ] **Step 1: Commit**: the migration, the test, this plan, the spec, and every changed `src/` file by path (not
  `.taste-skill/` or `shots/`). Message `0051: expo for 18 Dec: T-shirt QR picking, refills from stock boxes, support
  desk, SUPERHERO BIBs on any order`, with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- [ ] **Step 2: Push** (deploys production): `git fetch`, rebase if the teammate pushed, then
  `GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never timeout 45 git push origin main`.
- [ ] **Step 3: After the deploy:** on www.tgcg.run, the support desk page and the restock screen load, with no
  write.

## Schedule

0050 went live on 8 Dec, three days early, so 0051 starts a day early too.

| Day | Work |
|---|---|
| 8 Dec | This plan (approval) |
| 9 Dec | Tasks 1–2 (test and migration on PGlite); the user applies 0051 and runs the test (Task 11); Tasks 3–4 |
| 10 Dec | Tasks 5–7 |
| 11 Dec | Tasks 8–9; Task 10 with the user; fixes; cleanup |
| 12 Dec | Tasks 12–13. **0051 live** (a day of slack before the 13 Dec target). Then the 0052 plan |
| 13–15 Dec | 0052 Alerts and screens, live 15 Dec (the floor board mockup first) |
| 15–16 Dec | Rehearsal |
