# Volunteer screens, the Now card: Implementation Plan

> **For agentic workers:** steps use checkbox (`- [ ]`) syntax for tracking. Tick each step when it is done and add a Progress row.

**Goal:** On every volunteer screen (Picker, Desk, Handover, Restock, Inbound) the one next step is the first and biggest thing under the header. It sits in a "Now" card with the scan field or one 56 px button inside it. Status and lists move below. Long screens keep their main button stuck to the bottom. Help text is at least 14 px and buttons at least 44 px. Nothing scrolls sideways.

**Design:** `docs/volunteer-now-card-design.md` (approved 14 Dec 2026). Mockup: https://claude.ai/artifact/8rM7soR4BVuZ26iFNvmmCi.

**Architecture:**
- **One new shared file,** `kit/NowCard.tsx`:
  - `NowCard` (tone, label, title, aside, content);
  - `StickyActions` (a bottom bar);
  - `NOW_BUTTON` (the 56 px class);
  - `ChoiceChips` (wrapping single choice).
  - It makes no request, so the views and the practice scripts may import it.
- **The scan field** gets a `big` size.
- **The picker's screen between tasks** becomes `PickerHome` (new file). The desk's Now card becomes `DeskNow`, exported from `DeskStation.tsx`. Both are used by their station and by its practice script, because those two practice scripts draw their own copy of the station's layout.
- **The handover, restock and inbound views** change in place. Their practice runs draw the same views.
- **No data, API or migration change.**

**Tech stack:** Next.js 16.3 App Router (client components), React 19.2, Tailwind 4 with the Dock tokens (`text-28`, `text-36`, `bg-tint-*`, `border-dark`), the Dock components in `@/components/ds`.

**Testing note:**
- There is no JS test runner, and this is layout only.
- Per task: `npx tsc --noEmit` and `npx eslint --max-warnings=0 <files>`. Then `npx next build --webpack` (Task 10).
- Then read-only browser checks at 390 px and laptop width on `http://localhost:3000` (Task 11). They go through the idle screens and every practice run; an admin's practice run is never saved.
- The user tries it on a phone (Task 13).

**Commit:** one, at Task 12, only after the user's yes and a `git fetch`. It holds the code, this plan, the design, and the uncommitted Task 8 ticks plus Progress row in `docs/other-spare-folders-plan.md`.

**Deploy:** no migration. Open volunteer phones take the new screens when they reload, or when the app next refreshes after the deploy.

Short paths: `kit/…` = `src/app/(app)/admin/(protected)/kit/…`, `v/…` = `src/app/(app)/v/…`.

---

## Ground rules

- No migration. No Supabase writes. The browser checks press nothing that writes: no real Start, Pause, Accept, Create order, Refill, Make or Sign off. Practice runs are fine (an admin's run is never saved). In a practice run, click only inside the practice overlay (`div.fixed.inset-0.z-[90]`).
- Files stay LF. Every file in this plan is LF in the tree today. Check with Python after any rebase.
- Codes are never monospace (`--font-mono: inherit` already does this; don't add a monospace font). No `window.confirm`. The user's email goes into no file or commit.
- `v/practice/**` imports no kit API client (eslint). `kit/NowCard.tsx` and `kit/picker/PickerHome.tsx` import none.
- The station views listed in `eslint.config.mjs` (HandoverViews, RestockView, InboundViews…) make no request. Keep it so.
- The dev server is `http://localhost:3000`, never `127.0.0.1`. It uses the production database.
- Other people push to `main`: `git fetch` before the push.

## Choices this plan makes

| | Choice | Why |
|---|---|---|
| A | **One `NowCard` component with four tones** (wait white, ring orange, urgent red, done green), a 14 px upper-case label, a 28 px title and a content column. | One look everywhere; the tones match the alert colours the stations already use. |
| B | **`NOW_BUTTON = "h-14! w-full text-18!"`** for every main button in a Now card or bottom bar. | 56 px, as designed. |
| C | **`ScanInput big`**: 56 px field and camera button, 16 px label. Used inside Now cards only. | The scan is the main action there. |
| D | **`PickerHome`** draws the Now card plus the status card; Start stays green as today. The offer card stays `OfferCard` (already orange, 56 px Accept) and is passed in as the Now card while it rings. | The station and the picker practice share it; Start becomes the full-width button. |
| E | **During a task the step comes first, and the camera goes inside the step's card.** The camera is 36 % of the screen high (min 220 px), down from 55 %. | Design 3, Picker. The camera stays on screen. |
| F | **`DeskNow`**: the oldest ready order big with the scan field; other ready orders as buttons; with none ready, "Scan the next runner's pass or BIB". The separate "Ready to hand over" card goes. With a New order open, `DeskNow` shows under it without a scan field. | One scan field on screen at a time; the desk's scan handler is unchanged. |
| G | **Handover steps come from what is already known:** not all boxes scanned → step 1; boxes out, receiver not `checked` → step 2; both → ready. The receiver card (`receiverCheck`) is drawn right under the Now card, unchanged. | No new state; ReceiverCheck stays as it is. |
| H | **Handover bottom bar:** Sign off (or the part question) plus a small Report short, which opens the form in the Report short card and scrolls to it. | Design 3, Handover. |
| I | **Restock Now card:** a scanned box first, else the oldest alert (`board.open[0]`), else "All bins stocked". The scan field is always inside it. | The box being emptied is the task in hand. |
| J | **Inbound Create:** a summary Now card; `ChoiceChips` for item and size; preset buttons and the "Other" box at 44 px. Make sits in `StickyActions` on a phone; on the Inventory page (`wide`) it stays in the form. | Design 3, Inbound. |
| K | **Special tasks in the volunteer app** (`onScreen`): nothing at 0, for admins too; with tasks, an orange Now card. On the picker screen with an offer or task (`attention`), they go under the station. The Support desk keeps its Card. | Design 2. |
| L | **The size sweep is mechanical** (Task 9): `text-12` help and label text becomes `text-14`, and `size="sm"` buttons lose `sm` and get `h-11!`, in the volunteer view files. | Design 2, sizes. One pass, easy to check with grep. |

## File map

| File | Change |
|---|---|
| `kit/NowCard.tsx` | new: `NowCard`, `StickyActions`, `NOW_BUTTON`, `ChoiceChips` (Task 1) |
| `kit/ScanInput.tsx` | `big` prop (Task 1) |
| `kit/SpecialTasksPanel.tsx` | `onScreen`: hidden at 0, Now card with tasks (Task 2) |
| `v/VolunteerApp.tsx` | special tasks `onScreen`, under the picker's offer or task (Task 2) |
| `kit/picker/PickerHome.tsx` | new: the picker's screen between tasks (Task 3) |
| `kit/picker/PickerStation.tsx` | uses `PickerHome` (Task 3) |
| `v/practice/scripts/picker.tsx` | `StationCard` uses `PickerHome` (Task 3) |
| `kit/picker/TaskScreen.tsx`, `kit/picker/TaskCamera.tsx` | step first, camera inside it, shorter camera (Task 4) |
| `kit/picker/CorporateTask.tsx` | the step and scan first, the due table below (Task 4) |
| `kit/desk/DeskStation.tsx` | `DeskNow`; New order as a Now card; status line below (Task 5) |
| `v/practice/scripts/desk.tsx` | `DeskFrame` draws `DeskNow` (Task 5) |
| `kit/handover/HandoverViews.tsx` | step Now card, item lines, boxes card, bottom bar (Task 6) |
| `kit/restock/RestockView.tsx` | Now card (Task 7) |
| `kit/inbound/InboundViews.tsx`, `kit/inbound/MakeKits.tsx`, `kit/inbound/OpenBuild.tsx` | Create summary, chips, sticky Make; Put away and Make kits Now cards (Task 8) |
| the files above plus `kit/handover/ReceiverCheck.tsx`, `kit/handover/ShortForm.tsx`, `kit/inbound/PackingList.tsx` | size sweep (Task 9) |
| `docs/volunteer-now-card-plan.md`, `docs/volunteer-now-card-design.md` | this plan, the design |

---

## Task 1: The shared pieces

**Files:** Create `kit/NowCard.tsx`; modify `kit/ScanInput.tsx`.

- [x] **Step 1:** create `kit/NowCard.tsx`:

```tsx
import type { ReactNode } from "react";

/**
 * The volunteer screens' Now card (docs/volunteer-now-card-design.md section 2): the first thing under the header,
 * holding the one next step: a label line, the step in large type, and its control (the scan field or one full-width
 * button). No request: the station views and the practice scripts both draw it.
 */
export type NowTone = "wait" | "ring" | "urgent" | "done";

const TONES: Record<NowTone, { box: string; label: string }> = {
  wait: { box: "border-dark bg-white", label: "text-ink-tertiary" },
  ring: { box: "border-[#F7B27A] bg-tint-orange", label: "text-on-tint-orange" },
  urgent: { box: "border-[#FDA29B] bg-tint-red", label: "text-on-tint-red" },
  done: { box: "border-[#75E0A7] bg-tint-green", label: "text-on-tint-green" },
};

/** The main button in a Now card or a StickyActions bar: full width, 56 px, 18 px type. */
export const NOW_BUTTON = "h-14! w-full text-18!";

export default function NowCard({
  tone = "wait",
  label,
  title,
  aside,
  children,
  className = "",
}: {
  tone?: NowTone;
  /** The short line on top (14 px, upper case): "You're paused", "Step 1 · Boxes". */
  label: ReactNode;
  /** The step, in large type. */
  title?: ReactNode;
  /** Top right: a ringing clock, a waiting time, Clear. */
  aside?: ReactNode;
  /** The control and any short lines under the title. */
  children?: ReactNode;
  className?: string;
}) {
  const t = TONES[tone];
  return (
    <section className={`rounded-12 border-2 px-4 py-4 ${t.box} ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className={`text-14 font-semibold uppercase tracking-wide ${t.label}`}>{label}</p>
          {title !== undefined && <div className="mt-1 break-words text-28 font-semibold text-ink">{title}</div>}
        </div>
        {aside && <div className="shrink-0 text-right">{aside}</div>}
      </div>
      {children && <div className="mt-3 flex flex-col gap-3">{children}</div>}
    </section>
  );
}

/**
 * A long screen's main button, stuck to the bottom of the screen (an open handover order, Inbound Create on a phone).
 * The volunteer app's main column has px-3: -mx-3 takes the bar to the screen's edges.
 */
export function StickyActions({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 -mx-3 flex flex-col gap-2 border-t border-line-secondary bg-white px-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-2.5">
      {children}
    </div>
  );
}

/** One choice of a few, as 44 px buttons that wrap onto more lines (no sideways scrolling). */
export function ChoiceChips<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  /** For screen readers: what is being chosen. */
  label: string;
  value: T | null;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={`h-11 rounded-8 border px-3.5 text-16 font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
              on ? "border-dark bg-dark text-white" : "border-line bg-white text-ink hover:bg-surface-tertiary"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
```

- [x] **Step 2:** `kit/ScanInput.tsx`: add the `big` prop. In the destructuring add `big = false,` after `pretend = null,`, and in the type after `pretend?: Pretend | null;`:

```tsx
  /** Inside a Now card (docs/volunteer-now-card-design.md 2): a 56 px field and camera button, a 16 px label. */
  big?: boolean;
```

Then three class changes:
- the label: `className="block text-14 font-medium text-ink-secondary"` → ``className={`block font-medium text-ink-secondary ${big ? "text-16" : "text-14"}`}``;
- the input: the leading `h-12 w-full` → `` `${big ? "h-14" : "h-12"} w-full` `` (make it a template literal: ``className={`${big ? "h-14" : "h-12"} w-full rounded-6 … disabled:text-ink-muted`}``, the rest unchanged);
- the camera button: `flex h-12 w-12 shrink-0` → `` `flex ${big ? "h-14 w-14" : "h-12 w-12"} shrink-0` `` the same way.

- [x] **Step 3:** `npx tsc --noEmit` and `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/kit/NowCard.tsx" "src/app/(app)/admin/(protected)/kit/ScanInput.tsx"`. Expected: no output.

## Task 2: Special tasks in the volunteer app

**Files:** `kit/SpecialTasksPanel.tsx`, `v/VolunteerApp.tsx`.

- [x] **Step 1:** `SpecialTasksPanel.tsx`:
  - import `NowCard from "./NowCard"`;
  - add the prop after `readOnly = false,`, with its type:

```tsx
  /**
   * The volunteer app (docs/volunteer-now-card-design.md 2): nothing at 0, for admins too; with tasks, the orange Now
   * card. The Support desk leaves it off and keeps its card with "No special tasks waiting".
   */
  onScreen?: boolean;
```

  Default it `onScreen = false`. Change the early return to:

```tsx
  // Volunteers only see the panel when there is something to do; admins too in the volunteer app (onScreen).
  if (!tasks || (tasks.length === 0 && (!isAdmin || onScreen))) return null;
```

  Then move everything between `<Card …>` and `</Card>` into `const body = (<>…</>);` unchanged, and return:

```tsx
  if (onScreen) {
    return (
      <NowCard tone="ring" label={`Special tasks · ${tasks.length}`} title="An order needs something extra" className="mb-4">
        {body}
      </NowCard>
    );
  }
  return (
    <Card title={`Special tasks (${tasks.length})`} className="mb-4 border-[#FEDF89]!">
      {body}
    </Card>
  );
```

- [x] **Step 2:** `VolunteerApp.tsx`, in `main`, replace the one SpecialTasksPanel line with a `special` element drawn before or after the station:

```tsx
              {specialTasks && view !== "print" && !(view === "picker" && attention) && (
                <SpecialTasksPanel key="special" eventId={eventId} me={email} isAdmin={isAdmin} onScreen />
              )}
```

  and, after the `{view === "print" && …}` block:

```tsx
              {/* The picker's offer or task comes first (docs/volunteer-now-card-design.md 2): special tasks go under it. */}
              {specialTasks && view === "picker" && attention && (
                <SpecialTasksPanel key="special" eventId={eventId} me={email} isAdmin={isAdmin} onScreen />
              )}
```

  (Same key, same parent: React keeps the panel's state when it moves.)

- [x] **Step 3:** tsc and eslint on both files. Expected: no output.

## Task 3: The picker between tasks

**Files:** create `kit/picker/PickerHome.tsx`; modify `kit/picker/PickerStation.tsx`, `v/practice/scripts/picker.tsx`.

- [x] **Step 1:** create `kit/picker/PickerHome.tsx`:

```tsx
"use client";

import type { ReactNode } from "react";
import { Button, Card, StatusPill } from "@/components/ds";
import NowCard, { NOW_BUTTON } from "../NowCard";

/**
 * The picker's screen between tasks (docs/volunteer-now-card-design.md 3, Picker): the Now card first (paused: Start;
 * active: waiting; a ringing offer: the offer card itself), then the status card with Pause and the items. Shared by
 * PickerStation and the picker practice. No request: the caller passes the calls in.
 */
export default function PickerHome({
  active,
  queued,
  offer,
  busy,
  canStart,
  itemsLine,
  items,
  connError = false,
  onStart,
  onPause,
}: {
  active: boolean;
  /** Tasks waiting in the queue. */
  queued: number;
  /** The ringing offer (OfferCard), drawn by the caller: the Now card while it rings. */
  offer: ReactNode;
  busy: boolean;
  /** Start needs at least one item. */
  canStart: boolean;
  /** One line under the title: "Your items: T-shirt, BIB", or what to do without items. */
  itemsLine: string;
  /** The items section: a volunteer's pills and note, an admin's I pick boxes. */
  items: ReactNode;
  connError?: boolean;
  onStart: () => void;
  onPause: () => void;
}) {
  const now = offer ? (
    offer
  ) : active ? (
    <NowCard label="You're active" title="Waiting for a task">
      <p className="text-16 text-ink-secondary">
        {queued} in the queue · {itemsLine}
      </p>
    </NowCard>
  ) : (
    <NowCard label="You're paused" title="Tap Start to get tasks">
      <p className="text-16 text-ink-secondary">{itemsLine}</p>
      <Button variant="green" onClick={onStart} disabled={busy || !canStart} className={NOW_BUTTON}>
        Start
      </Button>
    </NowCard>
  );
  return (
    <>
      {now}
      <Card>
        {active && (
          <div className="mb-4 flex flex-col gap-2">
            {offer && <p className="text-16 text-ink-secondary">You&apos;re active · finish this task to get the next one</p>}
            {/* With an offer on screen, Pause hands it back (0032). */}
            <Button onClick={onPause} disabled={busy} className="h-12! w-full text-16!">
              Pause
            </Button>
          </div>
        )}
        {items}
        {connError && (
          <p className="mt-3">
            <StatusPill tone="expired">Connection problem: retrying</StatusPill>
          </p>
        )}
      </Card>
    </>
  );
}
```

- [x] **Step 2:** `PickerStation.tsx`: replace the last `return (<div className="flex flex-col gap-4">…</div>);` of `PickerStation` (from `<ResultBanner banner={note} …/>` to the closing `</div>`) with:

```tsx
  const itemsLine = isVolunteer
    ? mySpecialties.length > 0
      ? `Your items: ${mySpecialties.map((k) => KIND_LABEL[k]).join(", ")}`
      : "Ask the supervisor for your items"
    : mySpecialties.length > 0
      ? `You pick: ${mySpecialties.map((k) => KIND_LABEL[k]).join(", ")}`
      : "Tick what you pick below";

  return (
    <div className="flex flex-col gap-4">
      <ResultBanner banner={note} onDismiss={() => setNote(null)} />
      <ResultBanner banner={banner} />
      <PickerHome
        active={active}
        queued={state.queued}
        offer={
          task?.status === "offered" ? (
            <OfferCard
              task={task}
              // An expo task's kind is an expo item; only a corporate task can be a SUPERHERO BIB (0049).
              notMine={!task.corp && !(mySpecialties as readonly string[]).includes(task.kind)}
              ringingFor={ringingFor(task.offeredAt, now + offset)}
              busy={busy}
              onAccept={() => act({ action: "accept", taskId: task.id }, "done", "Accepted")}
              onDecline={() => act({ action: "decline", taskId: task.id }, "note")}
            />
          ) : null
        }
        busy={busy}
        canStart={mySpecialties.length > 0}
        itemsLine={itemsLine}
        connError={connError}
        onStart={() => setActive(true)}
        onPause={() => setActive(false)}
        items={
          isVolunteer ? (
            <>
              <p className="mb-2 text-14 font-medium uppercase tracking-wide text-ink-tertiary">Your items</p>
              {mySpecialties.length > 0 ? (
                <>
                  <div className="flex flex-wrap gap-2">
                    {mySpecialties.map((k) => (
                      <StatusPill key={k} tone="pending">
                        {KIND_LABEL[k]}
                      </StatusPill>
                    ))}
                  </div>
                  <p className="mt-2 text-14 text-ink-muted">Set by the supervisor. A task waiting over 90 s can go to anyone free.</p>
                </>
              ) : (
                <ResultBanner
                  banner={{ tone: "warn", title: "No items assigned yet", text: "Ask the supervisor. Start unlocks once they assign some." }}
                />
              )}
            </>
          ) : (
            <>
              <p className="mb-2 text-14 font-medium uppercase tracking-wide text-ink-tertiary">I pick</p>
              <div className="flex flex-wrap gap-4">
                {ALL_KINDS.map((k) => (
                  <Checkbox
                    key={k}
                    label={KIND_LABEL[k]}
                    checked={mySpecialties.includes(k)}
                    disabled={busy}
                    onChange={(on) => {
                      const next = on ? [...mySpecialties, k] : mySpecialties.filter((x) => x !== k);
                      setSpecialties(next);
                      // Saved straight away while active; otherwise on Start.
                      if (active && next.length > 0) void setActive(true, next);
                    }}
                  />
                ))}
              </div>
              <p className="mt-2 text-14 text-ink-muted">Admin preview: tick items to test. A task waiting over 90 s can go to anyone free.</p>
            </>
          )
        }
      />
    </div>
  );
```

  Add `import PickerHome from "./PickerHome";`. Remove `Card` from the ds import if nothing else uses it (tsc and eslint say).

- [x] **Step 3:** `v/practice/scripts/picker.tsx`: replace `StationCard` with one that draws `PickerHome`:

```tsx
/** The picker's screen between tasks, as on the station (PickerHome), with the practice's items. */
function StationCard({ active, offer = null, onToggle }: { active: boolean; offer?: ReactNode; onToggle: () => void }) {
  return (
    <PickerHome
      active={active}
      queued={0}
      offer={offer}
      busy={false}
      canStart
      itemsLine="Your items: T-shirt, BIB"
      onStart={onToggle}
      onPause={onToggle}
      items={
        <>
          <p className="mb-2 text-14 font-medium uppercase tracking-wide text-ink-tertiary">Your items</p>
          <div className="flex flex-wrap gap-2">
            <StatusPill tone="pending">T-shirt</StatusPill>
            <StatusPill tone="pending">BIB</StatusPill>
          </div>
          <p className="mt-2 text-14 text-ink-muted">In the practice: T-shirt and BIB, whatever the supervisor gave you.</p>
        </>
      }
    />
  );
}
```

  Import `PickerHome from "../../../admin/(protected)/kit/picker/PickerHome"` and `type ReactNode` from react.
  - In step 3 (the offer rings), pass the `OfferCard` as `offer` instead of drawing it after: `<StationCard active offer={<OfferCard …same props…/>} onToggle={…same…} />`, keeping `<RingStopper />` first.
  - Step 7 keeps `<StationCard active onToggle={() => ctx.next()} />`; in the practice Pause is now the full-width button in the status card.
  - Remove `Button` from the ds import if unused.

- [x] **Step 4:** tsc and eslint on the three files. Expected: no output.

## Task 4: The picker during a task

**Files:** `kit/picker/TaskScreen.tsx`, `kit/picker/TaskCamera.tsx`, `kit/picker/CorporateTask.tsx`.

- [x] **Step 1:** `TaskScreen.tsx`:
  - Add `type ReactNode` to the react import.
  - In `TaskScreen`, cut the whole first `<section>…</section>` (the camera or camera-off row, the type form, `PretendScan`, the result banner) and make it a const above the `return`, with `<section>` changed to `<div>`:

```tsx
  // The camera and the type box: inside the step's card, under the step (docs/volunteer-now-card-design.md 3).
  const scanner = (
    <div>
      {/* …the old section's contents, unchanged… */}
    </div>
  );
```

  Then the return becomes:

```tsx
  return (
    <div className="flex flex-col gap-3">
      <ResultBanner banner={note} onDismiss={onDismissNote} />
      {connError && (
        <p>
          <StatusPill tone="expired">Connection problem: retrying</StatusPill>
        </p>
      )}
      <StepCard task={task} step={step} busy={busy} scanner={scanner} onBinEmpty={onBinEmpty} onGiveBack={onGiveBack} />
      {/* the sticky progress bar, unchanged */}
    </div>
  );
```

  - In `StepCard`, add the prop `scanner: ReactNode` (props and type).
  - **Drop step:** draw `{scanner}` between the green section and the give-back button, and change "Then scan its label (or type it above) to finish." to "Then scan its label to finish.".
  - **Other steps:** in the bordered section, insert `<div className="mt-3">{scanner}</div>` after the four `step.type` blocks and before the `bin.empty` banner. In those four blocks:
    - `text-32 font-bold` becomes `text-36 font-bold`;
    - each `text-14 font-semibold text-ink-tertiary` label line gets `uppercase tracking-wide`.
  - The Bin is empty / Give task back buttons and the drop step's give-back button: `h-11!` becomes `h-12!`.
  - Update the component's doc comment: "Top: the step in large type, with the live camera and the type box inside the same card under it; then Bin is empty / Give task back; a progress bar pinned to the bottom."

- [x] **Step 2:** `TaskCamera.tsx`:
  - `h-[55dvh]` becomes `h-[36dvh] min-h-[220px]`;
  - the frame `h-[30dvh] max-h-[260px]` becomes `h-[22dvh] max-h-[180px]`;
  - the doc comment's "The top of the picker's task screen" becomes "Inside the step's card on the picker's task screen".

- [x] **Step 3:** `CorporateTask.tsx`, in the main return:
  1. Move the header `<Card>` (company and due table) and `<PrintPicker …/>` from the top to just before `{task.total.left > 0 && !showDrop && <Sources task={task} />}`.
  2. Delete the `<Card><ScanInput label={scanLabel} …/></Card>` block and add, above the return:

```tsx
  // The scan field: inside the step's card (docs/volunteer-now-card-design.md 3), or under the drop panel's zone.
  const scanField = <ScanInput big label={scanLabel} onScan={onScan} disabled={busy} />;
  const scanning = step !== "new-box" && step !== "packed" && step !== "done";
```

  3. In the step `<section className="rounded-12 border-2 border-dark …">`, insert `{scanning && <div className="mt-3">{scanField}</div>}` after the `step === "done"` block and before the "Under the step" block.
  4. `DropPanel` gets a `scan: ReactNode` prop, drawn right after its green `<section>` (before its Card), and the call passes `scan={scanField}`.
  5. The step's `text-18 font-semibold` titles ("Start the first box", "What goes in?", the check and packed titles) become `text-24 font-semibold`.
  6. The order is now:
     - note banner and connection pill;
     - step section or drop panel (with the scan);
     - the alert slot;
     - header card;
     - print station;
     - Sources;
     - the footnote.

  Add `type ReactNode` to the react import if `DropPanel`'s prop needs it.

- [x] **Step 4:** tsc and eslint on the three files. Expected: no output.

## Task 5: The desk

**Files:** `kit/desk/DeskStation.tsx`, `v/practice/scripts/desk.tsx`.

- [x] **Step 1:** `DeskStation.tsx`: add `type ReactNode` to the react import and `NowCard, { NOW_BUTTON } from "../NowCard"`. Add, after `NewOrderCard`:

```tsx
/** "ready just now" under a minute, else "ready 2:10 ago". */
function readyAgo(o: DeskOrder, now: number) {
  if (!o.readyAt) return "";
  return now - Date.parse(o.readyAt) < 60_000 ? "ready just now" : `ready ${elapsed(o.readyAt, now)} ago`;
}

/**
 * The desk's Now card (docs/volunteer-now-card-design.md 3, Desk): the oldest ready order big, with the scan field
 * (its pigeonhole label opens the handover); other ready orders as buttons. Nothing ready: the next runner's pass.
 * scan null: under a New order, which holds the scan field.
 */
export function DeskNow({
  ready,
  now,
  onOpen,
  scan,
}: {
  ready: DeskOrder[];
  now: number;
  onOpen: (o: DeskOrder) => void;
  scan: ReactNode;
}) {
  // Oldest ready first: the runner who has waited longest is served first.
  const sorted = [...ready].sort((a, b) => Date.parse(a.readyAt ?? a.createdAt) - Date.parse(b.readyAt ?? b.createdAt));
  const first = sorted[0];
  if (!first) {
    return scan ? (
      <NowCard label="Now" title="Scan the next runner's pass or BIB">
        {scan}
      </NowCard>
    ) : null;
  }
  const rest = sorted.slice(1);
  return (
    <NowCard tone="done" label={`Ready to hand over · ${sorted.length}`}>
      <button type="button" onClick={() => onOpen(first)} className="flex w-full items-center gap-4 text-left">
        <span className="text-[56px] font-bold leading-[60px] text-on-tint-green">{first.crate}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-20 font-semibold text-ink">{runnerSummary(first)}</span>
          <span className="block text-14 text-ink-secondary">
            {first.code} · {readyAgo(first, now)}
          </span>
        </span>
        <Icon name="chevronRight" size={22} className="shrink-0 text-on-tint-green" />
      </button>
      {scan && (
        <>
          <p className="text-18 font-semibold text-ink">Take the kit, then scan pigeonhole {first.crate}</p>
          {scan}
        </>
      )}
      {rest.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-14 text-ink-secondary">Also ready:</span>
          {rest.map((o) => (
            <Button key={o.id} onClick={() => onOpen(o)} className="h-11!">
              <span className="font-semibold">{o.crate}</span>
              {runnerSummary(o)}
            </Button>
          ))}
        </div>
      )}
    </NowCard>
  );
}
```

- [x] **Step 2:** `NewOrderCard`:
  - Replace `<Card title="New order" actions={<Button size="sm" onClick={onClear}>Clear</Button>}>` … `</Card>` with `<NowCard label="New order" title="Check the runners" aside={<Button onClick={onClear} className="h-11!">Clear</Button>}>` … `</NowCard>`.
  - Its Create button: `className="mt-4 h-12! w-full text-16!"` becomes `` className={`mt-1 ${NOW_BUTTON}`} ``.
  - The "Same booking" block's `mt-4` and the `full` note's `mt-3` become `mt-0`, since NowCard spaces its children.

- [x] **Step 3:** `DeskStation`'s main return, inside `{!station ? (…) : (` … `)}`, becomes:

```tsx
        <div className="flex flex-col gap-4">
          {/* The Now card (docs/volunteer-now-card-design.md 3, Desk): a New order, else the ready kits or the next pass. */}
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
              <Card>{scanField}</Card>
              <DeskNow ready={ready} now={now} onOpen={(o) => setPreview({ order: o, holeScanned: false })} scan={null} />
            </>
          ) : (
            <DeskNow ready={ready} now={now} onOpen={(o) => setPreview({ order: o, holeScanned: false })} scan={bigScan} />
          )}
          <ResultBanner banner={banner} />
          <AlertCards … unchanged … />
          {statusLine}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <Card title={`Being picked (${picking.length})`}>… unchanged …</Card>
            {board && board.recent.length > 0 && <Card title="Recently handed over">… unchanged …</Card>}
          </div>
        </div>
```

  - **Above the return:**

```tsx
  const scanField = (
    <ScanInput label="Scan runner pass / BIB, or a pigeonhole label to hand over" onScan={onScan} disabled={busy || preview !== null} />
  );
  const bigScan = (
    <ScanInput big label="Scan runner pass / BIB, or a pigeonhole label to hand over" onScan={onScan} disabled={busy || preview !== null} />
  );
```

  - **`statusLine`:** the old top row (`This desk` with its pill or SegmentedControl, Free pigeonholes, the bag box and SUPERHERO pills, the board error pill), unchanged inside, as a const. Draw it where shown. It leaves the top of the screen, and `AlertCards` leaves its place above the scan.
  - **Delete** the old "Ready to hand over" card (`DeskNow` holds those orders) and the old left/right column wrappers.
  - **When no desk is chosen yet**, the screen stays as today: `statusLine` first (it holds the desk choice), then the empty state.

- [x] **Step 4:** `v/practice/scripts/desk.tsx`: import `DeskNow` with `HandoverModal, NewOrderCard`. Replace `DeskFrame` with:

```tsx
/** The desk as on the station: the Now card (DeskNow or the New order), then Being picked. */
function DeskFrame({ now, children, stage }: { now: ReactNode; children?: ReactNode; stage: "none" | "picking" | "ready" }) {
  return (
    <div className="flex flex-col gap-4">
      {now}
      {children}
      <Card title={`Being picked (${stage === "picking" ? 1 : 0})`}>
        {/* …the old Being picked content, unchanged… */}
      </Card>
    </div>
  );
}

const READY_AT = READY_ORDER.readyAt ? Date.parse(READY_ORDER.readyAt) : 0;
```

  The steps (ScanInput props otherwise as today):
  1. `now={<DeskNow ready={[]} now={0} onOpen={() => undefined} scan={<ScanInput big label={SCAN_LABEL} practice pretend={pretendFor(PRETEND.pass)} onScan={…as today…} />} />}`.
  2. `now={<NewOrderCard …as today… />}`.
  3. `render: (ctx) =>`, with `now={<DeskNow ready={[]} now={0} onOpen={() => undefined} scan={<ScanInput big label={SCAN_LABEL} practice onScan={() => { ctx.coach("Wait: B4 turns ready in a few seconds."); return false; }} />} />}` and children `<ResultBanner banner={ORDER_MADE} />`.
  4. `now={<DeskNow ready={[READY_ORDER]} now={READY_AT} onOpen={() => ctx.next({ holeScanned: false })} scan={<ScanInput big label={SCAN_LABEL} practice pretend={pretendFor(PRETEND.hole)} onScan={…as today…} />} />}`.
  5. `now={<DeskNow ready={[READY_ORDER]} now={READY_AT} onOpen={() => undefined} scan={null} />}` with the `HandoverModal` as children.

  Remove the now-unused `Icon` import.

- [x] **Step 5:** tsc and eslint on both files. Expected: no output.

## Task 6: The handover order

**File:** `kit/handover/HandoverViews.tsx`.

- [x] **Step 1:** imports:
  - add `useRef` from react, and `NowCard, { NOW_BUTTON, StickyActions } from "../NowCard"`;
  - delete `DataTable`, `type ColumnDef`, `totalColumns` and the `Total` type, which the item lines replace (keep `EmptyState`, `HandoverList` uses it).
  - Check that `"use client"` is the file's first line; add it if missing.

- [x] **Step 2:** in `HandoverOrderCard`, above the return:

```tsx
  // The step (docs/volunteer-now-card-design.md 3, Handover): boxes, then the receiver, then sign off.
  const step: "boxes" | "receiver" | "sign" = !allScanned ? "boxes" : !checked ? "receiver" : "sign";
  const zones = row?.zones.join(", ") ?? "";
  const shortRef = useRef<HTMLDivElement>(null);
  const openShort = () => {
    onShortOpen();
    shortRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
```

- [x] **Step 3:** replace everything inside `{order && row && (<>…</>)}` with:

```tsx
        <>
          {partCodes.length === 0 ? (
            <NowCard
              label="Nothing to hand over now"
              title={row.status === "fulfilled" ? `Every box of ${row.company} is handed over.` : `No box of ${row.company} is in a zone yet.`}
            >
              {row.status !== "fulfilled" && <p className="text-16 text-ink-secondary">This screen updates by itself.</p>}
            </NowCard>
          ) : step === "boxes" ? (
            <NowCard label="Step 1 · Boxes" title={`Scan box ${Math.min(scannedNow.length + 1, partCodes.length)} of ${partCodes.length}`}>
              <p className="text-16 text-ink-secondary">
                {zones ? `Fetch them from ${zones}. ` : ""}Every box is scanned out before anyone signs.
              </p>
              <ScanInput big label="Scan each box label" onScan={onScan} disabled={busy} practice={practice} pretend={pretend} />
              <div>
                <p className="text-18 font-semibold tabular-nums text-ink">
                  {scannedNow.length} of {partCodes.length} scanned out
                </p>
                <div
                  className="mt-2 h-3 overflow-hidden rounded-full bg-surface-tertiary"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={partCodes.length}
                  aria-valuenow={scannedNow.length}
                  aria-label="Boxes scanned out"
                >
                  <div className="h-full rounded-full bg-dark transition-all" style={{ width: `${pct}%` }} />
                </div>
              </div>
            </NowCard>
          ) : step === "receiver" ? (
            <NowCard label="Step 2 · Receiver" title="Check who's collecting">
              <p className="text-16 text-ink-secondary">
                All {boxes(partCodes.length)} scanned out. Pick the receiver below, check their code, take the photo.
              </p>
            </NowCard>
          ) : (
            <NowCard tone="done" label="Ready to sign off" title="Count with the receiver, then sign off">
              <ul className="flex flex-col gap-2 text-16 text-ink">
                {[`${boxes(partCodes.length)} scanned out`, "Receiver picked, code checked", "Photo taken"].map((t) => (
                  <li key={t} className="flex items-center gap-2">
                    <Icon name="checkCircle" size={20} className="shrink-0 text-on-tint-green" />
                    {t}
                  </li>
                ))}
              </ul>
            </NowCard>
          )}

          {partCodes.length > 0 && receiverCheck}

          <Card title="What to count">
            <p className="-mt-2 mb-2 text-14 text-ink-tertiary">The rep counts what is in this part against the list before signing.</p>
            {order.totals.length === 0 ? (
              <p className="text-14 text-ink-muted">Nothing due</p>
            ) : (
              <ul className="divide-y divide-line-secondary">
                {order.totals.map((t) => (
                  <li key={`${t.item}-${t.size ?? ""}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2.5 text-16">
                    <span className="font-semibold text-ink">{corpItemText(t.item, t.size)}</span>
                    <span className="tabular-nums text-ink-secondary">
                      {fmt(t.due)} due · {fmt(t.handedBefore)} before · <span className="font-semibold text-ink">{fmt(t.inPart)} now</span>
                      {t.toCome > 0 && <span className="font-medium text-on-tint-orange"> · {fmt(t.toCome)} to come</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {/* …the "Still being packed" line and the earlier parts list, unchanged… */}
          </Card>

          {partCodes.length > 0 && (
            <Card title="Boxes in this part">
              {/* …the old box list <ul className="mt-4 divide-y …"> with mt-4 dropped, unchanged inside… */}
            </Card>
          )}

          <div ref={shortRef}>
            <Card title="Report short">{/* …unchanged… */}</Card>
          </div>

          {partCodes.length > 0 && (
            <StickyActions>
              {part ? (
                /* …the old part question block (role="alert"), unchanged… */
              ) : (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-14 text-ink-tertiary">
                      {step === "sign" ? "Something missing? Report it first" : "Boxes, receiver and photo first"}
                    </p>
                    <Button onClick={openShort} disabled={busy} className="h-11! shrink-0">
                      Report short
                    </Button>
                  </div>
                  <Button variant="dark" disabled={busy || !allScanned || !checked} onClick={onSignOff} className={NOW_BUTTON}>
                    <Icon name="handover" size={20} />
                    Sign off handover
                  </Button>
                </>
              )}
            </StickyActions>
          )}
        </>
```

  Update the component's doc comment: "One open order: the step on top (scan boxes out, check the receiver, sign off), what to count, the boxes, report short; Sign off stuck to the bottom."

- [x] **Step 4:** tsc and eslint on the file. Expected: no output. (If `corpItemText` or `fmt` were only imported for `totalColumns`, they are still used by the lines.)

## Task 7: Restock

**File:** `kit/restock/RestockView.tsx`.

- [x] **Step 1:** import `NowCard, { NOW_BUTTON } from "../NowCard"`. In `RestockView`, above the return:

```tsx
  // The Now card (docs/volunteer-now-card-design.md 3, Restock): the box in hand, else the oldest alert, else all stocked.
  const scanField = <ScanInput big label={label} onScan={onScan} disabled={busy} practice={practice} pretend={pretend} />;
  const first = box ? null : (board.open[0] ?? null);
  const firstBox = first ? (stockByCode.get(first.bin) ?? null) : null;
  const src = first?.sources?.[0] ?? null;
  const waited = first ? Math.max(0, Math.floor((serverNow - Date.parse(first.raisedAt)) / 1000)) : 0;
  const urgent = first !== null && (waited >= URGENT_SECONDS || (firstBox !== null && firstBox.count === 0));
  const others = box ? board.open : board.open.slice(1);
  const what = box ? `${ITEM_NAME[box.item] ?? box.item}${box.size ? ` ${box.size}` : ""}` : "";

  const nowCard = box ? (
    <NowCard
      label={`Refill · from ${box.code}`}
      title={dest ? <>Put {what} into <span className="whitespace-nowrap">{dest}</span></> : stack?.ask}
    >
      <p className="text-16 text-ink-secondary">
        {what} · {box.qtyLeft} left · {box.retail || box.item === "kit" ? "Retail" : "Corporate"}
      </p>
      {stack && !to && scanField}
      {(!stack || to) && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onRefill(n);
          }}
        >
          <label htmlFor="restock-qty" className="text-16 font-medium text-ink">
            How many?
          </label>
          <input
            id="restock-qty"
            type="number"
            inputMode="numeric"
            min={1}
            max={box.qtyLeft}
            value={qty}
            onChange={(e) => onQty(e.target.value)}
            className="h-16 w-full rounded-8 border-2 border-dark bg-white px-4 text-32 font-semibold tabular-nums text-ink outline-hidden focus:ring-2 focus:ring-accent-soft"
          />
          <Button type="submit" variant="dark" disabled={busy || !qty} className={NOW_BUTTON}>
            {qty ? `Refill ${qty}` : "Refill"}
          </Button>
          <Button type="button" onClick={() => onRefill(box.qtyLeft)} disabled={busy} className="h-12! w-full text-16!">
            Whole box ({box.qtyLeft})
          </Button>
        </form>
      )}
      <button type="button" onClick={onClearBox} disabled={busy} className="self-center py-2 text-14 text-ink-tertiary underline">
        Wrong box? Clear {box.code}
      </button>
    </NowCard>
  ) : first ? (
    <NowCard
      tone={urgent ? "urgent" : "ring"}
      label={`Refill · ${first.bin}`}
      aside={
        <p className="text-14 text-ink-secondary">
          waiting <span className="font-semibold tabular-nums text-ink">{elapsed(first.raisedAt, serverNow)}</span>
        </p>
      }
      title={
        firstBox ? (
          src ? (
            <>
              Fetch box <span className="whitespace-nowrap">{src.code}</span>
              {src.location ? <> from {src.location}</> : null}
            </>
          ) : (
            "No box to refill from"
          )
        ) : (
          <>
            Refill BIB folder <span className="break-all">{first.bin}</span>
          </>
        )
      }
    >
      {firstBox && src && (
        <p className="text-16 text-ink-secondary">
          {src.qty} left in the box{src.open ? " (open)" : ""}
          {src.retail ? "" : " · Corporate"} · {first.bin} has {firstBox.count}
        </p>
      )}
      {firstBox && !src && <p className="text-16 font-semibold text-[#B42318]">Tell the supervisor: no stock box is put away for {first.bin}.</p>}
      {!firstBox && (
        <Button variant="dark" onClick={() => onRefilled(first.bin)} disabled={busy} className={NOW_BUTTON}>
          <Icon name="check" size={20} />
          Refilled
        </Button>
      )}
      {scanField}
    </NowCard>
  ) : (
    <NowCard label="All bins stocked" title="Nothing to refill">
      <p className="text-16 text-ink-secondary">A chime tells you when a box runs low or a picker flags a bin.</p>
      {scanField}
    </NowCard>
  );
```

- [x] **Step 2:** the return becomes:

```tsx
  return (
    <div className="flex flex-col gap-4">
      {nowCard}
      <ResultBanner banner={banner} />
      {connError && (
        <p>
          <StatusPill tone="expired">Connection problem: retrying</StatusPill>
        </p>
      )}
      {/* …the Undo card ({mine && …}), unchanged… */}
      {others.length > 0 && (
        <div className="flex flex-col gap-3">
          <p className="text-16 font-semibold text-ink">{box ? `To refill (${others.length})` : `Also low (${others.length})`}</p>
          <ul className="flex flex-col gap-3">
            {others.map((a) => (
              <AlertRow
                key={a.id}
                alert={a}
                box={stockByCode.get(a.bin) ?? null}
                sources={a.sources}
                serverNow={serverNow}
                busy={busy}
                onRefilled={() => onRefilled(a.bin)}
              />
            ))}
          </ul>
        </div>
      )}
      {stock.length > 0 && <StockCard stock={stock} />}
      <RecentCard refills={board.recentRefills} cleared={board.recent.filter((a) => !stockByCode.has(a.bin))} />
    </div>
  );
```

  The old first Card (title, help line, scan, box panel) and the "Nothing to refill" EmptyState card go. Remove `TextField` and `EmptyState` from the ds import if now unused.

- [x] **Step 3:** tsc and eslint on the file. Expected: no output.

## Task 8: Inbound

**Files:** `kit/inbound/InboundViews.tsx`, `kit/inbound/MakeKits.tsx`, `kit/inbound/OpenBuild.tsx`.

- [x] **Step 1:** `InboundViews.tsx`, `CreateView`: import `NowCard, { ChoiceChips, NOW_BUTTON, StickyActions } from "../NowCard"`.
  - The Item `<div className="overflow-x-auto"><SegmentedControl …/></div>` becomes:

```tsx
            <ChoiceChips
              label="Item"
              value={item}
              onChange={(v) => {
                setItem(v);
                setLot("");
              }}
              options={CREATE_ITEMS.map((i) => ({ value: i, label: PICK_NAME[i] }))}
            />
```

  - Size becomes `<ChoiceChips label="T-shirt size" value={size} onChange={(v) => setSize(v)} options={SIZES.map((s) => ({ value: s, label: s }))} />`.
  - The preset buttons get `className="h-11! min-w-14 text-16!"`. The "Other" input `h-9 … text-14` becomes `h-11 … text-16`.
  - Move the Make button out of the form into a const:

```tsx
  const makeButton = (
    <Button variant="dark" onClick={makeBoxes} disabled={busy || !valid || !station} className={NOW_BUTTON}>
      <Icon name="box" size={20} />
      {!station ? "Pick a print station first" : busy ? "Making…" : `Make ${c ?? "?"} ${c === 1 ? "box" : "boxes"} of ${l ?? "?"}`}
    </Button>
  );
```

  - In the form, draw `{wide && makeButton}` where the button was.
  - The `main` column becomes: the mode switch; then, in Type mode, the summary Now card; the form; `{!wide && mode === "type" && <StickyActions>{makeButton}</StickyActions>}`; the banner.

```tsx
      {mode === "type" && (
        <NowCard
          label={station ? `You'll make · prints on ${station}` : "Pick a print station first"}
          title={valid ? `${c} ${c === 1 ? "box" : "boxes"} of ${l}` : "Pick the item, size and box size"}
        >
          <p className="text-16 text-ink-secondary">
            {PICK_NAME[item]}
            {item === "tshirt" && size ? ` · size ${size}` : ""}
            {valid && retail ? ` · ${expectedSplit(retail, item, size, l!, c!)}` : ""}
          </p>
        </NowCard>
      )}
```

  - Remove `SegmentedControl` from the import only if the mode switch no longer uses it (it still does: keep it).
  - The two `-mt-2 text-12 text-ink-muted` hints under the button go: the Now card says both.

- [x] **Step 2:** `PlaceView`: the `scan` const's `<Card>` … `</Card>` becomes `<NowCard label={…} title={…}>` … `</NowCard>` with

```tsx
      label={reprinting ? "Reprint a label" : held ? "Put away · 2 of 2" : "Put away · 1 of 2"}
      title={reprinting ? "Scan the box or BIB folder to reprint" : held ? `Now scan the location for ${held.code}` : "Scan the box or BIB folder"}
```

  Both ScanInputs get `big`. Drop the `mt-3` classes on the children (NowCard spaces them).

- [x] **Step 3:** `MakeKits.tsx`, `StartBuild`: `<Card>` becomes `<NowCard label="Make kits" title={`${fmt(kit?.have ?? 0)} made of ${fmt(kit?.need ?? 0)} needed`}>`, and the old first `<p>` goes. Its Start button `h-10!` becomes `h-12! px-5! text-16!`. Import NowCard.

- [x] **Step 4:** `OpenBuild.tsx`: `<Card>` … `</Card>` becomes:

```tsx
    <NowCard
      label={`${build.code} · ${fmt(build.qty)} ${build.qty === 1 ? "kit" : "kits"}`}
      title={allIn ? "All parts in: pick the kit box size" : src ? `Take from ${src.code}: how many?` : "Scan a Retail box (SB-…)"}
    >
```

  - Delete the old first row (the code and count). The parts list and everything under it stay. Drop the `mt-4` / `mt-3` on its direct children.
  - The ScanInput gets `big`.
  - The Add and Take buttons: `h-10!` becomes `h-12!`.
  - The kit box size presets get `className="h-11! min-w-14 text-16!"`, and their input becomes `h-11 … text-16`.
  - The Make kit boxes button gets `className={NOW_BUTTON}`.
  - Import `NowCard, { NOW_BUTTON }`; remove `Card` if unused.

- [x] **Step 5:** tsc and eslint on the three files. Expected: no output.

## Task 9: The size sweep

**Files:** the volunteer view files.

- [x] **Step 1:** run this from the repo root (scratchpad script, not committed). It raises help and label text from 12 to 14 px:

```python
# sweep_text.py: text-12 help and label lines become text-14 (docs/volunteer-now-card-plan.md Task 9).
import re
K = "src/app/(app)/admin/(protected)/kit/"
FILES = [K + p for p in [
    "SpecialTasksPanel.tsx", "picker/PickerStation.tsx", "picker/TaskScreen.tsx", "picker/TaskCamera.tsx",
    "picker/CorporateTask.tsx", "desk/DeskStation.tsx", "handover/HandoverViews.tsx", "handover/ReceiverCheck.tsx",
    "handover/ShortForm.tsx", "restock/RestockView.tsx", "inbound/InboundViews.tsx", "inbound/MakeKits.tsx",
    "inbound/OpenBuild.tsx", "inbound/PackingList.tsx",
]] + ["src/app/(app)/v/practice/scripts/picker.tsx", "src/app/(app)/v/practice/scripts/desk.tsx"]
for f in FILES:
    s = open(f, encoding="utf-8", newline="").read()
    t = re.sub(r"\btext-12 (text-ink-(?:muted|tertiary|secondary)|text-on-tint-orange)\b", r"text-14 \1", s)
    t = re.sub(r"\btext-12 (font-(?:medium|semibold) uppercase)", r"text-14 \1", t)
    t = re.sub(r"\b(font-mono) text-12\b", r"\1 text-14", t)
    if t != s:
        open(f, "w", encoding="utf-8", newline="").write(t)
        print(f, s.count("text-12") - t.count("text-12"))
```

- [x] **Step 2:** small buttons. Run `grep -n 'size="sm"'` on the same files. For each `<Button … size="sm" …>`, remove `size="sm"` and add `h-11!` to its `className` (or add `className="h-11!"`). Keep any other classes. Leave `size` props of other components (InlineConfirm, SegmentedControl) alone. Afterwards the grep lists no `<Button` line.

- [x] **Step 3:** `grep -n "text-12" <the files>` and read what is left. Only numbers in a table header or a pill-like code may stay at 12. Change any remaining help sentence to `text-14` by hand.

- [x] **Step 4:** tsc and eslint on all the files in the list. Expected: no output.

## Task 10: Whole checks

- [x] **Step 1:** `npx tsc --noEmit`. Expected: no output.
- [x] **Step 2:** `npx eslint --max-warnings=0` on every file in the File map. Expected: no output.
- [x] **Step 3:** `npx next build --webpack > <scratchpad>/build-nowcard.log 2>&1; echo EXIT $?`. Expected: `EXIT 0`.
- [x] **Step 4:** every changed file is LF (Python: no `\r\n`).

## Task 11: Browser checks (read only, `http://localhost:3000`, admin)

Each screen is checked in a 390 × 844 frame (an iframe on a localhost page, as before) and at 1280 px. Never press Start, Pause, Accept, Create order, Refill, Make or Sign off on a real station. Practice runs are opened from the R menu → Practice run (admin preview, never saved), and every click stays inside the practice overlay.

- [x] **Step 1: idle screens** (`/v?as=desk|picker|handover|restock|inbound`):
  - no "Special tasks (0)";
  - the Now card is the first card;
  - Start is full width;
  - the desk's status line sits under the Now card;
  - nothing scrolls sideways (`document.documentElement.scrollWidth === clientWidth` in each frame);
  - no console errors.
- [x] **Step 2: Picker practice** end to end:
  - the paused Now card;
  - the offer as the first card;
  - the T-shirt task with the step above the camera row and type box;
  - the drop step;
  - the BIB task;
  - Pause in the status card.
- [x] **Step 3: Desk practice:**
  - step 1, "Scan the next runner's pass or BIB" with the big scan;
  - step 2, the New order Now card with a 56 px Create;
  - step 4, the green Ready card with B4 and the scan;
  - step 5, the handover pop-up.
- [x] **Step 4: Handover practice:**
  - step 1 of the order, "Scan box 1 of 2", with Sign off greyed in the bottom bar;
  - the item lines, with no sideways table;
  - after the boxes, "Check who's collecting" with the receiver card under it;
  - the green Ready to sign off;
  - the bottom bar's Report short opening the form further down.
- [x] **Step 5: Restock practice:**
  - the orange "Fetch box SB-000417 from Rack A";
  - after the box scan, the big How many and a full-width Refill;
  - the BIB folder alert with Refilled.
- [x] **Step 6: Inbound practice:**
  - Create with the chips wrapping and Make stuck to the bottom at 390 px;
  - Put away "1 of 2" then "2 of 2";
  - the kit build Now card.
- [x] **Step 7: laptop width and other pages:** (Support desk checked 2026-12-14 on localhost at /admin/expo?tab=support: Special tasks (0) card with "No special tasks waiting.", Search / Remarks / Recent changes open, no console errors)
  - the Inventory page's Create (wide, Make in the form);
  - the Support desk's special tasks card (unchanged, with its empty text);
  - no console errors anywhere.
- [x] **Step 8:** read only: nothing was written (no new kit_log rows by the admin in this window, read with a scratch script).

## Task 12: Commit and push

- [x] **Step 1:** ask the user. With their yes, `git fetch`, then commit:
  - the code files;
  - `docs/volunteer-now-card-design.md` and `docs/volunteer-now-card-plan.md`;
  - the Task 8 ticks in `docs/other-spare-folders-plan.md`.

  The message is one line describing the change, then the Co-Authored-By line. Rebase onto any new commits and push.
- [x] **Step 2:** wait for the Vercel deploy to be READY. Live check on www.tgcg.run: `/v?as=picker` and `/v?as=restock` show the Now card first, with no console errors.

## Task 13: The user's phone check

- [ ] **Step 1 (the user):** on a phone, open the volunteer app as each role used at the event. Run its practice, and check the next step reads at arm's length.
- [ ] **Step 2 (the user):** at the rehearsal, note any screen where a volunteer still looked for what to do.

---

## Spec coverage

| Design | Task |
|---|---|
| 2: the Now card, tones, 56 px button | 1 (NowCard, NOW_BUTTON), 3–8 |
| 2: only battery, practice offer, result banner above | 2, 3, 5 (banners), unchanged BatteryNotice |
| 2: special tasks hidden at 0, Now card, under the picker's offer | 2 |
| 2: long screens keep the main button at the bottom | 1 (StickyActions), 6, 8 |
| 2: sizes (14 px help, 44 px buttons, 56 px scan) | 1 (ScanInput big), 9 |
| 2: no sideways scrolling | 6 (item lines), 8 (ChoiceChips), 11 Step 1 |
| 3 Picker: paused, active, ringing, picking, drop, corporate | 3, 4 |
| 3 Desk: ready, nothing ready, new order, status line, ready card gone | 5 |
| 3 Handover: steps, item lines, boxes card, bottom bar, Report short | 6 |
| 3 Restock: box in hand, oldest alert, all stocked, others below | 7 |
| 3 Inbound: Create, Put away, Make kits | 8 |
| 4: shared pieces; practice scripts share PickerHome and DeskNow | 1, 3, 5 |
| 5: checks | 10, 11, 13 |

## Progress

| Date | Step | Result |
|---|---|---|
| 14 Dec 2026 | Plan written | APPROVED by the user |
| 14 Dec 2026 | Tasks 1-10 | Built. tsc, eslint (kit/ and v/) clean; `next build --webpack` EXIT 0; every changed file LF. Additions while building: `NowField` in NowCard.tsx (a 44 px field with a 14 px label, for the five inbound number fields: the Dock TextField is 36 px and admin-wide); TaskCamera's camera-off button 44 px; the desk's "turns Ready on the right" became "at the top" (DeskStation + practice); the desk practice's step 2 hint says booking family show under the runner (another pass replaces the order, it does not add); Put away's scan labels name the codes (SB-/BF-, LOC-) instead of repeating the title; codes in Now card titles stay on one line; Add / Take / Start 44 px to line up with the fields. |
| 14 Dec 2026 | Task 11 | Steps 1-6 and 8 PASSED on localhost (390 px frames, admin, practice overlays only): idle screens of all five roles with the Now card first, no Special tasks (0), no sideways scrolling; every practice run end to end (picker 8 steps, desk 6, handover 8 incl. bottom-bar part question, restock 4, inbound 10). Fixed: the BIB folder code in the restock title broke mid-code (break-all dropped). Step 7: the Inventory page's wide Create keeps Make in the form; /admin/expo, /admin/kit/picker, /admin/labels render 200. The Support desk (/admin/expo/support) could not be checked: the dev server's compile worker fails on any page not compiled before (Jest worker exceptions; also on a 404), pages compiled earlier render; `next build` compiled it, and with onScreen off the panel is the same Card as before. Step 8: kit_log has 0 rows in the last 3 hours. |
| 14 Dec 2026 | Task 12 | PUSHED 5175f32; Vercel deploy READY (www.tgcg.run); live /v as picker, restock and desk at 390 px: Now card first, no Special tasks (0), no sideways scrolling, no console errors. |
