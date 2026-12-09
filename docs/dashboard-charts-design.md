# Dashboard charts and Race categories: design

Status: agreed design, 9 Dec 2026. Not built yet.
Mockup (Dock design system, sample numbers; questions answered 9 Dec): https://claude.ai/artifact/RB2HiKTHs1jG8wUKJkpri8 (artboards Main = Dashboard, Config = Configuration).

## 1. Why

The Dashboard is long and uneven. The By Group POC list runs to every POC, so its card is much taller than By Category. Nothing shows how many registrations are stuck at pending or failed. The "Registration form" card sits at the top of the page although it is used least, and it calls the hidden Other category an "Add Child Runner button". The user also wants category open and close under Configuration.

No migration. No change to prices, tax or who can switch a category.

## 2. Dashboard, top to bottom

1. Page header and the four KPI cards: unchanged.
2. **Three chart cards side by side** from `xl` (1280 px; at 1024 px three cards beside the sidebar are too narrow). From `lg` to `xl`: two per row with By group POC across the full row below; under `lg`: stacked. Every card is **440 px high**, and its body scrolls inside the card when the content is longer. Each card keeps its Chart | Table (or Pie | Table) switch.
3. **T-Shirt Sizes**: unchanged, now below the charts.
4. **Race categories** (was Registration form), last on the page (section 5).

### 2.1 By category (Pie | Table, opens on Pie)

- Subtitle: "N tickets · M categories" (M = categories that have sales).
- The donut (140 px across, so it fits the 440 px card) shows categories by tickets sold, **largest first**. Categories with 0 sold are left out of the donut.
- **At most 8 slices**: past 8 categories with sales, the top 7 stay and the rest join one grey **Others** slice (`CHART_OTHER`). The legend names every slice with its count and share.
- Table: every category, sold and share, largest first (0-sale categories included).
- Same numbers as today (`ticket_categories.sold_count`).

### 2.2 By status (new; Chart | Table, opens on Chart)

- Subtitle: "N registrations, paid or not".
- One bar per payment status, always in this order and all five shown even at 0: **Paid** (green `#079455`), **Pending** (orange `#EF6820`), **Failed** (red `#D92D20`), **Refunded** and **Cancelled** (grey). Value and share beside each bar. Bars scale to the largest.
- Each row links to the registrations list with that status: `/admin/registrations?status=paid|pending|failed|refunded|cancelled`.
- Under the bars, only when pending + failed > 0, an orange note: **"X started but haven't paid"**, "P pending, F failed. Open them to follow up, or mark one paid when the money came another way.", and a link **Open pending registrations** (`?status=pending`).
- Table: status (linked), registrations, share.
- Counts are every registration of this event by `payment_status`, the same rows the registrations list shows for that filter, so a bar and the list it opens agree. The Paid bar therefore includes Other Registrations (saved paid at ₹0, payment method `other`), which the Paid Registrations KPI leaves out. When there are any, the Paid bar's caption says so: "incl. N Other registrations (₹0)". Paid bar minus N = the KPI.

### 2.3 By group POC (Chart | Table, opens on Chart)

- Subtitle: "₹total · N POCs".
- Chart: the **top 10 POCs by amount**, orange, each linking to that POC's registrations (as today). With exactly 11 POCs all 11 show (an Others bar of one POC says nothing). With 12 or more, one grey **Others** bar follows: label "Others", caption "K more POCs", value the sum of the rest. It is scaled together with the other bars (so it can be the longest). Clicking it switches the card to the Table view.
- A POC with a net refund keeps today's "net refund" caption.
- Table: **all** POCs, largest first, scrolling inside the card, with a line under it: "All N POCs, largest first."
- With no POC rows the card is not shown, and the other two charts share the row.

## 3. Status counts

`getDashboardStats` adds `statusCounts: { status, count }[]` for the five statuses and `otherPaidCount` (paid with payment method `other`). Six `count: "exact", head: true` queries on `registrations` filtered by `event_id`, run together. A failed query logs and counts 0, like the other dashboard loaders.

## 4. Chart components

- `DonutChart` gets an optional `maxSlots` (default 8, today's palette length) and `diameter` (default 180 px, today's size), and labels the folded slice **"Others"** (was "Other"). The caller sorts and drops zero rows. `BreakdownCard` on Collections does not use the donut, so nothing else changes.
- `BarChart` is unchanged. The POC panel builds the top 10 + Others list itself, and the Others row uses a `href`-less row with a click handler. `BarDatum` gets an optional `onClick` for that, rendered as a button row (keyboard reachable, same hover as a link row).

## 5. Race categories card

Replaces "Registration form". Same rule as 0052: switching a category off makes it "Not available / उपलब्ध नहीं" on the public registration form only. Bulk import, Other registrations and edits still take it. Same API (`POST /api/admin/categories`), same inline confirm (no browser dialog), same banner after saving.

- Header: **Race categories**, with the line "Not available = 'Not available / उपलब्ध नहीं' on the registration form. Bulk import, Other registrations and edits still take it." Right side: "All N open on the public form" or "K not available · public form only". On the Dashboard it also links **Also in Configuration**.
- A table, grouped in three bands:
  1. **Competitive**: shown categories in the competitive group.
  2. **Non-competitive**: shown categories in the non-competitive group.
  3. **Not in the form's list**: hidden categories. The child category (`bib_fixed_label = 'SUPERHERO'`) shows "Shown as the Add Child Runner button" under its name and keeps its switch. Any other hidden category (Other) shows "Other Registrations only", the grey pill **Not on the form** and **no switch**.
- Columns: Category, Price (₹, read only), Sold, Public form (pill: Open green / Not available red / Not on the form grey), Last change ("Made not available by <user ID> · 9 Dec, 4:12 pm", as today, or "—"), and the action button (Make not available / Open again).
- Confirm row under the category, as today: "Make X not available on the registration form? …" with **Yes, make not available** / **Keep it open** (or **Yes, open it** / **Keep it closed**).
- Which categories: this event's active categories plus the hidden Other category even when it is inactive, so admins can see it is not on the form. Order: `sort_order` within each band.
- The API refuses a switch on a hidden category that is not the child category (400 "This category is never on the registration form"), so the rule holds even without the screen.
- An empty band is not shown.

## 6. Configuration tab

- New tab **Race categories** after Race Assets: `/admin/assets?tab=race-categories`, icon `list`.
- One line under the tabs: "Open or close each race category on the public registration form. The same card is on the Dashboard; a change in either place shows in both."
- Then the same Race categories card, without the "Also in Configuration" link.

## 7. Not changing

KPI cards, T-shirt sizes, the Collections page, the registration form itself, prices, tax, the 0052 switch rule.
