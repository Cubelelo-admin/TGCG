# Corporate page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The corporate flow leaves Kit for its own admin page, **Corporate** (`/admin/corporate`), with four tabs in the URL (Overview, Companies, Orders, Handovers). The Kit page goes (`/admin/kit` redirects to Corporate). In the sidebar Corporate (with Handover desk) sits above Expo, and Floor board (with Picker and Labels) takes the Kit item's place. No migration.

**Architecture:** One server page reads `?tab=` and that tab's params, loads only that tab's data from a new `src/lib/corporate-page.ts`, and renders one tab component, as `expo/page.tsx` does. Overview, Companies and Handovers are server-rendered, with client panels for what writes (the company panel, the handover photo). Orders is a client board that polls the corporate API's `orders` action every 5 s, as today's Corporate orders card does, and filters on the client. Every write uses an action that exists today (kit API, corporate API, expo API's `corp-heroes`); the components that send them move out of `kit/` into `corporate/`.

**Tech Stack:** Next.js 16 App Router (`searchParams` is a Promise; `redirect` from `next/navigation`), React client components, Tailwind v4, Dock design system (`@/components/ds`), Supabase service-role reads.

**Spec:** `docs/corporate-page-design.md` (approved 11 Dec 2026, every recommended answer, plus Corporate above Expo in the sidebar). Mockup (read only, never publish): artifact slug `2e50b381-ad53-4c3c-af22-ec265f2ef80c` (boards `project/Main.dc.html`, `Companies.dc.html`, `Orders.dc.html`, `Handovers.dc.html`).

**Testing note:** no JS test runner (the user does not want one) and no SQL (no migration). Per task: `npx tsc --noEmit` and `npx eslint --max-warnings=0 <files>`. Then `npx next build --webpack`, then read-only browser checks on `http://localhost:3000` (the **production** database: no channel switch, Create order, receiver, override code, Pack first, SUPERHERO save, short, top-up or close without the user's yes).

**Commits:** one commit at the end (Task 13), only after the user's yes. Never stage `.env.local`, `.taste-skill/`, `shots/` or `.playwright-mcp/`. Leave `AGENTS.md` and `CLAUDE.md` out. `docs/expo-page-plan.md` shows as modified with an empty diff (line endings): leave it out.

All paths under `src/app/(app)/admin/(protected)/` are written short: `corporate/page.tsx` means `src/app/(app)/admin/(protected)/corporate/page.tsx`.

---

## Ground rules (read first)

- Windows; Git Bash and PowerShell. `core.autocrlf` is true. Every file this plan touches is LF: keep it LF (edit with the Edit tool, or Python with `newline=''` and `PYTHONUTF8=1`). Check with `git ls-files --eol <file>` once added.
- Migrations 0001–0057 and their tests are frozen. This plan adds none.
- Never use the Supabase MCP. Any SQL for production (cleanup after a browser check that wrote) is a file for the user to run by hand, with no temp tables.
- Next.js 16: before writing a route or page, read `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/page.md` (`searchParams` is a Promise) and `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/redirect.md` (`redirect` throws; never inside `try`).
- **Privacy:** no runner names or mobiles anywhere on the page. Receivers (company reps) by name and the last 4 digits of their mobile only: no full mobile leaves the server. Handover photos for admins only, through the existing 10-minute signed link.
- No `window.confirm`: Remove receiver keeps its `InlineConfirm`; Close short keeps its reason. Codes are never monospace: drop every `font-mono` in the code this plan moves. Never change prices or tax.
- Dev server: `http://localhost:3000`, never `127.0.0.1` (it won't hydrate).
- Other people push to `main`: `git fetch` before the push (Task 13).

## Choices this plan makes

Each one is a detail the spec leaves open. Approving the plan approves these.

| | Choice | Why |
|---|---|---|
| A | **A company's order** is its newest corporate order that is not cancelled. A company whose only orders are cancelled has **No order**. The Orders tab still lists cancelled orders. | `kit_corp_order_create` allows a new order after a cancel; the Kit page's `loadCorpOrderCodes` simply kept the last row it read. |
| B | **Least ready first** (Overview's By company, Companies): blocked (Overview only, where the previews are loaded) → no order → packing, least packed first → ready → handed over; then expo companies; ties by name. Companies does not load a preview per company, so there a blocked company sorts with No order. | Spec 4.1.4, 4.2.2. One preview call per company on every Companies page view is not worth it: the Overview's check names them. |
| C | **Packed %** of an order = Σ packed ÷ Σ due over its lines (rounded down, capped at 100). Overview's "N% of items packed" = the same over every order not handed over and not cancelled. | Same numbers as the bars. |
| D | **Orders filters on the client**: the server passes the first `orders` answer and the URL's `status`, `q`, `order`; the board polls and filters. The status counts follow the search. Order of rows: Pack first orders in their order, then packing and ready by `createdAt`, then handed over, then cancelled. | One corporate order per company: a few dozen rows. Polling keeps today's 5 s refresh and the new-short chime (spec 4.3.4). |
| E | **Handed by / made by** (Handovers): a picker's name if the email is a picker's, else the volunteer user ID (`volunteerUserId`), else the part before the `@`. Never the full email. | Spec 4.4.3; the boards' rule (`corp-board.ts`), with the name before `@` in place of "Admin" so two admins can be told apart. |
| F | **Part numbers**: an order's parts (`kit_handovers` with that `order_id`) by `handed_at`, numbered from 1. **last** = the newest part of a fulfilled order. | Spec 4.4.2. |
| G | **Order after** (open question 3): last part → `Handed over: {runners} runners marked collected`; otherwise `{n} of {total} boxes handed over by this part` (boxes whose `handover_id` is this part or an earlier one, out of the order's boxes now); the newest part of an order not fulfilled adds ` · {k} boxes still in {zones}: {items}` from the boxes `staged` now (items: each box's first line's item, `×n` when several boxes hold it). | As approved. |
| H | **Shorts on this order** (open question 2) lists `loadCorpShorts([orderId])`, oldest first, with source, time and state, then **Open in Orders**. | As approved. |
| I | **Handovers before 0048** (no `order_id`) are left out of every count and list. | Spec 5 note 1. |
| J | **The handover photo in the panel**: the panel asks `handover-photo-url` when it opens (keyed on the part, so it asks again for another part) and shows the image 200 px tall, `object-cover`; a click opens today's full-size modal. On a refusal: the message in grey in the photo's place. | Spec 4.4.3. The link lasts 10 minutes; opening the part again gets a fresh one. |
| K | **Updated time** on Overview, Companies and Handovers: the server's render time in India, `Updated 13:40`, beside the first card title. Every write in a panel ends with `router.refresh()`. | Open question 4. |
| L | **Companies paging**: 50 a page, Previous / Next, `page=` in the URL; search and the switch start again at page 1 and keep `company=`. | Open question 6. |
| M | **The company in the URL** is its POC name (`company=Pinecrest%20Steel`). An unknown name shows no panel. | POC names are the company key everywhere (`kit_group`). |
| N | **A short's source words**: `desk` → **Handover desk**, `admin` → **Corporate page**, in one map `SHORT_SOURCE` in `corporate-shared.ts`. The stored values don't change. | Spec 7.5. |
| O | **Sidebar order**: Dashboard, Registrations, Inventory, **Corporate** (Handover desk), **Expo** (Desk, Support desk), **Floor board** (Picker, Labels); Configuration below. `/admin/kit/tv` lights Expo. | The user's message of 11 Dec; spec 2.4–2.5. |
| P | **Box contents text** moves from `HandoverStation.tsx` (`itemText`, `lineText`) to `corporate-shared.ts` as `corpItemText` and `boxLineText`; the desk imports them. `boxLines` in `corporate-handover.ts` is exported for the Handovers panel. | One wording for "T-shirt M × 110" and "BIB 61001–61320 (320)" on the desk and the page. |

## File map

| File | What |
|---|---|
| Modify `src/lib/corporate-shared.ts` | `CorpOrder.runners`; `corpItemText`, `boxLineText`, `SHORT_SOURCE`; `CorpHandoverInfo` deleted (Task 10); comments "the Corporate page" |
| Modify `src/lib/corporate.ts` | `loadCorpOrders` fills `runners`; `loadCorpOrderCodes` deleted (Task 10) |
| Modify `src/lib/corporate-handover.ts` | `boxLines` exported; `loadCorpHandoverInfo` deleted (Task 10) |
| Modify `kit/handover/HandoverStation.tsx` | imports `corpItemText`, `boxLineText` |
| Create `src/lib/corporate-page.ts` | Loaders and types: `loadCorporateHeader`, `loadCorpOverview`, `loadCompanies`, `loadHandovers` |
| Create `corporate/tabs.ts` | `TABS`, `SHOWS`, `ORDER_STATUSES`, `CHECKS`, parsers, `corporateHref`, `ORDER_PILL` |
| Create `corporate/page.tsx` | Server: header, tab bar with badges, per-tab loading |
| Create `corporate/ui.tsx` | `Bar`, `ShortsBanner`, `SegmentLinks`, `SearchForm`, `PageLink`, `plural`, `orderStatusText`, `boxesText`, `IST` |
| Create `corporate/OverviewTab.tsx` | Four figures, Packing by item, Ready for day 0, By company |
| Create `corporate/CompaniesTab.tsx` | Server: switch, search, table, paging; mounts `CompanyPanel` |
| Create `corporate/CompanyPanel.tsx` | Client: channel, order or Create order preview, receivers, override code, parts |
| Create `corporate/OrdersTab.tsx` | Client: polled board, switch, search, table; mounts `OrderPanel` |
| Create `corporate/OrderPanel.tsx` | Client: Pack first, items, SUPERHERO BIBs, shorts |
| Create `corporate/HandoversTab.tsx` | Server: switch, search, table, footer; mounts `HandoverPanel` |
| Create `corporate/HandoverPanel.tsx` | Client: photo, receiver, check, handed by, order after, boxes, shorts |
| Create `corporate/HandoverPhoto.tsx` | `HandoverPhotoButton` (moved) and `HandoverPhotoInline` |
| Modify `expo/support/SupportRunnerCard.tsx` | imports `HandoverPhotoButton` from `corporate/HandoverPhoto` |
| Rewrite `kit/page.tsx` | Redirect to `/admin/corporate` |
| Delete `kit/KitControls.tsx`, `kit/ReceiverControls.tsx`, `kit/CorporateOrders.tsx`, `kit/CorpHeroes.tsx`, `kit/CorpHeroesCard.tsx` | Moved into `corporate/` |
| Modify `src/lib/kit.ts` | `getKitOverview` deleted |
| Modify `src/app/api/admin/kit/expo/route.ts` | `corp-hero-orders` gone |
| Modify `AdminShell.tsx` | NAV (choice O); TV lights Expo |
| Modify `kit/floor/CorpBoard.tsx` | Pack first order and Make top-up links |
| Modify `kit/labels/page.tsx` | "Back to kit" gone |
| Modify `kit/handover/ReceiverCheck.tsx` | "on Corporate → Companies" |
| Modify `kit/handover/ShortForm.tsx` | Comment: the Corporate page |
| Modify `expo/OverviewTab.tsx` | "corporate runners are on Corporate" |
| Modify `src/app/api/admin/kit/corporate/route.ts` | Comments: the Corporate page |

---

### Task 1: Shared pieces (types, box text, runners per order)

**Files:**
- Modify: `src/lib/corporate-shared.ts`, `src/lib/corporate.ts:292-438`, `src/lib/corporate-handover.ts:122`, `kit/handover/HandoverStation.tsx:28-40`

- [x] **Step 1: `corporate-shared.ts`**

In `CorpOrder` (after `late`):

```ts
  /** Runners in the order (kit_order_runners): "320 runners", and "runners collected" once it is fulfilled. */
  runners: number;
```

After `CORP_ITEM_ORDER`:

```ts
/** "T-shirt M", "Bottle", "SUPERHERO BIB" (the handover desk's words). */
export const corpItemText = (item: CorpItem, size: string | null) => `${CORP_ITEM_LABEL[item]}${size ? ` ${size}` : ""}`;
```

After `HandoverLine`:

```ts
/** "BIB 61001–61320 (320)", "BIB 61001", "110 × T-shirt M": one line of a box, on the desk and the Corporate page. */
export function boxLineText(l: HandoverLine): string {
  if (l.item === "bib" && l.bibFrom !== null) {
    return l.bibTo !== null && l.bibTo !== l.bibFrom ? `BIB ${l.bibFrom}–${l.bibTo} (${fmt(l.qty)})` : `BIB ${l.bibFrom}`;
  }
  return `${fmt(l.qty)} × ${corpItemText(l.item, l.size)}`;
}
```

After `CorpShort` (choice N):

```ts
/** Where a short was reported, in the screens' words (the stored source stays desk / admin). */
export const SHORT_SOURCE: Record<CorpShort["source"], string> = { desk: "Handover desk", admin: "Corporate page" };
```

Comments: line 3 "the Kit page import it" → "the Corporate page import it"; line 190 section title `the Kit page` → `the Corporate page`; line 249 `admin = the Kit page` → `admin = the Corporate page`.

- [x] **Step 2: `loadCorpOrders` fills `runners`** (`corporate.ts`)

The `runners` rows are already read (line 335). In the returned object, after `late`:

```ts
      runners: runners.filter((r) => r.order_id === o.id).length,
```

Line 286's section comment → `the Corporate page`.

- [x] **Step 3: export `boxLines`** (`corporate-handover.ts`, line 122): `function boxLines(` → `export function boxLines(`.

- [x] **Step 4: the desk uses the shared text** (`HandoverStation.tsx`)

Delete the local `itemText` and `lineText` (lines 30–40); import `corpItemText`, `boxLineText` from `@/lib/corporate-shared`; rename the uses (`itemText(` → `corpItemText(`, `lineText(` → `boxLineText(`). Run `grep -n "itemText\|lineText" "src/app/(app)/admin/(protected)/kit/handover/HandoverStation.tsx"`: only the new names remain.

- [x] **Step 5: Check**

Run: `npx tsc --noEmit`
Expected: one error per place that builds a `CorpOrder` without `runners`, if any besides `loadCorpOrders` (there is none today: expect no output). Then `npx eslint --max-warnings=0 src/lib/corporate-shared.ts src/lib/corporate.ts src/lib/corporate-handover.ts "src/app/(app)/admin/(protected)/kit/handover/HandoverStation.tsx"` → silent.

---

### Task 2: `corporate/tabs.ts`

**Files:**
- Create: `corporate/tabs.ts`

- [x] **Step 1: Write it** (server and client safe)

```ts
import type { StatusTone } from "@/components/ds";
import type { CorpOrder } from "@/lib/corporate-shared";

/**
 * The Corporate page's tabs (docs/corporate-page-design.md, section 2.2): the tab and each tab's params live in the
 * URL. No tab or an unknown one is Overview; no show, status or check is All.
 */
export const TABS = [
  { key: "overview", label: "Overview" },
  { key: "companies", label: "Companies" },
  { key: "orders", label: "Orders" },
  { key: "handovers", label: "Handovers" },
] as const;
export type TabKey = (typeof TABS)[number]["key"];

/** Companies' switch. none = corporate with no order. */
export const SHOWS = [
  { key: "all", label: "All" },
  { key: "corporate", label: "Corporate" },
  { key: "expo", label: "Expo" },
  { key: "none", label: "No order" },
] as const;
export type ShowKey = (typeof SHOWS)[number]["key"];

/** Orders' switch. */
export const ORDER_STATUSES = [
  { key: "all", label: "All" },
  { key: "picking", label: "Packing" },
  { key: "ready", label: "Ready" },
  { key: "fulfilled", label: "Handed over" },
  { key: "cancelled", label: "Cancelled" },
] as const;
export type OrderStatusKey = (typeof ORDER_STATUSES)[number]["key"];

/** Handovers' switch. */
export const CHECKS = [
  { key: "all", label: "All" },
  { key: "otp", label: "OTP" },
  { key: "override", label: "Admin override" },
] as const;
export type CheckKey = (typeof CHECKS)[number]["key"];

/** An order's status pill: the Kit page's tones (picking warning, ready active, handed over pending). */
export const ORDER_PILL: Record<CorpOrder["status"], StatusTone> = {
  picking: "warning",
  ready: "active",
  fulfilled: "pending",
  cancelled: "expired",
};

type Param = string | string[] | undefined;
export const first = (v: Param) => (Array.isArray(v) ? v[0] : v);

export const parseTab = (v: Param): TabKey => TABS.find((t) => t.key === first(v))?.key ?? "overview";
export const parseShow = (v: Param): ShowKey => SHOWS.find((s) => s.key === first(v))?.key ?? "all";
export const parseOrderStatus = (v: Param): OrderStatusKey => ORDER_STATUSES.find((s) => s.key === first(v))?.key ?? "all";
export const parseCheck = (v: Param): CheckKey => CHECKS.find((c) => c.key === first(v))?.key ?? "all";
export const parsePage = (v: Param): number => Math.max(1, Math.min(1000, Number.parseInt(first(v) ?? "1", 10) || 1));
/** A search: trimmed, at most 60 characters. */
export const parseQ = (v: Param): string => (first(v) ?? "").trim().slice(0, 60);

const DEFAULTS: Record<string, string | number> = { page: 1, show: "all", status: "all", check: "all" };

/** "/admin/corporate?tab=orders&status=ready&order=O-0005": empty and default values left out. */
export function corporateHref(tab: TabKey, params: Record<string, string | number | null | undefined> = {}): string {
  const q = new URLSearchParams();
  if (tab !== "overview") q.set("tab", tab);
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === "" || DEFAULTS[k] === v) continue;
    q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `/admin/corporate?${s}` : "/admin/corporate";
}
```

- [x] **Step 2: Check** — `npx tsc --noEmit` → no output; `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/corporate/tabs.ts"` → silent.

---

### Task 3: Loaders: base, header, Overview (`src/lib/corporate-page.ts`)

**Files:**
- Create: `src/lib/corporate-page.ts`

- [x] **Step 1: The base read and the shared helpers**

```ts
import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { allRows, quiet } from "@/lib/inventory";
import { loadCorpOrders, loadCorpShorts } from "@/lib/corporate";
import { boxLines, loadHandoverOrders } from "@/lib/corporate-handover";
import { volunteerUserId } from "@/lib/volunteer-account";
import {
  CORP_ITEM_ORDER,
  CORP_ITEM_LABEL,
  boxLineText,
  fmt,
  type CorpItem,
  type CorpOrder,
  type CorpPreview,
  type CorpShort,
} from "@/lib/corporate-shared";

/*
 * The Corporate page's loaders (docs/corporate-page-design.md, section 5; docs/corporate-page-plan.md). Reads only:
 * every write goes through the existing kit, corporate and expo API actions. No runner names or mobiles: companies,
 * order and box codes, items, sizes, counts, BIB runs, zones; receivers (company reps) by name and last 4 digits.
 */

const IST_TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
const IST_AT = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
/** "13:40", the time a tab was read (choice K). */
export const updatedNow = () => IST_TIME.format(new Date());
/** "17 Dec, 18:20" → "17 Dec 18:20". */
const at = (iso: string) => IST_AT.format(new Date(iso)).replace(",", "");

const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
const last4 = (mobile: string | null) => (mobile ?? "").replace(/\D/g, "").slice(-4);

type PocRow = { poc_name: string; paid_count: number; corporate_count: number; boxed_count: number };
type ReceiverRow = { id: string; kit_group: string; name: string; mobile: string };

/** Choice A: a company's order is its newest corporate order that is not cancelled. */
function liveOrderOf(orders: CorpOrder[]): Map<string, CorpOrder> {
  const out = new Map<string, CorpOrder>();
  for (const o of orders) if (o.status !== "cancelled") out.set(o.company, o); // loadCorpOrders is oldest first
  return out;
}

/** Choice C: Σ packed ÷ Σ due over the lines, rounded down, at most 100. */
export function packedPct(o: Pick<CorpOrder, "lines">): number {
  const due = o.lines.reduce((s, l) => s + l.due, 0);
  const packed = o.lines.reduce((s, l) => s + Math.min(l.packed, l.due), 0);
  return due > 0 ? Math.min(100, Math.floor((packed / due) * 100)) : 0;
}

/** Choice B: lower = less ready. blocked only where the previews are loaded (Overview). */
function readiness(corporate: boolean, order: CorpOrder | undefined, blocked: boolean): number {
  if (!corporate) return 6;
  if (!order) return blocked ? 0 : 1;
  if (order.status === "picking") return 2 + packedPct(order) / 100;
  return order.status === "ready" ? 4 : 5;
}

/** Everything Overview and Companies share: groups, channel counts, every corporate order, receivers. */
async function loadBase(eventId: string) {
  const supabase = createServiceClient();
  const [pocs, channels, orders, receivers] = await Promise.all([
    supabase.rpc("kit_poc_summary", { p_event_id: eventId }),
    supabase.rpc("kit_channel_counts", { p_event_id: eventId }),
    loadCorpOrders(eventId),
    allRows<ReceiverRow>("corporate page receivers", (from, to) =>
      supabase.from("kit_group_receivers").select("id, kit_group, name, mobile").eq("event_id", eventId).order("created_at").range(from, to)
    ),
  ]);
  quiet(pocs.error, "kit_poc_summary");
  quiet(channels.error, "kit_channel_counts");
  const groups = ((pocs.data ?? []) as PocRow[]).map((p) => ({
    name: p.poc_name,
    paid: Number(p.paid_count),
    corporate: Number(p.corporate_count),
  }));
  const corporatePaid = Number(
    ((channels.data ?? []) as { kit_channel: string; paid_count: number }[]).find((c) => c.kit_channel === "corporate")?.paid_count ?? 0
  );
  const receiversOf = new Map<string, ReceiverRow[]>();
  for (const r of receivers) receiversOf.set(r.kit_group, [...(receiversOf.get(r.kit_group) ?? []), r]);
  return { groups, corporatePaid, orders, live: liveOrderOf(orders), receiversOf };
}
```

- [x] **Step 2: The header badges**

```ts
/** The tab badges: groups, orders, handover parts (0048 and later). Counts only. */
export async function loadCorporateHeader(eventId: string): Promise<{ companies: number; orders: number; parts: number }> {
  const supabase = createServiceClient();
  const [pocs, orders, parts] = await Promise.all([
    supabase.rpc("kit_poc_summary", { p_event_id: eventId }),
    supabase.from("kit_orders").select("id", { count: "exact", head: true }).eq("event_id", eventId).eq("kind", "corporate"),
    supabase.from("kit_handovers").select("id", { count: "exact", head: true }).eq("event_id", eventId).not("order_id", "is", null),
  ]);
  quiet(pocs.error, "header kit_poc_summary");
  quiet(orders.error, "header orders");
  quiet(parts.error, "header parts");
  return { companies: ((pocs.data ?? []) as unknown[]).length, orders: orders.count ?? 0, parts: parts.count ?? 0 };
}
```

- [x] **Step 3: The open shorts banner's lines** (Overview; Orders builds its own from the polled orders)

```ts
export type OpenShort = { company: string; what: string };

/** "Pinecrest Steel" / "5 × T-shirt M" for every open short, oldest order first. */
export function openShortsOf(orders: CorpOrder[]): OpenShort[] {
  return orders.flatMap((o) =>
    o.shorts
      .filter((s) => s.status === "open")
      .map((s) => ({ company: o.company, what: `${fmt(s.qty)} × ${CORP_ITEM_LABEL[s.item]}${s.size ? ` ${s.size}` : ""}` }))
  );
}
```

- [x] **Step 4: `loadCorpOverview`**

```ts
export interface OverviewCheck { key: string; title: string; text: string; href: string; go: string }
export interface OverviewCompany {
  name: string;
  runners: number;
  order: { code: string; status: CorpOrder["status"]; zones: string[]; packFirst: number | null } | null;
  /** null = no order; else 0–100. */
  packed: number | null;
  /** "3 runners have no T-shirt size" for a company with no order that can't have one yet. */
  blocked: string | null;
  boxes: { handedOver: number; total: number } | null;
  late: number | null;
  receivers: number;
}
export interface CorpOverview {
  runners: number;
  companies: number;
  heroes: number;
  withOrder: number;
  ready: number;
  packing: number;
  packedPct: number;
  handedCompanies: number;
  boxesHanded: number;
  boxesTotal: number;
  runnersCollected: number;
  items: { item: CorpItem; due: number; packed: number; dropped: number }[];
  checks: OverviewCheck[];
  byCompany: OverviewCompany[];
  shorts: OpenShort[];
  updatedAt: string;
}

/** Why Create order is off (CorporateOrders' blockedReason, without "fix them first"). null = it can be made. */
export function blockedText(p: CorpPreview): string | null {
  if (!p.ok || p.canCreate) return null;
  if (p.noBib) return `${plural(p.noBib, "runner")} ${p.noBib === 1 ? "has" : "have"} no BIB number`;
  if (p.noSize) return `${plural(p.noSize, "runner")} ${p.noSize === 1 ? "has" : "have"} no T-shirt size`;
  return null;
}

/** "Orchid Pharma, Riverline Cement and 2 more". */
const names = (list: string[], shown = 2) =>
  list.length <= shown ? list.join(", ") : `${list.slice(0, shown).join(", ")} and ${list.length - shown} more`;

/** Overview (spec 4.1). One preview per corporate company with no order (choice B; about 20 at most), run together. */
export async function loadCorpOverview(eventId: string): Promise<CorpOverview> {
  const supabase = createServiceClient();
  const base = await loadBase(eventId);
  const corporate = base.groups.filter((g) => g.corporate > 0);
  const noOrder = corporate.filter((g) => !base.live.has(g.name));

  const [heroes, previews] = await Promise.all([
    supabase
      .from("registrations")
      .select("id", { count: "exact", head: true })
      .eq("event_id", eventId)
      .eq("payment_status", "paid")
      .eq("kit_channel", "corporate")
      .eq("bib_number", "SUPERHERO"),
    Promise.all(
      noOrder.map(async (g) => {
        const { data, error } = await supabase.rpc("kit_corp_order_preview", { p_event_id: eventId, p_group: g.name });
        quiet(error, "overview preview");
        return [g.name, (data ?? { ok: false }) as CorpPreview] as const;
      })
    ),
  ]);
  quiet(heroes.error, "overview heroes");
  const blockedOf = new Map(previews.map(([name, p]) => [name, blockedText(p)]));

  const live = [...base.live.values()];
  const open = live.filter((o) => o.status === "picking" || o.status === "ready");
  const fulfilled = live.filter((o) => o.status === "fulfilled");

  // Packing by item: every order not handed over and not cancelled.
  const items = CORP_ITEM_ORDER.map((item) => {
    const lines = open.flatMap((o) => o.lines.filter((l) => l.item === item));
    return {
      item,
      due: lines.reduce((s, l) => s + l.due, 0),
      packed: lines.reduce((s, l) => s + Math.min(l.packed, l.due), 0),
      dropped: lines.reduce((s, l) => s + Math.min(l.dropped, l.due), 0),
    };
  }).filter((i) => i.due > 0);
  const due = items.reduce((s, i) => s + i.due, 0);
  const packed = items.reduce((s, i) => s + i.packed, 0);

  // Ready for day 0 (spec 4.1.3): only what is open.
  const checks: OverviewCheck[] = [];
  if (noOrder.length > 0) {
    checks.push({
      key: "no-order",
      title: "Companies with no order",
      text: `${fmt(noOrder.length)}: ${names(noOrder.map((g) => g.name))}`,
      href: "/admin/corporate?tab=companies&show=none",
      go: "Companies",
    });
  }
  const blocked = noOrder.filter((g) => blockedOf.get(g.name));
  if (blocked.length > 0) {
    const firstName = blocked[0].name;
    checks.push({
      key: "blocked",
      title: "Runners blocking an order",
      text: `${firstName}: ${blockedOf.get(firstName)}${blocked.length > 1 ? ` · and ${blocked.length - 1} more` : ""}`,
      href: `/admin/registrations?${new URLSearchParams({ q: firstName, field: "poc" })}`,
      go: "Registrations",
    });
  }
  const noReceiver = corporate.filter((g) => base.live.get(g.name)?.status !== "fulfilled" && !(base.receiversOf.get(g.name)?.length));
  if (noReceiver.length > 0) {
    checks.push({
      key: "receivers",
      title: "No receiver set",
      text: `${names(noReceiver.map((g) => g.name), 1)}: nobody can collect`,
      href: `/admin/corporate?${new URLSearchParams({ tab: "companies", company: noReceiver[0].name })}`,
      go: "Companies",
    });
  }
  const shorts = openShortsOf(live);
  if (shorts.length > 0) {
    checks.push({
      key: "shorts",
      title: "Open shorts",
      text: `${fmt(shorts.length)} without a top-up: ${names([...new Set(shorts.map((s) => s.company))])}`,
      href: "/admin/corporate?tab=orders",
      go: "Orders",
    });
  }
  const stuck = open.flatMap((o) => o.tasks.filter((t) => t.stuck));
  if (stuck.length > 0) {
    const kinds = [...new Set(stuck.map((t) => t.state.replace("Waiting: no active picker has ", "")))];
    checks.push({
      key: "stuck",
      title: "Tasks with no picker",
      text: `${plural(stuck.length, "task")}: no active picker has ${kinds.join(", ")}`,
      href: "/admin/kit/floor?board=corporate",
      go: "Corporate board",
    });
  }

  const byCompany = corporate
    .map((g) => {
      const o = base.live.get(g.name);
      return {
        rank: readiness(true, o, !!blockedOf.get(g.name)),
        row: {
          name: g.name,
          runners: g.paid,
          order: o ? { code: o.code, status: o.status, zones: o.zones, packFirst: o.packFirst } : null,
          packed: o ? packedPct(o) : null,
          blocked: o ? null : (blockedOf.get(g.name) ?? null),
          boxes: o ? { handedOver: o.boxes.handedOver, total: o.boxes.total } : null,
          late: o ? o.late : null,
          receivers: base.receiversOf.get(g.name)?.length ?? 0,
        } satisfies OverviewCompany,
      };
    })
    .sort((a, b) => a.rank - b.rank || a.row.name.localeCompare(b.row.name))
    .map((x) => x.row);

  return {
    runners: base.corporatePaid,
    companies: corporate.length,
    heroes: heroes.count ?? 0,
    withOrder: corporate.filter((g) => base.live.has(g.name)).length,
    ready: live.filter((o) => o.status === "ready").length,
    packing: live.filter((o) => o.status === "picking").length,
    packedPct: due > 0 ? Math.floor((packed / due) * 100) : 0,
    handedCompanies: fulfilled.length,
    boxesHanded: live.reduce((s, o) => s + o.boxes.handedOver, 0),
    boxesTotal: live.reduce((s, o) => s + o.boxes.total, 0),
    runnersCollected: fulfilled.reduce((s, o) => s + o.runners, 0),
    items,
    checks,
    byCompany,
    shorts,
    updatedAt: updatedNow(),
  };
}
```

- [x] **Step 5: Check** — `npx tsc --noEmit` → no output (the file compiles alone; Task 4 adds the rest of it). `npx eslint --max-warnings=0 src/lib/corporate-page.ts` → silent, except unused imports that Task 4 uses (`boxLines`, `loadHandoverOrders`, `volunteerUserId`, `boxLineText`, `loadCorpShorts`, `CorpShort`): write Task 4 before linting if eslint reports them.

---

### Task 4: Loaders: Companies, Handovers

**Files:**
- Modify: `src/lib/corporate-page.ts`

- [x] **Step 1: `loadCompanies`**

```ts
export interface CompanyPart {
  id: string;
  no: number;
  at: string;
  receiver: string;
  check: "otp" | "override" | null;
  boxes: number;
  hasPhoto: boolean;
}
export interface CompanyRow {
  name: string;
  paid: number;
  corporate: number;
  order: {
    id: string;
    code: string;
    status: CorpOrder["status"];
    zones: string[];
    boxes: CorpOrder["boxes"];
    packed: number;
  } | null;
  receivers: { id: string; name: string; mobileLast4: string }[];
}
export interface CompanyDetail extends CompanyRow {
  parts: CompanyPart[];
  /** kit_corp_override_code's rule (choice P of 0048): an order with a box still to go out, or one not fulfilled. */
  canOverride: boolean;
  /** Corporate with no order: kit_corp_order_preview. */
  preview: CorpPreview | null;
}
export interface CompaniesPage {
  rows: CompanyRow[];
  counts: Record<"all" | "corporate" | "expo" | "none", number>;
  total: number;
  page: number;
  pages: number;
  open: CompanyDetail | null;
  updatedAt: string;
}

const PAGE = 50;

/** Companies (spec 4.2; choices A, B, L, M). The open company's parts and preview are read only for it. */
export async function loadCompanies(
  eventId: string,
  f: { show: "all" | "corporate" | "expo" | "none"; q: string; page: number; company: string | null }
): Promise<CompaniesPage> {
  const supabase = createServiceClient();
  const base = await loadBase(eventId);
  const toRow = (g: { name: string; paid: number; corporate: number }): CompanyRow => {
    const o = base.live.get(g.name);
    return {
      ...g,
      order: o ? { id: o.id, code: o.code, status: o.status, zones: o.zones, boxes: o.boxes, packed: packedPct(o) } : null,
      receivers: (base.receiversOf.get(g.name) ?? []).map((r) => ({ id: r.id, name: r.name, mobileLast4: last4(r.mobile) })),
    };
  };
  const q = f.q.toLowerCase();
  const searched = base.groups.filter((g) => !q || g.name.toLowerCase().includes(q));
  const isNone = (g: { name: string; corporate: number }) => g.corporate > 0 && !base.live.has(g.name);
  const counts = {
    all: searched.length,
    corporate: searched.filter((g) => g.corporate > 0).length,
    expo: searched.filter((g) => g.corporate === 0).length,
    none: searched.filter(isNone).length,
  };
  const shown = searched
    .filter((g) => f.show === "all" || (f.show === "corporate" ? g.corporate > 0 : f.show === "expo" ? g.corporate === 0 : isNone(g)))
    .map((g) => ({ g, rank: readiness(g.corporate > 0, base.live.get(g.name), false) }))
    .sort((a, b) => a.rank - b.rank || a.g.name.localeCompare(b.g.name))
    .map((x) => toRow(x.g));
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const page = Math.min(f.page, pages);

  let open: CompanyDetail | null = null;
  const g = f.company ? base.groups.find((x) => x.name === f.company) : undefined;
  if (g) {
    const row = toRow(g);
    const [parts, preview] = await Promise.all([
      allRows<{ id: string; order_id: string; handed_at: string; receiver_name: string; verified_by: CompanyPart["check"]; box_count: number; photo_path: string | null }>(
        "company parts",
        (from, to) =>
          supabase
            .from("kit_handovers")
            .select("id, order_id, handed_at, receiver_name, verified_by, box_count, photo_path")
            .eq("event_id", eventId)
            .eq("kit_group", g.name)
            .not("order_id", "is", null)
            .order("handed_at")
            .range(from, to)
      ),
      g.corporate > 0 && !row.order
        ? supabase.rpc("kit_corp_order_preview", { p_event_id: eventId, p_group: g.name }).then(({ data, error }) => {
            quiet(error, "company preview");
            return (data ?? { ok: false, message: "Can't load the preview: try again" }) as CorpPreview;
          })
        : Promise.resolve(null),
    ]);
    // Part numbers per order (choice F); only the company's live order's parts are listed.
    const mine = parts.filter((p) => p.order_id === row.order?.id);
    open = {
      ...row,
      parts: mine.map((p, i) => ({
        id: p.id,
        no: i + 1,
        at: at(p.handed_at),
        receiver: p.receiver_name,
        check: p.verified_by ?? null,
        boxes: Number(p.box_count),
        hasPhoto: !!p.photo_path,
      })),
      canOverride: !!row.order && (row.order.status !== "fulfilled" || row.order.boxes.handedOver < row.order.boxes.total),
      preview,
    };
  }

  return {
    rows: shown.slice((page - 1) * PAGE, page * PAGE),
    counts,
    total: shown.length,
    page,
    pages,
    open,
    updatedAt: updatedNow(),
  };
}
```

- [x] **Step 2: `loadHandovers`**

```ts
export interface HandoverRow {
  id: string;
  at: string;
  company: string;
  code: string;
  orderId: string;
  /** "Part 1", "Part 2 · last" (choice F). */
  part: string;
  boxes: number;
  receiver: string;
  check: "otp" | "override" | null;
}
export interface HandoverDetail extends HandoverRow {
  mobileLast4: string;
  checkText: string;
  handedBy: string;
  after: string;
  hasPhoto: boolean;
  list: { code: string; what: string; zone: string | null }[];
  shorts: CorpShort[];
}
export interface HandoversPage {
  rows: HandoverRow[];
  counts: Record<"all" | "otp" | "override", number>;
  totals: { parts: number; companies: number; boxes: number };
  /** Ready orders with boxes waiting now: "Coral Textiles (4 boxes)", "Bluewater Logistics (8 boxes, no receiver)". */
  waiting: string[];
  open: HandoverDetail | null;
  updatedAt: string;
}

type PartRow = {
  id: string;
  order_id: string;
  kit_group: string;
  handed_at: string;
  handed_by: string | null;
  receiver_name: string;
  receiver_mobile: string | null;
  verified_by: "otp" | "override" | null;
  code_id: string | null;
  box_count: number;
  photo_path: string | null;
};

/** Handovers (spec 4.4; choices E–J). Newest first; the search on company, order code or receiver. */
export async function loadHandovers(
  eventId: string,
  f: { check: "all" | "otp" | "override"; q: string; part: string | null }
): Promise<HandoversPage> {
  const supabase = createServiceClient();
  const [parts, orders, deskRows, receivers] = await Promise.all([
    allRows<PartRow>("handovers parts", (from, to) =>
      supabase
        .from("kit_handovers")
        .select("id, order_id, kit_group, handed_at, handed_by, receiver_name, receiver_mobile, verified_by, code_id, box_count, photo_path")
        .eq("event_id", eventId)
        .not("order_id", "is", null)
        .order("handed_at")
        .range(from, to)
    ),
    allRows<{ id: string; code: string; status: CorpOrder["status"] }>("handovers orders", (from, to) =>
      supabase.from("kit_orders").select("id, code, status").eq("event_id", eventId).eq("kind", "corporate").order("id").range(from, to)
    ),
    loadHandoverOrders(eventId),
    allRows<{ kit_group: string }>("handovers receivers", (from, to) =>
      supabase.from("kit_group_receivers").select("kit_group").eq("event_id", eventId).order("id").range(from, to)
    ),
  ]);
  const orderById = new Map(orders.map((o) => [o.id, o]));

  // Choice F: numbered per order, oldest first; last = the newest part of a fulfilled order.
  const byOrder = new Map<string, PartRow[]>();
  for (const p of parts) byOrder.set(p.order_id, [...(byOrder.get(p.order_id) ?? []), p]);
  const rowOf = (p: PartRow): HandoverRow => {
    const list = byOrder.get(p.order_id) ?? [];
    const no = list.indexOf(p) + 1;
    const o = orderById.get(p.order_id);
    const isLast = o?.status === "fulfilled" && no === list.length;
    return {
      id: p.id,
      at: at(p.handed_at),
      company: p.kit_group,
      code: o?.code ?? "",
      orderId: p.order_id,
      part: `Part ${no}${isLast ? " · last" : ""}`,
      boxes: Number(p.box_count),
      receiver: p.receiver_name,
      check: p.verified_by ?? null,
    };
  };

  const q = f.q.toLowerCase();
  const searched = parts
    .map(rowOf)
    .filter((r) => !q || [r.company, r.code, r.receiver].some((s) => s.toLowerCase().includes(q)))
    .reverse(); // newest first
  const counts = {
    all: searched.length,
    otp: searched.filter((r) => r.check === "otp").length,
    override: searched.filter((r) => r.check === "override").length,
  };
  const rows = searched.filter((r) => f.check === "all" || r.check === f.check);

  const withReceiver = new Set(receivers.map((r) => r.kit_group));
  const waiting = deskRows
    .filter((o) => o.boxes.staged > 0)
    .map((o) => `${o.company} (${plural(o.boxes.staged, "box", "boxes")}${withReceiver.has(o.company) ? "" : ", no receiver"})`);

  const openPart = f.part ? parts.find((p) => p.id === f.part) : undefined;
  return {
    rows,
    counts,
    totals: {
      parts: parts.length,
      companies: new Set(parts.map((p) => p.kit_group)).size,
      boxes: parts.reduce((s, p) => s + Number(p.box_count), 0),
    },
    waiting,
    open: openPart ? await loadHandoverDetail(eventId, openPart, rowOf(openPart), byOrder.get(openPart.order_id) ?? [], orderById.get(openPart.order_id)?.status) : null,
    updatedAt: updatedNow(),
  };
}
```

- [x] **Step 3: `loadHandoverDetail`** (module-private)

```ts
/** Choice E: a picker's name, else the volunteer user ID, else the part before the @. Never the full email. */
async function personName(eventId: string, emails: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(emails.filter((e): e is string => !!e).map((e) => e.toLowerCase()))];
  const out = new Map<string, string>();
  if (wanted.length === 0) return out;
  const { data, error } = await createServiceClient().from("kit_pickers").select("email, name").eq("event_id", eventId).in("email", wanted);
  quiet(error, "handover person names");
  const picker = new Map(((data ?? []) as { email: string; name: string | null }[]).map((p) => [p.email.toLowerCase(), p.name?.trim()]));
  for (const e of wanted) out.set(e, picker.get(e) || volunteerUserId(e) || e.split("@")[0]);
  return out;
}

async function loadHandoverDetail(
  eventId: string,
  p: PartRow,
  row: HandoverRow,
  orderParts: PartRow[],
  orderStatus: CorpOrder["status"] | undefined
): Promise<HandoverDetail> {
  const supabase = createServiceClient();
  const [boxes, zones, code, runners, shorts] = await Promise.all([
    allRows<{ id: string; code: string; status: string; zone_id: string | null; handover_id: string | null }>("handover boxes", (from, to) =>
      supabase.from("kit_boxes").select("id, code, status, zone_id, handover_id").eq("order_id", p.order_id).order("box_no").range(from, to)
    ),
    allRows<{ id: string; code: string }>("handover zones", (from, to) =>
      supabase.from("kit_zones").select("id, code").eq("event_id", eventId).order("code").range(from, to)
    ),
    p.code_id
      ? supabase.from("kit_handover_codes").select("kind, reason, created_by").eq("id", p.code_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from("kit_order_runners").select("registration_id", { count: "exact", head: true }).eq("order_id", p.order_id),
    loadCorpShorts([p.order_id]),
  ]);
  quiet(code.error, "handover code");
  quiet(runners.error, "handover runners");
  const zoneCode = new Map(zones.map((z) => [z.id, z.code]));

  const watch = boxes.filter((b) => b.handover_id === p.id || b.status === "staged").map((b) => b.id);
  const lines =
    watch.length === 0
      ? []
      : await allRows<{ box_id: string; item: CorpItem; size: string | null; qty: number; bib_from: number | null; bib_to: number | null }>(
          "handover box lines",
          (from, to) => supabase.from("kit_box_lines").select("box_id, item, size, qty, bib_from, bib_to").in("box_id", watch).order("id").range(from, to)
        );
  const linesOf = (id: string) => lines.filter((l) => l.box_id === id);

  const c = code.data as { kind: string; reason: string | null; created_by: string | null } | null;
  const who = await personName(eventId, [p.handed_by, c?.created_by ?? null]);
  const nameOf = (e: string | null) => (e ? (who.get(e.toLowerCase()) ?? "Someone") : "Someone");

  // Choice G.
  const upTo = new Set(orderParts.slice(0, orderParts.indexOf(p) + 1).map((x) => x.id));
  const handedSoFar = boxes.filter((b) => b.handover_id && upTo.has(b.handover_id)).length;
  const isLast = row.part.endsWith("last");
  const isNewest = orderParts.at(-1)?.id === p.id;
  let after = isLast
    ? `Handed over: ${plural(runners.count ?? 0, "runner")} marked collected`
    : `${fmt(handedSoFar)} of ${plural(boxes.length, "box", "boxes")} handed over by this part`;
  const staged = boxes.filter((b) => b.status === "staged");
  if (!isLast && isNewest && orderStatus !== "fulfilled" && staged.length > 0) {
    const stagedZones = [...new Set(staged.map((b) => (b.zone_id ? zoneCode.get(b.zone_id) : undefined)).filter((z): z is string => !!z))];
    const items = new Map<CorpItem, number>();
    for (const b of staged) {
      const item = linesOf(b.id)[0]?.item;
      if (item) items.set(item, (items.get(item) ?? 0) + 1);
    }
    const itemText = [...items].map(([i, n]) => `${CORP_ITEM_LABEL[i]}${n > 1 ? ` ×${n}` : ""}`).join(", ");
    after += ` · ${plural(staged.length, "box", "boxes")} still in ${stagedZones.join(", ") || "a zone"}${itemText ? `: ${itemText}` : ""}`;
  }

  return {
    ...row,
    mobileLast4: last4(p.receiver_mobile),
    checkText:
      p.verified_by === "otp"
        ? "WhatsApp code to the receiver's mobile, typed in at the desk"
        : p.verified_by === "override"
          ? `Admin code made by ${nameOf(c?.created_by ?? null)}${c?.reason ? ` (reason: ${c.reason})` : ""}, typed in at the desk`
          : "Not checked",
    handedBy: nameOf(p.handed_by),
    after,
    hasPhoto: !!p.photo_path,
    list: boxes
      .filter((b) => b.handover_id === p.id)
      .map((b) => ({
        code: b.code,
        what: boxLines(linesOf(b.id)).map(boxLineText).join(", ") || "Empty",
        zone: b.zone_id ? (zoneCode.get(b.zone_id) ?? null) : null,
      })),
    shorts: shorts.get(p.order_id) ?? [],
  };
}
```

- [x] **Step 4: Check** — `npx tsc --noEmit` → no output; `npx eslint --max-warnings=0 src/lib/corporate-page.ts` → silent.

---

### Task 5: The page frame and shared UI

**Files:**
- Create: `corporate/ui.tsx`, `corporate/page.tsx`

- [x] **Step 1: `corporate/ui.tsx`** (server and client safe: no hooks, no `"use client"`; `SearchForm` uses `next/form`, which works in both)

```tsx
import type { ReactNode } from "react";
import Link from "next/link";
import Form from "next/form";
import { Icon, SearchInput, buttonClass } from "@/components/ds";
import { fmt, type CorpOrder } from "@/lib/corporate-shared";
import type { OpenShort } from "@/lib/corporate-page";

export const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;

/** "Packing", "Ready in Z-03, Z-04", "Handed over", "Cancelled". */
export function orderStatusText(o: Pick<CorpOrder, "status" | "zones">) {
  if (o.status === "ready") return o.zones.length ? `Ready in ${o.zones.join(", ")}` : "Ready";
  if (o.status === "picking") return "Packing";
  return o.status === "fulfilled" ? "Handed over" : "Cancelled";
}

/** "No box yet", "3 of 5 boxes dropped", "… · 3 of 5 handed over", "5 boxes handed over" (the Kit page's words). */
export function boxesText(b: CorpOrder["boxes"]) {
  if (b.total === 0) return "No box yet";
  if (b.handedOver >= b.total) return `${plural(b.total, "box", "boxes")} handed over`;
  const out = `${fmt(b.dropped)} of ${plural(b.total, "box", "boxes")} dropped`;
  return b.handedOver > 0 ? `${out} · ${fmt(b.handedOver)} of ${fmt(b.total)} handed over` : out;
}

export const IST = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Packed (grey) with dropped (green) inside it, out of due (the Kit page's bar). */
export function Bar({ due, packed, dropped }: { due: number; packed: number; dropped: number }) {
  const pct = (n: number) => `${due > 0 ? Math.min(100, Math.round((n / due) * 100)) : 0}%`;
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={due} aria-valuenow={packed} className="relative h-2 w-full overflow-hidden rounded-full bg-surface-tertiary">
      <div className="absolute inset-y-0 left-0 rounded-full bg-[#98A2B3]" style={{ width: pct(packed) }} />
      <div className="absolute inset-y-0 left-0 rounded-full bg-[#079455]" style={{ width: pct(dropped) }} />
    </div>
  );
}

/** The orange open-shorts banner (the Kit page's), with an optional link. */
export function ShortsBanner({ shorts, href }: { shorts: OpenShort[]; href?: string }) {
  if (shorts.length === 0) return null;
  return (
    <div role="alert" className="flex flex-wrap items-start gap-3 rounded-8 bg-tint-orange px-4 py-3 text-14 font-medium text-on-tint-orange">
      <Icon name="warning" size={20} className="mt-px shrink-0" />
      <p className="min-w-0 flex-1">
        {plural(shorts.length, "open short")}: {shorts.map((s) => `${s.company} ${s.what}`).join(" · ")}
      </p>
      {href && (
        <Link href={href} className="underline underline-offset-2">
          Open in Orders
        </Link>
      )}
    </div>
  );
}

/** The look of Dock's SegmentedControl (md), as links: the value lives in the URL (Expo's OrderFilters). */
export function SegmentLinks({ label, items }: { label: string; items: { key: string; label: string; count: number; href: string; on: boolean }[] }) {
  return (
    <nav aria-label={label} className="inline-flex flex-wrap items-center gap-0.5 rounded-6 border border-line bg-white p-0.5">
      {items.map((s) => (
        <Link
          key={s.key}
          href={s.href}
          scroll={false}
          aria-current={s.on ? "true" : undefined}
          className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-4 px-3 text-14 font-medium ${
            s.on ? "bg-line-secondary text-ink" : "text-ink-muted hover:bg-surface-secondary hover:text-ink"
          }`}
        >
          {s.label}
          <span className="tabular-nums text-ink-tertiary">{fmt(s.count)}</span>
        </Link>
      ))}
    </nav>
  );
}

/** A GET search form on /admin/corporate: the tab and the kept params as hidden fields; Enter submits. */
export function SearchForm({ q, placeholder, keep }: { q: string; placeholder: string; keep: Record<string, string | null | undefined> }) {
  return (
    <Form action="/admin/corporate" className="min-w-[220px] flex-[1_1_260px]" role="search">
      {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      {/* Keyed on the search, so a link that changes it (or clears it) shows the new one. */}
      <SearchInput key={q} name="q" defaultValue={q} placeholder={placeholder} aria-label={placeholder} />
    </Form>
  );
}

export function PageLink({ href, children }: { href: string | null; children: string }) {
  if (!href) {
    return (
      <span aria-disabled="true" className={buttonClass({ size: "sm", className: "pointer-events-none opacity-50" })}>
        {children}
      </span>
    );
  }
  return (
    <Link href={href} scroll={false} className={buttonClass({ size: "sm" })}>
      {children}
    </Link>
  );
}

/** The row link that opens a panel (code, company, time). */
export function OpenLink({ href, selected, children }: { href: string; selected: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={selected ? "true" : undefined}
      className="text-left font-semibold text-link underline decoration-dashed underline-offset-4 hover:text-ink"
    >
      {children}
    </Link>
  );
}
```

- [x] **Step 2: `corporate/page.tsx`** (server)

```tsx
import Link from "next/link";
import { requireAdmin } from "@/lib/admin-auth";
import { getAdminEvent } from "@/lib/admin-event";
import { loadCompanies, loadCorpOverview, loadCorporateHeader, loadHandovers } from "@/lib/corporate-page";
import { loadCorpOrders } from "@/lib/corporate";
import { Card, EmptyState, Icon, PageHeader, buttonClass } from "@/components/ds";
import { TABS, corporateHref, first, parseCheck, parseOrderStatus, parsePage, parseQ, parseShow, parseTab, type TabKey } from "./tabs";
import OverviewTab from "./OverviewTab";
import CompaniesTab from "./CompaniesTab";
import OrdersTab from "./OrdersTab";
import HandoversTab from "./HandoversTab";

type Param = string | string[] | undefined;
type Params = { tab?: Param; show?: Param; status?: Param; check?: Param; q?: Param; page?: Param; company?: Param; order?: Param; part?: Param };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Corporate (docs/corporate-page-design.md; the corporate flow, out of Kit): Overview, Companies, Orders, Handovers,
 * the tab and each tab's params in the URL, each tab loading only its own data. Admins only. No runner names or
 * mobiles anywhere; receivers by name and last 4 digits.
 */
export default async function CorporatePage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const params = await searchParams;
  const tab = parseTab(params.tab);
  const { event } = await getAdminEvent();
  if (!event) {
    return (
      <Card>
        <EmptyState title="No active event found." />
      </Card>
    );
  }
  const badges = await loadCorporateHeader(event.id);

  return (
    <>
      <PageHeader
        title="Corporate"
        subtitle={
          <>
            {event.name}. Each company gets one order, packed into boxes by the pickers and handed to its rep on day 0.
            Runners without a company collect at the{" "}
            <Link href="/admin/expo" className="text-link underline decoration-dashed underline-offset-4">
              Expo
            </Link>
            .
          </>
        }
        actions={
          <>
            <Link href="/admin/kit/handover" className={buttonClass({ variant: "dark" })}>
              <Icon name="handover" size={16} />
              Open handover desk
            </Link>
            <Link href="/admin/kit/floor?board=corporate" className={buttonClass({ variant: "outline" })}>
              <Icon name="eye" size={16} />
              Corporate board
            </Link>
          </>
        }
      />
      <TabBar active={tab} counts={{ companies: badges.companies, orders: badges.orders, handovers: badges.parts }} />
      <div className="mt-5">
        <TabBody tab={tab} params={params} eventId={event.id} />
      </div>
    </>
  );
}

/** Dock underline tabs, as links (Expo's): each tab but Overview with its count in grey. */
function TabBar({ active, counts }: { active: TabKey; counts: Partial<Record<TabKey, number>> }) {
  return (
    <div role="tablist" aria-label="Corporate" className="flex gap-6 overflow-x-auto overflow-y-hidden border-b border-line-secondary">
      {TABS.map((t) => {
        const on = t.key === active;
        const n = counts[t.key];
        return (
          <Link
            key={t.key}
            role="tab"
            aria-selected={on}
            href={corporateHref(t.key)}
            className={`-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 pb-2.5 pt-2 text-14 ${
              on ? "border-ink-disabled font-medium text-ink" : "border-transparent text-ink-tertiary hover:text-ink"
            }`}
          >
            {t.label}
            {n !== undefined && (
              <span className="rounded-full bg-surface-tertiary px-[7px] py-px text-[11px] font-semibold tabular-nums text-ink-secondary">
                {n.toLocaleString("en-IN")}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}

async function TabBody({ tab, params, eventId }: { tab: TabKey; params: Params; eventId: string }) {
  switch (tab) {
    case "companies": {
      const filters = { show: parseShow(params.show), q: parseQ(params.q), page: parsePage(params.page), company: first(params.company)?.trim() || null };
      return <CompaniesTab eventId={eventId} data={await loadCompanies(eventId, filters)} filters={filters} />;
    }
    case "orders": {
      const filters = { status: parseOrderStatus(params.status), q: parseQ(params.q), order: first(params.order)?.trim().toUpperCase() || null };
      return <OrdersTab eventId={eventId} initial={await loadCorpOrders(eventId)} filters={filters} />;
    }
    case "handovers": {
      const part = first(params.part);
      const filters = { check: parseCheck(params.check), q: parseQ(params.q), part: part && UUID.test(part) ? part : null };
      return <HandoversTab data={await loadHandovers(eventId, filters)} filters={filters} />;
    }
    default:
      return <OverviewTab o={await loadCorpOverview(eventId)} />;
  }
}
```

(If `PageHeader`'s `actions` prop wants an array, pass `[<Link key="desk" …/>, <Link key="board" …/>]` as Expo does.)

- [x] **Step 3: Check** after Tasks 6–9 exist (the page imports all four tabs): `npx tsc --noEmit` → no output.

---

### Task 6: Overview tab

**Files:**
- Create: `corporate/OverviewTab.tsx` (server component; links only)

- [x] **Step 1: Write it**, as the mockup's Main board:

1. `<ShortsBanner shorts={o.shorts} href={corporateHref("orders")} />`.
2. A 4-column grid (`grid-cols-1 sm:grid-cols-2 xl:grid-cols-4`, as Expo) of `KpiCard`s:
   - `tone="bordered" label="Corporate runners (paid)" value={n(o.runners)} caption={`${plural(o.companies, "company", "companies")} · ${n(o.heroes)} SUPERHERO runners included`}`
   - `tone="bordered" label="Orders made" value={`${n(o.withOrder)} of ${n(o.companies)}`} caption={`${plural(o.companies - o.withOrder, "company", "companies")} ${o.companies - o.withOrder === 1 ? "has" : "have"} no order yet`}`
   - `tone="orange" label="Ready for handover" value={n(o.ready)} caption={`${n(o.packing)} still packing · ${o.packedPct}% of items packed`}`
   - `tone="green" label="Handed over" value={plural(o.handedCompanies, "company", "companies")} caption={`${n(o.boxesHanded)} of ${plural(o.boxesTotal, "box", "boxes")} · ${n(o.runnersCollected)} runners collected`}`
3. A 12-column grid (`lg:grid-cols-12`):
   - `Card title="Packing by item" className="lg:col-span-8" actions={<span className="text-12 text-ink-tertiary">Updated {o.updatedAt}</span>}`: under the title `Every order not yet handed over. Grey = packed, green = dropped in the company's zone.`; one row per `o.items` entry: grid `grid-cols-[130px_minmax(0,1fr)_auto]`, the item's `CORP_ITEM_NAME`, `<Bar due packed dropped />`, `<span className="text-ink">{n(packed)}</span> of {n(due)} packed · {n(dropped)} dropped`. None: `EmptyState title="Nothing to pack: every order is handed over."`. Footer: `Who is packing what, live:` + a link **Corporate board** (`/admin/kit/floor?board=corporate`).
   - `Card title="Ready for day 0" className="lg:col-span-4"`: exactly Expo's "Ready for the expo" card (`expo/OverviewTab.tsx` lines 58–108), with `o.checks`, each line's right side the `go` text in link blue instead of the chevron, and the all-set text `Every company has an order and receivers, no runner blocks an order, no short is open and every task has a picker.`
4. `Card title="By company" actions={<span className="text-12 text-ink-tertiary">Least ready first · {Math.min(8, o.byCompany.length)} of {o.byCompany.length} shown · <Link href={corporateHref("companies", { show: "corporate" })}>All on Companies</Link></span>}`: `PlainTable` (from `../inventory/ui`) head `["Company", "Runners", "Order", "Packed", "Boxes handed over", "Not in order", "Receivers"]`, `right={[1, 4, 5]}`, `min={900}`, the first 8 rows of `o.byCompany`:
   - Company: a link to `corporateHref("companies", { company: c.name })`, font-medium.
   - Order: none → `StatusPill tone="expired"` **No order** if `c.blocked`, else `tone="pending"` **No order**; else the code (semibold) + `StatusPill tone={ORDER_PILL[status]}` with `orderStatusText` + (`packFirst`) `StatusPill tone="info"` `Pack first · {n}`.
   - Packed: `c.blocked` → red text (`text-[#B42318] text-12`); `c.packed === null` → `—`; else a bar (`h-2` grey fill at `c.packed`% for packing, green at 100 for ready and handed over) and `{c.packed}%`.
   - Boxes handed over: `${n(handedOver)} of ${n(total)}` or `—`. Not in order: `n(late)` or `—`. Receivers: `0` → red **None**, else the count.
   - Empty: `EmptyState title="No corporate company yet."`. Footer: `Not in order = paid after the order was made: they collect at the Expo. No runner names on this tab.`

- [x] **Step 2: Check** — `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/corporate/OverviewTab.tsx"` → silent.

---

### Task 7: Companies tab and the company panel

**Files:**
- Create: `corporate/CompaniesTab.tsx` (server), `corporate/CompanyPanel.tsx` (client)

- [x] **Step 1: `CompaniesTab.tsx`**

Props: `{ eventId: string; data: CompaniesPage; filters: { show: ShowKey; q: string; page: number; company: string | null } }`. `const base = { show: filters.show, q: filters.q }`.

1. Filters row (`flex flex-wrap items-center gap-2.5`): `SegmentLinks label="Show"` over `SHOWS` (`count: data.counts[s.key]`, `href: corporateHref("companies", { show: s.key, q: filters.q, company: filters.company })`, `on: s.key === filters.show`); `SearchForm q={filters.q} placeholder="Company (POC name)" keep={{ tab: "companies", show: filters.show === "all" ? null : filters.show }}`.
2. Under it, `text-12 text-ink-tertiary`: `A company is a POC group. Make it corporate, then Create order to pack its runners' kits for day 0. Once it has an order, its runners are locked and its channel can't change. Runners with no POC collect at the Expo.` and, right-aligned, `Updated {data.updatedAt}`.
3. Grid `grid-cols-1 items-start gap-4 lg:grid-cols-12`: `Card className={data.open ? "lg:col-span-7" : "lg:col-span-12"}` with `PlainTable head={["Company", "Paid", "Channel", "Order", "Receivers"]} right={[1]} min={640}`; each row (`bg-surface-secondary` when `r.name === data.open?.name`):
   - Company: `<OpenLink href={corporateHref("companies", { ...base, page: data.page, company: r.name })} selected=…>{r.name}</OpenLink>`
   - Paid: `fmt(r.paid)`, tabular.
   - Channel: `r.corporate > 0` → `StatusPill tone="info"` **Corporate**, else `tone="pending"` **Expo**.
   - Order: expo → `—`; corporate with no order → `StatusPill tone="expired"` **No order**; else `StatusPill tone={ORDER_PILL[o.status]}` `{o.code} · {orderStatusText(o)}`.
   - Receivers: expo → `—`; `0` → red **None**; else `{n} of 3`.
   - Footer (`border-t pt-3`, as Expo's Orders): `{first}–{last} of {total} · least ready first · page {page} of {pages}`, `PageLink` Previous / Next to `corporateHref("companies", { ...base, page: p, company: filters.company })`.
   - Empty: `EmptyState title="No companies match."`.
4. `data.open` → `<div className="lg:sticky lg:top-[69px] lg:col-span-5"><CompanyPanel key={data.open.name} eventId={eventId} c={data.open} /></div>`. A `company=` that matches nothing shows no panel.

- [x] **Step 2: `CompanyPanel.tsx`** — `"use client"`; a `Card` with the sections below, each `border-t border-line-secondary pt-3` under a `text-12 font-medium text-ink-tertiary` heading. One shared `note` state shown as `ResultBanner` (from `../kit/ScanInput`) at the top; every ok write ends with `router.refresh()`.

1. Head: `<h2 className="text-18 font-semibold">{c.name}</h2>`, `{fmt(c.paid)} paid runners`, channel pill (as the table).
2. **Channel** — moved from `ChannelToggle` (`kit/KitControls.tsx` lines 11–63), same `postKit({ action: "set-channel", eventId, pocName: c.name, channel })`. Text: corporate → `Corporate: {fmt(c.corporate)} of {fmt(c.paid)} runners`; expo → `Expo: the runners collect at a desk`. Button (size sm, icon `swap`): **Make expo** / **Make corporate**; hidden when `c.order`, which shows `Locked: the company has an order.` instead.
3. **Order** (only `c.corporate > 0`):
   - With `c.order`: the code (semibold), `StatusPill tone={ORDER_PILL[...]}` `orderStatusText`, a link **Open in Orders** → `corporateHref("orders", { order: c.order.code })`; under it `boxesText(c.order.boxes)` in `text-12 text-ink-tertiary`.
   - Without: the preview, moved from `CreateOrderButton` (`kit/CorporateOrders.tsx` lines 48–174) without the open/close step: `c.preview` comes from the server. `!c.preview.ok` → `Banner tone="danger"` with its message. Else the `<dl>` of lines 101–146 unchanged, except `font-mono` dropped from the BIB runs. A red `Banner` with `blockedReason(c.preview)` (moved: lines 37–42, "…: fix them first") when `noBib || noSize`. **Create order** (dark, icon `check`, off while busy or `!canCreate`), then `Locks the runners' BIB, category, T-shirt size, kit and channel.` `create()`: `postCorp<{ code?: string }>({ action: "create", eventId, company: c.name })`; ok → note `{ ok: true, text: res.message ?? "Created" }` and `router.refresh()`; refused → the message as the note, and `router.refresh()` so the server reloads the preview.
4. **Receivers · {n} of 3** (only `c.corporate > 0`) — moved from `ReceiversButton` (`kit/ReceiverControls.tsx` lines 31–142), out of the `Modal`: the intro `Only these people can collect the boxes on day 0. The handover desk sends each a WhatsApp code.`; the list, each `<span className="font-medium">{r.name}</span> <span className="text-ink-tertiary">· mobile ending {r.mobileLast4}</span>` (no full mobile, no `font-mono`) with **Remove** → `InlineConfirm` (`Remove {name} as a receiver of {company}?`, Remove / Keep) → `postKit({ action: "receiver-remove", receiverId })`; `0` receivers → `StatusPill tone="warning"` `No receiver: the boxes can't be handed over`. **Add receiver** (sm button, only while fewer than 3) opens the form of lines 114–136 in place (Name, WhatsApp mobile, **Add**; Cancel closes it) → `postKit({ action: "receiver-add", eventId, group: c.name, name, mobile })`; ok clears and closes the form. At 3: `{company} has 3 receivers: remove one to add someone else.`
5. **Override code** (only `c.canOverride`) — moved from `OverrideCodeButton` (lines 144–219), inline: the intro `Only when the WhatsApp code can't arrive. The receiver must still be on the list, and a photo is still taken.`; **Reason (logged)** field + **Make code** (off under 3 characters) → `postKit<{ code?: string }>({ action: "override-code", eventId, group: c.name, reason })`; then the code `text-32 font-semibold tracking-[0.2em]` (no `font-mono`) and `Shown once. Only the latest code works. The volunteer taps "Use an admin code instead" and types it.`, and **Done** to clear it. No `router.refresh()` here (nothing on the page changes).
6. **Handed over** (only `c.parts.length > 0`): one line per part `Part {no} · {at} · {receiver} · {OTP | admin override} · {plural(boxes, "box", "boxes")}` and, when `hasPhoto`, a link **Photo** → `corporateHref("handovers", { part: p.id })`.

- [x] **Step 3: Check** — `npx eslint --max-warnings=0` on both files → silent.

---

### Task 8: Orders tab and the order panel

**Files:**
- Create: `corporate/OrdersTab.tsx` (client), `corporate/OrderPanel.tsx` (client)

- [x] **Step 1: `OrdersTab.tsx`** — `"use client"`. Props: `{ eventId: string; initial: CorpOrder[]; filters: { status: OrderStatusKey; q: string; order: string | null } }`.

The polling and chime are today's `CorporateOrders` (`kit/CorporateOrders.tsx` lines 410–454), moved: `useState(initial)`, `useLatestReply`, `shortsSeen` (seeded from `initial`, so shorts open at load don't chime), `load()` posting `{ action: "orders", eventId }`, `usePoll(load, 5000)`, and `run(body)` that posts `{ ...body, eventId }` and shows the answer's `orders`. Drop the hash-scroll effect (lines 439–446): the order is now `order=` in the URL.

```ts
/** Choice D: Pack first in their order, then packing and ready oldest first, then handed over, then cancelled. */
const RANK: Record<CorpOrder["status"], number> = { picking: 1, ready: 1, fulfilled: 2, cancelled: 3 };
function sortOrders(list: CorpOrder[]): CorpOrder[] {
  return [...list].sort(
    (a, b) =>
      (a.packFirst ?? 1e9) - (b.packFirst ?? 1e9) ||
      RANK[a.status] - RANK[b.status] ||
      a.createdAt.localeCompare(b.createdAt)
  );
}
```

Render:
1. `<ShortsBanner shorts={openShorts} />` (the `OpenShort` list built from `orders` the same way as `openShortsOf`; import `openShortsOf` is server-only, so repeat the one-line map here with `shortWhat` from `OrderPanel`).
2. Filters: `SegmentLinks label="Order status"` over `ORDER_STATUSES` with counts after the search (`searched.filter(...)`), `href: corporateHref("orders", { status, q, order })`; `SearchForm placeholder="Company or order code" keep={{ tab: "orders", status: status === "all" ? null : status }}`. The search: `o.company` or `o.code` contains `q`, case ignored.
3. Grid 7 / 5 as Companies. Table `PlainTable head={["Order", "Company", "Status", "Packed", "Boxes"]} min={640}`:
   - Order: `OpenLink` → `corporateHref("orders", { status, q, order: o.code })`.
   - Company, and under it `{plural(open, "open short")}` in red `text-12` when any short is open.
   - Status: `StatusPill tone={ORDER_PILL[o.status]}` `orderStatusText(o)` + `Pack first · {n}` (info) when set.
   - Packed: the order's `Bar` with due, packed, dropped summed over its lines, and its `%` (choice C, computed here as `packedPct` does; repeat the 4-line function, the server one is in a server-only file).
   - Boxes: `boxesText(o.boxes)`.
   - Footer: `{shown.length} of {orders.length} shown · Pack first, then oldest; handed over and cancelled last`.
   - `orders === initial` and empty → `EmptyState title="No corporate order yet."`; filtered to nothing → `EmptyState title="No orders match."`. A load error → `StatusPill tone="expired"` with the message, as today.
4. The open order: `orders.find((o) => o.code === filters.order)` → `<OrderPanel key={o.id} eventId order={o} run={run} reload={load} closeHref={corporateHref("orders", { status, q })} />`.

- [x] **Step 2: `OrderPanel.tsx`** — `"use client"`. Props `{ eventId; order: CorpOrder; run: (body) => Promise<{ ok: boolean; message?: string }>; reload: () => Promise<void>; closeHref: string }`. A `Card`:

1. Head: `{o.code} · {o.company}` (text-18 semibold), under it `{plural(o.runners, "runner")} · {boxesText(o.boxes)}{o.status === "picking" && o.zones.length ? ` · zone ${o.zones.join(", ")}` : ""}`; on the right the status pill and a close link (× icon, `aria-label="Close"`) to `closeHref`.
2. Open order (`picking` or `ready`): `PackFirst` moved from `kit/CorporateOrders.tsx` lines 351–384 unchanged, then `Pack first orders are offered to pickers before the rest.` in `text-12 text-ink-tertiary`.
3. **Items · grey = packed, green = dropped in the zone**: the per-item block of lines 507–538 unchanged (item label and its task pills, then per line `lineName`, `Bar`, `packed of due packed · dropped dropped`), in a `grid-cols-[74px_minmax(0,1fr)_auto]` grid. Move `lineName` (lines 176–178) and `sizeRank` (24–27) with it.
4. **SUPERHERO BIBs** (open orders): `HeroesControl` moved from `kit/CorpHeroes.tsx` lines 7–69 (with `HeroOrder`) into this file, keyed `${o.id}:${o.heroes.due}`, its `onSaved` showing the message under it (green or `text-[#B42318]`) and calling `reload()` when ok. Under the field: `For the company's child runners. {due} due · {packed} packed.`
5. **Shorts** (not cancelled): `OrderShorts` moved from lines 206–345, with the source words from `SHORT_SOURCE[s.source]` (choice N) in place of `"Desk" : "Kit page"`, and `shortWhat` (line 198) moved and exported. Under it: `Close asks why there is no top-up. A top-up box goes out in the next part of the handover.`
6. `o.late > 0`: `{plural(o.late, "runner")} of {o.company} {isn't | aren't} in this order (paid after it was made): they collect at the Expo.`

- [x] **Step 3: Check** — `npx eslint --max-warnings=0` on both files → silent.

---

### Task 9: Handovers tab, panel and photo

**Files:**
- Create: `corporate/HandoversTab.tsx` (server), `corporate/HandoverPanel.tsx` (client), `corporate/HandoverPhoto.tsx` (client)
- Modify: `expo/support/SupportRunnerCard.tsx:8`

- [x] **Step 1: `HandoverPhoto.tsx`** — `"use client"`. Move `HandoverPhotoButton` from `kit/ReceiverControls.tsx` lines 221–251 unchanged (it uses `postKit` from `../kit/ScanInput`, `Button`, `Icon`, `Modal`). Add:

```tsx
/** Choice J: the photo in the panel, asked for when it mounts (key it on the part); a click opens it full size. */
export function HandoverPhotoInline({ handoverId }: { handoverId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [big, setBig] = useState(false);

  useEffect(() => {
    let live = true;
    void postKit<{ url?: string }>({ action: "handover-photo-url", handoverId }).then((res) => {
      if (!live) return;
      if (res.ok && res.url) setUrl(res.url);
      else setError(res.message ?? "Could not open the photo");
    });
    return () => {
      live = false;
    };
  }, [handoverId]);

  if (!url) {
    return (
      <div className="flex h-[200px] items-center justify-center rounded-8 bg-surface-tertiary text-14 text-ink-tertiary">
        {error ?? "Loading the photo…"}
      </div>
    );
  }
  return (
    <>
      <button type="button" onClick={() => setBig(true)} className="block w-full overflow-hidden rounded-8" aria-label="Open the photo full size">
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from a private bucket */}
        <img src={url} alt="Receiver with the boxes at handover" className="h-[200px] w-full object-cover" />
      </button>
      <Modal open={big} onClose={() => setBig(false)} title="Handover photo" icon="image" width={720}>
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from a private bucket */}
        <img src={url} alt="Receiver with the boxes at handover" className="mx-auto max-h-[70vh] rounded-8" />
      </Modal>
    </>
  );
}
```

In `SupportRunnerCard.tsx` line 8: `from "../../kit/ReceiverControls"` → `from "../../corporate/HandoverPhoto"`.

- [x] **Step 2: `HandoversTab.tsx`** (server). Props `{ data: HandoversPage; filters: { check: CheckKey; q: string; part: string | null } }`.

1. Filters: `SegmentLinks label="Check"` over `CHECKS` (`href: corporateHref("handovers", { check, q, part })`); `SearchForm placeholder="Company, order code or receiver" keep={{ tab: "handovers", check: check === "all" ? null : check }}`.
2. Under them: `Every part handed over at the handover desk, newest first: {plural(parts, "part")} to {plural(companies, "company", "companies")}, {plural(boxes, "box", "boxes")}. A part is every box of the order that was in its zone at the time. The last part marks the order's runners collected.` and `Updated {data.updatedAt}`.
3. Grid 7 / 5. `PlainTable head={["When", "Company", "Part", "Boxes", "Receiver", "Check"]} right={[3]} min={660}`: When = `OpenLink` → `corporateHref("handovers", { check, q, part: r.id })`; Company with the code under it (`text-12 text-ink-tertiary`); Part; Boxes; Receiver; Check = `StatusPill tone="active"` **OTP** / `tone="warning"` **Admin override** / `tone="pending"` **Not checked**. Empty: `EmptyState title={data.totals.parts ? "No handovers match." : "Nothing handed over yet."}`. Footer: `data.waiting.length` → `Ready orders not yet collected: {data.waiting.join(", ")}.`; else `No order is waiting in a zone.`
4. `data.open` → `<HandoverPanel key={data.open.id} h={data.open} closeHref={corporateHref("handovers", { check, q })} />` (sticky, `lg:col-span-5`).

- [x] **Step 3: `HandoverPanel.tsx`** — `"use client"` (it holds the photo). A `Card`:

1. Head: `{h.company} · {h.part}`, under it `{h.code} · {h.at} · {plural(h.boxes, "box", "boxes")}`; the check pill and the close link on the right.
2. `h.hasPhoto` → `<HandoverPhotoInline handoverId={h.id} />`; else the grey 200 px block `No photo for this handover`.
3. A `<dl>` (`grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-14`): **Receiver** `{h.receiver} · mobile ending {h.mobileLast4}`; **Check** `{h.checkText}`; **Handed by** `{h.handedBy}`; **Order after** `{h.after}`.
4. **Boxes in this part**: one row per `h.list` item, grid `grid-cols-[74px_minmax(0,1fr)_48px]`: code (font-medium), what, zone (right, tertiary).
5. **Shorts on this order** (choice H): `No short reported.` when none; else per short `Short: {shortWhat(s)}` (red when open), `{SHORT_SOURCE[s.source]} · {IST.format(new Date(s.reportedAt))}`, and its state (`Open`, `Topped up` / `Top-up packing`, `Closed: {reason}`). Then a link **Open in Orders** → `corporateHref("orders", { order: h.code })`.

- [x] **Step 4: Check** — `npx tsc --noEmit` → no output (all four tabs exist now: the page compiles). `npx eslint --max-warnings=0` on the five files of Tasks 5–9 and `expo/support/SupportRunnerCard.tsx` → silent.

---

### Task 10: The Kit page goes; sidebar, links and words

**Files:**
- Rewrite: `kit/page.tsx`
- Delete: `kit/KitControls.tsx`, `kit/ReceiverControls.tsx`, `kit/CorporateOrders.tsx`, `kit/CorpHeroes.tsx`, `kit/CorpHeroesCard.tsx`
- Modify: `src/lib/kit.ts`, `src/lib/corporate.ts`, `src/lib/corporate-handover.ts`, `src/lib/corporate-shared.ts`, `src/app/api/admin/kit/expo/route.ts`, `src/app/api/admin/kit/corporate/route.ts`, `AdminShell.tsx`, `kit/floor/CorpBoard.tsx`, `kit/labels/page.tsx`, `kit/handover/ReceiverCheck.tsx`, `kit/handover/ShortForm.tsx`, `expo/OverviewTab.tsx`

- [x] **Step 1: The redirect** (`kit/page.tsx`, the whole file)

```ts
import { redirect } from "next/navigation";

/** The Kit page became Corporate (11 Dec, docs/corporate-page-design.md section 2.3). Station URLs under /admin/kit stay. */
export default function KitPage() {
  redirect("/admin/corporate");
}
```

- [x] **Step 2: Delete the moved files**

```bash
cd "e:/GitHub/Cloned Repo/TGCG/src/app/(app)/admin/(protected)/kit"
git rm KitControls.tsx ReceiverControls.tsx CorporateOrders.tsx CorpHeroes.tsx CorpHeroesCard.tsx
```

- [x] **Step 3: Dead loaders and the API action**
  - `src/lib/kit.ts`: delete `getKitOverview` (lines 194–208) if `grep -rn "getKitOverview" src` finds only it.
  - `src/lib/corporate.ts`: delete `loadCorpOrderCodes` (lines 526–538).
  - `src/lib/corporate-handover.ts`: delete `loadCorpHandoverInfo` (lines 240–295) and `CorpHandoverInfo` from its import; in the header comment, "The Kit page's info (full receiver mobiles) and" → "The exceptions desk's per-runner status is"; tidy the sentence.
  - `src/lib/corporate-shared.ts`: delete `CorpHandoverInfo` (lines 300–310).
  - `src/app/api/admin/kit/expo/route.ts`: delete the `corp-hero-orders` schema line (168), its entry in the support-roles list (247) and its `case` (726–734). Keep `loadCorpOrders`' import if `corp-heroes` or anything else still uses it; else remove it.
  - Run `grep -rn "getKitOverview\|loadCorpOrderCodes\|loadCorpHandoverInfo\|CorpHandoverInfo\|corp-hero-orders\|KitControls\|ReceiverControls\|CorporateOrders\|CorpHeroes" src` → no hits.

- [x] **Step 4: Sidebar** (`AdminShell.tsx`, choice O)

```ts
// Corporate's, Expo's and the floor's stations sit under them (indented in the expanded sidebar). Handover desk is
// Corporate's; Desk and Support desk are Expo's; Picker and Labels serve both flows and sit under Floor board.
// Configuration goes below the divider.
const NAV: NavEntry[] = [
  { key: "dashboard", label: "Dashboard", href: "/admin", icon: "dashboard" },
  { key: "registrations", label: "Registrations", href: "/admin/registrations", icon: "registrations" },
  { key: "inventory", label: "Inventory", href: "/admin/inventory", icon: "package" },
  { key: "corporate", label: "Corporate", href: "/admin/corporate", icon: "kit" },
  { key: "corporate-handover", label: "Handover desk", href: "/admin/kit/handover", icon: "handover", sub: true },
  { key: "expo", label: "Expo", href: "/admin/expo", icon: "userCheck" },
  { key: "expo-desk", label: "Desk", href: "/admin/kit/desk", icon: "qr", sub: true },
  { key: "expo-support", label: "Support desk", href: "/admin/expo?tab=support", icon: "warning", sub: true },
  { key: "floor", label: "Floor board", href: "/admin/kit/floor", icon: "eye" },
  { key: "floor-picker", label: "Picker", href: "/admin/kit/picker", icon: "package", sub: true },
  { key: "floor-labels", label: "Labels", href: "/admin/kit/labels", icon: "label", sub: true },
];

/** Pages with no item of their own that belong to one (choice O): the expo TV, opened from Expo's header. */
const ALIAS: Record<string, string> = { "/admin/kit/tv": "expo" };
```

In `activeKeyFor`, first line: `const alias = Object.entries(ALIAS).find(([p]) => pathname === p || pathname.startsWith(`${p}/`)); if (alias) return alias[1];`. Update the `toNavItems` comment: "Sub-pages are indented under their item".

- [x] **Step 5: The Corporate board's links** (`kit/floor/CorpBoard.tsx`, proposal 5)

Line 25: `const KIT_ORDERS = "/admin/kit#corporate-orders";` → `const PACKING_ORDERS = "/admin/corporate?tab=orders&status=picking";` (and its use on line 105). Line 227: `` href={`/admin/kit#order-${s.order.code}`} `` → `` href={`/admin/corporate?tab=orders&order=${encodeURIComponent(s.order.code)}`} ``. Line 20's comment: "open the Kit page's corporate orders" → "open Corporate → Orders".

- [x] **Step 6: Words**
  - `kit/labels/page.tsx` lines 191–195: drop `{" "}<Link href="/admin/kit" …>Back to kit</Link>`; remove the `Link` import if nothing else uses it.
  - `kit/handover/ReceiverCheck.tsx` line 187: `ask an admin to add one on the Kit page.` → `ask an admin to add one on Corporate → Companies.`
  - `kit/handover/ShortForm.tsx` line 11 comment: `the Kit page` → `the Corporate page's Orders`.
  - `expo/OverviewTab.tsx` line 117: `corporate runners are on Kit` → `corporate runners are on Corporate`.
  - `src/app/api/admin/kit/corporate/route.ts` lines 37 and 160 comments: `the Kit page` → `the Corporate page`.
  - `src/lib/expo.ts` line 1241 comment: `its own card on the Kit page` → `its own tab on the Corporate page`.
  - Run `grep -rn "Kit page\|/admin/kit\"\|/admin/kit#\|Back to kit" src` → no hits.

- [x] **Step 7: Check** — `npx tsc --noEmit` → no output; eslint on every file of this task that still exists → silent.

---

### Task 11: Whole checks

- [x] **Step 1:** `npx tsc --noEmit` → no output.
- [x] **Step 2:** `npx eslint --max-warnings=0 $(git diff --name-only HEAD -- src) $(git ls-files --others --exclude-standard src)` (only files that exist) → silent.
- [x] **Step 3:** `npx next build --webpack` → succeeds; the route table lists `/admin/corporate` as dynamic (ƒ) and `/admin/kit` (now a redirect) as dynamic.
- [x] **Step 4:** `git ls-files --eol` on every new and changed file → `w/lf`.

---

### Task 12: Browser checks (read only)

`http://localhost:3000` (never 127.0.0.1), admin signed in by the user. Production database: never press Make expo / Make corporate, Create order, Add, Remove → Remove, Make code, Pack first / Unmark, Save (SUPERHERO), Report short → submit, Make top-up, Close short.

1. Sidebar: Dashboard, Registrations, Inventory, **Corporate** (Handover desk), **Expo** (Desk, Support desk), **Floor board** (Picker, Labels). Active: Corporate on every tab; Handover desk on `/admin/kit/handover`; Expo on `/admin/kit/tv`; Floor board on `/admin/kit/floor` (both boards); Picker, Labels, Desk, Support desk on theirs.
2. Redirect: `/admin/kit` → `/admin/corporate`. `?tab=nonsense` → Overview. `/admin/kit/stock`, `/exceptions`, `/special`, `/counter` still redirect as before.
3. Header: Open handover desk and Corporate board open their pages; badges Companies, Orders, Handovers match the tabs' totals.
4. Overview: the four figures against Orders and Companies (Orders made = corporate companies with a live order; Handed over boxes = the Orders tab's sums); Packing by item against the sum of the order panels' lines; each Ready check opens its page; By company least ready first, 8 rows, the link to Companies. No runner names.
5. Companies: each switch value and count; search; paging (if more than 50); open an expo company (no Order, no Receivers), a corporate company with no order (the preview, Create order on or off with the reason), one with an order (Open in Orders), one handed over (parts with Photo → Handovers on that part). Receivers show `mobile ending ####` only: check in DevTools → Network that the page's RSC payload holds no 10-digit receiver mobile. Open **Add receiver** and **Make code** forms and close them without submitting; Remove → **Keep**.
6. Orders: switch and counts; search a code and a company; open an order: items, task pills, Pack first button present (not pressed), SUPERHERO field, shorts with their source words; the list refreshes every 5 s (Network); Close (×) keeps the filters.
7. Handovers: switch, search a receiver; open a part: the photo loads, a click opens it full size; Check text, Handed by (no full email), Order after, boxes with contents and zones, Shorts on this order with Open in Orders.
8. Corporate board (`/admin/kit/floor?board=corporate`): **Pack first order** opens Orders filtered to Packing; a **Make top-up** link (if a short is open) opens that order's panel.
9. Labels page: no "Back to kit". Expo Overview: "corporate runners are on Corporate".
10. Phone width (390 px): the tabs scroll, the panels stack under their lists, tables scroll inside their cards.
11. Console: no errors on any tab.

Anything that writes only with the user's yes, on a test company, with a cleanup SQL file for what it leaves (no temp tables).

---

### Task 13: Commit and push (after the user's yes)

- [x] **Step 1:** Show `git status` and the diff summary; ask the user.
- [x] **Step 2:** `git fetch` and check `git log HEAD..origin/main --oneline`; if main moved, `git pull --rebase` and run Task 11 Steps 1–3 again.
- [x] **Step 3:** Commit (the `git rm`s are staged already):

```bash
git add docs/corporate-page-design.md docs/corporate-page-plan.md \
  "src/app/(app)/admin/(protected)/corporate" \
  "src/app/(app)/admin/(protected)/kit" \
  "src/app/(app)/admin/(protected)/expo/OverviewTab.tsx" \
  "src/app/(app)/admin/(protected)/expo/support/SupportRunnerCard.tsx" \
  "src/app/(app)/admin/(protected)/AdminShell.tsx" \
  src/app/api/admin/kit/expo/route.ts src/app/api/admin/kit/corporate/route.ts \
  src/lib/corporate-page.ts src/lib/corporate.ts src/lib/corporate-shared.ts src/lib/corporate-handover.ts src/lib/kit.ts src/lib/expo.ts
git commit -m "Corporate page /admin/corporate (Overview, Companies, Orders, Handovers) out of Kit; /admin/kit redirects; sidebar: Corporate above Expo, Floor board in Kit's place; receivers show the last 4 digits only

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

## Spec coverage

| Spec | Task |
|---|---|
| 1 why; 2.1 page, admins only | 5 |
| 2.2 tab and params in the URL | 2, 5 |
| 2.3 redirect `/admin/kit` | 10 |
| 2.4 sidebar (Corporate above Expo) | 10 |
| 2.5 TV lights Expo | 10 |
| 2.6 header opens the stations | 5 |
| 3 frame, badges, shorts banner, master-detail | 5, 6, 8 |
| 4.1 Overview | 3, 6 |
| 4.2 Companies and the company panel | 4, 7 |
| 4.3 Orders and the order panel, 5 s poll | 1, 8 |
| 4.4 Handovers and the part panel | 4, 9 |
| 5 data, no migration; `runners`; last 4 only | 1, 3, 4 |
| 6 what leaves Kit; `corp-hero-orders` | 10 |
| 7 links and words | 1 (choice N), 10 |
| 8 the five proposals | 7 (1), 8 (2), 10 (3, 5), 4 (4) |
| 9 open questions 1–7 | 4 (1, 3), 9 (2), 8 and choice K (4), 7 (5), 7 and choice L (6), 10 (7) |
| 10 what stays; privacy; no `window.confirm`; codes not monospace | throughout; checked in 12 |
| 11 code shape | file map |
| 12 checks | 11, 12 |

## Progress

| Date | Done |
|---|---|
| 11 Dec | Design approved (all recommended; Corporate above Expo). Plan written |
| 11 Dec | Plan approved (all choices as written). Tasks 1–11 built: tsc, eslint and `next build --webpack` clean, files LF. Extra: the new files' comments say "the old Kit page"; the Other route's comment says "Corporate page rows" |
| 11 Dec | Task 12 read only on localhost:3000: checks 1, 2, 3, 9, 10, 11 passed; 4–7 only as empty states (production has 43 companies, all Expo, no corporate order or handover yet); 8: Pack first order → Orders on Packing (no open short, so no Make top-up link). Nothing written |
| 11 Dec | Task 13: committed and rebased onto 3 Raipur commits (no overlap); tsc, eslint, build clean again; PUSHED f4009db |
