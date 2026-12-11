# Volunteer app practice run (Part 1: Desk and Picker) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A desk or picker volunteer who hasn't practised sees **Practise your role · 3 min** in /v and serves one pretend runner on the real cards (real scan field, real camera, a printed sheet of `PRACTICE-` codes or a Pretend scan button). Nothing touches kit data. Finishing saves `(email, role)` in `kit_practice` (migration 0059), so the practice leaves their app. Admins see a **Practised** column in Configuration → Volunteers, with a pill, a filter chip, **Practise again** and a printable **Practice sheet**. Outside a run, every real scan field refuses a `PRACTICE-` code on the phone and sends nothing.

**Architecture:** `v/practice/practice-codes.ts` (no imports) holds the six codes, what each stands for, `isPracticeCode`, `fromPractice` and `pretendFor`. The real stations read it two ways: `ScanInput` and `TaskScreen` refuse practice codes unless given `practice`, and in a run they translate them before the card checks them, so `HandoverModal` keeps its own checks unchanged. `PracticeRunner` is a generic frame (top bar, progress, Your turn, coaching, real-task bar, finish and save) that runs a typed `Script<S>`. `scripts/desk.tsx` and `scripts/picker.tsx` are lists of steps that draw the real cards (`ScanInput`, `NewOrderCard`, `HandoverModal`, `OfferCard`, `TaskScreen`) with pretend data from `scripts/data.ts`, typed as the real `DeskLookup`, `DeskOrder` and `PickerTask`. The role's station stays mounted under the run and reports `onAttention`. A finished run posts to `/api/v/practice`, which calls `kit_practice_finish`. `/v/page.tsx` and `/api/v/me` read `kit_practice`, so the card goes, and comes back within ~10 s after Practise again. An ESLint `no-restricted-imports` rule keeps every kit API client out of `v/practice/**`.

**Tech Stack:** Next.js 16.3 App Router (Route Handlers are not cached; `router.refresh()` re-renders Server Components and keeps client `useState`, so the run's finish screen survives the refresh), React client components, Tailwind v4, Dock design system (`@/components/ds`), Supabase service-role reads, Postgres functions for the writes, `qrcode` for the sheet, ESLint 9 flat config (`no-restricted-imports` patterns with `importNames`).

**Spec:** `docs/v-practice-run-design.md` (approved 11 Dec 2026). Mockup (approved, read only, never publish): Design canvas slug `eba3fd7f-cd28-403d-9abe-56fe6e06b4fe` (boards `project/Main.dc.html` = the offer card and menu, `DeskPractice.dc.html`, `PickerPractice.dc.html`, `Sheet.dc.html`, `Volunteers.dc.html`). The words in this plan come from those boards.

**Testing note:** there is no JS test runner (the user does not want one). SQL: the 0059 test is written first (Task 1) and runs on PGlite before and after the migration (Task 2). Then the user applies 0059 to production and runs the test there ("TEST REPORT: 0 failed"). App: after each task, `npx tsc --noEmit` and `npx eslint --max-warnings=0 <files>`. The lint rule gets a deliberate-violation check (Task 8). Then `npx next build --webpack`, then read-only browser checks on `http://localhost:3000` as an admin (the **production** database; Task 18). The user does the one production write check with a test volunteer (Task 18 part B).

**Commits:** one commit at the end (Task 19), only after the user's yes. 0059 goes to production **before** the push (`/v` and Volunteers read `kit_practice`). Never stage `.env.local`, `.taste-skill/`, `shots/` or `.playwright-mcp/`. Leave `AGENTS.md` and `CLAUDE.md` out.

**Docs read for this plan** (`node_modules/next/dist/docs/01-app/03-api-reference/`): `03-file-conventions/route.md` (a `POST` handler exports `async function POST(request)`; Route Handlers aren't cached), `03-file-conventions/page.md` (`searchParams` is a Promise: `/v/page.tsx` already awaits it), `04-functions/use-router.md` (`router.refresh()` re-fetches Server Components and keeps client state and `useState`).

Short paths in this plan:
- `kit/…` = `src/app/(app)/admin/(protected)/kit/…`
- `assets/…` = `src/app/(app)/admin/(protected)/assets/…`
- `v/…` = `src/app/(app)/v/…`

---

## Ground rules (read first)

- Windows: Git Bash and PowerShell. `core.autocrlf` is true. Every file this plan touches must be LF: keep it LF (use the Edit tool, or Python with `newline=''`). Git Bash `grep` misses CR, so check line endings with Python: `python -c "import sys;print([f for f in sys.argv[1:] if b'\r\n' in open(f,'rb').read()])" <files>`. If a working-tree copy is CRLF before you edit it, write it back LF and say so in Progress.
- Migrations 0001–0058 and their tests are frozen: never edit them. 0059 only adds a table and two functions.
- Never use the Supabase MCP. The user applies 0059 and runs its test by hand in the TGCG Supabase SQL editor.
- SQL dry runs use PGlite (no Docker). The newest runner is `C:/Users/USER/AppData/Local/Temp/claude/s/559548158145/scratchpad/pg` (`run2.mjs`, `seed.sql`, `node_modules`). Copy that folder into this session's scratchpad, or, if it is gone, find another copy with `ls -d C:/Users/USER/AppData/Local/Temp/claude/s/*/scratchpad/pg`. `run2.mjs` applies every migration in order (or up to `MAX=00NN`), then each extra file:
  ```bash
  MIG="e:/GitHub/Cloned Repo/TGCG/supabase/migrations"
  node run2.mjs "$MIG" seed.sql "<test file>" 2>&1 | grep "TEST REPORT\|FAIL\|^== "
  ```
- **A run never writes kit data** (spec 7.3). Nothing in `v/practice/**` imports `expo-client`, the named `postKit`, `corporate-client`, `inventory-client` or `push-client` (Task 8's lint rule). The run's only request is `POST /api/v/practice`.
- No `window.confirm` (Practise again uses `InlineConfirm`). Codes are never monospace: add no `font-mono` (the existing ones read `--font-mono: inherit`). Never change prices or tax. The user's email never goes into a commit, a doc or SQL: tests use `test0059-…@test.local`; the docs use sample user IDs.
- Dev server: `http://localhost:3000`, never `127.0.0.1` (it won't hydrate). It uses the production database: browser checks are read only.
- Other people push to `main`: run `git fetch` before the push (Task 19).

## Choices this plan makes

Each choice settles a detail the spec leaves open, or a place where the code turned out different from what the spec assumed. Approving the plan approves these.

| | Choice | Why |
|---|---|---|
| A | **A sixth code, `PRACTICE-BIN-BIB`** (BIB bin `BF-10201-10300`, the bin `kit_bib_bin` gives BIB 10234). The real BIB task opens with the bin label (`steps.ts`: `open`, then `bib`), so picker step 5 is three scans: the bin label, BIB 10234, then B4. The sheet shows six codes. | The run draws the real `TaskScreen`, which asks for the bin first. |
| B | **What each code stands for in a run:** pass → `TGCG-PR-ASHA` (Asha's registration code in the pretend order), hole → `B4`, bag → `BAG-B` (= `bagBox("B")`), tee → `SHIRT-M`, bin → `BF-10201-10300`, BIB → `10234`. These six values (`PRETEND`) live in `practice-codes.ts`; `data.ts` builds the runner, order and tasks from them. | One source: the code `fromPractice` gives is the one the card compares against. |
| C | **Practise again reaches the phone through `/api/v/me`.** The role poll only calls `router.refresh()` when the role changes, and Practise again doesn't change it. `/api/v/me` therefore also returns `practised` (desk and picker only, one key lookup), and the app refreshes when that value differs from what the page gave it. | Spec 4.1 says "within ~10 s"; spec 6.2's "the role poll's refresh" alone would never fire. |
| D | **The sound moves out of `expo-client`.** `chime`, `buzz` and `useRinging` move to a new `kit/sound.ts`; `expo-client.ts` re-exports them, so its callers don't change. The run then rings (offer chime) and buzzes (wrong scan) without importing `expo-client`. | Spec 2.4 (the offer chime) and 7.3 (no `expo-client` in a run) both hold. |
| E | **How a refused practice code shows.** `ScanInput` shows an amber alert under its field: "That's a practice code" / "Open Practice run from the menu.", with a buzz. `TaskScreen` puts the same alert in its own alert slot (over the camera, or under the type box). No request, no log. The next real scan clears it. | Spec 3.2. `ScanInput` has no alert slot of its own, so it gets one; each station's own banner stays untouched. |
| F | **Prop shapes.** `ScanInput`: `practice?: boolean`, `pretend?: Pretend \| null`. `TaskScreen`: `practice?: { pretend: (step: Step) => Pretend \| null }`, so the script picks the Pretend scan for each task step. `HandoverModal`: `practice?: boolean`; it works out the real code it expects at each scan (pigeonhole, bag box, runner's QR) and gets the Pretend scan from `pretendFor(expected)`. Each code has a default wrong code (table in Task 4); a script can pass its own. `PretendScan` (the dashed button plus **Try a wrong code**) is exported from `ScanInput.tsx` and shared by both scan fields. | Spec 3.1, 7.2. |
| G | **Scripts are typed `Script<S>` objects.** Each step has `say(state)`, `why(state)`, `render(ctx)`, and optionally `auto` (ms), `ring` and `tick`. The runner owns the state, the coaching and the clock. The Ready and Being picked rows and the picker's paused/active card are **look-alikes drawn in the scripts** with the stations' own classes: in the stations they are inline JSX, not components, and extracting them would change the real screens more than this feature needs. The real components drawn are the ones spec 2.3 and 2.4 name. | Spec 7.1 approach C, kept to the named cards. |
| H | **Desk step 5 is the real `HandoverModal`, above the run.** The Dock Modal is `z-[200]` and the run is `z-[90]`. The modal's own step list and answers are the instructions; the run's Your turn block sits dimmed behind it. **Close** goes back to step 4. Tapping the Ready row opens the modal at the pigeonhole scan, as the real desk does. | Approach C: the real modal, with no changes to its checks. |
| I | **The offer in the picker run:** the real `OfferCard` with the pretend T-shirt task ("New task · K-0417", "2 T-shirts", "From TS-M"), not the mockup's look-alike text. The countdown starts at 60 and holds at 20, so it never runs out. It rings (`useRinging`) until Accept. **Decline**, and **Pause** while it rings, each show a tip. | Spec 2.4 step 2. |
| J | **Bin empty and Give back** in the run: `TaskScreen` asks its own inline question first, then the script shows the tip instead of acting. `TaskScreen` itself needs no change for this. | Spec 2.4, last paragraph. |
| K | **`kit_practice_finish` uses `clock_timestamp()`**, not `now()`, so a second finish in the same transaction (the test) gets a later time. | Spec 5's test ("later time"). |
| L | **Remove clears practice from the API**: after the allowlist delete, `delete from kit_practice where email = …` (service role). A missing table (`42P01`, `PGRST205`) is ignored; any other failure is logged and is not fatal. | Spec 5, 9.3. |
| M | **Two small libs:** `src/lib/practice-shared.ts` (client-safe: `PRACTICE_ROLES` = desk, picker; `hasPracticeScript`; `PracticeRecord`) and `src/lib/practice.ts` (server-only: `loadPractised`, `loadPracticeRecords`). A failed read counts as **not practised**: the practice stays offered and saving fails quietly. The error is logged unless the table is missing. | Repo pattern (`*-shared.ts` next to a server file). |
| N | **`practice_reset` takes the email only.** The role comes from the volunteer's allowlist row (their current role). A role with no script gets a 400. | Spec 4.1: "their current role". |
| O | **Dates on Volunteers:** "12 Dec, 14:05", Asia/Kolkata, built with `formatToParts` and a fixed time zone, so server and client render the same text. | Mockup. |
| P | **Not now** sets a flag on that phone for that role (`localStorage`, no expiry). For the rest of that visit the card is replaced by the mockup's line: "Hidden on this phone. It stays in the account menu (tap R) until you finish it." A saved finish clears the flag, so after Practise again the card comes back. | Spec 9.1 ("until the practice is finished"). |
| Q | **The finish line** is "Saved. " plus the script's text. An admin preview reads "Admin preview: not saved." and sends nothing. A failed save reads "Couldn't save it: the practice stays in your menu." | Spec 2.1.7, 6.1. |
| R | **The QR helper:** `qrSvg(text)` is added to `volunteer-app-qr.ts`, and `volunteerAppQrSvg` calls it. The sheet makes six SVGs on the server. | Spec 3.3 ("the server's QR helper"). |
| S | **Deploy order:** the user applies 0059 and runs its test (Task 2 Step 5) before the push (Task 19). | Pages read `kit_practice`. |
| T | **A role change during a run:** the run belongs to the role it started for (`running === view`). If the role poll switches the screen, the run closes. | Spec 2.1.5. |
| U | **The real task screen under a run**: if a real accepted task is on the picker's screen, its camera keeps running under the run, and the blue bar says to leave. Nothing else is done about it. | Spec 6.3: nothing is paused. |

## File map

| File | What |
|---|---|
| Create `supabase/tests/0059_volunteer_practice_test.sql` | The test (Task 1) |
| Create `supabase/migrations/0059_volunteer_practice.sql` | `kit_practice`, `kit_practice_finish`, `kit_practice_reset`, rights (Task 2) |
| Create `src/lib/practice-shared.ts`, `src/lib/practice.ts` | Roles with a script; `loadPractised`, `loadPracticeRecords` (Task 3) |
| Create `v/practice/practice-codes.ts`, `kit/sound.ts`; modify `kit/expo-client.ts` | The codes; the sound moved (Task 4) |
| Modify `kit/ScanInput.tsx` | `practice`, `pretend`, refusal, `PretendScan` (Task 5) |
| Modify `kit/picker/TaskScreen.tsx` | `practice`, refusal (Task 6) |
| Modify `kit/desk/DeskStation.tsx`, `kit/picker/PickerStation.tsx` | Exports, `HandoverModal practice`, `onAttention` (Task 7) |
| Modify `eslint.config.mjs` | The import rule on `v/practice/**` (Task 8) |
| Create `v/practice/scripts/data.ts` | Pretend runner, orders, tasks (Task 9) |
| Create `v/practice/script.ts`, `v/practice/PracticeRunner.tsx` | Script types; the frame (Task 10) |
| Create `v/practice/scripts/desk.tsx`, `v/practice/scripts/picker.tsx` | The two scripts (Tasks 11, 12) |
| Create `v/practice/PracticeOffer.tsx`; modify `v/VolunteerApp.tsx` | The card, `useNotNow`, the menu item, the run, `onAttention` (Task 13) |
| Create `src/app/api/v/practice/route.ts`; modify `src/app/api/v/me/route.ts`, `v/page.tsx` | Save; `practised` on the poll; the page's props (Task 14) |
| Modify `assets/page.tsx`, `assets/VolunteersCard.tsx`, `src/app/api/admin/volunteers/route.ts` | Column, pill, chip, Practise again, Practice sheet button; `practice_reset`; remove clears (Task 15) |
| Create `assets/practice-sheet/page.tsx`; modify `src/lib/volunteer-app-qr.ts` | The sheet; `qrSvg` (Task 16) |

---

### Task 1: The 0059 test (written first)

**Files:**
- Create: `supabase/tests/0059_volunteer_practice_test.sql`

- [x] **Step 1: Write the test**

```sql
-- Test script for 0059_volunteer_practice.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It checks:
--   - the table kit_practice: its columns and key (email, role); RLS on with no policies; lower-case emails only;
--   - kit_practice_finish: stored by lower-case email; a second finish keeps one row with a later time; an empty
--     email and a role outside the volunteer roles (admin, staff, none) refused, with nothing stored;
--   - kit_practice_reset: clears that role only; again: nothing to clear; an empty email and a bad role refused;
--   - the rights.
-- Test rows use the emails test0059-…@test.local. Everything is rolled back.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change.
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

create or replace function pg_temp.no(p_res jsonb, p_message text) returns boolean language sql as $$
  select not coalesce((p_res->>'ok')::boolean, true) and p_res->>'message' = p_message
$$;

do $$
declare
  a text := 'test0059-a@test.local';
  b text := 'test0059-b@test.local';
  res jsonb;
  t1 timestamptz;
  d text;
  out text := '';
  fails int;
begin
  -- -------------------------------------------------------------------------------------------- 1. Shape
  out := out || pg_temp.chk('table kit_practice (email, role, finished_at), key (email, role)',
    (select count(*) from information_schema.columns where table_name = 'kit_practice'
       and column_name in ('email', 'role', 'finished_at')) = 3
    and (select array_agg(att.attname::text order by att.attname)
         from pg_index i join pg_attribute att on att.attrelid = i.indrelid and att.attnum = any(i.indkey)
         where i.indrelid = 'kit_practice'::regclass and i.indisprimary) = array['email', 'role'], null);
  out := out || pg_temp.chk('RLS on, no policies: service role only',
    (select relrowsecurity from pg_class where oid = 'kit_practice'::regclass)
    and not exists (select 1 from pg_policies where tablename = 'kit_practice'), null);
  begin
    insert into kit_practice (email, role) values ('Test0059-X@test.local', 'desk');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('the table refuses an upper-case email', d = 'refused', to_jsonb(d));
  begin
    insert into kit_practice (email, role) values ('test0059-x@test.local', 'admin');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('the table refuses a role that is not a volunteer role', d = 'refused', to_jsonb(d));

  delete from kit_practice where email in (a, b);

  -- -------------------------------------------------------------------------------------------- 2. Finish
  res := kit_practice_finish('  Test0059-A@Test.Local ', 'Desk');
  out := out || pg_temp.chk('finish: stored by lower-case email and role, with its time',
    coalesce((res->>'ok')::boolean, false) and res->>'finishedAt' is not null
    and exists (select 1 from kit_practice where email = a and role = 'desk'), res);
  select finished_at into t1 from kit_practice where email = a and role = 'desk';
  res := kit_practice_finish(a, 'desk');
  out := out || pg_temp.chk('finish again: still one row, a later time',
    coalesce((res->>'ok')::boolean, false) and (select count(*) from kit_practice where email = a) = 1
    and (select finished_at > t1 from kit_practice where email = a and role = 'desk'), res);
  res := kit_practice_finish('', 'desk');
  out := out || pg_temp.chk('finish: an empty email refused', pg_temp.no(res, 'Sign in first'), res);
  res := kit_practice_finish(b, 'admin');
  out := out || pg_temp.chk('finish: admin is not a volunteer role', pg_temp.no(res, 'Not a volunteer role: admin'), res);
  res := kit_practice_finish(b, 'staff');
  out := out || pg_temp.chk('finish: staff is not a volunteer role', pg_temp.no(res, 'Not a volunteer role: staff'), res);
  res := kit_practice_finish(b, null);
  out := out || pg_temp.chk('finish: no role refused', pg_temp.no(res, 'Not a volunteer role: (none)'), res);
  out := out || pg_temp.chk('finish: nothing stored for a refusal',
    not exists (select 1 from kit_practice where email = b), null);

  -- -------------------------------------------------------------------------------------------- 3. Reset
  perform kit_practice_finish(a, 'picker');
  res := kit_practice_reset(' TEST0059-A@test.local', 'DESK');
  out := out || pg_temp.chk('reset: clears that role only',
    coalesce((res->>'ok')::boolean, false) and coalesce((res->>'cleared')::boolean, false)
    and not exists (select 1 from kit_practice where email = a and role = 'desk')
    and exists (select 1 from kit_practice where email = a and role = 'picker'), res);
  res := kit_practice_reset(a, 'desk');
  out := out || pg_temp.chk('reset again: nothing to clear',
    coalesce((res->>'ok')::boolean, false) and not coalesce((res->>'cleared')::boolean, true), res);
  res := kit_practice_reset('', 'desk');
  out := out || pg_temp.chk('reset: an empty email refused', pg_temp.no(res, 'No email'), res);
  res := kit_practice_reset(a, 'boss');
  out := out || pg_temp.chk('reset: a bad role refused, nothing cleared',
    pg_temp.no(res, 'Not a volunteer role: boss')
    and exists (select 1 from kit_practice where email = a and role = 'picker'), res);

  -- -------------------------------------------------------------------------------------------- 4. Rights
  select coalesce(jsonb_agg(fn.sig), '[]'::jsonb) into res
  from (values
    ('kit_practice_finish(text, text)'),
    ('kit_practice_reset(text, text)')) fn(sig)
  where case when to_regprocedure(fn.sig) is null then true
             else not has_function_privilege('service_role', fn.sig, 'execute')
                  or has_function_privilege('anon', fn.sig, 'execute')
                  or has_function_privilege('authenticated', fn.sig, 'execute') end;
  out := out || pg_temp.chk('the new functions: service role only (2)', res = '[]'::jsonb, res);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
```

- [x] **Step 2: Run it on PGlite before 0059 exists**

```bash
cd <this session's scratchpad>/pg
node run2.mjs "$MIG" seed.sql "e:/GitHub/Cloned Repo/TGCG/supabase/tests/0059_volunteer_practice_test.sql" 2>&1 | grep "TEST REPORT\|FAIL\|^== \|does not exist"
```
Expected: the test stops with `relation "kit_practice" does not exist` (there is no 0059 yet).

---

### Task 2: Migration 0059, PGlite to 0 failed, then production (the user)

**Files:**
- Create: `supabase/migrations/0059_volunteer_practice.sql`

- [x] **Step 1: Write the migration**

```sql
-- 0059: Volunteer practice run (11 Dec 2026, docs/v-practice-run-design.md section 5).
--
-- A volunteer who finishes their role's practice run in the volunteer app (/v) is recorded here, so the practice leaves
-- their app on every phone they sign in on. An admin can clear it (Configuration → Volunteers, Practise again). Not per
-- event: a volunteer who practised stays practised.
--
--   kit_practice          new: one row per email and role: when that role's practice was finished.
--   new                   kit_practice_finish, kit_practice_reset.
--
-- A practice run writes no kit data: nothing else changes. 0001-0058 are not edited. Safe to re-run. Service role only,
-- like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. The data
-- ---------------------------------------------------------------------------
create table if not exists kit_practice (
  email text not null check (email <> '' and email = lower(email)),
  role text not null check (role in ('desk', 'picker', 'handover', 'restock', 'inbound', 'print', 'tv')),
  finished_at timestamptz not null default now(),
  primary key (email, role)
);
alter table kit_practice enable row level security;

-- ---------------------------------------------------------------------------
-- 2. A practice finished
-- ---------------------------------------------------------------------------
-- Answers ok and finishedAt. clock_timestamp, not now(): a second finish in the same transaction still gets a later
-- time (the test).
create or replace function kit_practice_finish(p_email text, p_role text) returns jsonb as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_role text := lower(trim(coalesce(p_role, '')));
  v_at timestamptz;
begin
  if v_email = '' then return jsonb_build_object('ok', false, 'message', 'Sign in first'); end if;
  if v_role not in ('desk', 'picker', 'handover', 'restock', 'inbound', 'print', 'tv') then
    return jsonb_build_object('ok', false, 'message', 'Not a volunteer role: ' || coalesce(p_role, '(none)'));
  end if;

  insert into kit_practice (email, role, finished_at) values (v_email, v_role, clock_timestamp())
  on conflict (email, role) do update set finished_at = excluded.finished_at
  returning finished_at into v_at;

  return jsonb_build_object('ok', true, 'finishedAt', v_at);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 3. Practise again: the record for one role goes
-- ---------------------------------------------------------------------------
create or replace function kit_practice_reset(p_email text, p_role text) returns jsonb as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_role text := lower(trim(coalesce(p_role, '')));
  v_n int;
begin
  if v_email = '' then return jsonb_build_object('ok', false, 'message', 'No email'); end if;
  if v_role not in ('desk', 'picker', 'handover', 'restock', 'inbound', 'print', 'tv') then
    return jsonb_build_object('ok', false, 'message', 'Not a volunteer role: ' || coalesce(p_role, '(none)'));
  end if;

  delete from kit_practice where email = v_email and role = v_role;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'cleared', v_n > 0);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 4. Lock the functions down to the service role
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'kit_practice_finish(text, text)',
    'kit_practice_reset(text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
```

- [x] **Step 2: PGlite with 0059** — the same command as Task 1 Step 2. Expected: `TEST REPORT: 0 failed` (16 checks).

- [x] **Step 3: Frozen tests before and after** — every earlier test gives the same FAIL count with and without 0059:

```bash
T="e:/GitHub/Cloned Repo/TGCG/supabase/tests"
for t in "$T"/00{30..58}_*_test.sql; do echo "$(basename "$t") $(MAX=0058 node run2.mjs "$MIG" seed.sql "$t" 2>&1 | grep -c 'FAIL ')"; done > before59.txt
for t in "$T"/00{30..58}_*_test.sql; do echo "$(basename "$t") $(node run2.mjs "$MIG" seed.sql "$t" 2>&1 | grep -c 'FAIL ')"; done > after59.txt
diff before59.txt after59.txt && echo SAME
```
Expected: `SAME`. Some tests fail by design (0030, 0035, 0037, 0051 and 0053 since 0055, and the 0038 series checks since 0054): what counts is that the numbers are the same.

- [x] **Step 4: Run 0059 twice on PGlite** (re-run safety): `node run2.mjs "$MIG" seed.sql "$MIG/0059_volunteer_practice.sql" "<test>"`. Expected: the second apply prints `== … ok`, then `TEST REPORT: 0 failed`.

- [x] **Step 5: Production (the user)** — show the user the two files. The user applies `0059_volunteer_practice.sql` in the Supabase SQL editor, then runs `0059_volunteer_practice_test.sql` and reports the first line. Expected: `TEST REPORT: 0 failed`. Wait for the report before Task 19. Tasks 3–17 can go on meanwhile.

---

### Task 3: Roles with a script; reading `kit_practice`

**Files:**
- Create: `src/lib/practice-shared.ts`
- Create: `src/lib/practice.ts`

- [x] **Step 1: `src/lib/practice-shared.ts`** (client-safe)

```ts
import type { VolunteerRole } from "@/lib/admin-auth";

/*
 * The volunteer app's practice run (docs/v-practice-run-design.md). Part 1 has scripts for the desk and the picker;
 * Part 2 adds handover, restock, inbound and print. The TV screen needs none. Client-safe: the volunteer app, the
 * Volunteers card and the APIs share it.
 */

export const PRACTICE_ROLES = ["desk", "picker"] as const satisfies readonly VolunteerRole[];
export type PracticeRole = (typeof PRACTICE_ROLES)[number];

/** True for a role whose practice run exists (Part 1: desk, picker). */
export const hasPracticeScript = (role: string | null | undefined): role is PracticeRole =>
  (PRACTICE_ROLES as readonly string[]).includes(role ?? "");

/** A finished practice (kit_practice, 0059). */
export type PracticeRecord = { role: VolunteerRole; finishedAt: string };
```

- [x] **Step 2: `src/lib/practice.ts`** (server only; choice M)

```ts
import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import type { VolunteerRole } from "@/lib/admin-auth";
import type { PracticeRecord } from "@/lib/practice-shared";

/** kit_practice not there yet (0059 not applied): quiet, nothing to log. */
const MISSING_TABLE = new Set(["42P01", "PGRST205"]);

/**
 * Has this volunteer finished this role's practice (0059)? A failed read counts as no: the practice stays offered, and
 * saving it fails quietly until 0059 is there.
 */
export async function loadPractised(email: string, role: VolunteerRole): Promise<boolean> {
  const { data, error } = await createServiceClient()
    .from("kit_practice")
    .select("role")
    .eq("email", email.toLowerCase())
    .eq("role", role)
    .maybeSingle();
  if (error) {
    if (!MISSING_TABLE.has(error.code)) console.error("kit_practice read failed", error);
    return false;
  }
  return data !== null;
}

/** Every finished practice, by lower-case email, for Configuration → Volunteers. null = couldn't be read. */
export async function loadPracticeRecords(): Promise<Map<string, PracticeRecord[]> | null> {
  const { data, error } = await createServiceClient().from("kit_practice").select("email, role, finished_at");
  if (error) {
    if (!MISSING_TABLE.has(error.code)) console.error("kit_practice list failed", error);
    return null;
  }
  const byEmail = new Map<string, PracticeRecord[]>();
  for (const r of (data ?? []) as { email: string; role: VolunteerRole; finished_at: string }[]) {
    byEmail.set(r.email, [...(byEmail.get(r.email) ?? []), { role: r.role, finishedAt: r.finished_at }]);
  }
  return byEmail;
}
```

- [x] **Step 3: Check** — `npx tsc --noEmit` → no output; `npx eslint --max-warnings=0 src/lib/practice-shared.ts src/lib/practice.ts` → silent.

---

### Task 4: The practice codes; the sound out of `expo-client`

**Files:**
- Create: `v/practice/practice-codes.ts`
- Create: `kit/sound.ts`
- Modify: `kit/expo-client.ts` (`chime`, `buzz`, `useRinging` move out)

- [x] **Step 1: `v/practice/practice-codes.ts`** (choices A, B, F)

```ts
/*
 * Practice codes (docs/v-practice-run-design.md section 3). They are printed on the practice sheet and scanned only
 * inside a practice run. Every one starts with PRACTICE-. A real scan field (ScanInput, the picker's TaskScreen)
 * refuses them on the phone and sends nothing. Inside a run, fromPractice() turns each one into the code the real card
 * checks against, so the cards keep their own checks.
 * No imports: the real stations, the run and the practice sheet page (server) all use this file.
 */

/** What the practice codes stand for inside a run. scripts/data.ts builds the pretend runner, order and tasks from these. */
export const PRETEND = {
  /** Asha K's registration code: her runner pass. */
  pass: "TGCG-PR-ASHA",
  /** The pretend order's pigeonhole, at desk B. */
  hole: "B4",
  desk: "B",
  /** Desk B's bag box (bagBox("B")). */
  bagBox: "BAG-B",
  /** The QR every size M shirt carries in the run. */
  shirt: "SHIRT-M",
  /** The BIB bin of BIB 10234 (kit_bib_bin: BIBs 10201-10300). */
  bibBin: "BF-10201-10300",
  bib: "10234",
} as const;

export type PracticeCode = {
  code: string;
  /** What it stands for inside a run. */
  stands: string;
  /** On the sheet: the kind, the name and one line of use. */
  kind: string;
  name: string;
  use: string;
  /** "Pretend scan: …" */
  pretendLabel: string;
  /** The code "Try a wrong code" scans when the card picks the Pretend scan (HandoverModal). */
  wrong: string;
};

export const PRACTICE_CODES: readonly PracticeCode[] = [
  {
    code: "PRACTICE-PASS-ASHA",
    stands: PRETEND.pass,
    kind: "Runner pass",
    name: "Asha K · 10K",
    use: "Desk: scan first, and again last at handover.",
    pretendLabel: "Asha's runner pass",
    wrong: "PRACTICE-HOLE-B4",
  },
  {
    code: "PRACTICE-HOLE-B4",
    stands: PRETEND.hole,
    kind: "Pigeonhole",
    name: "B4",
    use: "Desk: opens the handover. Picker: the last scan of a task.",
    pretendLabel: "pigeonhole B4",
    wrong: "PRACTICE-PASS-ASHA",
  },
  {
    code: "PRACTICE-BAG-B",
    stands: PRETEND.bagBox,
    kind: "Bag box",
    name: "BAG-B",
    use: "Desk: one scan per bag handed over.",
    pretendLabel: "bag box BAG-B",
    wrong: "PRACTICE-TEE-M",
  },
  {
    code: "PRACTICE-TEE-M",
    stands: PRETEND.shirt,
    kind: "T-shirt",
    name: "Size M",
    use: "Picker: scan once for each shirt.",
    pretendLabel: "T-shirt M",
    wrong: "PRACTICE-HOLE-B4",
  },
  {
    code: "PRACTICE-BIN-BIB",
    stands: PRETEND.bibBin,
    kind: "BIB bin",
    name: "BF-10201-10300",
    use: "Picker: opens the BIB bin, before the BIB.",
    pretendLabel: "BIB bin BF-10201-10300",
    wrong: "PRACTICE-BIB-10234",
  },
  {
    code: "PRACTICE-BIB-10234",
    stands: PRETEND.bib,
    kind: "BIB",
    name: "10234",
    use: "Picker: scan the BIB itself.",
    pretendLabel: "BIB 10234",
    wrong: "PRACTICE-TEE-M",
  },
];

const BY_CODE = new Map(PRACTICE_CODES.map((c) => [c.code, c]));
const BY_STANDS = new Map(PRACTICE_CODES.map((c) => [c.stands, c]));

/** A code from the practice sheet (any PRACTICE- code, known or not). No real code starts with PRACTICE-. */
export const isPracticeCode = (code: string) => /^PRACTICE-/i.test(code.trim());

/** Inside a run: the code the real card checks. An unknown PRACTICE- code comes back upper-cased (the script coaches). */
export function fromPractice(code: string): string {
  const up = code.trim().toUpperCase();
  return BY_CODE.get(up)?.stands ?? up;
}

/** The dashed "Pretend scan" button: what it says, the code it scans, and the code "Try a wrong code" scans. */
export type Pretend = { label: string; code: string; wrongCode?: string };

/** The Pretend scan for a real code a card expects (HandoverModal). null when no practice code stands for it. */
export function pretendFor(real: string): Pretend | null {
  const c = BY_STANDS.get(real.trim().toUpperCase());
  return c ? { label: c.pretendLabel, code: c.code, wrongCode: c.wrong } : null;
}

/** What a real screen says to a practice code (spec 3.2), split by alertFrom into a title and a line. */
export const PRACTICE_REFUSED = "That's a practice code: open Practice run from the menu.";
```

- [x] **Step 2: `kit/sound.ts`** (choice D): move the three functions **unchanged** from `expo-client.ts` (lines 95–120 `chime` and `buzz`, lines 132–151 `useRinging`, each with its doc comment) into:

```ts
"use client";

import { useEffect } from "react";

/*
 * The volunteer screens' sounds. Here, not in expo-client, so the practice run (v/practice) can ring and buzz without
 * importing the kit API client. expo-client re-exports them.
 */

// … chime() and buzz() exactly as they were in expo-client.ts …
// … useRinging() exactly as it was in expo-client.ts …
```

- [x] **Step 3: `kit/expo-client.ts`** — delete those three functions and add, under the imports:

```ts
// The sounds live in ./sound (the practice run uses them without this API client); every caller still imports them here.
export { buzz, chime, useRinging } from "./sound";
```
`useEffect` stays imported (`usePoll`, `useWakeLock` use it).

- [x] **Step 4: Check** — tsc → no output (every `chime` / `buzz` / `useRinging` import still resolves through `expo-client`); eslint on the 3 files → silent.

---

### Task 5: `ScanInput`: practice codes refused, or translated in a run

**Files:**
- Modify: `kit/ScanInput.tsx`

- [x] **Step 1: Imports**

```tsx
import { buzz } from "./sound";
import { fromPractice, isPracticeCode, PRACTICE_REFUSED, type Pretend } from "../../../v/practice/practice-codes";
```

- [x] **Step 2: Props** — add, after `placeholder`:

```tsx
  /**
   * Inside a practice run (v/practice): practice codes become what they stand for before onScan. Without it, a
   * PRACTICE- code is refused here and never reaches onScan (spec 3.2), so the practice sheet can't touch real stock.
   */
  practice?: boolean;
  /** Practice runs: the dashed "Pretend scan" button for the code expected now, and "Try a wrong code". */
  pretend?: Pretend | null;
```
and destructure `practice = false, pretend = null`.

- [x] **Step 3: `submit`** (choice E) — replace it:

```tsx
  const [refused, setRefused] = useState(false);

  async function submit(raw: string) {
    let v = raw.trim();
    if (!v) return;
    setValue("");
    if (isPracticeCode(v)) {
      if (!practice) {
        // Answered on the phone, never sent, not logged.
        setRefused(true);
        buzz();
        if (!isTouchFirst()) ref.current?.focus();
        return;
      }
      v = fromPractice(v);
    }
    setRefused(false);
    await onScan(v);
    if (!isTouchFirst()) ref.current?.focus();
  }
```

- [x] **Step 4: Render** — after `</form>`, before the camera line:

```tsx
      {practice && pretend && <PretendScan pretend={pretend} disabled={disabled} onScan={(code) => void submit(code)} />}
      {refused && <ResultBanner className="mt-2" banner={REFUSED_ALERT} />}
```

- [x] **Step 5: `PretendScan` and the alert** — at the end of the file:

```tsx
/** A practice code on a real screen (spec 3.2): amber, on the phone only. */
export const REFUSED_ALERT: Alert = { ...alertFrom(false, PRACTICE_REFUSED), tone: "warn" };

/**
 * Practice runs (v/practice): the dashed "Pretend scan: …" button scans the code the step expects, for a volunteer with
 * no practice sheet; "Try a wrong code" scans one the step doesn't want, to see the coaching. ScanInput and the picker's
 * TaskScreen both show it.
 */
export function PretendScan({
  pretend,
  disabled,
  onScan,
}: {
  pretend: Pretend;
  disabled?: boolean;
  onScan: (code: string) => void;
}) {
  const wrong = pretend.wrongCode;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
      <button
        type="button"
        disabled={disabled}
        onClick={() => onScan(pretend.code)}
        className="flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-6 border-2 border-dashed border-[#F79009] bg-[#FFFAEB] px-3 text-14 font-semibold text-[#93370D] hover:bg-[#FEF0C7] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Icon name="scan" size={18} />
        <span className="truncate">Pretend scan: {pretend.label}</span>
      </button>
      {wrong && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onScan(wrong)}
          className="text-14 font-medium text-link underline disabled:cursor-not-allowed disabled:opacity-50"
        >
          Try a wrong code
        </button>
      )}
    </div>
  );
}
```
`REFUSED_ALERT` sits after `alertFrom` (a function declaration, hoisted anyway); `Pretend` comes in with the import.

- [x] **Step 6: Check** — tsc; `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/kit/ScanInput.tsx"` → silent.

---

### Task 6: `TaskScreen`: the same for the picker's task screen

**Files:**
- Modify: `kit/picker/TaskScreen.tsx`

- [x] **Step 1: Imports**

```tsx
import { PretendScan, REFUSED_ALERT, ResultBanner, isTouchFirst, type Alert } from "../ScanInput";
import { buzz } from "../sound";
import { fromPractice, isPracticeCode, type Pretend } from "../../../../v/practice/practice-codes";
```

- [x] **Step 2: Prop** — after `onGiveBack`:

```tsx
  /**
   * Inside a practice run (v/practice): practice codes become what they stand for, and the script gives the Pretend
   * scan for each step. Without it, a PRACTICE- code is refused here and never reaches onScan (spec 3.2).
   */
  practice?: { pretend: (step: Step) => Pretend | null };
```

- [x] **Step 3: `scan`** (choice E) — replace it:

```tsx
  // A practice code outside a run (spec 3.2): shown in place of the last answer until the next scan.
  const [refused, setRefused] = useState<Alert | null>(null);
  const shown = refused ?? alert;

  async function scan(raw: string, fromCamera: boolean) {
    let value = raw.trim().toUpperCase();
    if (!value) return;
    if (isPracticeCode(value)) {
      if (!practice) {
        setRefused(REFUSED_ALERT);
        buzz();
        return;
      }
      value = fromPractice(value);
    }
    if (fromCamera && usedCodes.current.has(value)) return;
    setRefused(null);
    if ((await onScan(value)) && task.kind !== "tshirt") usedCodes.current.add(value);
  }
```

- [x] **Step 4: Render** — `TaskCamera alert={shown}`; the camera-off banner `banner={shown}`; after the type-a-code `</form>`:

```tsx
        {pretend && <PretendScan pretend={pretend} disabled={busy} onScan={(c) => void scan(c, false)} />}
```
with `const pretend = practice?.pretend(step) ?? null;` next to `const p = progress(task, steps);`.

- [x] **Step 5: Check** — tsc; eslint on the file → silent.

---

### Task 7: The stations: exports, `HandoverModal practice`, `onAttention`

**Files:**
- Modify: `kit/desk/DeskStation.tsx`
- Modify: `kit/picker/PickerStation.tsx`

- [x] **Step 1: `DeskStation.tsx` exports** — `function NewOrderCard` → `export function NewOrderCard`; `function HandoverModal` → `export function HandoverModal`.

- [x] **Step 2: `HandoverModal practice`** (choice F) — import `pretendFor` from `"../../../../v/practice/practice-codes"`; add the prop:

```tsx
  /** Inside a practice run: its scan field translates practice codes, and the Pretend scan is the code this scan wants. */
  practice?: boolean;
```
(destructure `practice = false`). After `thenText`:

```tsx
  // The real code this scan wants: the practice run's Pretend scan scans the practice code that stands for it.
  const expected =
    step === "hole" ? hole : step === "bags" ? box : step === "heroes" ? (heroCode ?? "") : (order.runners[0]?.registrationCode ?? "");
```
and the scan field becomes `<ScanInput label={prompt} onScan={onScan} practice={practice} pretend={practice ? pretendFor(expected) : null} />`.

- [x] **Step 3: `DeskStation onAttention`** (spec 6.3) — the prop:

```tsx
  /** Practice run (v/practice): true while this desk has an alert or an order Ready, so the run says a real task waits. */
  onAttention?: (waiting: boolean) => void;
```
`useEffect` added to the React import. Before `if (initialStations.length === 0)`:

```tsx
  const waiting = alerts.length > 0 || (board?.open.some((o) => o.status === "ready") ?? false);
  useEffect(() => {
    onAttention?.(waiting);
  }, [waiting, onAttention]);
```

- [x] **Step 4: `PickerStation.tsx`** — `function OfferCard` → `export function OfferCard`; the signature becomes:

```tsx
export default function PickerStation({
  eventId,
  onAttention,
}: {
  eventId: string;
  /** Practice run (v/practice): true while a real offer or an accepted real task is on this screen. */
  onAttention?: (waiting: boolean) => void;
}) {
```
After `useEffect(() => onPush(() => void refreshRef.current()), []);`:

```tsx
  const waiting = state?.task?.status === "offered" || state?.task?.status === "accepted";
  useEffect(() => {
    onAttention?.(waiting);
  }, [waiting, onAttention]);
```

- [x] **Step 5: Check** — tsc; eslint on both files → silent.

---

### Task 8: The import rule on `v/practice/**` (spec 7.3)

**Files:**
- Modify: `eslint.config.mjs`

- [x] **Step 1: Write a file that breaks the rule** — `v/practice/_lint-check.ts`:

```ts
import { postExpo } from "../../admin/(protected)/kit/expo-client";
import ScanInput, { postKit } from "../../admin/(protected)/kit/ScanInput";
import { postCorp } from "../../admin/(protected)/kit/corporate-client";
import { postInventory } from "../../admin/(protected)/kit/inventory-client";
import { onPush } from "@/lib/push-client";

export const all = [postExpo, ScanInput, postKit, postCorp, postInventory, onPush];
```
Run `npx eslint "src/app/(app)/v/practice/_lint-check.ts"`. Expected **before** the rule: no `no-restricted-imports` error (the test is meaningful).

- [x] **Step 2: The rule** — in `eslint.config.mjs`, after `...nextTs,`:

```js
  {
    // The practice run never writes kit data (docs/v-practice-run-design.md section 7.3): its handlers come from the
    // script, and its only request is POST /api/v/practice.
    files: ["src/app/(app)/v/practice/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/expo-client", "**/corporate-client", "**/inventory-client", "**/push-client"],
              message: "A practice run calls no kit API and no push: its handlers come from the script.",
            },
            {
              group: ["**/kit/ScanInput"],
              importNames: ["postKit"],
              message: "postKit writes kit data: a practice run never calls it.",
            },
          ],
        },
      ],
    },
  },
```

- [x] **Step 3: Run it again** — `npx eslint "src/app/(app)/v/practice/_lint-check.ts"`. Expected: exactly **5** `no-restricted-imports` errors (expo-client, postKit, corporate-client, inventory-client, push-client) and none for the default `ScanInput` import. If 0 errors: the `files` glob doesn't match the `(app)` folder. Check with `npx eslint --print-config "src/app/(app)/v/practice/_lint-check.ts" | grep -c no-restricted-imports` and fix the glob (e.g. `"src/app/\\(app\\)/v/practice/**"`) until it does.

- [x] **Step 4: Delete `_lint-check.ts`.** `npx eslint --max-warnings=0 eslint.config.mjs` → silent.

---

### Task 9: The pretend data

**Files:**
- Create: `v/practice/scripts/data.ts`

- [x] **Step 1: Write it**

```ts
import type { DeskLookup, DeskOrder, DeskRunner, PickerTask } from "@/lib/expo";
import { PRETEND } from "../practice-codes";

/*
 * The practice run's pretend runner, order and tasks, typed as the real screens' data: if those types change, tsc
 * fails here, so the practice can't drift from the real cards without anyone noticing. Sample data only: Asha K is
 * not a runner, and nothing here is ever sent.
 */

export const ASHA: DeskRunner = {
  registrationId: "practice-asha",
  name: "Asha K",
  registrationCode: PRETEND.pass,
  bib: PRETEND.bib,
  category: "10K",
  tshirt: "M",
  blocker: null,
  deskRemark: null,
  deskRemarkOpen: false,
  savedKit: false,
  hasSpecialRemark: false,
  defaultItems: { bib: 1, tshirt: { M: 1 }, bags: 1, superhero: 0 },
};

/** Desk step 1: what scanning her pass finds. */
export const LOOKUP: DeskLookup = { scanned: ASHA, group: [], bookingCode: null };

const ORDER: DeskOrder = {
  id: "practice-order",
  code: "K-0417",
  station: PRETEND.desk,
  status: "picking",
  crate: PRETEND.hole,
  createdAt: "2026-12-15T04:30:00.000Z",
  readyAt: null,
  fulfilledAt: null,
  runners: [
    {
      name: ASHA.name,
      bib: ASHA.bib,
      tshirt: "M",
      category: ASHA.category,
      registrationCode: PRETEND.pass,
      bookingCode: null,
    },
  ],
  tasks: [
    { kind: "bib", status: "done" },
    { kind: "tshirt", status: "accepted" },
  ],
  bagsNeeded: 1,
  heroesNeeded: 0,
  heroCode: null,
  special: null,
};

/** Desk step 3: being picked. */
export const PICKING_ORDER = ORDER;

/** Desk steps 4-5: ready; the handover takes one bag from BAG-B. */
export const READY_ORDER: DeskOrder = {
  ...ORDER,
  status: "ready",
  readyAt: ORDER.createdAt,
  tasks: [
    { kind: "bib", status: "done" },
    { kind: "tshirt", status: "done" },
  ],
};

export const SHIRTS = 2;

/** Picker steps 2-4: 2 T-shirts size M from bin TS-M for pigeonhole B4. */
export function teeTask(status: PickerTask["status"], picked: number): PickerTask {
  return {
    id: "practice-tee",
    kind: "tshirt",
    status,
    offerExpiresAt: null,
    orderCode: ORDER.code,
    orderKind: "expo",
    crate: PRETEND.hole,
    bins: [
      {
        code: "TS-M",
        size: "M",
        count: SHIRTS,
        picked,
        opened: true,
        empty: false,
        lines: Array.from({ length: SHIRTS }, (_, i) => ({
          lineId: `practice-tee-${i + 1}`,
          size: "M",
          bib: null,
          picked: i < picked,
        })),
      },
    ],
    allPicked: picked >= SHIRTS,
    corp: null,
  };
}

/** Picker step 5: BIB 10234 from bin BF-10201-10300 for B4. Its number shows once the bin is open, as on the day. */
export function bibTask(opened: boolean, picked: boolean): PickerTask {
  return {
    id: "practice-bib",
    kind: "bib",
    status: "accepted",
    offerExpiresAt: null,
    orderCode: ORDER.code,
    orderKind: "expo",
    crate: PRETEND.hole,
    bins: [
      {
        code: PRETEND.bibBin,
        size: null,
        count: 1,
        picked: picked ? 1 : 0,
        opened,
        empty: false,
        lines: [{ lineId: "practice-bib-1", size: null, bib: opened ? PRETEND.bib : null, picked }],
      },
    ],
    allPicked: picked,
    corp: null,
  };
}
```

- [x] **Step 2: Check** — tsc; eslint on the file → silent.

---

### Task 10: The script types and the frame

**Files:**
- Create: `v/practice/script.ts`
- Create: `v/practice/PracticeRunner.tsx`

- [x] **Step 1: `v/practice/script.ts`** (choice G)

```ts
import type { ReactNode } from "react";

/** A wrong scan ("Not that one." and the line) or a tip (its own head, e.g. "Decline:"). */
export type Coach = { head?: string; text: string };

/** What a step's render gets from the runner. */
export interface RunContext<S> {
  state: S;
  /** Changes the script's state (merged into it). */
  set: (patch: Partial<S>) => void;
  /** The next step, with a state change; clears the coaching. After the last step: the finish screen. */
  next: (patch?: Partial<S>) => void;
  /** An earlier step (index from 0), e.g. desk step 5's Close back to step 4. */
  goTo: (index: number, patch?: Partial<S>) => void;
  /** A wrong scan (a string: "Not that one." and a buzz) or a tip (with its own head); null clears it. */
  coach: (c: Coach | string | null) => void;
  /** When this step began, and now (a step with tick re-renders every second). */
  since: number;
  now: number;
}

export interface ScriptStep<S> {
  /** "Your turn": one bold instruction. */
  say: (s: S) => string;
  /** And one line of why. */
  why: (s: S) => string;
  /** The real card for that moment, filled with pretend data. No hooks here: it is called during the runner's render. */
  render: (ctx: RunContext<S>) => ReactNode;
  /** Moves on by itself after this many ms (desk step 3). */
  auto?: number;
  /** The offer chime and vibration while on this step (picker step 2). */
  ring?: boolean;
  /** Re-render every second (the offer countdown). */
  tick?: boolean;
}

export interface Script<S> {
  role: "desk" | "picker";
  /** The intro card: title, one line, a 3-line outline and the sheet line. */
  title: string;
  intro: string;
  outline: [string, string, string];
  sheetLine: string;
  initial: S;
  steps: ScriptStep<S>[];
  /** The finish card. text follows "Saved. ". */
  finish: { title: string; text: string; back: string };
}
```

- [x] **Step 2: `v/practice/PracticeRunner.tsx`** (spec 2.2, 6.1, 6.3; choices Q, T)

```tsx
"use client";

import { useEffect, useState } from "react";
import { Button, Icon } from "@/components/ds";
import { buzz, useRinging } from "../../admin/(protected)/kit/sound";
import type { Coach, RunContext, Script } from "./script";

type Phase = "intro" | "run" | "finish";
type SaveState = "saving" | "saved" | "preview" | "failed";

/**
 * The practice run's frame (docs/v-practice-run-design.md section 2.2): the yellow PRACTICE bar with Step N of M and
 * Leave, a progress line, the blue real-task bar, Your turn with its coaching, the step's real card, then Finish
 * practice and the save. Owns every bit of state; Leave keeps nothing. Its only request is POST /api/v/practice.
 */
export default function PracticeRunner<S>({
  script,
  save,
  attention,
  onLeave,
  onSaved,
}: {
  script: Script<S>;
  /** A volunteer's run is saved; an admin's preview never is (nothing is sent). */
  save: boolean;
  /** A real offer, task or desk alert is waiting on the role's screen underneath (the station's onAttention). */
  attention: boolean;
  onLeave: () => void;
  /** Saved: the page re-reads its data, so the card and the menu item go. */
  onSaved: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("intro");
  const [index, setIndex] = useState(0);
  const [state, setState] = useState<S>(script.initial);
  const [coach, setCoach] = useState<Coach | null>(null);
  const [since, setSince] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [saveState, setSaveState] = useState<SaveState>("saving");
  const total = script.steps.length;
  const step = phase === "run" ? script.steps[index] : null;

  useRinging(!!step?.ring);

  const tick = !!step?.tick;
  useEffect(() => {
    if (!tick) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [tick]);

  // A step that moves on by itself (desk step 3). Never the last step.
  const auto = step?.auto;
  useEffect(() => {
    if (!auto) return;
    const timer = setTimeout(() => {
      const t = Date.now();
      setIndex((i) => i + 1);
      setCoach(null);
      setSince(t);
      setNow(t);
    }, auto);
    return () => clearTimeout(timer);
  }, [auto, index]);

  async function finish() {
    if (!save) {
      setSaveState("preview");
      return;
    }
    setSaveState("saving");
    const res = await fetch("/api/v/practice", { method: "POST" })
      .then((r) => r.json() as Promise<{ ok?: boolean; saved?: boolean }>)
      .catch(() => null);
    if (res?.ok && res.saved) {
      setSaveState("saved");
      onSaved();
    } else {
      setSaveState("failed");
    }
  }

  function goTo(i: number, patch?: Partial<S>) {
    if (patch) setState((s) => ({ ...s, ...patch }));
    setCoach(null);
    const t = Date.now();
    setSince(t);
    setNow(t);
    if (i < total) {
      setPhase("run");
      setIndex(i);
      return;
    }
    setPhase("finish");
    void finish();
  }

  const ctx: RunContext<S> = {
    state,
    set: (patch) => setState((s) => ({ ...s, ...patch })),
    next: (patch) => goTo(index + 1, patch),
    goTo,
    coach: (c) => {
      if (typeof c === "string") buzz();
      setCoach(typeof c === "string" ? { text: c } : c);
    },
    since,
    now,
  };

  const pct = phase === "intro" ? 0 : phase === "finish" ? 100 : Math.round((index / total) * 100);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={script.title}
      className="fixed inset-0 z-[90] flex flex-col overflow-y-auto bg-surface-page"
    >
      <div className="sticky top-0 z-10 bg-[#FEF0C7] pt-[env(safe-area-inset-top)] text-[#93370D]">
        <div className="mx-auto flex h-12 max-w-5xl items-center gap-2 px-3">
          <span className="rounded-4 bg-[#93370D] px-1.5 py-0.5 text-12 font-bold tracking-wide text-[#FEF0C7]">PRACTICE</span>
          <span className="text-14">nothing is real</span>
          <span className="ml-auto text-14 font-semibold tabular-nums">{phase === "run" ? `Step ${index + 1} of ${total}` : ""}</span>
          <button
            type="button"
            onClick={onLeave}
            aria-label="Leave the practice"
            className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[#FEDF89]"
          >
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="h-1 bg-[#FEDF89]">
          <div className="h-full bg-[#DC6803] transition-[width] duration-300" style={{ width: `${pct}%` }} />
        </div>
        {attention && (
          <div role="status" className="flex items-center gap-3 bg-[#EFF8FF] px-3 py-2.5 text-14 text-on-tint-blue">
            <p className="min-w-0 flex-1">
              <span className="font-semibold">A real task is waiting.</span> Leave the practice to take it.
            </p>
            <Button size="sm" variant="dark" onClick={onLeave}>
              Leave practice
            </Button>
          </div>
        )}
      </div>

      <div className={`mx-auto w-full px-3 pb-8 pt-4 ${script.role === "desk" ? "max-w-5xl" : "max-w-lg"}`}>
        {phase === "intro" && (
          <section className="mx-auto max-w-lg rounded-12 border border-line bg-white p-5">
            <h1 className="text-24 font-semibold text-ink">{script.title}</h1>
            <p className="mt-1 text-14 text-ink-secondary">{script.intro}</p>
            <ol className="mt-4 flex list-decimal flex-col gap-1.5 pl-5 text-14 text-ink">
              {script.outline.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
            <p className="mt-4 rounded-8 bg-surface-tertiary px-3 py-2.5 text-12 text-ink-secondary">{script.sheetLine}</p>
            <Button variant="dark" className="mt-5 h-12! w-full text-16!" onClick={() => goTo(0)}>
              Begin
            </Button>
          </section>
        )}

        {step && (
          <>
            <section aria-live="polite" className="mb-4 rounded-12 border border-line border-l-[5px] border-l-dark bg-white px-4 py-3">
              <p className="text-12 font-semibold uppercase tracking-wide text-ink-tertiary">Your turn</p>
              <p className="mt-1 text-18 font-semibold text-ink">{step.say(state)}</p>
              <p className="mt-0.5 text-14 text-ink-secondary">{step.why(state)}</p>
              {coach && (
                <p
                  className={`mt-2 rounded-8 px-3 py-2 text-14 ${
                    coach.head ? "bg-tint-orange text-on-tint-orange" : "bg-tint-red text-on-tint-red"
                  }`}
                >
                  <span className="font-semibold">{coach.head ?? "Not that one."}</span> {coach.text}
                </p>
              )}
            </section>
            {step.render(ctx)}
            {index === total - 1 && (
              <Button variant="dark" className="mt-4 h-12! w-full text-16!" onClick={() => goTo(total)}>
                Finish practice
              </Button>
            )}
          </>
        )}

        {phase === "finish" && (
          <section className="mx-auto flex max-w-lg flex-col items-center gap-3 rounded-12 border border-line bg-white p-6 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-tint-green text-on-tint-green">
              <Icon name="check" size={28} />
            </span>
            <h1 className="text-24 font-semibold text-ink">{script.finish.title}</h1>
            <p className="text-14 text-ink-secondary">
              {saveState === "saving"
                ? "Saving…"
                : saveState === "saved"
                  ? `Saved. ${script.finish.text}`
                  : saveState === "preview"
                    ? "Admin preview: not saved."
                    : "Couldn't save it: the practice stays in your menu."}
            </p>
            <Button variant="dark" disabled={saveState === "saving"} className="h-12! w-full text-16!" onClick={onLeave}>
              {script.finish.back}
            </Button>
          </section>
        )}
      </div>
    </div>
  );
}
```

- [x] **Step 3: Check** — tsc; eslint on both files → silent (the Task 8 rule passes: no kit client imported).

---

### Task 11: The desk script (spec 2.3)

**Files:**
- Create: `v/practice/scripts/desk.tsx`

- [x] **Step 1: Write it** (choices G, H)

```tsx
import type { ReactNode } from "react";
import { Card, Icon, StatusPill } from "@/components/ds";
import ScanInput, { ResultBanner } from "../../../admin/(protected)/kit/ScanInput";
import { HandoverModal, NewOrderCard } from "../../../admin/(protected)/kit/desk/DeskStation";
import { PRETEND, pretendFor } from "../practice-codes";
import type { Script } from "../script";
import { ASHA, LOOKUP, READY_ORDER } from "./data";

/*
 * The desk practice (docs/v-practice-run-design.md section 2.3): six steps, one pretend runner, Asha K, from her pass
 * to her kit in hand. The real scan field, New order card and handover pop-up, with pretend data. The Ready and Being
 * picked rows are drawn here with the desk's own look: in DeskStation they are inline, not components (choice G).
 */

type DeskRun = { selected: string[]; holeScanned: boolean };

const SCAN_LABEL = "Scan runner pass / BIB, or a pigeonhole label to hand over";
const ORDER_MADE = { tone: "done" as const, title: "Order K-0417 → pigeonhole B4", text: "Ask the runner to wait; it turns Ready on the right." };

/** The desk's two columns: the left side, then Ready to hand over and Being picked. */
function DeskFrame({
  children,
  stage,
  onOpen,
}: {
  children: ReactNode;
  stage: "none" | "picking" | "ready";
  onOpen?: () => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
      <div className="flex min-w-0 flex-col gap-4">
        <Card title={`Ready to hand over (${stage === "ready" ? 1 : 0})`}>
          {stage === "ready" ? (
            <button
              type="button"
              onClick={onOpen}
              className="flex w-full items-center gap-3 rounded-8 border border-[#ABEFC6] bg-tint-green px-4 py-3 text-left hover:border-[#75E0A7]"
            >
              <span className="text-24 font-semibold text-on-tint-green">{PRETEND.hole}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-14 font-medium text-ink">{ASHA.name}</span>
                <span className="block text-12 text-ink-tertiary">{READY_ORDER.code} · ready just now</span>
              </span>
              <Icon name="chevronRight" size={18} className="text-on-tint-green" />
            </button>
          ) : (
            <p className="text-14 text-ink-muted">Nothing ready yet.</p>
          )}
        </Card>
        <Card title={`Being picked (${stage === "picking" ? 1 : 0})`}>
          {stage === "picking" ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-1">
              <span className="w-16 text-16 font-semibold text-ink">{PRETEND.hole}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-14 text-ink">{ASHA.name}</span>
                <span className="block text-12 text-ink-tertiary">{READY_ORDER.code} · 0:05</span>
              </span>
              <span className="flex gap-1">
                <StatusPill tone="active">BIB ✓</StatusPill>
                <StatusPill tone="info">T-shirt …</StatusPill>
              </span>
              <span className="basis-full text-12 text-ink-tertiary">In the practice it turns Ready in a few seconds.</span>
            </div>
          ) : (
            <p className="text-14 text-ink-muted">No orders being picked.</p>
          )}
        </Card>
      </div>
    </div>
  );
}

export const DESK_SCRIPT: Script<DeskRun> = {
  role: "desk",
  title: "Practice: Collection desk",
  intro: "You'll serve one pretend runner, Asha K, from her pass to her kit in hand. It takes about 3 minutes.",
  outline: [
    "Scan her pass and start her order",
    "Wait while a picker fills the pigeonhole",
    "Hand over: pigeonhole, bag box, her pass",
  ],
  sheetLine: "Scan the codes on the practice sheet with the camera, as on the day. No sheet? Tap Pretend scan.",
  initial: { selected: [], holeScanned: false },
  steps: [
    // 1
    {
      say: () => "Scan Asha's runner pass",
      why: () => "Her pass QR is on her phone or printout. Tap the camera button, or use the sheet.",
      render: (ctx) => (
        <DeskFrame stage="none">
          <Card>
            <ScanInput
              label={SCAN_LABEL}
              practice
              pretend={pretendFor(PRETEND.pass)}
              onScan={(v) => {
                if (v === PRETEND.pass) ctx.next({ selected: [ASHA.registrationId] });
                else if (v === PRETEND.hole) ctx.coach("That's the pigeonhole label. Scan Asha's runner pass first.");
                else ctx.coach("Scan Asha's runner pass: PRACTICE-PASS-ASHA on the sheet.");
              }}
            />
          </Card>
        </DeskFrame>
      ),
    },
    // 2
    {
      say: () => "Check the runner, then Create order",
      why: () => "Family or friends? Their passes add more runners to the same order.",
      render: (ctx) => (
        <DeskFrame stage="none">
          <NewOrderCard
            lookup={LOOKUP}
            selected={ctx.state.selected}
            onChange={(ids) => ctx.set({ selected: ids })}
            busy={false}
            onCreate={async () => {
              ctx.next();
              return true;
            }}
            onClear={() =>
              ctx.coach({ head: "Clear:", text: "for real it drops the runner and you scan again. Here, tap Create order." })
            }
          />
        </DeskFrame>
      ),
    },
    // 3: moves on by itself (spec 9.5)
    {
      say: () => "Ask Asha to wait",
      why: () => "A picker is filling pigeonhole B4. It moves to Ready by itself.",
      auto: 3000,
      render: () => (
        <DeskFrame stage="picking">
          <ResultBanner banner={ORDER_MADE} />
        </DeskFrame>
      ),
    },
    // 4
    {
      say: () => "B4 is ready: take the kit and scan pigeonhole B4",
      why: () => "Scanning its label opens the handover.",
      render: (ctx) => (
        <DeskFrame stage="ready" onOpen={() => ctx.next({ holeScanned: false })}>
          <Card>
            <ScanInput
              label={SCAN_LABEL}
              practice
              pretend={pretendFor(PRETEND.hole)}
              onScan={(v) => {
                if (v === PRETEND.hole || v === READY_ORDER.code) ctx.next({ holeScanned: true });
                else if (v === PRETEND.pass)
                  ctx.coach("That's Asha's pass. Scan the pigeonhole label B4 first; her pass is the last scan.");
                else ctx.coach("Scan pigeonhole B4's label: PRACTICE-HOLE-B4 on the sheet.");
              }}
            />
          </Card>
        </DeskFrame>
      ),
    },
    // 5: the real handover pop-up, above the run (choice H)
    {
      say: (s) =>
        s.holeScanned
          ? "Take one bag and scan bag box BAG-B; last, scan Asha's pass"
          : "Scan pigeonhole B4, then the bag box, then Asha's pass",
      why: () => "The count of bags at your desk drops by one. Her pass proves the kit goes to the right runner.",
      render: (ctx) => (
        <DeskFrame stage="ready">
          <HandoverModal
            key={`practice:${ctx.state.holeScanned}`}
            order={READY_ORDER}
            holeScanned={ctx.state.holeScanned}
            canCancel={false}
            practice
            onClose={() => ctx.goTo(3)}
            onConfirm={() => ctx.next()}
            onCancelOrder={() => undefined}
          />
        </DeskFrame>
      ),
    },
    // 6
    {
      say: () => "Handed over. That's the whole desk.",
      why: () => "One more card, then you're done.",
      render: () => (
        <DeskFrame stage="none">
          <ResultBanner banner={{ tone: "done", title: "Handed over K-0417", text: "Pigeonhole B4 is free · 1 bag from BAG-B" }} />
          <Card title="When it doesn't go like this">
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-14 text-ink">
              <li>
                <span className="font-semibold">No free pigeonhole:</span> finish a handover first; the order waits.
              </li>
              <li>
                <span className="font-semibold">No pass, or a kit change:</span> send the runner to the Support desk.
              </li>
              <li>
                <span className="font-semibold">Ready for over a minute, runner gone:</span> the card turns orange; call the
                supervisor.
              </li>
              <li>
                <span className="font-semibold">Anything stuck:</span> call the supervisor. Don&apos;t hand over without the
                three scans.
              </li>
            </ul>
          </Card>
        </DeskFrame>
      ),
    },
  ],
  finish: {
    title: "You're ready for the desk",
    text: "The practice leaves your app now; ask the supervisor if you want another go.",
    back: "Back to my desk",
  },
};
```

- [x] **Step 2: Check** — tsc; eslint on the file → silent.

---

### Task 12: The picker script (spec 2.4)

**Files:**
- Create: `v/practice/scripts/picker.tsx`

- [x] **Step 1: Write it** (choices A, I, J)

```tsx
import { Button, Card, StatusPill } from "@/components/ds";
import { ResultBanner, type Alert } from "../../../admin/(protected)/kit/ScanInput";
import { OfferCard } from "../../../admin/(protected)/kit/picker/PickerStation";
import TaskScreen from "../../../admin/(protected)/kit/picker/TaskScreen";
import type { Step } from "../../../admin/(protected)/kit/picker/steps";
import { chime } from "../../../admin/(protected)/kit/sound";
import { PRETEND, type Pretend } from "../practice-codes";
import type { Coach, RunContext, Script } from "../script";
import { SHIRTS, bibTask, teeTask } from "./data";

/*
 * The picker practice (docs/v-practice-run-design.md section 2.4): seven steps. Start, accept the T-shirt task that
 * rings, scan 2 shirts and pigeonhole B4, then a BIB task (bin label, BIB 10234, B4: choice A), Pause, and the two
 * buttons for when it goes wrong. The real offer card and task screen, with pretend data. The paused / active card is
 * drawn here with the station's look (choice G).
 */

type PickerRun = { shirts: number; binOpen: boolean; bibPicked: boolean; alert: Alert | null };

const BIN_TIP: Coach = { head: "Bin empty:", text: "for real it moves you to the next bin or back to the queue. Here, keep scanning." };
const GIVE_TIP: Coach = { head: "Give back:", text: "for real the task goes to someone else. Here, keep going." };

/** The picker's paused / active card, as on the station. */
function StationCard({ active, onToggle }: { active: boolean; onToggle: () => void }) {
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-18 font-semibold text-ink">{active ? "You're active" : "You're paused"}</p>
          <p className="text-14 text-ink-tertiary">{active ? "Waiting for a task · 0 in the queue" : "Tap Start to receive tasks."}</p>
        </div>
        {active ? (
          <Button onClick={onToggle} className="h-12! px-5!">
            Pause
          </Button>
        ) : (
          <Button variant="green" onClick={onToggle} className="h-12! px-6! text-16!">
            Start
          </Button>
        )}
      </div>
      <div className="mt-4 border-t border-line-secondary pt-3">
        <p className="mb-2 text-12 font-medium uppercase tracking-wide text-ink-tertiary">Your items</p>
        <div className="flex flex-wrap gap-2">
          <StatusPill tone="pending">T-shirt</StatusPill>
          <StatusPill tone="pending">BIB</StatusPill>
        </div>
        <p className="mt-2 text-12 text-ink-muted">In the practice: T-shirt and BIB, whatever the supervisor gave you.</p>
      </div>
    </Card>
  );
}

/** The T-shirt task's Pretend scans: each shirt, then the pigeonhole. */
function teePretend(step: Step): Pretend | null {
  if (step.type === "shirts") return { label: "T-shirt M", code: "PRACTICE-TEE-M", wrongCode: "PRACTICE-HOLE-B4" };
  if (step.type === "drop") return { label: "pigeonhole B4", code: "PRACTICE-HOLE-B4", wrongCode: "PRACTICE-TEE-M" };
  return null;
}

/** The BIB task's Pretend scans: the bin label, the BIB, then the pigeonhole. */
function bibPretend(step: Step): Pretend | null {
  if (step.type === "open") return { label: "BIB bin BF-10201-10300", code: "PRACTICE-BIN-BIB", wrongCode: "PRACTICE-BIB-10234" };
  if (step.type === "bib") return { label: "BIB 10234", code: "PRACTICE-BIB-10234", wrongCode: "PRACTICE-TEE-M" };
  if (step.type === "drop") return { label: "pigeonhole B4", code: "PRACTICE-HOLE-B4", wrongCode: "PRACTICE-BIB-10234" };
  return null;
}

/** One scan in the T-shirt task (steps 3 and 4). True = it moved the task on, as TaskScreen's onScan expects. */
function teeScan(ctx: RunContext<PickerRun>, code: string): boolean {
  const { shirts } = ctx.state;
  if (code === PRETEND.shirt) {
    if (shirts >= SHIRTS) {
      ctx.set({ alert: { tone: "error", title: "Not needed: you have both shirts", text: "Now scan pigeonhole B4." } });
      ctx.coach("That's another shirt: you already have both. Now scan pigeonhole B4.");
      return false;
    }
    const n = shirts + 1;
    chime();
    const alert: Alert = { tone: "done", title: `T-shirt M ${n} of ${SHIRTS} ✓` };
    if (n >= SHIRTS) ctx.next({ shirts: n, alert: { ...alert, text: "Now put them in pigeonhole B4 and scan its label." } });
    else {
      ctx.set({ shirts: n, alert });
      ctx.coach(null);
    }
    return true;
  }
  if (code === PRETEND.hole) {
    if (shirts < SHIRTS) {
      ctx.set({ alert: { tone: "warn", title: "Not all picked yet", text: `Scan ${SHIRTS - shirts} more T-shirt M first.` } });
      ctx.coach("That's pigeonhole B4. Scan the shirts first, the pigeonhole last.");
      return false;
    }
    ctx.next({ alert: { tone: "done", title: "Done: B4 has its T-shirts", text: "Here comes the next task." } });
    return true;
  }
  ctx.set({ alert: { tone: "error", title: `Not for this task: ${code}`, text: shirts < SHIRTS ? "Scan the QR on a size M shirt." : "Scan pigeonhole B4." } });
  ctx.coach(shirts < SHIRTS ? "Scan a T-shirt M: PRACTICE-TEE-M on the sheet." : "Scan pigeonhole B4: PRACTICE-HOLE-B4 on the sheet.");
  return false;
}

/** One scan in the BIB task (step 5): the bin label, BIB 10234, then B4. */
function bibScan(ctx: RunContext<PickerRun>, code: string): boolean {
  const { binOpen, bibPicked } = ctx.state;
  if (!binOpen) {
    if (code === PRETEND.bibBin) {
      ctx.set({ binOpen: true, alert: { tone: "done", title: `Bin ${PRETEND.bibBin} open`, text: "Take BIB 10234, then scan it." } });
      ctx.coach(null);
      return true;
    }
    ctx.set({ alert: { tone: "warn", title: "Scan the bin first", text: `Bin ${PRETEND.bibBin}, then BIB 10234.` } });
    ctx.coach(
      code === PRETEND.bib
        ? "That's the BIB. Scan the bin's label first: it opens the bin."
        : "Scan the BIB bin's label: PRACTICE-BIN-BIB on the sheet."
    );
    return false;
  }
  if (!bibPicked) {
    if (code === PRETEND.bib) {
      ctx.set({ bibPicked: true, alert: { tone: "done", title: "BIB 10234 ✓", text: "Now put it in pigeonhole B4 and scan its label." } });
      ctx.coach(null);
      return true;
    }
    ctx.set({ alert: { tone: "error", title: `Not BIB 10234: ${code}`, text: "Take BIB 10234 from the bin and scan it." } });
    ctx.coach(
      code === PRETEND.hole
        ? "That's pigeonhole B4. Scan BIB 10234 first, the pigeonhole last."
        : code === PRETEND.shirt
          ? "That's a T-shirt QR. Take BIB 10234 from the bin and scan it."
          : "Scan BIB 10234: PRACTICE-BIB-10234 on the sheet."
    );
    return false;
  }
  if (code === PRETEND.hole) {
    ctx.next({ alert: { tone: "done", title: "Done: B4 has its BIB", text: "Waiting for the next task." } });
    return true;
  }
  ctx.set({ alert: { tone: "warn", title: "Already picked", text: "Now scan pigeonhole B4." } });
  ctx.coach(code === PRETEND.bib ? "That's the BIB again. Scan pigeonhole B4." : "Scan pigeonhole B4: PRACTICE-HOLE-B4 on the sheet.");
  return false;
}

/** The real task screen with the pretend T-shirt task (steps 3 and 4: one instance, so the camera keeps running). */
function teeScreen(ctx: RunContext<PickerRun>) {
  return (
    <TaskScreen
      key="practice-tee"
      task={teeTask("accepted", ctx.state.shirts)}
      alert={ctx.state.alert}
      note={null}
      onDismissNote={() => undefined}
      connError={false}
      busy={false}
      practice={{ pretend: teePretend }}
      onScan={async (code) => teeScan(ctx, code)}
      onBinEmpty={() => ctx.coach(BIN_TIP)}
      onGiveBack={() => ctx.coach(GIVE_TIP)}
    />
  );
}

export const PICKER_SCRIPT: Script<PickerRun> = {
  role: "picker",
  title: "Practice: Picker",
  intro: "You'll take two pretend tasks for runner Asha K and put them in pigeonhole B4. About 3 minutes.",
  outline: [
    "Start, then accept the task that rings",
    "Scan each thing you pick, then the pigeonhole",
    "Pause when you take a break",
  ],
  sheetLine: "Point the camera at the practice sheet, as on the day. No sheet? Tap Pretend scan.",
  initial: { shirts: 0, binOpen: false, bibPicked: false, alert: null },
  steps: [
    // 1
    {
      say: () => "Tap Start to get tasks",
      why: () => "You only get tasks for your items. Paused, nothing rings.",
      render: (ctx) => <StationCard active={false} onToggle={() => ctx.next()} />,
    },
    // 2: the offer rings (choice I)
    {
      say: () => "A task rings: tap Accept",
      why: () => "Accept it quickly. If you don't, it goes to the next picker.",
      ring: true,
      tick: true,
      render: (ctx) => (
        <div className="flex flex-col gap-4">
          <StationCard
            active
            onToggle={() => ctx.coach({ head: "Pause:", text: "for real it hands the ringing task back. Here, tap Accept." })}
          />
          <OfferCard
            task={teeTask("offered", 0)}
            notMine={false}
            secondsLeft={Math.max(20, 60 - Math.floor((ctx.now - ctx.since) / 1000))}
            busy={false}
            onAccept={() => ctx.next()}
            onDecline={() => ctx.coach({ head: "Decline:", text: "only when you can't take it right now. Here, tap Accept." })}
          />
        </div>
      ),
    },
    // 3
    {
      say: () => "Pick 2 T-shirts size M: scan each one",
      why: () => "Every M shirt has the same QR. Scan it once per shirt.",
      render: teeScreen,
    },
    // 4
    {
      say: () => "Put them in pigeonhole B4 and scan its label",
      why: () => "The scan tells the desk the shirts are in.",
      render: teeScreen,
    },
    // 5: a BIB task, no offer step (choice A: the bin label first)
    {
      say: (s) =>
        !s.binOpen
          ? "Next task, BIB 10234: scan the BIB bin's label"
          : !s.bibPicked
            ? "Take BIB 10234 and scan it"
            : "Now scan pigeonhole B4",
      why: (s) =>
        !s.binOpen
          ? "BIBs are filed in bins of 100. The label opens the bin."
          : !s.bibPicked
            ? "Scan the BIB itself, not the bin."
            : "Same as before: the pigeonhole is always the last scan.",
      render: (ctx) => (
        <TaskScreen
          key="practice-bib"
          task={bibTask(ctx.state.binOpen, ctx.state.bibPicked)}
          alert={ctx.state.alert}
          note={null}
          onDismissNote={() => undefined}
          connError={false}
          busy={false}
          practice={{ pretend: bibPretend }}
          onScan={async (code) => bibScan(ctx, code)}
          onBinEmpty={() => ctx.coach(BIN_TIP)}
          onGiveBack={() => ctx.coach(GIVE_TIP)}
        />
      ),
    },
    // 6
    {
      say: () => "Going on a break? Tap Pause",
      why: () => "Pause hands back any task that is still ringing. Start again when you're back.",
      render: (ctx) => (
        <div className="flex flex-col gap-4">
          <StationCard active onToggle={() => ctx.next()} />
          <ResultBanner banner={ctx.state.alert} />
        </div>
      ),
    },
    // 7
    {
      say: () => "Two buttons for when it goes wrong",
      why: () => "They're on the task screen, under the step.",
      render: () => (
        <Card>
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-14 text-ink">
            <li>
              <span className="font-semibold">Bin empty:</span> the bin has none of that size. Tap it; the task moves to the
              next bin or back to the queue.
            </li>
            <li>
              <span className="font-semibold">Give back:</span> you can&apos;t finish (wrong items, called away). The task goes
              to someone else.
            </li>
            <li>
              <span className="font-semibold">Battery under 10%:</span> no new tasks until you charge. Finish the one you have.
            </li>
            <li>
              <span className="font-semibold">Anything else:</span> call the supervisor.
            </li>
          </ul>
        </Card>
      ),
    },
  ],
  finish: {
    title: "You're ready to pick",
    text: "The practice leaves your app now. Tap Start on your screen when the supervisor says go.",
    back: "Back to my screen",
  },
};
```

- [x] **Step 2: Check** — tsc; eslint on the file → silent. If eslint's `react-hooks` rules flag `teeScreen` (a function returning JSX, called as `render`), rename nothing: it calls no hook. Note any such flag in Progress and fix it by inlining.

---

### Task 13: The offer card, the menu item and the run in `VolunteerApp`

**Files:**
- Create: `v/practice/PracticeOffer.tsx`
- Modify: `v/VolunteerApp.tsx`

- [x] **Step 1: `v/practice/PracticeOffer.tsx`** (spec 2.1; choice P)

```tsx
"use client";

import { useCallback, useSyncExternalStore } from "react";
import { Button } from "@/components/ds";

// "Not now" on this phone, per role (spec 9.1: no expiry; cleared when the practice is saved).
const NOT_NOW_EVENT = "tgcg-practice-not-now";
const notNowKey = (role: string) => `tgcg.practice.notNow.${role}`;
function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(NOT_NOW_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(NOT_NOW_EVENT, onChange);
  };
}

/** [hidden on this phone, hide it, clear the flag]. Hidden on the server, so the card never flashes. */
export function useNotNow(role: string): [boolean, () => void, () => void] {
  const key = notNowKey(role);
  const hidden = useSyncExternalStore(subscribe, () => window.localStorage.getItem(key) === "1", () => true);
  const hide = useCallback(() => {
    window.localStorage.setItem(key, "1");
    window.dispatchEvent(new Event(NOT_NOW_EVENT));
  }, [key]);
  const clear = useCallback(() => {
    window.localStorage.removeItem(key);
    window.dispatchEvent(new Event(NOT_NOW_EVENT));
  }, [key]);
  return [hidden, hide, clear];
}

/** The card at the top of a desk or picker volunteer's screen until they finish their role's practice. */
export default function PracticeOffer({ onStart, onNotNow }: { onStart: () => void; onNotNow: () => void }) {
  return (
    <section aria-label="Practice run" className="mb-4 rounded-12 border border-[#FEDF89] bg-[#FFFAEB] p-4">
      <p className="text-16 font-semibold text-ink">Practise your role · 3 min</p>
      <p className="mt-1 text-14 text-ink-secondary">
        Serve one pretend runner from start to finish. Nothing you do in the practice is real.
      </p>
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

- [x] **Step 2: `VolunteerApp.tsx` imports and props**

```tsx
import { useEffect, useRef, useState } from "react";
import { Button, Card, EmptyState, Icon, InstallPrompt, MenuItem, Popover, SegmentedControl } from "@/components/ds";
import { hasPracticeScript, type PracticeRole } from "@/lib/practice-shared";
import PracticeOffer, { useNotNow } from "./practice/PracticeOffer";
import PracticeRunner from "./practice/PracticeRunner";
import { DESK_SCRIPT } from "./practice/scripts/desk";
import { PICKER_SCRIPT } from "./practice/scripts/picker";
```
New props (after `specialTasks`):

```tsx
  /** This volunteer finished this role's practice (0059). Admins: always false (a preview is never saved). */
  practised: boolean;
  /** The role on screen has a practice run (Part 1: desk, picker). */
  hasScript: boolean;
```

- [x] **Step 3: State and the poll** (choices C, P, T) — after `useBattery`:

```tsx
  // The practice run, for the role it was started for (a role change closes it: choice T).
  const [running, setRunning] = useState<PracticeRole | null>(null);
  // A real offer, task or desk alert on the station underneath (spec 6.3).
  const [attention, setAttention] = useState(false);
  const [notNowHidden, hideNotNow, clearNotNow] = useNotNow(view);
  const [notNowNote, setNotNowNote] = useState(false);
  const practisedRef = useRef(practised);
  useEffect(() => {
    practisedRef.current = practised;
  }, [practised]);
  const initial = (accountLabel(email).trim()[0] ?? "?").toUpperCase();
  const practiceRole = hasScript && hasPracticeScript(view) ? view : null;
  const offerPractice = !isAdmin && practiceRole !== null && !practised && !notNowHidden && eventId !== null && running === null;
  const practiceInMenu = practiceRole !== null && (isAdmin || !practised);
```
The poll's JSON type gains `practised?: boolean | null`. After the role check:

```tsx
    if (json.role !== roleRef.current) {
      roleRef.current = json.role ?? roleRef.current;
      // The server page re-reads the role and renders the new screen (or the denied page).
      router.refresh();
    } else if (typeof json.practised === "boolean" && json.practised !== practisedRef.current) {
      // Practise again on Configuration → Volunteers (or a finish on another phone): the card comes back, or goes.
      practisedRef.current = json.practised;
      router.refresh();
    }
```

- [x] **Step 4: The avatar letter** — the trigger shows `{initial}` (the same value as before).

- [x] **Step 5: The menu item** (spec 2.1.3) — the Popover child becomes `{(close) => (` and, between the divider and `<SignOutButton …/>`:

```tsx
                  {practiceInMenu && (
                    <>
                      <MenuItem
                        icon={<Icon name="sparkle" size={16} className="text-ink-tertiary" />}
                        trailing={<span className="text-12 text-ink-tertiary">3 min</span>}
                        onClick={() => {
                          close();
                          setRunning(practiceRole);
                        }}
                      >
                        Practice run
                      </MenuItem>
                      <p className="px-3 pb-1.5 text-12 text-ink-tertiary">
                        {isAdmin ? "Admin preview: never saved." : "Practice run leaves this menu once you finish it."}
                      </p>
                    </>
                  )}
```

- [x] **Step 6: The card** — first inside `{eventId ? (<>`:

```tsx
              {offerPractice && (
                <PracticeOffer
                  onStart={() => setRunning(practiceRole)}
                  onNotNow={() => {
                    hideNotNow();
                    setNotNowNote(true);
                  }}
                />
              )}
              {notNowNote && notNowHidden && !practised && (
                <p className="mb-4 text-12 text-ink-tertiary">
                  Hidden on this phone. It stays in the account menu (tap {initial}) until you finish it.
                </p>
              )}
```

- [x] **Step 7: The stations report attention** — `<DeskStation … onAttention={setAttention} />`, `<PickerStation key="picker" eventId={eventId} onAttention={setAttention} />`.

- [x] **Step 8: The run** — before `<InstallPrompt …/>`:

```tsx
        {running === "desk" && view === "desk" && (
          <PracticeRunner
            script={DESK_SCRIPT}
            save={!isAdmin}
            attention={attention}
            onLeave={() => setRunning(null)}
            onSaved={() => {
              clearNotNow();
              router.refresh();
            }}
          />
        )}
        {running === "picker" && view === "picker" && (
          <PracticeRunner
            script={PICKER_SCRIPT}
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

- [x] **Step 9: Check** — tsc (expected: `page.tsx` misses `practised` and `hasScript` until Task 14; do Task 14 before judging); eslint on the 2 files → silent.

---

### Task 14: Saving a run; what the page and the poll know

**Files:**
- Create: `src/app/api/v/practice/route.ts`
- Modify: `src/app/api/v/me/route.ts`
- Modify: `v/page.tsx`

- [x] **Step 1: `src/app/api/v/practice/route.ts`** (spec 6.1)

```ts
import { NextResponse } from "next/server";
import { getAdminSession, isDashboardUser } from "@/lib/admin-auth";
import { hasPracticeScript } from "@/lib/practice-shared";
import { createServiceClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * A volunteer finished their role's practice run (0059, docs/v-practice-run-design.md section 6.1). No body: the
 * session gives the email and the role. Admins and staff: nothing saved. Writes kit_practice alone, nothing else.
 */
export async function POST() {
  const session = await getAdminSession();
  if (!session?.role) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (isDashboardUser(session.role)) return NextResponse.json({ ok: true, saved: false }, { headers: NO_STORE });
  if (!hasPracticeScript(session.role)) {
    return NextResponse.json({ error: "No practice run for this role yet" }, { status: 400 });
  }

  const { data, error } = await createServiceClient().rpc("kit_practice_finish", {
    p_email: session.email.toLowerCase(),
    p_role: session.role,
  });
  if (error) {
    // PGRST202: 0059 not applied yet. Quiet: the run still ends, and the card comes back on the next load.
    if (error.code !== "PGRST202") console.error("kit_practice_finish failed", error);
    return NextResponse.json({ ok: false }, { headers: NO_STORE });
  }
  const res = data as { ok: boolean; finishedAt?: string };
  return NextResponse.json({ ok: res.ok, saved: res.ok, finishedAt: res.finishedAt ?? null }, { headers: NO_STORE });
}
```

- [x] **Step 2: `src/app/api/v/me/route.ts`** (choice C) — imports `hasPracticeScript` and `loadPractised`; the doc comment adds: "and, for a desk or picker volunteer, whether they finished their role's practice (0059): Practise again on Configuration → Volunteers brings the card back within ~10 s." The answer:

```ts
  const practised = hasPracticeScript(session.role) ? await loadPractised(session.email, session.role) : null;
  return NextResponse.json(
    { role: session.role, signedIn: true, practised },
    { headers: { "Cache-Control": "no-store" } }
  );
```

- [x] **Step 3: `v/page.tsx`** (spec 6.2) — imports `hasPracticeScript` and `loadPractised`; before the `return (<VolunteerApp`:

```tsx
  const hasScript = hasPracticeScript(view);
  // An admin's preview is never saved, so it never counts as practised (the menu item stays).
  const practised = session.role !== "admin" && hasScript ? await loadPractised(session.email, view) : false;
```
and pass `practised={practised}` and `hasScript={hasScript}`. The header comment adds: "A desk or picker volunteer who hasn't finished their role's practice run (0059) is offered it."

- [x] **Step 4: Check** — tsc → no output; eslint on the 3 files → silent.

---

### Task 15: Configuration → Volunteers: Practised, the pill, the chip, Practise again, Practice sheet

**Files:**
- Modify: `assets/page.tsx` (`VolunteersTab`)
- Modify: `assets/VolunteersCard.tsx`
- Modify: `src/app/api/admin/volunteers/route.ts`

- [x] **Step 1: The loader** — `assets/page.tsx` imports `loadPracticeRecords` from `@/lib/practice`; `Promise.all` gains `loadPracticeRecords()` as a fifth entry (`practice`). Each `Volunteer` gains:

```tsx
      practice: practice ? (practice.get(r.email.toLowerCase()) ?? []) : null,
```

- [x] **Step 2: The API** (choices L, N) — imports `hasPracticeScript`; the union gains `z.object({ action: z.literal("practice_reset"), email })`; the header comment gains: "`practice_reset` (0059) clears the volunteer's finished practice for their current role: the practice comes back on their phone. `remove` also clears their practice records." After the line `if ((body.action === "set" || body.action === "reset_pin") && !existing) …`:

```ts
  if (body.action === "practice_reset") {
    if (!existing) return fail("That volunteer no longer exists", 404);
    if (!hasPracticeScript(existing.role)) return fail("Their role has no practice run yet", 400);
    const { data: cleared, error } = await supabase.rpc("kit_practice_reset", { p_email: address, p_role: existing.role });
    if (error || !(cleared as { ok?: boolean } | null)?.ok) {
      console.error("kit_practice_reset failed", error ?? cleared);
      return fail("Couldn't clear the practice: try again", 500);
    }
    return NextResponse.json({ ok: true });
  }
```
In the `remove` branch, after `if (wasPicker) await syncPicker(supabase, address, []);`:

```ts
    // Their practice records go too (0059), so a reused user ID starts fresh. Not fatal.
    const { error: practiceError } = await supabase.from("kit_practice").delete().eq("email", address);
    if (practiceError && practiceError.code !== "42P01" && practiceError.code !== "PGRST205") {
      console.error("kit_practice delete failed", practiceError);
    }
```

- [x] **Step 3: `VolunteersCard.tsx` types and helpers** (choice O) — imports `InlineConfirm` from `@/components/InlineConfirm` and `hasPracticeScript, type PracticeRecord` from `@/lib/practice-shared`. `Volunteer` gains:

```tsx
  /** Finished practice runs (0059), any role. null = couldn't be read. */
  practice: PracticeRecord[] | null;
```
`Body` gains `| { action: "practice_reset"; email: string }`. After `alertsOff`:

```tsx
const WHEN = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Kolkata",
});
/** "12 Dec, 14:05" (India time on the server and the phone alike). */
function practiceWhen(iso: string): string {
  const p = Object.fromEntries(WHEN.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month}, ${p.hour}:${p.minute}`;
}
/** The finished practice for the volunteer's current role, if any. */
const practisedNow = (v: Volunteer) => v.practice?.find((p) => p.role === v.role) ?? null;
/** A desk or picker volunteer who hasn't finished their current role's practice. */
const notPractised = (v: Volunteer) => hasPracticeScript(v.role) && v.practice !== null && !practisedNow(v);
```

- [x] **Step 4: State, filter, counts** — new state `onlyNotPractised` (false) and `confirmPractice` (`string | null`). The filter adds `&& (!onlyNotPractised || notPractised(v))`. After `alertsOffCount`:

```tsx
  const practiceKnown = accounts.every((v) => v.practice !== null);
  const practiceTotal = accounts.filter((v) => hasPracticeScript(v.role)).length;
  const practiceDone = accounts.filter((v) => hasPracticeScript(v.role) && practisedNow(v)).length;
```
`switchTab` and Pagination's `onPageChange` also `setConfirmPractice(null)`.

- [x] **Step 5: The column** (spec 4.1) — after the `alerts` column:

```tsx
    {
      key: "practised",
      header: "Practised",
      render: (v) => {
        if (v.role === "tv") return <span className="text-12 text-ink-muted">Not needed</span>;
        if (!hasPracticeScript(v.role)) return <span className="text-12 text-ink-tertiary">Practice comes in Part 2</span>;
        if (v.practice === null) return <span className="text-12 text-ink-muted">–</span>;
        const done = practisedNow(v);
        if (done && confirmPractice === v.email) {
          return (
            <InlineConfirm
              confirmLabel="Practise again"
              busy={busy !== null}
              onCancel={() => setConfirmPractice(null)}
              onConfirm={() =>
                void run(`practice:${v.email}`, { action: "practice_reset", email: v.email }, () => {
                  setConfirmPractice(null);
                  setNotice(`Cleared ${v.userId}'s practice. It comes back on their phone within a few seconds.`);
                })
              }
            >
              Clear it? The practice comes back on their phone.
            </InlineConfirm>
          );
        }
        if (done) {
          return (
            <div>
              <p className="text-14">
                {ROLE_LABEL[done.role]} · {practiceWhen(done.finishedAt)}
              </p>
              {!readOnly && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => {
                    setConfirmPractice(v.email);
                    setConfirmRemove(null);
                  }}
                  className="mt-0.5 text-12 font-medium text-link disabled:opacity-50"
                >
                  Practise again
                </button>
              )}
            </div>
          );
        }
        const other = [...v.practice].sort((a, b) => b.finishedAt.localeCompare(a.finishedAt))[0];
        if (other) {
          return (
            <div>
              <p className="text-14 text-ink-tertiary">
                {ROLE_LABEL[other.role]} · {practiceWhen(other.finishedAt)}
              </p>
              <p className="mt-0.5 text-12 text-on-tint-orange">Role changed since: {ROLE_LABEL[v.role]} not practised</p>
            </div>
          );
        }
        return <StatusPill tone="warning">Not yet</StatusPill>;
      },
    },
```
`DataTable minWidth` 980 → 1120.

- [x] **Step 6: The pill and the chip** — header pills, after the alerts-off pill:

```tsx
            {practiceKnown && practiceTotal > 0 && (
              <StatusPill tone={practiceDone < practiceTotal ? "warning" : "active"}>
                Practised: {practiceDone} of {practiceTotal} desk and picker volunteers
              </StatusPill>
            )}
```
After the `Alerts off only` chip:

```tsx
            <FilterChip
              active={onlyNotPractised}
              onClick={() => {
                setOnlyNotPractised((x) => !x);
                setPage(1);
              }}
            >
              Not practised only
            </FilterChip>
```

- [x] **Step 7: The Practice sheet button** (spec 3.3) — the QR box's button row gets `flex-wrap` and, after Print:

```tsx
              <Link href="/admin/assets/practice-sheet" className={buttonClass({ size: "sm" })}>
                <Icon name="print" size={14} />
                Practice sheet
              </Link>
```

- [x] **Step 8: Check** — tsc; eslint on the 3 files → silent.

---

### Task 16: The practice sheet page

**Files:**
- Modify: `src/lib/volunteer-app-qr.ts`
- Create: `assets/practice-sheet/page.tsx`

- [x] **Step 1: `qrSvg`** (choice R) — in `volunteer-app-qr.ts`, replace `volunteerAppQrSvg`:

```ts
/** A QR code for a constant string of ours (a URL, a practice code) as an SVG string: safe to render as markup. */
export async function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
}

/** The volunteer app's QR code. Made on the server from our own constant URL. */
export async function volunteerAppQrSvg(url: string): Promise<string> {
  return qrSvg(url);
}
```

- [x] **Step 2: `assets/practice-sheet/page.tsx`** (spec 3.3)

```tsx
import Link from "next/link";
import { requirePage } from "@/lib/admin-auth";
import { getAdminEvent } from "@/lib/admin-event";
import { Banner, Icon } from "@/components/ds";
import { qrSvg } from "@/lib/volunteer-app-qr";
import { PRACTICE_CODES } from "../../../../v/practice/practice-codes";
import PrintButton from "../../labels/PrintButton";

/**
 * The practice sheet (docs/v-practice-run-design.md section 3.3): one A4 page of the practice run's codes, as real QR
 * codes. A real desk or picker screen refuses every one of them on the phone. Follows Configuration: it only reads, so
 * View is enough. The admin shell is hidden in print (AdminShell.tsx), so only the sheet prints.
 */
export default async function PracticeSheetPage() {
  await requirePage("configuration");
  const { event } = await getAdminEvent();
  const codes = await Promise.all(
    PRACTICE_CODES.map(async (c) => ({
      ...c,
      svg: await qrSvg(c.code).catch((err) => {
        console.error("practice sheet QR failed", c.code, err);
        return null;
      }),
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

      <article className="mx-auto max-w-[720px] text-ink">
        <p className="text-12 font-bold uppercase tracking-wide text-[#B54708]">Practice only</p>
        <h1 className="mt-1 text-32 font-semibold">TGCG Crew practice sheet</h1>
        <p className="mt-1 text-14 text-ink-secondary">
          Open Practice run in the volunteer app and scan these with the camera. They do nothing at a real desk.
        </p>
        <p className="mt-1 text-14 text-ink-tertiary">{[event?.name, "Desk + Picker"].filter(Boolean).join(" · ")}</p>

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
            <li>Desk: pass → pigeonhole B4 → bag box → pass again.</li>
            <li>Picker: T-shirt M twice → B4, then the BIB bin → BIB 10234 → B4.</li>
            <li>Lay one sheet per table at the briefing, or show it on a laptop.</li>
          </ul>
        </section>
        <p className="mt-4 text-12 text-ink-tertiary">
          Every code starts with PRACTICE-. Scanned on a real screen, the phone says: &quot;That&apos;s a practice code:
          open Practice run from the menu.&quot;
        </p>
      </article>
    </div>
  );
}
```

- [x] **Step 3: Check** — tsc; eslint on the 2 files → silent.

---

### Task 17: Whole checks

- [x] **Step 1:** `npx tsc --noEmit` → no output.
- [x] **Step 2:** `npx eslint --max-warnings=0 eslint.config.mjs $(git diff --name-only HEAD -- src) $(git ls-files --others --exclude-standard src)` → silent.
- [x] **Step 3:** `npx next build --webpack` → succeeds; `/admin/assets/practice-sheet` and `/api/v/practice` in the route table as dynamic (ƒ).
- [x] **Step 4:** Line endings: the Python check from the Ground rules on every new and changed file → `[]`.
- [x] **Step 5:** Safety sweep (spec 7.3): `grep -rn "fetch(" "src/app/(app)/v/practice"` → only `/api/v/practice` in `PracticeRunner.tsx`; `grep -rn "postExpo\|postKit\|postCorp\|postInventory\|push-client" "src/app/(app)/v/practice"` → no hits.

---

### Task 18: Browser checks

**Part A (Claude, read only, `http://localhost:3000`, signed in as an admin; production database).** Mock `POST /api/v/practice` with a route that answers `{ok:true,saved:false}` and counts calls (expected: 0, since an admin preview sends nothing). Watch the network during every run: no request to `/api/admin/kit/*` may carry a `desk-lookup`, `order-preview`, `create-order`, `fulfil`, `set-active`, `accept`, `decline`, `task-scan`, `bin-empty` action body from the run (the station underneath keeps polling `desk-board` / `picker-state`: those are expected).

1. `/v?as=desk`: no card (admins never get it); the account menu shows **Practice run · 3 min** and "Admin preview: never saved." Start it: intro → Begin → steps 1–6. Every scan step: **Pretend scan** moves on; **Try a wrong code** shows "Not that one." with the mockup's line, and the card's own answer. Step 2 untick → Create disabled; Clear → the tip. Step 3 moves on by itself after 3 s. Step 4: tapping the Ready row opens the pop-up at the pigeonhole scan; Close → back to step 4. Step 5: the pop-up's bag box and pass scans by Pretend scan; a wrong code gets the pop-up's own red answer. Step 6 → Finish practice → "You're ready for the desk", "Admin preview: not saved." → Back to my desk. Then **Leave** (✕) mid-run → reopen → starts at the intro.
2. `/v?as=picker`: the same through the 7 steps: Start; the offer rings (sound on), its countdown holds at 20; Decline and Pause → tips; Accept; 2 × T-shirt M (the second moves to the pigeonhole step), B4 → "Done: B4 has its T-shirts"; the BIB task: bin label, BIB 10234, B4 (wrong codes at each, e.g. the BIB before the bin → "That's the BIB. Scan the bin's label first: it opens the bin."); Bin is empty → its inline question → Yes → the tip, nothing sent; Give task back → the tip; Pause; the last card; Finish.
3. Real screens refuse practice codes: on `/v?as=desk` (real desk, run closed), type `PRACTICE-PASS-ASHA` + Enter in the scan field → amber "That's a practice code" / "Open Practice run from the menu.", and **no** `desk-lookup` request. The picker's real task screen needs a real accepted task (production data, read only): not checked live. Code review covers it, and the user sees it at the rehearsal: say so in Progress.
4. Configuration → Volunteers: the **Practised** column (every desk and picker volunteer "Not yet" until someone practises; Handover/Restock/Inbound/Print "Practice comes in Part 2"; TV "Not needed"), the pill "Practised: 0 of N desk and picker volunteers", the **Not practised only** chip filters, **Practice sheet** opens `/admin/assets/practice-sheet`: 6 QR codes with their names and codes, the How to use box, the footer. Print preview fits one A4 page.
5. 390 px: both runs (the top bar, Your turn, the cards, the pop-up) and the sheet page: no sideways scroll.
6. No console errors on `/v?as=desk`, `/v?as=picker`, Volunteers, the sheet.

**Part B (the user, on production, after the push; spec 11.4).** With a test volunteer (desk): sign in on a phone → the card → finish a run (the card and the menu item go; Volunteers shows "Desk · <time>") → **Practise again** on Volunteers → the card returns on the phone within ~10 s → remove the test volunteer (its `kit_practice` row goes with it).

Any write beyond this list only with the user's yes.

---

### Task 19: Commit and push (after the user's yes, and after Task 2 Step 5)

- [x] **Step 1:** Show `git status` and the diff summary; confirm the user ran 0059 and its test on production (`TEST REPORT: 0 failed`); ask the user.
- [x] **Step 2:** `git fetch` and `git log HEAD..origin/main --oneline`; if main moved, `git pull --rebase` and run Task 17 Steps 1–3 again.
- [x] **Step 3:** Commit (only the files this plan touched; no `.env.local`, `.taste-skill/`, `shots/`, `.playwright-mcp/`, `AGENTS.md`, `CLAUDE.md`):

```bash
git add docs/v-practice-run-design.md docs/v-practice-run-plan.md eslint.config.mjs \
  supabase/migrations/0059_volunteer_practice.sql supabase/tests/0059_volunteer_practice_test.sql \
  src/lib/practice-shared.ts src/lib/practice.ts src/lib/volunteer-app-qr.ts \
  "src/app/(app)/v" "src/app/(app)/admin/(protected)/kit/sound.ts" "src/app/(app)/admin/(protected)/kit/expo-client.ts" \
  "src/app/(app)/admin/(protected)/kit/ScanInput.tsx" "src/app/(app)/admin/(protected)/kit/picker/TaskScreen.tsx" \
  "src/app/(app)/admin/(protected)/kit/picker/PickerStation.tsx" "src/app/(app)/admin/(protected)/kit/desk/DeskStation.tsx" \
  "src/app/(app)/admin/(protected)/assets" src/app/api/v/practice src/app/api/v/me/route.ts src/app/api/admin/volunteers/route.ts
git commit -m "Volunteer app practice run, Part 1 (0059): Desk and Picker serve a pretend runner on the real cards with practice codes or Pretend scan; real screens refuse PRACTICE- codes on the phone; Volunteers gets Practised, Practise again and the practice sheet

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

- [x] **Step 4:** Check the Vercel deploy; on the live site as an admin, `/v?as=desk` opens the practice from the menu, and Volunteers shows the Practised column (read only). Then Task 18 part B is the user's.

---

## Spec coverage

| Spec | Task |
|---|---|
| 1 why; Part 1 scope (frame, Desk, Picker, sheet, 0059, column) | all |
| 2.1 getting in: card after install and alerts, Not now, menu item, gone once finished, role change, no script = nothing, admin previews | 13 (choices P, T), 14 |
| 2.2 the frame: top bar, progress, Your turn, real card, Pretend scan, Try a wrong code, coaching, Leave, finish | 5, 6, 10 (choice Q) |
| 2.3 desk script, 6 steps | 11 (choices G, H) |
| 2.4 picker script, 7 steps; Bin empty and Give back tips | 12 (choices A, I, J) |
| 3.1 codes, `practice-codes.ts`, `isPracticeCode`, `fromPractice` | 4 (choices A, B) |
| 3.2 real screens refuse them, nothing sent or logged | 5, 6 (choice E) |
| 3.3 the sheet, beside the app QR, `requirePage("configuration")` | 15 Step 7, 16 (choice R) |
| 4.1 Volunteers: column, pill, chip, Practise again with inline confirm, hidden at View | 15 (choices N, O) |
| 4.2 who may | 15 Step 2 (`requireApiPage("configuration", "edit")` unchanged), 16 |
| 5 migration 0059, its test, remove clears | 1, 2, 15 Step 2 (choices K, L) |
| 6.1 `POST /api/v/practice` | 14 |
| 6.2 the page knows `practised`, `hasScript`; reaching the phone | 14 (choice C) |
| 6.3 real work during a run, `onAttention`, the blue bar | 7, 10, 13 (choice U) |
| 7.1 new files | file map |
| 7.2 small changes to the real screens | 5, 6, 7 |
| 7.3 safety: no kit client in `v/practice/**`, the lint rule, the only request | 4 (choice D), 8, 17 Step 5 |
| 8, 9 confirmed and decided | 9.1 → 13 (P); 9.2 → 2; 9.3 → 15 (L); 9.4 → 16; 9.5 → 11 step 3 |
| 10 what stays the same | 4 Step 3 (re-exports), 5–7 (only additive props) |
| 11 checks | 1, 2, 17, 18 |

## Progress

| Date | Done |
|---|---|
| 11 Dec | Plan written (design approved 11 Dec; mockup boards read for the words) |
| 11 Dec | Plan APPROVED as written (choices A–U) |
| 11 Dec | Task 1 + Task 2 Steps 1–2: the 0059 test and migration, 0 failed on PGlite (16 checks) |
| 11 Dec | Tasks 3–16 built as written. Deviations: `PracticeRunner` reads the clock through a module-level `clock()` (React purity lint on `Date.now()` in `goTo`); `expo-client.ts`, `ScanInput.tsx`, `api/v/me/route.ts` and `volunteer-app-qr.ts` were CRLF in the working tree and were written back LF (no content change) |
| 11 Dec | Task 2 Steps 3–4: frozen tests 0030–0058 give the same FAIL counts with and without 0059 (SAME; 68 FAIL lines, all by design); 0059 applied twice → ok, ok, then `TEST REPORT: 0 failed` |
| 11 Dec | Task 17 Steps 1, 2, 4, 5: tsc clean, eslint clean on every changed and new file, line endings `[]`, safety sweep: one `fetch` (`/api/v/practice`), no kit client imports |
| 11 Dec | Task 17 Step 3: `next build --webpack` succeeds; `/admin/assets/practice-sheet` and `/api/v/practice` in the route manifest |
| 11 Dec | Task 18 Part A (read only, admin, fetch wrapper on `/api/v/practice` + `/api/admin/kit*`): 1 desk run all 6 steps (wrong codes, untick, Clear tip, auto step 3, Ready row → pop-up → Close → step 4, pop-up's own red answer, finish "Admin preview: not saved.", Leave → reopen at the intro); 2 picker run all 7 steps (offer holds at 20 s, Decline/Pause/Bin empty/Give back tips, wrong codes at each scan incl. BIB before bin); 0 practice POSTs, only `special-list` / `picker-state` / `desk-board` polls; 3 real desk refuses `PRACTICE-PASS-ASHA` (amber, no `desk-lookup`); picker's real task screen not checked live (needs a real task: rehearsal); 4 Volunteers before 0059: Practised "–", pill hidden, chip and Practice sheet button there; sheet: 6 QR codes, names, codes, How to use; 5 at 390 px (same-origin iframe; window resize didn't apply): no sideways scroll on the sheet or either run; 6 no console errors |
| 11 Dec | Fix from Task 18: `PretendScan` button `flex-1` → `flex-[1_1_15rem]` so "Try a wrong code" wraps below on a phone instead of truncating the label (was "Pretend scan: b…" in the pop-up at 390 px) |
| 11 Dec | Not checked: print preview on one A4 page (no print dialog from the browser tool), the column/pill/chip with real practice rows (need 0059 on production): Part B |
| 11 Dec | Task 2 Step 5: the user applied 0059 on production and ran its test: `TEST REPORT: 0 failed`. Task 19: the user said yes; `git fetch`: main had not moved; committed and pushed |
| 11 Dec | Task 19 Step 4: the Vercel production deploy of 18122eb is READY on www.tgcg.run. Live, as an admin (read only): `/v?as=desk` shows no card; the account menu has **Practice run · 3 min** and "Admin preview: never saved."; it opens the intro (Practice: Collection desk, Begin) and Leave (✕) goes back to the desk. Configuration → Volunteers: Practised column, "Practised: 0 of 1 desk and picker volunteers", the Not practised only chip and Practice sheet button; the one volunteer (picker) reads "Not yet". "Practice comes in Part 2" and TV "Not needed" not seen live (no volunteer of those roles on production). No console errors. Next: Task 18 Part B (the user, on a phone) |
