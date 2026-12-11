# Volunteer app practice run (Part 1: Desk and Picker): design

Status: agreed design, 11 Dec 2026. Brainstorm answers, three design sections and the mockup (with its 7 proposals) approved by the user on 11 Dec. Not built yet. Plan: `docs/v-practice-run-plan.md` (next).
Mockup (approved 11 Dec; 5 boards: the offer card and menu, the Desk run, the Picker run, the practice sheet, Configuration → Volunteers; Dock design system, sample names only): https://claude.ai/artifact/W6gMJ61GeYDhnNXPiycccD
Replaces: the one-line role hints removed from /v in e33f6be. Today's app: `src/app/(app)/v/VolunteerApp.tsx`.

## 1. Why

Volunteers meet the kit screens for the first time on event morning. The one-line hint under the header told them what to do; it didn't let them try. A **practice run** lets each volunteer serve a pretend runner on their own phone, with the real screens, the real camera and a printed sheet of practice codes, before the rehearsal (15–16 Dec) and the event. Nothing in a practice run reaches the kit tables.

Scope:

- **Part 1 (this design, live before the rehearsal):** the practice frame, the **Desk** script and the **Picker** script, the practice sheet, recording who finished (migration 0059) and the Volunteers column.
- **Part 2 (after, one short cycle each):** Handover, Restock, Inbound, Print. They reuse the frame, the table and the sheet; each adds a script and its codes. TV needs none.

## 2. What the volunteer sees

### 2.1 Getting in

1. After the two steps before the role's screen (install, then alerts: `AppGate.tsx`), a desk or picker volunteer who hasn't finished their role's practice sees a card at the top of their screen:
   **Practise your role · 3 min.** "Serve one pretend runner from start to finish. Nothing you do in the practice is real." **Start practice** (dark) · **Not now**.
2. **Not now** hides the card on that phone (localStorage, per role). The practice stays in the account menu.
3. The account menu (avatar popover) gains **Practice run · 3 min** above Sign out, with the line "Practice run leaves this menu once you finish it."
4. **Once finished, it's gone**: no card and no menu item for that role, on every phone they sign in on (the server says so, section 5). An admin can bring it back (section 4.2).
5. A volunteer whose role changes (Configuration → Volunteers; the phone follows within ~10 s, as today) is offered the new role's practice if they haven't finished it.
6. Roles without a script yet (Handover, Restock, Inbound, Print, TV) see no card and no menu item.
7. **Admins previewing /v** (`?as=desk|picker`) see the menu item always, never the card, and their runs are never saved.

### 2.2 The practice frame

The run covers the whole screen, above the role's screen (which keeps running underneath, section 6).

- **Top bar** (yellow, `#fef0c7` on `#93370d`): **PRACTICE** · "nothing is real" · **Step N of M** · ✕ (Leave). Under it a thin progress line.
- **Your turn** block: one bold instruction ("Scan Asha's runner pass") and one line of why.
- Then the **real card for that moment**, filled with pretend data (section 7.2).
- Every scan step: the real scan field or task camera, plus a dashed **Pretend scan: <what>** button and a small **Try a wrong code** link.
- A **wrong scan** gets coaching, not just an error: the real screen's own answer, plus where the script knows the mistake, a line such as "Not that one. That's the pigeonhole label. Scan Asha's runner pass first."
- **Leave** (✕) closes the run and keeps nothing: the next open starts at step 1.
- The last step: a card of what to do when it doesn't go to plan, then **Finish practice**, then "You're ready …", "Saved. The practice leaves your app now." and **Back to my screen**.

### 2.3 Desk script (6 steps)

Pretend runner **Asha K**, 10K, BIB 10234, T-shirt M, one bag; this desk's pigeonhole **B4**; order **K-0417**.

| Step | Instruction | Real card shown | Moves on when |
|---|---|---|---|
| (intro) | "Practice: Collection desk", 3-line outline, sheet or Pretend scan | none | Begin |
| 1 | Scan Asha's runner pass | the desk's scan field (`ScanInput`) | her pass is scanned |
| 2 | Check the runner, then Create order | `NewOrderCard` (Asha ticked) | Create order |
| 3 | Ask Asha to wait | done banner "Order K-0417 → pigeonhole B4" + Being picked row | 3 s, by itself |
| 4 | B4 is ready: take the kit and scan pigeonhole B4 | Ready to hand over row (green) + scan field | B4 is scanned |
| 5 | Take one bag and scan bag box; last, scan Asha's pass | `HandoverModal` (pigeonhole ✓, bag box, runner's QR) | both scans |
| 6 | Handed over | done banner + "When it doesn't go like this" (no free pigeonhole; no pass or a kit change → Support desk; ready over a minute, runner gone → supervisor; anything stuck → supervisor, never hand over without the three scans) | Finish practice |

### 2.4 Picker script (7 steps)

The picker's items for the run: T-shirt and BIB (whatever the supervisor assigned doesn't matter in practice).

| Step | Instruction | Real card shown | Moves on when |
|---|---|---|---|
| (intro) | "Practice: Picker", 3-line outline | none | Begin |
| 1 | Tap Start to get tasks | the paused card (Start, Your items) | Start |
| 2 | A task rings: tap Accept | `OfferCard` (T-shirt · 2 × M · for B4), with the offer chime | Accept (Decline shows a tip) |
| 3 | Pick 2 T-shirts size M: scan each one | `TaskScreen` with the task camera | 2 shirt scans |
| 4 | Put them in pigeonhole B4 and scan its label | `TaskScreen` | B4 is scanned → "Done: B4 has its T-shirts" |
| 5 | Next task, BIB 10234: scan the BIB, then B4 | `TaskScreen` (a BIB task, no offer step) | BIB, then B4 |
| 6 | Going on a break? Tap Pause | the active card (Pause) | Pause |
| 7 | Two buttons for when it goes wrong (Bin empty, Give back, battery under 10%, call the supervisor) | none | Finish practice |

**Bin empty** and **Give back** on the task screen show a tip during the run ("for real it …; here, keep scanning") instead of acting. The corporate pack task is not practised (it is done before the event, at Inventory).

## 3. Practice codes and the sheet

### 3.1 Codes

Every practice code starts with `PRACTICE-`, and the five of Part 1 are:

| Code | What | Stands for, inside a run |
|---|---|---|
| `PRACTICE-PASS-ASHA` | Asha's runner pass | her registration code |
| `PRACTICE-HOLE-B4` | pigeonhole B4 label | `B4` |
| `PRACTICE-BAG-B` | desk B's bag box | `bagBox("B")` |
| `PRACTICE-TEE-M` | a T-shirt M QR | the pretend task's shirt code |
| `PRACTICE-BIB-10234` | BIB 10234 | the pretend task's BIB code |

A small module `practice-codes.ts` holds the list, `isPracticeCode(code)` and, for a run, `fromPractice(code)` (the code a real check compares against). The run's scan fields translate a practice code before the real card checks it, so `HandoverModal` keeps its own checks unchanged.

### 3.2 Real screens refuse them

Outside a run, a `PRACTICE-` code is answered on the phone and never sent: `ScanInput` and the picker's `TaskScreen` (the two scan entry points of every station) show "That's a practice code: open Practice run from the menu." Nothing is logged as a rejected scan. Real codes don't start with `PRACTICE-`, so nothing real is caught.

### 3.3 The sheet

**Configuration → Volunteers**, beside the volunteer app QR (Copy link · Print), gains **Practice sheet**. It opens a print page, `/admin/assets/practice-sheet`, one A4 page (same pattern as `/admin/assets/volunteer-app`):

- "PRACTICE ONLY", **TGCG Crew practice sheet**, "Open Practice run in the volunteer app and scan these with the camera. They do nothing at a real desk.", event name.
- The five codes as real QR codes (the server's QR helper, as the app QR uses), each with its kind, name, one line of use and the code in text.
- A "How to use it" box, and the footer line about real screens.

Same access as the Volunteers tab: `requirePage("configuration")`, View is enough.

## 4. The admin side

### 4.1 Volunteers tab

- New column **Practised**, after Alerts:
  - finished the current role's practice: "Desk · 12 Dec, 14:05" with a quiet **Practise again** link;
  - finished another role's only: "Picker · 11 Dec, 17:12" and, in orange, "Role changed since: Desk not practised";
  - not finished: a warning pill **Not yet**;
  - Handover, Restock, Inbound, Print: "Practice comes in Part 2"; TV: "Not needed".
- Header pills gain **Practised: N of M desk and picker volunteers** (warning while N < M).
- Filters gain a chip **Not practised only** (desk and picker volunteers who haven't finished their current role).
- **Practise again** opens an inline confirm in the cell: "Clear it? The practice comes back on their phone." **Cancel** · **Practise again**. It clears that volunteer's record for their current role; their phone shows the card on its next role poll (~10 s). Hidden at View.

### 4.2 Who may

- Reading the column: anyone who can open the Volunteers tab (`configuration` View).
- Practise again: `configuration` Edit, through the existing `/api/admin/volunteers` route (`requireApiPage("configuration", "edit")`), new action `practice_reset`.

## 5. Data: migration 0059

`supabase/migrations/0059_volunteer_practice.sql`, test `supabase/tests/0059_volunteer_practice_test.sql` (PGlite first, then the user runs both on production).

- Table **`kit_practice`**: `email text not null` (lower case), `role text not null` (one of the volunteer roles), `finished_at timestamptz not null default now()`, primary key `(email, role)`. RLS on, no policies; service role only, like the other kit tables. Not per event: a volunteer who practised stays practised (YAGNI; a new event can clear it with Practise again).
- **`kit_practice_finish(p_email text, p_role text)`**: upsert, `finished_at = now()`; refuses an empty email or a role outside the volunteer roles. Returns `{ok, finishedAt}`.
- **`kit_practice_reset(p_email text, p_role text)`**: deletes that row. Returns `{ok, cleared}`.
- Removing a volunteer (`/api/admin/volunteers` action `remove`) also deletes their `kit_practice` rows, so a reused user ID starts fresh.
- Functions: service role only (`revoke … from public, anon, authenticated`), as in 0056.
- The test: shape and RLS; finish then finish again (one row, later time); lower-cased email; bad role and empty email refused; reset clears only that role; rights. It raises its report on purpose and rolls back, as the other tests do.

## 6. Server and the volunteer app

### 6.1 Saving a finished run

`POST /api/v/practice` (no body needed). The session gives the email and role (`getAdminSession`, as `/api/v/battery`); the request never names them.

- Admin or staff: `{ok: true, saved: false}`, nothing written.
- A role without a script: 400.
- Otherwise `kit_practice_finish(email, role)` → `{ok: true, saved: true}`. If 0059 isn't applied yet (PGRST202): `{ok: false}`, quietly; the run still ends, and the card returns next load.

### 6.2 What the page knows

`/v/page.tsx` reads `kit_practice` for the session's email and role (one select, service client) and passes `practised: boolean` and `hasScript: boolean` to `VolunteerApp`. The role poll's `router.refresh()` re-reads it, so a role change or a Practise again reaches the phone within ~10 s.

### 6.3 Real work during a run

The role's station stays mounted under the run, so polls, battery reports, push and the offer chime go on. Stations gain an optional `onAttention(waiting: boolean)` prop:

- Picker: true while a real offer or an accepted real task is on screen.
- Desk: true while the desk has alerts (declined or over 60 s) or an order Ready.

While it is true the run shows a blue bar under the top bar: "**A real task is waiting.** Leave the practice to take it." **Leave practice**. Nothing is auto-paused: a picker who is Active while practising gets offers as usual.

## 7. Code shape

### 7.1 New files (`src/app/(app)/v/practice/`)

- `practice-codes.ts`: the codes, `isPracticeCode`, `fromPractice`. Shared with the real stations.
- `PracticeRunner.tsx`: the frame (top bar, progress, Your turn, coaching, Pretend scan, Leave, finish and save). Takes a script; owns all state.
- `scripts/desk.tsx`, `scripts/picker.tsx`: each a list of steps: instruction, why, the card to draw (a render function given the run's state and handlers), the expected code(s), coaching for known wrong codes, and how it moves on (scan, tap, timer).
- `scripts/data.ts`: the pretend runner, order, offer and tasks, typed as the real `DeskLookup`, `DeskOrder`, `PickerTask` (and the offer type). If those types change, `tsc` fails, so the practice can't drift silently.
- `PracticeOffer.tsx`: the card (2.1).
- `src/app/api/v/practice/route.ts`, `src/app/(app)/admin/(protected)/assets/practice-sheet/page.tsx`.

### 7.2 Small changes to the real screens

- `DeskStation.tsx`: export `NewOrderCard` and `HandoverModal`; `HandoverModal` gains an optional `practice` prop (passes it to its `ScanInput`, and gives the Pretend scan its expected code); `onAttention`.
- `PickerStation.tsx`: export `OfferCard`; `onAttention`.
- `TaskScreen.tsx`: optional `practice` prop (translate practice codes; Pretend scan for the current step); without it, refuse practice codes (3.2).
- `ScanInput.tsx`: optional `practice` prop (translate) and `pretend` prop (`{label, code, wrongCode?}`: the dashed button and Try a wrong code); without `practice`, refuse practice codes (3.2).
- `VolunteerApp.tsx`: the card, the menu item, the run overlay, `onAttention` wiring; `page.tsx`: `practised`, `hasScript`.
- `VolunteersCard.tsx` + `assets/page.tsx`: the column, pill, chip, Practise again, Practice sheet button; `/api/admin/volunteers`: `practice_reset`, and `remove` clears practice.

### 7.3 Safety: a run never writes kit data

1. The runner and scripts get their handlers from the script only; nothing in `v/practice/**` imports `expo-client` (`postExpo`), the named `postKit` from `ScanInput.tsx` (the file also holds that kit API helper), `corporate-client`, `inventory-client` or `@/lib/push-client`. An ESLint `no-restricted-imports` rule on `src/app/(app)/v/practice/**` enforces it.
2. The real cards it draws are display pieces whose callbacks the run supplies (`onScan`, `onCreate`, `onConfirm`, `onAccept`). Checked 11 Dec: `NewOrderCard`, `HandoverModal`, `TaskScreen`, `TaskCamera`, `OfferCard` and the `ScanInput` component make no request of their own.
3. The run's only request is `POST /api/v/practice`, which writes `kit_practice` alone.
4. Practice codes outside a run are refused on the phone (3.2), so the sheet can't touch real stock.

## 8. Confirmed (11 Dec)

Brainstorm: practice run (not step cards or a tour); all roles, split into Part 1 (Desk + Picker before the rehearsal) and Part 2; camera on a printed sheet plus Pretend scan; offered after install and alerts and in the menu; once practised, gone from their app; admins see who practised (0059); approach C (scripted runner drawing the real cards with pretend data).
Mockup proposals, all confirmed: Leave keeps nothing; coaching on wrong scans; `PRACTICE-` codes answered on the phone at real screens; the real-task bar with Leave practice; a role change re-offers the new role's practice; admin previews run any practice and are never saved; Practised shows the current role, Practise again with an inline confirm, Part 2 roles labelled; the sheet beside the app QR.

## 9. Decided here (say if not)

1. **Not now** hides the card on that phone for that role until the practice is finished (no expiry); the menu item stays.
2. Practice records are **not per event** (section 5).
3. Removing a volunteer clears their practice records.
4. The practice sheet page needs only View on Configuration.
5. Desk script step 3 waits 3 s by itself; nothing to tap.

## 10. What stays the same

The install and alerts steps; the role poll; battery reports and notices; the stations' real behaviour outside a run (apart from refusing practice codes); the support desk staying out of /v (e33f6be); prices, tax and every kit table.

## 11. Checks

1. 0059 test on PGlite (0 failed), then the user applies 0059 and runs the test on production.
2. `npx tsc --noEmit`, `npx eslint --max-warnings=0` on the changed files (the new import rule included), `npx next build --webpack`.
3. Read-only browser checks at http://localhost:3000 (production database): admin preview of both runs end to end with `POST /api/v/practice` mocked; Pretend scan and Try a wrong code on every scan step; a `PRACTICE-` code typed into the real desk and picker screens is refused with no network call; the Volunteers column, pill, chip and the practice sheet page; 390 px.
4. The user, on production with a test volunteer: finish a run (the card and menu item go, Volunteers shows the time), Practise again (the card returns within ~10 s), then remove the test volunteer.
