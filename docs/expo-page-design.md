# Expo page (the retail expo flow out of Kit): design

Status: agreed design, 10 Dec 2026: approved with every recommended answer (section 8 all confirmed: the 3 proposals; super users may Resend and Print; the printed QR as recommended). Not built yet.
Mockup (approved 10 Dec, 3 boards: Overview, Orders, Support; Dock design system, sample numbers only): https://claude.ai/artifact/Jhs1mawouBE3DbbxcBxith
Pattern: `docs/inventory-page-design.md` (Inventory came out of Kit the same way). Background: `docs/expo-for-18-dec-plan.md` (0051: the support desk, Change kit, the stock check).

## 1. Why

The Kit page mixes two flows. Corporate runners get their kits packed into company orders and handed to a rep on day 0. Everyone else collects at the expo: the desk scans the pass, pickers fill a pigeonhole, the desk hands the kit over. The expo half today is spread over buttons on the Kit page (Support desk, Special tasks, Expo counter) and there is no one place to watch the expo day: no list of expo orders (only open ones, on the floor board), no collections count, no "is everything ready" check.

The expo flow gets its own page, **Expo**, with three tabs. The support desk and special tasks move into it. The Kit page becomes corporate only. The Expo counter, dead since 0030 (there are no pre-packed expo bags), goes.

Two things change in how the support desk works, both from the user's comments on the mockup:

1. It never hands a kit over itself: every runner goes through a desk. Mark collected goes; **Resend QR link** and **Print QR** come in its place (section 6).
2. A saved Change kit **holds** its extra items until the runner's order is made (section 7, migration 0057).

## 2. Where it lives

1. New page **Expo** at `/admin/expo`, admins only.
2. Sidebar: top-level **Expo** between Inventory and Kit, with two sub-items: **Desk** (`/admin/kit/desk`, unchanged URL) and **Support desk** (`/admin/expo?tab=support`). Kit keeps **Picker, Floor board, Handover, Labels**, as they serve both flows. The **Counter** and **Support desk** items leave Kit.
3. The tab is in the URL: `/admin/expo?tab=overview|orders|support`. No tab or an unknown one shows Overview. Within Support, `&view=search|remarks|special|log` (default search). Within Orders, `&status=`, `&q=`, `&desk=`, `&page=` and `&order=` (the order open on the right).
4. Redirects (keeping nothing else):
   - `/admin/kit/exceptions` → `/admin/expo?tab=support`
   - `/admin/kit/special` → `/admin/expo?tab=support&view=special`
   - `/admin/kit/counter` → `/admin/expo`
5. **Expo counter dropped**: its page (`CounterStation`), the sidebar item and the Kit button go. The kit API's `lookup` and `collect` actions go with it: only `CounterStation` sends them (checked). `kit_collect` stays in the database (frozen tests).
6. Desk, Floor board and TV stay full-screen pages, opened from the Expo header.

## 3. Page frame

- Header: title **Expo**, then "{event name} · {date}. Runners without a company collect here: the desk scans the pass, pickers fill a pigeonhole, the desk hands the kit over."
- On the right: **Open desk** (dark), **Floor board**, **TV screen**.
- Then the three tabs (underline): **Overview · Orders · Support**. Orders shows its total as a grey badge; Support shows open desk remarks + open special tasks as an orange badge (hidden at 0).

## 4. The tabs

### 4.1 Overview

1. Four figures (Dock `KpiCard`):
   - **Expo runners (paid)**, with "N SUPERHERO runners included" (child runners, BIB SUPERHERO).
   - **Collected** (green): runners whose kit was handed over, with "% · N in the last hour".
   - **Still to collect**: the rest, with "% of expo runners".
   - **Open orders** (orange): "N being picked · N ready at desks".
2. **Collections per hour** (8 of 12): bars of runners handed a kit per IST hour today, 08–20, the current hour lighter ("This hour so far"). Under the title: "Average pass to handover today: N min" (order made → handed over, fulfilled orders today).
3. **Ready for the expo** (4 of 12): open items only, with an "N open" badge; each line opens where it is fixed. When nothing is open it shows **All set up** with a green tick. The checks:
   - **Retail stock**: a size or item where Retail has less than the need (the Inventory Retail board: "Short: T-shirt M by 40, XL by 12") → Inventory.
   - **Kits made for Retail**: fewer kits made than needed → Inventory → Inbound.
   - **Desks**: no desks set up → Inventory → Desks.
   - **Volunteers**: a desk with no desk volunteer, or no picker at all → Volunteers.
   - **Floor stock**: boxes below their alert level, by code ("2 of 13 boxes low: BAG-B, TS-M") → Floor board.
   - **Desk remarks open**: "N to resolve before the runner reaches a desk" → Support, Remarks.
   - **Special tasks open**: "N orders waiting on their special task" → Support, Special tasks.
4. **Desks**: one row per desk: volunteers on (desk volunteers with the app open in the last 10 minutes, from their battery report, 0056), pigeonholes in use "5 of 6" ("6 of 6 · full" in orange), being picked, ready, handed over, average pass to handover, bag box "BAG-A · 18 of 30" (a "low" pill under its alert level). A footer row totals them. "Set up on Inventory → Desks · N pigeonholes each".
5. **By race category**: expo runners, collected, to collect and a progress bar per category. "Expo runners only · corporate runners are on Kit".

No runner names on this tab.

### 4.2 Orders (new)

Every expo order, which today exists only as the floor board's open orders.

1. Filters: a status switch **All · Being picked · Ready · Handed over · Cancelled**, each with its count; a search on order code, BIB or pass code; a desk picker (All desks, Desk A…).
2. Table (8 of 12), 50 a page, newest first, Previous / Next: **Order** (the code, opens it on the right), **Desk** ("A · A2"), **Runners** ("3 runners" and their BIBs), **Kit** ("3 BIB · T-shirt M ×2, L · 1 SUPERHERO"), **Status** (pill), **Made** (time), **Pass to handover** ("6.5 min", or "3 min so far" while open, "—" if cancelled).
3. One order (4 of 12): code, "Desk A · pigeonhole A2 · made 13:37", status pill; **Runners** by BIB with their category (no names; "Names and mobiles: open the runner in Registrations"); **Timeline**: made, each task accepted (by which picker) and done, ready, handed over, or cancelled with who and the reason.
4. On an open order: **Open on floor board** and **Cancel order**: the support desk's cancel (reason required, inline confirm "Cancel O-0663? It frees pigeonhole A2 and stops the picking; items already in it go back to their boxes."; the existing `support-cancel-order` action).

It reads existing data (`kit_orders`, `kit_tasks`, `kit_order_lines`, `kit_log`); no migration (proposal 2 in section 8).

### 4.3 Support

The support desk and special tasks in one tab. A switch with four views, **Search first**: **Search · Remarks · N · Special tasks · N · Recent changes**. Beside it: "Admins and super users. Super users see mobiles masked. Every change is logged with who made it."

1. **Search** (7 of 12 on the left, the runner card 5 of 12 on the right): one field, "Name, mobile or BIB number" (a pass code still finds the runner, as today). Results are rows; the picked one opens its card on the right. Empty: "Search by name, mobile or BIB number: a lost pass, an unpaid runner, a kit to change."
2. **Remarks**: today's remarks list, as a master-detail like Search: "4 open desk remarks · 2 closed", **Open · Closed · All**, a field to narrow by name, pass code or BIB; each row shows the runner, the remark (who set it in Registrations, when) and what they collect. Desk remarks are set only by admins in Registrations; the support desk closes them.
3. **Special tasks**: full width, today's `SpecialTasksPanel` (Take, Edit order, Mark done, Release), unchanged in what it does.
4. **Recent changes**: today's log table "Recent changes and rejected scans" (when, status, what, by), moved here from the bottom of the support page.

**The runner card**: name and BIB, "category · T-shirt · mobile (masked for super users) · ID last 4", the pass code; pills Paid, Expo or Corporate, the open order; the desk remark; "Collects: …" ("(set by the support desk)" for a saved kit). Buttons, as they apply: **Change kit**, **Close remark**, **Cancel order**, **Resend QR link**, **Print QR**. A corporate runner gets the line "the kit goes in the company's order boxes to the company rep on day 0" and no Change kit, Resend or Print. An unpaid runner keeps today's red "Not paid" banner.

**On the volunteers' app** (`/v`, super users' Support desk tab): the same runner card and Change kit, so the changes in sections 5 and 6 reach it too. It keeps its own two views (Search, Remarks) and stacks the card under the list on a phone; special tasks are already shown there on their own.

## 5. Change kit

The item editor in support mode, with the rules from the user's comments on the mockup:

1. Rows in this order: **BIB**, **Kit**, **SUPERHERO BIB**, then one row per **T-shirt size**, then **Add a T-shirt size** last.
2. **BIB is not editable here** (the user picked option 1): a fixed line "BIB 61790 · Always included · on/off in Edit registration". The BIB is on or off only in Edit registration. A runner whose usual kit has no BIB (or a child runner) has no BIB line. This changes today's editor, which has a BIB stepper.
3. Any item at 0 loses its row. **Add an item** (chips) brings Kit or SUPERHERO BIB back at 1. A child runner gets SUPERHERO BIB only (no T-shirt, no kit: the server refuses them already).
4. Each row shows its **free** count, and it moves live as you press + / −: what is free now, less what this change adds (or plus what it gives back). **+ stops at 0 free** and at the limits: 5 T-shirts in all, 5 kits, 5 SUPERHERO BIBs.
5. In the add chips, an out-of-stock size or item is **struck through** and does nothing ("Out of stock" on hover). There is no separate "Out of stock" line.
6. Only an increase needs free stock; anything lowered goes back to stock.
7. Reason (optional), **Save kit**, **Back to the usual kit** (when a kit is saved), **Back**. Save checks again under the lock; if another desk took the last one meanwhile it says "Not enough …" and nothing changes.
8. A runner in an open order: "Cancel O-xxxx first. The runner is in an open order. Cancel it (picked items go back to the floor), then change the kit." with **Cancel order** and **Back**, as today.
9. Special tasks' **Edit order** keeps the order-mode editor (BIB, T-shirts per size, kit bags; a child runner SUPERHERO 0–1), with the same row look and add chips, and no free counts.

## 6. No Mark collected: Resend QR link and Print QR

The user's rule (10 Dec): the support desk never creates an order or hands a kit over itself. Every runner goes through a desk.

1. **Mark collected goes** from the runner card (the `support-collect` action and its modal). The kit API's `desk-collect` action, which no screen sends since 0051, goes too, so no screen can hand a kit over without a desk scan. `kit_desk_collect` stays in the database (frozen tests).
2. **Resend QR link**: panel "Sent on WhatsApp to the mobile on the registration only, never to another number, so nobody else can collect the BIB. The runner then shows the QR at a desk as usual." with **Yes, resend** / Back. It sends the same WhatsApp message as Registrations' Resend confirmation (`notifyRegistrationPaid`), WhatsApp only (the mockup says WhatsApp; the email copy is not sent again). It is a new support action on the expo API, so it follows the support desk's roles; `/api/admin/resend-wa` stays admin-only and unchanged. Logged: "QR link resent to the registered mobile: {name} (BIB …)".
3. **Print QR**: panel "Only when there is a genuine need, e.g. the runner's phone is dead or lost. Check a photo ID against the registration first. Logged with your name and the reason; the runner then goes to a desk as usual." **Reason (required)**, **Print QR** / Back. The server logs first and only then returns the QR, so no pass prints without a log line.
4. Both show only for a paid expo runner whose kit is not collected (the same rule as Change kit).

## 7. Migration 0057: a saved Change kit holds its extras

Decided 10 Dec (the user picked option 1).

**Today**: Change kit checks the free count when it saves, but nothing is put aside. Between the save and the runner reaching a desk, another support desk can save a kit that takes the same last L, and both runners are promised it.

**After 0057**:

1. **The hold**: a saved kit holds its **extra items**, the increase over the runner's usual kit, item by item and size by size: a usual kit of T-shirt M, saved as M + L, holds one L. A held item counts as taken in every free count until the runner's order is made (it then counts as the order's need, as today), or the kit goes back to usual, or the kit is collected. A cancelled order brings the hold back.
2. Where it shows: `kit_expo_stock` (and with it `kit_expo_available` and `kit_support_stock`) gets a fourth number, **held**, and free becomes floor + boxes − open − held. That is the Change kit editor and the save check. The Retail need on Inventory and the Overview's Retail stock line already count the saved kit (0051's `kit_default_items`), so they don't change. The floor board shows floor counts, not free, so it doesn't change either.
3. A size swap of the one T-shirt (M → L) holds nothing: the usual kit becomes L (0051's shortcut), like any runner's usual kit, which is never held. Save still checks that an L is free.
4. **Desk order creation takes the same advisory lock** as `kit_support_kit_save` (`kit_support:{event}`): `kit_desk_order` takes it before it makes the order. A save then always sees every order made before it, and an order never lands halfway through a save's check.
5. **Lock order**: `kit_create_order` locks the runners' rows; today `kit_support_kit_save` locks the runner's row first and takes the advisory lock later. With the desk taking the advisory lock first, the two would lock in opposite orders and could deadlock on the same runner. 0057 replaces `kit_support_kit_save` so it also takes the advisory lock first, before the runner's row. Nothing else in it changes, except point 6.
6. **BIB fixed on the server too**: the replaced save refuses a kit whose BIB differs from the usual kit's ("The BIB is set in Edit registration"), so the rule in section 5 holds whatever a screen sends.
7. Replaced: `kit_expo_stock`, `kit_desk_order`, `kit_support_kit_save`. New: one helper for the held count. No new table or column. Service role only, like every kit function.
8. Test first: `supabase/tests/0057_…_test.sql`, guarded and rolled back like 0056's (the plan has it). 0001–0056 and their tests stay frozen.

## 8. Confirmed (10 Dec)

The user approved all of these as recommended.

**The three proposals from the mockup's notes**:

1. The **Corporate SUPERHERO BIBs** card (now at the bottom of the support desk's Search) moves to the Kit page, beside Corporate orders.
2. **Orders reads existing order data**: no migration for it.
3. **Cancel order on the Orders tab is the support desk's Cancel** (reason required, inline confirm, the same action).

**Two build questions**:

1. **May super users Resend QR link and Print QR?** My recommendation: yes, both, like the rest of the support desk. Super users could Mark collected until now, which hands the kit over outright; these only let the runner reach a desk, and both are logged. The alternative is admins only, which hides both buttons on the volunteers' app.
2. **What does the printed QR look like?** My recommendation: one A6 page printed from the browser on the support laptop (not the label print station): the QR of the pass code, large; the pass code; BIB and category; the event name and date; "Printed at the support desk · {time}". No name and no mobile, so a lost copy shows nothing personal; the desk checks the ID as usual. On the volunteers' app the same page prints from the phone's browser.

## 9. What stays the same

- The desk, picker, floor board, TV, handover and labels screens; every other API action and database function. 0001–0056 and their tests untouched.
- The remarks list, Close remark, Cancel order and Special tasks do what they do today; they move.
- Privacy: no runner names or mobiles on the Overview and Orders tabs, the floor board or the TV. The support desk shows names, as today, and masks mobiles for super users.
- No `window.confirm`: every destructive step keeps an inline confirm. Codes are never monospace.

## 10. Code shape

- New route `src/app/(app)/admin/(protected)/expo/page.tsx` (server): reads `tab` and the tab's params, loads only that tab's data, renders the frame and one tab component (`OverviewTab`, `OrdersTab`, `SupportTab`), as `inventory/page.tsx` does. Loaders in a new `src/lib/expo-page.ts`.
- `kit/exceptions/*` moves to `expo/support/`: `ExceptionsDesk` becomes the Support tab's switch (four views on the admin page, two on `/v`), `SupportRunnerCard` gets the master-detail layout, Resend and Print, and loses Mark collected; `ChangeKit` and `ItemEditor` get the rules of section 5. `VolunteerApp` imports from the new place.
- `kit/exceptions/page.tsx`, `kit/special/page.tsx` and `kit/counter/page.tsx` become redirects; `CounterStation.tsx` is deleted.
- `CorpHeroes` moves beside `CorporateOrders` on the Kit page (if proposal 1 is confirmed).
- Expo API: new `support-resend-qr` and `support-print-qr` in the support actions; `support-collect` goes. Kit API: `lookup`, `collect` and `desk-collect` go (`lookupRunner` with them, as nothing else uses it).
- `AdminShell` NAV: Expo with Desk and Support desk under it; Counter and Support desk leave Kit. Support desk is a link with `?tab=support`, so the sidebar's match learns to pick it on that tab.
- Kit page: the Special tasks, Expo counter and Support desk buttons and the Expo runners figure go.
- Next 16: read the bundled docs (`node_modules/next/dist/docs/`) for `searchParams` (a Promise) and `redirect` before writing the routes.

## 11. Checks

- `npx tsc --noEmit`, `npx eslint --max-warnings=0` on the changed files, `npx next build --webpack`.
- 0057: the test runs on PGlite first (0 failed), then the user applies the migration to production and runs the test there.
- Browser on `localhost:3000` (it talks to the production database, so read-only): each tab and Support view, an order's timeline, open and close every panel without saving (Change kit, Close remark, Cancel order, Resend, Print), the redirects, the sidebar on each page, `/v` as a super user, and the phone width. Anything that writes (Save kit, Cancel, Resend, Print) only with the user's yes, with a cleanup SQL for what it leaves.
