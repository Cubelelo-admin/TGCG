# Desk: one order for several bookings: Implementation Plan

> **For agentic workers:** steps use checkbox (`- [ ]`) syntax for tracking. Tick each step when it is done and add a Progress row.

**Goal:** At the Expo desk, scanning a second pass while the New order card is open adds that runner's booking as another section instead of replacing the card. Every ticked runner, from any booking, goes into **one** order in **one** pigeonhole (at most 10). After a full order, the runners left stay on the card for the next order. The handover pop-up lists a mixed order's runners by booking.

**Design:** `docs/desk-multi-booking-order-design.md` (approved 19 Dec 2026). Mockup: https://claude.ai/artifact/7LWS1muk8BNb4xYjzdGSzz (its handover screen predates 0081: no kit scan now).

**Base:** `main` at `b518a7c` (19 Dec), after the desk changes 0079–0082 (one kit QR, BIB holds, no kit scan, BIB not found). Every "replace this" snippet in Tasks 2–5 was checked to occur exactly once in that tree. If `main` has moved again, `git pull` and check each snippet before editing.

**Architecture:**
- **One new file, `kit/desk/visit.ts`:** the card's state for one visit (`Visit`: sections, ticks, scanned runners, orders made) and pure functions on it (`addScan`, `toggle`, `selectAll`, `removeSection`, `afterCreate`, labels, `bookingGroups`). No request, no React. DeskStation, the practice run and a Node check script all use it.
- **`kit/desk/DeskStation.tsx`:** one `visit` state replaces `lookup` + `selected`. `NewOrderCard` draws the sections. `HandoverModal` groups runners by booking.
- **`v/practice/scripts/desk.tsx`:** keeps a `Visit` in its state instead of `selected`.
- **No database, API or migration change.** `create-order` already takes up to 10 ids from any bookings; `kit_desk_order` (0057) and `kit_create_order` (0055) have no booking rule.

**Tech stack:** Next.js 16.3 App Router (client components), React 19.2, Tailwind 4 with the Dock tokens, the Dock components in `@/components/ds`. Node 24 (runs `.ts` files directly, for the check script).

**Testing note:**
- There is no JS test runner. The rules in `visit.ts` are checked by a throwaway Node script in the session scratchpad (Task 1). It is not committed.
- Per task: `npx tsc --noEmit` and `npx eslint --max-warnings=0 <files>`. Then `npx next build --webpack` (Task 6).
- Browser checks on `http://localhost:3000` (Task 7). Desk lookups are real reads. `create-order` and `order-preview` are mocked in the browser, so no order is made.

**Commit:** one, at Task 8, only after the user's yes and a `git fetch`. It holds the code, this plan and the design doc.

**Deploy:** no migration. Open desk screens take the new card when they reload.

Short paths: `kit/…` = `src/app/(app)/admin/(protected)/kit/…`, `v/…` = `src/app/(app)/v/…`.

---

## Ground rules

- No migration. No Supabase writes. The browser checks never press a real Create order or hand over: those requests are mocked first (Task 7, Step 2). Reads (desk lookups, the desk board poll) are fine.
- **Files stay LF.** `kit/desk/DeskStation.tsx` and `v/practice/scripts/desk.tsx` are CRLF in the working tree (index LF, `core.autocrlf` true). Task 2 Step 1 turns both to LF before any edit. Check endings with Python (`b"\r\n"` count), never with `grep $'\r'`.
- Codes are never monospace (`--font-mono: inherit` already does this). Help text at least 14 px, buttons at least 44 px (`h-11!`), the main button `NOW_BUTTON`.
- `v/practice/**` imports no kit API client (eslint). `visit.ts` imports types only, so the practice run may import it.
- The dev server is `http://localhost:3000`, never `127.0.0.1`. It uses the production database.
- Other people push to `main`: `git fetch` before the push.
- The user's email goes into no file or commit.

## Choices this plan makes

| | Choice | Why |
|---|---|---|
| A | **A section's key** is `booking:<CODE>` (upper case), else `runner:<registration id>`. A scanned runner already in any section is ticked there; a new runner whose booking's key is already on the card is added to that section. | One section per booking, never a duplicate React key. |
| B | **A runner on the card keeps the data from the scan that added them.** A re-scan only ticks. | The server checks every runner again on Create (`kit_order_blocker`), so stale data can't make a bad order. |
| C | **After a full order (10), the runners the desk scanned** (not just listed with their booking) **are ticked again**, up to 10. The rest stay unticked. With fewer than 10 ordered, or nobody left who can be collected, the card closes. | The scanned runners are certainly in the visit; their booking-mates may not be. Matches the mockup (screen 2). |
| D | **A failed lookup leaves the card as it is** (today it closes). | The desk mustn't lose a visit's ticks to one bad scan. |
| E | **The banner on each scan:** blocker or desk remark as today; at 10, "not ticked: at most 10"; already on the card, "already on the card"; a new section after the first, "Added <name>" with the booking. The first scan shows no banner, as today. | Every scan says what it did. |
| F | **Removing the last section calls `onClear`.** | One path to an empty card; the practice run coaches on Clear. |
| G | **Handover groups only when there is more than one booking** (no booking counts as one group). | One-booking orders look as today. |
| H | **`MAX_RUNNERS` and `held` move to `visit.ts`.** | One copy of each rule. |
| I | **BIB holds (0080) stay a Create-time refusal.** `deskLookup` doesn't report holds (it never did); `kit_order_blocker` refuses at Create with the hold's reason, and the card stays as it was (Task 3 Step 4 keeps the visit on any refusal). | No change to the lookup; the desk unticks the held runner and creates again. |

## File map

| File | Change |
|---|---|
| `kit/desk/visit.ts` | new: `Visit`, `VisitSection`, `EMPTY_VISIT`, `MAX_RUNNERS`, `held`, `addScan`, `toggle`, `selectAll`, `removeSection`, `afterCreate`, `bookingsTicked`, `leftToOrder`, `sectionTitle`, `createLabel`, `bookingGroups` (Task 1) |
| `kit/desk/DeskStation.tsx` | LF; `NewOrderCard` with sections (Task 2); `visit` state, scan and create (Task 3); handover grouped (Task 4) |
| `v/practice/scripts/desk.tsx` | `Visit` in the run state (Task 5) |

---

### Task 1: `visit.ts`, the card's rules

**Files:**
- Create: `src/app/(app)/admin/(protected)/kit/desk/visit.ts`
- Test (scratchpad, not committed): `<scratchpad>/visit-check.ts`

- [x] **Step 1: Write the check script**

`<scratchpad>` is the session scratchpad folder. The import is a `file:` URL to the repo file (the space in the path is `%20`).

```ts
import assert from "node:assert/strict";
import {
  EMPTY_VISIT, MAX_RUNNERS, addScan, afterCreate, bookingGroups, createLabel, removeSection, sectionTitle, selectAll, toggle,
} from "file:///e:/GitHub/Cloned%20Repo/TGCG/src/app/(app)/admin/(protected)/kit/desk/visit.ts";

type R = { registrationId: string; name: string; registrationCode: string | null; bib: string | null; category: string | null;
  tshirt: string | null; blocker: string | null; deskRemark: string | null; deskRemarkOpen: boolean; savedKit: boolean;
  hasSpecialRemark: boolean; defaultItems: { bib: number; tshirt: Record<string, number>; bags: number; superhero: number } };
const runner = (id: string, extra: Partial<R> = {}): R => ({
  registrationId: id, name: id.toUpperCase(), registrationCode: `TGCG-${id}`, bib: "1", category: "10K", tshirt: "M",
  blocker: null, deskRemark: null, deskRemarkOpen: false, savedKit: false, hasSpecialRemark: false,
  defaultItems: { bib: 1, tshirt: { M: 1 }, bags: 1, superhero: 0 }, ...extra,
});
const look = (scanned: R, group: R[], bookingCode: string | null) => ({ scanned, group, bookingCode });

// 1. First scan: one section, the scanned runner ticked.
let s = addScan(EMPTY_VISIT, look(runner("a1"), [runner("a2"), runner("a3")], "TGCG-G-0012"));
assert.equal(s.visit.sections.length, 1);
assert.deepEqual(s.visit.selected, ["a1"]);
assert.equal(s.wasOnCard, false);
assert.equal(s.ticked, true);

// 2. A pass from another booking: a second section, that runner ticked.
s = addScan(s.visit, look(runner("b1"), [runner("b2")], "TGCG-G-0031"));
assert.equal(s.visit.sections.length, 2);
assert.deepEqual(s.visit.selected, ["a1", "b1"]);

// 3. A runner already listed: ticked where they are, no new section.
s = addScan(s.visit, look(runner("a2"), [runner("a1"), runner("a3")], "TGCG-G-0012"));
assert.equal(s.visit.sections.length, 2);
assert.equal(s.wasOnCard, true);
assert.deepEqual(s.visit.selected, ["a1", "b1", "a2"]);

// 4. No booking: a one-person section with its own title.
s = addScan(s.visit, look(runner("c1", { registrationCode: "TGCG-0457" }), [], null));
assert.equal(s.visit.sections.length, 3);
assert.equal(sectionTitle(s.visit.sections[2]), "No booking · TGCG-0457");
assert.equal(sectionTitle(s.visit.sections[0]), "Booking TGCG-G-0012");
assert.equal(createLabel(s.visit), "Create order for 4 runners · 3 bookings");

// 5. A held runner: their section is added, they are not ticked.
const held = addScan(s.visit, look(runner("d1", { blocker: "Kit already collected" }), [], "TGCG-G-0099"));
assert.equal(held.visit.sections.length, 4);
assert.equal(held.ticked, false);
assert.equal(held.full, false);
assert.deepEqual(held.visit.selected, s.visit.selected);

// 6. Same booking code, runner not yet listed: added to that section, not a new one.
const late = addScan(s.visit, look(runner("a4"), [], "tgcg-g-0012"));
assert.equal(late.visit.sections.length, 3);
assert.equal(late.visit.sections[0].runners.length, 4);

// 7. removeSection drops the section and its ticks.
const removed = removeSection(s.visit, s.visit.sections[0].key);
assert.equal(removed.sections.length, 2);
assert.deepEqual(removed.selected, ["b1", "c1"]);
assert.equal(createLabel(removed), "Create order for 2 runners · 2 bookings");

// 8. The 10 limit: toggle and selectAll stop at 10; a scan past 10 is not ticked and says full.
const big = Array.from({ length: 12 }, (_, i) => runner(`x${i}`));
let v = addScan(EMPTY_VISIT, look(big[0], big.slice(1), "TGCG-G-0100")).visit;
v = selectAll(v, v.sections[0].key);
assert.equal(v.selected.length, MAX_RUNNERS);
assert.equal(toggle(v, "x11", true), v);
const past = addScan(v, look(runner("y1"), [], "TGCG-G-0200"));
assert.equal(past.full, true);
assert.equal(past.ticked, false);
assert.equal(createLabel(v), "Create order for 10 runners");

// 9. After a full order: ordered runners go, scanned ones left are ticked again, the label says 2nd.
let w = addScan(EMPTY_VISIT, look(big[0], big.slice(1, 9), "TGCG-G-0100")).visit; // x0..x8, x0 scanned
w = selectAll(w, w.sections[0].key);                                              // 9 ticked
w = addScan(w, look(runner("z1"), [runner("z2"), runner("z3")], "TGCG-G-0300")).visit; // z1 scanned, ticked: 10
w = addScan(w, look(runner("z2"), [], "TGCG-G-0300")).visit;                       // z2 scanned, not ticked (full)
const next = afterCreate(w, "O-0142", w.selected);
assert.ok(next);
assert.deepEqual(next.orders, ["O-0142"]);
assert.equal(next.sections.length, 1);                 // booking 0100 fully ordered: gone
assert.deepEqual(next.sections[0].runners.map((r) => r.registrationId), ["z2", "z3"]);
assert.deepEqual(next.selected, ["z2"]);              // scanned, so ticked again; z3 stays unticked
assert.equal(createLabel(next), "Create 2nd order for 1 runner");

// 10. Fewer than 10 ordered, or nobody left who can be collected: the card closes.
assert.equal(afterCreate(s.visit, "O-0143", s.visit.selected), null);
const onlyHeld = addScan(v, look(runner("h1", { blocker: "Kit already collected" }), [], "TGCG-G-0400")).visit;
assert.equal(afterCreate(onlyHeld, "O-0144", big.map((r) => r.registrationId)), null); // all x ordered, h1 held

// 11. bookingGroups: first-seen order, no booking together.
const g = bookingGroups([
  { name: "Asha", bookingCode: "TGCG-G-0012" }, { name: "Dev", bookingCode: null },
  { name: "Kunal", bookingCode: "TGCG-G-0031" }, { name: "Rohit", bookingCode: "tgcg-g-0012" },
]);
assert.deepEqual(g.map((x) => [x.title, x.runners.length]), [["Booking TGCG-G-0012", 2], ["No booking", 1], ["Booking TGCG-G-0031", 1]]);

console.log("visit.ts: all checks passed");
```

- [x] **Step 2: Run it, expect it to fail**

Run: `node --no-warnings "<scratchpad>/visit-check.ts"`
Expected: fails with `ERR_MODULE_NOT_FOUND` (no `visit.ts` yet).

- [x] **Step 3: Write `visit.ts`**

```ts
import type { DeskLookup, DeskRunner } from "@/lib/expo";

/*
 * The desk's New order card for one visit (docs/desk-multi-booking-order-design.md): the runners of every booking
 * scanned since the card opened, who is ticked, and the orders already made in this visit. All ticked runners go into
 * one order and one pigeonhole. Pure (no request, no React): DeskStation, the practice run and a check script use it.
 */

/** At most this many runners in one order (kit_create_order and the create-order request say the same). */
export const MAX_RUNNERS = 10;

/** One booking on the card, or one runner with no booking. */
export interface VisitSection {
  /** "booking:TGCG-G-0012", or "runner:<registration id>" for a runner whose booking has no code (or who has none). */
  key: string;
  bookingCode: string | null;
  /** The scanned runner first, then the rest of their booking (deskLookup's order). */
  runners: DeskRunner[];
}

export interface Visit {
  sections: VisitSection[];
  /** Ticked registration ids, in tick order. */
  selected: string[];
  /** Runners whose own pass or BIB was scanned: ticked again for the next order after a full one (plan choice C). */
  scanned: string[];
  /** Order codes already made in this visit: the next button says "2nd order". */
  orders: string[];
}

export const EMPTY_VISIT: Visit = { sections: [], selected: [], scanned: [], orders: [] };

/** Can't go in an order now: a blocker (kit_order_blocker) or an open desk remark (0051, choice H). */
export const held = (r: DeskRunner) => r.blocker !== null || r.deskRemarkOpen;

const onCard = (v: Visit, id: string) => v.sections.some((s) => s.runners.some((r) => r.registrationId === id));

export interface ScanResult {
  visit: Visit;
  /** The scanned runner was already on the card (in any section). */
  wasOnCard: boolean;
  /** The scanned runner is ticked now. */
  ticked: boolean;
  /** Not ticked because the order already has MAX_RUNNERS. */
  full: boolean;
}

/** One pass or BIB scanned at the desk: a new section for a new booking, else the runner is ticked where they are. */
export function addScan(v: Visit, l: DeskLookup): ScanResult {
  const r = l.scanned;
  const id = r.registrationId;
  const wasOnCard = onCard(v, id);
  let sections = v.sections;
  if (!wasOnCard) {
    const key = l.bookingCode ? `booking:${l.bookingCode.toUpperCase()}` : `runner:${id}`;
    const same = v.sections.find((s) => s.key === key);
    sections = same
      ? v.sections.map((s) => (s === same ? { ...s, runners: [...s.runners, r] } : s))
      : [...v.sections, { key, bookingCode: l.bookingCode, runners: [r, ...l.group] }];
  }
  const scanned = v.scanned.includes(id) ? v.scanned : [...v.scanned, id];
  const already = v.selected.includes(id);
  const full = !already && !held(r) && v.selected.length >= MAX_RUNNERS;
  const ticked = already || (!held(r) && !full);
  const selected = ticked && !already ? [...v.selected, id] : v.selected;
  return { visit: { ...v, sections, scanned, selected }, wasOnCard, ticked, full };
}

/** Tick or untick one runner. Ticking stops at MAX_RUNNERS (the same visit comes back unchanged). */
export function toggle(v: Visit, id: string, on: boolean): Visit {
  if (!on) return { ...v, selected: v.selected.filter((x) => x !== id) };
  if (v.selected.includes(id) || v.selected.length >= MAX_RUNNERS) return v;
  return { ...v, selected: [...v.selected, id] };
}

/** Tick every runner of one section who can be collected, keeping the ticks already made, up to MAX_RUNNERS. */
export function selectAll(v: Visit, key: string): Visit {
  const s = v.sections.find((x) => x.key === key);
  if (!s) return v;
  const add = s.runners.filter((r) => !held(r) && !v.selected.includes(r.registrationId)).map((r) => r.registrationId);
  return { ...v, selected: [...v.selected, ...add].slice(0, MAX_RUNNERS) };
}

/** Take one section, and its ticks, off the card. */
export function removeSection(v: Visit, key: string): Visit {
  const s = v.sections.find((x) => x.key === key);
  if (!s) return v;
  const gone = new Set(s.runners.map((r) => r.registrationId));
  return {
    ...v,
    sections: v.sections.filter((x) => x !== s),
    selected: v.selected.filter((id) => !gone.has(id)),
    scanned: v.scanned.filter((id) => !gone.has(id)),
  };
}

/**
 * After an order is made from `ordered`: the card for this visit's next order, or null to close the card. It stays only
 * when the order was full and runners who can be collected are left; the scanned ones among them are ticked again.
 */
export function afterCreate(v: Visit, code: string, ordered: string[]): Visit | null {
  if (ordered.length < MAX_RUNNERS) return null;
  const done = new Set(ordered);
  const sections = v.sections
    .map((s) => ({ ...s, runners: s.runners.filter((r) => !done.has(r.registrationId)) }))
    .filter((s) => s.runners.some((r) => !held(r)));
  if (sections.length === 0) return null;
  const left = new Set(sections.flatMap((s) => s.runners.filter((r) => !held(r)).map((r) => r.registrationId)));
  const scanned = v.scanned.filter((id) => !done.has(id));
  return { sections, scanned, selected: scanned.filter((id) => left.has(id)).slice(0, MAX_RUNNERS), orders: [...v.orders, code] };
}

/** How many sections have a ticked runner. */
export const bookingsTicked = (v: Visit) =>
  v.sections.filter((s) => s.runners.some((r) => v.selected.includes(r.registrationId))).length;

/** Runners on the card who can still be collected. */
export const leftToOrder = (v: Visit) => v.sections.reduce((n, s) => n + s.runners.filter((r) => !held(r)).length, 0);

/** "Booking TGCG-G-0012", "Same booking" (a booking with no code), or "No booking · TGCG-0457". */
export function sectionTitle(s: VisitSection) {
  if (s.bookingCode) return `Booking ${s.bookingCode}`;
  if (s.runners.length > 1) return "Same booking";
  const r = s.runners[0];
  return `No booking · ${r.registrationCode ?? r.name}`;
}

const ordinal = (n: number) => (n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);

/** "Create order for 5 runners · 3 bookings", "Create 2nd order for 3 runners". */
export function createLabel(v: Visit) {
  const n = v.selected.length;
  const b = bookingsTicked(v);
  const head = v.orders.length > 0 ? `Create ${ordinal(v.orders.length + 1)} order for` : "Create order for";
  return `${head} ${n} runner${n === 1 ? "" : "s"}${b > 1 ? ` · ${b} bookings` : ""}`;
}

/** An order's runners under their booking, in first-seen order; every runner with no booking in one "No booking" group. */
export function bookingGroups<T extends { bookingCode: string | null }>(runners: T[]) {
  const groups = new Map<string, { key: string; title: string; runners: T[] }>();
  for (const r of runners) {
    const k = r.bookingCode?.toUpperCase() ?? "";
    const g = groups.get(k) ?? { key: k || "none", title: r.bookingCode ? `Booking ${r.bookingCode}` : "No booking", runners: [] };
    g.runners.push(r);
    groups.set(k, g);
  }
  return [...groups.values()];
}
```

- [x] **Step 4: Run the check, expect it to pass**

Run: `node --no-warnings "<scratchpad>/visit-check.ts"`
Expected: `visit.ts: all checks passed`

- [x] **Step 5: Type-check and lint**

Run: `npx tsc --noEmit` then `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/kit/desk/visit.ts"`
Expected: no output from either.

---

### Task 2: `NewOrderCard` with sections

**Files:**
- Modify: `src/app/(app)/admin/(protected)/kit/desk/DeskStation.tsx` (top constants; `held`; `NewOrderCard`)

- [x] **Step 1: Turn both files to LF**

```bash
python -c "
for p in [r'src/app/(app)/admin/(protected)/kit/desk/DeskStation.tsx', r'src/app/(app)/v/practice/scripts/desk.tsx']:
    b=open(p,'rb').read(); open(p,'wb').write(b.replace(b'\r\n',b'\n')); print(p, open(p,'rb').read().count(b'\r\n'))"
```
Expected: `0` for each. `git status --short` shows neither file changed (the index is LF).

- [x] **Step 2: Imports and the two moved rules**

Add after the `DeskTag` import:

```ts
import {
  EMPTY_VISIT, MAX_RUNNERS, addScan, afterCreate, bookingGroups, bookingsTicked, createLabel, held, leftToOrder,
  removeSection, sectionTitle, selectAll, toggle, type Visit,
} from "./visit";
```

Delete `const MAX_RUNNERS = 10;` (line 17). Delete the `held` definition at the end of the file:

```ts
/** Can't go in an order now: a blocker (kit_order_blocker) or an open desk remark (0051, choice H). */
const held = (r: DeskRunner) => r.blocker !== null || r.deskRemarkOpen;
```

- [x] **Step 3: Replace `NewOrderCard`**

Replace the whole `export function NewOrderCard(…) { … }` with:

```tsx
export function NewOrderCard({
  visit,
  onChange,
  busy,
  onCreate,
  onClear,
}: {
  visit: Visit;
  onChange: (v: Visit) => void;
  busy: boolean;
  onCreate: () => Promise<boolean>;
  onClear: () => void;
}) {
  const count = visit.selected.length;
  const full = count >= MAX_RUNNERS;
  const last = visit.orders[visit.orders.length - 1];
  const left = leftToOrder(visit);
  const remove = (key: string) => (visit.sections.length === 1 ? onClear() : onChange(removeSection(visit, key)));

  return (
    <NowCard
      label={last ? "New order · same visit" : "New order"}
      title={last ? `${left} runner${left === 1 ? "" : "s"} still to order` : "Check the runners"}
      aside={
        <Button onClick={onClear} className="h-11!">
          Clear
        </Button>
      }
    >
      {last && (
        <p className="text-14 text-ink-secondary">
          {last} took {MAX_RUNNERS} runners. These stay on the card for the next order.
        </p>
      )}

      {visit.sections.map((s) => {
        const ticked = s.runners.filter((r) => visit.selected.includes(r.registrationId)).length;
        const open = s.runners.filter((r) => !held(r) && !visit.selected.includes(r.registrationId)).length;
        const title = sectionTitle(s);
        return (
          <div key={s.key} className="rounded-8 border border-line-secondary px-3 pb-1 pt-2">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-14 font-semibold text-ink">{title}</p>
                <p className="text-14 text-ink-tertiary">
                  {ticked} of {s.runners.length} ticked
                </p>
              </div>
              {open > 0 && s.runners.length > 1 && (
                <Button className="h-11!" onClick={() => onChange(selectAll(visit, s.key))} disabled={busy || full}>
                  Select all
                </Button>
              )}
              <Button className="h-11! w-11! px-0!" aria-label={`Remove ${title}`} onClick={() => remove(s.key)} disabled={busy}>
                <Icon name="close" size={18} />
              </Button>
            </div>
            <ul className="relative mt-1 max-h-[320px] divide-y divide-line-secondary overflow-y-auto border-t border-line-secondary">
              {s.runners.map((r) => {
                const checked = visit.selected.includes(r.registrationId);
                return (
                  <RunnerRow
                    key={r.registrationId}
                    r={r}
                    checked={checked}
                    onToggle={(on) => onChange(toggle(visit, r.registrationId, on))}
                    disabled={busy || (full && !checked)}
                  />
                );
              })}
            </ul>
          </div>
        );
      })}

      {full && (
        <p className="text-14 text-on-tint-orange">At most {MAX_RUNNERS} runners per order. The rest stay here for a second order.</p>
      )}
      {visit.sections.length > 1 && (
        <p className="text-14 text-ink-secondary">
          {count} of {MAX_RUNNERS} ticked · one pigeonhole for all of them
        </p>
      )}

      <Button variant="dark" className={NOW_BUTTON} disabled={busy || count === 0} onClick={() => void onCreate()}>
        {busy ? "Creating…" : createLabel(visit)}
      </Button>
    </NowCard>
  );
}
```

- [x] **Step 4: Check the icon name**

Run: `grep -n "close" src/components/ds/Icon.tsx | head -5`
Expected: a `close` entry. If the icon set calls it something else (`x`, `cross`), use that name in Step 3.

Type-check waits for Task 3 (the station still passes the old props).

---

### Task 3: the station keeps a `Visit`

**Files:**
- Modify: `src/app/(app)/admin/(protected)/kit/desk/DeskStation.tsx` (state, desk move reset, `onScan`, `createOrder`, render, scan label)

- [x] **Step 1: State**

```ts
  const [lookup, setLookup] = useState<DeskLookup | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
```
becomes
```ts
  // The New order card for the visit at the desk (docs/desk-multi-booking-order-design.md): empty = no card.
  const [visit, setVisit] = useState<Visit>(EMPTY_VISIT);
```

- [x] **Step 2: The desk-move reset** (in `refreshBoard`)

```ts
          setLookup(null);
          setSelected([]);
          setPreview(null);
```
becomes
```ts
          setVisit(EMPTY_VISIT);
          setPreview(null);
```

- [x] **Step 3: The lookup in `onScan`**

```ts
    const res = await postExpo<{ lookup?: DeskLookup }>({ action: "desk-lookup", eventId, code: value });
    setBusy(false);
    if (!res.ok || !res.lookup) {
      setBanner(alertFrom(false, res.message ?? "Runner not found"));
      setLookup(null);
      buzz();
      return false;
    }
    setLookup(res.lookup);
    setSelected(held(res.lookup.scanned) ? [] : [res.lookup.scanned.registrationId]);
    // A runner who can't be collected now (already collected, in another order, corporate): a warning.
    // An open desk remark (0051, choice H): the runner goes to the support desk first.
    const { name, blocker, deskRemarkOpen } = res.lookup.scanned;
    setBanner(
      blocker
        ? { tone: "warn", title: name, text: blocker }
        : deskRemarkOpen
          ? { tone: "warn", title: name, text: "Has a desk remark: send them to the support desk." }
          : null
    );
    return true;
```
becomes
```ts
    const res = await postExpo<{ lookup?: DeskLookup }>({ action: "desk-lookup", eventId, code: value });
    setBusy(false);
    if (!res.ok || !res.lookup) {
      // The card stays as it is (plan choice D): one bad scan doesn't lose the visit.
      setBanner(alertFrom(false, res.message ?? "Runner not found"));
      buzz();
      return false;
    }
    // Another pass while the card is open adds its booking below (or ticks a runner already listed).
    const { visit: next, wasOnCard, ticked, full } = addScan(visit, res.lookup);
    setVisit(next);
    // A runner who can't be collected now (already collected, in another order, corporate): a warning.
    // An open desk remark (0051, choice H): the runner goes to the support desk first.
    const { name, blocker, deskRemarkOpen } = res.lookup.scanned;
    const booking = res.lookup.bookingCode;
    setBanner(
      blocker
        ? { tone: "warn", title: name, text: blocker }
        : deskRemarkOpen
          ? { tone: "warn", title: name, text: "Has a desk remark: send them to the support desk." }
          : full
            ? { tone: "warn", title: `${name} not ticked`, text: `At most ${MAX_RUNNERS} runners per order. Create this one, then the next.` }
            : wasOnCard
              ? { tone: "note", title: `${name} is already on the card`, text: ticked ? "Ticked." : undefined }
              : visit.sections.length > 0
                ? { tone: "done", title: `Added ${name}`, text: booking ? `Booking ${booking}` : "No booking: a section of their own" }
                : null
    );
    return true;
```

- [x] **Step 4: `createOrder`**

```ts
    if (!station || selected.length === 0) return false;
    setBusy(true);
    const res = await postExpo<{ code?: string; crate?: string; special?: boolean }>({
      action: "create-order",
      eventId,
      station,
      registrationIds: selected,
    });
```
becomes
```ts
    if (!station || visit.selected.length === 0) return false;
    const ids = visit.selected;
    const bookings = bookingsTicked(visit);
    setBusy(true);
    const res = await postExpo<{ code?: string; crate?: string; special?: boolean }>({
      action: "create-order",
      eventId,
      station,
      registrationIds: ids,
    });
```

and

```ts
    setBanner({
      tone: "done",
      title: `Order ${res.code} → pigeonhole ${res.crate}`,
      text: res.special
        ? "Ask the runner to wait. A super user does the special task first, then it turns Ready at the top."
        : "Ask the runner to wait; it turns Ready at the top.",
    });
    setLookup(null);
    setSelected([]);
    void refreshBoard();
```
becomes
```ts
    setBanner({
      tone: "done",
      title: `Order ${res.code} → pigeonhole ${res.crate}`,
      text:
        (bookings > 1 ? `${ids.length} runners · ${bookings} bookings. ` : "") +
        (res.special
          ? "Ask the runner to wait. A super user does the special task first, then it turns Ready at the top."
          : "Ask the runner to wait; it turns Ready at the top."),
    });
    // A full order with runners left: the card stays for the visit's next order (plan choice C).
    setVisit(afterCreate(visit, res.code ?? "", ids) ?? EMPTY_VISIT);
    void refreshBoard();
```

- [x] **Step 5: The scan label**

```ts
  const scanLabel = "Scan runner pass / BIB, or a pigeonhole label to hand over";
```
becomes
```ts
  const cardOpen = visit.sections.length > 0;
  const scanLabel = cardOpen
    ? "Scan another pass to add its booking, or a pigeonhole label to hand over"
    : "Scan runner pass / BIB, or a pigeonhole label to hand over";
```

- [x] **Step 6: The render**

```tsx
          {lookup ? (
            <>
              <NewOrderCard
                lookup={lookup}
                selected={selected}
                onChange={setSelected}
                busy={busy}
                onCreate={createOrder}
                onClear={() => {
                  setLookup(null);
                  setSelected([]);
                }}
              />
```
becomes
```tsx
          {cardOpen ? (
            <>
              <NewOrderCard
                visit={visit}
                onChange={setVisit}
                busy={busy}
                onCreate={createOrder}
                onClear={() => setVisit(EMPTY_VISIT)}
              />
```

- [x] **Step 7: No old names left**

Run: `grep -n "setLookup\|setSelected\|\bselected\b\|lookup\b" "src/app/(app)/admin/(protected)/kit/desk/DeskStation.tsx"`
Expected: only `visit.selected`, `res.lookup` and the `desk-lookup` action, no `setLookup`/`setSelected`.

- [x] **Step 8: Type-check and lint**

Run: `npx tsc --noEmit` then `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/kit/desk/DeskStation.tsx"`
Expected: tsc errors only from `v/practice/scripts/desk.tsx` (old props: Task 5); eslint only "`bookingGroups` is defined but never used" (Task 4 uses it). Fix anything else.

---

### Task 4: the handover lists runners by booking

**Files:**
- Modify: `src/app/(app)/admin/(protected)/kit/desk/DeskStation.tsx` (`HandoverModal`)

- [x] **Step 1: The groups and a row helper**

After `const takeFrom = …;` add:

```tsx
  // A mixed order (several bookings, one pigeonhole): the runners under their booking (plan choice G).
  const groups = bookingGroups(order.runners);
  const runnerRow = (r: DeskOrder["runners"][number]) => (
    <li key={`${r.name}-${r.bib}`} className="flex items-center gap-4 py-3">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-20 font-semibold text-ink">{r.name}</span>
        <span className="block text-14 text-ink-tertiary">
          {[r.category, r.tshirt ? `T-shirt ${r.tshirt}` : null].filter(Boolean).join(" · ")}
        </span>
      </span>
      <span className="font-mono text-24 font-semibold text-ink">{r.bib ?? "—"}</span>
    </li>
  );
```

- [x] **Step 2: The subtitle**

```tsx
        isReady
          ? `Check the name and BIB with the runner. ${takeFrom}.`
```
becomes
```tsx
        isReady
          ? `${groups.length > 1 ? `${order.runners.length} runners from ${groups.length} bookings. ` : ""}Check the name and BIB with the runner. ${takeFrom}.`
```

- [x] **Step 3: The list**

```tsx
      <ul className="divide-y divide-line-secondary">
        {order.runners.map((r) => (
          <li key={`${r.name}-${r.bib}`} className="flex items-center gap-4 py-3">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-20 font-semibold text-ink">{r.name}</span>
              <span className="block text-14 text-ink-tertiary">
                {[r.category, r.tshirt ? `T-shirt ${r.tshirt}` : null].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className="font-mono text-24 font-semibold text-ink">{r.bib ?? "—"}</span>
          </li>
        ))}
      </ul>
```
becomes
```tsx
      {groups.length > 1 ? (
        groups.map((g) => (
          <div key={g.key}>
            <p className="mt-3 text-14 font-semibold uppercase tracking-wide text-ink-tertiary">
              {g.title} · {g.runners.length}
            </p>
            <ul className="divide-y divide-line-secondary">{g.runners.map(runnerRow)}</ul>
          </div>
        ))
      ) : (
        <ul className="divide-y divide-line-secondary">{order.runners.map(runnerRow)}</ul>
      )}
```

- [x] **Step 4: Type-check and lint**

Same commands as Task 3 Step 8. Expected: only the practice script's tsc errors remain; eslint silent.

---

### Task 5: the practice run keeps a `Visit`

**Files:**
- Modify: `src/app/(app)/v/practice/scripts/desk.tsx`

- [x] **Step 1: Import and state type**

Add after the `DeskStation` import:

```ts
import { EMPTY_VISIT, addScan, type Visit } from "../../../admin/(protected)/kit/desk/visit";
```

```ts
type DeskRun = { selected: string[]; holeScanned: boolean };
```
becomes
```ts
type DeskRun = { visit: Visit; holeScanned: boolean };
```

and

```ts
  initial: { selected: [], holeScanned: false },
```
becomes
```ts
  initial: { visit: EMPTY_VISIT, holeScanned: false },
```

- [x] **Step 2: Step 1's scan**

```ts
                  ctx.next({ selected: [ASHA.registrationId] });
```
becomes
```ts
                  ctx.next({ visit: addScan(EMPTY_VISIT, LOOKUP).visit });
```

- [x] **Step 3: Step 2's card**

```tsx
      why: () => "Family or friends in the same booking show under her: tick who is collecting now.",
```
becomes
```tsx
      why: () => "Her booking shows under her: tick who is collecting now. Scanning another pass adds that booking below.",
```

and

```tsx
            <NewOrderCard
              lookup={LOOKUP}
              selected={ctx.state.selected}
              onChange={(ids) => ctx.set({ selected: ids })}
```
becomes
```tsx
            <NewOrderCard
              visit={ctx.state.visit}
              onChange={(visit) => ctx.set({ visit })}
```

- [x] **Step 4: `ASHA` still used?**

Run: `grep -n "ASHA" "src/app/(app)/v/practice/scripts/desk.tsx"`
Expected: still used by `DeskFrame` (`ASHA.name`), so the import stays. If not, drop it from the import.

- [x] **Step 5: Type-check and lint**

Run: `npx tsc --noEmit` then `npx eslint --max-warnings=0 "src/app/(app)/v/practice/scripts/desk.tsx" "src/app/(app)/admin/(protected)/kit/desk/DeskStation.tsx" "src/app/(app)/admin/(protected)/kit/desk/visit.ts"`
Expected: no output.

---

### Task 6: whole checks

- [x] **Step 1: The rules again**

Run: `node --no-warnings "<scratchpad>/visit-check.ts"`
Expected: `visit.ts: all checks passed`

- [x] **Step 2: Lint the whole app and build**

Run: `npx eslint --max-warnings=0 src` then `npx next build --webpack`
Expected: eslint silent; the build ends with the route table and no error.

- [x] **Step 3: Line endings**

```bash
python -c "
for p in [r'src/app/(app)/admin/(protected)/kit/desk/DeskStation.tsx', r'src/app/(app)/admin/(protected)/kit/desk/visit.ts', r'src/app/(app)/v/practice/scripts/desk.tsx', r'docs/desk-multi-booking-order-design.md', r'docs/desk-multi-booking-order-plan.md']:
    print(p, open(p,'rb').read().count(b'\r\n'))"
```
Expected: `0` for every file.

---

### Task 7: browser checks (read-only)

Playwright MCP on `http://localhost:3000` (`npm run dev` if not running), signed in as an admin.

- [x] **Step 1: Find real passes (read-only query)**

With the Supabase MCP (`project_id` `cmejzvezkncotffknxol`, never the `.mcp.json` server). The event id is the one the admin pages use (the event switcher); `select id, name from events limit 10;` lists them. Then:

```sql
select g.booking_code, count(*) as runners, min(r.registration_code) as a_pass
from registrations r join registration_groups g on g.id = r.group_id
where r.event_id = '<event id>' and r.payment_status = 'paid' and coalesce(r.kit_channel, '') <> 'corporate'
group by g.booking_code having count(*) between 2 and 4
order by g.booking_code limit 3;

select r.registration_code from registrations r
where r.event_id = '<event id>' and r.payment_status = 'paid' and r.group_id is null
  and coalesce(r.kit_channel, '') <> 'corporate' limit 1;
```
Note two bookings' passes and one solo pass. Write them nowhere but the scratchpad.

- [x] **Step 2: Mock the writes before anything else**

`browser_run_code_unsafe`:

```js
async (page) => {
  await page.route("**/api/admin/kit/expo", async (route) => {
    const body = route.request().postDataJSON() ?? {};
    if (body.action === "create-order") {
      await route.fulfill({ json: { ok: true, code: "O-TEST", crate: "A-1", special: false, message: "mock" } });
    } else if (body.action === "fulfil" || body.action === "cancel-order") {
      await route.fulfill({ json: { ok: false, message: "mocked: no write in checks" } });
    } else if (body.action === "order-preview" && String(body.code).toUpperCase() === "O-TEST") {
      const r = (name, bib, bookingCode) => ({ name, bib, tshirt: "M", category: "10K", registrationCode: `P-${bib}`, bookingCode });
      await route.fulfill({ json: { ok: true, order: {
        id: "00000000-0000-0000-0000-000000000001", code: "O-TEST", station: "A", status: "ready", crate: "A-1",
        createdAt: new Date().toISOString(), readyAt: new Date().toISOString(), fulfilledAt: null,
        runners: [r("Asha Verma", "2104", "TGCG-G-0012"), r("Dev Patel", "5230", null), r("Kunal Sahu", "1123", "TGCG-G-0031"), r("Rohit Verma", "1088", "TGCG-G-0012")],
        tasks: [], bagsNeeded: 0, special: null, bibMissing: [] } } });
    } else {
      await route.continue();
    }
  });
}
```

- [x] **Step 3: Three bookings on one card (390 px)**

`browser_resize` 390×844, open `/admin/kit/desk`, choose desk A. Scan (type + Enter) booking 1's pass, then booking 2's, then the solo pass.
Expected:
- three sections in scan order; each scanned runner ticked;
- banners "Added <name>" with "Booking …" / "No booking: a section of their own";
- the summary "3 of 10 ticked · one pigeonhole for all of them";
- the button "Create order for 3 runners · 3 bookings";
- nothing scrolls sideways.

- [x] **Step 4: Rescan, remove, bad scan**

- Scan booking 1's pass again → "is already on the card", no new section.
- Scan `NOPE-123` → error banner, the card unchanged.
- Untick and tick a runner; Select all in booking 1 → its runners ticked.
- × on the solo section → it goes, its tick with it.

- [x] **Step 5: Create (mocked)**

Press Create. Expected: banner "Order O-TEST → pigeonhole A-1" with "… runners · 2 bookings."; the card closes (fewer than 10). In the network log only the mocked `create-order` call, answered by the mock.

- [x] **Step 6: Over 10 (mocked lookups)**

Add a second route ahead of the first (Playwright runs the newest route first):

```js
async (page) => {
  const mk = (id, name) => ({ registrationId: id, name, registrationCode: `MOCK-${id.slice(-2)}`, bib: id.slice(-4), category: "10K",
    tshirt: "M", blocker: null, deskRemark: null, deskRemarkOpen: false, savedKit: false, hasSpecialRemark: false,
    defaultItems: { bib: 1, tshirt: { M: 1 }, bags: 1, superhero: 0 } });
  const id = (n) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
  const A = Array.from({ length: 8 }, (_, i) => mk(id(i + 10), `Alpha ${i + 1}`));
  const B = Array.from({ length: 4 }, (_, i) => mk(id(i + 30), `Bravo ${i + 1}`));
  await page.route("**/api/admin/kit/expo", async (route) => {
    const body = route.request().postDataJSON() ?? {};
    if (body.action !== "desk-lookup") return route.fallback();
    const c = String(body.code).toUpperCase();
    if (c === "MOCK-A") return route.fulfill({ json: { ok: true, lookup: { scanned: A[0], group: A.slice(1), bookingCode: "MOCK-G-A" } } });
    if (c === "MOCK-B1") return route.fulfill({ json: { ok: true, lookup: { scanned: B[0], group: B.slice(1), bookingCode: "MOCK-G-B" } } });
    if (c === "MOCK-B2") return route.fulfill({ json: { ok: true, lookup: { scanned: B[1], group: [B[0], ...B.slice(2)], bookingCode: "MOCK-G-B" } } });
    return route.fallback();
  });
}
```

Clear the card. Scan `MOCK-A`, Select all (8), scan `MOCK-B1` (9), tick Bravo 3 (10), scan `MOCK-B2`.
Expected:
- at 10, unticked boxes disabled and "At most 10 runners per order…";
- `MOCK-B2` gives "Bravo 2 not ticked";
- Create → the card stays: "NEW ORDER · SAME VISIT", "2 runners still to order", "O-TEST took 10 runners…", Bravo 2 ticked (scanned), Bravo 4 unticked, button "Create 2nd order for 1 runner".

- [x] **Step 7: Handover grouped**

Clear. Scan `O-TEST`. Expected: the pop-up says "4 runners from 3 bookings." and lists "BOOKING TGCG-G-0012 · 2" (Asha, Rohit), "NO BOOKING · 1", "BOOKING TGCG-G-0031 · 1". Its steps are the current ones (pigeonhole, then the runner's QR; no kit scan). Close it; don't finish the handover.

- [x] **Step 8: Laptop width and the practice run**

- Resize to 1366×900 and repeat Step 3 briefly: the card fits the left column, no overflow.
- Open the Desk practice run from `/v` (Practice): scan the pretend pass, the card shows Asha's section with her ticked, Create moves on, the run finishes. An admin's practice run is never saved.

- [x] **Step 9: Console**

`browser_console_messages`: no errors from the desk (React key warnings included).

---

### Task 8: commit and push (after the user's yes)

- [x] **Step 1: Ask the user** to commit and push, naming the files: `kit/desk/visit.ts`, `kit/desk/DeskStation.tsx`, `v/practice/scripts/desk.tsx`, this plan and the design doc. Wait for the yes.

- [x] **Step 2: Fetch and commit**

```bash
git fetch
git status --short
git add "src/app/(app)/admin/(protected)/kit/desk/visit.ts" "src/app/(app)/admin/(protected)/kit/desk/DeskStation.tsx" "src/app/(app)/v/practice/scripts/desk.tsx" docs/desk-multi-booking-order-design.md docs/desk-multi-booking-order-plan.md
git commit -m "Desk: one order for several bookings. A second pass scanned while the New order card is open adds its booking as another section (Select all, remove, Clear), and every ticked runner goes into one order in one pigeonhole (10 at most; after a full order the rest stay for the next). The handover lists a mixed order's runners by booking. No database change.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
Leave out `.mcp.json` and the uncommitted `0072_*` files: they aren't part of this work.

- [x] **Step 3: Push**

If `main` moved: `git pull --rebase`, then Task 6 Step 3 again. Then `git push`. Follow the push notes in memory (`project_git_push_workflow.md`) if the plain push is refused.

- [x] **Step 4: Deploy**

With the Vercel MCP, wait for the deploy of the commit to be READY. Open `/admin/kit/desk` on the live site, scan nothing that writes; check the idle desk loads.

- [x] **Step 5: Tick this plan and add the Progress row** (committed with the next change, or on its own if the user asks).

---

## Progress

| Date | Task | Note |
|---|---|---|
| 2026-12-19 | Plan written | |
| 2026-12-19 | Plan checked against `main` `b518a7c` | after 0079–0082: snippets still match; LF step covers the practice script; mock order gets `bibMissing`; choice I (BIB holds) |
| 2026-12-19 | Tasks 1–6 done | rule checks passed; tsc clean; eslint clean on the 3 files (whole-app eslint: 5 errors + 3 warnings, all in `src/site/**`, there before this work); `next build --webpack` passed; 0 CRLF |
| 2026-12-19 | Task 7 browser checks passed (writes mocked) | 3 fixes at 390 px: Create label wraps (`h-auto! min-h-14 whitespace-normal!`), section title wraps between words only (booking code kept whole); practice coach line no longer says "her booking" (Asha has none). Practice run finishes; no console errors |
| 2026-12-19 | Task 8: PUSHED `380d5cb`, deploy READY | live check on www.tgcg.run desk A: two bookings on one card, "2 of 10 ticked · one pigeonhole for all of them", Clear empties it (writes blocked, nothing created) |
