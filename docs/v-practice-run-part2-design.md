# Volunteer app practice run (Part 2: picker alarm, Handover, Restock, Inbound): design

Status: agreed design, 11 Dec 2026. Brainstorm answers 1–9, design sections 1–5 and the mockup (with its 6 proposals) approved by the user on 11 Dec. Not built yet. Plan: `docs/v-practice-run-part2-plan.md` (next).
Mockup (approved 11 Dec; 6 boards: the picker alarm, the Handover run, the Restock run, the Inbound run, the practice sheet pages and their menu, Configuration → Volunteers; Dock design system, sample names only): https://claude.ai/artifact/69FnkTrp8Y8oPNMb91SXgq
Builds on: Part 1, `docs/v-practice-run-design.md` (live since 18122eb). Everything there still holds unless this doc says otherwise; section numbers like "Part 1 §2.2" point into it.

## 1. Why

Part 1 gave the desk and the picker a practice run. Three roles still meet their screens for the first time on the day: **Handover** (corporate boxes, a WhatsApp code and a photo), **Restock** (bin alerts and stock boxes) and **Inbound** (boxes, labels, racks and kit builds). And the picker practice rings only inside the open app, while on the day the phone is in a pocket with the screen off: the volunteer has never heard a real task ring.

Scope:

- **Picker alarm:** the picker practice rings the phone with a real push notification, as a real task does, with the screen locked.
- **Handover, Restock, Inbound:** a practice run each, on the Part 1 frame (top bar, Your turn, coaching, Pretend scan, Leave, Finish), drawing the real station views with pretend data.
- **Print gets no practice**, like the TV screen: the print station has no scan and nothing to learn on the phone. (Part 1 listed Print for Part 2; dropped on 11 Dec.)
- One design and one plan for all of it, built and pushed in four steps (section 9).

## 2. What the volunteer sees

### 2.1 What stays from Part 1

The offer card after install and alerts, **Not now**, the **Practice run** menu item, "once finished, it's gone", a role change re-offering the new role's practice, the admin preview (`?as=handover|restock|inbound`, never saved), the frame and **Leave keeps nothing**: all as Part 1 §2.1–2.2, now for Handover, Restock and Inbound too. Each role's card and menu item appear with that role's push (section 9), not before.

### 2.2 The picker alarm

The picker script grows from 7 steps to **8**: a new step 2 between Start and Accept. Steps 3–8 are Part 1's steps 2–7, unchanged.

| Step | Instruction | On screen | Moves on when |
|---|---|---|---|
| 1 | Tap Start to get tasks | the paused card (as Part 1) | Start |
| 2 (new) | Lock your phone or put it in your pocket | a card: phone icon, "A task will ring in about 10 s", "Lock the phone or put it in your pocket now. It rings and vibrates the way a real task does, even with the screen off.", "You're active · waiting for a task" | the practice push arrives, or the fallback (below) |
| 3 | A task rings: tap Accept | `OfferCard` with the offer chime (as Part 1 step 2) | Accept |
| 4–8 | as Part 1 steps 3–7 | | |

How the ring works:

1. Entering step 2, the phone asks the server for a ring: `POST /api/v/practice/ring` (section 6.1). The server answers at once and sends **one real push about 10 s later**, to this volunteer's own phones.
2. The notification looks like a real offer, with "practice" at the end so nobody mistakes it later: **New T-shirt task** · "K-0417 · Desk B. Open the app to accept: 58 s left · practice". It rings and vibrates like a real one (the service worker's usual vibrate pattern, `requireInteraction`).
3. Its link is the page's own /v address, so tapping it brings the open app forward without reloading it (the service worker navigates only when the address differs): the run is still there.
4. When the push reaches the app (the service worker tells open windows, as for every push), the run moves to step 3 and the card rings in the app too:
   - screen was off and they tapped the notification: coaching "**It rang:** that's what a real task sounds like with the screen off."
   - they never locked the phone: "**It rang.** Next time lock the phone first: it rings the same way in your pocket."
5. **Fallback.** If no push has arrived 25 s after the ask, the card rings in the app with "**Your phone didn't ring:** alerts may be off on this phone. Tell the supervisor before your shift; here the task rings in the app." If the server already said no push can come (push is off on the server, or this phone has no alert subscription), the same happens 10 s after the ask, without the 25 s wait.
6. Accept closes the practice notification if it is still in the tray.
7. **Admin preview:** nothing is asked of the server; the card rings in the app after 10 s with "Admin preview: the task rings in the app only."

### 2.3 Handover script (8 steps)

Pretend company **Acme Labs**, order **O-0612**, ready in zone **Z-03**: 2 boxes, **KB-000901** and **KB-000902** (60 runner kits in this part; 20 T-shirt XL still to come). Receivers **Ravi S** (··4821) and **Meena P** (··1190); Ravi is at the desk. A second order, **Northwind Foods O-0598** (in progress: 3 of 7 items ready), sits greyed in the list.

| Step | Instruction | Real view shown | Moves on when |
|---|---|---|---|
| (intro) | "Practice: Corporate handover": "You'll hand Acme Labs their boxes and sign it off. About 3 minutes." Outline: open the order and scan every box out; check who is collecting (WhatsApp code and a photo); sign off what's here. Sheet line: the Handover page, or Pretend scan | none | Begin |
| 1 | Acme Labs is at the desk: tap their order | `HandoverList` (Acme green, "Ready in Z-03", "2 boxes in Z-03"; Northwind greyed) | Acme's row is tapped |
| 2 | Fetch their boxes from Z-03 and scan the first one out | `HandoverOrderCard`: What to count (Runner kit 60 / –; T-shirt XL – / 20), Scan every box out (0 of 2) | KB-000901 is scanned |
| 3 | Scan the second box | the same, 1 of 2 | KB-000902 is scanned |
| 4 | Ask who is collecting, check the last 4 digits of their mobile, then Send code | `ReceiverCheck` (Ravi S, Meena P; Send code on WhatsApp) | Ravi is picked and Send code tapped |
| 5 | Ravi reads the WhatsApp code to you: type it, then Verify | a pretend WhatsApp bubble ("Pretend WhatsApp · Ravi's phone", "TGCG handover code: **482913**. Read it to the volunteer.") above `ReceiverCheck`'s code field | 482913 is verified |
| 6 | Take a photo of Ravi with the boxes | `ReceiverCheck`: Take photo (the real camera) and a dashed **Pretend photo**; "The photo stays on this phone. Nothing is uploaded." | a photo or Pretend photo |
| 7 | Sign off. Some items aren't packed yet: hand over what's here | the receiver line (Ravi S · code ✓ · photo ✓), Sign off handover, then the real part confirm: "Still to come: 20 T-shirt XL. Hand over these 2 boxes now?" **Cancel** · **Hand over these 2** | Hand over these 2 |
| 8 | Handed over | done banner "Handed over: 2 boxes · still to come: 20 T-shirt XL" + "When it doesn't go like this" (something missing in a box: Report short, then carry on; no box in a zone yet: wait, the screen updates by itself; code not arriving: ask an admin for an admin code; receiver not listed: an admin adds them on Corporate → Companies; never sign off without every box scanned) | Finish practice |

Coaching and tips: a wrong box ("KB-000777 isn't waiting for this handover. Scan the labels on the boxes from Z-03."); box 1 again ("KB-000901 already scanned. Scan the other box."); Meena picked ("Ravi is the one at the desk: pick Ravi."); a wrong code ("That code doesn't match: 4 tries left. Ask Ravi to read it again."); Cancel on the part confirm ("then the boxes stay in Z-03. Here, hand over these 2."); Report short ("for real it records what's missing. Here, carry on."). Try a wrong code on step 5 types 111111 and verifies it.

The photo from the real camera is kept on the phone as a preview only, never uploaded, and dropped when the run ends. Pretend photo shows a grey placeholder instead.

No "real task waiting" bar on Handover: a ready order waits for its company to arrive, not for the volunteer.

### 2.4 Restock script (4 steps)

A T-shirt bin **TS-M** is low (3 left, below the refill level, waiting 0:05). Its source: stock box **SB-000417** · T-shirt M · 40 left · Retail · Rack A. Then a picker flags BIB folder **BF-10201-10300** (BIBs 10201–10300) empty.

| Step | Instruction | Real view shown | Moves on when |
|---|---|---|---|
| (intro) | "Practice: Restock": "You'll refill a T-shirt bin and a BIB folder that ran low. About 3 minutes." Outline: a chime, a bin is low, fetch the box it names; scan the box, type how many, Refill; BIB folders: refill, then scan the folder's label | none | Begin |
| 1 | TS-M is running low: fetch SB-000417 from Rack A and scan it | `RestockView`: 1 to refill, the TS-M alert row ("Take from: SB-000417 · Rack A · 40 · Retail"), the scan field; the in-app chime on entry | SB-000417 is scanned |
| 2 | Put 20 T-shirts in the TS-M bin, type 20, tap Refill | the box card: "SB-000417 · T-shirt M · 40 left · Retail → **TS-M**", How many, Refill, Whole box (40) | Refill with 20 |
| 3 | A picker flagged BIB folder 10201–10300 empty. Refill it from the BIB store, then scan its label | done banner "TS-M +20 from SB-000417: now 23", Undo, the BF-10201-10300 alert row (0 left · a picker found it empty) with **Refilled** | the folder's label is scanned, or Refilled is tapped |
| 4 | All bins stocked | "BF-10201-10300 refilled", "Nothing to refill. You'll hear a chime when a box runs low or a picker flags a bin." + "When it doesn't go like this" (wrong amount: Undo takes your last refill back; kit and SUPERHERO boxes go to a desk stack: scan the box, then the desk's BAG-A or KID-A label; still below the refill level: refill it again; corporate box refused: refills take Retail boxes until every corporate order is packed; no box to refill from: tell the supervisor) | Finish practice |

You never scan the T-shirt bin: the real screen works it out from the box. So there is no practice code for TS-M.

Coaching and tips: scanning the bin's name first ("Scan a stock box (SB-…) first: TS-M is refilled from it. Box first, always: the screen works out the bin."); an unknown box at step 3 ("Unknown stock box SB-000999. Scan the BIB folder's own label."); a number other than 20 ("Here, type 20."); Whole box ("for real it moves all 40. Here, type 20 and tap Refill."); Undo ("for real it takes your last refill back. Here, carry on.").

Restock alerts don't push (the 0053 sweep pushes alerts to admins and desks only), so the Restock practice rings in the app only.

### 2.5 Inbound script (10 steps)

A carton of 150 T-shirts M arrives. Retail T-shirt M has 100 of 180 needed, so of 3 boxes of 50, two go to Retail and one to Corporate: **SB-000901**, **SB-000902** (Retail), **SB-000903** (Corporate). Rack A is location **LOC-0007**. Kit build **MK-0007** (40 kits) has bags, napkins and bib clip sets in and waits for 40 bottles, from Retail box **SB-000318** (Bottle, 200 left).

| Step | Instruction | Real view shown | Moves on when |
|---|---|---|---|
| (intro) | "Practice: Inbound": "You'll make stock boxes for a new carton, put one away and finish a kit build. About 5 minutes." Outline: Create (boxes and their labels); Put away (the box, then the rack); Make kits (from Retail boxes only) | none | Begin |
| 1 | The carton holds 3 boxes of 50 T-shirts M: pick T-shirt, M, 50, 3 boxes, then Make | the tabs (Create on) + `CreateView`: item, size, the Retail line ("Retail T-shirt M: 100 of 180 needed. New boxes go to Retail until 80 more are in."), each box holds 50 / 100, how many boxes, Make 3 boxes of 50, "Expected: 2 Retail, 1 Corporate" | Make with T-shirt, M, 50, 3 |
| 2 | The labels print on P1: stick each one on its box | done banner "3 boxes of 50 × T-shirt M made · 2 Retail, 1 Corporate", the three boxes, and SB-000901's label drawn on screen (`A6Label`) with "In the real app this prints on P1" | Labels are on: next |
| 3 | Now put a box away: open Put away | the tabs, Put away highlighted | Put away is tapped |
| 4 | Scan the label of the box you just made | `PlaceView` (scan field, "The same two scans move a box that is already put away.") | SB-000901 is scanned → "SB-000901 · 50 × T-shirt M · not put away. Now scan the location." |
| 5 | Put it on Rack A and scan the rack's label | the same | LOC-0007 is scanned → "SB-000901 put away at Rack A" |
| 6 | Open Make kits | the tabs, Make kits highlighted | Make kits is tapped |
| 7 | MK-0007 is waiting for bottles: fetch Retail box SB-000318 and scan it | `OpenBuild` (MK-0007 · 40 kits: Bag 40 of 40 ✓, Bottle 0 of 40, Napkin and Bib clip set 40 of 40 ✓; scan a Retail box) | SB-000318 is scanned |
| 8 | Count out 40 bottles into the kits, then tap Take 40 | `OpenBuild`: "Taking from SB-000318 · Bottle · 200 left", Add, Take 40 | Take 40 |
| 9 | All in: pick the kit box size 10, then Make 4 kit boxes | `OpenBuild`: Bottle 40 of 40 ✓, kit box size 10 / 20, Make 4 kit boxes | Make 4 kit boxes |
| 10 | Done | done banner "MK-0007: 4 kit boxes made · labels on P1" + "When it doesn't go like this" (a supplier packing list: Create → Packing list; a label didn't print: Put away → Reprint a label, and check the P1 laptop; weighed items: the scale checks your count; a mistake in a build: Undo last, or Cancel build; "isn't put away yet": put it away first) | Finish practice |

Coaching and tips: other choices on Create ("Here: T-shirt, M, 50 a box, 3 boxes."); the rack before the box ("Scan the box first, then the location."); an unknown location ("Unknown location LOC-9999. Scan the label on the rack."); the Corporate box at step 7 ("SB-000903 is Corporate stock: kits are made from Retail boxes only. Look for RETAIL on the label."); a tab other than the one the step names ("Here, open Put away." / "Here, open Make kits."; on steps 1–2: "Here, stay on Create.").

No print-station picker in the run: choosing one would change this phone's saved station. The header shows "Prints on P1" as text. The Packing list and the Correct tab are not practised (the closing card names the packing list).

## 3. Practice codes and the sheet

### 3.1 Codes

Six new codes; `PRACTICE-BIN-BIB` from Part 1 is reused by Restock (the same label opens a BIB folder for a picker and closes its alert for restock).

| Code | What | Stands for, inside a run | Role |
|---|---|---|---|
| `PRACTICE-KB-1` | Acme Labs · box 1 | `KB-000901` | Handover |
| `PRACTICE-KB-2` | Acme Labs · box 2 | `KB-000902` | Handover |
| `PRACTICE-SB-TEE` | stock box SB-000417 · T-shirt M | `SB-000417` | Restock |
| `PRACTICE-BIN-BIB` | BIB folder 10201–10300 (Part 1) | `BF-10201-10300` | Picker, Restock |
| `PRACTICE-SB-NEW` | new stock box SB-000901 · T-shirt M | `SB-000901` | Inbound |
| `PRACTICE-LOC-A` | Rack A | `LOC-0007` | Inbound |
| `PRACTICE-SB-BOTTLE` | Retail box SB-000318 · Bottle | `SB-000318` | Inbound |

They join `PRACTICE_CODES` in `practice-codes.ts`, with their sheet text, Pretend scan label and wrong code, and `PRETEND` gains the pretend values. "Try a wrong code" scans the code the script names for that step (section 2's coaching lines); it may be a plain code such as `KB-000777`, which a run passes to the script untranslated.

### 3.2 Real screens still refuse them

Unchanged from Part 1 §3.2: every `PRACTICE-` code is refused on the phone by `ScanInput` and `TaskScreen`, which every station's scan goes through. The new codes are covered with no change.

### 3.3 The sheet: a page per role

- `/admin/assets/practice-sheet?role=desk|handover|restock|inbound` draws one A4 page: `desk` is today's Desk and Picker page, unchanged. With no `role`, it draws every page, each on its own sheet of paper.
- Each new page as the mockup: "PRACTICE ONLY", **Practice sheet · Handover** (or Restock, Inbound), the same "Open Practice run in the volunteer app and scan these. They do nothing at a real desk." line, its codes as real QR codes with kind, name, one line of use and the code in text, and the footer line about real screens. Handover's how-to: "both boxes, then the receiver's WhatsApp code shows on screen. The photo never leaves the phone." Restock's: "box → type 20 → Refill. Then the BIB folder's label."
- On Configuration → Volunteers the **Practice sheet** button becomes **Practice sheet ▾**, opening a small menu: **All pages (N)**, **Desk and Picker**, then one item per role whose practice has shipped. Print is never on it.
- Access as Part 1: `requirePage("configuration")`, View is enough.

## 4. The admin side

Configuration → Volunteers, the **Practised** column (Part 1 §4.1) for every role:

- Handover, Restock, Inbound: as Desk and Picker ("Restock · 13 Dec, 10:20" with Practise again; **Not yet**; "Role changed since: …").
- A role whose practice hasn't shipped yet: "**Practice coming**". This replaces "Practice comes in Part 2".
- Print and TV: "**Not needed**".
- The header pill becomes **Practised: N of M volunteers**, counting every volunteer whose role has a practice; the **Not practised only** chip counts the same way.
- Practise again: unchanged (`practice_reset` on `/api/admin/volunteers`, Edit on Configuration). `kit_practice` already takes every volunteer role (0059).

## 5. Data

No migration. `kit_practice` (0059) already accepts handover, restock and inbound. Push subscriptions (`kit_push_subs`, 0053) are read as they are.

## 6. Server and the volunteer app

### 6.1 The ring: `POST /api/v/practice/ring`

- Body: `{ url }`, the page's own address. Kept only if it is a path under `/v` (`/v` or `/v?…`, `/v/…`); otherwise `/v`.
- The session gives the email and role (`getAdminSession`, as `/api/v/practice`); the request never names them.
- Admin or staff: `{ok: true, push: false}`, nothing sent (the preview rings in the app and never asks anyway).
- A role other than picker: 400.
- Push off on the server (no VAPID keys), or no subscription of this email for the volunteer app (`kit_push_subs` with `app = 'v'`): `{ok: true, push: false}` at once.
- Otherwise `{ok: true, push: true, phones: n}` at once, and in `after()`: wait 10 s, then send one push to each of those subscriptions: `kind: "practice"`, title "New T-shirt task", body "K-0417 · Desk B. Open the app to accept: 58 s left · practice", `tag: "practice-ring"`, `renotify: true`, TTL 30 s, `url` as above.
- Sending goes through `push.ts`'s existing path (`sendAll`), as **Send a test ring** does: each endpoint's outcome is reported to `kit_push_result`, which marks a dead subscription gone. That is push bookkeeping on the volunteer's own subscriptions; no kit table row (orders, tasks, stock, alerts) is touched.
- `PushPayload.kind` gains `"practice"`. `public/sw.js` needs no change: it shows the notification, tells open /v windows `{type: "push", kind: "practice"}`, and on a tap focuses the window without navigating when the address matches.

### 6.2 What the page knows

Unchanged from Part 1 §6.2. `hasScript` comes from `PRACTICE_ROLES`, which gains `handover`, `restock` and `inbound` one push at a time (section 9); `/api/v/practice` accepts a role the moment it is in that list. Print and TV never join it.

### 6.3 Real work during a run

As Part 1 §6.3, for Restock only: `RestockStation` gains `onAttention`, true while the real board has an open bin alert, and the run shows the blue "**A real task is waiting.** Leave the practice to take it." bar with **Leave practice**. Handover and Inbound show no bar (section 2.3; Inbound has no alerts). Every station stays mounted under the run, as today.

## 7. Code shape

### 7.1 Each station: a loader and its views (approach A)

The run draws the real views; it never mounts a station. Each station is split into its **loader** (the component the app mounts: polls, kit API calls, state) and **views** (props in, callbacks out, no request of their own). The views live in their own files, so the lint rule (7.4) can guard them too.

- **Handover** (`kit/handover/`):
  - `HandoverViews.tsx`: `HandoverList` (the order list) and `HandoverOrderCard` (the open order: what to count, scan every box out, Report short, `ReceiverCheck`, the part confirm, Sign off). Their `ScanInput` takes the Part 1 `practice` and `pretend` props through.
  - `ReceiverCheck.tsx` gains an **`api` prop**: send a code, verify a code, an admin code, upload a photo. It makes no request itself any more, and gains an optional `pretendPhoto` prop (the dashed Pretend photo button).
  - `handover-api.ts`: the real `api` (today's `postKit` calls and the `/api/admin/kit/handover-photo` upload, moved as they are). The station passes it; the practice passes its own pretend one.
  - `HandoverStation.tsx`: the loader, drawing the views with the real data and calls.
- **Restock** (`kit/restock/`): `RestockView.tsx` holds `RestockView` (header, scan field, the box card with How many, Refill, Whole box, the banner, Undo with its confirm, the alert rows, stock and recent cards); `RestockStation.tsx` is the loader and gains `onAttention`.
- **Inbound** (`kit/inbound/`): `InboundViews.tsx` holds `STEPS` (the tab lists), `CreateView` and `PlaceView` (today's `CreateTab` and `PlaceTab` without their calls); `OpenBuild.tsx` holds `OpenBuild` (moved out of `MakeKits.tsx`; it already takes `act`). `InboundStation.tsx` and `MakeKits.tsx` stay the loaders.
- Pure helpers the views need move out of the API clients, as `chime` and `buzz` moved to `kit/sound.ts` in Part 1: `elapsed` leaves `expo-client.ts` (which re-exports it).
- `onPush` and `closeNotifications` move from `@/lib/push-client` to a new `@/lib/push-listen.ts` (no network: service-worker messages and the notification tray); `push-client` re-exports both, so no other caller changes.

Behaviour of the real stations stays exactly as today: the split moves code; every call keeps its action and arguments.

### 7.2 New files (`src/app/(app)/v/practice/`)

- `scripts/handover.tsx`, `scripts/restock.tsx`, `scripts/inbound.tsx`: the steps of section 2, as Part 1's scripts.
- `scripts/data.ts` grows the pretend Acme order, receivers, restock board and box, inbound retail board, made boxes and kit build, typed as the real types (`HandoverOrderRow`, `HandoverOrderView`, `RestockBoard`, `BinAlert`, `RetailBoard`, `KitBuild` and the rest), so a type change breaks `tsc`, not the practice.
- `scripts/handover-api.ts`: the pretend `ReceiverCheck` api (Ravi only, code 482913 with 5 tries, the photo kept as a local preview).
- `scripts/AlarmWait.tsx`: the picker's step 2 card and its logic (ask for the ring, listen for the push, the fallback, the admin preview).
- `src/app/api/v/practice/ring/route.ts`; `sendPracticeRing(email, url)` in `src/lib/push.ts`.

### 7.3 Changes to Part 1's pieces

- `script.ts`: `Script.role` widens to every practice role; a `wide` flag replaces the runner's desk check for its page width; `RunContext` gains `preview` (true in an admin preview).
- `PracticeRunner.tsx`: unchanged otherwise.
- `scripts/picker.tsx`: the new step 2 (section 2.2).
- `practice-codes.ts`: the six codes and the pretend values (section 3.1).
- `practice-shared.ts`: `PRACTICE_ROLES` grows per push; a `NO_PRACTICE` list (print, tv) for the "Not needed" label.
- `VolunteerApp.tsx`: one map from role to script in place of the desk and picker blocks; `RestockStation`'s `onAttention` wired to the bar.
- `VolunteersCard.tsx`: the labels, the pill and the chip (section 4), the Practice sheet menu; the practice sheet page: the `role` parameter and the three pages.

### 7.4 Safety: a run never writes kit data

1. As Part 1 §7.3, and the lint rule (`no-restricted-imports` in `eslint.config.mjs`) also bans `**/handover/handover-api` in `v/practice/**`.
2. A second block of the same rule covers the **view files** (`HandoverViews.tsx`, `ReceiverCheck.tsx`, `RestockView.tsx`, `InboundViews.tsx`, `OpenBuild.tsx`): they may not import `expo-client`, `corporate-client`, `inventory-client`, `push-client`, `handover-api` or the named `postKit`. Every call a view causes goes through a callback its loader, or the run, supplies.
3. The run's requests: `POST /api/v/practice` (writes `kit_practice` alone) and, in the picker run only, `POST /api/v/practice/ring` (one push to the caller's own phones; section 6.1).
4. The Handover practice sends no WhatsApp message, verifies no code and uploads no photo: its `ReceiverCheck` api is the pretend one. The Inbound practice sends nothing to a printer.
5. Practice codes outside a run are refused on the phone (Part 1 §3.2).
6. Leave during the alarm wait: the push still comes; tapping it just opens /v.

## 8. Confirmed (11 Dec)

Brainstorm: one design and one plan for every role, built and pushed role by role; order picker alarm, Handover, Restock, Inbound; Handover on the same receiver-check screen with a pretend WhatsApp code typed in and the real camera's photo kept on the phone; Inbound covers Create, Put away and Make kits (about 5 min); Print gets no practice, like TV; one A4 sheet page per role; the picker practice rings the phone as a real alarm (a push to a locked phone); Restock covers the T-shirt bin and a BIB folder, the rest on the closing card; approach A (each station's views exported and drawn with pretend data, no fake server).
Design sections 1–5: the scripts (Handover 8 steps, Restock 4, Inbound 10), the six codes with `PRACTICE-BIN-BIB` reused and no TS-M code, the sheet pages and role menu, the Volunteers labels, no migration, the ring endpoint (one push 10 s later in `after()`, kind `practice`, the page's own /v address, fallback after 25 s, admin preview in the app only), the Restock-only bar, and the four pushes.
Mockup proposals, all confirmed: the alarm timing and fallback line, "· practice" on the notification, admin previews ring in the app; Pretend photo and no bar on Handover; the Restock bar and no bin scan; no print-station picker in Inbound, labels on screen; the sheet's role menu; "Practice coming", "Not needed" and the pill counting every role with a practice.

## 9. The four pushes

Each push is a working app on its own; the plan orders its tasks the same way.

1. **Picker alarm:** the ring endpoint and `sendPracticeRing`, `push-listen.ts`, `AlarmWait`, picker step 2, `RunContext.preview`. Before the rehearsal (15–16 Dec).
2. **Handover, with the shared changes:** `Script.role` and `wide`, the role-to-script map, `NO_PRACTICE`, "Practice coming" and the new pill text, the sheet's `role` parameter and menu, the lint block for view files; then the Handover split, codes, sheet page, script, and `handover` added to `PRACTICE_ROLES`.
3. **Restock:** the split, `elapsed` moved, `onAttention`, codes, sheet page, script, `restock` added.
4. **Inbound:** the split, `OpenBuild` moved, codes, sheet page, script, `inbound` added.

## 10. Decided here (say if not)

1. The views get their own files, and the lint rule guards them (7.4 point 2): a stronger check than exporting them from the station files.
2. `onPush` and `closeNotifications` move to `@/lib/push-listen.ts` so the run can listen without importing `push-client`; `elapsed` leaves `expo-client.ts`.
3. When the server already knows no push can come (push off, no subscription), the in-app ring comes at the usual 10 s with the "didn't ring" line, without waiting 25 s.
4. The 25 s fallback counts only while the page is visible, with a 2 s grace after it becomes visible, so a phone woken by tapping the notification isn't told it didn't ring.
5. The ring reports each endpoint's outcome like the test ring (`kit_push_result`), and has no rate limit: it only ever rings the caller's own phones.
6. The ring goes to the volunteer app's subscriptions only (`app = 'v'`), not to an admin app installed by the same email.
7. A volunteer who never locks the phone still gets the push, and the run says "It rang. Next time lock the phone first."
8. Handover: picking Meena, Report short and Cancel on the part confirm give tips. Restock: only 20 moves on ("Here, type 20."); Whole box and Undo give tips. Inbound: other Create choices and the other tabs give tips.
9. The sheet page takes `?role=`; the menu lists only roles whose practice has shipped, so it grows push by push.
10. The camera photo stays a local preview and is released when the run ends; Pretend photo is a grey placeholder.
11. The practice notification's tag is `practice-ring`; Accept closes it if it is still showing.

## 11. What stays the same

Part 1's Desk script, frame, codes, sheet page and Volunteers behaviour; the real stations' behaviour (the split moves code only, apart from refusing practice codes, which they already do); the service worker; the support desk staying out of /v (e33f6be); prices, tax and every kit table.

## 12. Checks

Per push:

1. No migration: nothing to run on the database.
2. `npx tsc --noEmit`, `npx eslint --max-warnings=0` on the changed files (both lint blocks included), `npx next build --webpack`.
3. Read-only browser checks at http://localhost:3000 (production database): the admin preview of that push's run end to end (`?as=picker|handover|restock|inbound`), with `POST /api/v/practice` and `/api/v/practice/ring` mocked; Pretend scan and Try a wrong code on every scan step; every coaching line and tip; the real station for that role (on /v and on its admin page) still loads and draws its board as before, and refuses a `PRACTICE-` code with no network call; the Volunteers labels, pill and chip; the sheet page and menu; 390 px.
4. The real stations' write paths (sign-off, refill, make, put away, kit builds) can't be tried on localhost: the database is production. The split keeps each call and its arguments as they are, which the diff review checks; the user tries a real handover, refill and inbound at the rehearsal.
5. The user, on production:
   - push 1, with a test picker volunteer on a real phone: Start → lock the phone → it rings within about 10 s with the screen off → tap → the run is still there at Accept. Then with alerts off on that phone: the in-app ring and the "didn't ring" line.
   - pushes 2–4, with a test volunteer of that role: finish the run (the card and menu item go, Volunteers shows the time), Practise again (the card returns within ~10 s), then remove the test volunteer.
