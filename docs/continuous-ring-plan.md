# Continuous ring (0060) Implementation Plan

> **For agentic workers:** steps use checkbox (`- [ ]`) syntax for tracking. Tick each step when it is done and add a Progress row.

**Goal:** A task offer rings until the picker accepts or declines it. No more 60 s run-out. With the phone locked, the offer re-rings about every 5 s (today every 10 s). With the app open, it chimes every 2 s, as it already does. When an offer has rung for 60 s with no answer, the supervisors get a "Not answered" alert with **Release**, the way out for a lost or dead phone. The picker practice rings the same way: a push about every 5 s until the phone accepts, for 60 s at most.

**Design (approved 11 Dec 2026, in chat):** re-ring every 5 s; ring until answered; practice rings the same; A = a Floor board alert after 60 s unanswered, with Release; B = a unique notification tag per ring, all closed on accept or decline.

**Architecture:** One new migration, `0060_continuous_ring.sql`, replaces six functions and adds one small practice table. Offers get `offer_expires_at = null` (no end). `kit_dispatch` no longer runs offers out. `kit_accept_task` no longer refuses late accepts. `kit_push_sweep` re-rings offers every ~5 s with a new tag each time, and raises the new alert kind `unanswered`. The app shows "Ringing m:ss" in place of the countdown, and shows the new alert kind wherever alerts are drawn. The practice route keeps ringing inside `after()` until the phone says stop, through a practice-only table, so the stop works on whichever server instance takes it.

**Tech stack:** Next.js 16.3 App Router (`after()` from `next/server`; the `maxDuration` route segment config), React 19.2, Supabase Postgres (PL/pgSQL), `web-push` through `src/lib/push.ts`, Dock (`@/components/ds`).

**Docs read for this plan** (`node_modules/next/dist/docs/01-app/03-api-reference/`): `04-functions/after.md` (the callback runs for the route's default or configured max duration), `03-file-conventions/02-route-segment-config/maxDuration.md` (`export const maxDuration = 90` in `route.ts`).

**Testing note:** no JS test runner. SQL: the 0060 test is written first (Task 1) and run on PGlite before and after the migration (Task 2). After the code push, the user applies 0060 to production and runs the test there ("TEST REPORT: 0 failed"). App: per task `npx tsc --noEmit` and `npx eslint --max-warnings=0 <files>`; then `npx next build --webpack`; then read-only browser checks on `http://localhost:3000` as an admin (the **production** database). The user does the phone checks.

**Commit:** one, at Task 9, only after the user's yes and a `git fetch`. The uncommitted Part 2 plan ticks (`docs/v-practice-run-part2-plan.md`) go in the same commit.

Short paths: `kit/…` = `src/app/(app)/admin/(protected)/kit/…`, `v/…` = `src/app/(app)/v/…`.

---

## Ground rules

- Never edit migrations 0001–0059 or their tests. Never use the Supabase MCP for writes. The user applies 0060 and runs its test.
- **Order on production: code first, then 0060.** The new code works on today's database as well: there, offers still run out at 60 s, the card shows "Ringing", and the practice falls back to one ring when the 0060 functions are missing (`PGRST202`). Applying 0060 before the code is live would leave today's offer card with `secondsLeft(null) = 0`, so Accept would be disabled. That's why 0060 waits for the deploy.
- A practice run never writes kit data. The new practice table holds only an email and two times.
- Files stay LF (check with Python, as in earlier plans). No `window.confirm`. Codes are never monospace: add no `font-mono`. The user's email goes into no file, commit or log line.
- Dev server: `http://localhost:3000`, never `127.0.0.1`. It uses the production database, so browser checks are read only. **Never press Start or Pause on the real picker station** (11 Dec: a text-matched click hit the real Start). Click only inside `[role=dialog]` on the practice.
- Other people push to `main`: `git fetch` before the push.

## Choices this plan makes

| | Choice | Why |
|---|---|---|
| A | **No end = `offer_expires_at` null.** The column stays. New offers set it to null, and 0060 sets it to null on any offer standing when it runs. | Every reader already copes with null (the accept check `null < now()` is not true; the dispatcher's run-out matches nothing). Less churn than dropping the column. |
| B | **Re-ring when the last ring is 4 s old or more.** The sweep runs at most every 2 s, so a locked phone hears a ring every 4–6 s ("about every 5 s"). | A 5 s threshold plus the 2 s throttle would give 5–7 s. |
| C | **A tag per ring:** `offer-<task id>-<epoch s>`, and `practice-ring-<n>` for the practice. The picker screen already closes every `offer-…` notification when the offer moves on, and the practice already closes `practice-ring…` on Accept. | Design B: iOS may stay silent when a push replaces one with the same tag. |
| D | **Offer push TTL 10 s** (was 30). | A phone back online after a gap shouldn't get a burst of old rings. |
| E | **Offer push words:** title as today ("New T-shirt task"); body `K-0417 · Desk B. Open the app to accept or decline.` (corporate: `K-0417 Acme.` …). The practice body ends `· practice`. | No seconds left to show. |
| F | **"Not answered" alert** (`kind = 'unanswered'`): raised when an offer has stood for `alert_after_s` (the same setting as over-60 s, default 60). Its `started_at` is the offer's `offered_at`. The alert ends when the task stops being that offer: accepted (`accepted`), declined (`declined`, new value), released (`released`), cancelled (`cancelled`). It goes to the same people as the other alerts: every admin, plus the desk volunteers of an expo order's desk. It rings until Seen, and **Release** works on it (kit_release_task already takes offered tasks: the picker is paused, the task goes to the next free picker). | Design A. One setting for both "too slow" alerts. |
| G | **Its words:** push title `Not answered: T-shirt task of K-0417`; body `Desk B · B4. Ravi hasn't answered: ringing 1:05.` Floor board pill **Not answered**, line "K-0417 · T-shirt task offered to Ravi, not answered", sub-line "Desk B, pigeonhole B4. Offered · 1:05". Desk card pill "1 not answered". | Same shape as the over-60 s alert. |
| H | **The offer card** keeps its place for the timer: `Ringing` with `m:ss` since the offer was made (server clock, as today's countdown). The red colour comes on after 60 s. Accept is no longer disabled at 0. `PickerTask` gains `offeredAt`. | Design point 4. |
| I | **"You were paused" banner** text: "The supervisor took the task back. Tap Start when you're ready again." | After 0060 a run-out no longer happens. |
| J | **The practice ring:** the route rings 10 s after Start, then every 5 s, at most 13 rings (60 s), while `kit_practice_ring_live` says the run hasn't stopped. The phone stops it with `POST /api/v/practice/ring {stop: true}`: on Accept, on Leave, and when the alarm steps unmount. `maxDuration = 90`. Without 0060 (`PGRST202`) it rings once, as today. | Design point 7. A practice that ran over 60 s still coaches "It rang". |
| K | **`kit_practice_rings`:** `email` (key, lower case), `started_at`, `stopped_at`. `kit_practice_ring_start(email)` answers the new `started_at`; `kit_practice_ring_live(email, started_at)` is true while that run is the latest, not stopped and under 75 s old; `kit_practice_ring_stop(email)`. Service role only, RLS on with no policies. | Works on any instance; a new Start ends the old loop. |
| L | **Frozen tests that fail by design after 0060** (they check the 60 s run-out, the 10 s ring or the "N s left" words): list them in Progress after Task 2, as with 0055. They are not edited. | Rule: never edit 0001–0059 tests. |
| M | **Hour stats on the Floor board** don't count "Not answered" (only declined and over-60 s, as today). | Out of the approved design; a later wish if wanted. |

## File map

| File | Change |
|---|---|
| `supabase/tests/0060_continuous_ring_test.sql` | new: the test (Task 1) |
| `supabase/migrations/0060_continuous_ring.sql` | new: the migration (Task 2) |
| `src/lib/expo.ts` | `PickerTask.offeredAt` (both loaders) |
| `src/lib/alerts-shared.ts` | `KitAlert.kind` gains `"unanswered"` |
| `kit/picker/PickerStation.tsx` | `OfferCard` `ringingFor` in place of `secondsLeft`; ringing and Accept no longer tied to a countdown; banner text |
| `kit/AlertCards.tsx` | the line and Release for `unanswered` |
| `kit/floor/FloorBoard.tsx` | list row, desk card counts for `unanswered` |
| `kit/desk/DeskStation.tsx` | the 1 s tick also for an open `unanswered` alert |
| `src/lib/push.ts` | `practiceRing` returns `send(n)` with the tag `practice-ring-<n>` and the new body |
| `src/app/api/v/practice/ring/route.ts` | the ring loop, `stop`, `maxDuration` |
| `v/practice/scripts/AlarmWait.tsx`, `v/practice/scripts/picker.tsx` | stop on Accept, Leave and unmount; `ringingFor` on the practice offer card |
| `docs/continuous-ring-plan.md` | ticks and Progress |

---

## Task 1: The 0060 test (written first)

**Files:** create `supabase/tests/0060_continuous_ring_test.sql`, in the shape of `0059_volunteer_practice_test.sql` (`pg_temp.chk`, one `do` block, error report `TEST REPORT: n failed`, everything rolled back). Test rows use `test0060-…@test.local` and a test event.

Checks:
1. Shape: `kit_alerts` accepts kind `unanswered` and ended_how `declined`; the unique index on (task_id, started_at) for `unanswered`; table `kit_practice_rings` (email, started_at, stopped_at), RLS on, no policies.
2. Dispatch: a new offer has `offer_expires_at` null. An offer made 5 minutes ago (offered_at moved back) is still offered after `kit_dispatch`, and its picker is still active.
3. Accept: that 5-minute-old offer is accepted (`ok`).
4. Sweep, offers: the first sweep sends one `offer` push per subscription, with a tag starting `offer-<task id>-`, ttl 10 and a body ending "accept or decline."; a sweep 1 s later (forced) sends none for it; with `offer_rung_at` moved back 4 s, the next forced sweep sends one with a different tag.
5. Sweep, alert: an offer standing `alert_after_s` raises one `unanswered` alert (`started_at = offered_at`); a second sweep raises no second one; its text has "Not answered" and "hasn't answered"; `kit_alerts_open` lists it.
6. Alert ends: accepted → `accepted`; declined → `declined`; cancelled → `cancelled`.
7. Release: `kit_alert_release` on an open `unanswered` alert queues the task, pauses the picker, ends the alert `released`; on an ended one: "The task has already moved on".
8. Practice rings: start answers a time; live true; stop; live false; a second start makes the first run's time not live; a run 76 s old is not live; an empty email is refused.
9. Rights: every new or replaced function is service role only.

- [x] **Step 1:** Write the test.
- [x] **Step 2:** Run it on PGlite with migrations up to 0059 (the runner in an earlier scratchpad, as in `docs/access-management-plan.md`). It must fail (functions missing).

## Task 2: Migration 0060, then PGlite to 0 failed

**Files:** create `supabase/migrations/0060_continuous_ring.sql` (`begin; … commit;`, safe to re-run, header in the style of 0053 and 0056 listing what it replaces).

1. `kit_alerts`: drop and re-add the kind check (`declined`, `overdue`, `unanswered`) and the ended_how check (+ `declined`); `create unique index if not exists kit_alerts_unanswered_idx on kit_alerts (task_id, started_at) where kind = 'unanswered'`.
2. `kit_practice_rings` and its three functions (choice K).
3. `kit_dispatch`: 0056's, with the run-out block (`with expired as … update kit_pickers …`) removed, and both offers setting `offer_expires_at = null`. Then `update kit_tasks set offer_expires_at = null where status = 'offered'`.
4. `kit_accept_task`: 0030's without the "Too late" check.
5. `kit_alert_text`: 0053's, plus the `unanswered` branch (choice G).
6. `kit_push_sweep`: 0053's, with (a) alert end for `unanswered` (choice F's mapping: task offered with the same `offered_at` = still open; else accepted / done → `accepted`, queued → `declined` when the alert's picker is in `declined_by` and the picker is still active, `released` otherwise, cancelled → `cancelled`); (b) the `unanswered` insert (offered `alert_after_s` ago or more, offered in the last 2 hours, `on conflict … do nothing`); (c) offers ring with no end and the 4 s threshold (choice B), the tag, TTL and words of choices C–E, and `offer_rung_until = null`; (d) step 5 (rang out) kept as is: with no end it never sends, and still clears `offer_rung_to`.
7. `kit_alert_release`: `overdue` as today; `unanswered` when the task is still `offered` with `offered_at = started_at`; log "… (not answered)".
8. `kit_alerts_open`: also lists `unanswered` alerts until they end.
9. Rights for every new or replaced function (revoke from public, anon, authenticated; grant to service_role).

- [x] **Step 1:** Write the migration.
- [x] **Step 2:** PGlite: 0001–0060, then the 0060 test → `TEST REPORT: 0 failed`. Run it twice (re-run safe).
- [x] **Step 3:** PGlite: run the frozen tests 0030–0059 after 0060 and list the ones that now fail by design, each with the check that fails (choice L).

## Task 3: Types and loaders

- [x] `src/lib/expo.ts`: `PickerTask` gains `offeredAt: string | null` (doc: "When the offer was made: the card's Ringing timer (0060)"), filled in both loaders from `task.offered_at` (select it where it isn't selected yet). `offerExpiresAt` stays (null after 0060).
- [x] `src/lib/alerts-shared.ts`: `kind: "declined" | "overdue" | "unanswered"`; the doc of `startedAt` adds "Not answered: when the offer was made."
- [x] `tsc` shows every place that switches on the kind; fix none yet beyond what Tasks 4–5 do.

## Task 4: The picker screen

- [x] `OfferCard`: prop `ringingFor: number` (seconds) replaces `secondsLeft`. The right column shows `m:ss` (`tabular-nums`, no `font-mono`) over "Ringing"; red (`text-[#D92D20]`) from 60 s. Accept is disabled only while `busy`.
- [x] `PickerStation`: `ringingFor` = seconds from `offeredAt` to the server-corrected now (as `secondsLeft` uses `now + offset`; 0 when null). `useRinging(!!offered && !busy)`. The 1 s tick stays while offered. Remove `secondsLeft` when nothing uses it.
- [x] Banner text (choice I).

## Task 5: Alerts in the boards

- [x] `AlertCards.tsx`: `alertLine` for `unanswered`: "{who} hasn't answered: ringing {elapsed}"; Release also on an open `unanswered` alert, with the confirm line as today.
- [x] `FloorBoard.tsx`: in the list, pill **Not answered** and the lines of choice G; Release as for over-60 s. In the desk cards, count `unanswered` with the red ones ("1 not answered"), note "T-shirt task of K-0417 offered to Ravi for 1:05". Leave the hour stats as they are (choice M).
- [x] `DeskStation.tsx`: the 1 s tick also while an `unanswered` alert is open.

## Task 6: The practice ring

- [x] `push.ts` `practiceRing`: `send(n: number)` sends with tag `practice-ring-<n>` and body `K-0417 · Desk B. Open the app to accept or decline · practice`; keeps the log line of 4a4453b (`practice ring <n>: <host> ok|gone|failed`).
- [x] `route.ts`: `export const maxDuration = 90`. Body `{ stop: true }` → `kit_practice_ring_stop(email)` → `{ ok: true }`. Otherwise, as today, then `kit_practice_ring_start(email)`; in `after()`: wait 10 s, then up to 13 times: if `kit_practice_ring_live(email, started)` is false, stop; `send(i)`; wait 5 s. When start answers `PGRST202`, ring once (today's way). Dashboard users and non-pickers as today.
- [x] `AlarmWait.tsx` / `picker.tsx`: a `stopRing()` helper (fire-and-forget `POST {stop: true}`, never in a preview) called on Accept (next to `closeNotifications("/v", "practice-ring")`), on Leave, and when the run leaves steps 2–3 without Accept. The practice OfferCard gets `ringingFor` = seconds since the ring step began (`ctx.now - ctx.since`).

## Task 7: Whole checks and build

- [x] `npx tsc --noEmit`; `npx eslint --max-warnings=0` on every changed file; LF check on every changed or new file; the practice safety sweep (no kit API client in `v/practice/**`).
- [x] `npx next build --webpack` exits 0.

## Task 8: Browser checks (read only, localhost, admin)

- [x] `/v?as=picker` practice preview: step 2 → step 3 after ~10 s, offer card shows "Ringing 0:0x" counting up, no `/api/v/practice/ring` request (preview), Accept works, run to the end, no console errors.
- [x] Floor board and a desk screen render with today's alerts (no `unanswered` on production until 0060); no console errors. A 390 px width check of the practice offer card.
- [x] Never Start or Pause the real picker station.

## Task 9: Commit and push (after the user's yes)

- [x] `git fetch`; commit the files of the map plus `docs/v-practice-run-part2-plan.md`; push; wait for the deploy to be READY.
- [x] Then the user applies 0060 on production and runs `0060_continuous_ring_test.sql` → "TEST REPORT: 0 failed".

## Task 10: Phone checks (the user)

- [x] First, the iPhone must take pushes at all (the open problem from push 1; the 4a4453b log line shows why).
- [ ] Practice on the iPhone, phone locked: a ring about every 5 s until you open the app and Accept; then no more rings and no banners left.
- [ ] A real offer on a test picker: locked, rings every ~5 s past 60 s; at 60 s the Floor board shows "Not answered" and admins' phones ring; Release pauses the picker and the task moves on; Decline and Accept each stop the ring.

## Progress

| Date | What |
|---|---|
| 2026-12-11 | Plan written. |
| 2026-12-11 | Plan approved. Task 1: test written; on PGlite before 0060 it fails (kit_practice_ring_start missing). |
| 2026-12-11 | Task 2: 0060 written; PGlite 0001–0060 + seed + test: TEST REPORT: 0 failed (28 checks); re-applied 0060 and ran the test again: 0 failed. One test fix on the way: two practice starts in a row got the same clock time on PGlite (10 ms pause added). |
| 2026-12-11 | Task 2 Step 3: frozen tests 0030–0059 after 0060 vs before: only 0030 changes (16 → 18 failed), by design: "lapsed picker can no longer accept" and "lapsed picker paused and freed" (the 60 s run-out is gone). 0053's test can't run since 0055 (no free pigeonhole at TY), as before. All others as before. |
| 2026-12-11 | Task 3: `PickerTask.offeredAt` (both loaders), `KitAlert.kind` + unanswered; the practice data got `offeredAt: null`. `src/lib/expo.ts` was CRLF in the working tree: written back LF. |
| 2026-12-11 | Task 4: OfferCard `ringingFor` (m:ss over "Ringing", red from 60 s; its old `font-mono` dropped), Accept disabled only while busy, ringing not tied to a countdown, banner "The supervisor took the task back". Also the practice step 3 "why" (it no longer passes to the next picker): "Accept it quickly: it rings until you accept or decline, and after a minute the supervisor is told." |
| 2026-12-11 | Task 5: AlertCards, FloorBoard (list row, desk cards; the Waiting issue's "or let it lapse" dropped), DeskStation tick. CorpBoard, TV and floor-board.ts stats need nothing (choice M). |
| 2026-12-11 | Task 6: push.ts `send(n)` with `practice-ring-<n>`, TTL 10, the new body; `practiceRingStart/Live/Stop`; route loop (`maxDuration = 90`, 10 s then 13 rings 5 s apart while live; one ring before 0060); AlarmWait `stopRing()` / `RingStopper` (a 500 ms delayed stop so React's dev remount doesn't stop it); Accept calls `stopRing()`. |
| 2026-12-11 | Task 7: tsc 0; eslint 0 on every changed file; LF [] on all 15; practice safety: the only fetches are /api/v/practice and /api/v/practice/ring, no kit API client in v/practice; `next build --webpack` exit 0. |
| 2026-12-11 | Task 8 (Claude in Chrome, localhost:3000, admin; a dev server from this repo was already running on 3000 and was used, not stopped): /v?as=picker practice preview: Begin, practice Start (clicks inside `[role=dialog]` only) → step 2 → ~10 s → step 3 "Admin preview: the task rings in the app only.", offer card "0:07 Ringing" counting up; at 1:07 the timer is red and Accept is enabled; Accept → step 4; Leave on step 3 closes the run. No /api/v/practice* request in either run (85 other /api requests recorded: tracking on). The real station stayed "You're paused" throughout. Floor board (Needs attention, Desks) renders; no console errors. 390 px: the practice step 3 fits (scrollWidth 388 = clientWidth). The "Not answered" row needs 0060 and an unanswered offer on production: checked in Task 10. |
| 2026-12-12 | Task 9 Step 1: pushed 6c47894 (rebased onto 8cbb966, which touched none of these files); deploy dpl_615h5t9jPrdMBwswF7CcLKxQ7ByF READY, aliased to www.tgcg.run. Next: the user applies 0060 on production and runs its test. |
| 2026-12-12 | Task 9 Step 2: the user applied 0060 on production and ran 0060_continuous_ring_test.sql: TEST REPORT: 0 failed. Task 9 done. Next: Task 10 phone checks (the user). |
| 2026-12-12 | Task 10 Step 1: the iPhone takes pushes again. kit_push_subs has two iPhone rows (app v, web.push.apple.com, saved 9 Dec and 11 Dec, 0 fails). The practice try (phone locked, 11:16:47–11:17:49 UTC): Vercel logs "practice ring 1" to "practice ring 12", about 5.6 s apart, each "web.push.apple.com ok, web.push.apple.com ok", then no more; the lock screen showed the stacked "New T-shirt task" banners. The user's ask after it: a call-like ring (or a long SOS sound) instead of one standard chime per push. |
