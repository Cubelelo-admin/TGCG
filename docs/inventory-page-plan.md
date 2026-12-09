# Inventory page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Kit → Stock & desks (`/admin/kit/stock`) with its own admin page, **Inventory** (`/admin/inventory`), with five tabs in the URL (Overview, Inbound, Desks, Storage, Items & codes). Inbound runs inside the page, and Correct becomes admin-only.

**Architecture:** One server page reads `?tab=` (and `?list=` on Storage), loads only that tab's data, and renders one client component per tab. Every write uses the API actions that exist today. On success the client calls `router.refresh()`, so the server reloads the tab's data, with no local copies to keep in sync. One print context, `InventoryPrintProvider`, holds this browser's print station and the labels sent from any tab. The header's compact picker reads that context, and so do the tables' Print buttons and the Inbound tab. `InboundStation` takes a `surface` prop: `"volunteer"` is the phone screen on `/v`, and `"admin"` is the laptop layout on the Inventory page. No migration.

**Tech Stack:** Next.js 16 App Router (`searchParams` is a Promise; `redirect` from `next/navigation`), React client components, Tailwind v4, Dock design system (`@/components/ds`), the existing `/api/admin/kit/inventory` and `/api/admin/kit/expo` routes.

**Spec:** `docs/inventory-page-design.md` (approved 9 Dec 2026). Mockup: https://claude.ai/artifact/RHKNzqKnwjNmu37V3gpAXs

**Testing note:** this repo has no JS test runner, and the user does not want one added for this. Each task is checked with `npx tsc --noEmit` and targeted `npx eslint`. The whole change then gets `npx next build --webpack` and browser checks on `http://localhost:3000`. That server talks to the **production** database: no Set, Save, Add, Make or Put away without the user's yes.

**Commits:** one commit at the end (Task 10), and only after the user's yes. Never stage `.env.local`, `.taste-skill/`, `shots/` or `.playwright-mcp/`.

---

## File map

Paths are relative to `src/app/(app)/admin/(protected)/` unless they start with `src/` or `docs/`.

| File | What |
|---|---|
| Create `inventory/tabs.ts` | `TABS`, `LISTS`, `parseTab`, `parseList`, `inventoryHref` (server and client safe) |
| Create `inventory/useAction.ts` | `int`, `num`, `useAction("inventory" \| "expo")`: run, banner, `router.refresh()` on ok |
| Create `inventory/ui.tsx` | `NEED_0046`, `NEED_0050`, `NotReady`, `PlainTable`, `TD` |
| Create `inventory/print.tsx` | `InventoryPrintProvider`, `useInventoryPrint`, `InventoryPrintPicker`, `PrintActions`, `RowPrint` |
| Create `inventory/overview.ts` | Pure: `overviewFigures`, `waitingText` |
| Create `inventory/OverviewTab.tsx` | Four figures, Retail need (Change spare %), Stock boxes in store |
| Create `inventory/InboundTab.tsx` | Mounts `InboundStation surface="admin"` with the page's print jobs |
| Create `inventory/DesksTab.tsx` | Box tiles with Recount; Desks (Change desks → Set up desks → InlineConfirm); Box sizes and alert (Edit) |
| Create `inventory/StorageTab.tsx` | Locations / Zones / BIB folders switch; one card each with print and add panels |
| Create `inventory/ItemsTab.tsx` | Items table with row Edit; Item codes tiles + scan |
| Create `inventory/page.tsx` | Server: frame, tab bar, per-tab loading |
| Rewrite `kit/stock/page.tsx` | Redirect to `/admin/inventory`, keeping a valid `?tab=` |
| Delete `kit/stock/InventoryAdmin.tsx`, `kit/stock/StockAdmin.tsx` | Logic moved into the tabs |
| Modify `kit/inventory-client.ts` | `export type PrintJobs` |
| Modify `kit/print/PrintPicker.tsx` | `compact` variant for the page header |
| Modify `kit/inbound/PackingList.tsx` | `MadeList` gets `wide` + Reprint; `onCodes` replaces its own made list; `WIDE_GRID`; reprint wording |
| Modify `kit/inbound/InboundStation.tsx` | `surface`, `printJobs`; steps per surface; reprint by prefix; wide Create / Put away; /v Reprint a label |
| Modify `kit/inbound/MakeKits.tsx` | `wide`; `OpenBuilds` extracted; reprint wording |
| Modify `src/app/api/admin/kit/inventory/route.ts` | `stock-correct` moves from INBOUND to ADMIN_ONLY |
| Modify `src/app/(app)/v/VolunteerApp.tsx` | Inbound hint: "…and reprint a label." |
| Modify `AdminShell.tsx` | NAV: Inventory between Registrations and Kit |
| Modify `kit/page.tsx` | Stock & desks button removed |
| Modify `kit/desk/DeskStation.tsx`, `kit/floor/FloorBoard.tsx`, `kit/floor/CorpBoard.tsx`, `kit/labels/page.tsx` | "Stock & desks" → "Inventory" wording |

All files are LF. Keep them LF.

---

### Task 1: Correct is admin-only on the server

**Files:**
- Modify: `src/app/api/admin/kit/inventory/route.ts:137-170`

- [ ] **Step 1: Move `stock-correct` into ADMIN_ONLY**

Replace:

```ts
/** Admins only: setup, and from 0050 moving a box between Retail and Corporate, the spare, 0047's For expo flag. */
const ADMIN_ONLY = new Set<Action>([
  "inv-setup",
  "item-save",
  "tshirt-learn",
  "hero-learn",
  "locations-add",
  "zones-add",
  "folder-size",
  "stock-retail",
  "retail-spare",
  "stock-expo",
]);
```

with:

```ts
/**
 * Admins only: setup, and from 0050 moving a box between Retail and Corporate, the spare, 0047's For expo flag. From
 * 9 Dec (docs/inventory-page-design.md, section 5) a count correction too: Correct is on the Inventory page only.
 */
const ADMIN_ONLY = new Set<Action>([
  "inv-setup",
  "item-save",
  "tshirt-learn",
  "hero-learn",
  "locations-add",
  "zones-add",
  "folder-size",
  "stock-retail",
  "stock-correct",
  "retail-spare",
  "stock-expo",
]);
```

and in `INBOUND` delete the line `  "stock-correct",` (keep `"stock-lookup"` and `"print-send"`, which Reprint a label uses).

- [ ] **Step 2: Type-check**

Run: `npx tsc --noEmit`
Expected: no output (exit 0).

---

### Task 2: Shared modules (tabs, actions, table, figures)

**Files:**
- Create: `inventory/tabs.ts`, `inventory/useAction.ts`, `inventory/ui.tsx`, `inventory/overview.ts`

- [ ] **Step 1: Write `inventory/tabs.ts`**

```ts
/**
 * The Inventory page's tabs (docs/inventory-page-design.md, section 2): the tab, and on Storage the list, live in the
 * URL. No tab or an unknown one is Overview; no list or an unknown one is Locations. Safe on the server and the client.
 */
export const TABS = [
  { key: "overview", label: "Overview" },
  { key: "inbound", label: "Inbound" },
  { key: "desks", label: "Desks" },
  { key: "storage", label: "Storage" },
  { key: "items", label: "Items & codes" },
] as const;
export type TabKey = (typeof TABS)[number]["key"];

export const LISTS = ["locations", "zones", "folders"] as const;
export type ListKey = (typeof LISTS)[number];

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function parseTab(v: string | string[] | undefined): TabKey {
  const s = first(v);
  return TABS.find((t) => t.key === s)?.key ?? "overview";
}

export function parseList(v: string | string[] | undefined): ListKey {
  const s = first(v);
  return LISTS.find((l) => l === s) ?? "locations";
}

/** "/admin/inventory", "/admin/inventory?tab=desks", "/admin/inventory?tab=storage&list=zones". */
export function inventoryHref(tab: TabKey = "overview", list: ListKey = "locations"): string {
  if (tab === "overview") return "/admin/inventory";
  if (tab === "storage" && list !== "locations") return `/admin/inventory?tab=storage&list=${list}`;
  return `/admin/inventory?tab=${tab}`;
}
```

- [ ] **Step 2: Write `inventory/useAction.ts`**

```ts
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { alertFrom, type Alert } from "../kit/ScanInput";
import { postExpo } from "../kit/expo-client";
import { postInventory } from "../kit/inventory-client";

/** A whole number from a text field, or null when it isn't one. */
export const int = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);
/** A number (decimals allowed) from a text field, or null. */
export const num = (v: string) => (/^\d+(\.\d+)?$/.test(v.trim()) ? Number(v.trim()) : null);

export type Action = ReturnType<typeof useAction>;

/**
 * Runs one admin action on the inventory API (0046+) or the expo API (desks, counts, box sizes), shows its answer as
 * a banner, and on ok reloads the tab's server data (router.refresh), so every card shows what the database holds.
 */
export function useAction(api: "inventory" | "expo") {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<Alert | null>(null);

  async function run(body: Record<string, unknown>) {
    setBusy(true);
    const res = api === "expo" ? await postExpo(body) : await postInventory(body);
    setBusy(false);
    setAlert(alertFrom(res.ok, res.message ?? (res.ok ? "Done" : "Failed")));
    if (res.ok) router.refresh();
    return res;
  }

  return { busy, alert, setAlert, run };
}
```

- [ ] **Step 3: Write `inventory/ui.tsx`**

```tsx
import type { ReactNode } from "react";
import { Card, EmptyState } from "@/components/ds";

export const NEED_0046 = "Run migration 0046 first: the inventory tables aren't in the database yet.";
export const NEED_0050 = "Run migration 0050 first: the Retail need isn't in the database yet.";

/** A tab whose tables aren't in the database yet. */
export function NotReady({ title = NEED_0046 }: { title?: string }) {
  return (
    <Card>
      <EmptyState title={title} />
    </Card>
  );
}

/** A body cell's padding (PlainTable rows). */
export const TD = "py-2.5 pr-3 align-middle last:pr-0";

/**
 * A plain table: the head cells, then the rows (each <tr> with TD cells). Columns in `right` are right-aligned.
 * `scroll`: a long list scrolls inside the card, the head stays put. `min`: the width below which it scrolls sideways.
 */
export function PlainTable({
  head,
  right = [],
  scroll = false,
  min = 480,
  children,
}: {
  head: string[];
  right?: number[];
  scroll?: boolean;
  min?: number;
  children: ReactNode;
}) {
  return (
    <div className={`overflow-x-auto ${scroll ? "max-h-[560px] overflow-y-auto" : ""}`}>
      <table className="w-full text-left text-14" style={{ minWidth: min }}>
        <thead className="sticky top-0 bg-white">
          <tr className="border-b border-line text-12 text-ink-tertiary">
            {head.map((h, i) => (
              <th key={`${i}-${h}`} className={`py-2 pr-3 font-medium last:pr-0 ${right.includes(i) ? "text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line-secondary">{children}</tbody>
      </table>
    </div>
  );
}
```

- [ ] **Step 4: Write `inventory/overview.ts`**

```ts
import type { StockBox } from "@/lib/expo";
import type { BibFolder, StockLine, TshirtCode } from "@/lib/inventory";
import { retailRow, retailState, type RetailBoard } from "@/lib/inventory-shared";

/** The Overview tab's four figures (spec 4.1). Pure: the page passes what it loaded. */
export interface OverviewFigures {
  /** Kits made for Retail against the expo need; null before migration 0050. */
  kits: { made: number; need: number; state: string } | null;
  /** Desk and floor boxes (TS-, BAG-, KID-) below their alert level. */
  low: { count: number; total: number; codes: string[] };
  /** Stock boxes made but not put away, and BIB folders with no location. */
  waiting: { boxes: number; folders: number };
  /** What has no code yet: "T-shirt M", and "SUPERHERO BIB" when the event has KID- stacks and it isn't learned. */
  learn: string[];
}

export function overviewFigures(d: {
  retail: RetailBoard | null;
  desk: StockBox[];
  stock: StockLine[];
  folders: BibFolder[];
  codes: TshirtCode[];
  heroCode: string | null;
}): OverviewFigures {
  const kit = d.retail ? retailRow(d.retail, "kit", null) : undefined;
  const made = kit?.have ?? 0;
  const need = kit?.need ?? 0;
  const low = d.desk.filter((b) => b.count < b.threshold);
  const hasHero = d.desk.some((b) => b.kind === "superhero");
  return {
    kits: d.retail ? { made, need, state: retailState({ need, have: made }).text } : null,
    low: { count: low.length, total: d.desk.length, codes: low.map((b) => b.code) },
    waiting: {
      boxes: d.stock.reduce((n, s) => n + s.waitingBoxes, 0),
      folders: d.folders.filter((f) => !f.location).length,
    },
    learn: [...d.codes.filter((c) => !c.code).map((c) => `T-shirt ${c.size}`), ...(hasHero && !d.heroCode ? ["SUPERHERO BIB"] : [])],
  };
}

/** "6 stock boxes · 2 BIB folders", "1 stock box", "All put away". */
export function waitingText(w: OverviewFigures["waiting"]): string {
  const parts = [
    w.boxes > 0 ? `${w.boxes} stock ${w.boxes === 1 ? "box" : "boxes"}` : "",
    w.folders > 0 ? `${w.folders} BIB ${w.folders === 1 ? "folder" : "folders"}` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "All put away";
}
```

- [ ] **Step 5: Type-check and lint**

Run: `npx tsc --noEmit` then `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/inventory"`
Expected: both silent.

---

### Task 3: Print: the shared context and a compact picker

**Files:**
- Modify: `kit/inventory-client.ts` (end of file)
- Modify: `kit/print/PrintPicker.tsx` (whole file)
- Create: `inventory/print.tsx`

- [ ] **Step 1: Export the jobs type**

In `kit/inventory-client.ts`, directly after the closing `}` of `usePrintJobs`, add:

```ts
/** What usePrintJobs gives: the sent labels, the clock they are judged by, and add. */
export type PrintJobs = ReturnType<typeof usePrintJobs>;
```

- [ ] **Step 2: Rewrite `kit/print/PrintPicker.tsx` with a `compact` variant**

```tsx
"use client";

import { useState } from "react";
import { Button, Icon, StatusPill } from "@/components/ds";
import type { PrintStationInfo } from "@/lib/inventory";
import { clock, jobLine, postInventory, usePrintStation, type SentJob } from "../inventory-client";
import { usePoll } from "../expo-client";

/**
 * Which print station this phone sends labels to ("Prints on P1 · online", Change), and the last labels sent from
 * here with their state. The choice is remembered on the phone (usePrintStation). compact: one line for a page
 * header (the Inventory page) with "N printing"; the stations and the sent labels open in a panel under it.
 */
export default function PrintPicker({
  eventId,
  jobs,
  now,
  className = "",
  compact = false,
}: {
  eventId: string;
  /** From usePrintJobs: the labels sent from this screen, newest first. */
  jobs: SentJob[];
  now: number;
  className?: string;
  compact?: boolean;
}) {
  const [station, setStation] = usePrintStation();
  const [stations, setStations] = useState<PrintStationInfo[] | null>(null);
  const [open, setOpen] = useState(false);

  usePoll(async () => {
    const res = await postInventory<{ stations?: PrintStationInfo[] }>({ action: "print-stations", eventId });
    if (res.ok && res.stations) setStations(res.stations);
  }, open ? 3000 : 10_000);

  const mine = stations?.find((s) => s.name === station) ?? null;
  const shown = jobs.slice(0, 5);
  const waiting = jobs.filter((j) => j.status !== "printed").length;
  const late = jobs.some((j) => jobLine(j, now).tone === "late");

  const where = station ? (
    <>
      Prints on <span className="font-mono font-semibold">{station}</span>
      {stations && (
        <span className={mine?.online ? "text-on-tint-green" : "text-[#B42318]"}>
          {" · "}
          {mine?.online ? "online" : mine ? `offline, last seen ${clock(mine.lastSeenAt)}` : "not set up"}
        </span>
      )}
    </>
  ) : (
    <span className="font-semibold text-[#B54708]">Pick a print station</span>
  );

  const toggle = (
    <Button size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
      {open ? "Close" : station ? "Change" : "Pick"}
    </Button>
  );

  const choices =
    stations === null ? (
      <p className="text-14 text-ink-muted">Loading…</p>
    ) : stations.length === 0 ? (
      <p className="text-14 text-ink-muted">No print station yet: open the print station page on the laptop first.</p>
    ) : (
      <ul className="flex flex-col gap-2">
        {stations.map((s) => (
          <li key={s.name}>
            <button
              type="button"
              onClick={() => {
                setStation(s.name);
                setOpen(false);
              }}
              className={`flex w-full items-center gap-3 rounded-8 border px-3 py-2.5 text-left ${
                s.name === station ? "border-dark bg-surface-secondary" : "border-line bg-white"
              } ${s.online ? "" : "opacity-60"}`}
            >
              <span className="font-mono text-18 font-semibold text-ink">{s.name}</span>
              <span className={`flex-1 text-14 ${s.online ? "text-on-tint-green" : "text-ink-tertiary"}`}>
                {s.online ? "online" : `last seen ${clock(s.lastSeenAt)}`}
              </span>
              {s.name === station && <Icon name="check" size={18} className="text-ink" />}
            </button>
          </li>
        ))}
      </ul>
    );

  const sent = shown.length > 0 && (
    <ul className="mt-3 divide-y divide-line-secondary border-t border-line-secondary">
      {shown.map((j) => {
        const l = jobLine(j, now);
        return (
          <li key={j.id} className="flex items-center gap-3 py-1.5 text-14">
            <span className="font-mono font-semibold text-ink">{j.ref}</span>
            <span
              className={`min-w-0 flex-1 text-right ${
                l.tone === "done" ? "text-on-tint-green" : l.tone === "late" ? "font-semibold text-[#B42318]" : "text-ink-tertiary"
              }`}
            >
              {l.text}
            </span>
          </li>
        );
      })}
    </ul>
  );

  if (compact) {
    return (
      <div className={`relative ${className}`}>
        <div className="flex items-center gap-2 rounded-8 border border-line bg-white py-1 pl-3 pr-1">
          <Icon name="print" size={16} className="shrink-0 text-ink-tertiary" />
          <p className="whitespace-nowrap text-14 text-ink">{where}</p>
          {waiting > 0 && <StatusPill tone={late ? "expired" : "info"}>{late ? "Not answering" : `${waiting} printing`}</StatusPill>}
          {toggle}
        </div>
        {open && (
          <div className="absolute right-0 top-full z-30 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-12 border border-line bg-white p-3 shadow-card">
            {choices}
            {sent}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`rounded-12 border border-line bg-white p-3 ${className}`}>
      <div className="flex items-center gap-3">
        <Icon name="print" size={20} className="shrink-0 text-ink-tertiary" />
        <p className="min-w-0 flex-1 text-14 text-ink">{where}</p>
        {toggle}
      </div>
      {open && <div className="mt-3 border-t border-line-secondary pt-3">{choices}</div>}
      {sent}
    </div>
  );
}
```

(The phone layout is unchanged: same row, same panel, same sent list.)

- [ ] **Step 3: Write `inventory/print.tsx`**

```tsx
"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import Link from "next/link";
import { Button, Icon, buttonClass } from "@/components/ds";
import type { PrintKind } from "@/lib/inventory-shared";
import { alertFrom, type Alert } from "../kit/ScanInput";
import PrintPicker from "../kit/print/PrintPicker";
import { postInventory, usePrintJobs, usePrintStation, type PrintJobs } from "../kit/inventory-client";

/** Sends labels of one kind to this browser's print station; the answer as an alert. */
export type Send = (kind: PrintKind, refs: string[]) => Promise<Alert>;

interface InventoryPrint {
  eventId: string;
  print: PrintJobs;
  send: Send;
}

const PrintContext = createContext<InventoryPrint | null>(null);

/**
 * One print station for the whole Inventory page (spec section 3). The header's picker, every tab's Print buttons
 * and the Inbound tab share this browser's station (tgcg-print-station) and one list of sent labels.
 */
export function InventoryPrintProvider({ eventId, children }: { eventId: string; children: ReactNode }) {
  const print = usePrintJobs(eventId);
  const [station] = usePrintStation();

  const send: Send = async (kind, refs) => {
    if (!station) return { tone: "warn", title: "Pick a print station first", text: "Or print an A4 sheet from the Labels page." };
    if (refs.length === 0) return { tone: "warn", title: "Nothing to print" };
    const res = await postInventory<{ jobs?: { id: string; ref: string }[] }>({ action: "print-send", eventId, station, kind, refs });
    if (res.ok && res.jobs) print.add(res.jobs);
    return alertFrom(res.ok, res.message ?? (res.ok ? "Sent" : "Try again"));
  };

  return <PrintContext.Provider value={{ eventId, print, send }}>{children}</PrintContext.Provider>;
}

export function useInventoryPrint(): InventoryPrint {
  const value = useContext(PrintContext);
  if (!value) throw new Error("useInventoryPrint outside InventoryPrintProvider");
  return value;
}

/** The header's print station picker (compact), with the labels sent from every tab. */
export function InventoryPrintPicker() {
  const { eventId, print } = useInventoryPrint();
  return <PrintPicker eventId={eventId} jobs={print.jobs} now={print.now} compact />;
}

/** Print N labels (to the station) / A4 sheet / A6 labels, for one label kind. type: the Labels page's ?type=. */
export function PrintActions({
  kind,
  type,
  refs,
  setAlert,
}: {
  kind: PrintKind;
  type: string;
  refs: string[];
  setAlert: (a: Alert) => void;
}) {
  const { send } = useInventoryPrint();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button
        size="sm"
        disabled={busy || refs.length === 0}
        onClick={async () => {
          setBusy(true);
          setAlert(await send(kind, refs));
          setBusy(false);
        }}
      >
        <Icon name="print" size={14} />
        Print {refs.length === 1 ? "1 label" : `${refs.length} labels`}
      </Button>
      <Link href={`/admin/kit/labels?type=${type}&format=a4`} className={buttonClass({ variant: "outline", size: "sm" })}>
        A4 sheet
      </Link>
      <Link href={`/admin/kit/labels?type=${type}&format=a6`} className={buttonClass({ variant: "outline", size: "sm" })}>
        A6 labels
      </Link>
    </>
  );
}

/** One row's Print button. */
export function RowPrint({ kind, code, setAlert }: { kind: PrintKind; code: string; setAlert: (a: Alert) => void }) {
  const { send } = useInventoryPrint();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      aria-label={`Print ${code}`}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        setAlert(await send(kind, [code]));
        setBusy(false);
      }}
    >
      <Icon name="print" size={14} />
      Print
    </Button>
  );
}
```

- [ ] **Step 4: Type-check and lint**

Run: `npx tsc --noEmit` then `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/inventory" "src/app/(app)/admin/(protected)/kit/print/PrintPicker.tsx" "src/app/(app)/admin/(protected)/kit/inventory-client.ts"`
Expected: silent.

---

### Task 4: Inbound: surface, wide layouts, Reprint a label

**Files:**
- Modify: `kit/inbound/PackingList.tsx`
- Modify: `kit/inbound/MakeKits.tsx`
- Modify: `kit/inbound/InboundStation.tsx`

- [ ] **Step 1: PackingList: `WIDE_GRID`, `MadeList` wide + Reprint, reprint wording**

Replace the whole `MadeList` function and the `madeAlert` function with:

```tsx
/** From lg up: the step on the left, its list (Made just now, Done here, Open kit builds) on the right. */
export const WIDE_GRID = "grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,380px)] lg:items-start";

/**
 * Every box just made, with its side, so each goes to the right shelf. wide (the Inventory page): always shown, as
 * "Made just now", one row per box with Reprint.
 */
export function MadeList({
  codes,
  wide = false,
  busy = false,
  onReprint,
}: {
  codes: { code: string; retail: boolean }[];
  wide?: boolean;
  busy?: boolean;
  onReprint?: (code: string) => void;
}) {
  if (!wide) {
    if (codes.length === 0) return null;
    return (
      <Card title={`Made: ${codes.length} ${codes.length === 1 ? "box" : "boxes"}`}>
        <ul className="flex flex-wrap gap-x-4 gap-y-2">
          {codes.map((c) => (
            <li key={c.code} className="flex items-center gap-2">
              <span className="font-mono text-14 font-semibold text-ink">{c.code}</span>
              <SidePill retail={c.retail} />
            </li>
          ))}
        </ul>
      </Card>
    );
  }
  return (
    <Card title="Made just now">
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">Stick each label on its box, then put it away (Put away).</p>
      {codes.length === 0 ? (
        <p className="text-14 text-ink-muted">Boxes you make show here with their labels.</p>
      ) : (
        <ul className="divide-y divide-line-secondary">
          {codes.map((c) => (
            <li key={c.code} className="flex items-center gap-3 py-2">
              <span className="font-mono text-14 font-semibold text-ink">{c.code}</span>
              <SidePill retail={c.retail} />
              {onReprint && (
                <Button size="sm" className="ml-auto" disabled={busy} onClick={() => onReprint(c.code)}>
                  <Icon name="print" size={14} />
                  Reprint
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Where a label that didn't go out is printed again (spec section 5). */
export const REPRINT_WHERE = "Reprint it from Put away (phone) or Correct (Inventory page).";

/** The banner after a real make: the split, and where the labels went. */
export function madeAlert(res: { message?: string; print?: Sent }, station: string): Alert {
  const sent = res.print;
  if (sent && !sent.ok) {
    // The boxes are made; only the labels didn't go.
    return { tone: "warn", title: res.message ?? "Boxes made", text: `Labels not sent: ${sent.message ?? "try again"}. ${REPRINT_WHERE}` };
  }
  return { tone: "done", title: res.message ?? "Boxes made", text: `Printing on ${station}` };
}
```

In `PackingList`:
- Add a prop. The signature becomes `{ eventId, station, onMade, onCodes }`, with the type entry `/** The boxes just made, for the Create step's made list. */ onCodes: (codes: { code: string; retail: boolean }[]) => void;`.
- Delete `const [made, setMade] = useState<{ code: string; retail: boolean }[]>([]);`.
- In `make()`, replace `setMade(res.codes ?? []);` with `onCodes(res.codes ?? []);`.
- Delete the `<MadeList codes={made} />` line at the end of its JSX.

- [ ] **Step 2: MakeKits: `wide`, `OpenBuilds` extracted, wording**

Imports: change `import { MadeList } from "./PackingList";` to `import { MadeList, REPRINT_WHERE, WIDE_GRID } from "./PackingList";`.

In the component's props add `wide = false` to the destructuring, and to the type:

```ts
  /** The Inventory page: the build on the left, Open kit builds (always) on the right from lg up. */
  wide?: boolean;
```

Replace the final `return (` block of `MakeKits` (from `return (\n    <div className="flex flex-col gap-4">\n      {build ? (` to its closing `);`) with:

```tsx
  const builds = isAdmin && (wide || retail.openBuilds.length > 0) ? <OpenBuilds retail={retail} busy={busy} act={act} /> : null;
  const main = (
    <div className="flex flex-col gap-4">
      {build ? (
        <OpenBuild
          build={build}
          items={items}
          station={station}
          busy={busy}
          act={act}
          onFinished={(res) => {
            onPrinted(res.print?.ok ? res.print.jobs : []);
            setMade(res.codes ?? []);
            if (res.print && !res.print.ok) {
              setBanner({ tone: "warn", title: res.message ?? "Kits made", text: `Labels not sent: ${res.print.message ?? "try again"}. ${REPRINT_WHERE}` });
            } else if (station) {
              setBanner({ tone: "done", title: res.message ?? "Kits made", text: `Printing on ${station}` });
            }
          }}
        />
      ) : (
        <StartBuild retail={retail} busy={busy} act={act} onStart={() => setMade([])} />
      )}
      {/* On the phone the open builds show only while starting one, as before. */}
      {!wide && !build && builds}
      <ResultBanner banner={banner} />
      <MadeList codes={made.map((code) => ({ code, retail: true }))} />
    </div>
  );
  if (!wide) return main;
  return (
    <div className={WIDE_GRID}>
      {main}
      {builds}
    </div>
  );
}
```

Replace the whole `StartBuild` function with `StartBuild` (no open builds) plus `OpenBuilds`:

```tsx
/** No open build: the kits made against the need, and how many to make. */
function StartBuild({ retail, busy, act, onStart }: { retail: RetailBoard; busy: boolean; act: Act; onStart: () => void }) {
  const [qty, setQty] = useState("");
  const kit = retailRow(retail, "kit", null);
  const n = int(qty);
  const valid = n !== null && n >= 1 && n <= 5000;

  return (
    <Card>
      <p className="text-16 text-ink">
        Kits: <span className="font-semibold tabular-nums">{fmt(kit?.have ?? 0)}</span> made of{" "}
        <span className="font-semibold tabular-nums">{fmt(kit?.need ?? 0)}</span> needed
      </p>
      <form
        className="mt-4 flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid) return;
          onStart();
          const res = await act({ action: "kit-build-start", qty: n }, false);
          if (res?.ok) setQty("");
        }}
      >
        <TextField label="How many kits?" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} className="w-36" />
        <Button type="submit" variant="dark" className="h-10!" disabled={busy || !valid}>
          <Icon name="kit" size={16} />
          Start
        </Button>
      </form>
      <p className="mt-2 text-12 text-ink-muted">
        Each kit takes a bag, a bottle, a napkin and a bib clip set, from Retail boxes that are put away.
      </p>
    </Card>
  );
}

/** Admins: every open kit build, theirs too, each with Cancel (everything taken goes back). */
function OpenBuilds({ retail, busy, act }: { retail: RetailBoard; busy: boolean; act: Act }) {
  const [asking, setAsking] = useState<string | null>(null);
  return (
    <Card title="Open kit builds">
      {retail.openBuilds.length === 0 ? (
        <p className="text-14 text-ink-muted">No open kit builds.</p>
      ) : (
        <ul className="divide-y divide-line-secondary">
          {retail.openBuilds.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
              <span className="font-mono text-14 font-semibold text-ink">{b.code}</span>
              <span className="text-14 text-ink-secondary">
                {fmt(b.qty)} {b.qty === 1 ? "kit" : "kits"} · {b.by}
              </span>
              {asking === b.id ? (
                <span className="ml-auto flex flex-wrap items-center gap-2">
                  <span className="text-14 text-ink">Put everything from {b.code} back?</span>
                  <Button
                    size="sm"
                    variant="red"
                    disabled={busy}
                    onClick={async () => {
                      await act({ action: "kit-build-cancel", buildId: b.id });
                      setAsking(null);
                    }}
                  >
                    Yes, cancel
                  </Button>
                  <Button size="sm" disabled={busy} onClick={() => setAsking(null)}>
                    Keep it
                  </Button>
                </span>
              ) : (
                <Button size="sm" className="ml-auto" disabled={busy} onClick={() => setAsking(b.id)}>
                  Cancel
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
```

(`b.by` is a volunteer's email; it is shown to admins only, as today. It is not a runner's data.)

- [ ] **Step 3: InboundStation: imports, steps, main component**

Imports: change the PackingList import to `import PackingList, { MadeList, SidePill, WIDE_GRID, madeAlert, splitText } from "./PackingList";`, and the inventory-client import to `import { postInventory, usePrintJobs, usePrintStation, type PrintJobs } from "../inventory-client";`.

Replace everything from `type Tab = "create" | "place" | "correct" | "kits" | "stock";` down to the start of the `InboundBoard` interface with:

```tsx
type Tab = "create" | "place" | "correct" | "kits" | "stock";
type Surface = "volunteer" | "admin";

/** The steps per surface (spec 4.2 and 5): Correct is on the Inventory page only, Stock on /v only. */
const STEPS: Record<Surface, { value: Tab; label: string }[]> = {
  volunteer: [
    { value: "create", label: "Create" },
    { value: "place", label: "Put away" },
    { value: "kits", label: "Make kits" },
    { value: "stock", label: "Stock" },
  ],
  admin: [
    { value: "create", label: "Create" },
    { value: "place", label: "Put away" },
    { value: "correct", label: "Correct" },
    { value: "kits", label: "Make kits" },
  ],
};
```

Replace the doc comment, the signature and the start of `InboundStation`, from `/**\n * Inbound (role inbound, or an admin), 0046.` down to the end of `async function reprint(...) {...}`, with:

```tsx
/**
 * Inbound (role inbound, or an admin), 0046. Create: make stock boxes, typed or from the supplier's packing list
 * (0050); each box is marked Retail while Retail holds less than the expo need, Corporate after; their labels print at
 * the chosen print station. Put away: the box (SB-) or BIB folder (BF-), then the location (LOC-); the same two scans
 * move it (choice B). On /v Put away also reprints a box's or folder's label. Correct (the Inventory page only, admins,
 * from 9 Dec): scan a box, type the counted number and a reason; move an unopened box between Retail and Corporate
 * (0050, choice E). Make kits (0050): MakeKits.tsx. Stock (/v only): what is in store and what waits to be put away.
 * surface "admin" is the Inventory page's Inbound tab: no print picker of its own (the page header has it), and two
 * columns from lg. No runner data: codes, items, sizes, BIB ranges and location names only.
 */
export default function InboundStation({
  eventId,
  isAdmin = false,
  surface = "volunteer",
  printJobs,
}: {
  eventId: string;
  isAdmin?: boolean;
  surface?: Surface;
  /** The Inventory page's sent labels, so its header shows the labels sent from here too. */
  printJobs?: PrintJobs;
}) {
  const admin = surface === "admin";
  const [tab, setTab] = useState<Tab>("create");
  const [board, setBoard] = useState<InboundBoard | null>(null);
  const [loadError, setLoadError] = useState(false);
  const ownJobs = usePrintJobs(eventId);
  const print = printJobs ?? ownJobs;
  const [station] = usePrintStation();

  async function refresh() {
    const res = await postInventory<{ board?: InboundBoard }>({ action: "inbound-board", eventId });
    if (!res.ok || !res.board) {
      setLoadError(true);
      return;
    }
    setLoadError(false);
    setBoard(res.board);
  }
  // Loads now, then every 30 s while the tab is in front (other phones put boxes away too).
  usePoll(refresh, 30_000);

  /** Prints a label again: BF- is a BIB folder, anything else a stock box. Changes no stock. */
  async function reprint(code: string): Promise<Alert> {
    if (!station) return { tone: "warn", title: "Pick a print station first" };
    const kind = code.trim().toUpperCase().startsWith("BF-") ? "bib_folder" : "stock_box";
    const res = await postInventory<{ jobs?: { id: string; ref: string }[] }>({
      action: "print-send",
      eventId,
      station,
      kind,
      refs: [code],
    });
    if (res.ok && res.jobs) print.add(res.jobs);
    return alertFrom(res.ok, res.message ?? (res.ok ? "Sent" : "Try again"));
  }
```

Replace `InboundStation`'s final `return (` block (from `return (\n    <div className="flex flex-col gap-4">\n      <PrintPicker` to the function's closing `}`) with:

```tsx
  return (
    <div className="flex flex-col gap-4">
      {!admin && <PrintPicker eventId={eventId} jobs={print.jobs} now={print.now} />}
      <SegmentedControl
        size="md"
        ariaLabel="Inbound"
        className="self-start"
        value={tab}
        onChange={(t) => {
          setTab(t);
          if (t === "stock") void refresh();
        }}
        options={STEPS[surface]}
      />
      {tab === "create" && (
        <CreateTab
          key="create"
          eventId={eventId}
          items={board.items}
          retail={board.retail}
          station={station}
          wide={admin}
          onReprint={reprint}
          onMade={(jobs) => {
            print.add(jobs);
            void refresh();
          }}
        />
      )}
      {tab === "place" && (
        <PlaceTab
          key="place"
          eventId={eventId}
          wide={admin}
          station={station}
          onReprint={admin ? undefined : reprint}
          onPlaced={() => void refresh()}
        />
      )}
      {admin && tab === "correct" && (
        <CorrectTab key="correct" eventId={eventId} isAdmin={isAdmin} station={station} onReprint={reprint} onSaved={() => void refresh()} />
      )}
      {tab === "kits" && (
        <MakeKits
          key="kits"
          eventId={eventId}
          isAdmin={isAdmin}
          wide={admin}
          items={board.items}
          retail={board.retail}
          station={station}
          onChanged={refresh}
          onPrinted={(jobs) => print.add(jobs)}
        />
      )}
      {!admin && tab === "stock" && (
        <Card
          title="Stock"
          actions={
            <Button size="sm" onClick={() => void refresh()}>
              <Icon name="refresh" size={14} />
              Refresh
            </Button>
          }
        >
          <StockSummaryList stock={board.stock} />
        </Card>
      )}
    </div>
  );
}
```

- [ ] **Step 4: InboundStation: CreateTab (wide, made list owned here, Reprint)**

Replace the whole `CreateTab` function with:

```tsx
function CreateTab({
  eventId,
  items,
  retail,
  station,
  wide,
  onReprint,
  onMade,
}: {
  eventId: string;
  items: InvItemSetup[];
  retail: RetailBoard | null;
  station: string | null;
  /** The Inventory page: the form on the left, Made just now (with Reprint) on the right from lg. */
  wide: boolean;
  onReprint: (code: string) => Promise<Alert>;
  onMade: (jobs: { id: string; ref: string }[]) => void;
}) {
  const [mode, setMode] = useState<"type" | "list">("type");
  const [item, setItem] = useState<CreateItem>("tshirt");
  const [size, setSize] = useState<Size | null>(null);
  const [lot, setLot] = useState("");
  const [count, setCount] = useState("1");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Alert | null>(null);
  // Typed or from the packing list: the boxes just made, with their side.
  const [made, setMade] = useState<{ code: string; retail: boolean }[]>([]);
  const presets = items.find((i) => i.item === item)?.lotSizes ?? [];
  const l = int(lot);
  const c = int(count);
  const valid = (item !== "tshirt" || size !== null) && l !== null && l >= 1 && l <= 10000 && c !== null && c >= 1 && c <= 200;

  async function make() {
    if (!valid || !station) return;
    setBusy(true);
    const res = await postInventory<InboundAnswer & { print?: { ok: boolean; message?: string; jobs: { id: string; ref: string }[] } }>({
      action: "inbound-list",
      eventId,
      rows: [{ item, size: item === "tshirt" ? size : null, qty: l, boxes: c, ref: ref.trim() || null }],
      dry: false,
      station,
    });
    setBusy(false);
    if (!res.ok) {
      buzzFor(false);
      setBanner(alertFrom(false, res.message ?? "Try again"));
      return;
    }
    buzzFor(true);
    onMade(res.print?.ok ? res.print.jobs : []);
    setBanner(madeAlert(res, station));
    setMade(res.codes ?? []);
    setRef("");
  }

  async function again(code: string) {
    setBusy(true);
    setBanner(await onReprint(code));
    setBusy(false);
  }

  const form =
    mode === "list" ? (
      <Card>
        <PackingList eventId={eventId} station={station} onMade={onMade} onCodes={setMade} />
      </Card>
    ) : (
      <Card>
        <div className="flex flex-col gap-4">
          <div>
            <p className="mb-1.5 text-14 font-medium text-ink-secondary">Item</p>
            <div className="overflow-x-auto">
              <SegmentedControl
                size="md"
                ariaLabel="Item"
                value={item}
                onChange={(v) => {
                  setItem(v);
                  setLot("");
                }}
                options={CREATE_ITEMS.map((i) => ({ value: i, label: PICK_NAME[i] }))}
              />
            </div>
          </div>
          {item === "tshirt" && (
            <div>
              <p className="mb-1.5 text-14 font-medium text-ink-secondary">Size</p>
              <div className="overflow-x-auto">
                <SegmentedControl
                  size="md"
                  ariaLabel="T-shirt size"
                  value={size ?? ("" as Size)}
                  onChange={(v) => setSize(v)}
                  options={SIZES.map((s) => ({ value: s, label: s }))}
                />
              </div>
            </div>
          )}
          <RetailLine retail={retail} item={item} size={size} />
          <div>
            <p className="mb-1.5 text-14 font-medium text-ink-secondary">Each box holds</p>
            <div className="flex flex-wrap items-center gap-2">
              {presets.map((p) => (
                <Button key={p} variant={l === p ? "dark" : "outline"} onClick={() => setLot(String(p))} className="min-w-14">
                  {p}
                </Button>
              ))}
              <input
                aria-label="Each box holds (type a number)"
                inputMode="numeric"
                placeholder={presets.length ? "Other" : "How many"}
                value={presets.includes(l ?? -1) ? "" : lot}
                onChange={(e) => setLot(e.target.value)}
                className="h-9 w-28 rounded-6 border border-line bg-white px-3 text-14 tabular-nums text-ink"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <TextField label="How many boxes" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} className="w-40" />
            <TextField label="Supplier box no. (optional)" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={40} className="w-56" />
          </div>
          <Button variant="dark" onClick={make} disabled={busy || !valid || !station} className="h-12! self-stretch text-16!">
            <Icon name="box" size={18} />
            {!station ? "Pick a print station first" : busy ? "Making…" : `Make ${c ?? "?"} ${c === 1 ? "box" : "boxes"} of ${l ?? "?"}`}
          </Button>
          {item === "tshirt" && size === null && <p className="-mt-2 text-12 text-ink-muted">Pick the T-shirt size.</p>}
          {valid && retail && <p className="-mt-2 text-12 text-ink-muted">Expected: {expectedSplit(retail, item, size, l!, c!)}. The labels say which.</p>}
        </div>
      </Card>
    );

  const main = (
    <div className="flex flex-col gap-4">
      <SegmentedControl
        size="md"
        ariaLabel="How to create"
        className="self-start"
        value={mode}
        onChange={(m) => {
          setMode(m);
          setBanner(null);
          setMade([]);
        }}
        options={[
          { value: "type", label: "Type" },
          { value: "list", label: "Packing list" },
        ]}
      />
      {form}
      <ResultBanner banner={banner} />
    </div>
  );
  const madeCard = <MadeList codes={made} wide={wide} busy={busy} onReprint={wide ? (code) => void again(code) : undefined} />;

  if (!wide) {
    return (
      <div className="flex flex-col gap-4">
        {main}
        {madeCard}
      </div>
    );
  }
  return (
    <div className={WIDE_GRID}>
      {main}
      {madeCard}
    </div>
  );
}
```

(The type form is today's form, unchanged. Only the made list moved up a level, so the packing list's boxes show in the same place.)

- [ ] **Step 5: InboundStation: PlaceTab (wide, Reprint a label on /v)**

Replace the whole `PlaceTab` function with:

```tsx
function PlaceTab({
  eventId,
  wide,
  station,
  onReprint,
  onPlaced,
}: {
  eventId: string;
  /** The Inventory page: the scan on the left, Done here on the right from lg. */
  wide: boolean;
  station: string | null;
  /** /v only (spec 5.3): Reprint a label under the scan. The Inventory page reprints from Correct. */
  onReprint?: (code: string) => Promise<Alert>;
  onPlaced: () => void;
}) {
  const [held, setHeld] = useState<Held | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Alert | null>(null);
  const [done, setDone] = useState<{ key: number; text: string }[]>([]);
  // Reprint a label: the scan reprints instead of putting away, until Back.
  const [reprinting, setReprinting] = useState(false);

  async function hold(code: string) {
    setBusy(true);
    const res = await postInventory<{ box?: StockBoxDetail; folder?: { code: string; range: string; category: string | null; location: string | null } }>({
      action: "stock-lookup",
      eventId,
      code,
    });
    setBusy(false);
    if (!res.ok) {
      buzzFor(false);
      setHeld(null);
      setBanner(alertFrom(false, res.message ?? "Try again"));
      return;
    }
    let text: string;
    if (res.box) {
      const b = res.box;
      text = `${b.code} · ${boxWhat(b.item, b.size, b.qtyLeft)} · ${boxWhere(b)}`;
    } else {
      const f = res.folder!;
      text = `${f.code} · ${folderRange(f.code)} · ${f.location ? `at ${f.location}` : "not put away"}`;
    }
    setHeld({ code, text });
    setBanner({ tone: "note", title: text, text: "Now scan the location." });
  }

  async function place(box: string, location: string) {
    setBusy(true);
    const res = await postInventory<{ result?: string }>({ action: "stock-place", eventId, box, location });
    setBusy(false);
    buzzFor(res.ok);
    setBanner(alertFrom(res.ok, res.message ?? (res.ok ? "Done" : "Try again")));
    const msg = res.message ?? "";
    // A wrong location keeps the box in hand: scan the right one. Anything else starts over.
    if (!res.ok && /^(Scan a location|Unknown location)/.test(msg)) return;
    setHeld(null);
    if (res.ok) {
      setDone((d) => [{ key: Date.now(), text: msg }, ...d].slice(0, 8));
      if (res.result !== "same") onPlaced();
    }
  }

  async function onScan(raw: string) {
    const v = raw.trim().toUpperCase();
    if (/^(SB|BF)-/.test(v)) return hold(v);
    if (!held) {
      buzzFor(false);
      setBanner(
        /^LOC-/.test(v)
          ? { tone: "error", title: "Scan the box first, then the location" }
          : { tone: "error", title: "Scan a stock box (SB-…) or BIB folder (BF-…) label" }
      );
      return;
    }
    await place(held.code, v);
  }

  /** Reprint a label: the box or folder must exist (stock-lookup), then its label prints again. */
  async function reprintScan(raw: string) {
    const v = raw.trim().toUpperCase();
    if (!/^(SB|BF)-/.test(v)) {
      buzzFor(false);
      setBanner({ tone: "error", title: "Scan a stock box (SB-…) or BIB folder (BF-…) label" });
      return;
    }
    setBusy(true);
    const found = await postInventory({ action: "stock-lookup", eventId, code: v });
    const sent = found.ok && onReprint ? await onReprint(v) : alertFrom(false, found.message ?? "Try again");
    setBusy(false);
    buzzFor(sent.tone === "done");
    setBanner(sent);
  }

  const scan = (
    <Card>
      {reprinting ? (
        <>
          <ScanInput
            key="reprint"
            label={station ? "Scan the box or BIB folder to reprint its label" : "Pick a print station first"}
            onScan={reprintScan}
            disabled={busy || !station}
          />
          <p className="mt-3 text-12 text-ink-muted">Prints its label again{station ? ` on ${station}` : ""}. Nothing else changes.</p>
          <Button
            size="sm"
            className="mt-3"
            onClick={() => {
              setReprinting(false);
              setBanner(null);
            }}
          >
            <Icon name="undo" size={14} />
            Back to put away
          </Button>
        </>
      ) : (
        <>
          <ScanInput key="place" label={held ? `Now scan the location for ${held.code}` : "Scan the box or BIB folder"} onScan={onScan} disabled={busy} />
          {held && (
            <Button size="sm" className="mt-3" onClick={() => setHeld(null)}>
              <Icon name="undo" size={14} />
              Clear {held.code}
            </Button>
          )}
          <p className="mt-3 text-12 text-ink-muted">The same two scans move a box that is already put away.</p>
          {onReprint && (
            <Button
              size="sm"
              className="mt-3"
              onClick={() => {
                setHeld(null);
                setBanner(null);
                setReprinting(true);
              }}
            >
              <Icon name="print" size={14} />
              Reprint a label
            </Button>
          )}
        </>
      )}
    </Card>
  );

  const doneCard = (done.length > 0 || wide) && (
    <Card title="Done here">
      {done.length === 0 ? (
        <p className="text-14 text-ink-muted">Boxes and folders put away from here show up here.</p>
      ) : (
        <ul className="divide-y divide-line-secondary">
          {done.map((d) => (
            <li key={d.key} className="py-2 text-14 text-ink">
              {d.text}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );

  const main = (
    <div className="flex flex-col gap-4">
      {scan}
      <ResultBanner banner={banner} />
    </div>
  );
  if (!wide) {
    return (
      <div className="flex flex-col gap-4">
        {main}
        {doneCard}
      </div>
    );
  }
  return (
    <div className={WIDE_GRID}>
      {main}
      {doneCard}
    </div>
  );
}
```

- [ ] **Step 6: InboundStation: `StockSummaryList` is the phone's own now**

Replace:

```tsx
/** Per item and size: items and boxes in store, and boxes not put away yet (orange). Shared with Stock & desks. */
export function StockSummaryList({ stock }: { stock: StockLine[] }) {
```

with:

```tsx
/** Per item and size: items and boxes in store, and boxes not put away yet (orange). The Stock step on /v. */
function StockSummaryList({ stock }: { stock: StockLine[] }) {
```

- [ ] **Step 7: /v hint**

In `src/app/(app)/v/VolunteerApp.tsx` replace:

```ts
  inbound: "Make stock box labels, put each box away (box, then location), and correct a count.",
```

with:

```ts
  inbound: "Make stock box labels, put each box away (box, then location), and reprint a label.",
```

(`<InboundStation key="inbound" eventId={eventId} isAdmin={isAdmin} />` stays: the surface defaults to `"volunteer"`.)

- [ ] **Step 8: Type-check and lint**

Run: `npx tsc --noEmit` then `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/kit/inbound" "src/app/(app)/v/VolunteerApp.tsx"`
Expected: tsc errors only in `kit/stock/InventoryAdmin.tsx` (it imports `StockSummaryList`, now private). That file is deleted in Task 7. No other errors; eslint silent.

---

### Task 5: Overview and Inbound tabs

**Files:**
- Create: `inventory/OverviewTab.tsx`, `inventory/InboundTab.tsx`

- [ ] **Step 1: Write `inventory/OverviewTab.tsx`**

```tsx
"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Card, EmptyState, Icon, KpiCard, StatusPill, TextField, buttonClass, type StatusTone } from "@/components/ds";
import type { StockLine } from "@/lib/inventory";
import { ITEM_NAME, fmt, retailState, type RetailBoard, type RetailStateKind } from "@/lib/inventory-shared";
import { ResultBanner } from "../kit/ScanInput";
import { inventoryHref, type TabKey } from "./tabs";
import { int, useAction } from "./useAction";
import { NEED_0046, NEED_0050, PlainTable, TD } from "./ui";
import { waitingText, type OverviewFigures } from "./overview";

/**
 * Overview (spec 4.1): four figures that open their tab, the expo's Retail need (0050) with Change spare %, and the
 * stock boxes in store. Codes, items and counts only.
 */
export default function OverviewTab({
  eventId,
  ready,
  figures,
  retail,
  stock,
}: {
  eventId: string;
  /** false until migration 0046 is applied. */
  ready: boolean;
  figures: OverviewFigures;
  /** null until migration 0050 is applied. */
  retail: RetailBoard | null;
  stock: StockLine[];
}) {
  const { kits, low, waiting, learn } = figures;
  const lowCodes = low.codes.slice(0, 6).join(", ") + (low.codes.length > 6 ? ` +${low.codes.length - 6}` : "");
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Figure
          tab="inbound"
          label="Kits made for Retail"
          value={kits ? fmt(kits.made) : "—"}
          caption={kits ? (kits.need > 0 ? `of ${fmt(kits.need)} needed · ${kits.state}` : "No expo runner needs a kit") : "Run migration 0050 first"}
        />
        <Figure
          tab="desks"
          label="Desk and floor boxes low"
          value={`${low.count} of ${low.total}`}
          caption={low.total === 0 ? "No desks set up yet" : low.count ? lowCodes : "All above their alert level"}
        />
        <Figure tab="inbound" label="Not put away" value={fmt(waiting.boxes + waiting.folders)} caption={waitingText(waiting)} />
        <Figure
          tab="items"
          label="Codes to learn"
          value={learn.length ? String(learn.length) : "All learned"}
          caption={learn.length ? learn.join(", ") : "Every item that is scanned has its code"}
        />
      </div>
      <RetailCard eventId={eventId} retail={retail} />
      <StockCard ready={ready} stock={stock} />
    </div>
  );
}

/** One figure; clicking it opens its tab. */
function Figure({ tab, label, value, caption }: { tab: TabKey; label: string; value: string; caption: string }) {
  return (
    <Link href={inventoryHref(tab)} className="flex rounded-16 transition-shadow hover:shadow-card">
      <KpiCard tone="bordered" label={label} value={value} caption={caption} />
    </Link>
  );
}

/** Short orange, Met green, over grey; no need is plain text. */
const STATE_TONE: Record<Exclude<RetailStateKind, "none">, StatusTone> = { short: "warning", met: "active", over: "pending" };

/**
 * The expo's need against Retail stock (0050, choices B and C): one row per item and T-shirt size; the kit row's
 * Retail is the kits made. Spare % (0 to 50) saves on its own (retail-spare). Moving a box is on Inbound, Correct.
 */
function RetailCard({ eventId, retail }: { eventId: string; retail: RetailBoard | null }) {
  const { busy, alert, setAlert, run } = useAction("inventory");
  const [editing, setEditing] = useState(false);
  const [spare, setSpare] = useState("");

  if (!retail) {
    return (
      <Card title="Retail need for the expo">
        <EmptyState title={NEED_0050} />
      </Card>
    );
  }
  const sparePct = retail.sparePct;
  const pct = int(spare);

  async function save() {
    if (pct === null || pct === sparePct) return;
    const res = await run({ action: "retail-spare", eventId, pct });
    if (res.ok) setEditing(false);
  }

  return (
    <Card
      title="Retail need for the expo"
      actions={
        editing ? (
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <TextField label="Spare %" inputMode="numeric" value={spare} onChange={(e) => setSpare(e.target.value)} className="w-24" />
            <Button type="button" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="dark" disabled={busy || pct === null || pct === sparePct}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </form>
        ) : (
          <Button
            size="sm"
            onClick={() => {
              setSpare(String(sparePct));
              setAlert(null);
              setEditing(true);
            }}
          >
            <Icon name="pencil" size={14} />
            Change spare %
          </Button>
        )
      }
    >
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
        Expo runners&apos; kits plus {sparePct}% spare. Inbound marks new boxes Retail until the need is met.
      </p>
      <ResultBanner banner={alert} className="mb-3" />
      {retail.rows.length === 0 ? (
        <p className="text-14 text-ink-muted">No expo runners and no stock boxes yet.</p>
      ) : (
        <PlainTable head={["Item", "Expo runners", "Need", "Retail", "Corporate", "State"]} right={[1, 2, 3, 4]} min={560}>
          {retail.rows.map((r) => {
            const st = retailState(r);
            const kit = r.item === "kit";
            return (
              <tr key={`${r.item}-${r.size ?? ""}`}>
                <td className={`${TD} font-medium text-ink`}>
                  {ITEM_NAME[r.item] ?? r.item}
                  {r.size ? ` ${r.size}` : ""}
                </td>
                <td className={`${TD} text-right tabular-nums text-ink-secondary`}>{fmt(r.runners)}</td>
                <td className={`${TD} text-right tabular-nums text-ink`}>{fmt(r.need)}</td>
                <td className={`${TD} text-right tabular-nums text-ink`}>{kit ? `${fmt(r.have)} made` : fmt(r.have)}</td>
                <td className={`${TD} text-right tabular-nums text-ink-secondary`}>{kit ? "" : fmt(r.corporateLeft)}</td>
                <td className={TD}>
                  {st.kind === "none" ? <span className="text-ink-muted">{st.text}</span> : <StatusPill tone={STATE_TONE[st.kind]}>{st.text}</StatusPill>}
                </td>
              </tr>
            );
          })}
        </PlainTable>
      )}
      {retail.noSize > 0 && (
        <p className="mt-3 text-14 font-semibold text-[#B54708]">
          {retail.noSize === 1 ? "1 expo runner has" : `${fmt(retail.noSize)} expo runners have`} no T-shirt size yet
        </p>
      )}
      <p className="mt-3 text-14 text-ink-tertiary">
        Move a box between Retail and Corporate on the{" "}
        <Link href={inventoryHref("inbound")} className="text-link underline decoration-dashed underline-offset-4">
          Inbound tab
        </Link>
        , Correct.
      </p>
    </Card>
  );
}

/** Per item and size: boxes and items in store (what pickers can take), and boxes not put away (orange). */
function StockCard({ ready, stock }: { ready: boolean; stock: StockLine[] }) {
  return (
    <Card
      title="Stock boxes in store"
      actions={
        <Link href={inventoryHref("inbound")} className={buttonClass({ variant: "outline", size: "sm" })}>
          <Icon name="box" size={14} />
          Open Inbound
        </Link>
      }
    >
      {!ready ? (
        <EmptyState title={NEED_0046} />
      ) : (
        <>
          <p className="-mt-2 mb-3 text-14 text-ink-tertiary">What pickers can take. Orange: made, not put away.</p>
          {stock.length === 0 ? (
            <EmptyState title="No stock boxes yet." />
          ) : (
            <PlainTable head={["Item", "Boxes", "Items", "Not put away"]} right={[1, 2, 3]}>
              {stock.map((s) => (
                <tr key={`${s.item}|${s.size ?? ""}`}>
                  <td className={`${TD} font-medium text-ink`}>
                    {s.name}
                    {s.size ? ` ${s.size}` : ""}
                  </td>
                  <td className={`${TD} text-right tabular-nums text-ink-secondary`}>{fmt(s.storeBoxes)}</td>
                  <td className={`${TD} text-right tabular-nums text-ink`}>
                    {fmt(s.storeQty)}
                    {s.retailQty > 0 && <span className="block text-12 text-ink-tertiary">{fmt(s.retailQty)} Retail</span>}
                  </td>
                  <td className={`${TD} text-right`}>
                    {s.waitingBoxes > 0 ? (
                      <StatusPill tone="warning">{s.waitingBoxes === 1 ? "1 box" : `${s.waitingBoxes} boxes`}</StatusPill>
                    ) : (
                      <span className="text-ink-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </PlainTable>
          )}
          <Link
            href="/admin/kit/labels?type=stockboxes&format=a6"
            className="mt-3 inline-block text-14 text-link underline decoration-dashed underline-offset-4"
          >
            Labels of the boxes not put away
          </Link>
        </>
      )}
    </Card>
  );
}
```

- [ ] **Step 2: Write `inventory/InboundTab.tsx`**

```tsx
"use client";

import InboundStation from "../kit/inbound/InboundStation";
import { useInventoryPrint } from "./print";

/**
 * Inbound (spec 4.2): the volunteers' inbound screen in its admin form (Create, Put away, Correct, Make kits; two
 * columns from lg). Its labels go to the header's print station and show in the header's list.
 */
export default function InboundTab({ eventId }: { eventId: string }) {
  const { print } = useInventoryPrint();
  return (
    <div>
      <p className="mb-4 text-14 text-ink-tertiary">
        The volunteers&apos; Inbound screen, on the laptop. Labels print at the print station above.
      </p>
      <InboundStation eventId={eventId} isAdmin surface="admin" printJobs={print} />
    </div>
  );
}
```

- [ ] **Step 3: Type-check and lint**

Run: `npx tsc --noEmit` then `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/inventory"`
Expected: no new errors (the `InventoryAdmin.tsx` one from Task 4 stays until Task 7); eslint silent.

---

### Task 6: Desks, Storage, Items & codes tabs

**Files:**
- Create: `inventory/DesksTab.tsx`, `inventory/StorageTab.tsx`, `inventory/ItemsTab.tsx`

- [ ] **Step 1: Write `inventory/DesksTab.tsx`**

```tsx
"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Card, EmptyState, Icon, TextField, buttonClass } from "@/components/ds";
import type { StockBox, StockKind, StockSettings } from "@/lib/expo";
import InlineConfirm from "@/components/InlineConfirm";
import { ResultBanner } from "../kit/ScanInput";
import { int, useAction, type Action } from "./useAction";
import { PlainTable, TD } from "./ui";

const GROUPS: { kind: StockKind; title: string; note: string }[] = [
  { kind: "tshirt", title: "T-shirt size boxes", note: "On the floor, one per size, shared by every desk." },
  { kind: "bag", title: "Kit bags at desks", note: "One bag box per desk." },
  { kind: "superhero", title: "SUPERHERO BIBs at desks", note: "One stack per desk, for child runners." },
];

/**
 * Desks (spec 4.3, kit flow v2 0037 and 0049): the size boxes, bag boxes and SUPERHERO stacks with their counts
 * (Recount only after a recount: stock-set), the desks (setup-desks) and the box sizes and alert level
 * (stock-settings, hero-stack). All on the expo API. The SUPERHERO group shows only when the event has KID- stacks.
 */
export default function DesksTab({
  eventId,
  settings,
  stock,
  stations,
}: {
  eventId: string;
  settings: StockSettings;
  stock: StockBox[];
  stations: string[];
}) {
  const groups = GROUPS.map((g) => ({ ...g, boxes: stock.filter((s) => s.kind === g.kind) })).filter((g) => g.boxes.length > 0);
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 xl:items-start">
      <div className="flex flex-col gap-4 xl:col-span-8">
        {groups.length === 0 ? (
          <Card>
            <EmptyState title="No boxes yet: set up the desks first." />
          </Card>
        ) : (
          <>
            <p className="text-14 text-ink-tertiary">
              Picks and handovers count down; restock refills from stock boxes. Recount a box only after counting it.
            </p>
            {groups.map((g) => (
              <TileGroup key={g.kind} eventId={eventId} title={g.title} note={g.note} boxes={g.boxes} />
            ))}
          </>
        )}
      </div>
      <div className="flex flex-col gap-4 xl:col-span-4">
        <DesksCard eventId={eventId} stations={stations} />
        <BoxSizesCard eventId={eventId} settings={settings} />
      </div>
    </div>
  );
}

function TileGroup({ eventId, title, note, boxes }: { eventId: string; title: string; note: string; boxes: StockBox[] }) {
  const action = useAction("expo");
  return (
    <Card title={title}>
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">{note}</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {boxes.map((b) => (
          <Tile key={b.code} eventId={eventId} box={b} action={action} />
        ))}
      </div>
      <ResultBanner banner={action.alert} className="mt-3" />
    </Card>
  );
}

/** One box: its count of its size, a fill bar, low (orange) or OK, and Recount → the counted number and Set. */
function Tile({ eventId, box, action }: { eventId: string; box: StockBox; action: Action }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const low = box.count < box.threshold;
  const fill = box.cap > 0 ? Math.min(100, Math.round((box.count / box.cap) * 100)) : 0;
  const n = int(value);
  const where = box.kind === "tshirt" ? `Size ${box.size ?? "?"}` : `Desk ${box.station ?? "?"}`;

  return (
    <div className={`flex flex-col rounded-8 border p-3 ${low ? "border-[#FEC84B] bg-tint-orange" : "border-line-secondary bg-white"}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-mono text-14 font-semibold text-ink">{box.code}</span>
        <span className="text-12 text-ink-tertiary">{where}</span>
      </div>
      {editing ? (
        <form
          className="mt-2 flex flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (n === null) return;
            const res = await action.run({ action: "stock-set", eventId, code: box.code, count: n });
            if (res.ok) setEditing(false);
          }}
        >
          <TextField id={`recount-${box.code}`} label="Counted after a recount" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} />
          <div className="flex gap-2">
            <Button size="sm" type="button" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button size="sm" type="submit" variant="dark" disabled={action.busy || n === null || n === box.count}>
              Set
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p className="mt-2 text-24 font-semibold tabular-nums text-ink">
            {box.count}
            <span className="ml-1 text-14 font-normal text-ink-tertiary">of {box.cap}</span>
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line-secondary" aria-hidden="true">
            <div className={`h-full ${low ? "bg-[#F79009]" : "bg-ink"}`} style={{ width: `${fill}%` }} />
          </div>
          <p className={`mt-2 text-12 ${low ? "font-semibold text-[#B54708]" : "text-ink-tertiary"}`}>
            {low ? "Low: restock called" : `OK, low below ${box.threshold}`}
          </p>
          <Button
            size="sm"
            className="mt-2 self-start"
            onClick={() => {
              setValue(String(box.count));
              action.setAlert(null);
              setEditing(true);
            }}
          >
            Recount
          </Button>
        </>
      )}
    </div>
  );
}

/**
 * The desks as letters, and Change desks: the desks and small pigeonholes per desk, then Set up desks, which asks
 * first (InlineConfirm): it retires every other pigeonhole. Then the label buttons.
 */
function DesksCard({ eventId, stations }: { eventId: string; stations: string[] }) {
  const { busy, alert, setAlert, run } = useAction("expo");
  const [editing, setEditing] = useState(false);
  const [desks, setDesks] = useState(stations.length ? stations.join(", ") : "A, B, C");
  const [small, setSmall] = useState("3");
  const [confirming, setConfirming] = useState(false);
  const list = desks
    .split(/[\s,]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  const n = int(small);
  const valid = list.length > 0 && list.every((s) => /^[A-Z]{1,3}$/.test(s)) && n !== null && n >= 1 && n <= 20;
  const example = list[0] ? `${list[0]}1–${list[0]}${n ?? "?"} small + ${list[0]}${(n ?? 0) + 1} large` : "";

  function ask() {
    if (!valid) {
      setAlert({ tone: "error", title: "Desks are 1 to 3 letters each, small pigeonholes 1 to 20" });
      return;
    }
    setAlert(null);
    setConfirming(true);
  }

  async function setup() {
    setConfirming(false);
    if (!valid || n === null) return;
    const res = await run({ action: "setup-desks", eventId, stations: list, small: n });
    if (res.ok) setEditing(false);
  }

  function cancel() {
    setEditing(false);
    setConfirming(false);
    setAlert(null);
  }

  return (
    <Card
      title="Desks"
      actions={
        !editing && (
          <Button
            size="sm"
            onClick={() => {
              setAlert(null);
              setEditing(true);
            }}
          >
            <Icon name="pencil" size={14} />
            Change desks
          </Button>
        )
      }
    >
      {stations.length ? (
        <div className="flex flex-wrap gap-2">
          {stations.map((s) => (
            <span key={s} className="flex h-10 min-w-10 items-center justify-center rounded-8 bg-surface-secondary px-2 font-mono text-18 font-semibold text-ink">
              {s}
            </span>
          ))}
        </div>
      ) : (
        <p className="text-14 text-ink-muted">No desks yet.</p>
      )}
      <p className="mt-3 text-14 text-ink-tertiary">
        Each desk: small pigeonholes for one runner, one large one for a group, a bag box (BAG-) and, when the event has child
        runners, a SUPERHERO stack (KID-).
      </p>
      {editing && (
        <div className="mt-4 flex flex-col gap-3 border-t border-line-secondary pt-4">
          <TextField label="Desks" value={desks} onChange={(e) => setDesks(e.target.value)} />
          <TextField label="Small pigeonholes per desk" inputMode="numeric" value={small} onChange={(e) => setSmall(e.target.value)} />
          {valid && <p className="text-12 text-ink-muted">Per desk: {example}.</p>}
          {confirming && valid ? (
            <InlineConfirm danger size="md" confirmLabel="Set up desks" busy={busy} onConfirm={() => void setup()} onCancel={() => setConfirming(false)}>
              <p className="font-medium">
                Set up desks {list.join(", ")} with {example} each?
              </p>
              <p className="mt-1 text-ink-secondary">
                Every other pigeonhole is retired (one that holds an order keeps it until handover). Then assign each desk volunteer to
                a new desk in Configuration → Volunteers, and print the new pigeonhole and bag-box labels.
              </p>
            </InlineConfirm>
          ) : (
            <div className="flex gap-2">
              <Button onClick={cancel}>Cancel</Button>
              <Button variant="dark" onClick={ask} disabled={busy || !valid}>
                <Icon name="configuration" size={16} />
                {busy ? "Setting up…" : "Set up desks"}
              </Button>
            </div>
          )}
        </div>
      )}
      <ResultBanner banner={alert} className="mt-3" />
      <div className="mt-4 border-t border-line-secondary pt-4">
        <p className="mb-2 text-12 font-medium text-ink-tertiary">Print labels</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/kit/labels?type=crates" className={buttonClass({ variant: "outline", size: "sm" })}>
            <Icon name="print" size={14} />
            Pigeonholes
          </Link>
          <Link href="/admin/kit/labels?type=stacks" className={buttonClass({ variant: "outline", size: "sm" })}>
            <Icon name="print" size={14} />
            Bag boxes
          </Link>
          <Link href="/admin/kit/labels?type=herostacks" className={buttonClass({ variant: "outline", size: "sm" })}>
            <Icon name="print" size={14} />
            SUPERHERO stacks
          </Link>
        </div>
      </div>
    </Card>
  );
}

type SizeKey = "tshirt" | "bag" | "hero";

/**
 * Box sizes and the alert level. Edit turns the numbers into fields; one Save sends stock-settings and, when the
 * SUPERHERO number changed, hero-stack (0049: its own save, using the percentage just saved).
 */
function BoxSizesCard({ eventId, settings }: { eventId: string; settings: StockSettings }) {
  const action = useAction("expo");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<SizeKey | "pct", string>>({ tshirt: "", bag: "", hero: "", pct: "" });
  const t = int(draft.tshirt);
  const b = int(draft.bag);
  const h = int(draft.hero);
  const p = int(draft.pct);
  const valid = t !== null && t >= 1 && b !== null && b >= 1 && h !== null && h >= 1 && h <= 10000 && p !== null && p >= 1 && p <= 100;
  const rows: { key: SizeKey; name: string; cap: number }[] = [
    { key: "tshirt", name: "T-shirt size box", cap: settings.tshirtCap },
    { key: "bag", name: "Bag box per desk", cap: settings.bagCap },
    { key: "hero", name: "SUPERHERO stack", cap: settings.heroCap },
  ];
  const pctNow = editing ? p : settings.thresholdPct;
  const lowBelow = (cap: number | null) =>
    cap !== null && cap >= 1 && pctNow !== null && pctNow >= 1 && pctNow <= 100 ? String(Math.ceil((cap * pctNow) / 100)) : "—";

  function open() {
    setDraft({
      tshirt: String(settings.tshirtCap),
      bag: String(settings.bagCap),
      hero: String(settings.heroCap),
      pct: String(settings.thresholdPct),
    });
    action.setAlert(null);
    setEditing(true);
  }

  async function save() {
    if (!valid || t === null || b === null || h === null || p === null) return;
    const res = await action.run({ action: "stock-settings", eventId, tshirtCap: t, bagCap: b, thresholdPct: p });
    if (!res.ok) return;
    if (h !== settings.heroCap && !(await action.run({ action: "hero-stack", eventId, cap: h })).ok) return;
    setEditing(false);
  }

  return (
    <Card
      title="Box sizes and alert"
      actions={
        !editing && (
          <Button size="sm" onClick={open}>
            <Icon name="pencil" size={14} />
            Edit
          </Button>
        )
      }
    >
      <PlainTable head={["Box", "Holds", "Low below"]} right={[1, 2]} min={0}>
        {rows.map((r) => (
          <tr key={r.key}>
            <td className={`${TD} text-ink`}>{r.name}</td>
            <td className={`${TD} text-right`}>
              {editing ? (
                <input
                  aria-label={`${r.name} holds`}
                  inputMode="numeric"
                  value={draft[r.key]}
                  onChange={(e) => setDraft((d) => ({ ...d, [r.key]: e.target.value }))}
                  className="h-9 w-20 rounded-6 border border-line bg-white px-2 text-right text-14 tabular-nums text-ink"
                />
              ) : (
                <span className="tabular-nums text-ink">{r.cap}</span>
              )}
            </td>
            <td className={`${TD} text-right tabular-nums text-ink-secondary`}>{lowBelow(editing ? int(draft[r.key]) : r.cap)}</td>
          </tr>
        ))}
      </PlainTable>
      {editing ? (
        <div className="mt-3 flex flex-col gap-3">
          <TextField
            label="Alert when a box is below (%)"
            inputMode="numeric"
            value={draft.pct}
            onChange={(e) => setDraft((d) => ({ ...d, pct: e.target.value }))}
            className="w-56"
          />
          <div className="flex gap-2">
            <Button onClick={() => setEditing(false)}>Cancel</Button>
            <Button variant="dark" disabled={action.busy || !valid} onClick={() => void save()}>
              {action.busy ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-14 text-ink-secondary">Alert when a box is below {settings.thresholdPct}%.</p>
      )}
      <ResultBanner banner={action.alert} className="mt-3" />
    </Card>
  );
}
```

- [ ] **Step 2: Write `inventory/StorageTab.tsx`**

```tsx
"use client";

import { useState, type ReactNode } from "react";
import { Button, Card, Icon, SegmentedControl, StatusPill, TextArea, TextField } from "@/components/ds";
import type { BibFolder, InvLocation, InvZone, ZoneSize } from "@/lib/inventory";
import type { PrintKind } from "@/lib/inventory-shared";
import { ResultBanner } from "../kit/ScanInput";
import { inventoryHref, type ListKey } from "./tabs";
import { int, useAction, type Action } from "./useAction";
import { PrintActions, RowPrint } from "./print";
import { PlainTable, TD } from "./ui";

/**
 * Storage (spec 4.4): Locations, Zones and BIB folders, one card at a time (the list is in the URL; the switch
 * swaps at once, all three are loaded). Each card prints its labels to the station or as A4 / A6, and adds behind a
 * button. Codes, ranges and counts only.
 */
export default function StorageTab({
  eventId,
  list,
  locations,
  zones,
  folders,
  folderSize,
}: {
  eventId: string;
  list: ListKey;
  locations: InvLocation[];
  zones: InvZone[];
  folders: BibFolder[];
  folderSize: number;
}) {
  const [shown, setShown] = useState<ListKey>(list);
  const options: { value: ListKey; label: string }[] = [
    { value: "locations", label: `Locations ${locations.length}` },
    { value: "zones", label: `Zones ${zones.length}` },
    { value: "folders", label: `BIB folders ${folders.length}` },
  ];
  return (
    <div className="flex flex-col gap-4">
      <SegmentedControl
        size="md"
        ariaLabel="Storage"
        className="self-start"
        value={shown}
        onChange={(v) => {
          setShown(v);
          window.history.replaceState(null, "", inventoryHref("storage", v));
        }}
        options={options}
      />
      {shown === "locations" && <LocationsCard eventId={eventId} locations={locations} />}
      {shown === "zones" && <ZonesCard eventId={eventId} zones={zones} />}
      {shown === "folders" && <FoldersCard eventId={eventId} folders={folders} folderSize={folderSize} />}
    </div>
  );
}

/** A list's card: title, help, print buttons and the add button in the header; the add panel above the table. */
function ListCard({
  title,
  help,
  kind,
  type,
  refs,
  addLabel,
  addDark = true,
  action,
  renderAdd,
  children,
}: {
  title: string;
  help: ReactNode;
  kind: PrintKind;
  type: string;
  refs: string[];
  addLabel: ReactNode;
  addDark?: boolean;
  action: Action;
  renderAdd: (close: () => void) => ReactNode;
  children: ReactNode;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <Card
      title={title}
      actions={
        <>
          <PrintActions kind={kind} type={type} refs={refs} setAlert={action.setAlert} />
          {!adding && (
            <Button
              size="sm"
              variant={addDark ? "dark" : "outline"}
              onClick={() => {
                action.setAlert(null);
                setAdding(true);
              }}
            >
              {addLabel}
            </Button>
          )}
        </>
      }
    >
      <div className="-mt-2 mb-4 text-14 text-ink-tertiary">{help}</div>
      {adding && <div className="mb-4 rounded-8 border border-line-secondary bg-surface-secondary p-4">{renderAdd(() => setAdding(false))}</div>}
      <ResultBanner banner={action.alert} className="mb-3" />
      {children}
    </Card>
  );
}

/* -------------------------------------------------------------- Locations */

const holds = (l: InvLocation) => {
  const parts = [
    l.boxes > 0 ? (l.boxes === 1 ? "1 box" : `${l.boxes} boxes`) : "",
    l.folders > 0 ? (l.folders === 1 ? "1 folder" : `${l.folders} folders`) : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Empty";
};

function LocationsCard({ eventId, locations }: { eventId: string; locations: InvLocation[] }) {
  const action = useAction("inventory");
  return (
    <ListCard
      title="Locations"
      help={
        <>
          Where stock is kept, e.g. &ldquo;Rack A · Shelf 2&rdquo;. Each gets a code (LOC-0001) and a QR label. Inbound scans the box,
          then the location. A location can&apos;t be renamed: a wrong one is simply not used.
        </>
      }
      kind="location"
      type="locations"
      refs={locations.map((l) => l.code)}
      action={action}
      addLabel={
        <>
          <Icon name="plus" size={14} />
          Add locations
        </>
      }
      renderAdd={(close) => <AddLocations eventId={eventId} action={action} close={close} />}
    >
      {locations.length === 0 ? (
        <p className="text-14 text-ink-muted">No locations yet.</p>
      ) : (
        <PlainTable head={["Code", "Name", "Holds", ""]} right={[3]}>
          {locations.map((l) => (
            <tr key={l.code}>
              <td className={`${TD} font-mono text-ink-secondary`}>{l.code}</td>
              <td className={`${TD} font-medium text-ink`}>{l.name}</td>
              <td className={`${TD} text-ink-secondary`}>{holds(l)}</td>
              <td className={`${TD} text-right`}>
                <RowPrint kind="location" code={l.code} setAlert={action.setAlert} />
              </td>
            </tr>
          ))}
        </PlainTable>
      )}
    </ListCard>
  );
}

function AddLocations({ eventId, action, close }: { eventId: string; action: Action; close: () => void }) {
  const [names, setNames] = useState("");
  const list = names
    .split("\n")
    .map((n) => n.trim())
    .filter(Boolean);
  return (
    <div className="flex flex-col gap-3">
      <TextArea
        label="New locations, one per line"
        rows={3}
        value={names}
        onChange={(e) => setNames(e.target.value)}
        placeholder={"Rack A · Shelf 1\nRack A · Shelf 2"}
        className="max-w-md"
      />
      <div className="flex gap-2">
        <Button onClick={close}>Cancel</Button>
        <Button
          variant="dark"
          disabled={action.busy || list.length === 0}
          onClick={async () => {
            const res = await action.run({ action: "locations-add", eventId, names: list });
            if (res.ok) close();
          }}
        >
          <Icon name="plus" size={16} />
          {action.busy ? "Adding…" : list.length > 1 ? `Add ${list.length} locations` : "Add location"}
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Zones */

const ZONE_SIZES: { value: ZoneSize; label: string }[] = [
  { value: "large", label: "Large" },
  { value: "medium", label: "Medium" },
  { value: "small", label: "Small" },
];

function ZonesCard({ eventId, zones }: { eventId: string; zones: InvZone[] }) {
  const action = useAction("inventory");
  return (
    <ListCard
      title="Zones"
      help="Where finished order boxes wait for handover. Numbered on from the highest (Z-01, Z-02…)."
      kind="zone"
      type="zones"
      refs={zones.map((z) => z.code)}
      action={action}
      addLabel={
        <>
          <Icon name="plus" size={14} />
          Add zones
        </>
      }
      renderAdd={(close) => <AddZones eventId={eventId} action={action} close={close} />}
    >
      {zones.length === 0 ? (
        <p className="text-14 text-ink-muted">No zones yet.</p>
      ) : (
        <PlainTable head={["Code", "Size", "Order", "State", ""]} right={[4]}>
          {zones.map((z) => (
            <tr key={z.code}>
              <td className={`${TD} font-mono font-semibold text-ink`}>{z.code}</td>
              <td className={`${TD} capitalize text-ink-secondary`}>{z.sizeTag}</td>
              <td className={`${TD} font-mono text-ink-secondary`}>{z.orderCode ?? "—"}</td>
              <td className={TD}>{z.free ? <StatusPill tone="active">Free</StatusPill> : <StatusPill tone="info">In use</StatusPill>}</td>
              <td className={`${TD} text-right`}>
                <RowPrint kind="zone" code={z.code} setAlert={action.setAlert} />
              </td>
            </tr>
          ))}
        </PlainTable>
      )}
    </ListCard>
  );
}

function AddZones({ eventId, action, close }: { eventId: string; action: Action; close: () => void }) {
  const [count, setCount] = useState("4");
  const [tag, setTag] = useState<ZoneSize>("large");
  const n = int(count);
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
      <TextField label="How many" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} className="sm:w-28" />
      <div>
        <p className="mb-1.5 text-14 font-medium text-ink-secondary">Size</p>
        <SegmentedControl size="md" ariaLabel="Zone size" value={tag} onChange={setTag} options={ZONE_SIZES} />
      </div>
      <div className="flex gap-2">
        <Button onClick={close}>Cancel</Button>
        <Button
          variant="dark"
          disabled={action.busy || n === null || n < 1 || n > 50}
          onClick={async () => {
            const res = await action.run({ action: "zones-add", eventId, count: n, sizeTag: tag });
            if (res.ok) close();
          }}
        >
          <Icon name="plus" size={16} />
          {action.busy ? "Adding…" : `Add ${n ?? ""} ${n === 1 ? "zone" : "zones"}`}
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ BIB folders */

function FoldersCard({ eventId, folders, folderSize }: { eventId: string; folders: BibFolder[]; folderSize: number }) {
  const action = useAction("inventory");
  const away = folders.filter((f) => f.location).length;
  return (
    <ListCard
      title="BIB folders"
      help={
        <>
          <p>
            BIBs stay in folders of a number range. Each folder gets a QR label and a location, put away like a stock box. Reprint
            after registrations close: a folder appears once a paid runner&apos;s BIB is in it.
          </p>
          <p className="mt-1 text-ink-secondary">
            {folders.length === 1 ? "1 folder" : `${folders.length} folders`} · {away} put away
          </p>
        </>
      }
      kind="bib_folder"
      type="folders"
      refs={folders.map((f) => f.code)}
      action={action}
      addDark={false}
      addLabel={`Numbers per folder: ${folderSize}`}
      renderAdd={(close) => <FolderSize eventId={eventId} folderSize={folderSize} action={action} close={close} />}
    >
      {folders.length === 0 ? (
        <p className="text-14 text-ink-muted">No folders yet: none of the paid runners has a BIB.</p>
      ) : (
        <PlainTable head={["Folder", "Numbers", "Runners", "Location", ""]} right={[4]} scroll min={640}>
          {folders.map((f) => (
            <tr key={f.code}>
              <td className={`${TD} font-mono text-ink-secondary`}>{f.code}</td>
              <td className={TD}>
                <span className="font-semibold text-ink">{f.range}</span>
                {f.category && <span className="block text-12 text-ink-tertiary">{f.category}</span>}
              </td>
              <td className={`${TD} text-ink-secondary`}>
                {f.expo} expo · {f.corporate} corporate
              </td>
              <td className={TD}>{f.location ? <span className="text-ink-secondary">{f.location}</span> : <StatusPill tone="warning">Not put away</StatusPill>}</td>
              <td className={`${TD} text-right`}>
                <RowPrint kind="bib_folder" code={f.code} setAlert={action.setAlert} />
              </td>
            </tr>
          ))}
        </PlainTable>
      )}
    </ListCard>
  );
}

function FolderSize({ eventId, folderSize, action, close }: { eventId: string; folderSize: number; action: Action; close: () => void }) {
  const [size, setSize] = useState(String(folderSize));
  const n = int(size);
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <TextField label="Numbers per folder" inputMode="numeric" value={size} onChange={(e) => setSize(e.target.value)} className="sm:w-40" />
      <div className="flex gap-2">
        <Button onClick={close}>Cancel</Button>
        <Button
          variant="dark"
          disabled={action.busy || n === null || n === folderSize}
          onClick={async () => {
            const res = await action.run({ action: "folder-size", eventId, size: n });
            if (res.ok) close();
          }}
        >
          {action.busy ? "Saving…" : "Save"}
        </Button>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Write `inventory/ItemsTab.tsx`**

```tsx
"use client";

import { Fragment, useState } from "react";
import { Button, Card, Checkbox, Icon, TextField } from "@/components/ds";
import type { InvItemSetup, TshirtCode } from "@/lib/inventory";
import type { Size } from "@/lib/inventory-shared";
import ScanInput, { ResultBanner } from "../kit/ScanInput";
import { int, num, useAction, type Action } from "./useAction";
import { PlainTable, TD } from "./ui";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Items & codes (spec 4.5): lot sizes and weighing per item (item-save); the learned codes (tshirt-learn, hero-learn). */
export default function ItemsTab({
  eventId,
  items,
  codes,
  heroCode,
}: {
  eventId: string;
  items: InvItemSetup[];
  codes: TshirtCode[];
  heroCode: string | null;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 xl:items-start">
      <div className="xl:col-span-7">
        <ItemsCard eventId={eventId} items={items} />
      </div>
      <div className="xl:col-span-5">
        <CodesCard eventId={eventId} codes={codes} heroCode={heroCode} />
      </div>
    </div>
  );
}

/** Never weighed: T-shirts and BIBs are scanned, SUPERHERO BIBs counted (0049; kit_inv_item_save refuses it too). */
const neverWeighed = (item: string) => item === "tshirt" || item === "bib" || item === "superhero";

function countedBy(it: InvItemSetup): string {
  if (it.item === "tshirt" || it.item === "bib") return "Scanned";
  if (!neverWeighed(it.item) && it.weigh && it.unitG !== null) return `Weighed · ${it.unitG} g ± ${it.tolerancePct}%`;
  return "Counted";
}

function ItemsCard({ eventId, items }: { eventId: string; items: InvItemSetup[] }) {
  const action = useAction("inventory");
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card title="Items">
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
        Lot sizes are the box sizes inbound offers (any other number can still be typed). A weighed item is counted on the scale by
        pickers; T-shirts and BIBs are scanned, SUPERHERO BIBs counted.
      </p>
      <PlainTable head={["Item", "Lot sizes", "Counted by", ""]} right={[3]}>
        {items.map((it) => (
          <Fragment key={it.item}>
            <tr>
              <td className={`${TD} font-medium text-ink`}>{it.name}</td>
              <td className={`${TD} tabular-nums text-ink-secondary`}>{it.lotSizes.length ? it.lotSizes.join(", ") : "—"}</td>
              <td className={`${TD} text-ink-secondary`}>{countedBy(it)}</td>
              <td className={`${TD} text-right`}>
                {open !== it.item && (
                  <Button
                    size="sm"
                    onClick={() => {
                      action.setAlert(null);
                      setOpen(it.item);
                    }}
                  >
                    <Icon name="pencil" size={14} />
                    Edit
                  </Button>
                )}
              </td>
            </tr>
            {open === it.item && (
              <tr>
                <td colSpan={4} className="pb-4">
                  <ItemForm eventId={eventId} item={it} action={action} close={() => setOpen(null)} />
                </td>
              </tr>
            )}
          </Fragment>
        ))}
      </PlainTable>
      <ResultBanner banner={action.alert} className="mt-3" />
    </Card>
  );
}

function ItemForm({ eventId, item, action, close }: { eventId: string; item: InvItemSetup; action: Action; close: () => void }) {
  const [lots, setLots] = useState(item.lotSizes.join(", "));
  const [weigh, setWeigh] = useState(item.weigh);
  const [unit, setUnit] = useState(item.unitG === null ? "" : String(item.unitG));
  const [tol, setTol] = useState(String(item.tolerancePct));
  const coded = neverWeighed(item.item);
  const lotNums = lots.split(/[\s,]+/).filter(Boolean).map(int);
  const t = num(tol);
  const u = num(unit);

  async function save() {
    if (!lotNums.every((n) => n !== null)) {
      action.setAlert({ tone: "error", title: "Lot sizes are whole numbers, separated by commas" });
      return;
    }
    if (t === null) {
      action.setAlert({ tone: "error", title: "Type the tolerance in %" });
      return;
    }
    const res = await action.run({ action: "item-save", eventId, item: item.item, lotSizes: lotNums, weigh, unitG: u, tolerancePct: t });
    if (res.ok) close();
  }

  return (
    <div className="mt-1 flex flex-col gap-3 rounded-8 border border-line-secondary bg-surface-secondary p-4 lg:flex-row lg:flex-wrap lg:items-end">
      <TextField id={`lots-${item.item}`} label="Lot sizes" placeholder="e.g. 50, 100" value={lots} onChange={(e) => setLots(e.target.value)} className="lg:w-44" />
      <div className="lg:pb-2">
        <Checkbox label="Weigh" checked={weigh && !coded} disabled={coded} onChange={(v) => setWeigh(v)} ariaLabel={`Weigh ${item.name}`} />
      </div>
      <TextField
        id={`unit-${item.item}`}
        label="Unit weight (g)"
        inputMode="decimal"
        value={unit}
        onChange={(e) => setUnit(e.target.value)}
        disabled={coded}
        className="lg:w-32"
      />
      <TextField
        id={`tol-${item.item}`}
        label="Tolerance (%)"
        inputMode="decimal"
        value={tol}
        onChange={(e) => setTol(e.target.value)}
        disabled={coded}
        className="lg:w-28"
      />
      <div className="flex gap-2">
        <Button onClick={close}>Cancel</Button>
        <Button variant="dark" onClick={() => void save()} disabled={action.busy}>
          {action.busy ? "Saving…" : "Save"}
        </Button>
      </div>
    </div>
  );
}

type CodeKey = Size | "hero";

/** A tile per T-shirt size and one for the SUPERHERO BIB; the picked tile's scan learns (or replaces) its code. */
function CodesCard({ eventId, codes, heroCode }: { eventId: string; codes: TshirtCode[]; heroCode: string | null }) {
  const action = useAction("inventory");
  const [pick, setPick] = useState<CodeKey>(() => (codes.find((c) => !c.code)?.size as Size | undefined) ?? "M");
  const tiles: { key: CodeKey; label: string; code: string | null; at: string | null }[] = [
    ...codes.map((c) => ({ key: c.size as Size, label: c.size, code: c.code, at: c.learnedAt })),
    { key: "hero", label: "SUPERHERO BIB", code: heroCode, at: null },
  ];
  const label = pick === "hero" ? (heroCode ? "Scan a SUPERHERO BIB to replace the code" : "Scan a SUPERHERO BIB") : `Scan a size ${pick} shirt`;

  async function learn(code: string) {
    await action.run(pick === "hero" ? { action: "hero-learn", eventId, code } : { action: "tshirt-learn", eventId, size: pick, code });
  }

  return (
    <Card title="Item codes">
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
        Every shirt of a size carries the same QR, and every SUPERHERO BIB the same barcode. Learn each once.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map((t) => {
          const on = t.key === pick;
          return (
            <button
              key={t.key}
              type="button"
              aria-pressed={on}
              onClick={() => setPick(t.key)}
              title={t.code ? `${t.code}${t.at ? ` · learned ${when(t.at)}` : ""}` : undefined}
              className={`flex min-w-0 flex-col items-start rounded-8 border px-3 py-2 text-left ${
                on ? "border-dark bg-surface-secondary" : "border-line bg-white hover:border-ink-muted"
              }`}
            >
              <span className="text-14 font-semibold text-ink">{t.label}</span>
              {t.code ? (
                <span className="w-full truncate font-mono text-12 text-ink-secondary">{t.code}</span>
              ) : (
                <span className="text-12 font-semibold text-[#B54708]">Not learned</span>
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-4">
        <ScanInput label={label} onScan={learn} disabled={action.busy} />
      </div>
      <p className="mt-2 text-12 text-ink-muted">
        Pick a tile, then scan one sample (a USB scanner, the camera, or type it). A new scan replaces a learned code.
      </p>
      <ResultBanner banner={action.alert} className="mt-3" />
    </Card>
  );
}
```

- [ ] **Step 4: Type-check and lint**

Run: `npx tsc --noEmit` then `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/inventory"`
Expected: no new errors; eslint silent.

---

### Task 7: The page, the redirect, the old files gone

**Files:**
- Create: `inventory/page.tsx`
- Rewrite: `kit/stock/page.tsx`
- Delete: `kit/stock/InventoryAdmin.tsx`, `kit/stock/StockAdmin.tsx`

- [ ] **Step 1: Write `inventory/page.tsx`**

```tsx
import { requireAdmin } from "@/lib/admin-auth";
import Link from "next/link";
import { getAdminEvent } from "@/lib/admin-event";
import { listStations, loadStock, loadStockSettings } from "@/lib/expo";
import { Card, EmptyState, PageHeader } from "@/components/ds";
import {
  inventoryReady,
  loadBibFolderSize,
  loadBibFolders,
  loadHeroCode,
  loadInvItems,
  loadLocations,
  loadRetailBoard,
  loadStockSummary,
  loadTshirtCodes,
  loadZones,
} from "@/lib/inventory";
import { TABS, inventoryHref, parseList, parseTab, type ListKey, type TabKey } from "./tabs";
import { InventoryPrintPicker, InventoryPrintProvider } from "./print";
import { overviewFigures } from "./overview";
import { NotReady } from "./ui";
import OverviewTab from "./OverviewTab";
import InboundTab from "./InboundTab";
import DesksTab from "./DesksTab";
import StorageTab from "./StorageTab";
import ItemsTab from "./ItemsTab";

/**
 * Inventory (docs/inventory-page-design.md; was Kit → Stock & desks): what is in store, at the desks and on the
 * shelves, and the codes and labels behind it. Five tabs in the URL, each loading only its own data; a change reloads
 * the tab (router.refresh). The header's print station is this browser's, shared by every tab. Admins only. No runner
 * names or mobiles: codes, items and counts.
 */
export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[]; list?: string | string[] }>;
}) {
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

  return (
    <InventoryPrintProvider eventId={event.id}>
      <PageHeader
        title="Inventory"
        subtitle={<>{event.name}. What is in store, at the desks and on the shelves, and the codes and labels behind it.</>}
        actions={<InventoryPrintPicker />}
      />
      <TabBar active={tab} />
      <div className="mt-5">
        <TabBody tab={tab} list={parseList(params.list)} eventId={event.id} />
      </div>
    </InventoryPrintProvider>
  );
}

/** Dock underline tabs, as links: the tab lives in the URL (as on Configuration). */
function TabBar({ active }: { active: TabKey }) {
  return (
    <div role="tablist" aria-label="Inventory" className="flex gap-5 overflow-x-auto border-b border-line-secondary">
      {TABS.map((t) => {
        const on = t.key === active;
        return (
          <Link
            key={t.key}
            role="tab"
            aria-selected={on}
            href={inventoryHref(t.key)}
            className={`-mb-px shrink-0 border-b-2 pb-2.5 pt-2 text-14 ${
              on ? "border-ink-disabled font-medium text-ink" : "border-transparent text-ink-tertiary hover:text-ink"
            }`}
          >
            {t.label}
          </Link>
        );
      })}
    </div>
  );
}

async function TabBody({ tab, list, eventId }: { tab: TabKey; list: ListKey; eventId: string }) {
  switch (tab) {
    case "inbound":
      return <InboundTab eventId={eventId} />;
    case "desks": {
      const settings = await loadStockSettings(eventId);
      const [stock, stations] = await Promise.all([loadStock(eventId, settings), listStations(eventId)]);
      return <DesksTab eventId={eventId} settings={settings} stock={stock} stations={stations} />;
    }
    case "storage": {
      const [ready, locations, zones, folders, folderSize] = await Promise.all([
        inventoryReady(),
        loadLocations(eventId),
        loadZones(eventId),
        loadBibFolders(eventId),
        loadBibFolderSize(eventId),
      ]);
      if (!ready) return <NotReady />;
      return <StorageTab key={list} eventId={eventId} list={list} locations={locations} zones={zones} folders={folders} folderSize={folderSize} />;
    }
    case "items": {
      const [ready, items, codes, heroCode] = await Promise.all([
        inventoryReady(),
        loadInvItems(eventId),
        loadTshirtCodes(eventId),
        loadHeroCode(eventId),
      ]);
      if (!ready) return <NotReady />;
      return <ItemsTab eventId={eventId} items={items} codes={codes} heroCode={heroCode} />;
    }
    default: {
      const [ready, retail, desk, stock, folders, codes, heroCode] = await Promise.all([
        inventoryReady(),
        loadRetailBoard(eventId),
        loadStock(eventId),
        loadStockSummary(eventId),
        loadBibFolders(eventId),
        loadTshirtCodes(eventId),
        loadHeroCode(eventId),
      ]);
      return (
        <OverviewTab
          eventId={eventId}
          ready={ready}
          retail={retail}
          stock={stock}
          figures={overviewFigures({ retail, desk, stock, folders, codes, heroCode })}
        />
      );
    }
  }
}
```

- [ ] **Step 2: Rewrite `kit/stock/page.tsx` as a redirect**

```tsx
import { redirect } from "next/navigation";
import { inventoryHref, parseTab } from "../../inventory/tabs";

/** Stock & desks moved to its own page, Inventory (9 Dec). Old links land there, keeping a valid ?tab=. */
export default async function KitStockPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab } = await searchParams;
  redirect(inventoryHref(parseTab(tab)));
}
```

- [ ] **Step 3: Delete the old components**

Run: `git rm "src/app/(app)/admin/(protected)/kit/stock/InventoryAdmin.tsx" "src/app/(app)/admin/(protected)/kit/stock/StockAdmin.tsx"`

- [ ] **Step 4: Type-check and lint**

Run: `npx tsc --noEmit` then `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/inventory" "src/app/(app)/admin/(protected)/kit/stock"`
Expected: both silent. This is the first fully clean tsc since Task 4.

---

### Task 8: Sidebar, Kit page, wording

**Files:**
- Modify: `AdminShell.tsx:16-27`, `kit/page.tsx:13`, `kit/desk/DeskStation.tsx:32,302,716`, `kit/floor/FloorBoard.tsx:577,913`, `kit/floor/CorpBoard.tsx:443`, `kit/labels/page.tsx:34,192`

- [ ] **Step 1: Sidebar**

In `AdminShell.tsx`, after the `registrations` NAV line add:

```ts
  { key: "inventory", label: "Inventory", href: "/admin/inventory", icon: "package" },
```

- [ ] **Step 2: Kit page**

In `kit/page.tsx` delete the line:

```ts
  { href: "/admin/kit/stock", label: "Stock & desks", icon: "package" },
```

- [ ] **Step 3: Wording (exact replacements)**

| File | Old | New |
|---|---|---|
| `kit/desk/DeskStation.tsx` | `"The SUPERHERO BIB code isn't learned yet: an admin learns it in Stock & desks"` | `"The SUPERHERO BIB code isn't learned yet: an admin learns it on the Inventory page"` |
| `kit/desk/DeskStation.tsx` | `An admin sets up the desks under Kit → Stock &amp; desks, then reload this page.` | `An admin sets up the desks on the Inventory page (Desks tab), then reload this page.` |
| `kit/desk/DeskStation.tsx` | `"An admin learns it in Stock & desks."` | `"An admin learns it on the Inventory page."` |
| `kit/floor/FloorBoard.tsx` | `"No desks set up: Kit → Stock & desks."` | `"No desks set up: Inventory → Desks."` |
| `kit/floor/FloorBoard.tsx` | `"No T-shirt counts set up: Kit → Stock & desks."` | `"No T-shirt counts set up: Inventory → Desks."` |
| `kit/floor/CorpBoard.tsx` | `"No zones set up yet: add them on Stock & desks."` | `"No zones set up yet: add them on Inventory → Storage."` |
| `kit/labels/page.tsx` | `note: "Per desk, as set up in Stock & desks."` | `note: "Per desk, as set up on Inventory → Desks."` |
| `kit/labels/page.tsx` | `from Stock &amp; desks, print at the print station.` | `from the Inventory page, print at the print station.` |

- [ ] **Step 4: Nothing still points at the old page**

Run: `git grep -n "Stock & desks\|Stock &amp; desks\|kit/stock" -- src`
Expected: only `kit/stock/page.tsx` itself (its comment), and `inventory/page.tsx`'s comment "was Kit → Stock & desks".

- [ ] **Step 5: Type-check and lint**

Run: `npx tsc --noEmit` then `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/AdminShell.tsx" "src/app/(app)/admin/(protected)/kit/page.tsx" "src/app/(app)/admin/(protected)/kit/desk/DeskStation.tsx" "src/app/(app)/admin/(protected)/kit/floor/FloorBoard.tsx" "src/app/(app)/admin/(protected)/kit/floor/CorpBoard.tsx" "src/app/(app)/admin/(protected)/kit/labels/page.tsx"`
Expected: silent.

---

### Task 9: Whole checks, then browser checks (no writes)

- [ ] **Step 1: Lint everything changed, then build**

Run: `npx eslint --max-warnings=0 $(git diff --name-only HEAD -- src) $(git ls-files --others --exclude-standard src)` (deleted files drop out: run eslint on the list that exists).
Run: `npx next build --webpack`
Expected: eslint silent; the build ends with the route table and `/admin/inventory` listed as dynamic (ƒ).

- [ ] **Step 2: Browser, `http://localhost:3000`, admin signed in (the user signs in with Google in Claude in Chrome)**

Read only. Never press Set, Save, Add, Make, Put away, Set up desks' confirm, Move, Save count or Print with a print station picked.

1. Sidebar: Inventory sits between Registrations and Kit, not indented, active on `/admin/inventory`. The Kit page has no Stock & desks button.
2. `/admin/kit/stock` → `/admin/inventory`; `/admin/kit/stock?tab=desks` → `/admin/inventory?tab=desks`; `?tab=nonsense` → Overview.
3. Overview: four figures, each opening its tab. The Retail table matches the old page's numbers. Change spare % opens the field, then Cancel. Stock boxes in store, with Open Inbound.
4. Inbound: steps Create · Put away · Correct · Make kits, with no Stock step and no print picker of its own. At ≥1024 px: Create's form + Made just now, Put away + Done here, Make kits + Open kit builds side by side. Narrow the window: they stack. Packing list opens its file chooser area (choose no file).
5. Desks: tiles in three groups (or two with no KID- stacks), orange for low. Recount opens the field, then Cancel. Change desks opens the fields; Set up desks shows the InlineConfirm; Cancel there and Cancel the panel. Box sizes Edit, then Cancel. Label buttons open the Labels page.
6. Storage: the switch changes the card and the URL's `list=`, and a reload keeps it. Each add panel opens and cancels. BIB folders scroll inside the card. "Print N labels" with **no** station picked says "Pick a print station first". A4 / A6 open the Labels page.
7. Items & codes: each row's Edit opens, then Cancel (T-shirt, BIB, SUPERHERO BIB: Weigh disabled). Picking tiles changes the scan label. Scan nothing.
8. Header print picker: Change opens the panel over the page, then Close. It shows the same station as the old page (same browser storage).
9. Phone width (390 px): tabs scroll sideways, cards stack, tables scroll.
10. Console: no errors on any tab.

- [ ] **Step 3: /v as an inbound volunteer (only with the user's yes and a test login)**

`/v?as=inbound` as an admin preview: Create · Put away · Make kits · Stock, with no Correct. Put away shows Reprint a label; it switches the scan to reprint, and Back returns. A real reprint and a `stock-correct` 403 need an inbound login and a print station: done by the user, or with their yes.

---

### Task 10: Commit and push (after the user's yes)

- [ ] **Step 1: Show `git status` and the diff summary; ask the user.**

- [ ] **Step 2: Commit**

```bash
git add docs/inventory-page-design.md docs/inventory-page-plan.md \
  "src/app/(app)/admin/(protected)/inventory" \
  "src/app/(app)/admin/(protected)/kit/stock/page.tsx" \
  "src/app/(app)/admin/(protected)/kit/inventory-client.ts" \
  "src/app/(app)/admin/(protected)/kit/print/PrintPicker.tsx" \
  "src/app/(app)/admin/(protected)/kit/inbound" \
  "src/app/(app)/admin/(protected)/AdminShell.tsx" \
  "src/app/(app)/admin/(protected)/kit/page.tsx" \
  "src/app/(app)/admin/(protected)/kit/desk/DeskStation.tsx" \
  "src/app/(app)/admin/(protected)/kit/floor/FloorBoard.tsx" \
  "src/app/(app)/admin/(protected)/kit/floor/CorpBoard.tsx" \
  "src/app/(app)/admin/(protected)/kit/labels/page.tsx" \
  "src/app/(app)/v/VolunteerApp.tsx" \
  src/app/api/admin/kit/inventory/route.ts
git commit -m "Inventory page: Stock & desks becomes /admin/inventory with Overview, Inbound, Desks, Storage, Items & codes tabs; Correct is admin-only; /v Put away reprints a label

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

(The deletions from Task 7's `git rm` are already staged.)

---

## Spec coverage

| Spec | Task |
|---|---|
| 2.1–2.4 page, sidebar, redirect, tabs in URL, `list=` | 7, 8, 2 |
| 2.5 wording | 8 |
| 3 header, print station shared, migration notes | 3, 7 (`NotReady`, `NEED_0050`) |
| 4.1 Overview figures, Retail, stock boxes | 2 (overview.ts), 5 |
| 4.2 Inbound admin form, wide layouts, both Create ways | 4, 5 |
| 4.3 Desks tiles, Recount, Change desks + InlineConfirm, box sizes Edit | 6 |
| 4.4 Storage switch, add panels, print, tables | 6 |
| 4.5 Items rows Edit, code tiles | 6 |
| 5.1–5.4 Correct admin-only, server 403, Reprint a label, role hint | 1, 4 |
| 6 no migration, privacy, no window.confirm | throughout (InlineConfirm kept) |
| 8 checks | 9 |
