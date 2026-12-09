# Inventory page (was Stock & desks): design

Status: agreed design, 9 Dec 2026. Not built yet.
Mockup (approved 9 Dec, Dock design system, sample numbers only): https://claude.ai/artifact/RHKNzqKnwjNmu37V3gpAXs
Background: `docs/inventory-and-corporate-orders-design.md` (the stock flow), `docs/stock-for-17-dec-plan.md` (Retail, inbound list, kit builds).

## 1. Why

Stock & desks today is one long scroll of ten cards under Kit (`/admin/kit/stock`). One-time setup (items, codes, locations, zones, desks) sits next to what is watched on the day (counts, Retail need, stock boxes), and every card shows its form all the time. Inbound itself is only on the volunteers' app (`/v?as=inbound`), so an admin at the laptop leaves the page to make or put away a box.

The page becomes its own page, renamed **Inventory**, with five tabs. Inbound runs inside it. The forms hide behind Edit, Change and Add buttons, like the Volunteers page.

Nothing about how stock works changes: the same actions, the same database rules, no migration. Two things move between screens: the Correct step leaves the volunteers' app (section 5), and volunteers get a Reprint a label step in its place.

## 2. Where it lives

1. New page **Inventory** at `/admin/inventory`, admins only (as today). The user renamed it from Stock & desks on 9 Dec.
2. Sidebar: its own top-level item **Inventory** between Registrations and Kit, not indented.
3. `/admin/kit/stock` redirects to `/admin/inventory`, keeping `?tab=`. The Stock & desks button comes off the Kit page.
4. The tab is in the URL: `/admin/inventory?tab=overview|inbound|desks|storage|items`. No tab or an unknown one shows Overview. Within Storage, `&list=locations|zones|folders` (default locations).
5. Words on other screens that say "Kit → Stock & desks" become "Inventory" (desk, floor board, corporate board, labels page).

## 3. Page frame

- Header: title **Inventory**, the event name, and on the right the **print station** picker with its jobs count (the existing `PrintPicker`, compact). Every tab that prints uses this station. It is the same per-browser setting as today (`tgcg-print-station`), so the inbound screen and the header always agree.
- Then the five tabs (Dock `Tabs`, underline): **Overview · Inbound · Desks · Storage · Items & codes**.
- Before migration 0046 or 0050 the tab that needs them shows the existing "Run migration … first" empty state.

## 4. The tabs

### 4.1 Overview

1. Four figures (Dock `KpiCard`, bordered). Each one opens its tab when clicked:
   - **Kits made for Retail**: kits made, "of N needed", short by or met (Retail board, kit row).
   - **Desk and floor boxes low**: "X of Y" boxes below their alert level, with their codes (TS-…, BAG-…, KID-…).
   - **Not put away**: stock boxes made but not put away plus BIB folders without a location, e.g. "6 stock boxes · 2 BIB folders".
   - **Codes to learn**: T-shirt sizes with no code, plus the SUPERHERO BIB code when the event has child runners (any KID- stack) and it isn't learned. 0 shows "All learned".
2. **Retail need for the expo**: today's Retail table (item, expo runners, need, Retail, Corporate, state), unchanged. Spare % shows as text with a **Change spare %** button that opens the field and Save in the card header. The "no T-shirt size yet" line and the pointer to Correct stay under the table.
3. **Stock boxes in store**: today's stock summary (item, boxes, items, not put away in orange), with **Open Inbound** (goes to the Inbound tab) and the link to the labels of the boxes not put away.

### 4.2 Inbound

The volunteers' inbound screen (`InboundStation`), mounted in the page in its admin form:

1. Steps (segmented): **Create · Put away · Correct · Make kits**. The Stock step is left out (Overview has it). Its own print station picker is left out (the header has it).
2. Laid out for a laptop: from `lg` up, Create shows the form on the left and **Made just now** (the boxes just made, Retail or Corporate, Reprint) on the right; Put away shows the scan on the left and **Done here** on the right; Make kits shows the build on the left and **Open kit builds** on the right. Below `lg` it stacks as on the phone.
3. Create keeps both ways: **Type** and **Packing list** (CSV or Excel, dry run, then make all).
4. **Correct** (admins only, section 5): scan a stock box, Save count with a reason, **Move to Retail / Move to Corporate** for an unopened box in store, Reprint label.
5. Every action is the one `/v` uses today: same API actions, same answers and banners, same 30 s refresh.

### 4.3 Desks

Left (8 of 12 columns), three groups of tiles, four to a row:

1. **T-shirt size boxes** (TS-XS … TS-XXXL, shared on the floor), **Kit bags at desks** (BAG-A …), **SUPERHERO BIBs at desks** (KID-A …). The SUPERHERO group is left out when the event has no KID stacks.
2. Each tile: code and desk or size, the count large, "of {box size}", a fill bar, and "Low: restock called" (orange tile) or "OK, low below N".
3. **Recount** on a tile turns it into the count field with Cancel and Set (the existing `stock-set` action). Only after a recount, as today.

Right (4 of 12):

4. **Desks**: the current desks as letters (A B C), one line on what each desk gets (small and large pigeonholes, BAG-, KID-). **Change desks** opens the desks and small-per-desk fields, the example line, the orange warning that other pigeonholes are retired, and Cancel / **Set up desks** (the existing `setup-desks` action; no second confirm, the warning is the confirm, as `InlineConfirm` today). Under it, three label buttons: Pigeonholes, Bag boxes, SUPERHERO stacks (to the Labels page as today).
5. **Box sizes and alert**: a small table (T-shirt size box, bag box per desk, SUPERHERO stack: holds, low below) and "Alert when a box is below 30%". **Edit** turns the numbers into fields with Cancel / Save. One Save sends `stock-settings` and, when the SUPERHERO number changed, `hero-stack`.

### 4.4 Storage

A segmented switch: **Locations · Zones · BIB folders**, with counts. One card per list:

1. Header: title, one line of help, and **Print N labels** (to the print station), **A4 sheet**, **A6 labels**, and the list's add button.
2. The add button opens a panel above the table, with Cancel:
   - Locations: **+ Add locations**: new locations, one per line (`locations-add`).
   - Zones: **+ Add zones**: how many and size, large, medium or small (`zones-add`).
   - BIB folders: the button reads **Numbers per folder: 100** and opens that one field (`folder-size`).
3. Table, one row each, with a **Print** button per row:
   - Locations: code, name, what it holds (boxes, folders).
   - Zones: code, size, the order holding it (if any), Free or In use.
   - BIB folders: code, number range and category, expo and corporate runners, location or **Not put away** (orange). Long lists scroll inside the card.

### 4.5 Items & codes

1. **Items** (7 of 12): a table of the seven items: name, lot sizes, counted by ("Scanned", "Counted", or "Weighed · 85 g ± 2%"). **Edit** on a row opens lot sizes, Weigh, unit weight and tolerance under it with Cancel / Save (`item-save`). T-shirt, BIB and SUPERHERO BIB can't be weighed, as today.
2. **Item codes** (5 of 12): a tile per T-shirt size and one for the SUPERHERO BIB, showing the learned code or **Not learned** (orange). Clicking a tile picks it; the scan field under the tiles reads "Scan a size M shirt" or "Scan a SUPERHERO BIB" (`tshirt-learn`, `hero-learn`). A new scan replaces a learned code.

## 5. Correct is admin-only; volunteers get Reprint a label

1. The Correct step (Save count, Move to Retail / Corporate, Reprint label) shows only on the admin page's Inbound tab. On `/v` it is gone for everyone, admins previewing `/v` included.
2. The server refuses `stock-correct` from an inbound volunteer ("Not allowed for your role"): it joins the admin-only actions. `stock-retail` is admin-only already.
3. On `/v`, Inbound is **Create · Put away · Make kits · Stock**. Put away gets a small **Reprint a label** under the scan: scan a stock box or BIB folder, then print its label at the phone's print station (`stock-lookup`, then `print-send` with the box or folder kind; both allowed for inbound today). It changes no stock.
4. The inbound role's one-line description in the volunteers' app drops "and correct a count".

## 6. What stays the same

- Every API action, database function, rule and message. No migration; 0001–0054 untouched.
- The Labels page, the volunteers' Inbound Create, Put away, Make kits and Stock steps, and every kit station.
- Privacy: no runner names or mobiles on this page (codes, items and counts only), as today.
- No `window.confirm`; destructive steps keep an inline confirm.

## 7. Code shape

- New route `src/app/(app)/admin/(protected)/inventory/page.tsx` (server): reads `tab` (and `list`), loads only that tab's data, renders the frame and one tab component. The current `kit/stock/InventoryAdmin.tsx` and `StockAdmin.tsx` are split into per-tab client components under `inventory/` (Overview, Desks, Storage, Items & codes); the cards' logic moves, it is not rewritten.
- `kit/stock/page.tsx` becomes a redirect.
- `InboundStation` gets one prop for where it runs (`"volunteer"` or `"admin"`) that picks its steps, hides its own print picker on the admin page, and turns on the two-column layout.
- `AdminShell` NAV gets the new item; the Kit page loses its button.
- Next 16: read the bundled docs (`node_modules/next/dist/docs/`) for `searchParams` and `redirect` before writing the route.

## 8. Checks

- `npx tsc --noEmit`, `npx eslint --max-warnings=0` on the changed files, `npx next build --webpack`.
- Browser on `localhost:3000` (it talks to the production database): open each tab and sub-switch, open and cancel every Edit, Change and Add panel without saving, check `/admin/kit/stock` redirects, the sidebar, and the phone width. Any check that would write to the database (Set, Save, Add, Make, Put away) only with the user's yes, and with a cleanup SQL for anything it creates.
- `/v?as=inbound` as an inbound volunteer: no Correct step, Reprint a label works; a `stock-correct` call from that login gets 403.
