# Dashboard charts and Race categories Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Three equal 440 px chart cards on the Dashboard (By category donut capped at 8 slices, a new By status chart, By group POC top 10 + Others), T-shirt sizes below them, and the Registration form card rebuilt as a grouped **Race categories** table that is also a new Configuration tab.

**Architecture:** The dashboard server page loads one more thing (status counts) and swaps its category loader for one that also returns the hidden Other category. Chart cards are client components in `dashboard-panels.tsx` around a local `ChartCard` frame with a fixed height and a scrolling body. `RaceCategoriesCard` (renamed from `RegistrationFormCard`) is one client component used on both pages. It saves through the existing `POST /api/admin/categories` and calls `router.refresh()`. No migration.

**Tech Stack:** Next.js 16 App Router (`searchParams` is a Promise), React client components, Tailwind v4, Dock design system (`@/components/ds`), Supabase service client.

**Spec:** `docs/dashboard-charts-design.md` (9 Dec 2026). Mockup: https://claude.ai/artifact/RB2HiKTHs1jG8wUKJkpri8

**Testing note:** no JS test runner in this repo. Each task: `npx tsc --noEmit` and targeted `npx eslint`. At the end: `npx next build --webpack` and read-only browser checks on `http://localhost:3000` (production database: never press a **Yes** in the confirm row).

**Commits:** one commit at the end, only after the user's yes. Never stage `.env.local`, `.taste-skill/`, `shots/`, `.playwright-mcp/`.

---

## File map

Paths are relative to `src/app/(app)/admin/(protected)/` unless they start with `src/` or `docs/`.

| File | Ending | What |
|---|---|---|
| `src/lib/admin-data.ts` | CRLF | `PAYMENT_STATUSES`, `getStatusCounts`; `getDashboardStats` returns `statusCounts`, `otherPaidCount` |
| `src/lib/catalog.ts` | CRLF | `getRaceCategories` (active + hidden) |
| `src/components/ds/DonutChart.tsx` | CRLF | `maxSlots`, `diameter`; folded slice "Others" |
| `src/components/ds/BarChart.tsx` | CRLF | `BarDatum.onClick` → button row |
| `src/app/api/admin/categories/route.ts` | LF | Refuse a switch on a hidden category that is not the child one |
| `RegistrationFormCard.tsx` → `RaceCategoriesCard.tsx` | LF | `git mv`, then rewritten as the grouped table |
| `dashboard-tables.tsx` | CRLF | `CategoryTable` gets Share; new `StatusTable`, `registrationsStatusHref` |
| `dashboard-panels.tsx` | CRLF | `ChartCard`; `CategoryPanel`, new `StatusPanel`, `PocPanel` top 10 + Others |
| `page.tsx` | CRLF | New order and grid; `getRaceCategories` |
| `assets/page.tsx` | CRLF | Tab **Race categories** after Race Assets |

Keep each file's line endings: use Edit, or Python with `newline=''` and `PYTHONUTF8=1`.

---

### Task 1: Status counts

**Files:** Modify `src/lib/admin-data.ts` (around `getDashboardStats`, line 139)

- [x] **Step 1:** Above `getDashboardStats` add:

```ts
/** The five payment statuses, in the Dashboard's By status order. */
export const PAYMENT_STATUSES = ["paid", "pending", "failed", "refunded", "cancelled"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/**
 * Registrations of this event per payment status: the same rows the registrations list shows for
 * `?status=`, so a By status bar and the list it opens agree. `otherPaid` = paid Other Registrations
 * (₹0, payment_method 'other'), which the Paid Registrations KPI leaves out. A failed count logs and is 0.
 */
async function getStatusCounts(eventId: string) {
  const supabase = createServiceClient();
  const count = async (label: string, status: PaymentStatus, method?: string) => {
    let q = supabase
      .from("registrations")
      .select("id", { count: "exact", head: true })
      .eq("event_id", eventId)
      .eq("payment_status", status);
    if (method) q = q.eq("payment_method", method);
    const { count: n, error } = await q;
    if (error) console.error(`status count ${label} failed`, error);
    return n ?? 0;
  };
  const [counts, otherPaid] = await Promise.all([
    Promise.all(PAYMENT_STATUSES.map(async (status) => ({ status, count: await count(status, status) }))),
    count("other paid", "paid", "other"),
  ]);
  return { counts, otherPaid };
}
```

- [x] **Step 2:** In `getDashboardStats` add `getStatusCounts(eventId)` to the `Promise.all` and return `statusCounts: status.counts, otherPaidCount: status.otherPaid`.
- [x] **Step 3:** `npx tsc --noEmit` → no errors.

### Task 2: Race categories loader

**Files:** Modify `src/lib/catalog.ts` (after `getBulkImportCategories`, line 78)

- [x] **Step 1:** Add:

```ts
/**
 * The Race categories card (Dashboard and Configuration): every active category plus the hidden ones even when
 * inactive (the Other category, 0038, is inactive), so admins see what is never on the form.
 */
export async function getRaceCategories(eventId: string): Promise<TicketCategory[]> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("ticket_categories")
    .select("*")
    .eq("event_id", eventId)
    .or("is_active.eq.true,hidden_from_picker.eq.true")
    .order("sort_order", { ascending: true });
  if (error) console.error("race categories load failed", error);
  return (data ?? []).map((d) => ({ ...d, group: d.group as TicketCategory["group"] }));
}
```

- [x] **Step 2:** `npx tsc --noEmit`.

### Task 3: Chart components

**Files:** Modify `src/components/ds/DonutChart.tsx`, `src/components/ds/BarChart.tsx`

- [x] **Step 1 (Donut):** Props gain `maxSlots?: number` (default `CHART_CATEGORICAL.length`) and `diameter?: number` (default 180). `fold(data, maxSlots)` clamps slots to `2..CHART_CATEGORICAL.length`, keeps `slots - 1` and folds the rest into `{ label: 'Others', … color: CHART_OTHER }`. The donut wrapper `w-[180px]` becomes `style={{ width: diameter }}`. Header comment: "a part past maxSlots folds into 'Others'".
- [x] **Step 2 (Bar):** `BarDatum` gains `onClick?: () => void` ("A button row when there is no href, e.g. 'show all in the table'. Only from a client component."). In the row render: `href` → Link as today; else `onClick` → `<button type="button" onClick={d.onClick} aria-label={name} className="group flex w-full items-center rounded-4 text-left hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-accent">{row}</button>`; else the plain div. `aria-label` on the `li` only when neither.
- [x] **Step 3:** `npx tsc --noEmit`; `npx eslint src/components/ds/DonutChart.tsx src/components/ds/BarChart.tsx`.

### Task 4: The API holds the "no switch for Other" rule

**Files:** Modify `src/app/api/admin/categories/route.ts`

- [x] **Step 1:** After parsing, before the update:

```ts
  const { data: cat, error: catError } = await supabase
    .from("ticket_categories")
    .select("hidden_from_picker, bib_fixed_label")
    .eq("id", categoryId)
    .maybeSingle();
  if (catError) {
    console.error("category switch: read failed", catError);
    return NextResponse.json({ error: "Couldn't save: try again" }, { status: 500 });
  }
  if (!cat) return NextResponse.json({ error: "Category not found" }, { status: 404 });
  // Hidden categories are never on the form; only the child one has a switch (its Add Child Runner button).
  if (cat.hidden_from_picker && cat.bib_fixed_label !== "SUPERHERO") {
    return NextResponse.json({ error: "This category is never on the registration form" }, { status: 400 });
  }
```

(Move `const supabase = createServiceClient();` above it.) Header comment gains one line about the rule.
- [x] **Step 2:** `npx tsc --noEmit`.

### Task 5: Race categories card

**Files:** `git mv RegistrationFormCard.tsx RaceCategoriesCard.tsx`, then rewrite it (LF).

- [x] **Step 1:** Keep `save()`, the banner, `when()` and the wording of the confirm row exactly as today. Change:
  - Row type: `Pick<TicketCategory, "id" | "name" | "group" | "price_inr" | "sold_count" | "hidden_from_picker" | "bib_fixed_label" | "public_open" | "public_open_changed_by" | "public_open_changed_at">`.
  - `kindOf(c)`: hidden → `"child"` when `bib_fixed_label === "SUPERHERO"`, else `"fixed"`; not hidden → `c.group`.
  - Bands: `[["competitive", "Competitive"], ["non_competitive", "Non-competitive"], [["child", "fixed"], "Not in the form's list"]]`, empty bands skipped.
  - Summary: switchable = not `fixed`; closed = switchable with `public_open === false`. Text: `All ${n} open on the public form` or `${closed} not available · public form only`.
  - Props: `{ categories, configHref }`. `configHref` set → a "Also in Configuration" `Link` (text-link) beside the summary.
  - Card header: title **Race categories** and the line "Not available = “Not available / उपलब्ध नहीं” on the registration form. Bulk import, Other registrations and edits still take it." (replaces today's paragraph).
  - Body: `<div className="overflow-x-auto"><table className="w-full min-w-[720px] border-collapse text-14">`, head cells `text-12 font-medium text-ink-tertiary bg-surface-secondary` (Category, Price right, Sold right, Public form, Last change, empty). One `<tbody>` per band, its first row a band title (`colSpan={6}`, `text-12 font-medium text-ink-tertiary bg-surface-secondary`). Row cells: name (`font-medium`) with the sub line ("Shown as the Add Child Runner button" / "Other Registrations only") in `text-12 text-ink-tertiary`; `₹` price and sold `tabular-nums` right-aligned; `StatusPill` (`fixed` → tone `pending` "Not on the form"; open → `active` "Open"; else `expired` "Not available"); last change text-12 tertiary ("—" when none); the Button (`red` Make not available / `green` Open again) only when not `fixed` and not asking. The confirm row as a second `<tr>` with the existing orange box.
- [x] **Step 2:** `npx tsc --noEmit` (fails on `page.tsx` import until Task 7: fine).

### Task 6: Dashboard tables and panels

**Files:** Modify `dashboard-tables.tsx`, `dashboard-panels.tsx`

- [x] **Step 1 (tables):** `CategoryRow` stays. `CategoryTable({ rows, total })` adds a Share column (`pct(sold, total)`: "0%", "<1%", rounded). Add `registrationsStatusHref(status)` → `/admin/registrations?status=…`, and `StatusTable({ rows, total })` (`rows: { status: PaymentStatus; count: number }[]`): Status (linked, capitalised), Registrations, Share. `pct` exported for the panels.
- [x] **Step 2 (frame):** In `dashboard-panels.tsx`:

```tsx
/** Dashboard chart card: fixed 440 px so the three charts line up; the body scrolls inside. */
function ChartCard(props: { label: string; title: ReactNode; subtitle: string; actions: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section aria-label={props.label} className={`flex h-[440px] min-w-0 flex-col rounded-8 bg-white p-5 shadow-card ${props.className ?? ""}`}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-18 font-semibold text-ink">{props.title}</h2>
          <p className="mt-0.5 text-12 text-ink-tertiary">{props.subtitle}</p>
        </div>
        <div className="shrink-0">{props.actions}</div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{props.children}</div>
    </section>
  );
}
```

- [x] **Step 3 (By category):** sort rows by `sold_count` desc; `total`; `withSales` = sold > 0. Subtitle `${inr(total)} tickets · ${withSales.length} categories` (singular at 1). Pie: `<DonutChart data={withSales…} maxSlots={8} diameter={140} …/>`. Table: `<CategoryTable rows={sorted} total={total} />`.
- [x] **Step 4 (By status, new `StatusPanel({ counts, otherPaid })`):** colours `paid #079455`, `pending CHART_COLORS.orange`, `failed #D92D20`, refunded/cancelled `CHART_OTHER`. Bars: label capitalised, `href` from `registrationsStatusHref`, caption = share, plus for paid when `otherPaid > 0`: ` · incl. ${inr(otherPaid)} Other registrations (₹0)`. Subtitle `${inr(total)} registrations, paid or not`. Under the bars, when pending + failed > 0: `rounded-8 bg-tint-orange px-3 py-2.5` box with "X started but haven't paid" (text-14 font-medium), "P pending, F failed. Open them to follow up, or mark one paid when the money came another way." (text-12 text-ink-secondary), and a `Link` "Open pending registrations" (text-12 text-link). Table view: `StatusTable`.
- [x] **Step 5 (By group POC):** sort by amount desc. `top = sorted.length <= 11 ? sorted : sorted.slice(0, 10)`; `rest = sorted.slice(top.length)`. Data = top as today, plus when `rest.length > 0` `{ label: "Others", value: sum, display: formatInrSigned(sum), caption: `${rest.length} more POCs`, color: CHART_OTHER, onClick: () => setView("table") }`. Subtitle `${formatInrSigned(totalAmount)} · ${n} POCs`. Table: `<PocTable rows={sorted} />` and under it `<p className="mt-2 text-12 text-ink-tertiary">All {n} POCs, largest first.</p>`. Keep the InfoHint in the title.
- [x] **Step 6:** Both `CategoryPanel` and `PocPanel` take `className` (for the grid spans). `npx tsc --noEmit`.

### Task 7: Dashboard page

**Files:** Modify `page.tsx`

- [x] **Step 1:** Imports: `getRaceCategories` replaces `getBulkImportCategories`; `RaceCategoriesCard` replaces `RegistrationFormCard`; `StatusPanel` added. The loader comment becomes "Active categories plus the hidden ones (child and Other) for the Race categories card."
- [x] **Step 2:** Body under the KPIs:

```tsx
      <div className="flex flex-col gap-4">
        {/* One height for all three charts. xl: three across; lg: two across with POC on its own row; below: stacked. */}
        <div className={`grid grid-cols-1 gap-4 lg:grid-cols-2 ${hasPoc ? "xl:grid-cols-3" : ""}`}>
          <CategoryPanel rows={stats.categories} />
          <StatusPanel counts={stats.statusCounts} otherPaid={stats.otherPaidCount} />
          {hasPoc && <PocPanel rows={stats.pocTotals} className="lg:col-span-2 xl:col-span-1" />}
        </div>
        <TshirtSummary counts={stats.tshirtCounts} />
        <RaceCategoriesCard categories={categories} configHref="/admin/assets?tab=race-categories" />
      </div>
```

`const hasPoc = stats.pocTotals.length > 0;`. With no POC rows the grid stays at two across, so the two cards share the row.
- [x] **Step 3:** `npx tsc --noEmit`; `npx eslint` on the touched files.

### Task 8: Configuration tab

**Files:** Modify `assets/page.tsx`

- [x] **Step 1:** `TABS` gets `{ id: "race-categories", label: "Race categories" }` second; `TAB_ICONS["race-categories"] = "list"`. The ternary becomes a lookup: `race-assets` → `<RaceAssetsTab />`, `race-categories` → `<RaceCategoriesTab />`, `wa-group`, `volunteers`.
- [x] **Step 2:** Add:

```tsx
async function RaceCategoriesTab() {
  const { event } = await getAdminEvent();
  if (!event) return <EmptyState title="No active event found." />;
  const categories = await getRaceCategories(event.id);
  return (
    <div>
      <p className="max-w-2xl text-14 text-ink-tertiary">
        Open or close each race category on the public registration form. The same card is on the Dashboard; a
        change in either place shows in both.
      </p>
      <div className="mt-5">
        <RaceCategoriesCard categories={categories} />
      </div>
    </div>
  );
}
```

- [x] **Step 3:** `npx tsc --noEmit`; `npx eslint` on the file.

### Task 9: Whole checks

- [x] **Step 1:** `npx tsc --noEmit`, `npx eslint` on every touched file, `npx next build --webpack`: all clean.
- [x] **Step 2:** `grep -rn "RegistrationFormCard\|getBulkImportCategories" src`: no stale import of the card; `getBulkImportCategories` stays only where bulk import uses it.
- [x] **Step 3 (browser, read only, `http://localhost:3000/admin`):** at 1440 px: three cards the same height side by side; donut ≤ 8 slices, Others grey if folded, no 0-sale slice; status bars in order with links, `?status=pending` opens the filtered list and its count matches the bar; Paid bar − Other caption = Paid Registrations KPI; POC chart 10 + Others (or ≤ 11 bars), Others switches to Table, table scrolls inside the card; T-shirts below; Race categories last, three bands, Other row grey with no button, child row has its sub line and button. Open a confirm row and press **Keep it open** only. At 1100 px: two + POC full row. At 390 px: stacked, no page-wide horizontal scroll (the categories table scrolls inside itself).
- [x] **Step 4:** `/admin/assets?tab=race-categories`: tab second and active, the card without "Also in Configuration". Other tabs still open.
- [x] **Step 5:** Report; ask the user before committing. Commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
