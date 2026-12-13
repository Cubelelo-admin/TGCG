# Volunteer app practice run (Part 2: picker alarm, Handover, Restock, Inbound) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The picker practice rings the phone with one real push, as a real task does with the screen locked. Handover, Restock and Inbound volunteers get a practice run each on the Part 1 frame, drawing the real station views with pretend data. Configuration → Volunteers labels every role ("Practice coming", "Not needed"), counts every volunteer whose role has a practice, and prints a practice sheet page per role. A practice run still never writes kit data. Built and pushed in four steps: picker alarm; Handover with the shared changes; Restock; Inbound.

**Architecture:** The alarm is one route, `POST /api/v/practice/ring`, which reads the caller's volunteer-app push subscriptions at once and sends one `kind: "practice"` push 10 s later in `after()`. The run listens through a new no-network `@/lib/push-listen.ts`. Each station is split into its **loader** (the component the app mounts: polls, API calls, state) and **views** (props in, callbacks out), in their own files: `HandoverViews.tsx` and `ReceiverCheck.tsx` (with an `api` prop), `RestockView.tsx`, `InboundViews.tsx`, `OpenBuild.tsx`. A second ESLint `no-restricted-imports` block keeps every kit API client out of those view files, so drawing a view can't write anything. The practice scripts draw the views with pretend data typed as the real types, and pass their own callbacks. One `SCRIPTS` map (typed `Record<PracticeRole, Script>`) replaces the per-role runner blocks, so a role added to `PRACTICE_ROLES` without a script fails `tsc`.

**Tech Stack:** Next.js 16.3 App Router (`after()` from `next/server` runs after the response, for the route's max duration), React 19.2 client components, Tailwind v4, Dock design system (`@/components/ds`), `web-push` through `src/lib/push.ts`, `qrcode` (sheet on the server; the Inbound label on the phone), ESLint 9 flat config.

**Spec:** `docs/v-practice-run-part2-design.md` (approved 11 Dec 2026, with its 11 "Decided here" items). Builds on Part 1: `docs/v-practice-run-design.md`, plan `docs/v-practice-run-plan.md` (done, live since 18122eb). Mockup (approved, read only, never publish): https://claude.ai/artifact/69FnkTrp8Y8oPNMb91SXgq. The words in this plan come from the spec's tables.

**Testing note:** there is no JS test runner (the user does not want one) and **no migration** in Part 2. After each task: `npx tsc --noEmit` and `npx eslint --max-warnings=0 <files>`. The view lint block gets a deliberate-violation check (Task 14). Each push ends with whole checks, `npx next build --webpack`, read-only browser checks on `http://localhost:3000` as an admin (the **production** database), then a commit and push after the user's yes. The user does the phone checks on production (spec 12.5).

**Commits:** four: one at the end of each push (Tasks 9, 22, 29, 36), each only after the user's yes, each after `git fetch`. Never stage `.env.local`, `.taste-skill/`, `shots/` or `.playwright-mcp/`. Leave `AGENTS.md` and `CLAUDE.md` out.

**Docs read for this plan** (`node_modules/next/dist/docs/01-app/03-api-reference/`): `04-functions/after.md` (`import { after } from "next/server"`; the callback runs after the response for the platform's max duration of the route: Vercel's default covers a 10 s wait), `03-file-conventions/route.md` (`POST(request: Request)`; not cached), `03-file-conventions/page.md` (`searchParams` is a Promise).

Short paths in this plan:
- `kit/…` = `src/app/(app)/admin/(protected)/kit/…`
- `assets/…` = `src/app/(app)/admin/(protected)/assets/…`
- `v/…` = `src/app/(app)/v/…`

---

## Ground rules (read first)

- Windows: Git Bash and PowerShell. `core.autocrlf` is true. Every file this plan touches must be LF: keep it LF (use the Edit tool, or Python with `newline=''`). Git Bash `grep` misses CR, so check line endings with Python: `python -c "import sys;print([f for f in sys.argv[1:] if b'\r\n' in open(f,'rb').read()])" <files>`. **`kit/handover/HandoverStation.tsx` and `kit/handover/ReceiverCheck.tsx` are CRLF in the working tree today:** write them back LF when you change them (Tasks 15, 16) and say so in Progress.
- No migration. Never edit migrations 0001–0059 or their tests. Never use the Supabase MCP.
- **A run never writes kit data** (spec 7.4). Nothing in `v/practice/**` imports `expo-client`, the named `postKit`, `corporate-client`, `inventory-client`, `push-client` or `kit/handover/handover-api`. The view files import none of them either (Task 14). The run's only requests: `POST /api/v/practice` (the finish) and, in the picker run only, `POST /api/v/practice/ring`.
- **The splits move code.** Every real call keeps its action and its arguments: the diff review checks it (each push's checks task). Real station behaviour stays as today.
- No `window.confirm`. Codes are never monospace: add no `font-mono` (moved code keeps its existing ones, which read `--font-mono: inherit`). Never change prices or tax. The user's email never goes into a commit, a doc or code.
- Dev server: `http://localhost:3000`, never `127.0.0.1` (it won't hydrate). It uses the production database: browser checks are read only.
- Other people push to `main`: `git fetch` before every push.
- Line numbers below are from commit ee15a93. If a file moved since, find the same code by its text.

## Choices this plan makes

Each choice settles a detail the spec leaves open, or a place where the code turned out different from what the spec assumed. Approving the plan approves these.

| | Choice | Why |
|---|---|---|
| A | **`Script` gains `minutes` and `offer`.** `PracticeOffer` shows "Practise your role · {minutes} min" and "{offer} Nothing you do in the practice is real."; the menu item shows "{minutes} min". Desk and Picker: 3 and today's line. Handover 3, Restock 3, Inbound **5**. | Today both hard-code "3 min" and "Serve one pretend runner"; Inbound is about 5 minutes (spec 2.5). |
| B | **`PracticeCode` gains `sheet`**, the sheet pages it is printed on (`desk`, `handover`, `restock`, `inbound`), and `codesFor(page)`. `PRACTICE-BIN-BIB` is on `desk` and `restock`. The page key matches the sheet's `?role=`. | Spec 3.3; one code on two pages (spec 3.1). |
| C | **`practiceRing(email, url)`** in `push.ts` (spec 6.1 calls it `sendPracticeRing`): it reads the phones now and returns `{ phones, send }`; the route answers at once and calls `send()` in `after()` after 10 s. `send()` goes through `sendAll`, so `kit_push_result` gets each outcome, as the test ring does. | The route must answer `phones` (or `push: false`) before the wait. |
| D | **The ring's `url`** is kept only if it matches `^/v($|/|\?)`, has no backslash and is at most 300 characters; otherwise `/v`. The page sends `location.pathname + location.search`, so the service worker finds the same address and focuses the window without reloading it. | Spec 6.1 point 1; `sw.js` navigates only when the address differs. |
| E | **One ask per run.** React's dev double effect would mount `AlarmWait` twice and ring twice: an ask less than 2 s after the last one reuses it. "Screen off" = the page was hidden at any moment between the ask and the push. | Spec 2.2 point 4; decision 4. |
| F | **`@/lib/push-listen.ts` also holds the `PushScope` type**; `push-client.ts` imports it and re-exports `PushScope`, `onPush` and `closeNotifications`, so no caller changes. | Decision 2. |
| G | **The coaching after the ring** comes from `ctx.next()` then `ctx.coach(c)` in the same handler (both state updates batch; the coach wins). Its head is bold, as a tip: "**It rang:** …", "**Your phone didn't ring:** …". | The runner clears the coaching on every step change. |
| H | **`chime?: boolean` on a step:** the runner chimes once when such a step begins. Restock step 1 uses it ("the in-app chime on entry"). `ring` stays the offer's repeating ring. | Spec 2.4 step 1. |
| I | **`SCRIPTS: Record<PracticeRole, Script<unknown>>`** in `v/practice/scripts/index.ts`; `tsc` fails when a role joins `PRACTICE_ROLES` without a script. `Script.role` is a `ScriptRole` (every volunteer role but print and tv). The run is keyed by role, so a role change always starts a fresh run. | Spec 7.3 "one map from role to script". |
| J | **"Practice sheet ▾"** on Volunteers is a Dock `Popover` with `MenuItem`s that `router.push` the sheet: **All pages (N)**, then one item per shipped page (Desk and Picker first). | Spec 3.3; the account menu already uses these. |
| K | **The sheet's words for all four pages land in push 2** (a `Record<SheetPage, …>`), but a page shows only once its role is in `PRACTICE_ROLES`. An unknown or unshipped `?role=` draws every shipped page. Pages print one per sheet (`break-after-page`). Inbound's how-to line is written here: "Inbound: the new box → Rack A, then the bottle box for the kit build." | The spec gives Handover's and Restock's how-to lines only. |
| L | **How the views get their calls.** `ReceiverCheck` gets `api: ReceiverCheckApi` (`sendCode(group, receiverId)`, `verifyCode(codeId, code)`, `adminCode(group, code)`, `uploadPhoto(file)`); `handover-api.ts` exports `handoverApi(eventId)`, the real one. `CreateView` gets `make(rows, station)` and `packingList(onCodes)` (a render prop: the loader draws `PackingList`, which calls the API). `PlaceView` gets `lookup(code)` and `place(box, location)`. `OpenBuild` keeps `act`. `RestockView` and the Handover views are fully controlled. Views keep their own form state (fields, the box in hand) as today: only the requests move out. | Spec 7.1, 7.4 point 2: views make no request. |
| M | **Pure helpers move with the views.** `splitText`, `SidePill`, `WIDE_GRID`, `MadeList`, `REPRINT_WHERE`, `madeAlert` move from `PackingList.tsx` to `InboundViews.tsx` (PackingList imports them back), so `CreateView` never imports `PackingList`. `elapsed` moves to a new `kit/time.ts` (`expo-client` re-exports it). `int`, `plural`, `buzzFor`, `boxWhere` are exported from `InboundViews.tsx` for `CorrectTab`, which stays in the loader. | Decision 2; the lint block bans the API clients in view files. |
| N | **The pretend Acme order is drawn as the real list draws an order with items still to come:** "In progress: 2 of 3 items ready" and "2 boxes in Z-03". The mockup's green "Ready in Z-03" only shows when nothing is to come, and the real list greys only handed-over orders, so Northwind is not grey. Acme pulses (the real "just ready" flash). What to count: BIB 60 (box 1, BIB 61001–61060) and Bag 60 (box 2), T-shirt XL 20 still to come. The real item list has no "runner kit" line. | Approach A: the real views with real-shaped data. |
| O | **Handover tips the receiver check can't catch elsewhere.** `ReceiverCheck` has no pick callback, so picking Meena is caught at **Send code**: "Ravi is the one at the desk: pick Ravi.", and nothing is sent. Admin code: a tip. Refresh list: a tip. The tries never go below 1. Send, verify and the photo move the run on only once each (a Resend or Retake doesn't skip a step). | Decision 8; spec 2.3's coaching. |
| P | **"Try a wrong code" on Handover step 5** is a link inside the pretend WhatsApp bubble: it counts a wrong try (111111) and coaches; the code field is left alone. | Spec 2.3: "types 111111 and verifies it". |
| Q | **`ReceiverCheck` gains `codeHint`** (a node drawn above the code field: the WhatsApp bubble) **and `pretendPhoto`** (a callback; shows the dashed **Pretend photo** button and the line "The photo stays on this phone. Nothing is uploaded."). A Pretend photo is a grey placeholder with path `practice-photo`. The real station passes neither. | Spec 2.3 steps 5–6; decision 10. |
| R | **The Inbound label is drawn by `PracticeLabel`**: the real `A6Label` at 70 % (269 × 403 px). Its QR carries `PRACTICE-SB-NEW`, not `SB-000901`, so pointing a real station at the screen is refused. | Spec 2.5 step 2; real stations refuse practice codes. |
| S | **Inbound coaching that the real views already give.** "Scan the box first, then the location" is the real `PlaceView` banner, word for word: no coach line is added. Wrong Create choices are caught at **Make** (the view has no change callback): "**Here:** T-shirt, M, 50 a box, 3 boxes.". The Packing list toggle shows a one-line note. Make, Put away and Take move the run on only on their own step. | Spec 2.5 coaching; views unchanged in behaviour. |
| T | **Inbound kit build:** a box size of 10 makes 4 kit boxes; **Take 40** or a typed 40 moves on; Undo last and Cancel build give tips. | Spec 2.5 steps 8–9. |
| U | **Restock:** only 20 moves on ("Here, type 20."); Whole box or a typed 40 gives the Whole box tip; Undo asks its real question, then **Yes, undo** gives the tip; **Clear SB-000417** gives a tip. | Decision 8. |
| V | **The notification's words are fixed text in `push.ts`**: "New T-shirt task" · "K-0417 · Desk B. Open the app to accept: 58 s left · practice". | Spec 2.2 point 2. |

## File map

| File | What | Push |
|---|---|---|
| Create `src/lib/push-listen.ts`; modify `src/lib/push-client.ts` | `PushScope`, `onPush`, `closeNotifications` moved (Task 1) | 1 |
| Modify `src/lib/push.ts` | `kind: "practice"`, `practiceRing` (Task 2) | 1 |
| Create `src/app/api/v/practice/ring/route.ts` | The ring (Task 3) | 1 |
| Modify `v/practice/script.ts`, `v/practice/PracticeRunner.tsx` | `RunContext.preview` (Task 4); `ScriptRole`, `wide`, `minutes`, `offer`, `chime` (Task 11) | 1, 2 |
| Create `v/practice/scripts/AlarmWait.tsx`; modify `v/practice/scripts/picker.tsx` | The alarm step (Tasks 5, 6) | 1 |
| Modify `src/lib/practice-shared.ts`, `v/practice/practice-codes.ts` | `NO_PRACTICE`, `ScriptRole`, `SHEET_PAGES`; `sheet`, `codesFor` (Task 10); roles and codes per push (Tasks 17, 19, 25, 26, 32, 33) | 2–4 |
| Create `v/practice/scripts/index.ts`; modify `v/practice/PracticeOffer.tsx`, `v/practice/scripts/desk.tsx`, `v/VolunteerApp.tsx`, `v/page.tsx` | The script map, the offer's words, one runner block (Task 11) | 2 |
| Modify `assets/VolunteersCard.tsx` | Labels, pill, sheet menu (Task 12) | 2 |
| Modify `assets/practice-sheet/page.tsx` | `?role=` and a page per role (Task 13) | 2 |
| Modify `eslint.config.mjs` | The view block; `handover-api` in the practice block (Task 14) | 2 |
| Create `kit/handover/handover-api.ts`, `kit/handover/HandoverViews.tsx`; modify `kit/handover/ReceiverCheck.tsx`, `kit/handover/HandoverStation.tsx` | The Handover split (Tasks 15, 16) | 2 |
| Modify `v/practice/scripts/data.ts`; create `v/practice/scripts/handover-api.ts`, `v/practice/scripts/handover.tsx` | Handover data, pretend check, script (Tasks 17, 18) | 2 |
| Create `kit/time.ts`; modify `kit/expo-client.ts` | `elapsed` moved (Task 23) | 3 |
| Create `kit/restock/RestockView.tsx`; modify `kit/restock/RestockStation.tsx` | The Restock split, `onAttention` (Task 24) | 3 |
| Create `v/practice/scripts/restock.tsx` | Restock script (Task 26) | 3 |
| Create `kit/inbound/InboundViews.tsx`, `kit/inbound/OpenBuild.tsx`; modify `kit/inbound/InboundStation.tsx`, `kit/inbound/PackingList.tsx`, `kit/inbound/MakeKits.tsx` | The Inbound split (Tasks 30, 31) | 4 |
| Create `v/practice/scripts/PracticeLabel.tsx`, `v/practice/scripts/inbound.tsx` | The label on screen; Inbound script (Task 33) | 4 |

---

# Push 1: the picker alarm (before the rehearsal, 15–16 Dec)

### Task 1: `push-listen.ts` (spec 7.1, decision 2; choice F)

**Files:**
- Create: `src/lib/push-listen.ts`
- Modify: `src/lib/push-client.ts:9, 157-175`

- [x] **Step 1: Write `src/lib/push-listen.ts`** — the header and the type below, then **move** `src/lib/push-client.ts` lines 157–175 (the doc comment and body of `closeNotifications`, then the doc comment and body of `onPush`) **unchanged** under it:

```ts
"use client";

/*
 * Web push in the page with no network (0053; docs/v-practice-run-part2-design.md 7.1): the service worker's "a push
 * arrived" message and the notification tray. Here, not in push-client, so the practice run (v/practice) can listen
 * for its ring without importing the push API client. push-client re-exports all three.
 */

export type PushScope = "/v" | "/admin";

// ↓ closeNotifications and onPush, moved unchanged from push-client.ts
```

- [x] **Step 2: `push-client.ts`** — delete line 9 (`export type PushScope = "/v" | "/admin";`) and the moved lines. Under the `"use client";` header comment, add:

```ts
import type { PushScope } from "./push-listen";

// Listening (no network) lives in ./push-listen, for the practice run; every caller still imports it from here.
export { closeNotifications, onPush, type PushScope } from "./push-listen";
```

- [x] **Step 3: Check** — `npx tsc --noEmit` → no output (`PickerStation`, `DeskStation`, `FloorBoard`, `CorpBoard`, `AppGate`, `AdminAlertsCard` still import from `push-client`). `npx eslint --max-warnings=0 src/lib/push-listen.ts src/lib/push-client.ts` → silent. Line endings `[]`.

---

### Task 2: `practiceRing` in `push.ts` (spec 6.1; choices C, V)

**Files:**
- Modify: `src/lib/push.ts:24, after line 116`

- [x] **Step 1: The kind** — line 24 becomes:

```ts
  kind: "offer" | "paused" | "alert" | "test" | "battery" | "practice";
```

- [x] **Step 2: The function** — after `sendTestRing`:

```ts
/**
 * The picker practice's alarm (docs/v-practice-run-part2-design.md 6.1): one push that looks like a real offer, with
 * "· practice" at the end, to each of this email's volunteer-app phones (app 'v', never the admin app; decision 6).
 * The phones are read now, so the route can answer at once; send() rings them (the route calls it in after(), 10 s
 * later) and reports each endpoint to kit_push_result, as the test ring does. No kit table is touched.
 */
export async function practiceRing(email: string, url: string): Promise<{ phones: number; send: () => Promise<void> }> {
  const none = { phones: 0, send: async () => undefined };
  if (!pushReady) return none;
  const { data, error } = await createServiceClient()
    .from("kit_push_subs")
    .select("endpoint, p256dh, auth")
    .eq("email", email.toLowerCase())
    .eq("app", "v");
  if (error) {
    console.error("practice ring: kit_push_subs not read", error);
    return none;
  }
  const sends: Send[] = (data ?? []).map((r) => ({
    endpoint: r.endpoint as string,
    p256dh: r.p256dh as string,
    auth: r.auth as string,
    ttl: 30,
    payload: {
      kind: "practice",
      title: "New T-shirt task",
      body: "K-0417 · Desk B. Open the app to accept: 58 s left · practice",
      tag: "practice-ring",
      renotify: true,
      url,
    },
  }));
  return {
    phones: sends.length,
    send: async () => {
      await sendAll(sends);
    },
  };
}
```

- [x] **Step 3: Check** — tsc; `npx eslint --max-warnings=0 src/lib/push.ts` → silent.

---

### Task 3: `POST /api/v/practice/ring` (spec 6.1; choices C, D)

**Files:**
- Create: `src/app/api/v/practice/ring/route.ts`

- [x] **Step 1: Write it**

```ts
import { NextResponse, after } from "next/server";
import { getAdminSession, isDashboardUser } from "@/lib/admin-auth";
import { practiceRing } from "@/lib/push";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };
/** The server rings this long after the ask (spec 2.2: "A task will ring in about 10 s"). */
const RING_DELAY_MS = 10_000;

/** The page's own address, kept only inside the volunteer app (spec 6.1; choice D). Anything else rings with /v. */
function appUrl(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > 300 || raw.includes("\\")) return "/v";
  return /^\/v(?:$|[/?])/.test(raw) ? raw : "/v";
}

/**
 * The picker practice's alarm (docs/v-practice-run-part2-design.md 6.1). Body { url }. The session gives the email and
 * the role; the request never names them. Answers at once: push true with the number of phones, or push false when
 * none can ring (push off on the server, or no volunteer-app subscription). The ring goes 10 s later, in after(): one
 * push to the caller's own phones. Writes no kit data (kit_push_result keeps the push bookkeeping, as the test ring).
 */
export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session?.role) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // An admin's preview rings in the app and never asks; this answer is the safety net.
  if (isDashboardUser(session.role)) return NextResponse.json({ ok: true, push: false }, { headers: NO_STORE });
  if (session.role !== "picker") return NextResponse.json({ error: "Only the picker practice rings" }, { status: 400 });

  const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
  const ring = await practiceRing(session.email, appUrl(body?.url));
  if (ring.phones === 0) return NextResponse.json({ ok: true, push: false }, { headers: NO_STORE });
  after(async () => {
    await new Promise((resolve) => setTimeout(resolve, RING_DELAY_MS));
    await ring.send();
  });
  return NextResponse.json({ ok: true, push: true, phones: ring.phones }, { headers: NO_STORE });
}
```

- [x] **Step 2: Check** — tsc; eslint on the file → silent.

---

### Task 4: `RunContext.preview` (spec 7.3)

**Files:**
- Modify: `v/practice/script.ts` (`RunContext`), `v/practice/PracticeRunner.tsx` (the `ctx` object)

- [x] **Step 1: `script.ts`** — in `RunContext<S>`, after `now: number;`:

```ts
  /** An admin's preview: nothing is saved, and the picker alarm rings in the app only (Part 2 spec 2.2 point 7). */
  preview: boolean;
```

- [x] **Step 2: `PracticeRunner.tsx`** — in `const ctx: RunContext<S> = {`, after `now,`:

```ts
    preview: !save,
```

- [x] **Step 3: Check** — tsc; eslint on both → silent.

---

### Task 5: `AlarmWait` (spec 2.2; decisions 3, 4, 7; choices D, E)

**Files:**
- Create: `v/practice/scripts/AlarmWait.tsx`

- [x] **Step 1: Write it**

```tsx
"use client";

import { useEffect, useRef } from "react";
import { Card, Icon } from "@/components/ds";
import { onPush } from "@/lib/push-listen";
import type { Coach } from "../script";

/*
 * The picker practice's alarm (docs/v-practice-run-part2-design.md 2.2): ask the server for one real push, then wait
 * for it with the phone locked. The coaching says how it went. Its only request: POST /api/v/practice/ring.
 */

/** The server rings this long after the ask; with no push to come, the app rings after the same wait (decision 3). */
const RING_MS = 10_000;
/** No push after this long on screen: the phone didn't ring. Counts only while the page is visible (decision 4). */
const FALLBACK_MS = 25_000;
/** After the page comes back on screen (a tap on the notification), this long before the fallback counts again. */
const GRACE_MS = 2_000;

export const RANG_LOCKED: Coach = { head: "It rang:", text: "that's what a real task sounds like with the screen off." };
export const RANG_OPEN: Coach = { head: "It rang.", text: "Next time lock the phone first: it rings the same way in your pocket." };
export const NO_RING: Coach = {
  head: "Your phone didn't ring:",
  text: "alerts may be off on this phone. Tell the supervisor before your shift; here the task rings in the app.",
};
export const PREVIEW_RING: Coach = { head: "Admin preview:", text: "the task rings in the app only." };

/** The ask in flight. React's dev double effect mounts twice: a second mount within 2 s reuses it (choice E). */
let lastAsk: { at: number; push: Promise<boolean> } | null = null;

/** Asks for one ring. True = a push is coming; false = none can come (push off, no subscription, an error). */
function askRing(): Promise<boolean> {
  const at = Date.now();
  if (lastAsk && at - lastAsk.at < 2_000) return lastAsk.push;
  const push = fetch("/api/v/practice/ring", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: window.location.pathname + window.location.search }),
  })
    .then((r) => r.json() as Promise<{ ok?: boolean; push?: boolean }>)
    .then((res) => res.ok === true && res.push === true)
    .catch(() => false);
  lastAsk = { at, push };
  return push;
}

/** Picker step 2's card. Calls onRing once: the push arrived, or the fallback, or (admin preview) after 10 s. */
export default function AlarmWait({ preview, onRing }: { preview: boolean; onRing: (coach: Coach) => void }) {
  // The latest onRing, for the timers and the listener the effect sets up once.
  const ringRef = useRef(onRing);
  useEffect(() => {
    ringRef.current = onRing;
  });

  useEffect(() => {
    let done = false;
    const ring = (c: Coach) => {
      if (done) return;
      done = true;
      ringRef.current(c);
    };
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (preview) {
      timers.push(setTimeout(() => ring(PREVIEW_RING), RING_MS));
      return () => {
        done = true;
        timers.forEach(clearTimeout);
      };
    }

    const askedAt = Date.now();
    // Hidden at any moment since the ask: the screen went off, or the app went to the back.
    let wasHidden = document.visibilityState === "hidden";
    // The fallback counts on-screen seconds from the ask, and pauses GRACE_MS each time the page comes back.
    let countFrom = 0;
    let onScreen = 0;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") wasHidden = true;
      else countFrom = Date.now() + GRACE_MS;
    };
    document.addEventListener("visibilitychange", onVisibility);
    const stopListening = onPush((kind) => {
      if (kind === "practice") ring(wasHidden ? RANG_LOCKED : RANG_OPEN);
    });
    const counter = setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() >= countFrom) onScreen += 1_000;
      if (onScreen >= FALLBACK_MS) ring(NO_RING);
    }, 1_000);
    void askRing().then((push) => {
      if (!push) timers.push(setTimeout(() => ring(NO_RING), Math.max(0, RING_MS - (Date.now() - askedAt))));
    });

    return () => {
      done = true;
      document.removeEventListener("visibilitychange", onVisibility);
      stopListening();
      clearInterval(counter);
      timers.forEach(clearTimeout);
    };
  }, [preview]);

  return (
    <Card>
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#EFF8FF] text-on-tint-blue">
          <Icon name="phone" size={28} />
        </span>
        <p className="text-18 font-semibold text-ink">A task will ring in about 10 s</p>
        <p className="text-14 text-ink-secondary">
          Lock the phone or put it in your pocket now. It rings and vibrates the way a real task does, even with the
          screen off.
        </p>
        <p className="text-14 text-ink-tertiary">You&apos;re active · waiting for a task</p>
      </div>
    </Card>
  );
}
```

- [x] **Step 2: Check** — tsc; eslint on the file → silent (the practice block passes: `@/lib/push-listen` is not `push-client`). If `react-hooks` flags the ref write, it is inside an effect (allowed); note any other flag in Progress and fix it.

---

### Task 6: The picker script's step 2 (spec 2.2; decision 11; choice G)

**Files:**
- Modify: `v/practice/scripts/picker.tsx`

- [x] **Step 1: Imports** — add:

```ts
import { closeNotifications } from "@/lib/push-listen";
import AlarmWait from "./AlarmWait";
```

- [x] **Step 2: Header comment** — "seven steps. Start, accept the T-shirt task that rings," becomes "eight steps. Start, lock the phone until a real push rings it (Part 2, docs/v-practice-run-part2-design.md 2.2), accept the T-shirt task,".

- [x] **Step 3: The new step** — between step 1 and the offer step (`// 2: the offer rings (choice I)`):

```tsx
    // 2: the alarm (Part 2 spec 2.2): one real push to this phone; the coaching says how it went (choice G)
    {
      say: () => "Lock your phone or put it in your pocket",
      why: () => "On the day the phone is in your pocket. This is how a task finds you.",
      render: (ctx) => (
        <AlarmWait
          preview={ctx.preview}
          onRing={(c) => {
            ctx.next();
            ctx.coach(c);
          }}
        />
      ),
    },
```

- [x] **Step 4: Renumber** the step comments after it: `// 3: the offer rings (choice I)`, `// 4`, `// 5`, `// 6: a BIB task, …`, `// 7`, `// 8`.

- [x] **Step 5: Accept closes the practice notification** — in the offer step's `OfferCard`:

```tsx
            onAccept={() => {
              // The practice notification, if it is still in the tray (decision 11).
              void closeNotifications("/v", "practice-ring");
              ctx.next();
            }}
```

- [x] **Step 6: Check** — tsc; eslint on the file → silent.

---

### Task 7: Push 1 whole checks

- [x] **Step 1:** `npx tsc --noEmit` → no output.
- [x] **Step 2:** `npx eslint --max-warnings=0 eslint.config.mjs $(git diff --name-only HEAD -- src) $(git ls-files --others --exclude-standard src)` → silent.
- [x] **Step 3:** `npx next build --webpack` → succeeds; `/api/v/practice/ring` in the route table as dynamic (ƒ).
- [x] **Step 4:** Line endings on every new and changed file → `[]`.
- [x] **Step 5:** Safety sweep: `grep -rn "fetch(" "src/app/(app)/v/practice"` → `/api/v/practice` in `PracticeRunner.tsx` and `/api/v/practice/ring` in `AlarmWait.tsx`, nothing else. `grep -rn "postExpo\|postKit\|postCorp\|postInventory\|push-client" "src/app/(app)/v/practice"` → no hits.

---

### Task 8: Push 1 browser checks (Claude, read only, `http://localhost:3000`, admin)

1. `/v?as=picker` → menu → **Practice run · 3 min** → Begin → step 1 Start → step 2: the phone card ("A task will ring in about 10 s", the lock line, "You're active · waiting for a task"), "Step 2 of 8". After about 10 s: step 3, the offer rings in the app, coaching "**Admin preview:** the task rings in the app only." No request to `/api/v/practice/ring` (watch the network). Accept → step 4; the rest of the run as Part 1 to Finish.
2. Leave (✕) during step 2 → no late jump into the run (the run is gone), no console error.
3. The route as an admin, in the console: `await (await fetch("/api/v/practice/ring",{method:"POST",body:"{}"})).json()` → `{ok:true, push:false}` (no push sent).
4. The real picker screen under the run still polls and draws; no console errors.
5. 390 px: the step 2 card, no sideways scroll.

The volunteer path (a real push to a locked phone) can't be checked here: Task 9 Step 5 is the user's.

---

### Task 9: Push 1 commit and push (after the user's yes)

- [x] **Step 1:** Show `git status` and the diff summary; ask the user.
- [x] **Step 2:** `git fetch` and `git log HEAD..origin/main --oneline`; if main moved, `git pull --rebase` and run Task 7 Steps 1–3 again.
- [x] **Step 3:** Commit (only these files; the spec and this plan go in this first commit):

```bash
git add docs/v-practice-run-part2-design.md docs/v-practice-run-part2-plan.md \
  src/lib/push-listen.ts src/lib/push-client.ts src/lib/push.ts src/app/api/v/practice/ring/route.ts \
  "src/app/(app)/v/practice/script.ts" "src/app/(app)/v/practice/PracticeRunner.tsx" \
  "src/app/(app)/v/practice/scripts/AlarmWait.tsx" "src/app/(app)/v/practice/scripts/picker.tsx"
git commit -m "Practice run Part 2, push 1: the picker practice rings the phone with one real push 10 s after Start (screen off), with an in-app fallback and coaching; admin previews ring in the app only

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

- [x] **Step 4:** Check the Vercel deploy is READY; on the live site as an admin, `/v?as=picker` reaches step 2 and rings in the app after ~10 s (read only).
- [ ] **Step 5 (the user, production, spec 12.5):** a test picker volunteer on a real phone: Start → lock the phone → it rings within about 10 s with the screen off → tap → the run is still there at Accept, "It rang:". Then with alerts off on that phone: the in-app ring and "Your phone didn't ring". Then remove the test volunteer.

---

# Push 2: the shared changes, then Handover

### Task 10: Roles, sheet pages and the code field (spec 3.3, 4, 6.2; choice B)

**Files:**
- Modify: `src/lib/practice-shared.ts`, `v/practice/practice-codes.ts`

- [x] **Step 1: `practice-shared.ts`** — replace the file:

```ts
import type { VolunteerRole } from "@/lib/admin-auth";

/*
 * The volunteer app's practice run (docs/v-practice-run-design.md; Part 2: docs/v-practice-run-part2-design.md).
 * A role joins PRACTICE_ROLES in the push that ships its script: v/practice/scripts/index.ts must then have it (tsc
 * checks). Print and the TV screen never get one. Client-safe: the volunteer app, the Volunteers card, the practice
 * sheet and the APIs share it.
 */

export const PRACTICE_ROLES = ["desk", "picker"] as const satisfies readonly VolunteerRole[];
export type PracticeRole = (typeof PRACTICE_ROLES)[number];

/** Roles with no practice run (Part 2 spec 1): "Not needed" on Volunteers. */
export const NO_PRACTICE = ["print", "tv"] as const satisfies readonly VolunteerRole[];
/** Every role that has, or will have, a practice run: a script's role. */
export type ScriptRole = Exclude<VolunteerRole, (typeof NO_PRACTICE)[number]>;

/** True for a role whose practice run has shipped. */
export const hasPracticeScript = (role: string | null | undefined): role is PracticeRole =>
  (PRACTICE_ROLES as readonly string[]).includes(role ?? "");

/** True for print and tv. */
export const needsNoPractice = (role: string | null | undefined) => (NO_PRACTICE as readonly string[]).includes(role ?? "");

/** A finished practice (kit_practice, 0059). */
export type PracticeRecord = { role: VolunteerRole; finishedAt: string };

/** The practice sheet's pages (Part 2 spec 3.3), in menu order. desk is the Desk and Picker page. */
export const SHEET_PAGES = [
  { page: "desk", label: "Desk and Picker" },
  { page: "handover", label: "Handover" },
  { page: "restock", label: "Restock" },
  { page: "inbound", label: "Inbound" },
] as const;
export type SheetPage = (typeof SHEET_PAGES)[number]["page"];

/** The pages whose practice has shipped: the sheet menu, and what "All pages" draws. */
export const shippedSheetPages = () => SHEET_PAGES.filter((p) => p.page === "desk" || hasPracticeScript(p.page));
```

- [x] **Step 2: `practice-codes.ts`** — the header's "No imports:" becomes "No runtime imports (one type):". Under the header comment:

```ts
import type { SheetPage } from "@/lib/practice-shared";
```

`PracticeCode` gains, after `wrong`:

```ts
  /** The practice sheet pages it is printed on (the sheet's ?role=). */
  sheet: readonly SheetPage[];
```

Each of the six Part 1 codes gets `sheet: ["desk"],` after its `wrong`. After `BY_STANDS`:

```ts
/** The codes printed on one page of the practice sheet, in sheet order. */
export const codesFor = (page: SheetPage) => PRACTICE_CODES.filter((c) => c.sheet.includes(page));
```

- [x] **Step 3: Check** — tsc; eslint on both → silent.

---

### Task 11: The script's new fields, the map, one runner (spec 7.3; choices A, H, I)

**Files:**
- Modify: `v/practice/script.ts`, `v/practice/PracticeRunner.tsx`, `v/practice/PracticeOffer.tsx`, `v/practice/scripts/desk.tsx`, `v/practice/scripts/picker.tsx`, `v/VolunteerApp.tsx`, `v/page.tsx`
- Create: `v/practice/scripts/index.ts`

- [x] **Step 1: `script.ts`** — import `import type { ScriptRole } from "@/lib/practice-shared";`. `ScriptStep<S>` gains, after `tick?`:

```ts
  /** One chime as the step begins (restock step 1: a bin ran low). ring is the offer's repeating ring. */
  chime?: boolean;
```

In `Script<S>`, `role: "desk" | "picker";` becomes:

```ts
  role: ScriptRole;
  /** As wide as the role's real screen (the desk: max-w-5xl). Otherwise the phone column. */
  wide?: boolean;
  /** "Practise your role · N min" and the menu's "N min" (choice A). */
  minutes: number;
  /** The offer card's line, before "Nothing you do in the practice is real." */
  offer: string;
```

- [x] **Step 2: `PracticeRunner.tsx`** — the sound import becomes `import { buzz, chime, useRinging } from "../../admin/(protected)/kit/sound";`. After `useRinging(!!step?.ring);`:

```ts
  // One chime as a step that asks for it begins (choice H).
  const chimeNow = !!step?.chime;
  useEffect(() => {
    if (chimeNow) chime();
  }, [chimeNow, index]);
```

The content width: `${script.role === "desk" ? "max-w-5xl" : "max-w-lg"}` becomes `${script.wide ? "max-w-5xl" : "max-w-lg"}`.

- [x] **Step 3: `desk.tsx`** — in `DESK_SCRIPT`, after `role: "desk",`:

```ts
  wide: true,
  minutes: 3,
  offer: "Serve one pretend runner from start to finish.",
```

`picker.tsx` — in `PICKER_SCRIPT`, after `role: "picker",`:

```ts
  minutes: 3,
  offer: "Serve one pretend runner from start to finish.",
```

- [x] **Step 4: `PracticeOffer.tsx`** — the default export becomes:

```tsx
/** The card at the top of a volunteer's screen until they finish their role's practice. */
export default function PracticeOffer({
  minutes,
  offer,
  onStart,
  onNotNow,
}: {
  minutes: number;
  /** The script's line (choice A). */
  offer: string;
  onStart: () => void;
  onNotNow: () => void;
}) {
  return (
    <section aria-label="Practice run" className="mb-4 rounded-12 border border-[#FEDF89] bg-[#FFFAEB] p-4">
      <p className="text-16 font-semibold text-ink">Practise your role · {minutes} min</p>
      <p className="mt-1 text-14 text-ink-secondary">{offer} Nothing you do in the practice is real.</p>
      <div className="mt-3 flex gap-2">
        <Button variant="dark" onClick={onStart} className="h-11! flex-1">
          Start practice
        </Button>
        <Button onClick={onNotNow} className="h-11!">
          Not now
        </Button>
      </div>
    </section>
  );
}
```

- [x] **Step 5: `v/practice/scripts/index.ts`** (choice I)

```ts
import type { PracticeRole } from "@/lib/practice-shared";
import type { Script } from "../script";
import { DESK_SCRIPT } from "./desk";
import { PICKER_SCRIPT } from "./picker";

/** A script with its state type hidden: the runner never looks inside the state. */
const run = <S>(script: Script<S>) => script as unknown as Script<unknown>;

/**
 * Every role's practice script (docs/v-practice-run-part2-design.md 7.3). A role joins PRACTICE_ROLES
 * (src/lib/practice-shared.ts) in the same push as its script here: this Record makes tsc fail when one is missing.
 */
export const SCRIPTS: Record<PracticeRole, Script<unknown>> = {
  desk: run(DESK_SCRIPT),
  picker: run(PICKER_SCRIPT),
};
```

- [x] **Step 6: `VolunteerApp.tsx`**
  - Imports: delete the `DESK_SCRIPT` and `PICKER_SCRIPT` lines; add `import { SCRIPTS } from "./practice/scripts";`.
  - The `hasScript` prop's comment: "(Part 1: desk, picker)" → "(PRACTICE_ROLES)".
  - After `const practiceInMenu = …;`: `const script = practiceRole ? SCRIPTS[practiceRole] : null;`
  - The menu: `{practiceInMenu && (` → `{practiceInMenu && script && (`, and the trailing `3 min` → `{script.minutes} min`.
  - The card: `{offerPractice && (` → `{offerPractice && script && (`, and `<PracticeOffer` gains `minutes={script.minutes}` and `offer={script.offer}`.
  - Replace both `{running === "desk" && …}` and `{running === "picker" && …}` blocks with:

```tsx
        {running !== null && running === view && (
          <PracticeRunner
            key={running}
            script={SCRIPTS[running]}
            save={!isAdmin}
            attention={attention}
            onLeave={() => setRunning(null)}
            onSaved={() => {
              clearNotNow();
              router.refresh();
            }}
          />
        )}
```

- [x] **Step 7: `v/page.tsx`** — the doc comment's "A desk or picker volunteer who hasn't finished" → "A volunteer whose role has a practice run (PRACTICE_ROLES) and who hasn't finished". `src/app/api/v/me/route.ts` comment "for a desk or picker volunteer" → "for a volunteer whose role has a practice run".

- [x] **Step 8: Check** — tsc; eslint on the 8 files → silent.

---

### Task 12: Configuration → Volunteers (spec 3.3, 4; choice J)

**Files:**
- Modify: `assets/VolunteersCard.tsx`

- [x] **Step 1: Imports** — the ds import gains `MenuItem` and `Popover`; the practice-shared import becomes `import { hasPracticeScript, needsNoPractice, shippedSheetPages, type PracticeRecord } from "@/lib/practice-shared";`.

- [x] **Step 2: `notPractised`'s comment** → "A volunteer whose role has a practice run and who hasn't finished it."

- [x] **Step 3: The column** — lines 545–546 become:

```tsx
        if (needsNoPractice(v.role)) return <span className="text-12 text-ink-muted">Not needed</span>;
        if (!hasPracticeScript(v.role)) return <span className="text-12 text-ink-tertiary">Practice coming</span>;
```

- [x] **Step 4: The pill** — after `const practiceDone = …;` add `const sheetPages = shippedSheetPages();`. The pill text becomes:

```tsx
                Practised: {practiceDone} of {practiceTotal} {practiceTotal === 1 ? "volunteer" : "volunteers"}
```

- [x] **Step 5: The sheet menu** — replace the `<Link href="/admin/assets/practice-sheet" …>…Practice sheet</Link>` with:

```tsx
              <Popover
                align="right"
                trigger={({ open, toggle }) => (
                  <button
                    type="button"
                    onClick={toggle}
                    aria-expanded={open}
                    aria-haspopup="menu"
                    className={buttonClass({ size: "sm" })}
                  >
                    <Icon name="print" size={14} />
                    Practice sheet
                    <Icon name="chevronDown" size={14} />
                  </button>
                )}
              >
                {(close) => (
                  <div className="w-56 p-1.5">
                    <MenuItem
                      onClick={() => {
                        close();
                        router.push("/admin/assets/practice-sheet");
                      }}
                    >
                      All pages ({sheetPages.length})
                    </MenuItem>
                    {sheetPages.map((p) => (
                      <MenuItem
                        key={p.page}
                        onClick={() => {
                          close();
                          router.push(`/admin/assets/practice-sheet?role=${p.page}`);
                        }}
                      >
                        {p.label}
                      </MenuItem>
                    ))}
                  </div>
                )}
              </Popover>
```

(`router` is the component's own `useRouter()`, line 368.)

- [x] **Step 6: Check** — tsc; eslint on the file → silent.

---

### Task 13: The practice sheet, a page per role (spec 3.3; choice K)

**Files:**
- Modify: `assets/practice-sheet/page.tsx`

- [x] **Step 1: Replace the file**

```tsx
import Link from "next/link";
import { requirePage } from "@/lib/admin-auth";
import { getAdminEvent } from "@/lib/admin-event";
import { Banner, Icon } from "@/components/ds";
import { shippedSheetPages, type SheetPage } from "@/lib/practice-shared";
import { qrSvg } from "@/lib/volunteer-app-qr";
import { codesFor } from "../../../../v/practice/practice-codes";
import PrintButton from "../../labels/PrintButton";

const LAY = "Lay one sheet per table at the briefing, or show it on a laptop.";
const SCAN = "Open Practice run in the volunteer app and scan these. They do nothing at a real desk.";

/** Each page's words (Part 2 spec 3.3; choice K). desk is Part 1's page, unchanged. */
const PAGE: Record<SheetPage, { title: string; lead: string; tag: string; how: string[] }> = {
  desk: {
    title: "TGCG Crew practice sheet",
    lead: "Open Practice run in the volunteer app and scan these with the camera. They do nothing at a real desk.",
    tag: "Desk + Picker",
    how: [
      "Desk: pass → pigeonhole B4 → bag box → pass again.",
      "Picker: T-shirt M twice → B4, then the BIB bin → BIB 10234 → B4.",
      LAY,
    ],
  },
  handover: {
    title: "Practice sheet · Handover",
    lead: SCAN,
    tag: "Handover",
    how: ["Handover: both boxes, then the receiver's WhatsApp code shows on screen. The photo never leaves the phone.", LAY],
  },
  restock: {
    title: "Practice sheet · Restock",
    lead: SCAN,
    tag: "Restock",
    how: ["Restock: box → type 20 → Refill. Then the BIB folder's label.", LAY],
  },
  inbound: {
    title: "Practice sheet · Inbound",
    lead: SCAN,
    tag: "Inbound",
    how: ["Inbound: the new box → Rack A, then the bottle box for the kit build.", LAY],
  },
};

/**
 * The practice sheet (docs/v-practice-run-design.md 3.3; Part 2 spec 3.3): one A4 page per role whose practice has
 * shipped, each with its codes as real QR codes. ?role=desk|handover|restock|inbound draws that page alone; none (or
 * an unknown one) draws every shipped page, one per sheet of paper. A real screen refuses every code on the phone.
 * Follows Configuration: it only reads, so View is enough. The admin shell is hidden in print (AdminShell.tsx).
 */
export default async function PracticeSheetPage({ searchParams }: { searchParams: Promise<{ role?: string | string[] }> }) {
  await requirePage("configuration");
  const [{ event }, { role }] = await Promise.all([getAdminEvent(), searchParams]);
  const shipped = shippedSheetPages();
  const one = shipped.filter((p) => p.page === role);
  const pages = one.length > 0 ? one : shipped;
  const drawn = await Promise.all(
    pages.map(async (p) => ({
      page: p.page,
      codes: await Promise.all(
        codesFor(p.page).map(async (c) => ({
          ...c,
          svg: await qrSvg(c.code).catch((err) => {
            console.error("practice sheet QR failed", c.code, err);
            return null;
          }),
        }))
      ),
    }))
  );

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href={{ pathname: "/admin/assets", query: { tab: "volunteers" } }}
          className="inline-flex items-center gap-1 text-14 text-ink-tertiary hover:text-ink"
        >
          <Icon name="chevronLeft" size={16} />
          Volunteers
        </Link>
        <PrintButton />
      </div>

      {drawn.map(({ page, codes }) => {
        const t = PAGE[page];
        return (
          <article key={page} className="mx-auto mb-12 max-w-[720px] break-after-page text-ink last:mb-0 last:break-after-auto">
            <p className="text-12 font-bold uppercase tracking-wide text-[#B54708]">Practice only</p>
            <h1 className="mt-1 text-32 font-semibold">{t.title}</h1>
            <p className="mt-1 text-14 text-ink-secondary">{t.lead}</p>
            <p className="mt-1 text-14 text-ink-tertiary">{[event?.name, t.tag].filter(Boolean).join(" · ")}</p>

            <ul className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 print:grid-cols-3">
              {codes.map((c) => (
                <li key={c.code} className="flex break-inside-avoid flex-col items-center rounded-12 border border-line p-3 text-center">
                  {c.svg ? (
                    <div
                      role="img"
                      aria-label={`QR code ${c.code}`}
                      className="w-[150px] max-w-full [&_svg]:h-auto [&_svg]:w-full"
                      dangerouslySetInnerHTML={{ __html: c.svg }}
                    />
                  ) : (
                    <Banner tone="danger">The QR code couldn&apos;t be made.</Banner>
                  )}
                  <p className="mt-2 text-12 font-semibold uppercase tracking-wide text-ink-tertiary">{c.kind}</p>
                  <p className="text-16 font-semibold">{c.name}</p>
                  <p className="mt-1 text-12 text-ink-secondary">{c.use}</p>
                  <p className="mt-1 break-all text-12 text-ink-tertiary">{c.code}</p>
                </li>
              ))}
            </ul>

            <section className="mt-6 break-inside-avoid rounded-12 bg-surface-tertiary p-4 text-14">
              <p className="font-semibold">How to use it</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {t.how.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
            <p className="mt-4 text-12 text-ink-tertiary">
              Every code starts with PRACTICE-. Scanned on a real screen, the phone says: &quot;That&apos;s a practice code:
              open Practice run from the menu.&quot;
            </p>
          </article>
        );
      })}
    </div>
  );
}
```

- [x] **Step 2: Check** — tsc; eslint on the file → silent.

---

### Task 14: The import rule on the view files (spec 7.4 points 1–2)

**Files:**
- Modify: `eslint.config.mjs`

- [x] **Step 1: The practice block** — its first pattern's `group` gains `"**/handover/handover-api"`; its comment's last line becomes "script, and its only requests are POST /api/v/practice and (the picker alarm) POST /api/v/practice/ring."

- [x] **Step 2: The view block** — after the practice block:

```js
  {
    // The station views (docs/v-practice-run-part2-design.md 7.1, 7.4): props in, callbacks out. Every request a view
    // causes goes through a callback from its loader or from the practice run, so drawing a view never writes kit data.
    files: [
      "src/app/(app)/admin/(protected)/kit/handover/HandoverViews.tsx",
      "src/app/(app)/admin/(protected)/kit/handover/ReceiverCheck.tsx",
      "src/app/(app)/admin/(protected)/kit/restock/RestockView.tsx",
      "src/app/(app)/admin/(protected)/kit/inbound/InboundViews.tsx",
      "src/app/(app)/admin/(protected)/kit/inbound/OpenBuild.tsx",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/expo-client", "**/corporate-client", "**/inventory-client", "**/push-client", "**/handover-api"],
              message: "A station view makes no request: its loader (or the practice run) passes the calls in.",
            },
            {
              group: ["**/ScanInput"],
              importNames: ["postKit"],
              message: "postKit writes kit data: a station view never calls it.",
            },
          ],
        },
      ],
    },
  },
```

- [x] **Step 3: Break it on purpose** — write `kit/handover/HandoverViews.tsx` as:

```ts
import { postKit } from "../ScanInput";
import { chime } from "../expo-client";
import { handoverApi } from "./handover-api";
export const x = [postKit, chime, handoverApi];
```

`npx eslint "src/app/(app)/admin/(protected)/kit/handover/HandoverViews.tsx"` → exactly **3** `no-restricted-imports` errors (the unresolved `./handover-api` may add an import error from tsc, not eslint). If 0: the `files` glob doesn't match the `(app)` folder; check with `npx eslint --print-config <file> | grep -c no-restricted-imports` and fix the paths. Then **delete the file** (Task 16 writes the real one). `npx eslint --max-warnings=0 eslint.config.mjs` → silent.

---

### Task 15: `ReceiverCheck` takes its calls; the real ones in `handover-api.ts` (spec 7.1; choices L, Q)

**Files:**
- Modify: `kit/handover/ReceiverCheck.tsx` (write it back LF)
- Create: `kit/handover/handover-api.ts`

- [x] **Step 1: `ReceiverCheck.tsx` imports** — replace `import { postKit } from "../ScanInput";` with nothing; `import { useEffect, useRef, useState } from "react";` becomes `import { useEffect, useRef, useState, type ReactNode } from "react";`. The header comment gains a last sentence: "It makes no request itself: the order desk passes the real calls (handover-api.ts), the practice run pretend ones."

- [x] **Step 2: The api type** — after `interface ReceiverCheckState`:

```ts
type Reply<T> = T & { ok: boolean; message?: string };
type Verified = { codeId?: string; verifiedBy?: "otp" | "override" };

/** Everything the receiver check asks the server (choice L). The real one: handoverApi in ./handover-api. */
export interface ReceiverCheckApi {
  sendCode: (group: string, receiverId: string) => Promise<Reply<{ codeId?: string; resendAfterSeconds?: number; retryAfterSeconds?: number }>>;
  verifyCode: (codeId: string, code: string) => Promise<Reply<Verified>>;
  adminCode: (group: string, code: string) => Promise<Reply<Verified>>;
  /** The shrunk photo; answers where it is stored. */
  uploadPhoto: (photo: File) => Promise<{ ok?: boolean; path?: string; message?: string }>;
}

/** The path a Pretend photo reports (practice runs only; nothing is stored). */
export const PRETEND_PHOTO_PATH = "practice-photo";
```

- [x] **Step 3: Props** — remove `eventId` from the destructuring and the type; add, after `onChange`:

```ts
  api,
  codeHint,
  pretendPhoto,
```

and in the type, after `onChange: …;`:

```ts
  /** The server calls: the real ones at the desk, pretend ones in a practice run. */
  api: ReceiverCheckApi;
  /** Practice runs: drawn above the code field (the pretend WhatsApp message). */
  codeHint?: ReactNode;
  /** Practice runs: shows the dashed Pretend photo button; called when it is tapped. */
  pretendPhoto?: () => void;
```

- [x] **Step 4: The photo may be a placeholder** — `useState<{ path: string; preview: string } | null>` becomes `useState<{ path: string; preview: string | null } | null>`; the revoke effect becomes:

```ts
  useEffect(() => () => {
    if (photo?.preview) URL.revokeObjectURL(photo.preview);
  }, [photo]);
```

- [x] **Step 5: The three calls** — in `sendCode`:

```ts
    const res = await api.sendCode(group, receiverId);
```

in `checkCode`:

```ts
    const res = await (mode === "otp" ? api.verifyCode(sentCodeId, code) : api.adminCode(group, code));
```

in `takePhoto`, everything from `const form = new FormData();` to the end of the `try … catch` becomes:

```ts
    const res = await api.uploadPhoto(shrunk);
```

(The rest of each function stays as it is.)

- [x] **Step 6: The hint** — inside the `mode === "otp"` fragment, just before `{sentCodeId && (<TextField id="handover-code" …`:

```tsx
                {sentCodeId && codeHint}
```

- [x] **Step 7: The photo card** — replace the `{photo ? ( … ) : ( … )}` block with:

```tsx
          {photo ? (
            <div className="space-y-3">
              {photo.preview ? (
                /* eslint-disable-next-line @next/next/no-img-element -- a local object URL preview */
                <img src={photo.preview} alt={`${receiver.name} with the boxes`} className="max-h-72 rounded-8 border border-line" />
              ) : (
                <div
                  role="img"
                  aria-label="Pretend photo"
                  className="flex h-40 w-full max-w-xs items-center justify-center rounded-8 border border-line bg-surface-tertiary text-14 text-ink-tertiary"
                >
                  Pretend photo
                </div>
              )}
              <Button onClick={() => fileRef.current?.click()} disabled={busy}>
                <Icon name="refresh" size={16} />
                Retake
              </Button>
            </div>
          ) : (
            <>
              <Button onClick={() => fileRef.current?.click()} disabled={busy} className="h-12! w-full">
                <Icon name="image" size={18} />
                {busy ? "Uploading photo..." : "Take photo"}
              </Button>
              {pretendPhoto && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setPhoto({ path: PRETEND_PHOTO_PATH, preview: null });
                      pretendPhoto();
                    }}
                    className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-6 border-2 border-dashed border-[#F79009] bg-[#FFFAEB] px-3 text-14 font-semibold text-[#93370D] hover:bg-[#FEF0C7] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Icon name="image" size={18} />
                    Pretend photo
                  </button>
                  <p className="mt-2 text-12 text-ink-tertiary">The photo stays on this phone. Nothing is uploaded.</p>
                </>
              )}
            </>
          )}
```

- [x] **Step 8: `kit/handover/handover-api.ts`**

```ts
"use client";

import { postKit } from "../ScanInput";
import type { ReceiverCheckApi } from "./ReceiverCheck";

/**
 * The receiver check's real calls (0042), moved as they were from ReceiverCheck.tsx: the WhatsApp code, its check, an
 * admin's code and the photo upload. The order desk passes them to ReceiverCheck; a practice run passes its own.
 */
export function handoverApi(eventId: string): ReceiverCheckApi {
  return {
    sendCode: (group, receiverId) =>
      postKit<{ codeId?: string; resendAfterSeconds?: number; retryAfterSeconds?: number }>({
        action: "handover-send-code",
        eventId,
        group,
        receiverId,
      }),
    verifyCode: (codeId, code) =>
      postKit<{ codeId?: string; verifiedBy?: "otp" | "override" }>({ action: "handover-verify-code", codeId, code }),
    adminCode: (group, code) =>
      postKit<{ codeId?: string; verifiedBy?: "otp" | "override" }>({ action: "handover-admin-code", eventId, group, code }),
    uploadPhoto: async (photo) => {
      const form = new FormData();
      form.set("eventId", eventId);
      form.set("photo", photo);
      try {
        return (await (await fetch("/api/admin/kit/handover-photo", { method: "POST", body: form })).json()) as {
          ok?: boolean;
          path?: string;
          message?: string;
        };
      } catch {
        return { ok: false, message: "No connection: try again" };
      }
    },
  };
}
```

- [x] **Step 9: Check** — tsc (expected: `HandoverStation.tsx` errors on `eventId`/`api` until Task 16; judge after it); eslint on both files → silent.

---

### Task 16: `HandoverViews.tsx`; `HandoverStation` the loader (spec 7.1)

**Files:**
- Create: `kit/handover/HandoverViews.tsx`
- Modify: `kit/handover/HandoverStation.tsx` (write it back LF)

- [x] **Step 1: `HandoverViews.tsx`** — the header below, then **move** `HandoverStation.tsx` lines 28–106 (`boxes`, `shortsText`, `shortText`, `OrderPills`, `Total`, `totalColumns`) **unchanged** under the `// ↓` line, then the rest of the block:

```tsx
"use client";

import type { ReactNode } from "react";
import { Button, Card, DataTable, EmptyState, Icon, StatusPill, type ColumnDef } from "@/components/ds";
import {
  CORP_ITEM_LABEL,
  boxLineText,
  corpItemText,
  fmt,
  type CorpShort,
  type HandoverOrderRow,
  type HandoverOrderView,
} from "@/lib/corporate-shared";
import type { Pretend } from "../../../../v/practice/practice-codes";
import ScanInput, { ResultBanner, type Banner } from "../ScanInput";
import ShortForm, { type ShortInput } from "./ShortForm";

/**
 * The corporate handover desk's views (docs/v-practice-run-part2-design.md 7.1): props in, callbacks out, no request.
 * HandoverStation (the loader) draws them with the real orders and calls; the practice run with pretend ones. The
 * import rule in eslint.config.mjs keeps every kit API client out of this file. No runner details.
 */

// ↓ boxes, shortsText, shortText, OrderPills, Total, totalColumns: moved unchanged from HandoverStation.tsx

/** The boxes of the part, those scanned out, and whether every one is (choice B of 0048). The loader shares it. */
export function partProgress(order: HandoverOrderView | null, scanned: string[]) {
  const partCodes = order?.part.map((b) => b.code) ?? [];
  const scannedNow = scanned.filter((c) => partCodes.includes(c));
  const allScanned = partCodes.length > 0 && scannedNow.length === partCodes.length;
  const pct = partCodes.length ? Math.round((scannedNow.length / partCodes.length) * 100) : 0;
  return { partCodes, scannedNow, allScanned, pct };
}

/** The server's part question: items are still to come; hand over the boxes in the zones now? */
export type PartAsk = { staged: number; text: string };

/** The list of orders, ready first. */
export function HandoverList({
  orders,
  flash,
  banner,
  onOpen,
}: {
  /** null while loading. */
  orders: HandoverOrderRow[] | null;
  /** Orders that just became ready: they pulse. */
  flash: string[];
  banner: Banner;
  onOpen: (id: string) => void;
}) {
  return (
    <div className="space-y-4">
      <ResultBanner banner={banner} />
      {orders === null ? (
        <Card>
          <p className="text-14 text-ink-tertiary">Loading orders...</p>
        </Card>
      ) : orders.length === 0 ? (
        <Card>
          <EmptyState title="No corporate order yet." />
        </Card>
      ) : (
        <ul className="space-y-3">
          {orders.map((o) => {
            const lit = flash.includes(o.id);
            const done = o.status === "fulfilled";
            return (
              <li key={o.id}>
                <button
                  type="button"
                  onClick={() => onOpen(o.id)}
                  className={`flex w-full items-center justify-between gap-3 rounded-8 bg-white p-4 text-left shadow-card transition-shadow ${
                    lit ? "animate-pulse ring-4 ring-[#47CD89]" : ""
                  } ${done ? "opacity-60" : ""}`}
                >
                  <span className="min-w-0 space-y-1.5">
                    <span className="block text-20 font-semibold text-ink">{o.company}</span>
                    <span className="block font-mono text-14 text-ink-tertiary">{o.code}</span>
                    <OrderPills row={o} />
                  </span>
                  <Icon name="chevronRight" size={20} className="shrink-0 text-ink-tertiary" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** One open order: what to count, scan every box out, report short, the receiver check, the part confirm, sign off. */
export function HandoverOrderCard({
  order,
  banner,
  busy,
  scanned,
  onScan,
  onBack,
  shortOpen,
  shortError,
  onShortOpen,
  onShortCancel,
  onShortSubmit,
  receiverCheck,
  part,
  onPartCancel,
  onPartConfirm,
  checked,
  onSignOff,
  practice = false,
  pretend = null,
}: {
  /** null while loading. */
  order: HandoverOrderView | null;
  banner: Banner;
  busy: boolean;
  /** Box codes scanned out so far (of any part; partProgress keeps this part's). */
  scanned: string[];
  onScan: (code: string) => void;
  onBack: () => void;
  shortOpen: boolean;
  shortError: string | null;
  onShortOpen: () => void;
  onShortCancel: () => void;
  onShortSubmit: (s: ShortInput) => void;
  /** The ReceiverCheck, drawn by the caller with its api. */
  receiverCheck: ReactNode;
  part: PartAsk | null;
  onPartCancel: () => void;
  onPartConfirm: () => void;
  /** The receiver check is complete: picked, code verified, photo. */
  checked: boolean;
  onSignOff: () => void;
  /** Practice runs: practice codes become what they stand for; the Pretend scan for the box expected now. */
  practice?: boolean;
  pretend?: Pretend | null;
}) {
  const row = order?.row;
  const { partCodes, scannedNow, allScanned, pct } = partProgress(order, scanned);
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <p className="text-24 font-semibold text-ink">{row?.company ?? "Loading..."}</p>
          {row && (
            <>
              <p className="font-mono text-14 text-ink-tertiary">{row.code}</p>
              <OrderPills row={row} />
            </>
          )}
        </div>
        <Button onClick={onBack} disabled={busy} className="shrink-0">
          <Icon name="arrowLeft" size={16} />
          All orders
        </Button>
      </div>

      <ResultBanner banner={banner} />

      {order && row && (
        <>
          <Card title="What to count">
            <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
              The rep counts what is in this part against the list before signing.
            </p>
            <DataTable
              columns={totalColumns}
              rows={order.totals}
              rowKey={(t) => `${t.item}-${t.size ?? ""}`}
              minWidth={0}
              empty={<EmptyState title="Nothing due" />}
            />
            {order.itemsToCome.length > 0 && (
              <p className="mt-3 text-14 font-medium text-on-tint-orange">
                Still being packed: {order.itemsToCome.map((i) => CORP_ITEM_LABEL[i]).join(", ")}
              </p>
            )}
            {order.parts.length > 0 && (
              <ul className="mt-3 space-y-1 text-14 text-ink-secondary">
                {order.parts.map((p, i) => (
                  <li key={i}>
                    Handed over {p.at}: {boxes(p.boxes)} to {p.receiverName}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Scan every box out">
            {partCodes.length === 0 ? (
              <p className="text-14 text-ink-tertiary">
                {row.status === "fulfilled"
                  ? `Every box of ${row.company} is handed over.`
                  : `No box of ${row.company} is in a zone yet. This screen updates by itself.`}
              </p>
            ) : (
              <>
                <ScanInput label="Scan each box label" onScan={onScan} disabled={busy} practice={practice} pretend={pretend} />
                <div className="mt-5 flex items-baseline justify-between gap-3">
                  <p className="text-32 font-semibold text-ink">
                    {scannedNow.length} of {partCodes.length}
                  </p>
                  {allScanned && <StatusPill tone="active">All boxes scanned</StatusPill>}
                </div>
                <div
                  className="mt-2 h-3 overflow-hidden rounded-full bg-surface-tertiary"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={partCodes.length}
                  aria-valuenow={scannedNow.length}
                  aria-label="Boxes scanned out"
                >
                  <div
                    className={`h-full rounded-full transition-all ${allScanned ? "bg-[#079455]" : "bg-dark"}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <ul className="mt-4 divide-y divide-line-secondary rounded-8 border border-line">
                  {order.part.map((b) => {
                    const isOut = scannedNow.includes(b.code);
                    return (
                      <li key={b.code} className="flex items-start justify-between gap-3 px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="text-14 font-semibold text-ink">
                            Box #{b.no} <span className="font-mono font-medium text-ink-secondary">{b.code}</span>
                            {b.zone && <span className="ml-2 font-medium text-ink-tertiary">{b.zone}</span>}
                          </p>
                          <ul className="mt-0.5 text-14 text-ink-secondary">
                            {b.lines.map((l, i) => (
                              <li key={i}>{boxLineText(l)}</li>
                            ))}
                          </ul>
                        </div>
                        {isOut ? <StatusPill tone="active">Scanned</StatusPill> : <StatusPill tone="pending">To scan</StatusPill>}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </Card>

          <Card title="Report short">
            {shortOpen ? (
              <ShortForm onSubmit={onShortSubmit} onCancel={onShortCancel} busy={busy} error={shortError} />
            ) : (
              <>
                <p className="-mt-2 mb-3 text-14 text-ink-tertiary">The rep counted fewer than the list? Record it here.</p>
                <Button onClick={onShortOpen} disabled={busy}>
                  <Icon name="alert" size={16} />
                  Report short
                </Button>
              </>
            )}
            {order.shorts.length > 0 && (
              <ul className="mt-3 space-y-1 text-14">
                {order.shorts.map((s) => (
                  <li key={s.id} className={s.status === "open" ? "font-medium text-on-tint-orange" : "text-ink-secondary"}>
                    {shortText(s)}
                    {s.note && <span className="text-ink-tertiary"> · {s.note}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {partCodes.length > 0 && (
            <>
              {receiverCheck}

              {part ? (
                <div role="alert" className="space-y-3 rounded-8 bg-tint-orange px-4 py-3 text-14 font-medium text-on-tint-orange">
                  <p className="flex items-start gap-3">
                    <Icon name="warning" size={20} className="mt-px shrink-0" />
                    <span className="min-w-0">{part.text}</span>
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button onClick={onPartCancel} disabled={busy} className="h-12! w-full">
                      Cancel
                    </Button>
                    <Button variant="dark" onClick={onPartConfirm} disabled={busy} className="h-12! w-full">
                      <Icon name="handover" size={18} />
                      {part.staged === 1 ? "Hand over this box" : `Hand over these ${part.staged}`}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="dark"
                  disabled={busy || !allScanned || !checked}
                  onClick={onSignOff}
                  className="h-14! w-full text-16!"
                >
                  <Icon name="handover" size={20} />
                  Sign off handover
                </Button>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
```

- [x] **Step 2: `HandoverStation.tsx` imports** — lines 3–17 become:

```tsx
import { useMemo, useRef, useState } from "react";
import { postKit, type Banner } from "../ScanInput";
import { chime, useLatestReply, usePoll } from "../expo-client";
import type { HandoverOrderRow, HandoverOrderView } from "@/lib/corporate-shared";
import { handoverApi } from "./handover-api";
import { HandoverList, HandoverOrderCard, partProgress, type PartAsk } from "./HandoverViews";
import ReceiverCheck, { type ReceiverCheckState } from "./ReceiverCheck";
import type { ShortInput } from "./ShortForm";
```

The header comment gains: "The loader (docs/v-practice-run-part2-design.md 7.1): it polls and calls; HandoverViews.tsx draws."

- [x] **Step 3: State** — `useState<{ staged: number; text: string } | null>(null)` becomes `useState<PartAsk | null>(null)`. After `const readySeen = …;`:

```ts
  const api = useMemo(() => handoverApi(eventId), [eventId]);
```

- [x] **Step 4: The part** — lines 204–208 (the `partCodes`, `scannedNow`, `allScanned`, `pct` consts) become:

```ts
  // Choice B: the part is every box of the order waiting in a zone right now.
  const { partCodes, scannedNow, allScanned } = partProgress(order, scanned);
```

- [x] **Step 5: Draw the views** — everything from `/* ---- the list */` (line 277) to the end of the component becomes:

```tsx
  if (!openId) return <HandoverList orders={orders} flash={flash} banner={banner} onOpen={open} />;

  return (
    <HandoverOrderCard
      order={order}
      banner={banner}
      busy={busy}
      scanned={scanned}
      onScan={scanOut}
      onBack={backToList}
      shortOpen={shortOpen}
      shortError={shortError}
      onShortOpen={() => setShortOpen(true)}
      onShortCancel={() => {
        setShortOpen(false);
        setShortError(null);
      }}
      onShortSubmit={(s) => void recordShort(s)}
      receiverCheck={
        order && (
          <ReceiverCheck
            key={order.row.id}
            group={order.row.company}
            receivers={order.receivers}
            ready={allScanned}
            codeRejected={codeRejected}
            photoRejected={photoRejected}
            api={api}
            onRefresh={() => void refreshOrder()}
            onChange={setCheck}
          />
        )
      }
      part={part}
      onPartCancel={() => setPart(null)}
      onPartConfirm={() => void signOff(true)}
      checked={check !== null}
      onSignOff={() => void signOff()}
    />
  );
}
```

Delete the now unused `Card`, `DataTable`, … imports and the moved helpers if any remain (eslint reports them).

- [x] **Step 6: Check** — tsc → no output; eslint on `HandoverStation.tsx`, `HandoverViews.tsx`, `ReceiverCheck.tsx`, `handover-api.ts` → silent (the view block passes). Line endings `[]` (both CRLF files now LF).

- [x] **Step 7: Diff review** — `git diff -w "src/app/(app)/admin/(protected)/kit/handover"`: every `postKit` body (`handover-orders`, `handover-order`, `short`, `handover`, `handover-send-code`, `handover-verify-code`, `handover-admin-code`) and the photo `FormData` have the same keys and values as before. Note it in Progress.

---

### Task 17: Handover codes and pretend data (spec 2.3, 3.1; choice N)

**Files:**
- Modify: `v/practice/practice-codes.ts`, `v/practice/scripts/data.ts`

- [x] **Step 1: `PRETEND`** — after `bib: "10234",`:

```ts
  /** Handover (Part 2): Acme Labs' order O-0612 waits in zone Z-03 in two boxes; Ravi reads out this WhatsApp code. */
  order: "O-0612",
  zone: "Z-03",
  box1: "KB-000901",
  box2: "KB-000902",
  handoverCode: "482913",
```

- [x] **Step 2: The codes** — at the end of `PRACTICE_CODES`:

```ts
  {
    code: "PRACTICE-KB-1",
    stands: PRETEND.box1,
    kind: "Order box",
    name: "Acme Labs · box 1",
    use: "Handover: scan it out of zone Z-03.",
    pretendLabel: "Acme box 1",
    wrong: "KB-000777",
    sheet: ["handover"],
  },
  {
    code: "PRACTICE-KB-2",
    stands: PRETEND.box2,
    kind: "Order box",
    name: "Acme Labs · box 2",
    use: "Handover: scan it out too.",
    pretendLabel: "Acme box 2",
    wrong: "KB-000777",
    sheet: ["handover"],
  },
```

- [x] **Step 3: `data.ts`** — the header comment's "Asha K is not a runner" sentence gains "; Acme Labs, Ravi S and Meena P are made up too". Add `import type { HandoverOrderRow, HandoverOrderView } from "@/lib/corporate-shared";` and at the end:

```ts
/* ------------------------------------------------- Handover (Part 2 spec 2.3, choice N) */

/** As the real list shows an order with items still to come: in progress, 2 boxes in Z-03. */
export const ACME: HandoverOrderRow = {
  id: "practice-acme",
  code: PRETEND.order,
  company: "Acme Labs",
  status: "picking",
  readyAt: null,
  zones: [PRETEND.zone],
  tasks: { done: 2, total: 3 },
  boxes: { total: 2, staged: 2, handedOver: 0 },
  openShorts: 0,
};

/** Another company, not here yet. */
export const NORTHWIND: HandoverOrderRow = {
  id: "practice-northwind",
  code: "O-0598",
  company: "Northwind Foods",
  status: "picking",
  readyAt: null,
  zones: [],
  tasks: { done: 3, total: 7 },
  boxes: { total: 0, staged: 0, handedOver: 0 },
  openShorts: 0,
};

export const RAVI = { id: "practice-ravi", name: "Ravi S", mobileLast4: "4821" };
export const MEENA = { id: "practice-meena", name: "Meena P", mobileLast4: "1190" };

/** Acme opened at the desk: BIB 60 and Bag 60 in this part, 20 T-shirt XL still to come. */
export const ACME_ORDER: HandoverOrderView = {
  row: ACME,
  receivers: [RAVI, MEENA],
  part: [
    { code: PRETEND.box1, no: 1, zone: PRETEND.zone, lines: [{ item: "bib", size: null, qty: 60, bibFrom: 61001, bibTo: 61060 }] },
    { code: PRETEND.box2, no: 2, zone: PRETEND.zone, lines: [{ item: "bag", size: null, qty: 60, bibFrom: null, bibTo: null }] },
  ],
  totals: [
    { item: "bib", size: null, due: 60, handedBefore: 0, inPart: 60, toCome: 0 },
    { item: "bag", size: null, due: 60, handedBefore: 0, inPart: 60, toCome: 0 },
    { item: "tshirt", size: "XL", due: 20, handedBefore: 0, inPart: 0, toCome: 20 },
  ],
  itemsToCome: ["tshirt"],
  shorts: [],
  parts: [],
};
```

- [x] **Step 4: Check** — tsc; eslint on both → silent.

---

### Task 18: The pretend receiver check and the Handover script (spec 2.3; choices N, O, P, Q)

**Files:**
- Create: `v/practice/scripts/handover-api.ts`, `v/practice/scripts/handover.tsx`

- [x] **Step 1: `scripts/handover-api.ts`**

```ts
import { PRETEND_PHOTO_PATH, type ReceiverCheckApi } from "../../../admin/(protected)/kit/handover/ReceiverCheck";
import { PRETEND } from "../practice-codes";
import { RAVI } from "./data";

/*
 * The handover practice's receiver check (docs/v-practice-run-part2-design.md 2.3, 7.4 point 4): Ravi only, code
 * 482913. It sends no WhatsApp message, checks nothing on a server and uploads no photo: the camera's photo stays a
 * local preview in ReceiverCheck, released when the run ends. Each answer has ReceiverCheck's usual shape.
 */

/** What the script hears. */
export interface PretendCheckEvents {
  /** Send code to Ravi. */
  sent: () => void;
  /** Send code to someone else (choice O). */
  wrongPerson: () => void;
  /** 482913. */
  verified: () => void;
  /** Any other code; the tries left after it (never below 1). */
  wrongCode: (left: number) => void;
  adminCode: () => void;
  /** A camera photo. */
  photo: () => void;
}

export const wrongCodeText = (left: number) =>
  `That code doesn't match: ${left} ${left === 1 ? "try" : "tries"} left. Ask Ravi to read it again.`;

export function pretendCheckApi(triesLeft: number, on: PretendCheckEvents): ReceiverCheckApi {
  return {
    sendCode: async (_group, receiverId) => {
      if (receiverId !== RAVI.id) {
        on.wrongPerson();
        return { ok: false, message: "Ravi is the one at the desk: pick Ravi." };
      }
      on.sent();
      return { ok: true, message: `Code sent to ${RAVI.name} on WhatsApp`, codeId: "practice-code", resendAfterSeconds: 30 };
    },
    verifyCode: async (_codeId, code) => {
      if (code === PRETEND.handoverCode) {
        on.verified();
        return { ok: true, codeId: "practice-code", verifiedBy: "otp" };
      }
      const left = Math.max(1, triesLeft - 1);
      on.wrongCode(left);
      return { ok: false, message: wrongCodeText(left) };
    },
    adminCode: async () => {
      on.adminCode();
      return { ok: false, message: "No admin code in the practice: use the WhatsApp code." };
    },
    uploadPhoto: async () => {
      on.photo();
      return { ok: true, path: PRETEND_PHOTO_PATH };
    },
  };
}
```

- [x] **Step 2: `scripts/handover.tsx`**

```tsx
import { Card, Icon } from "@/components/ds";
import { ResultBanner, type Banner } from "../../../admin/(protected)/kit/ScanInput";
import { HandoverList, HandoverOrderCard, type PartAsk } from "../../../admin/(protected)/kit/handover/HandoverViews";
import ReceiverCheck from "../../../admin/(protected)/kit/handover/ReceiverCheck";
import { PRETEND, pretendFor, type Pretend } from "../practice-codes";
import type { Coach, RunContext, Script } from "../script";
import { ACME, ACME_ORDER, NORTHWIND } from "./data";
import { pretendCheckApi, wrongCodeText } from "./handover-api";

/*
 * The handover practice (docs/v-practice-run-part2-design.md 2.3): eight steps. Open Acme Labs' order, scan both boxes
 * out, check Ravi (WhatsApp code, photo), sign off the part with 20 T-shirt XL still to come. The real views
 * (HandoverViews.tsx, ReceiverCheck) with pretend data and the pretend receiver check: nothing is sent.
 */

type HandoverRun = {
  scanned: string[];
  tries: number;
  codeSent: boolean;
  verified: boolean;
  photo: boolean;
  part: PartAsk | null;
  banner: Banner;
};

const BOXES: string[] = [PRETEND.box1, PRETEND.box2];
const PART_TEXT = "Still to come: 20 T-shirt XL. Hand over these 2 boxes now?";
/** ReceiverCheck's onChange: the run follows the api's answers instead. Stable, so its effect runs once. */
const IGNORE = () => undefined;

const NORTHWIND_TIP: Coach = { head: "Northwind Foods:", text: "they aren't here yet. Tap Acme Labs." };
const SHORT_TIP: Coach = { head: "Report short:", text: "for real it records what's missing. Here, carry on." };
const BACK_TIP: Coach = { head: "All orders:", text: "for real it goes back to the list. Here, stay with Acme Labs." };
const CANCEL_TIP: Coach = { head: "Cancel:", text: "then the boxes stay in Z-03. Here, hand over these 2." };
const ADMIN_TIP: Coach = { head: "Admin code:", text: "for real an admin reads you a code by phone. Here, use the WhatsApp code." };
const REFRESH_TIP: Coach = { head: "Refresh list:", text: "for real it reads the receivers an admin just added. Here, pick Ravi." };

/** Steps 2 and 3: one box scanned out. */
function scanBox(ctx: RunContext<HandoverRun>, raw: string) {
  const code = raw.trim().toUpperCase();
  const { scanned } = ctx.state;
  if (!BOXES.includes(code)) {
    ctx.set({ banner: { ok: false, text: `${code} isn't waiting for this handover` } });
    ctx.coach(`${code} isn't waiting for this handover. Scan the labels on the boxes from ${PRETEND.zone}.`);
    return;
  }
  if (scanned.includes(code)) {
    ctx.set({ banner: { ok: false, text: `${code} already scanned` } });
    ctx.coach(`${code} already scanned. Scan the other box.`);
    return;
  }
  const next = [...scanned, code];
  ctx.next({ scanned: next, banner: { ok: true, text: `${next.length} of ${BOXES.length} boxes scanned out` } });
}

/** The Pretend scan: a box not scanned yet. Its wrong code: another order's box, then the box already out. */
function boxPretend(scanned: string[]): Pretend | null {
  const left = BOXES.find((b) => !scanned.includes(b));
  const p = left ? pretendFor(left) : null;
  if (!p) return null;
  return scanned.length ? { ...p, wrongCode: pretendFor(scanned[0])?.code ?? p.wrongCode } : p;
}

/** Step 5: what Ravi's phone shows (pretend: the run sends nothing), and Try a wrong code (choice P). */
function WhatsAppBubble({ onWrong }: { onWrong: () => void }) {
  return (
    <div className="rounded-12 bg-[#E7FFDB] p-3 text-14 text-ink">
      <p className="flex items-center gap-1.5 text-12 font-semibold text-[#067647]">
        <Icon name="whatsapp" size={14} />
        Pretend WhatsApp · Ravi&apos;s phone
      </p>
      <p className="mt-1">
        TGCG handover code: <span className="font-semibold tracking-wide">{PRETEND.handoverCode}</span>. Read it to the
        volunteer.
      </p>
      <button type="button" onClick={onWrong} className="mt-2 text-14 font-medium text-link underline">
        Try a wrong code
      </button>
    </div>
  );
}

/** Steps 2–7: the real order card. One render function, so ReceiverCheck keeps its state from step to step. */
function orderScreen(ctx: RunContext<HandoverRun>) {
  const { state } = ctx;
  const wrongCode = (left: number) => {
    ctx.set({ tries: left });
    ctx.coach(wrongCodeText(left));
  };
  // Each moves the run on once only: a Resend or a Retake doesn't skip a step (choice O).
  const tookPhoto = () => {
    if (!state.photo) ctx.next({ photo: true });
  };
  const api = pretendCheckApi(state.tries, {
    sent: () => {
      if (!state.codeSent) ctx.next({ codeSent: true });
    },
    wrongPerson: () => ctx.coach("Ravi is the one at the desk: pick Ravi."),
    verified: () => {
      if (!state.verified) ctx.next({ verified: true });
    },
    wrongCode,
    adminCode: () => ctx.coach(ADMIN_TIP),
    photo: tookPhoto,
  });
  return (
    <HandoverOrderCard
      order={ACME_ORDER}
      banner={state.banner}
      busy={false}
      scanned={state.scanned}
      onScan={(code) => scanBox(ctx, code)}
      onBack={() => ctx.coach(BACK_TIP)}
      shortOpen={false}
      shortError={null}
      onShortOpen={() => ctx.coach(SHORT_TIP)}
      onShortCancel={IGNORE}
      onShortSubmit={IGNORE}
      receiverCheck={
        <ReceiverCheck
          key="practice-acme"
          group={ACME.company}
          receivers={ACME_ORDER.receivers}
          ready={state.scanned.length === BOXES.length}
          codeRejected={0}
          photoRejected={0}
          api={api}
          onRefresh={() => ctx.coach(REFRESH_TIP)}
          onChange={IGNORE}
          codeHint={<WhatsAppBubble onWrong={() => wrongCode(Math.max(1, state.tries - 1))} />}
          pretendPhoto={tookPhoto}
        />
      }
      part={state.part}
      onPartCancel={() => {
        ctx.set({ part: null });
        ctx.coach(CANCEL_TIP);
      }}
      onPartConfirm={() => ctx.next({ part: null })}
      checked={state.photo}
      onSignOff={() => ctx.set({ part: { staged: BOXES.length, text: PART_TEXT } })}
      practice
      pretend={boxPretend(state.scanned)}
    />
  );
}

export const HANDOVER_SCRIPT: Script<HandoverRun> = {
  role: "handover",
  minutes: 3,
  offer: "Hand a company its boxes and sign it off.",
  title: "Practice: Corporate handover",
  intro: "You'll hand Acme Labs their boxes and sign it off. About 3 minutes.",
  outline: [
    "Open the order and scan every box out",
    "Check who is collecting: WhatsApp code and a photo",
    "Sign off what's here",
  ],
  sheetLine: "Scan the boxes on the Handover page of the practice sheet, as on the day. No sheet? Tap Pretend scan.",
  initial: { scanned: [], tries: 5, codeSent: false, verified: false, photo: false, part: null, banner: null },
  steps: [
    // 1
    {
      say: () => "Acme Labs is at the desk: tap their order",
      why: () => "Orders with boxes waiting in a zone are the ones you can hand over.",
      render: (ctx) => (
        <HandoverList
          orders={[ACME, NORTHWIND]}
          flash={[ACME.id]}
          banner={null}
          onOpen={(id) => (id === ACME.id ? ctx.next() : ctx.coach(NORTHWIND_TIP))}
        />
      ),
    },
    // 2
    {
      say: () => `Fetch their boxes from ${PRETEND.zone} and scan the first one out`,
      why: () => "Every box is scanned out before anyone signs.",
      render: orderScreen,
    },
    // 3
    {
      say: () => "Scan the second box",
      why: () => "The count shows how many are out of the zone.",
      render: orderScreen,
    },
    // 4
    {
      say: () => "Ask who is collecting, check the last 4 digits of their mobile, then Send code",
      why: () => "Only the people the company named may collect. Ravi is at the desk.",
      render: orderScreen,
    },
    // 5
    {
      say: () => "Ravi reads the WhatsApp code to you: type it, then Verify",
      why: () => "The code proves it's Ravi's phone. Here it shows on the pretend phone above the field.",
      render: orderScreen,
    },
    // 6
    {
      say: () => "Take a photo of Ravi with the boxes",
      why: () => "The photo records who took them. In the practice it stays on this phone.",
      render: orderScreen,
    },
    // 7
    {
      say: () => "Sign off. Some items aren't packed yet: hand over what's here",
      why: () => "The rest goes in a later part, once it's packed.",
      render: orderScreen,
    },
    // 8
    {
      say: () => "Handed over",
      why: () => "That's the whole handover.",
      render: () => (
        <div className="flex flex-col gap-4">
          <ResultBanner banner={{ ok: true, text: "Handed over: 2 boxes · still to come: 20 T-shirt XL" }} />
          <Card title="When it doesn't go like this">
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-14 text-ink">
              <li>
                <span className="font-semibold">Something missing in a box:</span> Report short, then carry on.
              </li>
              <li>
                <span className="font-semibold">No box in a zone yet:</span> wait; the screen updates by itself.
              </li>
              <li>
                <span className="font-semibold">Code not arriving:</span> ask an admin for an admin code.
              </li>
              <li>
                <span className="font-semibold">Receiver not listed:</span> an admin adds them on Corporate → Companies.
              </li>
              <li>
                <span className="font-semibold">Never</span> sign off without every box scanned.
              </li>
            </ul>
          </Card>
        </div>
      ),
    },
  ],
  finish: {
    title: "You're ready for the handover desk",
    text: "The practice leaves your app now.",
    back: "Back to my screen",
  },
};
```

- [x] **Step 3: Check** — tsc; eslint on both → silent (the practice block passes: the view files and `ReceiverCheck` are allowed; `./handover-api` is the pretend file, not `handover/handover-api`).

---

### Task 19: Handover joins

**Files:**
- Modify: `src/lib/practice-shared.ts`, `v/practice/scripts/index.ts`

- [x] **Step 1:** `PRACTICE_ROLES = ["desk", "picker", "handover"] as const …`.
- [x] **Step 2:** `index.ts` imports `HANDOVER_SCRIPT` from `./handover` and adds `handover: run(HANDOVER_SCRIPT),`.
- [x] **Step 3: Check** — tsc → no output (the `Record` is complete); eslint on both → silent.

---

### Task 20: Push 2 whole checks

- [x] **Step 1–4:** as Task 7 Steps 1–4 (tsc; eslint on every changed and new file; `next build --webpack` with `/admin/assets/practice-sheet` dynamic; line endings `[]`).
- [x] **Step 5:** Safety sweep: `grep -rn "fetch(" "src/app/(app)/v/practice"` → the two from push 1 only. `grep -rn "postExpo\|postKit\|postCorp\|postInventory\|push-client\|handover/handover-api" "src/app/(app)/v/practice"` → no hits. `grep -n "postKit\|fetch(" "src/app/(app)/admin/(protected)/kit/handover/HandoverViews.tsx" "src/app/(app)/admin/(protected)/kit/handover/ReceiverCheck.tsx"` → no hits.

---

### Task 21: Push 2 browser checks (Claude, read only, admin)

Mock nothing; watch the network: during the runs, no request may carry a `handover-*` or `short` action, and no request to `/api/admin/kit/handover-photo`.

1. `/v?as=handover` → menu **Practice run · 3 min** → intro (title, outline, sheet line) → Begin. Step 1: Acme pulses with "In progress: 2 of 3 items ready" and "2 boxes in Z-03"; tap Northwind → the tip; tap Acme. Step 2: What to count (BIB 60, Bag 60, T-shirt XL 20 still to come), **Try a wrong code** → "KB-000777 isn't waiting…" (red banner + coaching); **Pretend scan** → 1 of 2. Step 3: Try a wrong code → "KB-000901 already scanned. Scan the other box."; Pretend scan → 2 of 2. Report short and All orders → tips. Step 4: pick Meena → Send code → "Ravi is the one…"; pick Ravi → Send code → step 5, the WhatsApp bubble above the code field. Step 5: Try a wrong code → "4 tries left"; type 111111 → Verify → "3 tries left"; Admin code link → Check → tip; back, type 482913 → Verify → step 6. Step 6: **Pretend photo** → grey placeholder → step 7. Step 7: Sign off → the orange part confirm; Cancel → tip; Sign off → **Hand over these 2** → step 8 → Finish → "Admin preview: not saved."
2. The real handover screen: `/v?as=handover` with the run closed, and the Kit/Corporate handover page as an admin: the order list draws as before (production orders, read only); open an order if one exists, without scanning or sending anything; type `PRACTICE-KB-1` + Enter in its scan field → the amber practice-code alert, no request.
3. `/v?as=desk` and `/v?as=picker`: the offer/menu say 3 min; the desk run is still wide; both runs start.
4. Configuration → Volunteers: Practised column ("Practice coming" for Restock/Inbound volunteers, "Not needed" for Print/TV if any; Handover now "Not yet"), the pill "Practised: N of M volunteers", the chip; **Practice sheet ▾** → All pages (2), Desk and Picker, Handover; each opens its pages (Desk page unchanged; Handover page with 2 QR codes and its how-to); `?role=bogus` draws both.
5. 390 px: the Handover run (list, order card, receiver card, part confirm) and the sheet: no sideways scroll.
6. No console errors on any of these.

---

### Task 22: Push 2 commit and push (after the user's yes)

- [x] **Step 1–2:** as Task 9 Steps 1–2 (ask; `git fetch`; rebase and re-check if main moved).
- [x] **Step 3:**

```bash
git add docs/v-practice-run-part2-plan.md eslint.config.mjs src/lib/practice-shared.ts src/app/api/v/me/route.ts \
  "src/app/(app)/v/VolunteerApp.tsx" "src/app/(app)/v/page.tsx" "src/app/(app)/v/practice" \
  "src/app/(app)/admin/(protected)/assets/VolunteersCard.tsx" "src/app/(app)/admin/(protected)/assets/practice-sheet/page.tsx" \
  "src/app/(app)/admin/(protected)/kit/handover"
git commit -m "Practice run Part 2, push 2: Handover practice on the real handover views (pretend WhatsApp code, photo kept on the phone); station views split from their loaders and guarded by a lint rule; one script map; Volunteers labels every role, Practice sheet menu with a page per role

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

- [x] **Step 4:** Vercel deploy READY; live as an admin: `/v?as=handover` opens the practice from the menu; Volunteers shows the sheet menu (read only).
- [ ] **Step 5 (the user, spec 12.5):** a test handover volunteer: finish the run (card and menu item go; Volunteers shows "Handover · <time>"), Practise again (card back in ~10 s), remove the test volunteer. A real handover is tried at the rehearsal.

---

# Push 3: Restock

### Task 23: `elapsed` out of `expo-client` (decision 2)

**Files:**
- Create: `kit/time.ts`
- Modify: `kit/expo-client.ts:98-106`

- [x] **Step 1: `kit/time.ts`** — this header, then `elapsed` (expo-client lines 98–106, its doc comment included) moved **unchanged**:

```ts
/*
 * Time on the volunteer screens, with no API client: the restock view (and the practice run) draw it.
 * expo-client re-exports it, so its callers don't change.
 */
```

- [x] **Step 2: `expo-client.ts`** — delete the moved lines; after the sound re-export line:

```ts
export { elapsed } from "./time";
```

- [x] **Step 3: Check** — tsc (AlertCards, DeskStation, CorpBoard, FloorBoard, SpecialTasksPanel still import it from expo-client); eslint on both → silent.

---

### Task 24: `RestockView.tsx`; `RestockStation` the loader with `onAttention` (spec 6.3, 7.1)

**Files:**
- Create: `kit/restock/RestockView.tsx`
- Modify: `kit/restock/RestockStation.tsx`, `v/VolunteerApp.tsx`

- [x] **Step 1: `RestockView.tsx`** — the block below; then **move** `RestockStation.tsx` lines 321–453 (`RecentCard`, `AlertRow`, `StockCard`, `levels`) **unchanged** to the end of it:

```tsx
"use client";

import { Button, Card, EmptyState, Icon, StatusPill, TextField } from "@/components/ds";
import type { BinAlert, RefillRow, RefillSource, RestockBoard, StockBox } from "@/lib/expo";
import { ITEM_NAME, type InvItem } from "@/lib/inventory-shared";
import type { Pretend } from "../../../../v/practice/practice-codes";
import ScanInput, { ResultBanner, type Alert } from "../ScanInput";
import { elapsed } from "../time";

/**
 * The restock screen's view (docs/v-practice-run-part2-design.md 7.1): props in, callbacks out, no request.
 * RestockStation (the loader) draws it with the real board and calls; the practice run with pretend ones.
 */

/** Waiting longer than this turns the timer red. */
const URGENT_SECONDS = 120;

/** A scanned stock box (refill-box-info). */
export interface BoxInfo {
  code: string;
  item: InvItem;
  size: string | null;
  qtyLeft: number;
  status: string;
  retail: boolean;
  location: string | null;
}

/** The desk stack a kit or SUPERHERO box needs: its floor kind and the words. */
export function stackFor(box: BoxInfo): { kind: StockBox["kind"]; ask: string } | null {
  if (box.item === "kit") return { kind: "bag", ask: "Scan the desk's kit stack (BAG-A)" };
  if (box.item === "superhero") return { kind: "superhero", ask: "Scan the desk's SUPERHERO stack (KID-A)" };
  return null;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

export function RestockView({
  board,
  serverNow,
  banner,
  busy,
  connError,
  box,
  to,
  qty,
  onQty,
  onScan,
  onRefill,
  onClearBox,
  confirmUndo,
  onConfirmUndo,
  onUndo,
  onRefilled,
  practice = false,
  pretend = null,
}: {
  board: RestockBoard;
  /** The server's clock now, for the waiting timers. */
  serverNow: number;
  banner: Alert | null;
  busy: boolean;
  connError: boolean;
  /** The box being emptied, the desk stack it goes to (kit and SUPERHERO boxes) and how many. */
  box: BoxInfo | null;
  to: string | null;
  qty: string;
  onQty: (qty: string) => void;
  onScan: (code: string) => void | Promise<void>;
  onRefill: (n: number) => void;
  onClearBox: () => void;
  confirmUndo: boolean;
  onConfirmUndo: (asking: boolean) => void;
  onUndo: () => void;
  onRefilled: (bin: string) => void;
  /** Practice runs: practice codes become what they stand for; the Pretend scan for the code expected now. */
  practice?: boolean;
  pretend?: Pretend | null;
}) {
  const stock = board.stock;
  const stockByCode = new Map(stock.map((b) => [b.code, b]));
  const stack = box ? stackFor(box) : null;
  const label = box && stack && !to ? stack.ask : "Scan a stock box (SB-…), or a refilled BIB folder's label";
  const dest = box ? (box.item === "tshirt" ? `TS-${box.size ?? "?"}` : to) : null;
  const n = Number(qty);
  const mine = board.myLastRefill;
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-18 font-semibold text-ink">
              {board.open.length === 0 ? "All bins stocked" : `${board.open.length} to refill`}
            </p>
            <p className="text-14 text-ink-tertiary">
              T-shirts, kits, SUPERHERO BIBs: scan the stock box, then how many. BIB folders: scan the label after refilling.
            </p>
          </div>
          {connError && <StatusPill tone="expired">Retrying</StatusPill>}
        </div>
        <div className="mt-4">
          <ScanInput label={label} onScan={onScan} disabled={busy} practice={practice} pretend={pretend} />
        </div>
        {box && (
          <div className="mt-3 rounded-12 border-2 border-dark p-3.5">
            <p className="text-16 text-ink">
              <span className="font-mono font-semibold">{box.code}</span> · {ITEM_NAME[box.item] ?? box.item}
              {box.size ? ` ${box.size}` : ""} · {box.qtyLeft} left · {box.retail || box.item === "kit" ? "Retail" : "Corporate"}
            </p>
            <p className="mt-1 text-14 text-ink-secondary">
              {dest ? (
                <>
                  → <span className="font-mono text-18 font-bold text-ink">{dest}</span>
                </>
              ) : (
                stack?.ask
              )}
            </p>
            {(!stack || to) && (
              <form
                className="mt-3 flex items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  onRefill(n);
                }}
              >
                <TextField
                  label="How many"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={box.qtyLeft}
                  value={qty}
                  onChange={(e) => onQty(e.target.value)}
                  className="w-28"
                />
                <Button type="submit" variant="dark" disabled={busy || !qty}>
                  Refill
                </Button>
                <Button type="button" onClick={() => onRefill(box.qtyLeft)} disabled={busy}>
                  Whole box ({box.qtyLeft})
                </Button>
              </form>
            )}
            <Button size="sm" className="mt-3" onClick={onClearBox} disabled={busy}>
              <Icon name="undo" size={14} />
              Clear {box.code}
            </Button>
          </div>
        )}
      </Card>

      <ResultBanner banner={banner} />

      {mine && (
        <Card>
          {confirmUndo ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-auto text-14 text-ink">
                Take {mine.qty} back out of {mine.floor} and into {mine.box}?
              </p>
              <Button variant="dark" size="sm" onClick={onUndo} disabled={busy}>
                Yes, undo
              </Button>
              <Button size="sm" onClick={() => onConfirmUndo(false)} disabled={busy}>
                Keep it
              </Button>
            </div>
          ) : (
            <Button size="sm" onClick={() => onConfirmUndo(true)} disabled={busy}>
              <Icon name="undo" size={14} />
              Undo: {mine.floor} +{mine.qty} from {mine.box}
            </Button>
          )}
        </Card>
      )}

      {board.open.length === 0 ? (
        <Card>
          <EmptyState title="Nothing to refill. You'll hear a chime when a box runs low or a picker flags a bin." />
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {board.open.map((a) => (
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
      )}

      {stock.length > 0 && <StockCard stock={stock} />}

      <RecentCard refills={board.recentRefills} cleared={board.recent.filter((a) => !stockByCode.has(a.bin))} />
    </div>
  );
}

// ↓ RecentCard, AlertRow, StockCard, levels: moved unchanged from RestockStation.tsx
```

- [x] **Step 2: `RestockStation.tsx`** — the file becomes the loader. Imports:

```tsx
import { useEffect, useRef, useState } from "react";
import { Card } from "@/components/ds";
import type { RestockBoard } from "@/lib/expo";
import { ITEM_NAME } from "@/lib/inventory-shared";
import { alertFrom, type Alert } from "../ScanInput";
import { buzz, chime, postExpo, useLatestReply, usePoll } from "../expo-client";
import { RestockView, stackFor, type BoxInfo } from "./RestockView";
```

Delete `URGENT_SECONDS`, `BoxInfo`, `stackFor`, `time` and lines 189–453 (the render and the moved components); keep `CARTON`, `STOCK_BOX`, `FLOOR_ITEMS`, the doc comment, the state, `refresh`, the polls and every handler (`refuse`, `clearBox`, `refilled`, `openBox`, `refill`, `undo`, `onScan`) unchanged. The doc comment gains: "The loader (docs/v-practice-run-part2-design.md 7.1): RestockView.tsx draws."

The signature becomes:

```tsx
export default function RestockStation({
  eventId,
  onAttention,
}: {
  eventId: string;
  /** Practice run (v/practice): true while a bin alert is open on this screen (Part 2 spec 6.3). */
  onAttention?: (waiting: boolean) => void;
}) {
```

After the two `usePoll` lines:

```tsx
  const waiting = (board?.open.length ?? 0) > 0;
  useEffect(() => {
    onAttention?.(waiting);
  }, [waiting, onAttention]);
```

After `onScan`, the end of the component:

```tsx
  if (!board) {
    return (
      <Card>
        <p className="text-14 text-ink-muted">{connError ? "Can't reach the server: retrying…" : "Loading…"}</p>
      </Card>
    );
  }

  return (
    <RestockView
      board={board}
      serverNow={now + offset}
      banner={banner}
      busy={busy}
      connError={connError}
      box={box}
      to={to}
      qty={qty}
      onQty={setQty}
      onScan={onScan}
      onRefill={(n) => void refill(n)}
      onClearBox={clearBox}
      confirmUndo={confirmUndo}
      onConfirmUndo={setConfirmUndo}
      onUndo={() => void undo()}
      onRefilled={(bin) => void refilled(bin)}
    />
  );
}
```

Remove `stock` / `stockByCode` lines only if the handlers no longer use them (`onScan` does use `stockByCode`: keep both).

- [x] **Step 3: `VolunteerApp.tsx`** — `<RestockStation key="restock" eventId={eventId} onAttention={setAttention} />`.

- [x] **Step 4: Check** — tsc; eslint on the 4 files → silent (the view block passes).

- [x] **Step 5: Diff review** — `git diff -w` on `kit/restock`: every `postExpo` body (`restock-board`, `bin-refilled`, `refill-box-info`, `refill-box`, `refill-undo`) unchanged. Note it in Progress.

---

### Task 25: Restock code and pretend data (spec 2.4, 3.1)

**Files:**
- Modify: `v/practice/practice-codes.ts`, `v/practice/scripts/data.ts`

- [x] **Step 1: `PRETEND`** — after `handoverCode`:

```ts
  /** Restock (Part 2): bin TS-M is low; it is refilled from this stock box on Rack A. */
  teeBox: "SB-000417",
```

- [x] **Step 2: The code** — insert **before** the `PRACTICE-BIN-BIB` entry (so the Restock page lists the box first; the Desk page is unchanged):

```ts
  {
    code: "PRACTICE-SB-TEE",
    stands: PRETEND.teeBox,
    kind: "Stock box",
    name: "SB-000417 · T-shirt M",
    use: "Restock: scan it, type how many, Refill.",
    pretendLabel: "stock box SB-000417",
    wrong: "TS-M",
    sheet: ["restock"],
  },
```

and `PRACTICE-BIN-BIB`'s `sheet` becomes `["desk", "restock"]`; its `use` becomes `"Picker: opens the BIB bin. Restock: closes its alert."`.

- [x] **Step 3: `data.ts`** — the expo type import gains `BinAlert`, `RefillRow`, `RestockBoard`, `StockBox`; add `import type { BoxInfo } from "../../../admin/(protected)/kit/restock/RestockView";` and at the end:

```ts
/* ------------------------------------------------- Restock (Part 2 spec 2.4) */

/** Bin TS-M: 3 left, below the refill level. */
export const TEE_FLOOR: StockBox = { code: "TS-M", kind: "tshirt", size: "M", station: null, count: 3, threshold: 10, cap: 60 };

/** SB-000417, as refill-box-info answers it. */
export const TEE_BOX: BoxInfo = {
  code: PRETEND.teeBox,
  item: "tshirt",
  size: "M",
  qtyLeft: 40,
  status: "stock",
  retail: true,
  location: "Rack A",
};

export const REFILL_QTY = 20;

/** The restock board at each moment of the run. raisedAt: 5 s before the step began, so the timer reads 0:05. */
export function restockBoard(moment: "tee" | "bib" | "done", raisedAt: string): RestockBoard {
  const refill: RefillRow = { id: "practice-refill", floor: TEE_FLOOR.code, box: PRETEND.teeBox, qty: REFILL_QTY, at: raisedAt, undone: false };
  const bib: BinAlert = { id: "practice-bib-alert", bin: PRETEND.bibBin, raisedAt, reports: 1, resolvedAt: null, system: false };
  if (moment === "tee") {
    return {
      open: [
        {
          id: "practice-tee-alert",
          bin: TEE_FLOOR.code,
          raisedAt,
          reports: 1,
          resolvedAt: null,
          system: true,
          sources: [{ code: PRETEND.teeBox, qty: TEE_BOX.qtyLeft, location: "Rack A", open: false, retail: true }],
        },
      ],
      recent: [],
      stock: [TEE_FLOOR],
      myLastRefill: null,
      recentRefills: [],
    };
  }
  const stock = [{ ...TEE_FLOOR, count: TEE_FLOOR.count + REFILL_QTY }];
  if (moment === "bib") return { open: [{ ...bib, sources: null }], recent: [], stock, myLastRefill: refill, recentRefills: [refill] };
  return { open: [], recent: [{ ...bib, resolvedAt: raisedAt }], stock, myLastRefill: refill, recentRefills: [refill] };
}
```

- [x] **Step 4: Check** — tsc; eslint on both → silent.

---

### Task 26: The Restock script; Restock joins (spec 2.4; choices H, U)

**Files:**
- Create: `v/practice/scripts/restock.tsx`
- Modify: `src/lib/practice-shared.ts`, `v/practice/scripts/index.ts`

- [x] **Step 1: `scripts/restock.tsx`**

```tsx
import { Card } from "@/components/ds";
import { alertFrom, type Alert } from "../../../admin/(protected)/kit/ScanInput";
import { RestockView, type BoxInfo } from "../../../admin/(protected)/kit/restock/RestockView";
import { PRETEND, type Pretend } from "../practice-codes";
import type { Coach, RunContext, Script } from "../script";
import { REFILL_QTY, TEE_BOX, TEE_FLOOR, restockBoard } from "./data";

/*
 * The restock practice (docs/v-practice-run-part2-design.md 2.4): four steps. Bin TS-M is low: scan SB-000417, refill
 * 20, then close a BIB folder's alert with its label. The real RestockView with a pretend board: nothing is sent.
 * There is no TS-M code: the real screen works the bin out from the box.
 */

type RestockRun = { box: BoxInfo | null; qty: string; banner: Alert | null; confirmUndo: boolean };
type Moment = "tee" | "bib" | "done";

const TEE_PRETEND: Pretend = { label: "stock box SB-000417", code: "PRACTICE-SB-TEE", wrongCode: TEE_FLOOR.code };
const BIB_PRETEND: Pretend = { label: "BIB folder BF-10201-10300", code: "PRACTICE-BIN-BIB", wrongCode: "SB-000999" };

const WHOLE_TIP: Coach = {
  head: "Whole box:",
  text: `for real it moves all ${TEE_BOX.qtyLeft}. Here, type ${REFILL_QTY} and tap Refill.`,
};
const UNDO_TIP: Coach = { head: "Undo:", text: "for real it takes your last refill back. Here, carry on." };
const CLEAR_TIP: Coach = { head: "Clear:", text: `for real it puts ${PRETEND.teeBox} down. Here, type ${REFILL_QTY} and tap Refill.` };
const BIB_DONE: Alert = { tone: "done", title: `${PRETEND.bibBin} refilled` };

/** A scan, by moment. Box first, always (spec 2.4). */
function scan(ctx: RunContext<RestockRun>, moment: Moment, raw: string) {
  const code = raw.trim().toUpperCase();
  if (moment === "tee" && !ctx.state.box) {
    if (code === PRETEND.teeBox) return ctx.next({ box: TEE_BOX, banner: null });
    if (code === TEE_FLOOR.code) {
      ctx.set({ banner: alertFrom(false, `Scan a stock box (SB-…) first: ${code} is refilled from it`) });
      return ctx.coach(`Scan a stock box (SB-…) first: ${code} is refilled from it. Box first, always: the screen works out the bin.`);
    }
    return ctx.coach(`Scan stock box ${PRETEND.teeBox}: PRACTICE-SB-TEE on the sheet.`);
  }
  if (moment === "tee") return ctx.coach(`${PRETEND.teeBox} is open: type ${REFILL_QTY} and tap Refill.`);
  if (moment === "bib") {
    if (code === PRETEND.bibBin) return ctx.next({ banner: BIB_DONE });
    if (/^SB-/.test(code)) {
      ctx.set({ banner: alertFrom(false, `Unknown stock box ${code}`) });
      return ctx.coach(`Unknown stock box ${code}. Scan the BIB folder's own label.`);
    }
    return ctx.coach("Scan the BIB folder's label: PRACTICE-BIN-BIB on the sheet.");
  }
  ctx.coach("All bins are stocked: nothing to scan.");
}

/** Step 2: only 20 moves on (choice U). */
function refill(ctx: RunContext<RestockRun>, n: number) {
  if (n === TEE_BOX.qtyLeft) return ctx.coach(WHOLE_TIP);
  if (n !== REFILL_QTY) return ctx.coach(`Here, type ${REFILL_QTY}.`);
  ctx.next({
    box: null,
    qty: "",
    banner: { tone: "done", title: `${TEE_FLOOR.code} +${REFILL_QTY} from ${PRETEND.teeBox}: now ${TEE_FLOOR.count + REFILL_QTY}` },
  });
}

/** The real restock view at a moment of the run. */
function screen(moment: Moment, pretend: Pretend | null) {
  return (ctx: RunContext<RestockRun>) => (
      <RestockView
        board={restockBoard(moment, new Date(ctx.since - 5_000).toISOString())}
        serverNow={ctx.now}
        banner={ctx.state.banner}
        busy={false}
        connError={false}
        box={ctx.state.box}
        to={null}
        qty={ctx.state.qty}
        onQty={(qty) => ctx.set({ qty })}
        onScan={(code) => scan(ctx, moment, code)}
        onRefill={(n) => refill(ctx, n)}
        onClearBox={() => ctx.coach(CLEAR_TIP)}
        confirmUndo={ctx.state.confirmUndo}
        onConfirmUndo={(confirmUndo) => ctx.set({ confirmUndo })}
        onUndo={() => {
          ctx.set({ confirmUndo: false });
          ctx.coach(UNDO_TIP);
        }}
        onRefilled={(bin) => {
          if (moment === "bib" && bin === PRETEND.bibBin) ctx.next({ banner: BIB_DONE });
        }}
        practice
        pretend={pretend}
      />
  );
}

export const RESTOCK_SCRIPT: Script<RestockRun> = {
  role: "restock",
  minutes: 3,
  offer: "Refill a T-shirt bin and a BIB folder that ran low.",
  title: "Practice: Restock",
  intro: "You'll refill a T-shirt bin and a BIB folder that ran low. About 3 minutes.",
  outline: [
    "A chime: a bin is low. Fetch the box it names",
    "Scan the box, type how many, Refill",
    "BIB folders: refill, then scan the folder's label",
  ],
  sheetLine: "Scan the codes on the Restock page of the practice sheet, as on the day. No sheet? Tap Pretend scan.",
  initial: { box: null, qty: "", banner: null, confirmUndo: false },
  steps: [
    // 1: the chime on entry (choice H)
    {
      say: () => `${TEE_FLOOR.code} is running low: fetch ${PRETEND.teeBox} from Rack A and scan it`,
      why: () => "The alert names the box to take from. Scan the box, not the bin.",
      chime: true,
      tick: true,
      render: screen("tee", TEE_PRETEND),
    },
    // 2
    {
      say: () => `Put ${REFILL_QTY} T-shirts in the ${TEE_FLOOR.code} bin, type ${REFILL_QTY}, tap Refill`,
      why: () => "The count moves from the box to the bin. Type what you put in.",
      render: screen("tee", null),
    },
    // 3
    {
      say: () => "A picker flagged BIB folder 10201–10300 empty. Refill it from the BIB store, then scan its label",
      why: () => "BIB folders have no count: the label scan closes the alert.",
      tick: true,
      render: screen("bib", BIB_PRETEND),
    },
    // 4
    {
      say: () => "All bins stocked",
      why: () => "The screen stays quiet until the next chime.",
      render: (ctx) => (
        <div className="flex flex-col gap-4">
          {screen("done", null)(ctx)}
          <Card title="When it doesn't go like this">
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-14 text-ink">
              <li>
                <span className="font-semibold">Wrong amount:</span> Undo takes your last refill back.
              </li>
              <li>
                <span className="font-semibold">Kit and SUPERHERO boxes</span> go to a desk stack: scan the box, then the
                desk&apos;s BAG-A or KID-A label.
              </li>
              <li>
                <span className="font-semibold">Still below the refill level:</span> refill it again.
              </li>
              <li>
                <span className="font-semibold">Corporate box refused:</span> refills take Retail boxes until every
                corporate order is packed.
              </li>
              <li>
                <span className="font-semibold">No box to refill from:</span> tell the supervisor.
              </li>
            </ul>
          </Card>
        </div>
      ),
    },
  ],
  finish: {
    title: "You're ready to restock",
    text: "The practice leaves your app now.",
    back: "Back to my screen",
  },
};
```

- [x] **Step 2: Join** — `PRACTICE_ROLES = ["desk", "picker", "handover", "restock"] …`; `index.ts` imports `RESTOCK_SCRIPT` from `./restock` and adds `restock: run(RESTOCK_SCRIPT),`.

- [x] **Step 3: Check** — tsc; eslint on the 3 files → silent. (`screen(…)` returns a plain render function, like Part 1's `teeScreen`, so step 4 may call it.)

---

### Task 27: Push 3 whole checks

- [x] **Step 1–4:** as Task 7 Steps 1–4.
- [x] **Step 5:** Safety sweep as Task 20 Step 5, plus `grep -n "postExpo\|fetch(" "src/app/(app)/admin/(protected)/kit/restock/RestockView.tsx"` → no hits.

---

### Task 28: Push 3 browser checks (Claude, read only, admin)

Watch the network: during the run no request carries `refill-box-info`, `refill-box`, `refill-undo` or `bin-refilled`.

1. `/v?as=restock` → menu **Practice run · 3 min** → Begin. Step 1: the chime (sound on), "1 to refill", the TS-M row ("Take from: SB-000417 · Rack A · 40 left"), the timer ticking from 0:05. **Try a wrong code** (TS-M) → the red banner and the box-first coaching; Pretend scan → step 2: the box card "SB-000417 · T-shirt M · 40 left · Retail → TS-M". Type 15 → Refill → "Here, type 20."; Whole box (40) → the tip; Clear → the tip; type 20 → Refill → step 3: "TS-M +20 from SB-000417: now 23", Undo button, the BF-10201-10300 row with **Refilled**. Undo → its question → Yes, undo → the tip. Try a wrong code (SB-000999) → "Unknown stock box SB-000999. Scan the BIB folder's own label."; Pretend scan (or Refilled) → step 4: "BF-10201-10300 refilled", "Nothing to refill…", the closing card → Finish.
2. Real-task bar: if the production board has an open bin alert, the blue "A real task is waiting" bar shows during the run; otherwise note "not seen: no open alert".
3. The real restock screen with the run closed: draws its board as before; `PRACTICE-SB-TEE` + Enter → the amber practice-code alert, no request.
4. Volunteers: Restock volunteers now "Not yet"; the sheet menu gains Restock; its page shows SB-000417 then BF-10201-10300; the Desk page still has its six codes.
5. 390 px; no console errors.

---

### Task 29: Push 3 commit and push (after the user's yes)

- [x] **Step 1–2:** as Task 9 Steps 1–2.
- [x] **Step 3:**

```bash
git add docs/v-practice-run-part2-plan.md src/lib/practice-shared.ts "src/app/(app)/v/VolunteerApp.tsx" "src/app/(app)/v/practice" \
  "src/app/(app)/admin/(protected)/kit/time.ts" "src/app/(app)/admin/(protected)/kit/expo-client.ts" \
  "src/app/(app)/admin/(protected)/kit/restock"
git commit -m "Practice run Part 2, push 3: Restock practice on the real restock view (TS-M from SB-000417, then a BIB folder); restock view split from its loader, real-task bar during the run

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

- [x] **Step 4:** Vercel deploy READY; live admin check of `/v?as=restock` from the menu (read only).
- [ ] **Step 5 (the user):** as Task 22 Step 5 with a test restock volunteer.

---

# Push 4: Inbound

### Task 30: `InboundViews.tsx`: Create and Put away without their calls (spec 7.1; choices L, M, S)

**Files:**
- Create: `kit/inbound/InboundViews.tsx`
- Modify: `kit/inbound/InboundStation.tsx`, `kit/inbound/PackingList.tsx`

- [x] **Step 1: The header and imports**

```tsx
"use client";

import { useState, type ReactNode } from "react";
import { Button, Card, Icon, SegmentedControl, StatusPill, TextField } from "@/components/ds";
import type { InvItemSetup, StockBoxDetail } from "@/lib/inventory";
import {
  CREATE_ITEMS,
  ITEM_NAME,
  SIZES,
  boxWhat,
  fmt,
  folderRange,
  retailRow,
  type CreateItem,
  type InboundAnswer,
  type InboundRowIn,
  type RetailBoard,
  type Size,
} from "@/lib/inventory-shared";
import type { Pretend } from "../../../../v/practice/practice-codes";
import ScanInput, { ResultBanner, alertFrom, type Alert } from "../ScanInput";
import { buzz } from "../sound";

/**
 * Inbound's views (docs/v-practice-run-part2-design.md 7.1): Create and Put away, and what the inbound screens share.
 * Props in, callbacks out, no request: InboundStation (the loader) passes the real calls, the practice run pretend
 * ones. The import rule in eslint.config.mjs keeps every kit API client out of this file.
 */
```

- [x] **Step 2: Move in, unchanged, with `export` added where marked:**
  - From `PackingList.tsx` lines 10–98: `type Jobs` and `type Sent` (**export** both), `splitText`, `SidePill`, `WIDE_GRID`, `MadeList`, `REPRINT_WHERE`, `madeAlert` (already exported).
  - From `InboundStation.tsx`: `type Tab` and `type Surface` (lines 26–27, **export**), `STEPS` (30–43, **export**), `READ_STEPS` (45–48, **export**), `PICK_NAME` (60–67), `int`, `plural` (70–71, **export**), `buzzFor` (74, **export**), `boxWhere` (77–81, **export**), `RETAIL_NOTE` (84), `RetailLine` (253–273), `expectedSplit` (276–287), `CreateTab` (289–458), `type Held` (462), `PlaceTab` (464–647).

- [x] **Step 3: `CreateTab` → `export function CreateView`** — props: remove `eventId`; add, after `onMade`:

```ts
  make,
  packingList,
```

and in the type:

```ts
  /** Makes the boxes: the loader's inbound-list (dry false) at the station; a practice run's pretend answer. */
  make: (rows: InboundRowIn[], station: string) => Promise<InboundAnswer & { print?: Sent }>;
  /** The Packing list mode: the loader draws PackingList (it reads the file and calls the API). */
  packingList: (onCodes: (codes: { code: string; retail: boolean }[]) => void) => ReactNode;
```

The inner `async function make()` is renamed `makeBoxes` (and `onClick={make}` → `onClick={makeBoxes}`); its request becomes:

```ts
    const res = await make([{ item, size: item === "tshirt" ? size : null, qty: l!, boxes: c!, ref: ref.trim() || null }], station);
```

(`valid` already guarantees `l` and `c`.) `<PackingList eventId={eventId} station={station} onMade={onMade} onCodes={setMade} />` becomes `{packingList(setMade)}`.

- [x] **Step 4: `PlaceTab` → `export function PlaceView`** — before it:

```ts
/** stock-lookup's answer: the box or BIB folder a label names. */
export type LookupAnswer = {
  ok: boolean;
  message?: string;
  box?: StockBoxDetail;
  folder?: { code: string; range: string; category: string | null; location: string | null };
};
```

Props: remove `eventId`; add `lookup`, `place`, `practice = false`, `pretend = null`, typed:

```ts
  /** stock-lookup. */
  lookup: (code: string) => Promise<LookupAnswer>;
  /** stock-place: put the box or folder at the location, or move it there. */
  place: (box: string, location: string) => Promise<{ ok: boolean; message?: string; result?: string }>;
  /** Practice runs: practice codes become what they stand for; the Pretend scan for the code expected now. */
  practice?: boolean;
  pretend?: Pretend | null;
```

In the body: `hold` — the `postInventory<…>({ action: "stock-lookup", eventId, code })` call becomes `await lookup(code)`. The inner `async function place(box, location)` is renamed `putAway`, its request becomes `const res = await place(box, location);`, and `onScan`'s `await place(held.code, v);` becomes `await putAway(held.code, v);`. `reprintScan`'s `postInventory({ action: "stock-lookup", eventId, code: v })` becomes `lookup(v)`. The put-away `<ScanInput key="place" …/>` gains `practice={practice} pretend={pretend}`.

- [x] **Step 5: `PackingList.tsx`** — delete the moved lines 10–98; its imports gain `import { madeAlert, splitText, type Jobs, type Sent } from "./InboundViews";`; remove imports eslint reports unused (`StatusPill`, `Icon` if no longer used).

- [x] **Step 6: `InboundStation.tsx`** — delete the moved code; imports become (keep what `CorrectTab`, `StockSummaryList` and the loader use; eslint reports the rest):

```tsx
import { useState } from "react";
import { Button, Card, EmptyState, Icon, SegmentedControl, StatusPill, TextField } from "@/components/ds";
import type { InvItemSetup, InvLocation, StockLine } from "@/lib/inventory";
import { ITEM_NAME, boxWhat, fmt, type InboundAnswer, type RetailBoard } from "@/lib/inventory-shared";
import ScanInput, { alertFrom, type Alert } from "../ScanInput";
import PrintPicker from "../print/PrintPicker";
import { postInventory, usePrintJobs, usePrintStation, type PrintJobs } from "../inventory-client";
import { usePoll } from "../expo-client";
import PackingList from "./PackingList";
import MakeKits from "./MakeKits";
import {
  CreateView,
  PlaceView,
  READ_STEPS,
  STEPS,
  SidePill,
  boxWhere,
  buzzFor,
  int,
  plural,
  type LookupAnswer,
  type Sent,
  type Surface,
  type Tab,
} from "./InboundViews";
```

(`CorrectTab` and `StockSummaryList` decide which ds components and `inventory-shared` names stay: drop what eslint reports unused, add what tsc reports missing.) The doc comment gains: "The loader (docs/v-practice-run-part2-design.md 7.1): InboundViews.tsx draws Create and Put away."

In the loader, before `if (!board)`:

```tsx
  function onMade(jobs: { id: string; ref: string }[]) {
    print.add(jobs);
    void refresh();
  }
```

The Create and Put away blocks become:

```tsx
      {!readOnly && tab === "create" && (
        <CreateView
          key="create"
          items={board.items}
          retail={board.retail}
          station={station}
          wide={admin}
          onReprint={reprint}
          onMade={onMade}
          make={(rows, at) => postInventory<InboundAnswer & { print?: Sent }>({ action: "inbound-list", eventId, rows, dry: false, station: at })}
          packingList={(onCodes) => <PackingList eventId={eventId} station={station} onMade={onMade} onCodes={onCodes} />}
        />
      )}
      {!readOnly && tab === "place" && (
        <PlaceView
          key="place"
          wide={admin}
          station={station}
          onReprint={admin ? undefined : reprint}
          onPlaced={() => void refresh()}
          lookup={(code) => postInventory<Omit<LookupAnswer, "ok" | "message">>({ action: "stock-lookup", eventId, code })}
          place={(box, location) => postInventory<{ result?: string }>({ action: "stock-place", eventId, box, location })}
        />
      )}
```

- [x] **Step 7: Check** — tsc; eslint on the 3 files → silent (the view block passes: `InboundViews.tsx` imports no API client).

---

### Task 31: `OpenBuild.tsx` (spec 7.1)

**Files:**
- Create: `kit/inbound/OpenBuild.tsx`
- Modify: `kit/inbound/MakeKits.tsx`

- [x] **Step 1: `OpenBuild.tsx`** — this block, then `OpenBuild` moved from `MakeKits.tsx` lines 220–413 with the changes below:

```tsx
"use client";

import { useState } from "react";
import { Button, Card, Icon, TextField } from "@/components/ds";
import type { InvItemSetup } from "@/lib/inventory";
import { ITEM_NAME, KIT_PARTS, fmt, type KitBuild, type KitPart } from "@/lib/inventory-shared";
import type { Pretend } from "../../../../v/practice/practice-codes";
import ScanInput from "../ScanInput";
import { int, type Jobs } from "./InboundViews";

/**
 * An open kit build (0050, choice J), moved out of MakeKits.tsx (docs/v-practice-run-part2-design.md 7.1): the four
 * counts, the box being taken from, Undo last, Cancel, and the kit boxes once all are in. Every call goes through act:
 * MakeKits passes the API, the practice run its own.
 */

/** A kit build call's answer. */
export type KitAnswer = { build?: KitBuild | null; codes?: string[]; print?: { ok: boolean; message?: string; jobs: Jobs } };
/** One kit build call. */
export type Act = (body: Record<string, unknown>, changed?: boolean) => Promise<(KitAnswer & { ok: boolean; message?: string }) | null>;
```

Changes in the moved `OpenBuild`: `function OpenBuild` → `export function OpenBuild`; `onFinished: (res: Answer & …)` → `(res: KitAnswer & { message?: string })`; props gain `practice = false, pretend = null` with the same two prop types and doc comment as `PlaceView`'s; the `ScanInput label="Scan a Retail box (SB-…)"` gains `practice={practice} pretend={pretend}`.

- [x] **Step 2: `MakeKits.tsx`** — delete `type Answer`, `type Act` and `OpenBuild`; imports: `import { MadeList, REPRINT_WHERE, WIDE_GRID } from "./InboundViews";` (was `./PackingList`) and `import { OpenBuild, type Act, type KitAnswer } from "./OpenBuild";`; in `act`'s return type `Answer` → `KitAnswer`. Remove `KIT_PARTS`, `KitPart`, `ITEM_NAME`, `TextField`… only where eslint reports them unused.

- [x] **Step 3: Check** — tsc; eslint on both → silent.

- [x] **Step 4: Diff review** — `git diff -w` on `kit/inbound`: every `postInventory` body (`inbound-board`, `print-send`, `inbound-list` both modes, `stock-lookup`, `stock-place`, `kit-build`, `kit-build-*`) keeps its keys and values; `buzzFor` and banners fire where they did. Note it in Progress.

---

### Task 32: Inbound codes and pretend data (spec 2.5, 3.1)

**Files:**
- Modify: `v/practice/practice-codes.ts`, `v/practice/scripts/data.ts`

- [x] **Step 1: `PRETEND`** — after `teeBox`:

```ts
  /** Inbound (Part 2): the first new box, Rack A's location, the Retail bottle box for kit build MK-0007. */
  newBox: "SB-000901",
  rack: "LOC-0007",
  bottleBox: "SB-000318",
```

- [x] **Step 2: The codes** — at the end of `PRACTICE_CODES`:

```ts
  {
    code: "PRACTICE-SB-NEW",
    stands: PRETEND.newBox,
    kind: "Stock box",
    name: "SB-000901 · T-shirt M",
    use: "Inbound: the new box, to put away.",
    pretendLabel: "new box SB-000901",
    wrong: "PRACTICE-LOC-A",
    sheet: ["inbound"],
  },
  {
    code: "PRACTICE-LOC-A",
    stands: PRETEND.rack,
    kind: "Location",
    name: "Rack A",
    use: "Inbound: scan it after the box.",
    pretendLabel: "Rack A",
    wrong: "LOC-9999",
    sheet: ["inbound"],
  },
  {
    code: "PRACTICE-SB-BOTTLE",
    stands: PRETEND.bottleBox,
    kind: "Stock box",
    name: "SB-000318 · Bottle",
    use: "Inbound: the Retail box for the kit build.",
    pretendLabel: "Retail box SB-000318",
    wrong: "SB-000903",
    sheet: ["inbound"],
  },
```

- [x] **Step 3: `data.ts`** — add `import type { InvItemSetup, StockBoxDetail } from "@/lib/inventory";` and `import type { InboundAnswer, KitBuild, RetailBoard, RetailRow } from "@/lib/inventory-shared";`, then at the end:

```ts
/* ------------------------------------------------- Inbound (Part 2 spec 2.5) */

const setup = (item: InvItemSetup["item"], name: string, lotSizes: number[]): InvItemSetup => ({
  item,
  name,
  lotSizes,
  weigh: false,
  unitG: null,
  tolerancePct: 2,
  code: null,
});

export const INBOUND_ITEMS: InvItemSetup[] = [
  setup("tshirt", "T-shirt", [50, 100]),
  setup("superhero", "SUPERHERO BIB", [100]),
  setup("bag", "Bag", [100]),
  setup("bottle", "Bottle", [100, 200]),
  setup("napkin", "Napkin", [100]),
  setup("clip", "Bib clip set", [100]),
  setup("kit", "Kit", [10, 20]),
];

const retailRowOf = (r: Pick<RetailRow, "item" | "size" | "need" | "have">): RetailRow => ({
  runners: r.need,
  retailBoxes: 0,
  retailLeft: r.have,
  corporateBoxes: 0,
  corporateLeft: 0,
  waitingBoxes: 0,
  ...r,
});

/** Retail T-shirt M: 100 of 180, so of 3 new boxes of 50, two go to Retail and one to Corporate. */
export const INBOUND_RETAIL: RetailBoard = {
  sparePct: 5,
  noSize: 0,
  rows: [
    retailRowOf({ item: "tshirt", size: "M", need: 180, have: 100 }),
    retailRowOf({ item: "bottle", size: null, need: 400, have: 200 }),
    retailRowOf({ item: "kit", size: null, need: 400, have: 120 }),
  ],
  openBuilds: [],
};

/** Step 1's make: kit_inbound_list's answer, its labels "sent" to P1 (nothing is sent). */
export const MADE_ANSWER: InboundAnswer & { print: { ok: boolean; jobs: { id: string; ref: string }[] } } = {
  ok: true,
  message: "3 boxes of 50 × T-shirt M made · 2 Retail, 1 Corporate",
  retail: 2,
  corporate: 1,
  codes: [
    { code: PRETEND.newBox, retail: true },
    { code: "SB-000902", retail: true },
    { code: "SB-000903", retail: false },
  ],
  print: { ok: true, jobs: [] },
};

/** Step 4: stock-lookup's answer for the new box. */
export const NEW_BOX: StockBoxDetail = {
  code: PRETEND.newBox,
  item: "tshirt",
  size: "M",
  qtyIn: 50,
  qtyLeft: 50,
  status: "stock",
  retail: true,
  supplierRef: null,
  buildCode: null,
  opened: false,
  location: null,
  locationCode: null,
};

export const KIT_QTY = 40;
/** MK-0007: bags, napkins and bib clip sets in; 40 bottles to go. */
export const BUILD: KitBuild = {
  id: "practice-build",
  code: "MK-0007",
  qty: KIT_QTY,
  counts: { bag: KIT_QTY, bottle: 0, napkin: KIT_QTY, clip: KIT_QTY },
  source: null,
  lines: [
    { stock: "SB-000212", item: "clip", qty: KIT_QTY },
    { stock: "SB-000207", item: "napkin", qty: KIT_QTY },
    { stock: "SB-000203", item: "bag", qty: KIT_QTY },
  ],
};
/** Step 9: 4 kit boxes of 10. */
export const KIT_BOXES = ["SB-000921", "SB-000922", "SB-000923", "SB-000924"];
```

(If `StockBoxDetail` has a field not listed here, tsc says so: add it with a "not put away, unopened" value.)

- [x] **Step 4: Check** — tsc; eslint on both → silent.

---

### Task 33: The label on screen, the Inbound script; Inbound joins (spec 2.5; choices R, S, T)

**Files:**
- Create: `v/practice/scripts/PracticeLabel.tsx`, `v/practice/scripts/inbound.tsx`
- Modify: `src/lib/practice-shared.ts`, `v/practice/scripts/index.ts`

- [x] **Step 1: `scripts/PracticeLabel.tsx`**

```tsx
"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import A6Label from "../../../admin/(protected)/labels/A6Label";

/**
 * Inbound step 2: a stock box label as the print station prints it (the real A6Label), drawn at 70 % on the phone.
 * Its QR carries the practice code, not the box code, so the screen can't be scanned at a real station (choice R).
 */
export default function PracticeLabel({
  code,
  title,
  subtitle,
  lines,
  qrText,
}: {
  code: string;
  title: string;
  subtitle: string;
  lines: string[];
  qrText: string;
}) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(qrText, { margin: 1, width: 480 })
      .then((url) => {
        if (live) setQr(url);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [qrText]);
  return (
    <div className="h-[403px] w-[269px] overflow-hidden rounded-8 border border-line bg-white">
      <div className="origin-top-left scale-[0.7]">
        {qr ? <A6Label label={{ code, title, subtitle, lines, qr }} /> : <div className="h-[6in] w-[4in]" />}
      </div>
    </div>
  );
}
```

- [x] **Step 2: `scripts/inbound.tsx`**

```tsx
import { Button, Card, SegmentedControl } from "@/components/ds";
import { ResultBanner, type Alert } from "../../../admin/(protected)/kit/ScanInput";
import {
  CreateView,
  MadeList,
  PlaceView,
  STEPS,
  type LookupAnswer,
  type Tab,
} from "../../../admin/(protected)/kit/inbound/InboundViews";
import { OpenBuild, type Act } from "../../../admin/(protected)/kit/inbound/OpenBuild";
import type { InboundRowIn, KitBuild } from "@/lib/inventory-shared";
import { PRETEND, type Pretend } from "../practice-codes";
import type { Coach, RunContext, Script } from "../script";
import { BUILD, INBOUND_ITEMS, INBOUND_RETAIL, KIT_BOXES, KIT_QTY, MADE_ANSWER, NEW_BOX } from "./data";
import PracticeLabel from "./PracticeLabel";

/*
 * The inbound practice (docs/v-practice-run-part2-design.md 2.5): ten steps. Create 3 boxes of 50 T-shirts M (their
 * label drawn on screen), put SB-000901 away on Rack A, then finish kit build MK-0007 with 40 bottles from Retail box
 * SB-000318. The real views (InboundViews.tsx, OpenBuild.tsx) with pretend answers: nothing is sent, nothing prints.
 * No print-station picker: choosing one would change this phone's saved station.
 */

type InboundRun = { build: KitBuild; banner: Alert | null };

const STATION = "P1";
const CORPORATE_BOX = "SB-000903";
const IGNORE = () => undefined;

const NEW_PRETEND: Pretend = { label: "new box SB-000901", code: "PRACTICE-SB-NEW", wrongCode: "PRACTICE-LOC-A" };
const RACK_PRETEND: Pretend = { label: "Rack A", code: "PRACTICE-LOC-A", wrongCode: "LOC-9999" };
const BOTTLE_PRETEND: Pretend = { label: "Retail box SB-000318", code: "PRACTICE-SB-BOTTLE", wrongCode: CORPORATE_BOX };

const CREATE_TIP: Coach = { head: "Here:", text: "T-shirt, M, 50 a box, 3 boxes." };
const MADE_TIP: Coach = { head: "Made:", text: "the boxes are made. Stick the labels on, then go on." };
const REPRINT_TIP: Coach = { head: "Reprint:", text: "for real it prints the label again. Here, nothing prints." };
const UNDO_TIP: Coach = { head: "Undo last:", text: "for real it puts the last lot back. Here, carry on." };
const CANCEL_TIP: Coach = { head: "Cancel build:", text: "for real everything taken goes back. Here, carry on." };

/** The tabs, as on /v (STEPS.volunteer). shown is on; wanted (if any) is the one the step asks for, ringed. */
function InboundTabs({
  shown,
  wanted,
  other,
  onWanted,
  onOther,
}: {
  shown: Tab;
  wanted: Tab | null;
  other: string;
  onWanted: () => void;
  onOther: (text: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <SegmentedControl
        size="md"
        ariaLabel="Inbound"
        className={wanted ? "rounded-8 ring-2 ring-[#F79009] ring-offset-2" : ""}
        value={shown}
        options={STEPS.volunteer}
        onChange={(t) => {
          if (t === wanted) onWanted();
          else if (t !== shown) onOther(other);
        }}
      />
      <span className="text-12 text-ink-tertiary">Prints on {STATION}</span>
    </div>
  );
}

/** Steps 1–3: Create. One structure, so CreateView keeps its choices and its made list from step to step. */
function createScreen(step: 1 | 2 | 3) {
  return (ctx: RunContext<InboundRun>) => (
      <div className="flex flex-col gap-4">
        <InboundTabs
          shown="create"
          wanted={step === 3 ? "place" : null}
          other={step === 3 ? "Here, open Put away." : "Here, stay on Create."}
          onWanted={() => ctx.next()}
          onOther={(text) => ctx.coach(text)}
        />
        <CreateView
          items={INBOUND_ITEMS}
          retail={INBOUND_RETAIL}
          station={STATION}
          wide={false}
          onReprint={async () => {
            ctx.coach(REPRINT_TIP);
            return { tone: "note", title: "Practice: nothing printed" };
          }}
          onMade={() => {
            if (step === 1) ctx.next();
          }}
          make={async (rows: InboundRowIn[]) => {
            if (step !== 1) {
              ctx.coach(MADE_TIP);
              return { ok: false, message: "Practice: the boxes are already made." };
            }
            const r = rows[0];
            if (r?.item === "tshirt" && r.size === "M" && Number(r.qty) === 50 && Number(r.boxes) === 3) return MADE_ANSWER;
            ctx.coach(CREATE_TIP);
            return { ok: false, message: "Practice: pick T-shirt, M, 50 a box and 3 boxes." };
          }}
          packingList={() => (
            <p className="text-14 text-ink-secondary">The packing list isn&apos;t part of the practice. Switch back to Type.</p>
          )}
        />
        {step === 2 && (
          <Card title={`Label for ${PRETEND.newBox}`}>
            <div className="flex flex-col items-center gap-3">
              <PracticeLabel code={PRETEND.newBox} title="50 × T-shirt M" subtitle="RETAIL" lines={["Stock box"]} qrText={NEW_PRETEND.code} />
              <p className="text-14 text-ink-tertiary">In the real app this prints on {STATION}.</p>
              <Button variant="dark" className="h-12! w-full" onClick={() => ctx.next()}>
                Labels are on: next
              </Button>
            </div>
          </Card>
        )}
      </div>
  );
}

/** Put away's lookup (step 4). */
function lookup(ctx: RunContext<InboundRun>, step: number, code: string): LookupAnswer {
  if (code === PRETEND.newBox) {
    if (step === 4) ctx.next();
    return { ok: true, box: NEW_BOX };
  }
  ctx.coach(`Scan ${PRETEND.newBox}, the box you just made: PRACTICE-SB-NEW on the sheet.`);
  return { ok: false, message: `Practice: scan ${PRETEND.newBox}, the box you just made.` };
}

/** Put away's place (step 5). An unknown location keeps the box in hand, as on the real screen. */
function place(ctx: RunContext<InboundRun>, step: number, box: string, location: string) {
  if (location === PRETEND.rack) {
    if (step === 5) ctx.next();
    return { ok: true, message: `${box} put away at Rack A`, result: "placed" };
  }
  const text = `Unknown location ${location}. Scan the label on the rack.`;
  ctx.coach(text);
  return { ok: false, message: text };
}

/** Steps 4–6: Put away. */
function placeScreen(step: 4 | 5 | 6) {
  return (ctx: RunContext<InboundRun>) => (
      <div className="flex flex-col gap-4">
        <InboundTabs
          shown="place"
          wanted={step === 6 ? "kits" : null}
          other={step === 6 ? "Here, open Make kits." : "Here, stay on Put away."}
          onWanted={() => ctx.next()}
          onOther={(text) => ctx.coach(text)}
        />
        <PlaceView
          wide={false}
          station={STATION}
          onPlaced={IGNORE}
          lookup={async (code) => lookup(ctx, step, code)}
          place={async (box, location) => place(ctx, step, box, location)}
          practice
          pretend={step === 4 ? NEW_PRETEND : step === 5 ? RACK_PRETEND : null}
        />
      </div>
  );
}

/** Make kits' calls (choice T). Each moves the run on only on its own step. */
function kitAct(ctx: RunContext<InboundRun>, step: number): Act {
  return async (body) => {
    const { build } = ctx.state;
    switch (body.action) {
      case "kit-build-source": {
        const box = String(body.box ?? "").trim().toUpperCase();
        if (box === PRETEND.bottleBox) {
          const next: KitBuild = { ...build, source: { code: box, item: "bottle", qtyLeft: 200 } };
          if (step === 7) ctx.next({ build: next, banner: { tone: "done", title: `Taking from ${box}` } });
          return { ok: true, build: step === 7 ? next : build };
        }
        if (box === CORPORATE_BOX) {
          const text = `${box} is Corporate stock: kits are made from Retail boxes only`;
          ctx.set({ banner: { tone: "error", title: text } });
          ctx.coach(`${text}. Look for RETAIL on the label.`);
          return { ok: false, message: text };
        }
        ctx.coach(`Scan Retail box ${PRETEND.bottleBox}: PRACTICE-SB-BOTTLE on the sheet.`);
        return { ok: false, message: `Unknown stock box ${box}` };
      }
      case "kit-build-add": {
        const src = build.source;
        if (step !== 8 || !src || Number(body.qty) !== KIT_QTY) {
          ctx.coach(`Here, take ${KIT_QTY}: tap Take ${KIT_QTY}.`);
          return null;
        }
        const next: KitBuild = {
          ...build,
          counts: { ...build.counts, bottle: KIT_QTY },
          source: { ...src, qtyLeft: src.qtyLeft - KIT_QTY },
          lines: [{ stock: src.code, item: "bottle", qty: KIT_QTY }, ...build.lines],
        };
        ctx.next({ build: next, banner: { tone: "done", title: `+${KIT_QTY} × Bottle from ${src.code}` } });
        return { ok: true, build: next };
      }
      case "kit-build-finish": {
        if (step !== 9 || Number(body.lot) !== 10) {
          ctx.coach("Here, pick 10 kits a box.");
          return null;
        }
        ctx.next({ banner: { tone: "done", title: `${build.code}: 4 kit boxes made · labels on ${STATION}` } });
        return { ok: true, build: null, codes: KIT_BOXES, print: { ok: true, jobs: [] } };
      }
      case "kit-build-undo":
        ctx.coach(UNDO_TIP);
        return null;
      case "kit-build-cancel":
        ctx.coach(CANCEL_TIP);
        return null;
      default:
        return null;
    }
  };
}

/** Steps 7–9: the open build. One structure, so OpenBuild keeps its typed numbers. */
function kitsScreen(step: 7 | 8 | 9) {
  return (ctx: RunContext<InboundRun>) => (
      <div className="flex flex-col gap-4">
        <InboundTabs shown="kits" wanted={null} other="Here, stay on Make kits." onWanted={IGNORE} onOther={(text) => ctx.coach(text)} />
        <OpenBuild
          build={ctx.state.build}
          items={INBOUND_ITEMS}
          station={STATION}
          busy={false}
          act={kitAct(ctx, step)}
          onFinished={IGNORE}
          practice
          pretend={step === 7 ? BOTTLE_PRETEND : null}
        />
        <ResultBanner banner={ctx.state.banner} />
      </div>
  );
}

export const INBOUND_SCRIPT: Script<InboundRun> = {
  role: "inbound",
  minutes: 5,
  offer: "Make stock boxes for a carton, put one away and finish a kit build.",
  title: "Practice: Inbound",
  intro: "You'll make stock boxes for a new carton, put one away and finish a kit build. About 5 minutes.",
  outline: ["Create: the boxes and their labels", "Put away: the box, then the rack", "Make kits: from Retail boxes only"],
  sheetLine: "Scan the codes on the Inbound page of the practice sheet, as on the day. No sheet? Tap Pretend scan.",
  initial: { build: BUILD, banner: null },
  steps: [
    // 1
    {
      say: () => "The carton holds 3 boxes of 50 T-shirts M: pick T-shirt, M, 50, 3 boxes, then Make",
      why: () => "New boxes go to Retail until the expo has enough. The screen says which.",
      render: createScreen(1),
    },
    // 2
    {
      say: () => `The labels print on ${STATION}: stick each one on its box`,
      why: () => "The label says RETAIL or CORPORATE: shelve the box by it.",
      render: createScreen(2),
    },
    // 3
    {
      say: () => "Now put a box away: open Put away",
      why: () => "A box isn't in stock until it's on a rack.",
      render: createScreen(3),
    },
    // 4
    {
      say: () => "Scan the label of the box you just made",
      why: () => "First the box…",
      render: placeScreen(4),
    },
    // 5
    {
      say: () => "Put it on Rack A and scan the rack's label",
      why: () => "…then where it goes. The same two scans move a box later.",
      render: placeScreen(5),
    },
    // 6
    {
      say: () => "Open Make kits",
      why: () => "Kits are built from Retail boxes that are put away.",
      render: placeScreen(6),
    },
    // 7
    {
      say: () => `${BUILD.code} is waiting for bottles: fetch Retail box ${PRETEND.bottleBox} and scan it`,
      why: () => "Bags, napkins and bib clip sets are in. Only Retail boxes count.",
      render: kitsScreen(7),
    },
    // 8
    {
      say: () => `Count out ${KIT_QTY} bottles into the kits, then tap Take ${KIT_QTY}`,
      why: () => "The build counts what you take from the box.",
      render: kitsScreen(8),
    },
    // 9
    {
      say: () => "All in: pick the kit box size 10, then Make 4 kit boxes",
      why: () => "Each kit box gets a label, like the stock boxes.",
      render: kitsScreen(9),
    },
    // 10
    {
      say: () => "Done",
      why: () => "That's inbound: boxes, racks and kits.",
      render: (ctx) => (
        <div className="flex flex-col gap-4">
          <ResultBanner banner={ctx.state.banner} />
          <MadeList codes={KIT_BOXES.map((code) => ({ code, retail: true }))} />
          <Card title="When it doesn't go like this">
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-14 text-ink">
              <li>
                <span className="font-semibold">A supplier packing list:</span> Create → Packing list.
              </li>
              <li>
                <span className="font-semibold">A label didn&apos;t print:</span> Put away → Reprint a label, and check
                the {STATION} laptop.
              </li>
              <li>
                <span className="font-semibold">Weighed items:</span> the scale checks your count.
              </li>
              <li>
                <span className="font-semibold">A mistake in a build:</span> Undo last, or Cancel build.
              </li>
              <li>
                <span className="font-semibold">&quot;Isn&apos;t put away yet&quot;:</span> put it away first.
              </li>
            </ul>
          </Card>
        </div>
      ),
    },
  ],
  finish: {
    title: "You're ready for inbound",
    text: "The practice leaves your app now.",
    back: "Back to my screen",
  },
};
```

- [x] **Step 3: Join** — `PRACTICE_ROLES = ["desk", "picker", "handover", "restock", "inbound"] …`; `index.ts` imports `INBOUND_SCRIPT` from `./inbound` and adds `inbound: run(INBOUND_SCRIPT),`. The header comment of `practice-shared.ts` keeps "Print and the TV screen never get one."

- [x] **Step 4: Check** — tsc; eslint on the 4 files → silent.

---

### Task 34: Push 4 whole checks

- [x] **Step 1–4:** as Task 7 Steps 1–4.
- [x] **Step 5:** Safety sweep as Task 20 Step 5, plus `grep -n "postInventory\|fetch(" "src/app/(app)/admin/(protected)/kit/inbound/InboundViews.tsx" "src/app/(app)/admin/(protected)/kit/inbound/OpenBuild.tsx"` → no hits, and `grep -rn "print-send\|usePrintStation" "src/app/(app)/v/practice"` → no hits.

---

### Task 35: Push 4 browser checks (Claude, read only, admin)

Watch the network: during the run no request to `/api/admin/kit/inventory` (or wherever `postInventory` posts) carries `inbound-list`, `stock-lookup`, `stock-place`, `print-send` or `kit-build-*`. The station underneath may poll `inbound-board` and load `kit-build`: expected.

1. `/v?as=inbound` → menu **Practice run · 5 min** → Begin. Step 1: the tabs (Create on), "Prints on P1"; the Retail line "Retail T-shirt M: 100 of 180 needed. New boxes go to Retail until 80 more are in." after picking M; 50 / 100 buttons; "Expected: 2 Retail, 1 Corporate". Pick 100 → Make → the tip and a red banner; pick 50, 3 → Make → step 2: the done banner, Made: 3 boxes (2 Retail, 1 Corporate), the label drawn (title, RETAIL, QR, SB-000901). Tap Make kits now → "Here, stay on Create." **Labels are on: next** → step 3: Put away ringed → tap it → step 4. Try a wrong code (Rack A first) → the view's "Scan the box first, then the location"; Pretend scan → "SB-000901 · 50 × T-shirt M · not put away", "Now scan the location." → step 5. Try a wrong code (LOC-9999) → "Unknown location LOC-9999…", box still in hand; Pretend scan → "SB-000901 put away at Rack A" in Done here → step 6 → tap Make kits → step 7: MK-0007, Bottle 0 of 40. Try a wrong code (SB-000903) → the Corporate coaching; Pretend scan → "Taking from SB-000318 · Bottle · 200 left" → step 8: type 30 → Add → the tip; Take 40 → step 9: Bottle 40 of 40 ✓, kit box size 10 / 20; Undo last and Cancel build → tips; 20 → Make 2 → the tip; 10 → Make 4 kit boxes → step 10 → Finish ("Practice run · 5 min" in the offer too, if checked as a volunteer later).
2. The real Inbound screen (run closed) and the Inventory page's Inbound tab: draw as before; on Put away, `PRACTICE-SB-NEW` + Enter → the amber alert, no request. Create's Type form and Packing list toggle draw; nothing is made.
3. Volunteers: Inbound volunteers "Not yet"; sheet menu: All pages (4) … Inbound; the Inbound page has 3 codes. Print/TV still "Not needed".
4. 390 px: the Inbound run including the label card (269 px wide); no sideways scroll. No console errors.

---

### Task 36: Push 4 commit and push (after the user's yes)

- [x] **Step 1–2:** as Task 9 Steps 1–2.
- [x] **Step 3:**

```bash
git add docs/v-practice-run-part2-plan.md src/lib/practice-shared.ts "src/app/(app)/v/practice" \
  "src/app/(app)/admin/(protected)/kit/inbound"
git commit -m "Practice run Part 2, push 4: Inbound practice on the real Create, Put away and kit build views (label drawn on screen, nothing prints); inbound views split from their loaders

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

- [x] **Step 4:** Vercel deploy READY; live admin check of `/v?as=inbound` from the menu (read only).
- [ ] **Step 5 (the user):** as Task 22 Step 5 with a test inbound volunteer. Real handover, refill and inbound work are tried at the rehearsal (spec 12.4).

---

## Spec coverage

| Spec | Task |
|---|---|
| 1 why, scope; Print gets no practice | all; 10 (`NO_PRACTICE`), 12 |
| 2.1 what stays (offer, Not now, menu, gone once finished, role change, admin preview, frame) per role | 11 (map, `minutes`/`offer`), 19, 26, 33 |
| 2.2 picker alarm: new step 2, the ring, notification words, link, coaching, fallback, Accept closes it, admin preview | 2, 3, 5, 6 (choices C, D, E, G, V) |
| 2.3 Handover script, coaching, photo kept local, no bar | 15–18 (choices N, O, P, Q) |
| 2.4 Restock script, no TS-M code, in-app chime only | 24–26 (choices H, U) |
| 2.5 Inbound script, no print picker, label on screen, packing list/Correct not practised | 30–33 (choices R, S, T) |
| 3.1 six codes, BIN-BIB reused, `PRETEND`, plain wrong codes | 17, 25, 32 |
| 3.2 real screens still refuse them | unchanged (`ScanInput`); checked in 21.2, 28.3, 35.2 |
| 3.3 sheet `?role=`, a page per role, menu, Print never on it, access | 10, 12, 13 (choices B, J, K) |
| 4 Volunteers: Practised for every role, "Practice coming", "Not needed", pill and chip count every practised role, Practise again | 12 (chip and Practise again unchanged: they read `hasPracticeScript`) |
| 5 no migration | Ground rules |
| 6.1 ring endpoint | 2, 3 |
| 6.2 `PRACTICE_ROLES` grows per push | 19, 26, 33 |
| 6.3 Restock `onAttention` and the bar | 24 |
| 7.1 loaders and views, `ReceiverCheck` api, `handover-api.ts`, `elapsed`, `push-listen` | 1, 15, 16, 23, 24, 30, 31 (choices F, L, M) |
| 7.2 new practice files | 5, 11, 18, 26, 33 |
| 7.3 `Script.role`, `wide`, `RunContext.preview`, the map, `NO_PRACTICE`, Volunteers and sheet changes | 4, 10, 11, 12, 13 (choice I) |
| 7.4 safety: the two lint blocks, the run's requests, no WhatsApp/photo/print | 14, safety sweeps 7/20/27/34 |
| 8 confirmed | all |
| 9 the four pushes | the four parts of this plan |
| 10 decided here: 1 → 14, 16, 24, 30, 31; 2 → 1, 23; 3 → 5; 4 → 5; 5 → 2; 6 → 2; 7 → 5; 8 → 18, 26, 33; 9 → 12, 13; 10 → 15; 11 → 6 | |
| 11 what stays the same | diff reviews 16.7, 24.5, 31.4 |
| 12 checks | 7–9, 20–22, 27–29, 34–36 |

## Progress

| Date | Done |
|---|---|
| 11 Dec | Plan written (spec approved 11 Dec with its 11 "Decided here" items) |
| 11 Dec | Plan approved by the user (choices A–V) |
| 11 Dec | Tasks 1–6 done: `push-listen.ts` (closeNotifications, onPush moved unchanged; push-client re-exports them with `PushScope`), `practiceRing` + `kind: "practice"`, `POST /api/v/practice/ring`, `RunContext.preview`, `AlarmWait`, picker step 2 (eight steps; Accept closes the `practice-ring` notification). tsc and eslint clean after each; no react-hooks flags |
| 11 Dec | Task 7 Steps 1, 2, 4, 5: tsc clean, eslint clean on every changed and new file, line endings `[]` (also both docs), safety sweep: two `fetch` (`/api/v/practice` in PracticeRunner, `/api/v/practice/ring` in AlarmWait), no kit client or `push-client` imports in `v/practice` |
| 11 Dec | Task 7 Step 3: `next build --webpack` succeeds; `/api/v/practice/ring` in the route table as ƒ |
| 11 Dec | Task 8 (Claude in Chrome, admin, `localhost:3000`, fetch wrapper): 1 `/v?as=picker` → menu **Practice run · 3 min** → Begin → Start → "Step 2 of 8", the phone card with its three lines; about 10 s later step 3, the offer rings, coaching "**Admin preview:** the task rings in the app only." (bold head); no request to `/api/v/practice*`; Accept → step 4, then Pretend scans, Pause, Finish practice → "Admin preview: not saved."; 2 Leave (✕) on step 2, 13 s later no dialog, no practice request; 3 the route as an admin → 200, `{ok:true, push:false}`, `Cache-Control: no-store`; 4 the real station under the run kept polling (`picker-state`), no console errors, no server errors; 5 390 px (same-origin iframe): step 2 card, scrollWidth 386 = clientWidth, no sideways scroll |
| 11 Dec | Not read only in Task 8: Claude's first Start click (matched by text, outside the dialog) hit the **real** picker station's Start, sending `set-active` (active: true) for the admin's account on production. Claude clicked the real Pause straight after (`set-active` false); a reload showed "You're paused", as before. Later clicks stayed inside the practice dialog |
| 11 Dec | Task 9 Steps 1–3: the user said yes; `git fetch`: main had not moved; committed and pushed 20cf6ef (with the spec and this plan) |
| 11 Dec | Task 9 Step 4: the Vercel production deploy of 20cf6ef is READY on www.tgcg.run. Live, as an admin (read only, clicks inside the practice dialog only): `/v?as=picker` → **Practice run · 3 min** → Begin → Start → "Step 2 of 8" and the phone card; about 11 s later "Step 3 of 8" with "Admin preview: the task rings in the app only."; no request to `/api/v/practice*`; Leave (✕) → the station still "You're paused"; no console errors. Next: Task 9 Step 5 (the user, a real phone) |
| 13 Dec | Push 2 started on the user's yes. Tasks 10–14 done: `NO_PRACTICE`, `ScriptRole`, `SHEET_PAGES`, `shippedSheetPages`; `sheet` on every code and `codesFor`; `Script` gains `wide`, `minutes`, `offer` and steps `chime`; one `SCRIPTS` map and one runner block in VolunteerApp (it passes `sirenAfterS` for every role: 0061 had added it to the picker block only, and only ring steps read it); PracticeOffer takes `minutes` and `offer`; Volunteers: "Not needed" / "Practice coming", the pill "N of M volunteers", the **Practice sheet ▾** Popover; the sheet page per role. Task 14: the view lint block; the deliberate break gave exactly 3 `no-restricted-imports` errors, then the file was deleted |
| 13 Dec | Tasks 15–16: `ReceiverCheck` takes `api`, `codeHint`, `pretendPhoto`; `handover-api.ts` holds the real calls; `HandoverViews.tsx` (`HandoverList`, `HandoverOrderCard`, `partProgress`, `PartAsk`, the moved helpers); `HandoverStation` is the loader. `HandoverStation.tsx` and `ReceiverCheck.tsx` were CRLF: written back LF (so is this plan). Change from the plan: since 3aa7ad3 (scan sounds) the station's `scanOut` returns a `ScanVerdict`, so `HandoverOrderCard.onScan` returns `ScanVerdict` or a promise of one (type from `../sound`, allowed in view files) and the beep / low tone stay. Diff review (Step 7): the views' markup is the old station's markup with each call swapped for a callback; every `postKit` body (`handover-orders`, `handover-order`, `short`, `handover`, `handover-send-code`, `handover-verify-code`, `handover-admin-code`) and the photo `FormData` (`eventId`, `photo`) keep the same keys and values |
| 13 Dec | Tasks 17–19: Handover codes (`PRACTICE-KB-1`, `PRACTICE-KB-2`, page `handover`), Acme / Northwind / Ravi / Meena data, the pretend receiver check, the Handover script (eight steps); its `scanBox` returns true / false (beep / low tone), as the push 1 scripts do. `PRACTICE_ROLES` gains handover (0059's check already allows the role: no migration) |
| 13 Dec | Task 20: tsc clean; eslint clean on every changed and new file; line endings `[]`; `next build --webpack` succeeds, `/admin/assets/practice-sheet` ƒ; sweep: only push 1's `fetch` calls in `v/practice` (finish, ring); no kit client, `postKit` or `handover/handover-api` in `v/practice`; no `postKit` or `fetch(` in `HandoverViews.tsx` or `ReceiverCheck.tsx` |
| 13 Dec | Task 21 (Claude in Chrome, admin, `localhost:3000`, fetch wrapper, clicks inside the practice dialog only): 1 `/v?as=handover` → **Practice run · 3 min** → intro → Begin; step 1 Acme pulses, "In progress: 2 of 3 items ready", "2 boxes in Z-03"; Northwind → tip; Acme → step 2 (BIB 60, Bag 60, T-shirt XL 20 to come); wrong code → "KB-000777 isn't waiting…" banner and coaching; Pretend scan → step 3; wrong → "KB-000901 already scanned. Scan the other box."; Pretend scan → 2 of 2, All boxes scanned; Report short and All orders → tips; Meena → Send code → "Ravi is the one at the desk: pick Ravi."; Ravi → Send code → step 5 with the WhatsApp bubble; Try a wrong code → 4 tries left; 111111 → 3 tries left; admin code → tip; 482913 → step 6; Pretend photo → grey placeholder, step 7; Sign off → the orange part confirm; Cancel → tip; Hand over these 2 → step 8 → Finish → "Admin preview: not saved." Requests during the run: only the real station's reads (`handover-orders`, `special-list`), `/api/v/me` and `/api/v/battery`; no `handover-*` write, no `short`, no photo upload. 2 production has no corporate order, so the real station shows "No corporate order yet." and has no scan field (the practice-code refusal is ScanInput's, checked in push 1). 3 desk and picker: menu "3 min", both runs start; desk column 1024 px (max-w-5xl), picker max-w-lg. 4 Volunteers: pill "Practised: 0 of 1 volunteer" (one picker on production, so "Practice coming" / "Not needed" not seen on data); **Practice sheet ▾** → All pages (2), Desk and Picker, Handover; the Handover page: 2 QR codes and its how-to; `?role=desk` 1 page (6 codes); none, `bogus`, `restock` → both pages (8 codes). 5 390 px (iframe): no step of the Handover run scrolls sideways; What to count's table scrolls inside its own box, as at the real desk. 6 no console errors |
| 13 Dec | Task 22 Steps 1–4: the user said yes; `git fetch`: main had not moved; committed and pushed 3e3720f (with the siren-delay plan's Task 11 ticks). The Vercel production deploy is READY. Live, as an admin (read only, clicks inside the practice dialog only): `/v?as=handover` → **Practice run · 3 min** → Begin → "Step 1 of 8" with Acme Labs, Leave (✕); Configuration → Volunteers: **Practice sheet ▾** → All pages (2), Desk and Picker, Handover; pill "Practised: 0 of 1 volunteer"; no console errors. Next: Step 5 (the user, a test handover volunteer on a real phone), then push 3 (Restock) |
| 13 Dec | Push 3 started on the user's yes. Task 23: `kit/time.ts` holds `elapsed` (moved unchanged); `expo-client.ts` re-exports it, so AlertCards, DeskStation, CorpBoard, FloorBoard and SpecialTasksPanel are untouched. Task 24: `RestockView.tsx` (`RestockView`, `BoxInfo`, `stackFor`, `time`, and the moved `RecentCard`, `AlertRow`, `StockCard`, `levels`, byte-identical); `RestockStation` is the loader with `onAttention`; VolunteerApp passes `setAttention`. Change from the plan: since 3aa7ad3 (scan sounds) `RestockView.onScan` returns a `ScanVerdict` or a promise of one (type from `../sound`, allowed in view files), so the beep / low tone stay. Diff review (Step 5): the view's markup is the old render with each call swapped for a callback (`onRefill`, `onQty`, `onClearBox`, `onUndo`, `onConfirmUndo`, `onRefilled`); every `postExpo` body (`restock-board`, `bin-refilled`, `refill-box-info`, `refill-box`, `refill-undo`) unchanged; `expo-client.ts` changed only by the move |
| 13 Dec | Tasks 25–26: `teeBox` SB-000417, the code `PRACTICE-SB-TEE` (page `restock`, before `PRACTICE-BIN-BIB`, which now also lists `restock`), TS-M / SB-000417 / BIB folder data, the Restock script (4 steps). Changes from the plan: its `scan` returns true / false (beep / low tone) like the other scripts; `screen()` returns a named `function restockScreen` (eslint `react/display-name`). `PRACTICE_ROLES` gains restock (0059's check already allows it: no migration). Prettier reports style differences in `restock.tsx` and `data.ts`; the repo has no prettier config, so not applied |
| 13 Dec | Task 27: tsc clean; eslint clean on every changed and new file; line endings `[]`; `next build --webpack` succeeds, `/admin/assets/practice-sheet` ƒ; sweep: only push 1's `fetch` calls in `v/practice`; no kit client in `v/practice`; no `postExpo` or `fetch(` in `RestockView.tsx`, `time.ts`, `HandoverViews.tsx` or `ReceiverCheck.tsx` |
| 13 Dec | Task 28 (Claude in Chrome, admin, `localhost:3000`, fetch wrapper, clicks inside the practice dialog only): 1 `/v?as=restock` → **Practice run · 3 min** → Begin; step 1 "1 to refill", TS-M 3 left, "Take from: SB-000417 · 40 left · Rack A", timer from 0:07; wrong code → box-first coaching; Pretend scan → step 2; 15 → Refill → "Here, type 20."; Whole box and Clear → tips; 20 → Refill → step 3: Undo "TS-M +20 from SB-000417", the BF-10201-10300 row with Refilled, TS-M 23/60; Undo → "Take 20 back out of TS-M and into SB-000417?" → Yes, undo → tip; SB-000999 → "Unknown stock box SB-000999. Scan the BIB folder's own label."; Pretend scan → step 4 "BF-10201-10300 refilled", "Nothing to refill…" → Finish → "Admin preview: not saved." (step 3's done banner fades after 3 s, as ResultBanner does). Requests during the run: only `restock-board`, `special-list`, `/api/v/me`; no `refill-box-info`, `refill-box`, `refill-undo` or `bin-refilled`. 2 production had 14 open bin alerts: the blue "A real task is waiting" bar showed during the run. 3 the real restock screen with the run closed: `PRACTICE-SB-TEE` → the practice-code alert, only a `special-list` poll. 4 **Practice sheet ▾** → All pages (3), Desk and Picker, Handover, Restock; `?role=restock`: SB-000417 then BF-10201-10300 and its how-to; `?role=desk` still 6 codes; no role → 3 pages. Restock volunteers' "Not yet" not seen on data (production has one picker volunteer only). 5 390 px (iframe): no step scrolls sideways; no console errors |
| 13 Dec | Task 29 Steps 1–4: the user said yes; `git fetch`: main had not moved; committed and pushed 29bafbc (with Task 22's ticks). The Vercel production deploy is READY. Live, as an admin (read only, clicks inside the practice dialog only): `/v?as=restock` → **Practice run · 3 min** → intro → Begin → "Step 1 of 4", TS-M from SB-000417 at Rack A, "1 to refill"; the real-task bar showed (open alerts on production); Leave practice; no console errors. Next: Step 5 (the user, a test restock volunteer on a real phone), then push 4 (Inbound) on the user's word |
| 13 Dec | Push 4 started on the user's yes. Task 30: `InboundViews.tsx` (`CreateView`, `PlaceView`, `LookupAnswer`, and the shared `Tab`, `Surface`, `STEPS`, `READ_STEPS`, `int`, `plural`, `buzzFor`, `boxWhere`, `SidePill`, `WIDE_GRID`, `MadeList`, `REPRINT_WHERE`, `madeAlert`, `splitText`, `Jobs`, `Sent`), cut out by a script so the moved lines stay byte-identical; `InboundStation` is the loader (`onMade`, `make`, `packingList`, `lookup`, `place`). Changes from the plan: since 3aa7ad3 (scan sounds) the view imports `buzz` and `type ScanVerdict` from `../sound` (allowed in view files), put-away's `onScan` now ends `return putAway(held.code, v)` (was `return place(…)`), and `PlaceTab` ends at line 652, PackingList's moved block at 94. PackingList drops `Card` and `StatusPill`; the loader keeps `StockBoxDetail`, `ResultBanner` and `ScanVerdict` (from expo-client) for Correct. Task 31: `OpenBuild.tsx` (`OpenBuild`, `KitAnswer`, `Act`), `practice` / `pretend` on its box scan; MakeKits drops `ITEM_NAME`, `KIT_PARTS`, `KitPart` and `ScanInput` (eslint), `postInventory<KitAnswer>`. Diff review (Step 4): the moved code equals HEAD's but for the renames (`CreateView`, `PlaceView`, `makeBoxes`, `putAway`), the calls swapped for `make` / `lookup` / `place` / `packingList`, and the new props; the loader's `inbound-list` (dry false), `stock-lookup` and `stock-place` bodies and every MakeKits `act` body keep their keys and values; `buzzFor` and the banners fire where they did |
| 13 Dec | Tasks 32–33: `newBox`, `rack`, `bottleBox`; codes `PRACTICE-SB-NEW`, `PRACTICE-LOC-A`, `PRACTICE-SB-BOTTLE` (page `inbound`); the Inbound data (tsc took `StockBoxDetail` as listed); `PracticeLabel.tsx`; the Inbound script (ten steps). Change from the plan: `createScreen`, `placeScreen` and `kitsScreen` return named functions (`createStep`, `placeStep`, `kitsStep`) for eslint's `react/display-name`, as restock's `screen()`. `PRACTICE_ROLES` gains inbound (0059's check already allows it: no migration). Task 34: tsc clean; eslint clean on every changed and new file; line endings `[]`; `next build --webpack` succeeds; sweep: only push 1's `fetch` calls in `v/practice`; no kit client there (handover.tsx's `./handover-api` is the practice's own); no `postInventory`, `postExpo`, `postKit` or `fetch(` in `InboundViews.tsx`, `OpenBuild.tsx`, `RestockView.tsx`, `HandoverViews.tsx`, `ReceiverCheck.tsx`; no `print-send` or `usePrintStation` in `v/practice` |
| 13 Dec | Task 35 (Claude in Chrome, admin, `localhost:3000`, fetch wrapper, clicks inside the practice dialog only, tab switches on the real screens): 1 `/v?as=inbound` → **Practice run · 5 min** → intro (three outline lines, the sheet line) → Begin; step 1 tabs with "Prints on P1"; M → "Retail T-shirt M: 100 of 180 needed. New boxes go to Retail until 80 more are in."; 100 × 3 → "Expected: 1 Retail, 2 Corporate" → Make → "Here: T-shirt, M, 50 a box, 3 boxes."; 50 → "Expected: 2 Retail, 1 Corporate" → Make → step 2: "3 boxes of 50 × T-shirt M made · 2 Retail, 1 Corporate", Printing on P1, Made: SB-000901 / 902 Retail, 903 Corporate, the label drawn (50 × T-shirt M, RETAIL, QR, SB-000901, Stock box); Make kits → "Here, stay on Create."; Labels are on: next → step 3 → Put away → step 4; wrong code → "Scan the box first, then the location" (the view's own refusal); Pretend scan → "SB-000901 · 50 × T-shirt M · not put away", Now scan the location → step 5; wrong → "Unknown location LOC-9999. Scan the label on the rack.", box still in hand; Pretend scan → Done here "SB-000901 put away at Rack A" → step 6 → Make kits → step 7: MK-0007 · 40 kits, Bottle 0 of 40; wrong (SB-000903) → the Corporate coaching and banner; Pretend scan → "Taking from SB-000318 · Bottle · 200 left" → step 8; 30 → Add → "Here, take 40"; Take 40 → step 9, Bottle 40 of 40, kit box size 10 / 20; Undo last and Cancel build (its question → Yes, cancel) → tips; 20 → Make 2 → "Here, pick 10 kits a box."; 10 → Make 4 kit boxes → step 10 (4 Retail kit boxes, the five "when it doesn't go like this" lines) → Finish → "Admin preview: not saved." Requests during the run: only `special-list`, `/api/v/me`, `print-stations`, `inbound-board`, `/api/v/battery`; no `inbound-list`, `stock-lookup`, `stock-place`, `print-send` or `kit-build-*` write. The real screen's print station stayed "T1 · not set up". 2 the real Inbound screen (run closed): Create, Packing list, Make kits ("Kits: 0 made of 5,639 needed", read `kit-build`), Stock draw; Put away: `PRACTICE-SB-NEW` → "That's a practice code", no request. Inventory → Inbound: Create with Made just now, Put away with Done here, Correct, Make kits with Open kit builds draw as before. 3 **Practice sheet ▾** → All pages (4), Desk and Picker, Handover, Restock, Inbound; `?role=inbound`: the 3 codes and "Inbound: the new box → Rack A, then the bottle box for the kit build."; no role → all 12 codes. Inbound volunteers' "Not yet" not seen on data (one picker volunteer on production). 4 390 px (iframe): no step of the Inbound run scrolls sideways; the label card is 269 px; the item and size pickers scroll inside their own box, as on the real screen. No console errors |
| 13 Dec | Task 36 Steps 1–4: the user said yes; `git fetch`: main had not moved; committed and pushed 24a3607 (with Task 29's ticks). The Vercel production deploy is READY. Live, as an admin (read only, clicks inside the practice dialog only): `/v?as=inbound` → **Practice run · 5 min** → Begin → "Step 1 of 10" with the Create form, the tabs and "Prints on P1"; Leave (✕); no console errors. All four pushes are live. Left: Step 5 (the user, a test inbound volunteer on a real phone); real handover, refill and inbound work at the rehearsal |
