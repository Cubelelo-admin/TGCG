# Series BIB files, Fill a file, SUPERHERO BIBs in files (0065) Implementation Plan

> **For agentic workers:** steps use checkbox (`- [ ]`) syntax for tracking. Tick each step when it is done and add a Progress row.

**Goal:**
- **BIB files are series of blank files:** FA-1…FA-10, then FB-1…FB-10, FC-…, and so on. The number of files per series is set on Inventory → Storage (default 10). Any race can go in any series.
- **Fill a file decides what a file holds** (new Inbound step): scan the file label (FA-3), then its **first and last BIB**. The range must be one race (42K, 21K, 10K, 6K, Other) and span at most 100 numbers. That range is now what FA-3 holds. Then the file goes into a BIB box, and the box to a location, as today (0063 Put away).
- **SUPERHERO BIBs go in files too:** scan an empty file, then the **common SUPERHERO QR**: the screen switches to SUPERHERO and asks **how many** went in. That file holds SUPERHERO BIBs only.
- **The picker picks them:** "FC-4 · 2 SUPERHERO BIBs": scan the file, then the SUPERHERO BIB once per child, then the pigeonhole. Corporate pickers take theirs from SUPERHERO files too.
- **The desk drops them:** handover is pigeonhole (A-3) → kit stack (A-0) once per kit → runner's QR. KID- stacks, the floor board's SUPERHERO column, the SUPERHERO restock alert and its label kind go.

**Design:** `docs/short-codes-design.md` §5–6 (approved 14 Dec 2026) with the user's answers of 15 Dec: Fill a file with first and last BIB; SUPERHERO typed count; series files any race can use, one race per file, files per series set on Inventory (default 10); a file holds what its fill says; SUPERHERO in any file; span at most 100 numbers; one race = Competitive and Non Competitive together. **This replaces 0063's rule that a file's code comes from its race and BIB number** (FA = 42K, FA-2 = 42101–42200). Part 3 of 3: 0063 (cf763eb) and 0064 (ed915ae) are live. Target: **live 17 Dec**; expo 18 Dec.

**Production today (read 15 Dec, read only):** 5,544 paid runners: 42K 135 (42001–42135), 21K 536, 10K 842, 6K 3,938 (60001–63938), 83 children (SUPERHERO), no Other BIBs; Competitive and Non Competitive BIBs are interleaved in each race. The SUPERHERO code is **not learned yet** (it is TGCG-SUPERHERO-BIB; 0065 learns it). KID-A/B/C at 0; no SH- boxes; **no BIB file put away yet**; no BIB boxes; no open orders. Folder size 100. About 60 files are needed: 6 series of 10.

**Architecture:**
- **A file's content lives in a new table `kit_bib_file_fills`** (event, file code, race, first BIB, last BIB, count or SUPERHERO, by, at), one row per filled file. Codes no longer carry the race, so the 0063 helpers that work a file out from a BIB number (`kit_bib_folder_code`, `kit_bib_file_range`, `fileRange`, `fileRace`) stop being used.
- **A runner's file = the filled file whose race and range hold their BIB** (`kit_bib_bin`), else **"not in a file yet"** (bin `NO-FILE`; `kit_order_lines.bin_code` can't be empty). A fill points the waiting BIB lines of open orders at the new file.
- **A child's SUPERHERO BIB becomes an order line** (kind `superhero`, bin = a SUPERHERO file), so the order gets a `superhero` picker task through the existing `kit_create_order` loop. `heroes_by_runner` stays as a column and is written 0.
- **`kit_expo_handover` keeps its 8 inputs** and ignores the two SUPERHERO ones, so a desk screen still open from before the push keeps working.

**Tech stack:** Supabase Postgres (plpgsql, service role only), Next.js 16.3 App Router, React 19.2, Dock design system, zod in route handlers.

**Testing:**
- **SQL:** the 0065 test is written first (Task 1) and run on PGlite before the migration (it must error on the missing table) and after (0 failed). Runner: `node C:/Users/USER/AppData/Local/Temp/claude/s/922161602591/scratchpad/run2.mjs supabase/migrations C:/Users/USER/AppData/Local/Temp/claude/s/922161602591/scratchpad/seed.sql supabase/tests/0065_superhero_files_test.sql`. The 0064 test is run with 0065 too: no new failures.
- **App:** per task `npx tsc --noEmit` and `npx eslint --max-warnings=0 <files>`; then `npx next build --webpack`; then read-only browser checks on `http://localhost:3000` (Task 13).

**Deploy order (choice S): 0065 first, then the push right away.** With 0065 and the old code, for the few minutes in between: the desk still works (no order has SUPERHERO BIBs on `heroes_by_runner` any more); old Inbound screens can't put a file away (it isn't filled); nobody picks before 18 Dec. The new code without 0065 would fail on Fill a file.

**Before 0065 is live: don't put BIB files away** (choice Q). A file put away under the 0063 codes means something else under 0065; the migration stops if one exists.

Short paths: `kit/…` = `src/app/(app)/admin/(protected)/kit/…`, `inventory/…` = `src/app/(app)/admin/(protected)/inventory/…`, `labels/…` = `src/app/(app)/admin/(protected)/labels/…`, `practice/…` = `src/app/(app)/v/practice/…`.

---

## Ground rules

- Never edit migrations 0001–0064 or their tests. Claude makes no Supabase write without the user's explicit yes.
- Files stay LF: check with Python; edit with Python `newline=''` where a file is CRLF.
- No `window.confirm`. Codes are never monospace.
- The user's email goes into no file, commit or SQL: the test uses `test0065` actors and `@test.local` pickers.
- Dev server `http://localhost:3000` (never `127.0.0.1`) reads production: browser checks are read only (no Fill, no Put away, no Save, no Print; practice runs only as an admin preview, left before Finish).
- `git fetch` before the commit; ask before commit and again before push. The 0064 plan's uncommitted Task 11 Step 2 tick goes into 0065's first commit. Never commit `.env.local`, `.mcp.json`, `.taste-skill/`, `shots/`, `.playwright-mcp/`, `AGENTS.md`, `CLAUDE.md`.

## Choices this plan makes (letters for your answer)

A–E were answered by the user on 15 Dec; F–T follow from them.

| | Choice | Why |
|---|---|---|
| A | **File codes:** `F` + series letter + number: FA-1…FA-10, FB-1…, up to FZ. Files per series: **Inventory → Storage, admins, 1–99, default 10**; the change is refused once any file is filled ("Files are filled: the files per series can't change now"). The 0063 race letters (FA = 42K…), F7- files and FM-1 go. Desks still can't be named FA–FZ. | The user's answers. |
| B | **Fill a file:** scan the file, then the first and last BIB. Both must be **paid BIBs** of the event ("BIB 42150 isn't a paid BIB"); the same **race** (the BIB series: 42K, 21K, 10K, 6K, Other; Competitive and Non Competitive together) ("42135 is 42K and 21001 is 21K: a file holds one race"); last not before first; a **span of at most 100 numbers** (the folder size; "42001–42150 is 150 numbers: a file holds at most 100"); no BIB already in another file ("BIB 42051 is already in FA-2"). The count = paid BIBs of the race in the span. **Filling again replaces** the file's content and is logged. | The user's answers. Paid first and last BIB means the volunteer scanned real BIBs. |
| C | **SUPERHERO:** scan an empty file, then **scan the common SUPERHERO QR** (on every SUPERHERO BIB) as the first BIB: the screen switches to SUPERHERO and asks how many went in (1–100). The server recognises the learned code; a count alone also works (the admin page, or before the code is learned). The file then holds SUPERHERO BIBs only. | The user's answers (15 Dec: no tap, the QR picks SUPERHERO). |
| D | **A file must be filled before Put away** ("Fill FA-3 first: scan its first and last BIB"). No exceptions: the spare Other files (0062) and FM-1 go, because any unfilled file is a spare. | Fill, then box, then location. |
| E | **Where:** a new step **"Fill a file"** between Create and Put away, on the Inbound phone and the admin Inventory → Inbound tab. After a fill the same screen asks **"Now scan the BIB box"** (the 0063 put-away); "Not now" leaves it for Put away. Kits volunteers don't fill files. | One flow in one place. |
| F | **A runner's file** = the filled file whose race and range hold their BIB; none yet = **"Not in a file yet"** (bin `NO-FILE`). A fill points the waiting lines of open orders at the new file. **The picker picks a BIB that isn't in a file by scanning the BIB itself** (no file step): "BIB 42153 · not in a file yet: find it and scan it". Corporate: such BIBs show "Not in a file yet" and can't be packed until their file is filled. | By 18 Dec everything should be filed; a late BIB doesn't block an order. |
| G | **Storage → BIB files:** filled files (File, Race, BIBs 42001–42100 or "SUPERHERO", Count, Box, Location, Filled by and when); above it **"Not in a file yet: 42K 12 · 6K 3,938 · SUPERHERO 83"** to track filing; **Files per series** beside the folder size. The spare Other files setting goes. | Filing is 5,544 BIBs; the gap must be visible. |
| H | **Labels → BIB files:** prints blank file labels by series, **from–to (default A–F)** × files per series: big `FA-3`, small "BIB file", foot "Fill it on Inbound". | Labels are printed before anything is filled. |
| I | **Which SUPERHERO file a task names:** the first SUPERHERO file (by series, then number) with BIBs left by count (filled − taken); **any SUPERHERO file the picker scans is accepted** and recorded on the line; none filled = `NO-FILE`, and the picker scans the SUPERHERO BIB directly. A file's count never refuses a pick (the counts are typed by hand). | The BIBs are all the same. |
| J | **The expo SUPERHERO task** goes to **BIB pickers** (as corporate SUPERHERO tasks do since 0049; anyone after 90 s). Steps: the path "BIB → BIB-2 → FC-4", "Scan the label on file FC-4", "Take a SUPERHERO BIB, then scan it (1 of 2)", the pigeonhole. Not learned: "The SUPERHERO BIB code isn't learned: an admin learns it on Inventory → Items". | Children are BIBs; BIB pickers are at the files. |
| K | **Desk handover:** pigeonhole → A-0 once per kit → runner's QR. `kit_expo_handover` keeps its 8 inputs and ignores the SUPERHERO ones; the QR is still needed when the order hands over anything (a child alone included). No KID- pill on the desk. | Design §6; old desk screens keep working. |
| L | **Removed:** KID- stacks (deleted by 0065, alerts resolved; `kit_seed_stock` makes none); the SUPERHERO stack size (`kit_hero_stack_save` refuses; the Desks tab field goes); the "Desk SUPERHERO stacks" label kind; the floor board's SUPERHERO tiles; restock of SUPERHERO boxes (`kit_refill_box` refuses); **SUPERHERO leaves Inbound Create** ("SUPERHERO BIBs go in files: use Fill a file"). The learned SUPERHERO code stays. | Design §6. |
| M | **SUPERHERO numbers for the support desk:** on hand = filled in SUPERHERO files − taken; open = SUPERHERO lines not picked yet; free = on hand − open − held. | KID- stacks and SH- boxes go. |
| N | **Corporate SUPERHERO BIBs:** the task lists the SUPERHERO files (code, about N left, box, location); the picker scans one, then the SUPERHERO BIB **once per child**, each scan one box line (new `how = 'file'`, `folder` = the file, qty 1). Undo takes the last one back. Corporate BIB runs come from the fills (file, box, location as in 0063). | Same rule as expo pickers; production has no corporate children. |
| O | **Support desk order edit** (special task): a SUPERHERO change adds a done line from the file of choice I, or cancels one, like a BIB. | The special-task volunteer hands it over. |
| P | **Practice runs:** Inbound gets "Fill a file": FA-1, first BIB 42001, last BIB 42100, then BIB box BIB-1 (four new PRACTICE- codes on the Inbound sheet page). Restock practice words drop KID-A. Picker and Desk practices unchanged (their file codes are pretend). | Every Inbound volunteer fills files. |
| Q | **0065 checks first** (`kit_0065_clean()`) and stops, changing nothing, if a BIB file is put away (0063 meaning), an SH- stock box exists, a KID- stack holds BIBs, or an open expo order has SUPERHERO BIBs on `heroes_by_runner`. Production passes today. | A put-away file would keep the wrong meaning. |
| R | **Old tests that assert the 0063 file codes or the old SUPERHERO flow fail by design** after 0065 (expected: 0046, 0049, 0051, 0054, 0057, 0062, 0063); listed in Progress, not edited. | Migrations and their tests are frozen. |
| S | **0065 on production first, then the push**; safe to re-run, service role only. | See Deploy order. |
| T | **Your actions:** don't put BIB files away before 0065 is live; print the file labels (Labels → BIB files, series A–F). The SUPERHERO code is **TGCG-SUPERHERO-BIB**: 0065 learns it for TGCG 2026 when none is learned (Inventory → Items can still change it). | The user gave the code on 15 Dec. |

## File map

| File | Change |
|---|---|
| `supabase/tests/0065_superhero_files_test.sql` | new (Task 1) |
| `supabase/migrations/0065_superhero_files.sql` | new (Tasks 2–3) |
| `src/lib/codes.ts` | file shape `F[A-Z]-n`; `fileRange`, `fileRace`, `fileRangeText` go; `raceOfBib` |
| `src/lib/inventory.ts`, `src/lib/inventory-shared.ts` | BIB files from the fills; not-in-a-file counts; files per series; `CREATE_ITEMS` without superhero; `labelFor` blank file |
| `src/lib/label-face.ts` | blank file face; `deskStackFace` kit stack only |
| `src/app/api/admin/kit/inventory/route.ts` | `file-fill`, `files-per-series`; `stock-lookup` answers a file with its fill |
| `kit/inbound/InboundViews.tsx`, `kit/inbound/InboundStation.tsx`, new `kit/inbound/FillView.tsx` | the Fill a file step (choice E) |
| `inventory/StorageTab.tsx`, `inventory/overview.ts`, `inventory/page.tsx` | choice G |
| `labels/page.tsx` | BIB files by series (choice H); `herostacks` gone |
| `src/lib/expo.ts` | picker bins `NO-FILE` and SUPERHERO bins; desk board without `heroStack` / `heroesNeeded` |
| `kit/picker/steps.ts`, `kit/picker/TaskScreen.tsx`, `kit/picker/PickerStation.tsx` | BIB without a file; SUPERHERO steps; offer "not mine" by `PICKER_FOR` |
| `kit/picker/CorporateTask.tsx`, `src/app/api/admin/kit/corporate/route.ts`, `src/lib/corporate.ts` | SUPERHERO files; BIB runs not in a file |
| `kit/desk/DeskStation.tsx`, `src/app/api/admin/kit/expo/route.ts` | no SUPERHERO step or pill; `hero-stack` action gone |
| `kit/floor/FloorBoard.tsx`, `kit/restock/RestockStation.tsx`, `kit/restock/RestockView.tsx`, `inventory/DesksTab.tsx` | choice L |
| `src/lib/expo-page.ts`, `src/lib/tv-board.ts` | "1 SUPERHERO" from the order's lines |
| `practice/scripts/inbound.tsx`, `practice/practice-codes.ts`, `practice/scripts/restock.tsx`, `src/app/(app)/admin/(protected)/assets/practice-sheet/page.tsx` | choice P |
| `docs/superhero-files-plan.md` | this plan |

---

## Task 1: 0065 test, written first

`supabase/tests/0065_superhero_files_test.sql`, the 0064 frame (pg_temp.chk, one `do` block, everything rolled back by the final `raise exception 'TEST REPORT: …'`). Real fills, pickers and the learned SUPERHERO code are set aside inside the test, so it runs on PGlite and on production.

- [x] **Step 1:** shapes: `FA-1`, `FF-10`, `FZ-3` are BIB files; `FA-0`, `F7-1`, `FM` are not; desk `FF` refused; files per series default 10, save 12 ok, 0 and 100 refused, refused once a file is filled.
- [x] **Step 2:** fill refusals (and the SUPERHERO QR: not a BIB before it is learned; asks for the count; refused with a last BIB): not a file; FA-11 with 10 per series; no BIBs scanned; not a number; an unpaid number; first and last of two races; last before first; a span over 100; a BIB already in another file; SUPERHERO with BIB numbers; SUPERHERO count 0 or over 100. Nothing saved by them.
- [x] **Step 3:** fills: FA-1 with three test BIBs (count = paid BIBs of the race in the span, both categories counted); filling again replaces and logs; SUPERHERO fills of two files.
- [x] **Step 4:** a runner's file (`kit_bib_bin`): the file holding the BIB; not in a file = `NO-FILE`; a fill points an open order's waiting BIB line at the new file.
- [x] **Step 5:** put away: an unfilled file refused; a filled one into a BIB box; a SUPERHERO file too.
- [x] **Step 6:** a BIB not in a file: the picker scans it directly (no file step); a filed BIB still needs its file first.
- [x] **Step 7:** orders: a child's order has one `superhero` line in the first SUPERHERO file with BIBs left and one task; `heroes_by_runner` 0; when that file runs out the next child's line names the next file.
- [x] **Step 8:** dispatch to a BIB picker only (not a T-shirt picker before 90 s); scans: not learned; the SUPERHERO BIB before the file; a race file refused; another SUPERHERO file accepted and the line moved; a wrong code; one pick per scan; the pigeonhole finishes the task and the order is ready.
- [x] **Step 9:** handover: a child's order (pigeonhole + QR); kit + child (A-0 still scanned; the SUPERHERO inputs ignored; A-0 count −1).
- [x] **Step 10:** numbers: open +2 after two orders, on hand −2 after two picks; `kit_support_stock` agrees.
- [x] **Step 11:** removed: no KID- rows; stack size, SUPERHERO stock boxes, SUPERHERO on an Inbound list, SUPERHERO refill all refused; no SUPERHERO Retail need row. Guard: null when clean; names an SH- box; names a put-away file.
- [x] **Step 12:** corporate: SUPERHERO sources list the SUPERHERO files; `kit_corp_hero` refusals (race file, wrong code, more than due); two packed; the file counts them; Undo. A BIB run not in a file shows `NO-FILE`; `kit_corp_bib` refuses it, then takes it once filled.
- [x] **Step 13:** order edit: SUPERHERO 1 → 0 cancels the line and its task; 0 → 1 adds a done line.
- [x] **Step 14:** labels and print: `kit_print_send` kind `bib_folder` takes FA-1…FA-10, refuses FA-11; rights: every new function service role only, the table closed to anon.
- [x] **Step 15:** run on PGlite before the migration: an error on the missing table, not a report.

## Task 2: 0065 migration, part 1: guard, tables, files, fills

`supabase/migrations/0065_superhero_files.sql`, `begin; … commit;`, safe to re-run. Each copied function is taken from its latest definition with only the named lines changed and says where it came from.

- [x] **Step 1:** header (what, why, deploy order, choices A–T); `kit_0065_clean()` and the stop (choice Q).
- [x] **Step 2:** `kit_bib_file_fills`; `kit_stock_settings.files_per_series` + `kit_files_per_series_save`; `kit_box_lines` how check + `file`.
- [x] **Step 3:** `kit_code_kind` file shape; `kit_bib_file_ok(event, code)` (shape and number); `kit_bib_race(bib)`; `kit_bib_bin` from the fills; `kit_bib_folder_list` = the filled files (same columns); `kit_bib_unfiled(event)`.
- [x] **Step 4:** `kit_bib_file_fill` (choices B, C; points waiting lines at the file); `kit_stock_place` with the fill check (choice D); `kit_print_send` file check.

## Task 3: 0065 migration, part 2: orders, picker, desk, corporate, removals

- [x] **Step 1:** `kit_hero_used`, `kit_hero_file`, `kit_hero_on_hand`; `kit_build_lines`, `kit_order_edit`, `kit_dispatch`, `kit_task_scan` (a BIB not in a file), `kit_expo_scan` + `kit_expo_hero_scan`, `kit_expo_handover`, `kit_expo_stock`.
- [x] **Step 2:** corporate: `kit_corp_sources` (SUPERHERO files; BIB runs from the fills), `kit_corp_bib` (the run inside a filled file), `kit_corp_hero`, `kit_corp_undo` words.
- [x] **Step 3:** removals (choice L): KID- rows and alerts; `kit_seed_hero_stacks`, `kit_hero_stack_save`, `kit_refill_box`, `kit_stock_box_create`, `kit_inbound_list`, `kit_retail_need`.
- [x] **Step 4:** rights; PGlite: 0065 test → `TEST REPORT: 0 failed`; 0064 test unchanged; old tests listed in Progress (choice R).

## Task 4: Codes, files and labels in code

- [x] **Step 1:** `codes.ts`: file shape; drop `fileRange`, `fileRace`, `fileRangeText`; `NO_FILE`.
- [x] **Step 2:** `inventory.ts`: `loadBibFolders` from the fills (race, first, last, count, hero, box, location, by, at); `loadUnfiled`; files per series in the settings; `CREATE_ITEMS` without superhero; `labelFor` file.
- [x] **Step 3:** `label-face.ts` blank file face; `labels/page.tsx` BIB files by series (choice H), `herostacks` gone. tsc, eslint.

## Task 5: Fill a file (choice E)

- [x] **Step 1:** inventory route: `file-fill` `{ eventId, code, first?, last?, count? }` → `kit_bib_file_fill` (inbound, admins, staff with Inventory Edit); `files-per-series` (admins); `stock-lookup` answers a file with its fill.
- [x] **Step 2:** `kit/inbound/FillView.tsx`: scan the file → "FA-3 · empty" or what it holds → **first BIB** → **last BIB** (or the SUPERHERO QR as the first BIB → how many) → "FA-3 filled: 42001–42100 · 87 BIBs" → "Now scan the BIB box" or Not now.
- [x] **Step 3:** `InboundViews.STEPS`: Create, **Fill a file**, Put away, Stock (+ Make kits for admins). Put away's "Fill FA-3 first" refusal offers "Fill it now".
- [x] **Step 4:** Storage BIB files card, not-in-a-file line, files per series (choice G). tsc, eslint.

## Task 6: Picker (choices F, I, J, N)

- [x] **Step 1:** `loadPickerState`: `NO-FILE` bins ("Not in a file yet"); SUPERHERO bins with their path.
- [x] **Step 2:** `steps.ts`: a `NO-FILE` BIB bin has no open step; SUPERHERO = open the file, one step per child, drop; `cameraLine`; `TaskScreen`; `PickerStation` "not mine" by `PICKER_FOR`.
- [x] **Step 3:** corporate: route action `hero` → `kit_corp_hero`; `CorporateTask` SUPERHERO view; BIB runs not in a file. tsc, eslint.

## Task 7: Desk, restock, floor board, Desks tab (choices K, L, M)

- [x] **Step 1:** `DeskStation`: steps hole, bags, runner; no KID- pill or SUPERHERO code; `isStockCode` without KID-; handover sends heroes 0. Expo route: `hero-stack` gone.
- [x] **Step 2:** `RestockStation` / `RestockView`: T-shirt and kit only. `FloorBoard`: SUPERHERO tiles and desk row gone. `DesksTab`: SUPERHERO group gone. `overview.ts`: learn SUPERHERO when the event has children.
- [x] **Step 3:** `expo.ts` desk board and `StockKind` without superhero; `expo-page.ts`, `tv-board.ts` count SUPERHERO from lines. tsc, eslint.

## Task 8: Practice runs (choice P)

- [x] **Step 1:** `practice-codes.ts` + `inbound.tsx`: Fill a file steps after Create (FA-1, 42001, 42100, BIB-1), wrong codes coached, Done lines; practice sheet; `restock.tsx` words. tsc, eslint.

## Task 9: Sweep

- [x] **Step 1:** `grep -rnE "KID-|heroStack|heroesNeeded|hero_cap|herostacks|fileRange|fileRace|FM-1|spare" src`: only `isOldCode` and comments naming 0065 left.

## Task 10: Whole checks

- [x] **Step 1:** `npx tsc --noEmit`; `npx eslint --max-warnings=0` on every touched file; `npx next build --webpack`; every touched file LF (Python).

## Task 11: Production (ask first)

- [x] **Step 1:** the user applies `0065_superhero_files.sql` in the SQL editor and runs `supabase/tests/0065_superhero_files_test.sql` (expected `TEST REPORT: 0 failed`), or says yes for Claude to run both through the Supabase connector.

## Task 12: Commit and push

- [x] **Step 1:** `git fetch`; ask to commit: code, 0065 + test, this plan, the 0064 plan tick. Ask again, then push right after Task 11; check the Vercel deploy is READY.

## Task 13: Browser checks, read only (localhost:3000)

- [x] **Step 1:** `/v?as=inbound`: steps Create, Fill a file, Put away, Stock; Fill a file: typing `FA-1` shows "empty" and asks for the first BIB (nothing saved); Put away of an unfilled `FA-1` refused.
- [x] **Step 2:** Inventory → Storage: not-in-a-file line, empty BIB files card, files per series; Desks tab without SUPERHERO stacks.
- [x] **Step 3:** Labels: BIB files by series preview (FA-1…); no Desk SUPERHERO stacks kind. No Print.
- [x] **Step 4:** `/v?as=desk` no KID- pill; `/v?as=picker` idle; floor board without SUPERHERO tiles; `/v?as=restock` words.
- [x] **Step 5:** Inbound practice (admin preview) through Fill a file to Done, left before Finish; practice sheet `?role=inbound`.

## Task 14: Your checks (the user)

- [ ] **Step 1:** print the file labels; fill and put away a real file on the Inbound phone; at the rehearsal a child's order through picker and desk.

---

## Progress

| Date | Task | Note |
|---|---|---|
| 2026-12-15 | Plan | First version (FF = SUPERHERO, files worked out from BIBs) APPROVED, all recommended. Then the user changed the files: series FA, FB… of N files (configurable), any race in any series, one race per file. Answers: Fill a file decides what a file holds; SUPERHERO in any file (typed count); span at most 100 numbers; files per series on Inventory → Storage, default 10; one race = Competitive and Non Competitive together. Plan rewritten for re-approval; APPROVED, all recommended (A–T). |
| 2026-12-15 | 1 (draft) | A first test for the old plan was written and errored on PGlite before the migration as expected; it is reworked for this version. |
| 2026-12-15 | Plan | The SUPERHERO QR switches Fill a file to SUPERHERO and asks the count (C); the code is TGCG-SUPERHERO-BIB, learned by 0065 (T). |
| 2026-12-15 | 1 | Test rewritten for the series version (race variable renamed v_race; picker dispatch made deterministic in sections 6 and 8). Migration design worked out in docs/superhero-files-migration-notes.md; migration not written yet. |
| 2026-12-15 | 1 | Step 15 checked: on PGlite without 0065 the test errors (function kit_bib_race_name missing), not a report. Steps ticked. |
| 2026-12-15 | 2–3 | `0065_superhero_files.sql` generated from each function's latest definition with asserted patches (scratchpad gen0065.py). PGlite: 0065 test `TEST REPORT: 0 failed`; 0064 test 0 failed. Beyond the notes: `kit_other_folders_save` refuses (spare Other folders gone, choice D); `kit_corp_hero` never refuses on a file's count (choice I). |
| 2026-12-15 | 3 (R) | Every old test run with and without 0065 on PGlite. Changed by 0065, all by design: 0035 17→24 failed (a BIB not in a file has no open step), 0046 39→41, 0047 51→60 (corporate BIBs not in a file can't be packed, choice F), 0050 28→29 (no SUPERHERO Retail need, choice L), 0051 49 failed → stops on "SUPERHERO BIBs go in files", 0054 3→4 (files from fills), 0062 9→15, 0063 0→12 (0063 file codes). 0049 and 0057 fail the same with and without 0065. Every other test unchanged; 0064 0 failed. |
| 2026-12-15 | 4–5 | codes.ts (file shape, NO_FILE, bibFileOk, fileSeries, raceOfBib), inventory loaders from the fills, blank file labels by series, inventory route `file-fill` + `files-per-series`, FillView, Inbound tabs with Fill a file, Put away's "Fill it now", Storage BIB files card. |
| 2026-12-15 | 6 | Picker: NO-FILE bins (no open step, "not in a file yet"), SUPERHERO steps (file, then one scan per child), no "Bin is empty" for those; "not mine" by PICKER_FOR. Corporate: `hero` action → kit_corp_hero, CorporateTask SUPERHERO step and files card, BIB runs not in a file marked. |
| 2026-12-15 | 7 | Desk handover hole → A-0 → QR (heroes 0 sent); KID- pill, hero-stack action, SUPERHERO stack size, restock and floor tiles gone; overview learns SUPERHERO when files or unfiled BIBs say there are children; expo page counts SUPERHERO from lines. Also fixed: the floor board's kit-stack tiles looked up BAG-A (0063 renamed them A-0) and always showed "No kit stack". |
| 2026-12-15 | 8–10 | Inbound practice: 11 steps with Fill a file (FA-1, 42001, 42100, BIB-1; 4 new PRACTICE- codes on the Inbound sheet page); restock words. Sweep clean (only comments naming 0065). tsc, eslint on every touched file, `next build --webpack` passed; all touched files LF. |
| 2026-12-15 | 11 | On the user's word, Claude applied 0065 on production through the Supabase connector (pre-check: guard conditions all 0, 0064 present). All 36 function bodies match the file (md5). After: kit_bib_file_fills empty, files per series 10, SUPERHERO code TGCG-SUPERHERO-BIB, no KID- stacks, guard null; not in a file 42K 135, 21K 536, 10K 842, 6K 3,938, SUPERHERO 83. Test on production: `TEST REPORT: 0 failed` (90 checks), rolled back, no test rows left. |
| 2026-12-15 | 12 | Committed and PUSHED 863717a (rebased onto a teammate's rules commit b397cb4, no overlap); Vercel deploy READY on www.tgcg.run. |
| 2026-12-15 | 13 | Read-only browser checks on localhost passed: Inbound steps Create, Fill a file, Put away, Stock; FA-1 "empty" asks for the first BIB; Put away of unfilled FA-1 refused ("Fill FA-1 first", Fill FA-1 now). Storage: not in a file 42K 135 · 21K 536 · 10K 842 · 6K 3,938 · SUPERHERO 83, no file filled, files per series 10; Desks without SUPERHERO stacks or stack size. Labels: no Desk SUPERHERO stacks kind; BIB files A6 preview 60 labels FA-1 to FF-10 (not printed). Desk no KID- pill; picker idle; restock T-shirt and kit only, no KID-A; floor board without SUPERHERO tiles, kit stacks read A-0 (BAG-A fix works). Inbound practice through Fill a file to Done, left before Finish; practice sheet ?role=inbound has the 4 new codes. Fix: practice step 8 showed "FA-1 is in BIB-1" twice (step banner + FillView's own); the step banner goes. On the user's word, Fill a file's counter reads 1 to 4 of 4 (file, first BIB, last BIB or SUPERHERO count, BIB box) instead of 1, 2, 2 of 3 then done. tsc, eslint, `next build --webpack` passed; both checked again in the browser. |
