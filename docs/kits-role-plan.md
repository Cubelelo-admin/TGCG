# Kits role (0064) Implementation Plan

> **For agentic workers:** steps use checkbox (`- [ ]`) syntax for tracking. Tick each step when it is done and add a Progress row.

**Goal:** a new volunteer role, **Kits**, for the people who make kits. Make kits leaves the Inbound screen on the phone (Inbound keeps Create, Put away and Stock) and becomes the Kits screen, with the same steps, the same "Print labels" flow, the printer pop-up and the notification bell. The admin Inventory page keeps Make kits. The Kits practice run is today's kit-build part of the Inbound practice; the Inbound practice drops it. Kits is a role on the Volunteers page and shows on the floor board.

**Design:** `docs/short-codes-design.md` section 7 (approved 14 Dec 2026). Part 2 of 3: 0063 is live (cf763eb); 0065 SUPERHERO in files gets its own plan. Target: live by **16 Dec evening**, when boxes are first made.

**Architecture:**
- **The database only needs to allow the role.** 0064 widens two check constraints (`admin_allowlist_role_check`, `kit_practice_role_check`) and redefines `kit_practice_finish` / `kit_practice_reset` with `kits` in their role list. The kit build functions (0050) never check a role: the API does, so no kit function changes.
- **The API decides who may make kits.** In `src/app/api/admin/kit/inventory/route.ts` a new `KITS` action set; the `INBOUND` set loses the `kit-build-*` actions (choice C).
- **The Kits screen reuses what exists.** A new `KitsStation.tsx` loads the same `inbound-board` (items + Retail board) and draws the existing `MakeKits` component; it is a thin wrapper, like `InboundStation` is around its views.
- **The Kits practice is the Inbound practice's steps 7–10, moved** into `practice/scripts/kits.tsx`; the Inbound script keeps steps 1–5 and its Done.

**Tech stack:** Supabase Postgres (plpgsql, service role only), Next.js 16.3 App Router, React 19.2, Dock design system, zod in route handlers.

**Testing:**
- **SQL:** the 0064 test is written first (Task 1) and run on PGlite before the migration (it must fail on the `kits` checks) and after (0 failed). Runner: `node C:/Users/USER/AppData/Local/Temp/claude/s/922161602591/scratchpad/run2.mjs supabase/migrations C:/Users/USER/AppData/Local/Temp/claude/s/922161602591/scratchpad/seed.sql supabase/tests/0064_kits_role_test.sql`. The 0058 and 0059 tests are run too, to show no new failures.
- **App:** per task `npx tsc --noEmit` and `npx eslint --max-warnings=0 <files>`; then `npx next build --webpack`; then read-only browser checks on `http://localhost:3000` (Task 10).

**Production today (read 15 Dec):** roles in use admin 3, picker 5, inbound 1, print 1; no Inbound practice records; `admin_allowlist_role_check` and `kit_practice_role_check` are the 0058 / 0059 lists.

**Deploy order (choice L): 0064 first, then the push.** 0064 only widens what is allowed, so the live code keeps working with it. The new code without 0064 would fail to save a Kits volunteer. So on production: apply 0064, run its test, push right away.

Short paths: `kit/…` = `src/app/(app)/admin/(protected)/kit/…`, `practice/…` = `src/app/(app)/v/practice/…`, `assets/…` = `src/app/(app)/admin/(protected)/assets/…`.

---

## Ground rules

- Never edit migrations 0001–0063 or their tests. Claude makes no Supabase write without the user's explicit yes.
- Files stay LF: check with Python; edit with Python `newline=''` where a file is CRLF.
- No `window.confirm`. Codes are never monospace.
- The user's email goes into no file, commit or SQL: the test uses `test0064@example.invalid`.
- Dev server `http://localhost:3000` (never `127.0.0.1`) reads production: browser checks are read only (no Start, no Print, no Save; practice runs only as an admin preview, which is never saved).
- `git fetch` before the commit; ask before commit and again before push. Never commit `.env.local`, `.mcp.json`, `.taste-skill/`, `shots/`, `.playwright-mcp/`, `AGENTS.md`, `CLAUDE.md`.

## Choices this plan makes (letters for your answer)

| | Choice | Why |
|---|---|---|
| A | **The Kits screen has two steps: Make kits and Put away** (the user's answer, 15 Dec). Make kits is the Start card ("N made of M needed · How many kits? · Start"), then the open build. **Put away takes kit boxes only**: KIT-n, then a location (normally KIT), the same two scans as Inbound; any other code is refused with "Kits puts away kit boxes only (KIT-1, KIT-2…)", on the phone and on the server. Inbound's Put away still takes kit boxes too. | The kit maker has the box in hand: nobody waits for Inbound. |
| B | **No new API action for the screen:** `KitsStation` loads `inbound-board` (items and the Retail board; no runner data) every 30 s, like Inbound. | The board already has everything Make kits needs. |
| C | **Rights on the API:** role `kits` may call `inbound-board`, `kit-build`, `kit-build-start/-source/-add/-undo/-finish/-cancel`, `print-stations`, `print-status`, `print-send` (see D), and `stock-lookup` / `stock-place` **for a KIT-n box only** (choice A). Role `inbound` **loses** the `kit-build-*` actions. Admins keep everything; staff stay on their level (Inventory Edit). | "Make kits leaves Inbound": the server agrees with the screen. |
| D | **Reprint on the Kits phone:** the kit boxes just made are listed with a **Reprint** button each (the existing `MadeList` with `onReprint`), and Put away's "Reprint a label" works for kit boxes. A Kits volunteer's `print-send` is refused unless every code is a kit box (`KIT-n`); if labels didn't go, the banner says "Reprint them below" instead of "from Put away". | Today a failed kit label is reprinted from Inbound's Put away, which the Kits screen no longer has. |
| E | **Bell and printer:** Kits joins the screens that print (`prints` in VolunteerApp): the bell in the header, "Printer X · Change" in the account menu, the "Pick the printer" pop-up when none is saved. | Design §7. |
| F | **Alerts:** Kits is like Inbound: the alerts step can be skipped (Not now). Only Picker and Desk must turn alerts on. | Nobody rings a kit maker. |
| G | **Words:** header "Kits"; Volunteers role option "Kits (makes kit boxes)", pill "Kits"; "What each role sees": "Kits · Retail stock boxes and kit builds." Admin preview switcher gets "Kits" after "Inbound". | Short, like the other roles. |
| H | **Practice runs.** **Kits** (about 3 min): build MK-0007 is waiting for bottles → scan Retail box WB-3 (T-M-3 is refused as Corporate) → take 40 → kit box size 10 → 4 kit boxes → Done, with the "when it doesn't go like this" lines for weighed items, Undo last and Cancel build. Then (choice A) **Put away**: open Put away, scan KIT-1, then the KIT location → Done. About 4 min. **Inbound** (about 3 min): Create 3 boxes → labels → Put away T-M-1 at TSHIRT → Done; its offer, intro and outline lose "kit build"; no Make kits tab in its tabs. *Alternative:* the Kits practice starts with its own Start (type 40, Start) before the bottles. | Design §7: the practice is the kit-build part of today's Inbound practice. Moving the steps keeps them as tested. |
| I | **Practice sheet:** a new **Kits** page with WB-3 (`PRACTICE-SB-BOTTLE`, moved off the Inbound page), and two new codes for the put away: kit box KIT-1 (`PRACTICE-KIT-1`) and location KIT (`PRACTICE-LOC-KIT`); the Inbound page keeps the new box and TSHIRT, its line becomes "Inbound: the new box → TSHIRT." | One page per role, as now. |
| J | **Practice records stay:** an Inbound practice finished before 0064 stays finished (production has none); 0064 deletes nothing. | Nothing to clear. |
| K | **Floor board:** the battery alert names the role in words ("Kits", "Inbound"…) instead of the raw role; the Corporate floor board's **Kit making** section lists **every** open build ("MK-0007 · Ravi", one per line) instead of the first, and "at Kits" becomes "at KIT" (the 0063 location). | Design §7 "see it on the floor board"; several kit makers can each have a build open. |
| L | **0064 is constraints + the two practice functions**, safe to re-run, service role only; applied on production **before** the push. | See Deploy order. |
| M | **No role is moved by the migration:** the inbound volunteer stays Inbound. After the push you set the kit makers to Kits on Configuration → Volunteers. | People are your call. |

## File map

| File | Change |
|---|---|
| `supabase/tests/0064_kits_role_test.sql` | new (Task 1) |
| `supabase/migrations/0064_kits_role.sql` | new (Task 2) |
| `src/lib/admin-auth.ts` | `VolunteerRole` and `VOLUNTEER_ROLES` + `kits` |
| `src/app/api/admin/volunteers/route.ts` | zod role enum + `kits` |
| `assets/VolunteersCard.tsx` | role option, label, tone, "sees" line |
| `src/app/api/admin/kit/inventory/route.ts` | `KITS` set, `INBOUND` without `kit-build-*`, kit-box-only `print-send` for Kits, header comment |
| `kit/kits/KitsStation.tsx` | new: loader, printer, steps Make kits + Put away (`MakeKits`, `PlaceView` kit boxes only) |
| `kit/inbound/MakeKits.tsx` | optional `onReprint` for the made list; banner wording prop |
| `kit/inbound/InboundViews.tsx` | `STEPS.volunteer` without Make kits |
| `kit/inbound/InboundStation.tsx` | comment only |
| `src/app/(app)/v/VolunteerApp.tsx` | `ROLE_TITLE.kits`, `prints`, render `KitsStation` |
| `practice/scripts/kits.tsx` | new: the Kits practice |
| `practice/scripts/inbound.tsx` | steps 6–9 out, words |
| `practice/scripts/index.ts` | `kits` |
| `src/lib/practice-shared.ts` | `PRACTICE_ROLES` + `kits`; `SHEET_PAGES` + Kits |
| `practice/practice-codes.ts` | WB-3 code to the Kits sheet page |
| `assets/practice-sheet/page.tsx` | Kits page words; Inbound line |
| `kit/floor/FloorBoard.tsx` | battery alert role words |
| `src/lib/corp-board.ts`, `kit/floor/CorpBoard.tsx` | every open build; "at KIT" |

---

## Task 0: Commit the 0063 plan ticks (before Task 1)

- [x] **Step 1:** `git fetch`; ask the user to commit `docs/short-codes-plan.md` (Tasks 16–18 ticks, two Progress rows) on its own, then push (ask again).

## Task 1: 0064 test, written first

`supabase/tests/0064_kits_role_test.sql`, the same frame as 0061 (pg_temp.chk, one `do` block, everything rolled back by the final `raise exception 'TEST REPORT: …'`). Checks:

- [x] **Step 1:** shape: `admin_allowlist_role_check` lists admin, staff, desk, picker, handover, restock, inbound, **kits**, print, tv; `kit_practice_role_check` lists desk, picker, handover, restock, inbound, **kits**, print, tv.
- [x] **Step 2:** `admin_allowlist`: an insert of `test0064@example.invalid` with role `kits` (level null) is accepted; role `bogus` is refused; `staff` without a level is still refused (0058's level check untouched).
- [x] **Step 3:** `kit_practice_finish(test0064…, 'kits')` answers ok with finishedAt and stores one row; `' KITS '` is trimmed and lower-cased to the same row; `kit_practice_reset(…, 'kits')` answers cleared true, then false; `'bogus'` is refused by both with "Not a volunteer role"; every older role is still accepted by finish.
- [x] **Step 4:** rights: `service_role` may execute both functions; `anon` and `authenticated` may not.
- [x] **Step 5:** run on PGlite **before** the migration exists: expect failures on the `kits` checks only (shape, the kits insert, the kits finish).

## Task 2: 0064 migration

`supabase/migrations/0064_kits_role.sql`, `begin; … commit;`, safe to re-run:

- [x] **Step 1:** drop and re-add `admin_allowlist_role_check` with `kits`; drop and re-add `kit_practice_role_check` with `kits`.
- [x] **Step 2:** `create or replace` `kit_practice_finish` and `kit_practice_reset`: 0059's bodies with `kits` in the role list; revoke from public, anon, authenticated; grant to service_role.
- [x] **Step 3:** PGlite: the 0064 test → `TEST REPORT: 0 failed`. The 0058 and 0059 tests: same result as without 0064.

## Task 3: The role in code

- [x] **Step 1:** `admin-auth.ts`: `kits` in `VolunteerRole` and `VOLUNTEER_ROLES` (after inbound). tsc then lists every `Record<VolunteerRole, …>` to fill.
- [x] **Step 2:** volunteers route enum; VolunteersCard option, label, tone, "sees" line (choice G).

## Task 4: API rights (choices C, D)

- [x] **Step 1:** `KITS` set; `INBOUND` without the six `kit-build-*` actions and `kit-build`; `allowed()` gets `role === "kits"`.
- [x] **Step 2:** `print-send` from a Kits volunteer: refused ("Kits reprints kit box labels only") unless every ref is a stock-box code starting `KIT-` and kind is `stock_box`. `stock-lookup` and `stock-place` from a Kits volunteer: refused ("Kits puts away kit boxes only (KIT-1, KIT-2…)") unless the code / box is `KIT-n`; the location is checked by the function as for Inbound.
- [x] **Step 3:** header comment; tsc, eslint.

## Task 5: The Kits screen

- [x] **Step 1:** `MakeKits`: optional `onReprint(code)`; when given, the made list shows Reprint per box and the not-sent banner says "Reprint them below".
- [x] **Step 2:** `kit/kits/KitsStation.tsx`: `inbound-board` loader with Loading / Can't reach / migration states as in InboundStation; `usePrinter` with `ensure`; `PrintPicker` when the printer isn't managed; a SegmentedControl with Make kits and Put away (choice A); `MakeKits` (phone layout, `isAdmin` for an admin preview's Open builds); `PlaceView` whose lookup refuses a non-KIT code on the phone before asking the server; reprint through `print-send` kind `stock_box`.
- [x] **Step 3:** `InboundViews.STEPS.volunteer`: Create, Put away, Stock. The admin steps keep Make kits.
- [x] **Step 4:** `VolunteerApp`: `ROLE_TITLE.kits = "Kits"` after inbound; `prints` includes kits; `{view === "kits" && <KitsStation … />}`. tsc, eslint.

## Task 6: Practice runs (choices H, I)

- [x] **Step 1:** `practice/scripts/kits.tsx`: `KITS_SCRIPT` with role `kits`, steps from inbound 7, 8, 9, then open Put away, scan KIT-1, scan KIT (pretend codes `PRACTICE-KIT-1`, `PRACTICE-LOC-KIT`; any other code coached), and a Done (made list + the build lines of "when it doesn't go like this"); `OpenBuild` with the same pretend answers (`kitAct` moves over), no tabs.
- [x] **Step 2:** `inbound.tsx`: steps 1–5 + Done; step 3 still asks for Put away; the tabs are `STEPS.volunteer` (no Make kits); offer, intro, outline, minutes 3, Done lines without builds.
- [x] **Step 3:** `index.ts` + `PRACTICE_ROLES` + `SHEET_PAGES` (Kits after Inbound); `practice-codes.ts` WB-3 to `["kits"]`; practice sheet `PAGE.kits` and the Inbound line.
- [x] **Step 4:** tsc, eslint.

## Task 7: Floor board (choice K)

- [x] **Step 1:** `FloorBoard.tsx` battery alert: role words from one small map (Kits, Inbound, Restock, Handover, Print, TV).
- [x] **Step 2:** `corp-board.ts`: `openBuilds: { code, by }[]`; `CorpBoard.tsx` one row per open build ("None" when none); "at KIT". tsc, eslint.

## Task 8: Sweep

- [x] **Step 1:** grep for "Make kits", "kit build", "Inbound" in `/v` words and comments (REPRINT_WHERE, InboundTab comment, CorpBoard) and fix what is now wrong.

## Task 9: Whole checks

- [x] **Step 1:** `npx tsc --noEmit`; `npx eslint --max-warnings=0` on every touched file; `npx next build --webpack`; every touched file LF (Python).

## Task 10: Browser checks, read only (localhost:3000)

Before 0064 is on production the screens draw but saving a Kits volunteer would fail: nothing is saved anyway.

- [x] **Step 1:** `/v?as=kits`: header "Kits", bell, account menu "Printer …"; the Start card with made / needed. No Start. Put away: typing `T-M-1` is refused on the phone with the kit-boxes-only words (no server write).
- [x] **Step 2:** `/v?as=inbound`: Create, Put away, Stock; no Make kits.
- [x] **Step 3:** Inventory → Inbound tab: Make kits still there with Open kit builds.
- [x] **Step 4:** Configuration → Volunteers: the role select lists Kits; "sees" line. No Save.
- [x] **Step 5:** practice runs as admin preview (never saved): Kits through to Done; Inbound through to Done (no kit steps). Practice sheet `?role=kits` and `?role=inbound`.
- [x] **Step 6:** floor board: Kit making section ("None" or the open builds), "at KIT".

## Task 11: Production, commit, push

- [x] **Step 1:** the user applies `0064_kits_role.sql` in the SQL editor and runs `supabase/tests/0064_kits_role_test.sql` (expected `TEST REPORT: 0 failed`), or says yes for Claude to run both through the Supabase connector.
- [x] **Step 2:** `git fetch`; ask to commit: code, 0064 + test, this plan. Ask again, then push; check the Vercel deploy is READY.
- [ ] **Step 3:** the user sets the kit makers to Kits on Configuration → Volunteers.

## Task 12: Phone check (the user)

- [ ] **Step 1:** a Kits volunteer's phone: practice run, then a real small build on 16 Dec evening (labels print on P1, Reprint works, bell shows the result). An Inbound phone: no Make kits.

---

## Progress

| Date | Task | Note |
|---|---|---|
| 2026-12-15 | Plan | APPROVED, all recommended except A: Kits gets its own Put away for kit boxes only (H and I follow: the Kits practice puts KIT-1 away). Task 0: plan ticks committed 554e77b (not pushed). Written for approval. Production read: roles admin 3 / picker 5 / inbound 1 / print 1; no Inbound practice records. |
| 2026-12-15 | 1–2 | 0064 test written first: 8 failed on PGlite before the migration, all on kits. With 0064: 0064 test 0 failed; 0058 and 0059 tests 0 failed (same as without it). |
| 2026-12-15 | 3–8 | Role in admin-auth, volunteers API, Volunteers card; API KITS set + kitsRefusal (look up, put away, reprint: KIT-n only; codes.ts isKitBox / KIT_BOXES_ONLY), INBOUND without kit builds; KitsStation (Make kits + Put away kitsOnly; PlaceView kitsOnly words and phone refusal; MakeKits onReprint, phone MadeList Reprint rows); VolunteerApp (title, bell, screen); practice: kits.tsx (7 steps), inbound.tsx (6 steps), PRACTICE-KIT-1 / PRACTICE-LOC-KIT, sheet Kits page; floor board battery role words, every open build, kit boxes put away count. tsc and eslint clean, all files LF. |
| 2026-12-15 | 9 | tsc clean, eslint clean on every touched file, `npx next build --webpack` compiled (exit 0), all files LF. |
| 2026-12-15 | 10 | Read-only checks on localhost against production (before 0064): /v?as=kits header Kits, bell, "Printer T1 · Change", Start card "0 made of 5,451 needed" (no Start); Put away: T-M-1 refused on the phone ("Kits puts away kit boxes only…"); /v?as=inbound steps Create, Put away, Stock; Kits practice (admin preview, left before Finish): 7 steps, WB-3 → Take 40 → size 10 → made list with Reprint → Put away (wrong code refused, KIT-1, KIT) → Done; Inbound practice 6 steps, ends "T-M-1 put away at TSHIRT"; practice sheet ?role=kits (WB-3, KIT-1, KIT); Inventory Inbound tab keeps Make kits; Volunteers role filter lists Kits; Corporate floor board Kit making: Open build None, Kit boxes put away 0. Nothing saved. |
| 2026-12-15 | 11 (Step 1) | At the user's word, Claude applied 0064 on production (Supabase connector) and ran its test: TEST REPORT: 0 failed (17 checks). No test rows left. |
| 2026-12-15 | 11 (Step 2) | Committed ed915ae and pushed (with 554e77b) at the user's "commit and push"; Vercel production deploy READY. |
