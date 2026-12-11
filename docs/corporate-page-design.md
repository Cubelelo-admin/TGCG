# Corporate page (the corporate flow out of Kit): design

Status: agreed design, 11 Dec 2026: approved with every recommended answer (section 9 all confirmed), and one change from the user: in the sidebar, Corporate goes **above** Expo (section 2.4). Not built yet. Plan: `docs/corporate-page-plan.md`.
Mockup (approved 10 Dec, 4 boards: Overview, Companies, Orders, Handovers; Dock design system, sample companies and numbers only): https://claude.ai/artifact/6iiQAoeCVs3muqgHiNiUVH
Pattern: `docs/expo-page-design.md` (Expo came out of Kit the same way, 10 Dec). Background: `docs/inventory-and-corporate-orders-plan-part2.md` (0047 orders), `-part3.md` (0048 handover in parts), `docs/corporate-receiver-check-design.md` (0042 receivers and codes).

## 1. Why

Since Expo moved out on 10 Dec, the Kit page is corporate only, but it is still one long page: a single figure, the Corporate orders card (every order stacked, each with its items, Pack first, SUPERHERO BIBs and shorts), the Corporate SUPERHERO BIBs search card, then the Groups (by POC) table, where each row carries the channel switch, Create order, Receivers and Override code (both pop-ups), and one pill and Photo button per handover part. There is no way to see at a glance which companies are ready for day 0, and no list of what was handed over, to whom and how it was checked.

The corporate flow gets its own page, **Corporate**, with four tabs, and the Kit page goes. Nothing in the database changes.

## 2. Where it lives

1. New page **Corporate** at `/admin/corporate`, admins only (`requireAdmin`, as the Kit page today).
2. The tab is in the URL: `/admin/corporate?tab=overview|companies|orders|handovers`. No tab or an unknown one shows Overview. Each tab's own params:
   - Companies: `&show=all|corporate|expo|none` (default all), `&q=`, `&page=`, `&company=` (the company open on the right, by POC name).
   - Orders: `&status=all|picking|ready|fulfilled|cancelled` (default all), `&q=`, `&order=` (the order code open on the right).
   - Handovers: `&check=all|otp|override` (default all), `&q=`, `&part=` (the handover open on the right, by id).
3. Redirect: `/admin/kit` → `/admin/corporate`. Every `/admin/kit/*` station URL stays as it is (desk, picker, floor, handover, labels, tv, and the existing redirects counter, exceptions, special, stock).
4. Sidebar (the mockup's, with Corporate moved above Expo at the user's word, 11 Dec):
   - **Dashboard, Registrations, Inventory**, as today.
   - **Corporate** (`/admin/corporate`), with one sub-item **Handover desk** (`/admin/kit/handover`, URL unchanged; today's item is called Handover).
   - **Expo** (with **Desk** and **Support desk** under it), as today.
   - **Floor board** (`/admin/kit/floor`) takes the Kit item's place, with **Picker** and **Labels** under it. The Kit item goes.
   - Configuration below the divider, as today.
5. Which item lights up: the same longest-match rule (`activeKeyFor`). With no item at `/admin/kit` any more, a station page with no item of its own would light nothing, so one exception: `/admin/kit/tv` (the expo TV, opened from the Expo header) lights **Expo**. Desk, Picker, Floor board, Handover desk and Labels each light their own item.
6. Handover desk, the floor boards (Expo and Corporate), TV and the volunteers' app (`/v`) stay as they are. The Corporate header opens them.

## 3. Page frame

- Header: title **Corporate**, then "{event name}. Each company gets one order, packed into boxes by the pickers and handed to its rep on day 0. Runners without a company collect at the Expo." ("Expo" links to `/admin/expo`.)
- On the right: **Open handover desk** (dark, `/admin/kit/handover`) and **Corporate board** (`/admin/kit/floor?board=corporate`).
- Then the four tabs (underline): **Overview · Companies · Orders · Handovers**, each but Overview with its count as a grey badge: POC groups, orders, handover parts.
- Overview and Orders show the orange **open shorts** banner above their content when any short is open: "2 open shorts: Pinecrest Steel 5 × T-shirt M · Kestrel Motors 2 × Bottle", with **Open in Orders** on the Overview. This is today's banner from the Corporate orders card.
- Companies, Orders and Handovers are master-detail like Expo's Orders: the list on the left (7 of 12), the picked row's panel on the right (5 of 12), stacked on a phone.

## 4. The tabs

### 4.1 Overview (new)

1. Four figures (Dock `KpiCard`):
   - **Corporate runners (paid)**: today's only Kit figure, with "N companies · N SUPERHERO runners included" (child runners: BIB SUPERHERO, counted as Expo counts them).
   - **Orders made**: "14 of 18" (companies with an order, of corporate companies), with "N companies have no order yet".
   - **Ready for handover** (orange): orders that are ready, with "N still packing · N% of items packed" (packed of due over every order not handed over).
   - **Handed over** (green): companies whose order is fulfilled, with "N of N boxes · N runners collected".
2. **Packing by item** (8 of 12): one bar per item over every order not yet handed over (cancelled left out): grey = packed, green = dropped in the company's zone, "1,210 of 1,550 packed · 1,020 dropped". Items in the usual order (T-shirt, BIB, SUPERHERO BIB, Bottle, Bag, Napkin, Bib clip set). Footer: "Who is packing what, live: the Corporate board."
3. **Ready for day 0** (4 of 12): open items only, with an "N open" badge; each line opens where it is fixed. Nothing open: **All set up** with a green tick and "Every company has an order and receivers, no runner blocks an order, no short is open and every task has a picker." The checks:
   - **Companies with no order**: "4: Orchid Pharma, Riverline Cement and 2 more" → Companies, No order.
   - **Runners blocking an order**: a company with no order whose runners have no BIB number or no T-shirt size ("Orchid Pharma: 3 runners have no T-shirt size") → Registrations searched by that POC (`/admin/registrations?q={company}&field=poc`).
   - **No receiver set**: a corporate company not yet handed over with no receiver ("Bluewater Logistics and 1 more: nobody can collect") → Companies, that company.
   - **Open shorts**: shorts with no top-up and not closed → Orders.
   - **Tasks with no picker**: tasks waiting with no active picker who has the item ("2 tasks: no active picker has Bottle") → Corporate board.
4. **By company**: corporate companies, least ready first (blocked, no order, packing from least packed, ready, handed over), 8 shown, "All on Companies". Columns: Company, Runners, Order (code and status pill, Pack first pill), Packed (bar and %, or the blocking reason in red for a company with no order), Boxes handed over ("8 of 12"), Not in order (runners paid after the order was made), Receivers (count, "None" in red). Footer: "Not in order = paid after the order was made: they collect at the Expo. No runner names on this tab."

**Moves from**: the "Corporate runners (paid)" figure (Kit page). The rest is new, built from data the Kit page already loads.

### 4.2 Companies

Today's **Groups (by POC)** table, as master-detail.

1. Filters: a switch **All · Corporate · Expo · No order**, each with its count (No order = corporate with no order); a search on the company (POC) name. Under them: "A company is a POC group. Make it corporate, then Create order to pack its runners' kits for day 0. Once it has an order, its runners are locked and its channel can't change. Runners with no POC collect at the Expo."
2. Table: **Company** (opens it on the right), **Paid**, **Channel** (Corporate / Expo pill), **Order** ("O-0007 · Packing", "No order" red for a corporate company, "—" for expo), **Receivers** ("2 of 3", "None" in red). Least ready first, as on the Overview; expo companies after the corporate ones, by name. 50 a page, Previous / Next.
3. The company panel:
   - Name, "N paid runners", channel pill.
   - **Channel**: "Corporate: 320 of 320 runners" (or "Expo: the runners collect at a desk") and **Make expo** / **Make corporate** (today's `ChannelToggle`, same `set-channel` action). With an order: no button, "Locked: the company has an order."
   - **Order** (corporate only): with an order, its code, status pill, boxes ("8 of 12 boxes handed over · 4 in Z-04") and **Open in Orders**. With no order, the **Create order preview** right in the panel (today it opens behind a Create order button): Runners (and "N already collected: left out"), BIBs in runs, T-shirts per size, SUPERHERO BIBs, PACK, Tasks; a red banner when runners block it; **Create order** (dark, off while blocked) with "Locks the runners' BIB, category, T-shirt size, kit and channel." The same `preview` and `create` actions; on success a green banner "Order O-0019 created for {company}. Its runners are locked." and the panel shows the order.
   - **Receivers · N of 3** (corporate only; proposal 1): the list, each "Name · mobile ending 3021" with **Remove** (inline confirm "Remove {name} as a receiver of {company}?", as today), **Add receiver** (Name, WhatsApp mobile, Add) while fewer than 3, and the orange "No receiver: the boxes can't be handed over" when there are none. "Only these people can collect the boxes on day 0. The handover desk sends each a WhatsApp code." Same `receiver-add` / `receiver-remove` actions.
   - **Override code** (proposal 1; today's rule: the company has an order with a box still to go out, or not yet fulfilled): "Only when the WhatsApp code can't arrive. The receiver must still be on the list, and a photo is still taken." **Reason (logged)** and **Make code**; the code then shows once, large, spaced, not monospace: "Shown once. Only the latest code works. The volunteer taps "Use an admin code instead" and types it." Same `override-code` action.
   - **Handed over**: one line per part, "Part 1 · 17 Dec 18:20 · Rohan Mehta · OTP · 8 boxes", with **Photo**, which opens that part on Handovers.

**Moves from**: `PocTable`, `ChannelToggle`, `CorporateHandoverControls` (KitControls.tsx); `CreateOrderButton` (CorporateOrders.tsx); `ReceiversButton`, `OverrideCodeButton` (ReceiverControls.tsx), out of their modals.

### 4.3 Orders

Today's **Corporate orders** card, as master-detail.

1. Filters: a switch **All · Packing · Ready · Handed over · Cancelled**, each with its count; a search on company or order code.
2. Table: **Order** (code, opens it on the right), **Company** (with "1 open short" in red under it), **Status** ("Packing", "Ready in Z-03, Z-04", "Handed over", "Cancelled"; with the "Pack first · 1" pill), **Packed** (grey/green bar and %), **Boxes** ("6 of 9 dropped", "8 of 12 handed over"). Pack first orders first in their order, then packing and ready oldest first, then handed over, then cancelled. All orders on one page (one per company: a few dozen at most).
3. The order panel:
   - "O-0003 · Pinecrest Steel", "320 runners · 8 of 12 handed over · zone Z-04", status pill.
   - On an open order: **Pack first** / the "Pack first · N" pill and **Unmark**, with "Pack first orders are offered to pickers before the rest." (`PackFirst`, `pack-first` action).
   - **Items**: per item its task pills ("Packing: Ravi", "Waiting: no active picker has Bottle", "Top-up: queued", "Done") and per size a bar, "105 of 110 packed · 96 dropped". Today's rows, unchanged in content.
   - **SUPERHERO BIBs** (open orders; proposal 2): the number and **Save**, "For the company's child runners. N due · N packed." (`HeroesControl`, `corp-heroes` action; never below what is packed.)
   - **Shorts**: each short, where and when it came from ("Handover desk · 17 Dec 18:22 · rep counted 105 of 110"; today it says "Desk" or "Kit page": now **Handover desk** or **Corporate page**), and for an open one **Make top-up** and **Close** (a reason in place, then Close short); "No short reported." when none; **Report short** (`ShortForm`, as at the desk). "Close asks why there is no top-up. A top-up box goes out in the next part of the handover." (`OrderShorts`, the `short`, `topup`, `short-close` actions.)
   - "N runners of {company} aren't in this order (paid after it was made): they collect at the Expo." when there are any.
4. The tab polls every 5 seconds, as the card does today, and chimes when a new short appears after it loaded. Every change answers with the fresh orders, as today.

**Moves from**: `CorporateOrders` (the card, `PackFirst`, `Bar`, `OrderShorts`), `HeroesControl` (CorpHeroes.tsx).

### 4.4 Handovers (new)

Every part handed over at the handover desk, newest first. Today a part shows only as a pill and a Photo button in the groups table.

1. Filters: a switch **All · OTP · Admin override**, each with its count; a search on company, order code or receiver. Under them: "Every part handed over at the handover desk, newest first: N parts to N companies, N boxes. A part is every box of the order that was in its zone at the time. The last part marks the order's runners collected."
2. Table: **When** (IST, "17 Dec 18:20", opens it on the right), **Company** (order code under it), **Part** ("Part 1", "Part 2 · last": numbered per order by time; last = the part that fulfilled the order), **Boxes**, **Receiver**, **Check** (OTP green, Admin override orange). Footer: ready orders not yet collected, "Bluewater Logistics (8 boxes, no receiver), Coral Textiles (4 boxes), and Pinecrest Steel's last 4 boxes."
3. The part panel:
   - "{company} · Part 1", "O-0003 · 17 Dec 18:20 · 8 boxes", the check pill.
   - **The photo** of the receiver with the boxes, shown in the panel (a 10-minute signed link, the existing `handover-photo-url` action); a tap opens it full size.
   - **Receiver**: name · mobile ending 3021. **Check**: "WhatsApp code to the receiver's mobile, typed in at the desk", or "Admin code made by {admin} (reason: …), typed in at the desk". **Handed by**: who signed off at the desk, shown as the boards show people (user ID or the name before the @, never the full email). **Order after**: see open question 3.
   - **Boxes in this part**: each box's code, what is in it ("T-shirt M × 110", "BIB 61001–61320 (320)") and the zone it was in.
   - **Shorts on this order**: see open question 2.

**Moves from**: the handover pills and `HandoverPhotoButton` in `CorporateHandoverControls`. The rest is new.

## 5. Data: no migration

Proposal 4, confirmed: everything is in the database already. 0001–0057 and their tests stay frozen.

| Tab | Reads |
|---|---|
| Badges | `kit_poc_summary` (groups), `kit_orders` corporate (orders), `kit_handovers` with an order (parts): counts only |
| Overview | `kit_poc_summary`, `kit_channel_counts`; `loadCorpOrders` (lines, tasks and why one waits, boxes, zones, shorts, late, Pack first); receivers per company (`kit_group_receivers`); SUPERHERO corporate runners (`registrations`, BIB SUPERHERO, paid, corporate); runners per order (`kit_order_runners`); for each corporate company with no order, `kit_corp_order_preview` (its no-BIB and no-size counts) |
| Companies | `kit_poc_summary`; each company's order (code, status, boxes); receivers (name and last 4 digits only); its parts (`kit_handovers`); for the open company with no order, `kit_corp_order_preview` |
| Orders | `loadCorpOrders` through the corporate API's `orders` action (polled), plus its runner count |
| Handovers | `kit_handovers` with an `order_id` (0048 and later), with `handed_by`, `handed_at`, `receiver_name`, `receiver_mobile` (last 4 only), `verified_by`, `photo_path`; `kit_handover_codes` by `code_id` (who made an override code, and why); `kit_boxes` by `handover_id` with `kit_box_lines` and `kit_zones`; `kit_order_shorts` of the order; the footer from `loadHandoverOrders` |

Notes:

1. Handovers before 0048 (no `order_id`, from the old group flow) are left out, as the Kit page leaves them out today.
2. One new field: `CorpOrder` gets `runners` (its `kit_order_runners` count), for "320 runners" and "runners collected".
3. Each tab loads only its own data, as Expo does. The Overview's previews are one read-only call per company with no order (about 20 at most), run together.
4. Today the Kit page sends every receiver's full mobile to the browser. The new page sends the last 4 digits only (open question 1).

## 6. What leaves the Kit page

The Kit page goes: `/admin/kit` redirects to `/admin/corporate`.

| Today on Kit | Goes to |
|---|---|
| Floor board, Corporate handover buttons | Header: Corporate board, Open handover desk; sidebar |
| Labels, Print pigeonhole labels, Print desk kit stack labels | Nowhere new: they are expo labels, on the Labels page (proposal 3) |
| Corporate runners (paid) figure | Overview |
| Corporate orders card | Orders |
| Corporate SUPERHERO BIBs search card | Goes (proposal 2): Orders' search finds the order, its panel has the field |
| Groups (by POC) table | Companies |
| Receivers and Override code pop-ups | Companies, in the company panel (proposal 1) |
| Handover pills and Photo buttons | Companies (parts list) and Handovers |

The expo API's `corp-hero-orders` action goes with the search card: nothing else sends it. `corp-heroes` stays.

## 7. Links and words that change

1. **Corporate board** (proposal 5): **Pack first order** (board header) opens `/admin/corporate?tab=orders&status=picking`; **Make top-up** (Needs attention) opens `/admin/corporate?tab=orders&order={code}`, that order's panel. Today they go to `/admin/kit#corporate-orders` and `/admin/kit#order-{code}`.
2. **Labels page**: its "Back to kit" link goes (the sidebar has Floor board above Labels; `/admin/kit` would now land on Corporate).
3. **Handover desk** (`ReceiverCheck`): "ask an admin to add one on the Kit page" becomes "on Corporate → Companies".
4. **Expo Overview**, By race category: "corporate runners are on Kit" becomes "corporate runners are on Corporate".
5. A short's source reads **Handover desk** or **Corporate page** (was "Desk" or "Kit page"); the stored `source` stays `desk` / `admin`.
6. Code comments that say "the Kit page" in `corporate.ts`, `corporate-shared.ts`, `corporate-handover.ts`, `CorpBoard.tsx`, `ShortForm.tsx` and the corporate API say "the Corporate page".

## 8. Confirmed (10 Dec)

The user approved the mockup and these five proposals:

1. **Receivers** and **Override code** move out of their pop-ups into the company panel on Companies: same actions, same rules.
2. The **Corporate SUPERHERO BIBs** search card goes: Orders' search finds the order, and its SUPERHERO BIBs field is in the order panel.
3. The Kit page's **label buttons** (pigeonhole labels, desk kit stack labels) don't come to Corporate: they are expo labels, on the Labels page.
4. **No migration**: `kit_handovers` already stores who handed over, when, the check and the photo.
5. The Corporate board's **Pack first order** and **Make top-up** open Corporate → Orders on that order.

## 9. Open questions (answered 11 Dec: all as recommended)

Each has my recommendation; the mockup is followed wherever it already answers.

1. **Receivers' mobiles: full or last 4?** The Kit page's Receivers pop-up shows the full mobile; the mockup shows "mobile ending 3021". My recommendation: last 4, as the mockup. The full number is typed once when the receiver is added, and the desk already sees only the last 4. The browser then never holds the full numbers. To fix a wrong number, Remove and Add again. The alternative is the full number in the panel, as today.
2. **"Reported at this handover" on a part.** The mockup lists the short the rep reported at that handover. A short is stored with its order and time, not with a part, so which part it belongs to would be a guess. My recommendation: the section becomes **Shorts on this order**: every short of the order with where and when it came from and its state, and **Open in Orders**. No guessing, no migration. The alternative is to show the order's handover-desk shorts reported between this part and the next one, by time.
3. **"Order after" on a part.** We know which boxes went out in each part, not how the order looked at that moment. My recommendation: the last part says "Handed over: N runners marked collected"; any other part says "N of N boxes handed over by this part" (boxes in this and earlier parts, out of the order's boxes now), and the newest part of an order still open adds what waits now ("4 boxes still in Z-04: Bag, Bottle ×2, Bib clip set").
4. **Live updates.** My recommendation: Orders polls every 5 seconds as the card does today (with the chime for a new short). Overview, Companies and Handovers load when opened, show "Updated 13:40", and refresh after any change made on them; no polling. The Corporate board stays the live screen.
5. **The Create order preview.** The mockup shows it in the panel at once. My recommendation: yes, it loads when a corporate company with no order is opened (one read-only call); Create order stays the only write, with no extra confirm, as today.
6. **Companies: page size.** The mockup shows 10 rows. My recommendation: 50 a page with Previous / Next, as Expo's Orders, so most events fit on one page.
7. **The sidebar on the TV page.** My recommendation: `/admin/kit/tv` lights Expo (section 2.5). Without it no item lights on the TV page once Kit is gone.

## 10. What stays the same

- The handover desk, picker, floor boards, TV, labels, desk screens and the volunteers' app; every database function; every API action except `corp-hero-orders`.
- Every corporate action and its rules: set channel, preview and create order, receivers, override code, Pack first, SUPERHERO BIBs, report short, top-up, close short, the handover photo link.
- Privacy: no runner names or mobiles anywhere on the page. Receivers (company reps) by name and last 4 digits. Handover photos for admins only, through short-lived links.
- No `window.confirm`: Remove receiver keeps its inline confirm; Close short keeps its reason. Codes are never monospace (today's `font-mono` on order codes, BIB runs, mobiles and the override code goes).

## 11. Code shape

- New route `src/app/(app)/admin/(protected)/corporate/page.tsx` (server): reads `tab` and that tab's params, loads only that tab's data, renders the frame and one tab component (`OverviewTab`, `CompaniesTab`, `OrdersTab`, `HandoversTab`), as `expo/page.tsx` does. `corporate/tabs.ts` for the tab and param parsing and hrefs. Loaders in a new `src/lib/corporate-page.ts`.
- Moved into `corporate/`: `ChannelToggle`, `CreateOrderButton` (as the panel's preview), the receivers and override code (inline, no `Modal`), `PackFirst`, `Bar`, `OrderShorts`, `HeroesControl`. `HandoverPhotoButton` moves to `corporate/HandoverPhoto.tsx`; `expo/support/SupportRunnerCard.tsx` imports it from there. `ShortForm` stays in `kit/handover/` (the desk uses it too).
- Deleted: `kit/KitControls.tsx`, `kit/ReceiverControls.tsx`, `kit/CorporateOrders.tsx`, `kit/CorpHeroes.tsx`, `kit/CorpHeroesCard.tsx`. `kit/page.tsx` becomes the redirect. `loadCorpOrderCodes` and `getKitOverview` go if nothing else uses them (checked: only the Kit page does).
- `loadCorpHandoverInfo` (only the Kit page uses it) is replaced by the Companies loader, which sends `mobileLast4` in place of `mobile` (open question 1).
- `AdminShell` NAV: Corporate with Handover desk above Expo; Floor board with Picker and Labels after Expo; the Kit item goes; the TV exception in `activeKeyFor`.
- `CorpBoard.tsx`: the two links (section 7.1). Expo API: `corp-hero-orders` goes.
- Next 16: read the bundled docs (`node_modules/next/dist/docs/`) for `searchParams` (a Promise) and `redirect` before writing the routes.

## 12. Checks

- `npx tsc --noEmit`, `npx eslint --max-warnings=0` on the changed files, `npx next build --webpack`.
- No migration, so no SQL test.
- Browser on `localhost:3000` (it talks to the production database, so read-only): each tab and its filters, search and pages; a company panel of each kind (expo, corporate with no order and its preview, with an order, handed over); an order panel (open and handed over); a part panel with its photo; the `/admin/kit` redirect; the Corporate board's two links; the sidebar on every `/admin/kit/*` page; the phone width. Anything that writes (channel, Create order, receivers, override code, Pack first, SUPERHERO BIBs, shorts, top-up) only with the user's yes, with a cleanup SQL for what it leaves.
