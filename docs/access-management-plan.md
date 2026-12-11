# Access management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins give every dashboard user one **level**. A level has a mode per page (**No access**, **View**, **Edit**) and a **runner contact details** switch. Admins manage users and levels in Configuration → **Access** (`/admin/assets?tab=access`, Users and Levels). Migration 0058 adds the levels, the page grid, the role `staff`, a log and the write functions. Every page and every admin API checks the level; at View a page shows a grey **View only** pill and none of its write controls; with contact details off, runner names, emails, phones, POC names, Aadhar and date of birth never leave the server.

**Architecture:** `src/lib/access.ts` (no server imports) holds the page keys, labels, modes and the pure checks (`pageMode`, `seesContact`, `openPages`, `firstPage`), shared by the server, the shell and the Access tab. `src/lib/admin-auth.ts` reads the role and the level (two `unstable_cache` entries, tags `admin-allowlist` and `access-levels`, both cleared by every Access write) and gives the guards: `requirePage(page)` for pages, `requireApiPage(page, mode)` for single-page routes and `levelRefusal(session, rule)` for the routes with many actions, each of which gets an `ACTION_PAGE: Record<Action, ActionRule>` table. Staff (`role = 'staff'`) are the only ones the level applies to: admins pass as today (`authorized` still means full admin, so every check this plan misses stays admin-only), volunteers keep their own `allowed()` checks. Pages pass `readOnly` and `contact` down to the components that write or show contact details.

**Tech Stack:** Next.js 16.3 App Router (`searchParams` is a Promise; `redirect` throws, so never inside `try`; `unstable_cache` still works without Cache Components, which this app does not turn on; `revalidateTag(tag, { expire: 0 })` in a Route Handler expires the data at once, as the Volunteers API does today), React client components, Tailwind v4, Dock design system (`@/components/ds`), Supabase service-role reads, Postgres functions for every write, Zod 4.

**Spec:** `docs/access-management-design.md` (approved 11 Dec 2026, every open question as recommended). Mockup (read only, never publish): Design canvas slug `851c748a-9246-4550-ba5e-32d211a9e565` (boards `project/Main.dc.html` = Users, `Levels.dc.html`, `ViewOnly.dc.html`, `NoAccess.dc.html`).

**Testing note:** no JS test runner (the user does not want one). SQL: the 0058 test is written first (Task 1) and runs on PGlite before and after the migration (Task 2), then the user applies 0058 to production and runs the test there ("TEST REPORT: 0 failed"). App: per task `npx tsc --noEmit` and `npx eslint --max-warnings=0 <files>`; then `npx next build --webpack`; then read-only browser checks on `http://localhost:3000` as an admin (the **production** database). Checks as a staff user need a staff row on production: only with the user's yes, a second Google account the user owns, and a cleanup SQL file (Task 15).

**Commits:** one commit at the end (Task 16), only after the user's yes. The migration goes to production **before** the push (the code reads the new columns). Never stage `.env.local`, `.taste-skill/`, `shots/` or `.playwright-mcp/`. Leave `AGENTS.md` and `CLAUDE.md` out.

**Docs read for this plan** (`node_modules/next/dist/docs/01-app/03-api-reference/04-functions/`): `unstable_cache.md` (kept: replaced by `use cache` only under Cache Components; a thrown error is not cached), `revalidateTag.md` (the one-argument form is deprecated; `{ expire: 0 }` = the next request is a blocking miss, for callers outside a Server Action), `redirect.md` (throws `never`; outside `try`; 307 in Server Components).

All paths under `src/app/(app)/admin/(protected)/` are written short: `assets/page.tsx` means `src/app/(app)/admin/(protected)/assets/page.tsx`.

---

## Ground rules (read first)

- Windows; Git Bash and PowerShell. `core.autocrlf` is true. Every file this plan touches is LF: keep it LF (edit with the Edit tool, or Python with `newline=''` and `PYTHONUTF8=1`). Check with `git ls-files --eol <file>` once added.
- Migrations 0001–0057 and their tests are frozen: never edit them. 0058 only adds (tables, columns, a wider role check, new functions).
- Never use the Supabase MCP. The user applies 0058 and runs its test by hand in the TGCG Supabase SQL editor. Any other production SQL (a staff row for the browser checks, its cleanup) is a file for the user to run, with no temp tables.
- SQL dry runs use PGlite (no Docker). An earlier session's runner is in a scratchpad: `ls -d C:/Users/USER/AppData/Local/Temp/claude/s/*/scratchpad/pg` (it was last at `…/321861815902/scratchpad/pg`). Copy it into this session's scratchpad (or rebuild it: `npm i @electric-sql/pglite`; `run2.mjs` stubs `auth`, `storage` and the roles `anon`, `authenticated`, `service_role`, loads pgcrypto, applies every migration in order, or up to `MAX=00NN`, then each extra file; `seed.sql` is 0050's).
  ```bash
  node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "<test file>" 2>&1 | grep "TEST REPORT\|FAIL\|^== "
  ```
- **Privacy:** with contact details off, runner names, emails, phone numbers, POC names, Aadhar/PAN/bank and date of birth are not in any server component's output or any API answer for that user. Strip them on the server (`redactContact`), never only by hiding a column. The Access tab shows user emails to admins only. The user's own email never goes into a commit, a doc or SQL: use `test0058-…@test.local` and `name@company.com`.
- No `window.confirm`: Remove (Users) and Delete (Levels) confirm inline. Codes are never monospace (drop `font-mono` where this plan rewrites a line). Never change prices or tax.
- Fail closed: a check this plan forgets must refuse staff, never let them in. So `authorized` keeps meaning full admin; the gates add staff where the spec says so.
- Dev server: `http://localhost:3000`, never `127.0.0.1` (it won't hydrate). The production database: browser checks are read only.
- Other people push to `main`: `git fetch` before the push (Task 16). HEAD 5c07809 (sidebar) is committed and not pushed yet: it goes up with this push unless the user pushes it first.
- Still owed by the user (not this plan): the 0056 battery test report; when it arrives, tick Task 12 Step 2 in `docs/expo-page-plan.md`.

## Choices this plan makes

Each one is a detail the spec leaves open, or a place where the code showed something the spec's table did not. Approving the plan approves these.

| | Choice | Why |
|---|---|---|
| A | **Page keys = sidebar keys.** The 9 keys `dashboard, registrations, inventory, corporate, expo, support, floor, labels, configuration`; the sidebar's `expo-support` item key becomes `support`, so `AdminShell` filters `NAV` by the level's open pages with no mapping. | One list everywhere (grid rows, sidebar, guards, SQL check). |
| B | **The two stations need Edit on their parent.** `/admin/kit/desk` (Expo) and `/admin/kit/handover` (Corporate) are all scanning and handing over: at View they open the parent page (`/admin/expo`, `/admin/corporate`) instead of an empty station. The Desk station's own reads (`desk-board`, `desk-lookup`, `order-preview`) need **Edit** on Expo too: `desk-lookup` answers runner names, and no View screen sends them. The handover desk's reads (`handover-orders`, `handover-order`) carry no runner data and stay at View, as the spec says. | Spec 3.2 (View = the page without its writes): a station without its writes is nothing. |
| C | **The registration GETs need Edit on Registrations.** `GET /api/admin/registrations/[id]` and `GET …/mark-paid` feed only the Edit and Mark paid forms and answer Aadhar, PAN and bank details. The spec's table put "the GETs" at View. | No View screen sends them; Edit implies contact details, so nothing a View user should see is lost. |
| D | **`corp-board` needs View on Floor board**, not Corporate. It is the Floor board's Corporate board poll (`kit/floor/CorpBoard.tsx`); the spec's table listed it with the corporate route's reads. Corporate's header link "Corporate board" shows only when the level can open Floor board. | The page that sends it decides. |
| E | **`kit/handover-photo` (the photo upload) needs Edit on Corporate.** The spec's table had it at View; it uploads to storage. Viewing a photo is the kit route's `handover-photo-url` (View). | It writes. |
| F | **Actions no dashboard screen sends are `null`** (admins and volunteers only, staff refused): kit `desk-search`, `swap-size`; inventory `inv-setup`, `retail-board`, `stock-create`, `stock-expo`; expo `create-cartons` (cartons are retired); every picker, restock and print-station action. Found with `grep` over `src/app/(app)/admin` (Task 10 Step 1 repeats it). | Fail closed; an unused read that answers runner data (`desk-search`) must not open to staff. |
| G | **Staff that pass a gate act as admin inside the handler.** Where a handler says `role === "admin"` today (`kit_special_release` / `_done` / `kit_order_edit` `p_is_admin`, `alertRefusal`, inventory `kit_kit_build_*` `p_is_admin`, corporate `reprint`), it becomes `asAdmin = role === "admin" \|\| role === "staff"`: the gate already checked the page and the mode. **Runner mobiles** on the Support desk follow contact details (`seesContact`), not the role. | "Edit: as an admin sees it today" (spec 3.2). |
| H | **`alert-release` is a Floor board write.** The Desk station also sends it (its own desk's alerts); a staff user releasing there needs Edit on Floor board as well. | One page per action keeps the table a `Record`; the case is rare (staff at a desk station). |
| I | **Contact details off, what goes** (beyond the spec's list): Registrations: the Name and Contact columns, the POC pill, the POC line in the category-change tooltip, the group organiser's email in the row data; Deleted: Name, Phone, POC; Collections: the Name and POC columns, the **By POC** card and the "tagged with a POC" note; **Dashboard: the POC panel** (POC names). The Support desk keeps names (as super users see it today) and masks mobiles. | Spec 3.4 names "POC names"; the Dashboard's POC panel is the same data. |
| J | **Search with contact details off:** the field menu loses Name, Phone, Email, POC, Date of birth and Aadhar / PAN / bank; such a field in the URL reads as **All fields**; All fields skips `full_name`, `email`, `poc_name`, phone and emergency phone digits, Aadhar/PAN/bank, date of birth, the booking organiser's name and email, and the category-change POC. | Spec 3.4 "search skips those fields": otherwise a search for a phone number would confirm whose it is. |
| K | **Rows are redacted on the server** (`redactContact` in `admin-data.ts`, the Deleted page's select, the Collections rows) before any render or client prop. | Privacy rule: hiding a column alone could still ship the value in a client component's props. |
| L | **The shell for staff:** the **View only** pill is the Dock `StatusPill` tone `pending` (grey). The topbar shows the level as a grey pill beside the email (not for admins). The Install prompt and the admin alerts card render for admins only (alerts stay with Admin, spec 9.7; the push API refuses staff). | Spec 4.3, 7 (Dashboard row). |
| M | **Expo and Support share `/admin/expo`.** The page key comes from the tab: `tab=support` → `support`, else `expo`. A level with the Support desk but not Expo that opens `/admin/expo` lands on `?tab=support`; the tab bar shows only the tabs the level can open; the header shows **Open desk** (Edit on Expo), **Floor board** (Floor board open) and **TV screen** (Expo open). Corporate's header: **Open handover desk** (Edit on Corporate), **Corporate board** (Floor board open). A link to a page the level can't open is plain text (Corporate's "Expo" in the subtitle). | Spec 4.3 "links to other pages the level can open". |
| N | **Cache:** the allowlist entry key becomes `admin-allowlist-entry-v3` (adds `level_id`); the level grid is cached by level id under `access-level-v1`, tag `access-levels`, 60 s. A failed level read **throws** (not cached) rather than caching "no pages" for a minute. The allowlist read falls back to today's columns when `level_id` is missing (Postgres `42703`), so code that reaches production before 0058 locks no admin out. | Spec 6.1; deploy safety. |
| O | **One Access API**, `POST /api/admin/access`, five actions (`user-add`, `user-set`, `user-remove`, `levels-save`, `level-delete`), admins only. Each calls its 0058 function with the session's email as the actor; the answer is the function's `{ok, message}` (200), refusals in the function's words; on `ok` it clears both tags with `{ expire: 0 }`. | Spec 5.2, 6.1. Business refusals as 200 `{ok:false}`, as the kit routes do. |
| P | **The grid saves only what changed.** Add level and Rename change the grid locally (marked yellow, counted in "N unsaved changes") and go with **Save changes**; `levels-save` gets the new and changed levels only. **Delete** is immediate (inline confirm) and is offered only for a saved level with no users and only while nothing is unsaved ("Save or discard your changes first"); an unsaved new level's Delete just drops it. A change is counted as in SQL: a new level = 1; per level, a name, the contact switch, each page whose mode differs. | Spec 3.3.4, 4.2. Keeps Delete out of the one-transaction save. |
| Q | **Users table words.** Added by: the adder's email and date ("Set up in SQL" when `added_by` is empty: every admin from before 0058). Last change: the newest `user-level` log row, "Viewer → Support · 10 Dec 18:20 · you" (actor: "you", else the part before `@`), else "—". Level select: Admin, then the levels by name. Rows: admins first, then by email. | Spec 4.1.3; mockup. 0058 writes no log rows for existing admins (the mockup's "Made Admin by 0058" is dropped: nothing changed for them). |
| R | **The last-admin rule** is checked in SQL (`The last admin can't be changed / removed`), but while the actor must be an admin, the last admin is always the actor, whom the self rule already refuses. The test checks the rule through the function's text and checks the real race (two admins demoting each other) by order: after the lock, the second finds it is no admin any more. | Spec 3.5.3, 5.2. PGlite has one session, so the race is checked by its outcome. |
| S | **Levels summary** (Users, right column), three lines: `Edit: …`, `View: …`, `No access: … · contact details on/off`. Five or more pages read "the N pages" ("the N other pages" when the level also edits something); none reads "nothing". | Mockup: "Edit: Support desk · View: the 7 other pages · No access: Configuration · contact details off". |
| T | **Configuration at View:** Race Assets lists each asset with its link and no Upload / Replace; Race categories shows Open / Closed pills; WA Group shows the saved values as text; Volunteers shows the list (with QR link) and no Add, edit, Reset PIN or Remove. At Edit a level manages volunteers (open question 5). The Volunteers card's "N admins not shown" becomes "N dashboard users not shown: see Access" (the link for admins only). | Spec 7, 8.3, 10.5. |
| U | **Inventory at View:** the header's print picker goes (every print is a `print-send`); Overview, Desks, Storage, Items show their figures and lists with no form; Inbound shows the inbound station with only its read steps (the board and Look up). | Spec 7. |
| V | **No access screen** at `/admin/no-access?page={key}` inside the shell. If the level can open that page now (a stale link), it redirects there. An unknown key reads "No access to this page". | Spec 4.4.3. |
| W | **`/v` and staff:** `requireVolunteerApp` and `/v/denied` send staff to `/admin`; `/api/v/battery` refuses staff (403). `/api/v/pin` already refuses Google sign-ins. | Open question 8. |
| X | **Deploy order:** the user applies 0058 to production and runs its test (Task 2 Step 5) before the push (Task 16). | Spec 8.1. |

## File map

| File | What |
|---|---|
| Create `supabase/tests/0058_access_levels_test.sql` | The test (Task 1) |
| Create `supabase/migrations/0058_access_levels.sql` | Tables, `staff`, functions, lock, seeds, rights (Task 2) |
| Create `src/lib/access.ts` | Page keys, labels, modes, `pageMode`, `seesContact`, `openPages`, `firstPage`, `levelName`, `ActionRule`, `needView` / `needEdit`, refusal texts, `levelSummary` |
| Modify `src/lib/admin-auth.ts` | `staff`, `isVolunteer` by list, `level` on the session, v3 key + level cache, `requireDashboard`, `requirePage`, `requireApiPage`, `levelRefusal`, `asAdmin`, tags; `requireVolunteerApp` refuses staff |
| Create `src/lib/access-admin.ts` | `loadAccess()` for the Access tab |
| Modify `layout.tsx`, `AdminShell.tsx`, `actions.ts` | Staff in; sidebar filter; level pill; alerts/install for admins; event switch for staff |
| Create `no-access/page.tsx`, `view-only.tsx` | No access screen; `ViewTitle` (the pill) |
| Modify `src/app/(app)/admin/denied/page.tsx` | Staff with pages → `/admin`; "level has no pages" text |
| Modify `src/app/(app)/v/denied/page.tsx`, `src/app/api/v/battery/route.ts` | Staff out of `/v` |
| Create `src/app/api/admin/access/route.ts` | The Access API |
| Create `assets/AccessTab.tsx`, `assets/UsersPanel.tsx`, `assets/LevelsGrid.tsx` | The Access tab |
| Modify `assets/page.tsx`, `assets/VolunteersCard.tsx`, `assets/UploadAssetCard.tsx`, `assets/WhatsAppGroupsCard.tsx`, `assets/volunteer-app/page.tsx`, `RaceCategoriesCard.tsx` | Access tab for admins; View mode; the "not shown" line |
| Modify `src/app/api/admin/volunteers/route.ts` | Configuration Edit; refuses dashboard users |
| Modify `src/app/api/admin/{registrations/[id], registrations/[id]/mark-paid, registrations/bulk-import, registrations/other, resend-wa, export, categories, assets/[id], settings/wa-groups, push, kit/handover-photo}/route.ts` | `requireApiPage` / staff refusal |
| Modify `src/app/api/admin/kit/{route.ts, corporate/route.ts, expo/route.ts, inventory/route.ts}` | `ACTION_PAGE` tables, `asAdmin`, mobiles by contact |
| Modify `src/lib/registration-search.ts`, `src/lib/admin-data.ts` | Contact-aware search; `redactContact`; `listRegistrations({ contact })` |
| Modify `page.tsx` (Dashboard), `registrations/page.tsx`, `registrations/deleted/page.tsx`, `collections/page.tsx` (+ `PaymentsTable.tsx`) | `requirePage`; View; contact details |
| Modify `inventory/page.tsx`, `inventory/{OverviewTab,DesksTab,StorageTab,ItemsTab,InboundTab,print}.tsx`, `kit/inbound/InboundStation.tsx` | View mode |
| Modify `corporate/page.tsx`, `corporate/{CompaniesTab,CompanyPanel,OrdersTab,OrderPanel}.tsx` | View mode |
| Modify `expo/page.tsx`, `expo/{OrdersTab,OrderPanel,SupportTab}.tsx`, `expo/support/{SupportDesk,SupportRunnerCard,RemarksList,ChangeKit}.tsx`, `kit/SpecialTasksPanel.tsx` | Page key by tab; View mode; Registrations link |
| Modify `kit/floor/{page,FloorBoard,CorpBoard,AlertSettings}.tsx`, `kit/desk/page.tsx`, `kit/handover/page.tsx`, `kit/tv/page.tsx`, `labels/page.tsx` | `requirePage`; View mode |

---

### Task 1: The 0058 test (written first)

**Files:**
- Create: `supabase/tests/0058_access_levels_test.sql`

- [x] **Step 1: Write the test**

```sql
-- Test script for 0058_access_levels.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It checks:
--   - the tables, the allowlist's new columns, the constraints (staff needs a level, nobody else has one, level
--     names, page keys and modes);
--   - the seeds: Support and Viewer, as in docs/access-management-design.md section 3.3; no admin has a level;
--   - every function's refusals: a non-admin actor, a bad email, an existing user, a volunteer, a missing level,
--     yourself, two admins demoting each other (the lock comes before the actor check), a level with users;
--   - the grid save: a new level, a rename, modes, Edit on Registrations forcing contact details on, the change
--     count, name rules, unknown pages, nothing to save;
--   - the log and the rights.
-- Test rows use emails starting "test0058-" and levels named "Test 0058 …". For the run the real admin rows are
-- deleted, so the test's admins are the only ones (the last-admin rule needs that). Everything is rolled back.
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

create or replace function pg_temp.yes(p_res jsonb, p_message text) returns boolean language sql as $$
  select coalesce((p_res->>'ok')::boolean, false) and p_res->>'message' = p_message
$$;

-- A level's grid as one object, {"page": "mode", …}.
create or replace function pg_temp.grid(p_level uuid) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(page, mode), '{}'::jsonb) from access_level_pages where level_id = p_level
$$;

-- One level for access_levels_save.
create or replace function pg_temp.lv(p_id uuid, p_name text, p_contact boolean, p_pages jsonb) returns jsonb
language sql as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'contact', p_contact, 'pages', p_pages)
$$;

do $$
declare
  a1 text := 'test0058-a1@test.local';
  a2 text := 'test0058-a2@test.local';
  a3 text := 'test0058-a3@test.local';
  s1 text := 'test0058-s1@test.local';
  vol text := 'test0058-vol@test.local';
  sup uuid;
  vie uuid;
  lx uuid;
  res jsonb;
  n int;
  d text;
  out text := '';
  fails int;
begin
  select id into sup from access_levels where name = 'Support';
  select id into vie from access_levels where name = 'Viewer';

  -- -------------------------------------------------------------------------------------------- 1. Tables and seeds
  out := out || pg_temp.chk('tables access_levels, access_level_pages, access_log; allowlist level_id, added_by, changed_at, changed_by',
    to_regclass('access_levels') is not null and to_regclass('access_level_pages') is not null
    and to_regclass('access_log') is not null
    and (select count(*) from information_schema.columns where table_name = 'admin_allowlist'
         and column_name in ('level_id', 'added_by', 'changed_at', 'changed_by')) = 4, null);
  out := out || pg_temp.chk('seed Support: Edit on the Support desk, View on the 7 others, no Configuration, contact off',
    sup is not null and not (select contact_details from access_levels where id = sup)
    and pg_temp.grid(sup) = '{"dashboard": "view", "registrations": "view", "inventory": "view", "corporate": "view",
      "expo": "view", "support": "edit", "floor": "view", "labels": "view"}'::jsonb, pg_temp.grid(sup));
  out := out || pg_temp.chk('seed Viewer: View on the 8 pages, no Configuration, contact off',
    vie is not null and not (select contact_details from access_levels where id = vie)
    and pg_temp.grid(vie) = '{"dashboard": "view", "registrations": "view", "inventory": "view", "corporate": "view",
      "expo": "view", "support": "view", "floor": "view", "labels": "view"}'::jsonb, pg_temp.grid(vie));
  out := out || pg_temp.chk('no admin row moved: no admin has a level',
    not exists (select 1 from admin_allowlist where role = 'admin' and level_id is not null), null);

  -- The run's own admins: the real ones are set aside (rolled back at the end).
  delete from admin_allowlist where role = 'admin';
  insert into admin_allowlist (email, role) values (a1, 'admin'), (a2, 'admin');
  insert into admin_allowlist (email, role, desk) values (vol, 'desk', null);

  -- -------------------------------------------------------------------------------------------- 2. Constraints
  begin
    insert into admin_allowlist (email, role) values ('test0058-x1@test.local', 'staff');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('a staff row needs a level', d = 'refused', to_jsonb(d));
  begin
    insert into admin_allowlist (email, role, level_id) values ('test0058-x2@test.local', 'admin', vie);
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('an admin row has no level', d = 'refused', to_jsonb(d));
  begin
    insert into admin_allowlist (email, role, level_id) values ('test0058-x3@test.local', 'picker', vie);
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('a volunteer row has no level', d = 'refused', to_jsonb(d));
  begin
    insert into access_levels (name) values ('ADMIN');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('no level is called Admin', d = 'refused', to_jsonb(d));
  begin
    insert into access_levels (name) values ('support');
    d := 'inserted';
  exception when unique_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('level names are unique ignoring case', d = 'refused', to_jsonb(d));
  begin
    insert into access_levels (name) values (repeat('x', 31));
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('a level name is at most 30 characters', d = 'refused', to_jsonb(d));
  begin
    insert into access_level_pages (level_id, page, mode) values (vie, 'access', 'view');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('the Access tab is not a page of the grid', d = 'refused', to_jsonb(d));
  begin
    insert into access_level_pages (level_id, page, mode) values (vie, 'configuration', 'none');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('a mode is view or edit (No access = no row)', d = 'refused', to_jsonb(d));

  -- -------------------------------------------------------------------------------------------- 3. Add
  res := access_user_add('test0058-nobody@test.local', 'test0058-new@test.local', vie);
  out := out || pg_temp.chk('add: a non-admin actor refused', pg_temp.no(res, 'Only admins can change access'), res);
  res := access_user_add(a1, 'not an email', vie);
  out := out || pg_temp.chk('add: a bad email refused', pg_temp.no(res, 'Type the email they sign in with (Google)'), res);
  res := access_user_add(a1, '  Test0058-S1@Test.Local ', vie);
  out := out || pg_temp.chk('add a Viewer: lower-cased, staff with the level, added by the actor',
    pg_temp.yes(res, s1 || ' added as Viewer. They sign in at tgcg.run/admin with Google.')
    and exists (select 1 from admin_allowlist where email = s1 and role = 'staff' and level_id = vie and added_by = a1), res);
  res := access_user_add(a1, s1, sup);
  out := out || pg_temp.chk('add: an existing user refused', pg_temp.no(res, s1 || ' is already a user'), res);
  res := access_user_add(a1, vol, vie);
  out := out || pg_temp.chk('add: a volunteer refused',
    pg_temp.no(res, 'That email is a volunteer: remove it on Volunteers first'), res);
  res := access_user_add(a1, 'test0058-gone@test.local', gen_random_uuid());
  out := out || pg_temp.chk('add: a missing level refused', pg_temp.no(res, 'That level no longer exists: reload the page'), res);
  res := access_user_add(a1, a3, null);
  out := out || pg_temp.chk('add an Admin (no level)',
    pg_temp.yes(res, a3 || ' added as Admin. They sign in at tgcg.run/admin with Google.')
    and exists (select 1 from admin_allowlist where email = a3 and role = 'admin' and level_id is null), res);

  -- -------------------------------------------------------------------------------------------- 4. Set
  res := access_user_set(s1, a2, vie);
  out := out || pg_temp.chk('set: a staff actor refused', pg_temp.no(res, 'Only admins can change access'), res);
  res := access_user_set(a1, a1, vie);
  out := out || pg_temp.chk('set: your own level refused', pg_temp.no(res, 'You can''t change your own level'), res);
  res := access_user_set(a1, vol, vie);
  out := out || pg_temp.chk('set: a volunteer refused', pg_temp.no(res, 'That email is a volunteer: change it on Volunteers'), res);
  res := access_user_set(a1, 'test0058-nobody@test.local', vie);
  out := out || pg_temp.chk('set: not a user refused',
    pg_temp.no(res, 'test0058-nobody@test.local is not a user any more: reload the page'), res);
  res := access_user_set(a1, s1, gen_random_uuid());
  out := out || pg_temp.chk('set: a missing level refused', pg_temp.no(res, 'That level no longer exists: reload the page'), res);
  res := access_user_set(a1, s1, sup);
  out := out || pg_temp.chk('set Viewer → Support: level, changed_by, the log row {from, to}',
    pg_temp.yes(res, s1 || ' is now Support. It applies on their next click.')
    and exists (select 1 from admin_allowlist where email = s1 and level_id = sup and changed_by = a1 and changed_at is not null)
    and (select detail->>'from' || '→' || (detail->>'to') from access_log
         where target = s1 and action = 'user-level' order by id desc limit 1) = 'Viewer→Support', res);
  select count(*) into n from access_log where target = s1 and action = 'user-level';
  res := access_user_set(a1, s1, sup);
  out := out || pg_temp.chk('set to the same level: ok, no log row',
    pg_temp.yes(res, s1 || ' is already Support')
    and (select count(*) from access_log where target = s1 and action = 'user-level') = n, res);
  res := access_user_set(a1, s1, null);
  out := out || pg_temp.chk('set staff → Admin', pg_temp.yes(res, s1 || ' is now Admin. It applies on their next click.')
    and exists (select 1 from admin_allowlist where email = s1 and role = 'admin' and level_id is null), res);
  res := access_user_set(a1, s1, vie);
  out := out || pg_temp.chk('set Admin → Viewer (other admins left)',
    pg_temp.yes(res, s1 || ' is now Viewer. It applies on their next click.')
    and exists (select 1 from admin_allowlist where email = s1 and role = 'staff' and level_id = vie), res);
  -- Two admins demoting each other: whoever goes second waits for the lock, then finds they are no admin any more.
  res := access_user_set(a1, a3, vie);
  out := out || pg_temp.chk('race: the first demotion goes through', pg_temp.yes(res, a3 || ' is now Viewer. It applies on their next click.'), res);
  res := access_user_set(a3, a1, vie);
  out := out || pg_temp.chk('race: the second, by the one just demoted, is refused', pg_temp.no(res, 'Only admins can change access')
    and exists (select 1 from admin_allowlist where email = a1 and role = 'admin'), res);
  d := lower(pg_get_functiondef('access_actor_ok(text)'::regprocedure));
  out := out || pg_temp.chk('the admin rows are locked (for update) before the actor is checked',
    position('for update' in d) > 0 and position('for update' in d) < position('exists' in d), null);
  select count(*) into n
  from unnest(array['access_user_add(text,text,uuid)', 'access_user_set(text,text,uuid)', 'access_user_remove(text,text)',
                    'access_levels_save(text,jsonb)', 'access_level_delete(text,uuid)']) f
  where position('access_actor_ok(' in pg_get_functiondef(f::regprocedure)) > 0;
  out := out || pg_temp.chk('every write function checks the actor through that lock (5)', n = 5, to_jsonb(n));
  out := out || pg_temp.chk('the last admin can''t be changed or removed (in the functions)',
    pg_get_functiondef('access_user_set(text,text,uuid)'::regprocedure) like '%The last admin can''''t be changed%'
    and pg_get_functiondef('access_user_remove(text,text)'::regprocedure) like '%The last admin can''''t be removed%', null);

  -- -------------------------------------------------------------------------------------------- 5. Remove
  res := access_user_remove(s1, a2);
  out := out || pg_temp.chk('remove: a staff actor refused', pg_temp.no(res, 'Only admins can change access'), res);
  res := access_user_remove(a1, a1);
  out := out || pg_temp.chk('remove: yourself refused', pg_temp.no(res, 'You can''t remove yourself'), res);
  res := access_user_remove(a1, vol);
  out := out || pg_temp.chk('remove: a volunteer refused', pg_temp.no(res, 'That email is a volunteer: remove it on Volunteers'), res);
  res := access_user_remove(a1, a2);
  out := out || pg_temp.chk('remove an admin (another is left)',
    pg_temp.yes(res, a2 || ' was removed. Their next click goes to Access denied.')
    and not exists (select 1 from admin_allowlist where email = a2), res);
  res := access_user_remove(a1, a2);
  out := out || pg_temp.chk('remove again: not a user', pg_temp.no(res, a2 || ' is not a user any more: reload the page'), res);

  -- -------------------------------------------------------------------------------------------- 6. The grid
  res := access_levels_save(s1, jsonb_build_array(pg_temp.lv(null, 'Test 0058 Expo', false, '{}')));
  out := out || pg_temp.chk('save: a staff actor refused', pg_temp.no(res, 'Only admins can change access'), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(null, 'Test 0058 Expo', false,
    '{"expo": "edit", "support": "edit", "dashboard": "view"}')));
  select id into lx from access_levels where name = 'Test 0058 Expo';
  out := out || pg_temp.chk('save: a new level with its grid (1 change)',
    pg_temp.yes(res, 'Saved 1 change. It applies to the 0 users on their next click.')
    and pg_temp.grid(lx) = '{"expo": "edit", "support": "edit", "dashboard": "view"}'::jsonb
    and (select created_by = a1 and not contact_details from access_levels where id = lx), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(lx, 'Test 0058 Crew', false,
    '{"expo": "edit", "support": "view", "registrations": "edit"}')));
  out := out || pg_temp.chk('save: rename, 3 modes, and Edit on Registrations forces contact details on (5 changes)',
    pg_temp.yes(res, 'Saved 5 changes. It applies to the 0 users on their next click.')
    and (select name = 'Test 0058 Crew' and contact_details and updated_by = a1 from access_levels where id = lx)
    and pg_temp.grid(lx) = '{"expo": "edit", "support": "view", "registrations": "edit"}'::jsonb, res);
  perform access_user_set(a1, s1, lx);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(lx, 'Test 0058 Crew', true,
    '{"expo": "edit", "support": "view", "registrations": "edit", "labels": "view"}')));
  out := out || pg_temp.chk('save: the users count', pg_temp.yes(res, 'Saved 1 change. It applies to the 1 user on their next click.'), res);
  select count(*) into n from access_log where action = 'levels-save';
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(lx, 'Test 0058 Crew', true,
    '{"expo": "edit", "support": "view", "registrations": "edit", "labels": "view"}')));
  out := out || pg_temp.chk('save: nothing changed, nothing logged', pg_temp.yes(res, 'Nothing to save: no change')
    and (select count(*) from access_log where action = 'levels-save') = n, res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(null, 'admin', false, '{}')));
  out := out || pg_temp.chk('save: "Admin" refused', pg_temp.no(res, '"Admin" is the fixed level: pick another name'), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(null, repeat('x', 31), false, '{}')));
  out := out || pg_temp.chk('save: 31 characters refused', pg_temp.no(res, 'A level name is 1 to 30 characters'), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(null, '  ', false, '{}')));
  out := out || pg_temp.chk('save: a blank name refused', pg_temp.no(res, 'A level name is 1 to 30 characters'), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(null, 'viewer', false, '{}')));
  out := out || pg_temp.chk('save: a taken name refused', pg_temp.no(res, 'There is already a level called viewer'), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(null, 'Test 0058 Twin', false, '{}'),
                                                  pg_temp.lv(null, 'test 0058 twin', false, '{}')));
  out := out || pg_temp.chk('save: the same name twice refused', pg_temp.no(res, 'There is already a level called test 0058 twin'), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(lx, 'Test 0058 Crew', true, '{"access": "edit"}')));
  out := out || pg_temp.chk('save: an unknown page refused', pg_temp.no(res, 'Unknown page or mode: access edit'), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(lx, 'Test 0058 Crew', true, '{"labels": "none"}')));
  out := out || pg_temp.chk('save: an unknown mode refused', pg_temp.no(res, 'Unknown page or mode: labels none'), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(gen_random_uuid(), 'Test 0058 Ghost', false, '{}')));
  out := out || pg_temp.chk('save: a deleted level refused', pg_temp.no(res, 'A level was deleted meanwhile: reload the page'), res);
  -- A refusal in the second level leaves the first unsaved too (checks run before anything is written).
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(lx, 'Test 0058 Renamed', true, '{}'),
                                                  pg_temp.lv(null, 'Admin', false, '{}')));
  out := out || pg_temp.chk('the refusals changed nothing',
    pg_temp.no(res, '"Admin" is the fixed level: pick another name')
    and (select name from access_levels where id = lx) = 'Test 0058 Crew'
    and pg_temp.grid(lx) = '{"expo": "edit", "support": "view", "registrations": "edit", "labels": "view"}'::jsonb
    and not exists (select 1 from access_levels where name like 'Test 0058 T%' or name like 'Test 0058 G%' or name like 'x%'), res);

  -- -------------------------------------------------------------------------------------------- 7. Delete
  res := access_level_delete(a1, lx);
  out := out || pg_temp.chk('delete: a level with users refused', pg_temp.no(res, 'Test 0058 Crew has 1 user: move them first'), res);
  begin
    delete from access_levels where id = lx;
    d := 'deleted';
  exception when restrict_violation or foreign_key_violation then d := 'refused';  -- 23001 from Postgres 15 on
  end;
  out := out || pg_temp.chk('the table refuses it too (on delete restrict)', d = 'refused', to_jsonb(d));
  res := access_level_delete(s1, vie);
  out := out || pg_temp.chk('delete: a staff actor refused', pg_temp.no(res, 'Only admins can change access'), res);
  perform access_user_set(a1, s1, vie);
  res := access_level_delete(a1, lx);
  out := out || pg_temp.chk('delete: no users left, deleted with its grid',
    pg_temp.yes(res, 'Test 0058 Crew was deleted.')
    and not exists (select 1 from access_levels where id = lx) and pg_temp.grid(lx) = '{}'::jsonb, res);

  -- -------------------------------------------------------------------------------------------- 8. The log
  out := out || pg_temp.chk('the log has every kind of change, by the actor',
    (select array_agg(distinct action order by action) from access_log where actor = a1)
      = array['level-delete', 'levels-save', 'user-add', 'user-level', 'user-remove'], null);

  -- -------------------------------------------------------------------------------------------- 9. Rights
  select coalesce(jsonb_agg(fn.sig), '[]'::jsonb) into res
  from (values
    ('access_refusal(text)'),
    ('access_actor_ok(text)'),
    ('access_user_add(text, text, uuid)'),
    ('access_user_set(text, text, uuid)'),
    ('access_user_remove(text, text)'),
    ('access_levels_save(text, jsonb)'),
    ('access_level_delete(text, uuid)')) fn(sig)
  where case when to_regprocedure(fn.sig) is null then true
             else not has_function_privilege('service_role', fn.sig, 'execute')
                  or has_function_privilege('anon', fn.sig, 'execute')
                  or has_function_privilege('authenticated', fn.sig, 'execute') end;
  out := out || pg_temp.chk('the new functions: service role only (7)', res = '[]'::jsonb, res);
  out := out || pg_temp.chk('the new tables: row level security on, no policies',
    (select bool_and(relrowsecurity) from pg_class where relname in ('access_levels', 'access_level_pages', 'access_log'))
    and not exists (select 1 from pg_policies where tablename in ('access_levels', 'access_level_pages', 'access_log')), null);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
```

- [x] **Step 2: Run it on PGlite before 0058 exists**

Run: `MAX=0057 node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "e:/GitHub/Cloned Repo/TGCG/supabase/tests/0058_access_levels_test.sql" 2>&1 | grep "TEST REPORT\|^== 0058"`
Expected: an error naming `access_levels` or `access_level_pages` (missing). That shows the test runs and reaches 0058's checks.

---

### Task 2: Migration 0058, PGlite to 0 failed, then production (the user)

**Files:**
- Create: `supabase/migrations/0058_access_levels.sql`

- [x] **Step 1: Write the migration**

```sql
-- 0058: Access levels (11 Dec 2026, docs/access-management-design.md section 5).
--
-- Until now an email on admin_allowlist was either 'admin' (every page, every action, every runner's contact
-- details) or a volunteer role that only uses the volunteer app (/v). Now:
--   1. access_levels: a named level with a runner contact-details switch; access_level_pages: its mode per page,
--      view or edit (no row = No access). Seeded: Support (Edit on the Support desk, View on the 7 other pages, no
--      Configuration) and Viewer (View on the 8 pages, no Configuration), both with contact details off.
--   2. admin_allowlist: the role 'staff' (a dashboard user with a level), level_id (on delete restrict: a level
--      with users can't be deleted), added_by, changed_at, changed_by. Admin is not a row in access_levels: it is
--      the role 'admin', as before. Every admin row stays admin: on the day this ships nothing changes for anyone.
--   3. access_log: who added, changed or removed a user, saved the grid or deleted a level. The dashboard's Users
--      table shows the newest level change per user; nothing shows the whole log.
--   4. Every write goes through a function that takes the actor's email. Each first locks every admin row (in
--      email order) and only then checks that the actor is an admin (access_actor_ok), so two admins changing
--      access at once queue, and the second sees the first's change: two admins demoting each other can't leave
--      none. Nobody changes or removes themselves; the last admin can't be changed or removed; Edit on
--      Registrations forces contact details on. Answers: {ok, message} in the screens' words.
--
-- Frozen tests: none changes (checked on PGlite, 11 Dec 2026: every frozen test from 0030 to 0057, before and after:
-- the same report and the same FAIL lines; the old failures are those of 0055 and earlier, by design).
-- 0001-0057 are not edited. Safe to re-run.

begin;

-- ---------------------------------------------------------------------------
-- 1. Levels and their pages
-- ---------------------------------------------------------------------------
create table if not exists access_levels (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  contact_details boolean not null default false,
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now(),
  updated_by text,
  constraint access_levels_name_check
    check (name = btrim(name) and char_length(name) between 1 and 30 and lower(name) <> 'admin')
);
create unique index if not exists access_levels_name_key on access_levels (lower(name));

create table if not exists access_level_pages (
  level_id uuid not null references access_levels (id) on delete cascade,
  page text not null,
  mode text not null,
  primary key (level_id, page),
  constraint access_level_pages_page_check check (page in ('dashboard', 'registrations', 'inventory', 'corporate',
    'expo', 'support', 'floor', 'labels', 'configuration')),
  constraint access_level_pages_mode_check check (mode in ('view', 'edit'))
);

-- ---------------------------------------------------------------------------
-- 2. The allowlist: staff with a level
-- ---------------------------------------------------------------------------
alter table admin_allowlist add column if not exists level_id uuid references access_levels (id) on delete restrict;
alter table admin_allowlist add column if not exists added_by text;
alter table admin_allowlist add column if not exists changed_at timestamptz;
alter table admin_allowlist add column if not exists changed_by text;

alter table admin_allowlist drop constraint if exists admin_allowlist_role_check;
alter table admin_allowlist add constraint admin_allowlist_role_check
  check (role in ('admin', 'staff', 'desk', 'picker', 'handover', 'restock', 'inbound', 'print', 'tv'));
alter table admin_allowlist drop constraint if exists admin_allowlist_level_check;
alter table admin_allowlist add constraint admin_allowlist_level_check check ((role = 'staff') = (level_id is not null));
create index if not exists admin_allowlist_level_id_idx on admin_allowlist (level_id);

-- ---------------------------------------------------------------------------
-- 3. The log
-- ---------------------------------------------------------------------------
create table if not exists access_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text not null,
  action text not null,
  target text,
  detail jsonb not null default '{}'::jsonb,
  constraint access_log_action_check
    check (action in ('user-add', 'user-level', 'user-remove', 'levels-save', 'level-delete'))
);
create index if not exists access_log_target_idx on access_log (target, at desc);

-- Service role only (server side), as admin_allowlist: row level security on, no policies.
alter table access_levels enable row level security;
alter table access_level_pages enable row level security;
alter table access_log enable row level security;

-- ---------------------------------------------------------------------------
-- 4. Seeds: Support and Viewer (only when the level is new: a re-run never undoes an admin's grid)
-- ---------------------------------------------------------------------------
do $$
declare
  v uuid;
begin
  insert into access_levels (name, contact_details, created_by, updated_by) values ('Support', false, '0058', '0058')
  on conflict ((lower(name))) do nothing
  returning id into v;
  if v is not null then
    insert into access_level_pages (level_id, page, mode)
    select v, p, case when p = 'support' then 'edit' else 'view' end
    from unnest(array['dashboard', 'registrations', 'inventory', 'corporate', 'expo', 'support', 'floor', 'labels']) p;
  end if;

  v := null;
  insert into access_levels (name, contact_details, created_by, updated_by) values ('Viewer', false, '0058', '0058')
  on conflict ((lower(name))) do nothing
  returning id into v;
  if v is not null then
    insert into access_level_pages (level_id, page, mode)
    select v, p, 'view'
    from unnest(array['dashboard', 'registrations', 'inventory', 'corporate', 'expo', 'support', 'floor', 'labels']) p;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Helpers
-- ---------------------------------------------------------------------------
create or replace function access_refusal(p_message text) returns jsonb as $$
  select jsonb_build_object('ok', false, 'message', p_message)
$$ language sql immutable;

-- Locks every admin row (in email order) and then answers whether the actor is an admin. Under read committed the
-- check after the lock sees whatever a transaction we waited for committed.
create or replace function access_actor_ok(p_actor text) returns boolean as $$
begin
  perform 1 from admin_allowlist where role = 'admin' order by email for update;
  return exists (select 1 from admin_allowlist where email = lower(btrim(coalesce(p_actor, ''))) and role = 'admin');
end $$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 6. Users
-- ---------------------------------------------------------------------------
-- p_level null = Admin.
create or replace function access_user_add(p_actor text, p_email text, p_level uuid) returns jsonb as $$
declare
  v_actor text := lower(btrim(coalesce(p_actor, '')));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_role text;
  v_level text := 'Admin';
begin
  if not access_actor_ok(v_actor) then
    return access_refusal('Only admins can change access');
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 200 then
    return access_refusal('Type the email they sign in with (Google)');
  end if;
  select role into v_role from admin_allowlist where email = v_email for update;
  if found then
    if v_role in ('admin', 'staff') then
      return access_refusal(v_email || ' is already a user');
    end if;
    return access_refusal('That email is a volunteer: remove it on Volunteers first');
  end if;
  if p_level is not null then
    select name into v_level from access_levels where id = p_level for share;
    if not found then
      return access_refusal('That level no longer exists: reload the page');
    end if;
  end if;

  insert into admin_allowlist (email, role, level_id, added_by)
  values (v_email, case when p_level is null then 'admin' else 'staff' end, p_level, v_actor);
  insert into access_log (actor, action, target, detail)
  values (v_actor, 'user-add', v_email, jsonb_build_object('level', v_level, 'level_id', p_level));
  return jsonb_build_object('ok', true,
    'message', v_email || ' added as ' || v_level || '. They sign in at tgcg.run/admin with Google.');
end $$ language plpgsql;

create or replace function access_user_set(p_actor text, p_email text, p_level uuid) returns jsonb as $$
declare
  v_actor text := lower(btrim(coalesce(p_actor, '')));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_row admin_allowlist%rowtype;
  v_from text;
  v_to text := 'Admin';
begin
  if not access_actor_ok(v_actor) then
    return access_refusal('Only admins can change access');
  end if;
  select * into v_row from admin_allowlist where email = v_email for update;
  if not found then
    return access_refusal(v_email || ' is not a user any more: reload the page');
  end if;
  if v_row.role not in ('admin', 'staff') then
    return access_refusal('That email is a volunteer: change it on Volunteers');
  end if;
  if v_email = v_actor then
    return access_refusal('You can''t change your own level');
  end if;
  if p_level is not null then
    select name into v_to from access_levels where id = p_level for share;
    if not found then
      return access_refusal('That level no longer exists: reload the page');
    end if;
  end if;
  if (p_level is null and v_row.role = 'admin') or (p_level is not null and v_row.level_id = p_level) then
    return jsonb_build_object('ok', true, 'message', v_email || ' is already ' || v_to);
  end if;
  if v_row.role = 'admin' and (select count(*) from admin_allowlist where role = 'admin') <= 1 then
    return access_refusal('The last admin can''t be changed');
  end if;

  v_from := case when v_row.role = 'admin' then 'Admin'
                 else coalesce((select name from access_levels where id = v_row.level_id), '?') end;
  update admin_allowlist
  set role = case when p_level is null then 'admin' else 'staff' end,
      level_id = p_level,
      changed_at = now(),
      changed_by = v_actor
  where email = v_email;
  insert into access_log (actor, action, target, detail)
  values (v_actor, 'user-level', v_email, jsonb_build_object('from', v_from, 'to', v_to, 'level_id', p_level));
  return jsonb_build_object('ok', true, 'message', v_email || ' is now ' || v_to || '. It applies on their next click.');
end $$ language plpgsql;

create or replace function access_user_remove(p_actor text, p_email text) returns jsonb as $$
declare
  v_actor text := lower(btrim(coalesce(p_actor, '')));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_row admin_allowlist%rowtype;
begin
  if not access_actor_ok(v_actor) then
    return access_refusal('Only admins can change access');
  end if;
  select * into v_row from admin_allowlist where email = v_email for update;
  if not found then
    return access_refusal(v_email || ' is not a user any more: reload the page');
  end if;
  if v_row.role not in ('admin', 'staff') then
    return access_refusal('That email is a volunteer: remove it on Volunteers');
  end if;
  if v_email = v_actor then
    return access_refusal('You can''t remove yourself');
  end if;
  if v_row.role = 'admin' and (select count(*) from admin_allowlist where role = 'admin') <= 1 then
    return access_refusal('The last admin can''t be removed');
  end if;

  delete from admin_allowlist where email = v_email;
  insert into access_log (actor, action, target, detail)
  values (v_actor, 'user-remove', v_email, jsonb_build_object('level',
    case when v_row.role = 'admin' then 'Admin' else (select name from access_levels where id = v_row.level_id) end));
  return jsonb_build_object('ok', true, 'message', v_email || ' was removed. Their next click goes to Access denied.');
end $$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 7. Levels
-- ---------------------------------------------------------------------------
-- p_levels: [{id (null = new), name, contact, pages: {page: 'view' | 'edit'}}], only the new and changed levels.
-- Pass 1 checks everything and writes nothing; pass 2 writes. Contact details are forced on where Registrations
-- is Edit. A change: a new level = 1; per level, its name, its contact switch, each page whose mode differs.
create or replace function access_levels_save(p_actor text, p_levels jsonb) returns jsonb as $$
declare
  v_actor text := lower(btrim(coalesce(p_actor, '')));
  v jsonb;
  v_id uuid;
  v_name text;
  v_pages jsonb;
  v_contact boolean;
  v_bad text;
  v_old access_levels%rowtype;
  v_n int;
  v_changes int := 0;
  v_ids uuid[] := '{}';
  v_users int;
begin
  if not access_actor_ok(v_actor) then
    return access_refusal('Only admins can change access');
  end if;
  if jsonb_typeof(p_levels) is distinct from 'array' or jsonb_array_length(p_levels) = 0 then
    return jsonb_build_object('ok', true, 'message', 'Nothing to save: no change');
  end if;

  -- Pass 1
  for v in select value from jsonb_array_elements(p_levels) loop
    v_name := btrim(coalesce(v->>'name', ''));
    if char_length(v_name) < 1 or char_length(v_name) > 30 then
      return access_refusal('A level name is 1 to 30 characters');
    end if;
    if lower(v_name) = 'admin' then
      return access_refusal('"Admin" is the fixed level: pick another name');
    end if;
    v_pages := coalesce(v->'pages', '{}'::jsonb);
    if jsonb_typeof(v_pages) <> 'object' then
      return access_refusal('Unknown page grid');
    end if;
    v_bad := null;
    select key || ' ' || value into v_bad from jsonb_each_text(v_pages)
    where key not in ('dashboard', 'registrations', 'inventory', 'corporate', 'expo', 'support', 'floor', 'labels',
                      'configuration')
       or value not in ('view', 'edit')
    limit 1;
    if v_bad is not null then
      return access_refusal('Unknown page or mode: ' || v_bad);
    end if;
    v_id := nullif(v->>'id', '')::uuid;
    if v_id is not null and not exists (select 1 from access_levels where id = v_id) then
      return access_refusal('A level was deleted meanwhile: reload the page');
    end if;
    -- A name taken by a level this save doesn't touch.
    if exists (select 1 from access_levels l
               where lower(l.name) = lower(v_name) and l.id is distinct from v_id
                 and l.id not in (select nullif(x->>'id', '')::uuid from jsonb_array_elements(p_levels) x
                                  where nullif(x->>'id', '') is not null)) then
      return access_refusal('There is already a level called ' || v_name);
    end if;
  end loop;
  v_bad := null;
  select n into v_bad
  from (select lower(btrim(x->>'name')) n from jsonb_array_elements(p_levels) x) s
  group by n having count(*) > 1 limit 1;
  if v_bad is not null then
    return access_refusal('There is already a level called ' || v_bad);
  end if;

  -- Pass 2
  begin
    for v in select value from jsonb_array_elements(p_levels) loop
      v_name := btrim(v->>'name');
      v_pages := coalesce(v->'pages', '{}'::jsonb);
      v_contact := coalesce((v->>'contact')::boolean, false) or coalesce(v_pages->>'registrations' = 'edit', false);
      v_id := nullif(v->>'id', '')::uuid;
      if v_id is null then
        insert into access_levels (name, contact_details, created_by, updated_by)
        values (v_name, v_contact, v_actor, v_actor)
        returning id into v_id;
        v_n := 1;
      else
        select * into v_old from access_levels where id = v_id for update;
        select count(*) into v_n
        from (select page, mode from access_level_pages where level_id = v_id) o
        full join (select key as page, value as mode from jsonb_each_text(v_pages)) w using (page)
        where o.mode is distinct from w.mode;
        v_n := v_n + (v_old.name <> v_name)::int + (v_old.contact_details <> v_contact)::int;
        if v_n > 0 then
          update access_levels
          set name = v_name, contact_details = v_contact, updated_at = now(), updated_by = v_actor
          where id = v_id;
          delete from access_level_pages where level_id = v_id;
        end if;
      end if;
      if v_n > 0 then
        insert into access_level_pages (level_id, page, mode) select v_id, key, value from jsonb_each_text(v_pages);
        v_changes := v_changes + v_n;
        v_ids := v_ids || v_id;
      end if;
    end loop;
  exception when unique_violation then
    -- Two levels swapping names in one save hit the index half way (pass 1 lets it through).
    return access_refusal('Two levels can''t swap names in one save: rename one, save, then the other');
  end;

  if v_changes = 0 then
    return jsonb_build_object('ok', true, 'message', 'Nothing to save: no change');
  end if;
  select count(*) into v_users from admin_allowlist where level_id = any (v_ids);
  insert into access_log (actor, action, target, detail)
  values (v_actor, 'levels-save', null, jsonb_build_object('changes', v_changes, 'levels', p_levels));
  return jsonb_build_object('ok', true, 'message',
    'Saved ' || v_changes || ' change' || case when v_changes = 1 then '' else 's' end
    || '. It applies to the ' || v_users || ' user' || case when v_users = 1 then '' else 's' end
    || ' on their next click.');
end $$ language plpgsql;

create or replace function access_level_delete(p_actor text, p_level uuid) returns jsonb as $$
declare
  v_actor text := lower(btrim(coalesce(p_actor, '')));
  v_old access_levels%rowtype;
  v_users int;
begin
  if not access_actor_ok(v_actor) then
    return access_refusal('Only admins can change access');
  end if;
  select * into v_old from access_levels where id = p_level for update;
  if not found then
    return jsonb_build_object('ok', true, 'message', 'That level was already deleted');
  end if;
  select count(*) into v_users from admin_allowlist where level_id = p_level;
  if v_users > 0 then
    return access_refusal(v_old.name || ' has ' || v_users || ' user' || case when v_users = 1 then '' else 's' end
      || ': move them first');
  end if;

  delete from access_levels where id = p_level;
  insert into access_log (actor, action, target, detail)
  values (v_actor, 'level-delete', null, jsonb_build_object('name', v_old.name, 'level_id', p_level));
  return jsonb_build_object('ok', true, 'message', v_old.name || ' was deleted.');
end $$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 8. Lock the functions down to the service role
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'access_refusal(text)',
    'access_actor_ok(text)',
    'access_user_add(text, text, uuid)',
    'access_user_set(text, text, uuid)',
    'access_user_remove(text, text)',
    'access_levels_save(text, jsonb)',
    'access_level_delete(text, uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
```

- [x] **Step 2: PGlite with 0058**

Run: `node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "e:/GitHub/Cloned Repo/TGCG/supabase/tests/0058_access_levels_test.sql" 2>&1 | grep "TEST REPORT\|FAIL\|^== "`
Expected: `TEST REPORT: 0 failed`. A FAIL is fixed in the migration (or, if the test is wrong, in the test, said in the Progress row), never by loosening a check.

- [x] **Step 3: Frozen tests before and after**

Run every frozen test from 0030 to 0057 with `MAX=0057` and again with 0058 applied; diff the FAIL lists (as in `docs/expo-page-plan.md` Task 2 Step 3). Expected: no difference. Write the result and the date into 0058's header line "Frozen tests: …".

- [x] **Step 4: Run 0058 twice on PGlite** (re-run safety): apply the migration file a second time, then the test → `0 failed`, and Support and Viewer each exist once.

- [x] **Step 5: Production (the user)** — Show the user the two files. The user applies `0058_access_levels.sql` in the Supabase SQL editor, then runs `0058_access_levels_test.sql` and reports the first line. Expected: `TEST REPORT: 0 failed`. Wait for the report before Task 16; Tasks 3–14 can go on meanwhile.

---

### Task 3: `src/lib/access.ts`

**Files:**
- Create: `src/lib/access.ts`

- [x] **Step 1: Write it**

```ts
/**
 * Access levels (0058; docs/access-management-design.md). Every dashboard user has one level: Admin (the role
 * 'admin': Edit everywhere, contact details on, the only one with Configuration → Access) or a stored level (the role
 * 'staff' with level_id), which has a mode per page and a runner contact-details switch. Volunteers (PIN accounts on
 * /v) have no level. Pure and import-free: the server, the shell and the Access tab share it.
 */

/** The grid's rows, in sidebar order. Pages with no sidebar item follow their parent (`covers`). */
export const PAGE_KEYS = [
  "dashboard",
  "registrations",
  "inventory",
  "corporate",
  "expo",
  "support",
  "floor",
  "labels",
  "configuration",
] as const;
export type PageKey = (typeof PAGE_KEYS)[number];
export type LevelMode = "view" | "edit";
export type PageMode = "none" | LevelMode;

export const PAGES: Record<PageKey, { label: string; href: string; covers: string }> = {
  dashboard: { label: "Dashboard", href: "/admin", covers: "" },
  registrations: { label: "Registrations", href: "/admin/registrations", covers: "Deleted registrations, Collections" },
  inventory: { label: "Inventory", href: "/admin/inventory", covers: "" },
  corporate: { label: "Corporate", href: "/admin/corporate", covers: "Handover desk" },
  expo: { label: "Expo", href: "/admin/expo", covers: "Desk station, Expo TV" },
  support: { label: "Support desk", href: "/admin/expo?tab=support", covers: "Special tasks and remarks" },
  floor: { label: "Floor board", href: "/admin/kit/floor", covers: "" },
  labels: { label: "Labels", href: "/admin/labels", covers: "" },
  configuration: {
    label: "Configuration",
    href: "/admin/assets",
    covers: "Race Assets, Race categories, WA Group, Volunteers, the volunteer app QR. Never Access",
  },
};

export const ADMIN_LEVEL = "Admin";

export interface AccessLevel {
  id: string;
  name: string;
  /** Runner contact details (always on where Registrations is Edit). */
  contact: boolean;
  /** No key = No access. */
  pages: Partial<Record<PageKey, LevelMode>>;
}

/** What the checks need from a session (AdminSession has both). */
export interface AccessHolder {
  role: string | null;
  level: AccessLevel | null;
}

export function parsePageKey(v: unknown): PageKey | null {
  return typeof v === "string" && (PAGE_KEYS as readonly string[]).includes(v) ? (v as PageKey) : null;
}

/** Admin: Edit everywhere. Staff: their level's mode. Everyone else (volunteers, not listed): none. */
export function pageMode(s: AccessHolder, page: PageKey): PageMode {
  if (s.role === "admin") return "edit";
  if (s.role !== "staff" || !s.level) return "none";
  return s.level.pages[page] ?? "none";
}
export const canOpen = (s: AccessHolder, page: PageKey) => pageMode(s, page) !== "none";
export const canEdit = (s: AccessHolder, page: PageKey) => pageMode(s, page) === "edit";

export function seesContact(s: AccessHolder): boolean {
  return s.role === "admin" || (s.role === "staff" && !!s.level?.contact);
}

/** The pages the level can open, in sidebar order. */
export const openPages = (s: AccessHolder): PageKey[] => PAGE_KEYS.filter((p) => canOpen(s, p));
export const firstPage = (s: AccessHolder): PageKey | null => openPages(s)[0] ?? null;

export function levelName(s: AccessHolder): string | null {
  if (s.role === "admin") return ADMIN_LEVEL;
  return s.role === "staff" ? (s.level?.name ?? null) : null;
}

/** What an API action needs. null = admins and volunteers only (station actions, or nothing on the dashboard sends it). */
export type ActionRule = { page: PageKey; mode: LevelMode } | null;
export const needView = (page: PageKey): ActionRule => ({ page, mode: "view" });
export const needEdit = (page: PageKey): ActionRule => ({ page, mode: "edit" });

export function allows(s: AccessHolder, rule: ActionRule): boolean {
  if (!rule) return false;
  const mode = pageMode(s, rule.page);
  return rule.mode === "edit" ? mode === "edit" : mode !== "none";
}

export const WRITE_REFUSED = "Your level can't change this page any more. Reload to see what you can do now.";
export const READ_REFUSED = "Your level can't open this page.";
export const CONTACT_REFUSED = "Your level can't see runner contact details.";

/**
 * The Users tab's three lines for a level (choice S): "Edit: Support desk", "View: the 7 other pages",
 * "No access: Configuration · contact details off".
 */
export function levelSummary(level: Pick<AccessLevel, "contact" | "pages">): { edit: string; view: string; none: string } {
  const by = (m: PageMode) => PAGE_KEYS.filter((p) => (level.pages[p] ?? "none") === m);
  const [edits, views, nones] = [by("edit"), by("view"), by("none")];
  const list = (keys: PageKey[], others: boolean) =>
    keys.length === 0
      ? "nothing"
      : keys.length >= 5
        ? `the ${keys.length}${others ? " other" : ""} pages`
        : keys.map((k) => PAGES[k].label).join(", ");
  const contact = `contact details ${level.contact || level.pages.registrations === "edit" ? "on" : "off"}`;
  return {
    edit: `Edit: ${list(edits, false)}`,
    view: `View: ${list(views, edits.length > 0)}`,
    none: nones.length ? `No access: ${list(nones, false)} · ${contact}` : contact.charAt(0).toUpperCase() + contact.slice(1),
  };
}
```

- [x] **Step 2: Check** — `npx tsc --noEmit` → no output; `npx eslint --max-warnings=0 src/lib/access.ts` → silent.

---

### Task 4: The session and the guards (`src/lib/admin-auth.ts`)

**Files:**
- Modify: `src/lib/admin-auth.ts`

- [x] **Step 1: Roles** (top of the file)

```ts
/**
 * admin_allowlist.role (0030, widened in 0031, 0046, 0053, 0058). 'admin' is the full dashboard. 'staff' (0058) is a
 * dashboard user with an access level (level_id): which pages they open, View or Edit, and whether they see runner
 * contact details (src/lib/access.ts). Every other role is a volunteer: they only use the volunteer app (/v), which
 * shows the screen for their role, and only that screen's API actions.
 */
export type VolunteerRole = "desk" | "picker" | "handover" | "restock" | "inbound" | "print" | "tv";
export type AdminRole = "admin" | "staff" | VolunteerRole;
export const VOLUNTEER_ROLES: readonly VolunteerRole[] = ["desk", "picker", "handover", "restock", "inbound", "print", "tv"];
const ROLES: readonly AdminRole[] = ["admin", "staff", ...VOLUNTEER_ROLES];

/** Cache tags: the Volunteers API clears the first, the Access API both. */
export const ALLOWLIST_TAG = "admin-allowlist";
export const LEVELS_TAG = "access-levels";
```

Imports added: `import { NextResponse } from "next/server";` and from `@/lib/access`: `firstPage, pageMode, PAGES, parsePageKey, seesContact, allows, WRITE_REFUSED, READ_REFUSED, type AccessLevel, type ActionRule, type LevelMode, type PageKey`.

- [x] **Step 2: `AdminSession`** — add after `superUser`:

```ts
  /** Staff (0058): their level, read fresh within a minute (cleared at once by every Access change). null otherwise. */
  level: AccessLevel | null;
```

And the `authorized` comment gains: "Staff are not authorized: every check not converted to levels keeps them out."

- [x] **Step 3: The two caches**

```ts
interface AllowlistEntry {
  role: AdminRole | null;
  desk: string | null;
  items: ExpoKind[];
  superUser: boolean;
  /** Staff only (0058). */
  levelId: string | null;
}
const NOT_LISTED: AllowlistEntry = { role: null, desk: null, items: [], superUser: false, levelId: null };

type AllowlistRow = { role: string; desk: string | null; picker_items: string[] | null; super_user: boolean | null; level_id?: string | null };

// (keep the existing comment block, adding:) v3 (0058) adds level_id.
const allowlistEntry = unstable_cache(
  async (email: string): Promise<AllowlistEntry> => {
    const service = createServiceClient();
    const read = (columns: string) => service.from("admin_allowlist").select(columns).eq("email", email).maybeSingle();
    let { data, error } = await read("role, desk, picker_items, super_user, level_id");
    // Before 0058 is applied there is no level_id (42703): read today's columns, so nobody is locked out (choice N).
    if (error?.code === "42703") ({ data, error } = await read("role, desk, picker_items, super_user"));
    if (error) {
      console.error("admin_allowlist lookup failed", error);
      return NOT_LISTED;
    }
    const row = data as unknown as AllowlistRow | null;
    if (!row) return NOT_LISTED;
    if (!ROLES.includes(row.role as AdminRole)) return NOT_LISTED;
    const role = row.role as AdminRole;
    const stored = row.picker_items ?? [];
    return {
      role,
      desk: role === "desk" ? (row.desk ?? null) : null,
      items: role === "picker" ? PICKER_ITEMS.filter((k) => stored.includes(k)) : [],
      superUser: isVolunteer(role) && row.super_user === true,
      levelId: role === "staff" ? (row.level_id ?? null) : null,
    };
  },
  ["admin-allowlist-entry-v3"],
  { revalidate: 60, tags: [ALLOWLIST_TAG] }
);

/** A level and its grid (0058). Thrown on a read error, so a failure is not cached as "no pages" (choice N). */
const accessLevel = unstable_cache(
  async (id: string): Promise<AccessLevel | null> => {
    const { data, error } = await createServiceClient()
      .from("access_levels")
      .select("id, name, contact_details, access_level_pages(page, mode)")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(`access level lookup failed: ${error.message}`);
    if (!data) return null;
    const pages: AccessLevel["pages"] = {};
    for (const p of (data.access_level_pages ?? []) as { page: string; mode: string }[]) {
      const key = parsePageKey(p.page);
      if (key && (p.mode === "view" || p.mode === "edit")) pages[key] = p.mode;
    }
    return {
      id: data.id as string,
      name: data.name as string,
      contact: data.contact_details === true || pages.registrations === "edit",
      pages,
    };
  },
  ["access-level-v1"],
  { revalidate: 60, tags: [LEVELS_TAG] }
);
```

If the `let { data, error } = …` reassignment fights the Supabase types, read the two shapes into `AllowlistRow | null` through a small `async function readRow(columns)` that returns `{ data: AllowlistRow | null; error }`.

In `getAdminSession`, after `entry`:

```ts
  const level = entry.role === "staff" && entry.levelId ? await accessLevel(entry.levelId) : null;
  return { email, name, role: entry.role, desk: entry.desk, items: entry.items, superUser: entry.superUser, level, mustChangePin, authorized: entry.role === "admin" };
```

- [x] **Step 4: `isVolunteer` by list**

```ts
export function isVolunteer(role: AdminRole | null): role is VolunteerRole {
  return role !== null && (VOLUNTEER_ROLES as readonly string[]).includes(role);
}

/** Admins and staff: the dashboard's users. */
export const isDashboardUser = (role: AdminRole | null): role is "admin" | "staff" => role === "admin" || role === "staff";
```

- [x] **Step 5: Page guards**

```ts
/** Signed in as an admin or staff; everyone else goes where they belong. */
export async function requireDashboard(): Promise<AdminSession> {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (isVolunteer(session.role)) redirect(VOLUNTEER_HOME);
  if (!isDashboardUser(session.role)) redirect("/admin/denied");
  return session;
}

export interface PageAccess {
  session: AdminSession;
  mode: LevelMode;
  /** View: render no write control (spec 3.2). */
  readOnly: boolean;
  /** Runner contact details (spec 3.4). */
  contact: boolean;
}

/**
 * Page guard: call it at the top of every page under (protected), before anything is loaded (the layout's check
 * does not stop a page from rendering; Next 16 docs, "Layouts and auth checks"). No access → the No access screen
 * (a level with no page at all → /admin/denied); `landing` (the Dashboard) → the level's first page instead.
 * need "edit" (the stations, choice B): a View level opens `atView` (default the page's own href).
 */
export async function requirePage(
  page: PageKey,
  opts: { need?: LevelMode; atView?: string; landing?: boolean } = {}
): Promise<PageAccess> {
  const session = await requireDashboard();
  const mode = pageMode(session, page);
  if (mode === "none") {
    const first = firstPage(session);
    if (!first) redirect("/admin/denied");
    redirect(opts.landing ? PAGES[first].href : `/admin/no-access?page=${page}`);
  }
  if (opts.need === "edit" && mode !== "edit") redirect(opts.atView ?? PAGES[page].href);
  return { session, mode, readOnly: mode === "view", contact: seesContact(session) };
}
```

`requireAdmin()` stays (admin-only screens): after the volunteer line add `if (session.role === "staff") redirect(firstPage(session) ? "/admin" : "/admin/denied");`.

- [x] **Step 6: API guards**

```ts
const refuse = (message: string) => NextResponse.json({ ok: false, error: message, message }, { status: 403 });

/**
 * Staff: null when the level allows the action, else the 403 (choice F: a null rule refuses). Anyone else: null, and
 * the route's own role checks follow (admins pass, volunteers by their role).
 */
export function levelRefusal(session: AdminSession, rule: ActionRule): NextResponse | null {
  if (session.role !== "staff") return null;
  if (allows(session, rule)) return null;
  return refuse(rule?.mode === "edit" ? WRITE_REFUSED : READ_REFUSED);
}

/** Inside a handler that passed its gate: staff act as admins (choice G). Runner mobiles follow seesContact. */
export const asAdmin = (session: AdminSession) => isDashboardUser(session.role);

/** Single-page routes: admins, or staff whose level allows `need` on `page`. */
export async function requireApiPage(
  page: PageKey,
  need: LevelMode
): Promise<{ session: AdminSession; refusal: null } | { session: null; refusal: NextResponse }> {
  const session = await getAdminSession();
  if (!session || !isDashboardUser(session.role)) {
    return { session: null, refusal: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  const refusal = levelRefusal(session, { page, mode: need });
  return refusal ? { session: null, refusal } : { session, refusal: null };
}
```

- [x] **Step 7: The volunteer app refuses staff** (choice W)

In `requireVolunteerApp`, after `if (!session.role) redirect("/v/denied");`: `if (session.role === "staff") redirect("/admin");`.

- [x] **Step 8: Check** — `npx tsc --noEmit`: expected errors only where `VolunteerRole` / `AdminRole` exhaustiveness changed (fix each: a `Record<AdminRole, …>` gains `staff`); `npx eslint --max-warnings=0 src/lib/admin-auth.ts` → silent.

---

### Task 5: Layout, shell, denied, No access, `/v`, the event switch

**Files:**
- Modify: `layout.tsx`, `AdminShell.tsx`, `actions.ts`, `src/app/(app)/admin/denied/page.tsx`, `src/app/(app)/v/denied/page.tsx`, `src/app/api/v/battery/route.ts`
- Create: `no-access/page.tsx`, `view-only.tsx`

- [x] **Step 1: `layout.tsx`**

```tsx
import { getAdminSession, isVolunteer, VOLUNTEER_HOME } from "@/lib/admin-auth";
import { levelName, openPages } from "@/lib/access";
…
/**
 * Shell only. This check is NOT the access control: a layout doesn't stop its pages from rendering (Next 16 docs,
 * "Layouts and auth checks"), so every page calls requirePage() itself, and every API route checks the level.
 * Volunteers use the volunteer app (/v). Staff see only the pages their level opens (0058).
 */
export default async function AdminProtectedLayout({ children }: { children: ReactNode }) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (!session.role) redirect("/admin/denied");
  if (isVolunteer(session.role)) redirect(VOLUNTEER_HOME);
  const pages = openPages(session);
  if (pages.length === 0) redirect("/admin/denied");

  const { event, events } = await getAdminEvent();
  return (
    <AdminShell
      email={session.email}
      level={session.role === "staff" ? levelName(session) : null}
      isAdmin={session.authorized}
      pages={pages}
      events={…unchanged…}
      selectedSlug={event?.slug ?? null}
    >
      {children}
    </AdminShell>
  );
}
```

- [x] **Step 2: `AdminShell.tsx`** (choices A, L)
  - `NAV`: the Support desk item's key `expo-support` → `support`.
  - Props gain `level: string | null`, `isAdmin: boolean`, `pages: PageKey[]` (import `type PageKey` from `@/lib/access`).
  - `const visible = (entries: NavEntry[]) => entries.filter((e) => pages.includes(e.key as PageKey));` and `const nav = { top: visible(NAV), bottom: visible(BOTTOM_NAV) };`.
  - `InstallPrompt` and `AdminAlertsCard` render only when `isAdmin`.
  - `AccountMenu` gets `level`; beside the email in the trigger (from `sm`) and under "Signed in as" in the panel: `{level && <StatusPill tone="pending">{level}</StatusPill>}`.

- [x] **Step 3: `view-only.tsx`** (new)

```tsx
import type { ReactNode } from "react";
import { StatusPill } from "@/components/ds";

/** A page title with the grey "View only" pill beside it when the level can only read the page (spec 4.3). */
export function ViewTitle({ title, readOnly }: { title: ReactNode; readOnly: boolean }) {
  if (!readOnly) return <>{title}</>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {title}
      <StatusPill tone="pending">View only</StatusPill>
    </span>
  );
}
```

- [x] **Step 4: `no-access/page.tsx`** (new; spec 4.4.3, choice V)

```tsx
import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonClass, Card, Icon } from "@/components/ds";
import { requireDashboard } from "@/lib/admin-auth";
import { levelName, openPages, pageMode, PAGES, parsePageKey } from "@/lib/access";

/** A page the level can't open (an old link, a bookmark). Inside the shell, so the sidebar stays. Loads nothing of the page. */
export default async function NoAccessPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const session = await requireDashboard();
  const raw = (await searchParams).page;
  const page = parsePageKey(Array.isArray(raw) ? raw[0] : raw);
  if (page && pageMode(session, page) !== "none") redirect(PAGES[page].href);
  const pages = openPages(session);
  if (pages.length === 0) redirect("/admin/denied");
  const first = pages[0];
  return (
    <Card>
      <div className="mx-auto max-w-[460px] py-8 text-center">
        <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-surface-tertiary text-ink">
          <Icon name="lock" size={20} />
        </span>
        <h1 className="mt-3 text-20 font-semibold text-ink">No access to {page ? PAGES[page].label : "this page"}</h1>
        <p className="mt-2 text-14 text-ink-tertiary">
          Your level, {levelName(session)}, can&apos;t open this page. An admin can change that in Configuration → Access.
        </p>
        <Link href={PAGES[first].href} className={`${buttonClass({ variant: "dark" })} mt-5`}>
          Go to {PAGES[first].label}
        </Link>
        <p className="mt-6 text-12 text-ink-tertiary">Pages you can open</p>
        <ul className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-14">
          {pages.map((p) => (
            <li key={p}>
              <Link href={PAGES[p].href} className="text-link underline decoration-dashed underline-offset-4">
                {PAGES[p].label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
```

Match the `NoAccess.dc.html` board's spacing when building (read it with `read_file`, read only).

- [x] **Step 5: `/admin/denied`** (spec 4.4.4)

```tsx
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (session.role === "admin") redirect("/admin");
  if (session.role === "staff" && firstPage(session)) redirect("/admin");
  if (isVolunteer(session.role)) redirect(VOLUNTEER_HOME);
  const level = session.role === "staff" ? levelName(session) : null;
  …
        <p className="mt-2 text-14 text-ink-tertiary">
          <span className="font-medium text-ink">{session.email}</span>
          {level
            ? <> is signed in, but the level {level} has no pages yet. Ask an admin to change it in Configuration → Access.</>
            : <> is signed in but not authorized to view the admin dashboard. Ask an organizer to add this email as an admin or volunteer.</>}
        </p>
```

(`session.role` is no longer enough for `/v`: the old `if (session.role) redirect(VOLUNTEER_HOME)` becomes the `isVolunteer` line above.)

- [x] **Step 6: `/v`** — `src/app/(app)/v/denied/page.tsx`: before `if (session.role) redirect("/v");` add `if (session.role === "staff") redirect("/admin");`. `src/app/api/v/battery/route.ts`: `if (!session?.role || session.role === "staff") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });`.

- [x] **Step 7: The event switch** (`actions.ts`): `if (!session || (session.role !== "admin" && session.role !== "staff")) return;` (comment: staff too, it only picks which event they look at).

- [x] **Step 8: Check** — `npx tsc --noEmit`; eslint on the 8 files.

---

### Task 6: The Access API and its loader

**Files:**
- Create: `src/lib/access-admin.ts`, `src/app/api/admin/access/route.ts`

- [x] **Step 1: `src/lib/access-admin.ts`**

```ts
import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { ADMIN_LEVEL, parsePageKey, type AccessLevel } from "@/lib/access";

/** Configuration → Access (admins only). Emails are shown here and nowhere else. */
export interface AccessUser {
  email: string;
  /** null = Admin. */
  levelId: string | null;
  levelName: string;
  addedBy: string | null;
  addedAt: string;
  /** The newest level change (access_log user-level). */
  lastChange: { from: string; to: string; at: string; actor: string } | null;
}
export interface AccessLevelRow extends AccessLevel {
  users: number;
}

export async function loadAccess(): Promise<{ users: AccessUser[]; levels: AccessLevelRow[] }> {
  const supabase = createServiceClient();
  const [usersRes, levelsRes] = await Promise.all([
    supabase.from("admin_allowlist").select("email, role, level_id, added_by, added_at").in("role", ["admin", "staff"]),
    supabase.from("access_levels").select("id, name, contact_details, access_level_pages(page, mode)").order("name"),
  ]);
  if (usersRes.error) throw new Error(`access users load failed: ${usersRes.error.message}`);
  if (levelsRes.error) throw new Error(`access levels load failed: ${levelsRes.error.message}`);
  const rows = usersRes.data as { email: string; role: string; level_id: string | null; added_by: string | null; added_at: string }[];

  const levels: AccessLevelRow[] = (levelsRes.data ?? []).map((l) => {
    const pages: AccessLevel["pages"] = {};
    for (const p of (l.access_level_pages ?? []) as { page: string; mode: string }[]) {
      const key = parsePageKey(p.page);
      if (key && (p.mode === "view" || p.mode === "edit")) pages[key] = p.mode;
    }
    return {
      id: l.id as string,
      name: l.name as string,
      contact: l.contact_details === true || pages.registrations === "edit",
      pages,
      users: rows.filter((r) => r.level_id === l.id).length,
    };
  });
  const nameOf = new Map(levels.map((l) => [l.id, l.name]));

  // Newest user-level row per email (choice Q). Few users: one read, newest first.
  const { data: log } = await supabase
    .from("access_log")
    .select("target, at, actor, detail")
    .eq("action", "user-level")
    .in("target", rows.map((r) => r.email))
    .order("at", { ascending: false });
  const last = new Map<string, AccessUser["lastChange"]>();
  for (const l of (log ?? []) as { target: string; at: string; actor: string; detail: { from?: string; to?: string } }[]) {
    if (!last.has(l.target)) last.set(l.target, { from: l.detail.from ?? "?", to: l.detail.to ?? "?", at: l.at, actor: l.actor });
  }

  const users = rows
    .map((r) => ({
      email: r.email,
      levelId: r.role === "admin" ? null : r.level_id,
      levelName: r.role === "admin" ? ADMIN_LEVEL : (nameOf.get(r.level_id ?? "") ?? "?"),
      addedBy: r.added_by,
      addedAt: r.added_at,
      lastChange: last.get(r.email) ?? null,
    }))
    .sort((a, b) => Number(b.levelId === null) - Number(a.levelId === null) || a.email.localeCompare(b.email));
  return { users, levels };
}
```

- [x] **Step 2: `src/app/api/admin/access/route.ts`** (choice O)

```ts
import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { ALLOWLIST_TAG, getAdminSession, LEVELS_TAG } from "@/lib/admin-auth";
import { createServiceClient } from "@/lib/supabase/server";
import { PAGE_KEYS } from "@/lib/access";

export const runtime = "nodejs";

/*
 * Configuration → Access (0058; docs/access-management-design.md sections 4–5). Admins only, whatever a level says;
 * each 0058 function checks the actor again against the table, under a lock on the admin rows. The actor is always
 * the session's email, never the body. Answers are the function's {ok, message} (200), refusals in its words. A
 * change clears the allowlist and level caches at once, so it applies on the person's next request.
 */

const email = z.string().trim().toLowerCase().max(200);
/** null = Admin. */
const level = z.string().uuid().nullable();
const levelBody = z.object({
  id: z.string().uuid().nullable(),
  name: z.string().trim().min(1, "A level name is 1 to 30 characters").max(30, "A level name is 1 to 30 characters"),
  contact: z.boolean(),
  pages: z.partialRecord(z.enum(PAGE_KEYS), z.enum(["view", "edit"])),
});
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("user-add"), email: email.pipe(z.email("Type the email they sign in with (Google)")), level }),
  z.object({ action: z.literal("user-set"), email, level }),
  z.object({ action: z.literal("user-remove"), email }),
  z.object({ action: z.literal("levels-save"), levels: z.array(levelBody).min(1).max(30) }),
  z.object({ action: z.literal("level-delete"), levelId: z.string().uuid() }),
]);

export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized", message: "Unauthorized" }, { status: 401 });
  if (!session.authorized) {
    const message = "Only admins can change access";
    return NextResponse.json({ ok: false, error: message, message }, { status: 403 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Invalid input";
    return NextResponse.json({ ok: false, error: message, message }, { status: 400 });
  }
  const body = parsed.data;
  const actor = session.email.toLowerCase();

  const [fn, args]: [string, Record<string, unknown>] = (() => {
    switch (body.action) {
      case "user-add":
        return ["access_user_add", { p_actor: actor, p_email: body.email, p_level: body.level }];
      case "user-set":
        return ["access_user_set", { p_actor: actor, p_email: body.email, p_level: body.level }];
      case "user-remove":
        return ["access_user_remove", { p_actor: actor, p_email: body.email }];
      case "levels-save":
        return ["access_levels_save", { p_actor: actor, p_levels: body.levels }];
      case "level-delete":
        return ["access_level_delete", { p_actor: actor, p_level: body.levelId }];
    }
  })();

  const { data, error } = await createServiceClient().rpc(fn, args);
  if (error) {
    console.error(`${fn} failed`, error);
    return NextResponse.json({ ok: false, error: "Server error: try again", message: "Server error: try again" }, { status: 500 });
  }
  const result = data as { ok: boolean; message: string };
  if (result.ok) {
    revalidateTag(ALLOWLIST_TAG, { expire: 0 });
    revalidateTag(LEVELS_TAG, { expire: 0 });
  }
  return NextResponse.json(result);
}
```

(Zod 4: if `email.pipe(z.email(…))` does not type-check, use `z.string().trim().toLowerCase().email("…").max(200)`, as the Volunteers route does.)

- [x] **Step 3: Check** — tsc; eslint on both files.

---

### Task 7: The Access tab (Users and Levels)

**Files:**
- Create: `assets/AccessTab.tsx` (server), `assets/UsersPanel.tsx` (client), `assets/LevelsGrid.tsx` (client)
- Modify: `assets/page.tsx`

Build each screen against its mockup board (`project/Main.dc.html`, `project/Levels.dc.html`; read them with `read_file`, read only) in the Dock system: `Card`, `Banner`, `Button`, `StatusPill`, `inputClass`, `InlineConfirm` (`src/components/InlineConfirm.tsx`: `confirmLabel`, `onConfirm`, `onCancel`, `busy`). Emails plain (not monospace). All words are the spec's (4.1, 4.2).

- [x] **Step 1: `assets/page.tsx`**
  - `await requireAdmin()` → `const { session, readOnly } = await requirePage("configuration");`.
  - `const ACCESS_TAB = { id: "access", label: "Access" } as const;`, its icon `lock` (or `users` if `lock` is not an `IconName`); `const tabs = session.authorized ? [...TABS, ACCESS_TAB] : TABS;` and the tab bar maps `tabs`. A non-admin with `?tab=access` gets Race Assets (choice in spec 2.1: the tab is hidden).
  - `searchParams` gains `view?: string`; the Access tab renders `<AccessTab view={view === "levels" ? "levels" : "users"} me={session.email.toLowerCase()} />`.
  - `PageHeader title={<ViewTitle title="Configuration" readOnly={readOnly} />}`; `readOnly` goes to each tab (Task 12 Step 1).

- [x] **Step 2: `AccessTab.tsx`** (server)

```tsx
import Link from "next/link";
import { loadAccess } from "@/lib/access-admin";
import UsersPanel from "./UsersPanel";
import LevelsGrid from "./LevelsGrid";

/** Configuration → Access (spec 2): the Users · N | Levels · N switch, then one view. Admins only (the page checks). */
export default async function AccessTab({ view, me }: { view: "users" | "levels"; me: string }) {
  const { users, levels } = await loadAccess();
  const seg = (on: boolean) => `inline-flex h-[30px] items-center gap-1.5 rounded-6 px-3 text-13 ${on ? "bg-white font-medium text-ink shadow-card" : "text-ink-tertiary hover:text-ink"}`;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Access" className="inline-flex gap-0.5 rounded-8 bg-surface-tertiary p-0.5">
          <Link href="/admin/assets?tab=access" aria-current={view === "users" ? "page" : undefined} className={seg(view === "users")}>
            Users <Count n={users.length} />
          </Link>
          <Link href="/admin/assets?tab=access&view=levels" aria-current={view === "levels" ? "page" : undefined} className={seg(view === "levels")}>
            Levels <Count n={levels.length + 1} />
          </Link>
        </div>
        <span className="text-12 text-ink-tertiary">
          Only admins see this tab. Volunteers with a PIN are on{" "}
          <Link href="/admin/assets?tab=volunteers" className="text-link">Volunteers</Link>.
        </span>
      </div>
      {view === "levels" ? (
        <LevelsGrid key={JSON.stringify(levels)} levels={levels} />
      ) : (
        <UsersPanel users={users} levels={levels} me={me} />
      )}
    </div>
  );
}
```

(`Count` = the grey 11 px badge used on Expo's tabs. Levels' count includes Admin, as the mockup's "4".) The `key` resets the grid's draft after a save's `router.refresh()`.

- [x] **Step 3: `UsersPanel.tsx`** (client; spec 4.1, choice Q)
  - Shared post helper (also used by `LevelsGrid`; put it in `assets/access-client.ts`):

```ts
export async function postAccess(body: Record<string, unknown>): Promise<{ ok: boolean; message: string }> {
  const res = await fetch("/api/admin/access", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
  return { ok: res.ok && json.ok === true, message: json.message ?? json.error ?? "Server error: try again" };
}
```

  - State: `email`, `levelChoice` (`"admin"` or a level id; default the level named Viewer, else the first), `banner: { ok: boolean; text: string } | null`, `confirming: string | null`, `busy: boolean`. After an `ok` answer: banner (info), clear the form, `router.refresh()`; a refusal: banner (danger) with the message.
  - Intro paragraph, then the two-column grid (`lg:grid-cols-12`: Users `lg:col-span-8`, Levels `lg:col-span-4`; stacked below `lg`).
  - Add form: "Email they sign in with (Google)" (type email, placeholder `name@company.com`), **Level** select (Admin, then levels by name), **Add user** (dark) → `postAccess({ action: "user-add", email, level: levelChoice === "admin" ? null : levelChoice })`.
  - Table (scrolls inside its card, `min-w-[720px]`): **Email** (+ "You" badge when `email === me`); **Level**: a select (`aria-label="Level for {email}"`) that posts `user-set` on change, or, on your own row and on the last admin (admins count 1), a `StatusPill tone="info"` with "Your own level" / "The last admin" under it; **Added by** (`addedBy ?? "Set up in SQL"`, the date `en-GB` `d MMM` in India under it); **Last change** (`{from} → {to} · {d MMM HH:mm} · {actor === me ? "you" : actor.split("@")[0]}`, else "—"); **Remove** (`.red` look from the mockup: `border-[#fecdca] bg-[#fef3f2] text-[#b42318]`, or Dock's danger button if there is one) → the row turns `bg-tint-red`, and the cell shows "Remove access? Applies on their next click." with `InlineConfirm` (Remove / Cancel) → `user-remove`. Not on your own row or the last admin.
  - Footer: "{N} admin(s). Nobody can change or remove themselves, and the last admin can't be changed or removed."
  - Right card **Levels**: "Edit page grid" link (`?tab=access&view=levels`); Admin first ("Edit: every page, and this Access tab" / "Contact details: always on" / "Locked: can't be changed"), then each level: name, "N user(s)", the three `levelSummary` lines.

- [x] **Step 4: `LevelsGrid.tsx`** (client; spec 4.2, choice P)
  - Draft: `type Col = { key: string; id: string | null; name: string; contact: boolean; pages: Partial<Record<PageKey, LevelMode>>; users: number }`, from props (`key = id`), new columns `key = "new-" + n`.
  - `changes(col)`: new = 1; else name differs + contact differs (with the Registrations-Edit forcing applied) + pages whose mode differs from the saved one. `dirty(col, page)` marks a cell yellow (`bg-tint-orange`).
  - Header: "What each level can open", "Admin is fixed: Edit everywhere, contact details on. Changes wait for Save.", **Add level** → inline form: Name, Start from (Viewer's pages / Support's pages / No access anywhere: from the saved levels named so, else empty), **Add**, **Cancel**. A name check on the client (1–30, not Admin, not taken in the draft) shows the SQL's words; the server checks again.
  - Table: rows = `PAGE_KEYS` (label + `covers` in grey); column **Admin**: locked "Edit" in every row, "Always on" for contact; one column per level: header = name, "N users", **Rename** (inline input, Enter or a Done button), **Delete** (saved level with `users === 0` and no unsaved change: inline confirm → `level-delete`, banner, `router.refresh()`; with users: grey "Delete: move its users first"; unsaved new column: drops it).
  - A cell: three-way control, `role="radiogroup"`, buttons **No access · View · Edit** (Edit `bg-dark text-white`, View white with a border, No access `bg-surface-tertiary`), `aria-checked`.
  - Last row **Runner contact details**: a switch per level; when Registrations is Edit, on and locked with "On: needed for Edit on Registrations".
  - Footer bar (sticky at the bottom of the card when anything is unsaved): "{N} unsaved change(s), marked in yellow." **Discard** (reset to props), **Save changes** (dark) → `postAccess({ action: "levels-save", levels: changed.map(({ id, name, contact, pages }) => ({ id, name, contact, pages })) })`; banner = the answer's message; `router.refresh()` on ok.
  - Under the card: "Pages without a sidebar item follow their parent. The Access tab inside Configuration is admins only, whatever the Configuration row says. Edit on Registrations needs contact details, so it turns them on."
  - Phone: the table scrolls sideways inside its card; the first column sticks (`sticky left-0 bg-white`).

- [x] **Step 5: Check** — tsc; eslint on the 5 files.

---

### Task 8: Volunteers keep away from dashboard users

**Files:**
- Modify: `src/app/api/admin/volunteers/route.ts`, `assets/page.tsx` (`VolunteersTab`), `assets/VolunteersCard.tsx`

- [x] **Step 1: The Volunteers API**
  - Gate: `const gate = await requireApiPage("configuration", "edit"); if (gate.refusal) return gate.refusal;` in place of `getAdminSession` / `authorized` (open question 5). Keep `fail()` for the rest.
  - `existing?.role === "admin"` (both places) → `existing && !isVolunteer(existing.role as AdminRole)`, message `"That email is a dashboard user: change it on Configuration → Access"` (409).
  - Both deletes: `.neq("role", "admin")` → `.in("role", VOLUNTEER_ROLES)`.
  - `revalidateTag("admin-allowlist", …)` → `revalidateTag(ALLOWLIST_TAG, { expire: 0 })`.
  - Header comment: "Configuration Edit (admins, and staff whose level has Edit on Configuration). Dashboard users (admin, staff) are never created, changed or removed here: they are on Configuration → Access."

- [x] **Step 2: The card's line** (spec 8.3, choice T)
  - `VolunteersTab`: `adminCount={…}` → `userCount={rows.filter((r) => r.role === "admin" || r.role === "staff").length}` and `isAdmin={session.authorized}` (pass `session` into `VolunteersTab`).
  - `VolunteersCard` line 643: `{userCount} dashboard user{userCount === 1 ? "" : "s"} not shown: see {isAdmin ? <Link href="/admin/assets?tab=access" className="text-link">Access</Link> : "Access"}`.

- [x] **Step 3: Check** — tsc; eslint on the 3 files.

---

### Task 9: Single-page API routes

**Files:** the routes below. Each `getAdminSession()` + `if (!session?.authorized)` becomes:

```ts
const gate = await requireApiPage("<page>", "<mode>");
if (gate.refusal) return gate.refusal;
const session = gate.session; // where the handler uses it (actor emails)
```

| Route | Method | Page | Mode |
|---|---|---|---|
| `registrations/[id]/route.ts` | GET, PATCH, DELETE | registrations | edit (GET: choice C) |
| `registrations/[id]/mark-paid/route.ts` | GET, POST | registrations | edit (GET: choice C) |
| `registrations/bulk-import/route.ts` | POST | registrations | edit |
| `registrations/other/route.ts` | POST | registrations | edit |
| `resend-wa/route.ts` | POST | registrations | edit |
| `export/route.ts` | GET | registrations | view, then `if (!seesContact(gate.session)) return 403 CONTACT_REFUSED` |
| `categories/route.ts` | POST | configuration | edit (open question 3) |
| `assets/[id]/route.ts` | POST | configuration | edit |
| `settings/wa-groups/route.ts` | PATCH | configuration | edit |

- [x] **Step 1:** Convert the nine routes as in the table. Keep each route's own body checks unchanged.
- [x] **Step 2: `push/route.ts`** — after the session line: `if (session.role === "staff") return NextResponse.json({ ok: false, error: READ_REFUSED, message: READ_REFUSED }, { status: 403 });` (alerts stay with Admin; choice L).
- [x] **Step 3: `kit/handover-photo/route.ts`** (choice E):

```ts
  if (session.role === "staff") {
    const refusal = levelRefusal(session, needEdit("corporate"));
    if (refusal) return refusal;
  } else if (!session.authorized && session.role !== "handover") {
    … today's 403 …
  }
```

- [x] **Step 4: Check** — tsc; eslint on the 11 files; `grep -rn "authorized" src/app/api` → only `access/route.ts`, `kit/route.ts` (Task 10) and comments.

---

### Task 10: `ACTION_PAGE` tables in the kit routes

**Files:**
- Modify: `src/app/api/admin/kit/route.ts`, `kit/corporate/route.ts`, `kit/expo/route.ts`, `kit/inventory/route.ts`

The pattern, in each route after parsing:

```ts
  const refusal = levelRefusal(session, ACTION_PAGE[body.action]);
  if (refusal) return refusal;
  if (session.role !== "staff" && !allowed(session.role, body.action /*, superUser */)) {
    return NextResponse.json({ error: "Not allowed for your role" }, { status: 403 });
  }
```

`ACTION_PAGE` is a `Record<Action, ActionRule>`: a new action that is not classified does not build. Import `needView`, `needEdit`, `type ActionRule` from `@/lib/access`, and `levelRefusal`, `asAdmin` from `@/lib/admin-auth`.

- [x] **Step 1: Re-check choice F** — `grep -rn '"<action>"' "src/app/(app)/admin"` for every action set to `null` below that is not a picker / restock / print-station action; it must have no hit. A hit means a dashboard screen sends it: classify it by that screen's page instead, and note it in Progress.

- [x] **Step 2: `kit/route.ts`**

```ts
/** What each action needs from a staff level (0058; docs/access-management-plan.md Task 10). */
const ACTION_PAGE: Record<Body["action"], ActionRule> = {
  "set-channel": needEdit("corporate"),
  "handover-orders": needView("corporate"),
  "handover-order": needView("corporate"),
  handover: needEdit("corporate"),
  short: needEdit("corporate"),
  "handover-send-code": needEdit("corporate"),
  "handover-verify-code": needEdit("corporate"),
  "handover-admin-code": needEdit("corporate"),
  "receiver-add": needEdit("corporate"),
  "receiver-remove": needEdit("corporate"),
  "override-code": needEdit("corporate"),
  "handover-photo-url": needView("corporate"),
  // No dashboard screen sends these (choice F).
  "desk-search": null,
  "swap-size": null,
};
```

(`type Body = z.infer<typeof bodySchema>;` added.) The allowed line becomes `const allowed = session.role === "staff" || session.authorized || (session.role === "handover" && HANDOVER_ACTIONS.has(body.action));` after the `levelRefusal` check.

- [x] **Step 3: `kit/corporate/route.ts`**

```ts
const ACTION_PAGE: Record<Action, ActionRule> = {
  orders: needView("corporate"),
  // The Floor board's Corporate board polls it (choice D).
  "corp-board": needView("floor"),
  preview: needView("corporate"),
  create: needEdit("corporate"),
  short: needEdit("corporate"),
  topup: needEdit("corporate"),
  "pack-first": needEdit("corporate"),
  "short-close": needEdit("corporate"),
  // Packing: pickers (and admins) only.
  task: null, "box-new": null, "box-label": null, whole: null, source: null, add: null, shirt: null, bib: null,
  undo: null, close: null, check: null, reopen: null, reprint: null, zone: null, "zone-full": null, drop: null,
};
```

`reprint`'s `session.role !== "admin"` → `!asAdmin(session)` (unreachable for staff today, kept consistent).

- [x] **Step 4: `kit/expo/route.ts`** (choices B, F, G, H)

```ts
const ACTION_PAGE: Record<Body["action"], ActionRule> = {
  // The Desk station (Edit on Expo; its reads too: desk-lookup answers runner names, choice B).
  "desk-board": needEdit("expo"),
  "desk-lookup": needEdit("expo"),
  "create-order": needEdit("expo"),
  "order-preview": needEdit("expo"),
  fulfil: needEdit("expo"),
  "cancel-order": needEdit("expo"),
  "tv-board": needView("expo"),
  // The Floor board.
  "floor-board": needView("floor"),
  "release-task": needEdit("floor"),
  "alert-seen": needEdit("floor"),
  "alert-release": needEdit("floor"),
  "alert-settings": needEdit("floor"),
  "bin-refilled": needEdit("floor"),
  // The Support desk.
  "support-search": needView("support"),
  "support-runner": needView("support"),
  "support-remarks": needView("support"),
  "support-stock": needView("support"),
  "special-list": needView("support"),
  "support-kit": needEdit("support"),
  "support-remark-close": needEdit("support"),
  "support-cancel-order": needEdit("support"),
  "support-resend-qr": needEdit("support"),
  "support-print-qr": needEdit("support"),
  "special-take": needEdit("support"),
  "special-release": needEdit("support"),
  "special-done": needEdit("support"),
  "order-edit": needEdit("support"),
  // Corporate's order panel.
  "corp-heroes": needEdit("corporate"),
  // Inventory → Desks.
  "stock-settings": needEdit("inventory"),
  "hero-stack": needEdit("inventory"),
  "stock-set": needEdit("inventory"),
  "setup-desks": needEdit("inventory"),
  "create-cartons": null, // cartons are retired (choice F)
  // Pickers and restock: volunteers (and admins) only.
  "picker-state": null, "set-active": null, accept: null, decline: null, "pick-bin": null, "pick-item": null,
  "put-away": null, "task-scan": null, "bin-empty": null,
  "restock-board": null, refill: null, "refill-box": null, "refill-sources": null, "refill-box-info": null, "refill-undo": null,
};
```

In the handler (choice G): `const admin = asAdmin(session);` then
- `searchSupport(body.eventId, body.term, role === "admin")` → `seesContact(session)`; same for `loadSupportRunner` (and every other `isAdmin`-style mobile flag in the support cases: `grep -n 'role === "admin"' src/app/api/admin/kit/expo/route.ts`);
- `p_is_admin: role === "admin"` (special-release, special-done, order-edit) → `p_is_admin: admin`;
- `alertRefusal(body.alertId, role, myDesk)` → `alertRefusal(body.alertId, admin ? "admin" : role, myDesk)`.
The header comment gains a line: "0058: staff by their level's page (ACTION_PAGE); inside a case they act as admins, and see mobiles by contact details."

- [x] **Step 5: `kit/inventory/route.ts`**

```ts
const ACTION_PAGE: Record<Action, ActionRule> = {
  "inbound-board": needView("inventory"),
  "stock-lookup": needView("inventory"),
  "kit-build": needView("inventory"),
  "print-stations": needView("inventory"),
  "print-status": needView("inventory"),
  "item-save": needEdit("inventory"),
  "tshirt-learn": needEdit("inventory"),
  "hero-learn": needEdit("inventory"),
  "locations-add": needEdit("inventory"),
  "zones-add": needEdit("inventory"),
  "folder-size": needEdit("inventory"),
  "stock-retail": needEdit("inventory"),
  "retail-spare": needEdit("inventory"),
  "inbound-list": needEdit("inventory"), // its dry run is the first step of a write
  "stock-place": needEdit("inventory"),
  "stock-correct": needEdit("inventory"),
  "kit-build-start": needEdit("inventory"),
  "kit-build-source": needEdit("inventory"),
  "kit-build-add": needEdit("inventory"),
  "kit-build-undo": needEdit("inventory"),
  "kit-build-finish": needEdit("inventory"),
  "kit-build-cancel": needEdit("inventory"),
  "print-send": needEdit("inventory"),
  // No dashboard screen sends these (choice F); the print station is the print role's.
  "inv-setup": null,
  "retail-board": null,
  "stock-create": null,
  "stock-expo": null,
  "print-take": null,
  "print-done": null,
};
```

`p_is_admin: session.role === "admin"` → `p_is_admin: asAdmin(session)`.

- [x] **Step 6: Check** — tsc (every `Record` complete); eslint on the 4 routes; `grep -rn 'role === "admin"\|role !== "admin"' src/app/api` → each hit reviewed (choice G) and listed in Progress.

---

### Task 11: Runner contact details (Registrations, Deleted, Collections, Dashboard, export)

**Files:**
- Modify: `src/lib/registration-search.ts`, `src/lib/admin-data.ts`, `registrations/page.tsx`, `registrations/deleted/page.tsx`, `collections/page.tsx`, `collections/PaymentsTable.tsx`, `page.tsx` (Dashboard)

- [x] **Step 1: Search** (`registration-search.ts`, choice J)

```ts
/** Search fields that are runner contact details (0058): gone when the level's contact details are off. */
export const CONTACT_FIELDS: ReadonlySet<SearchField> = new Set<SearchField>(["name", "phone", "email", "poc", "dob", "kyc"]);
const CONTACT_COLUMNS = new Set(["full_name", "email", "poc_name", "aadhar_number", "pan_number", "bank_name_location", "bank_account_number", "bank_ifsc"]);

/** The field menu for a level. */
export const searchFieldsFor = (contact: boolean) =>
  Object.entries(SEARCH_FIELDS).filter(([k]) => contact || !CONTACT_FIELDS.has(k as SearchField)) as [SearchField, string][];

export function parseSearchField(value: string | null | undefined, contact = true): SearchField {
  const field = value && value in SEARCH_FIELDS ? (value as SearchField) : "all";
  return !contact && CONTACT_FIELDS.has(field) ? "all" : field;
}
```

`buildRegistrationSearchFilter(supabase, eventId, rawTerm, field = "all", contact = true)`: first line `if (!contact && CONTACT_FIELDS.has(field)) field = "all";`; text columns `.filter((c) => contact || !CONTACT_COLUMNS.has(c))`; the phone digits block and the kyc digits block only `if (contact && …)`; date of birth only `if (contact && …)`; the booking lookup's organiser columns only when `contact`; the adjustments lookup drops `poc_name` from the All-fields columns when `!contact`.

- [x] **Step 2: Rows** (`admin-data.ts`, choice K)

```ts
/** Contact details off (0058): the runner's name, email, phone and POC never leave the server. */
export function redactContact(r: RegistrationRow): RegistrationRow {
  return {
    ...r,
    full_name: "",
    email: null,
    phone: null,
    poc_name: null,
    registration_groups: r.registration_groups ? { ...r.registration_groups, organizer_email: "" } : null,
    adjustments: r.adjustments.map((a) => ({ ...a, poc_name: null })),
  };
}
```

`listRegistrations` gains `contact?: boolean` (default `true`): passes it to `buildRegistrationSearchFilter` and returns `contact ? rows : rows.map(redactContact)`.

- [x] **Step 3: Registrations page** (spec 3.4, 4.3, 7)
  - `await requireAdmin()` → `const { session, readOnly, contact } = await requirePage("registrations");`; `parseSearchField(rawField, contact)`; `listRegistrations({ …, contact })`.
  - Title: `<ViewTitle title={`Registrations (${count})`} readOnly={readOnly} />`.
  - Actions: `OtherRegistrationButton`, `BulkUploadButton` only when `!readOnly`; **Export CSV** only when `contact`; **Deleted** stays.
  - Contact off: a `Banner tone="info"` above the filters: "View only. Your level, {levelName(session)}, can read this page but not change it. Runner names, emails and phone numbers are hidden, search skips them and there is no export. Ask an admin if you need them." (contact off means View: Edit forces contact on.)
  - Search: placeholder without "name, phone, … Aadhar … DOB" when `!contact` ("Search: BIB, reg./group ID, category, city, UTR…"); the field select maps `searchFieldsFor(contact)`.
  - Table: the **Name** and **Contact** columns only when `contact`; the POC pill and the `×N` group link live in the Name cell (the `×N` link moves into the Group ID cell when the Name column is gone); `AdjustmentFlag` drops the `POC:` line when `!contact`; the payment-actions and Edit columns (`th` and `td`) only when `!readOnly`; `colSpan` = `7 + (contact ? 2 : 0) + (readOnly ? 0 : 2)`. Drop the `font-mono` on the registration code (line 265).

- [x] **Step 4: Deleted** — `requirePage("registrations")`; title with `ViewTitle`; with `!contact` the select leaves out `full_name, phone, poc_name` (two select strings) and the table drops Name, Phone, POC (make the three fields optional in `DeletedRow`).

- [x] **Step 5: Collections** — `requirePage("registrations")`; title with `ViewTitle`; with `!contact` the rows passed to `PaymentsTable` have `fullName: ""` and `poc: null`, `PaymentsTable` gets `contact={false}` and drops the Name and POC columns, the **By POC** breakdown card and the Razorpay-tagged note are not rendered (choice I). The By admin card stays (admin emails are not runner data).

- [x] **Step 6: Dashboard** — `requirePage("dashboard", { landing: true })`; `PocPanel` only when `contact` (`hasPoc && contact` also drives the grid columns); the "Collected directly" card links to Collections only when the level can open Registrations (else a plain `KpiCard`); `RaceCategoriesCard readOnly={!canEdit(session, "configuration")} configHref={canOpen(session, "configuration") ? "/admin/assets?tab=race-categories" : undefined}` (open question 3); title with `ViewTitle` when `readOnly`.

- [x] **Step 7: Check** — tsc; eslint on the 7 files.

---

### Task 12: View mode: Dashboard's card, Configuration

**Files:**
- Modify: `RaceCategoriesCard.tsx`, `assets/page.tsx`, `assets/UploadAssetCard.tsx`, `assets/WhatsAppGroupsCard.tsx`, `assets/VolunteersCard.tsx`, `assets/volunteer-app/page.tsx`

- [x] **Step 1:** `RaceCategoriesCard` gains `readOnly?: boolean`: each switch becomes `StatusPill` "Open" (`active`) / "Closed" (`pending`), no `save`. `assets/page.tsx` passes `readOnly` to `RaceAssetsTab` → `UploadAssetCard readOnly` (the asset's name, size, its public link; no file input, no Upload / Replace), `RaceCategoriesTab` → the card, `WaGroupTab` → `WhatsAppGroupsCard readOnly` (each saved value as text, no inputs, no Save), `VolunteersTab` → `VolunteersCard readOnly` (no "+ Add a volunteer", no row actions: edit, role/desk/items selects, Super user switch, Reset PIN, Remove; the list, PIN-pending hint, alert devices and the app QR link stay).
- [x] **Step 2:** `assets/volunteer-app/page.tsx`: `requireAdmin()` → `requirePage("configuration")`.
- [x] **Step 3: Check** — tsc; eslint on the 6 files.

---

### Task 13: View mode: Inventory, Corporate, Expo, Support desk, Floor board, Labels

**Files:** listed per step. In every client component the prop is `readOnly?: boolean` (default `false`, so `/v` and today's callers are unchanged), and at `readOnly` each write control is **not rendered**.

- [x] **Step 1: Inventory** (choice U)
  - `inventory/page.tsx`: `requirePage("inventory")`; `ViewTitle`; `InventoryPrintPicker` only when `!readOnly`; `readOnly` into each tab.
  - `OverviewTab`: the Retail spare form (`retail-spare`). `DesksTab`: stock settings, SUPERHERO stack, count set, Set up desks (and any print button). `StorageTab`: Add locations, Add zones, BIB folder size, and the print buttons. `ItemsTab`: item Save, Learn T-shirt / SUPERHERO code, print buttons. `print.tsx`: the provider takes `readOnly` and its print buttons render nothing at View (one switch for every tab's print buttons).
  - `InboundTab` → `InboundStation readOnly`: `STEPS` at View = the read steps only (Look up; the board above the steps stays); no Make, Place, Correct, Make kits, Packing list, print.
- [x] **Step 2: Corporate** (choice M)
  - `corporate/page.tsx`: `const { session, readOnly } = await requirePage("corporate");`; `ViewTitle`; **Open handover desk** only when `!readOnly`; **Corporate board** only when `canOpen(session, "floor")`; the subtitle's "Expo" link only when `canOpen(session, "expo")` (else the word).
  - `CompaniesTab` → `CompanyPanel readOnly`: no Make expo / Make corporate, Create order, Add receiver, Remove, Make code (override). `OrdersTab` → `OrderPanel readOnly`: no Pack first, SUPERHERO BIBs Save, Report short, Make top-up, Close short. `HandoversTab` / `HandoverPanel`: unchanged (reads only; the photo is a View read).
  - `kit/handover/page.tsx`: `requirePage("corporate", { need: "edit" })` (choice B).
- [x] **Step 3: Expo** (choice M)
  - `expo/page.tsx`: `const tab = parseTab(params.tab);` first; `const session = await requireDashboard();` if `tab !== "support" && !canOpen(session, "expo") && canOpen(session, "support")` → `redirect(expoHref("support"))`; then `const { readOnly, contact } = await requirePage(tab === "support" ? "support" : "expo");`. `ViewTitle`. `ACTIONS` filtered: Open desk (`canEdit(session, "expo")`), Floor board (`canOpen(session, "floor")`), TV screen (`canOpen(session, "expo")`). `TabBar` shows Overview and Orders only with Expo open, Support only with the Support desk open.
  - `OrdersTab` → `expo/OrderPanel readOnly`: no Cancel order (and any other write in it).
  - `SupportTab` gets `readOnly`, `registrationsLink={canOpen(session, "registrations")}`; `SupportDesk` gains `readOnly?` and `registrationsLink?` (default `true`; keeps `isAdmin`, which on the admin page stays `true`: staff act as admin, choice G): `SupportRunnerCard` shows "Open in Registrations" only with `isAdmin && registrationsLink`, and at `readOnly` none of Hand over kit / Change kit save (`ChangeKit`), Close remark, Cancel order, Resend QR, Print QR; `RemarksList` no Close; `SpecialTasksPanel` (`kit/SpecialTasksPanel.tsx`) no Take / Release / Done / edit order. Mobiles: masked by the server (Task 10 Step 4).
  - `kit/desk/page.tsx`: `requirePage("expo", { need: "edit" })`. `kit/tv/page.tsx`: `requirePage("expo")`.
- [x] **Step 4: Floor board** — `kit/floor/page.tsx`: `requirePage("floor")`; `ViewTitle` (or the board shell's title); `FloorBoard readOnly`: no alert Release / Seen, Release task, Bin refilled; `CorpBoard readOnly`: no alert Release; its "Pack first order" and "Make top-up" links only when the level can open Corporate (`corporateLink` prop); `AlertSettings` not rendered at View.
- [x] **Step 5: Labels** — `labels/page.tsx`: `requirePage("labels")`; `ViewTitle` (View and Edit behave the same: no writes, spec 7).
- [x] **Step 6: No `requireAdmin` left on a page** — `grep -rn "requireAdmin" "src/app/(app)/admin"` → no hits (the Access tab is gated by `session.authorized` inside `assets/page.tsx`).
- [x] **Step 7: Check** — tsc; eslint on every file of this task.

---

### Task 14: Whole checks

- [x] **Step 1:** `npx tsc --noEmit` → no output.
- [x] **Step 2:** `npx eslint --max-warnings=0 $(git diff --name-only HEAD -- src) $(git ls-files --others --exclude-standard src)` (only files that exist) → silent.
- [x] **Step 3:** `npx next build --webpack` → succeeds; `/admin/no-access` and `/api/admin/access` in the route table as dynamic (ƒ).
- [x] **Step 4:** `git ls-files --eol` on every new and changed file → `w/lf` (`i/lf` once staged).
- [x] **Step 5:** Fail-closed sweep: `grep -rn "authorized\|role === \"admin\"\|role !== \"admin\"" src --include=*.ts --include=*.tsx` → each hit is either a full-admin check that should stay (Access, push, alerts, shell) or converted; list the kept ones in Progress.

---

### Task 15: Browser checks

`http://localhost:3000` (never 127.0.0.1). The production database.

**A. As an admin (read only; the user signs in).** Never press Add user, a Level select, Remove → Remove, Save changes, Delete → Delete, or any page's write.
1. Sidebar and every page as before 0058 (Dashboard, Registrations, Deleted, Collections, Inventory's 5 tabs, Corporate's 4 tabs, Expo's 3 tabs, Floor board both boards, Labels, Configuration's tabs): every button still there, no "View only" pill, the topbar shows no level pill, the alerts card and install prompt as before.
2. Configuration → **Access** (last tab): Users view: intro, add form (type an email, don't submit), the table (admins first, "You" on your row with "Your own level", Added by "Set up in SQL" for the existing admins, Last change "—"), the footer, the Levels card (Admin, Support, Viewer with the mockup's lines). **Levels** view: the grid (Admin locked, Support and Viewer as seeded), click cells and the switch to see yellow marks and "N unsaved changes", then **Discard**; Add level → Cancel; Rename → Cancel; Delete on Viewer → the inline confirm → Cancel. Phone width (390 px): both views scroll inside their cards.
3. Volunteers: "N dashboard users not shown: see Access" with the link.
4. `/admin/no-access?page=labels` as an admin → redirects to Labels. `/admin/denied` → `/admin`.
5. Network: `POST /api/admin/access` with a bad body from DevTools → 400 with the message (nothing written).
6. Console: no errors.

**B. As staff (needs a production write; only with the user's yes).** Write `docs/sql/access-check-staff.sql` for the user: one `access_user_add` call per check level, with the actor the user's admin email typed in by the user (not committed in the file: a placeholder `'<your admin email>'`), adding a second Google account the user owns as Viewer; and `docs/sql/access-check-cleanup.sql` (`access_user_remove` for it, then `delete from access_levels where name like 'Check %'` for any level made in the check). Or, simpler: the user adds the account from the Access tab, and removes it there after. Then, signed in as that account:
1. Viewer: the sidebar has the 8 pages and no Configuration; the topbar shows "Viewer"; each page has the **View only** pill and none of section 7's controls; Registrations shows the note banner, no Name / Contact columns, the search menu without the contact fields, no Export; Network: the page payload holds no runner name or phone (search for a known phone number in the RSC response); `/api/admin/export` → 403; `/admin/assets` → the No access screen with the page list; `/admin/kit/desk` → Expo; `/v` → `/admin`.
2. The admin switches the account to Support in the other window: the next click in the staff window shows the Support desk without the pill; a Support desk write button is there; Registrations still View.
3. A page left open: open Support desk as Support, have the admin switch the account to Viewer, then press a Support desk write (one that would be refused, e.g. Close remark on a test remark if one exists; otherwise a crafted `fetch` in DevTools with a nonsense id) → "Your level can't change this page any more. Reload to see what you can do now."
4. A level with no pages (Levels: a test level "Check none", all No access; the user's yes): the account gets the full-screen Access denied with the level text.
5. Cleanup: remove the account and the test level (Access tab or the cleanup file).

Any write beyond this list only with the user's yes.

---

### Task 16: Commit and push (after the user's yes, and after Task 2 Step 5)

- [x] **Step 1:** Show `git status` and the diff summary; confirm the user ran 0058 and its test on production (`TEST REPORT: 0 failed`); ask the user.
- [x] **Step 2:** `git fetch` and `git log HEAD..origin/main --oneline`; if main moved, `git pull --rebase` and run Task 14 Steps 1–3 again.
- [x] **Step 3:** Commit (only the files this plan touched; no `.env.local`, `.taste-skill/`, `shots/`, `.playwright-mcp/`, `AGENTS.md`, `CLAUDE.md`):

```bash
git add docs/access-management-design.md docs/access-management-plan.md \
  supabase/migrations/0058_access_levels.sql supabase/tests/0058_access_levels_test.sql \
  src/lib/access.ts src/lib/access-admin.ts src/lib/admin-auth.ts src/lib/registration-search.ts src/lib/admin-data.ts \
  "src/app/(app)/admin" "src/app/(app)/v/denied/page.tsx" src/app/api/admin src/app/api/v/battery/route.ts
git commit -m "Access levels (0058): Configuration → Access (Users, Levels); every page and admin API checks the level (No access / View / Edit); contact details switch hides runner names, phones and POCs server-side

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

- [x] **Step 4:** Check the Vercel deploy; on the live site as an admin, Configuration → Access opens (read only).

---

## Spec coverage

| Spec | Task |
|---|---|
| 1 why; 2 the Access tab, admins only, two views | 7 |
| 3.1 pages and what they cover | 3 (`PAGES`), 13 (stations, choice B) |
| 3.2 modes | 4 (`requirePage`), 9, 10, 11–13 |
| 3.3 levels: Admin fixed, Support and Viewer seeded, add / rename / delete, Save | 2, 7 (choice P) |
| 3.4 contact details | 3, 10 (mobiles), 11 (choices I, J, K) |
| 3.5 users: one level, not a volunteer, admins only, self and last admin in SQL | 2, 6, 8 (choice R) |
| 4.1 Users | 6, 7 (choice Q) |
| 4.2 Levels | 7 (choices P, S) |
| 4.3 a page at View: pill, no write controls, level pill in the topbar, Registrations note | 5 (choice L), 11, 12, 13 |
| 4.4 sidebar, landing, No access, no pages, a page left open | 4, 5 (choice V), 10 (refusal text) |
| 5 migration 0058: tables, `staff`, log, seeds, functions, lock | 1, 2 |
| 6.1 session, helpers, v3 cache key, the level tag | 3, 4 (choice N) |
| 6.2 `requirePage`, `requireAdmin`, layout, `/v`, event switch | 4, 5 (choice W) |
| 6.3 APIs: `ACTION_PAGE` records, refusal texts | 9, 10 (choices B–H) |
| 7 page by page at View | 11, 12, 13 (choices T, U, M) |
| 8 how it reaches admins: 0058 first; admins stay; the Volunteers line | 2 Step 5, 8, 16 (choice X) |
| 9, 10 confirmed answers 1–8 | 3–13 (1: A in spec, `staff`; 2: 11; 3: 9, 11, 12; 4: 13 Step 3; 5: 8; 6: 6; 7: 2 (no rename); 8: 5) |
| 11 what stays: admins unchanged, volunteers, no `window.confirm`, codes not monospace | throughout; 15 A |
| 12 code shape | file map |
| 13 checks | 1, 2, 14, 15 |

## Progress

| Date | Done |
|---|---|
| 11 Dec | Plan written (design approved 11 Dec, all recommended) |
| 11 Dec | Plan APPROVED as written (choices A–X) |
| 11 Dec | Tasks 1–2 Steps 1–4: the 0058 test fails before 0058 (relation access_level_pages missing); with 0058 `TEST REPORT: 0 failed` (59 checks) on PGlite; 0058 applied twice: still 0 failed, Support and Viewer once each with 8 pages; frozen 0030–0057 the same before and after (55 FAIL lines; 0053 cannot run, as since 0055). Test fixed: the on-delete-restrict check catches `restrict_violation` (23001, Postgres 15 on) as well as `foreign_key_violation`; the plan's copy updated. Step 5 (production) waits for the user |
| 11 Dec | Task 3: `src/lib/access.ts` as in the plan; tsc and eslint clean; levelSummary checked against choice S (Support: "Edit: Support desk", "View: the 7 other pages", "No access: Configuration · contact details off") |
| 11 Dec | Task 4: `admin-auth.ts` as in the plan (roles + `staff`, `level` on the session, allowlist cache v3 with the 42703 fallback through a small `readRow`, level cache, `requireDashboard`, `requirePage`, `levelRefusal`, `asAdmin`, `requireApiPage`, staff out of `/v`); `requireVolunteerApp` returns `role: "admin" \| VolunteerRole` (it redirects staff), which fixed the one tsc error (`v/page.tsx`); tsc and eslint clean |
| 11 Dec | Task 2 Step 5: the user applied 0058 to production and ran its test: `TEST REPORT: 0 failed` |
| 11 Dec | Task 5: layout (staff in, `openPages`, no page → denied), `AdminShell` (key `support`, sidebar filtered by `pages`, Install + alerts for admins only, level pill by the email and in the menu), `view-only.tsx`, `no-access/page.tsx` (spacing, red lock, bold level name, divider and " · " links from the `NoAccess.dc.html` board), `/admin/denied` (staff with no page get the level text), `/v/denied` and `/api/v/battery` refuse staff, the event switch takes staff; tsc and eslint clean. `actions.ts` and `admin/denied/page.tsx` were CRLF in the working tree: written back LF. Until Tasks 7 and 11–13 move the pages to `requirePage`, a staff user would loop on `requireAdmin` pages (no staff on production; one commit at the end) |
| 11 Dec | Task 6: `src/lib/access-admin.ts` (`loadAccess`; a failed log read is logged, not thrown) and `POST /api/admin/access` as in the plan, `z.uuid()` for Zod 4; tsc and eslint clean |
| 11 Dec | Task 7: the Access tab. `assets/page.tsx` (`requirePage("configuration")`, `ViewTitle`, Access tab with icon `lock` for admins only, `view` param), `AccessTab.tsx`, `UsersPanel.tsx`, `LevelsGrid.tsx`, `access-client.ts` (`postAccess`, which also answers "No connection: try again" when the fetch throws, and `shortWhen`, the `d MMM` / `d MMM HH:mm` India dates) against the Main and Levels boards. Changes from the plan's text: no `key` on `LevelsGrid` (a remount after `router.refresh()` would drop the "Saved N changes…" banner, spec 4.2.4): the grid starts its draft again from new props itself; the Admin column header reads "N users · locked" (a new `admins` prop, as the mockup); changed cells are the mockup's yellow `#FFFAEB`, not `bg-tint-orange` (peach); a saved, empty level shows "Delete: save or discard your changes first" while anything is unsaved; `inputClass` sizes are overridden with `!`, as elsewhere in the repo. `page.tsx` was CRLF in the working tree: written back LF. tsc and eslint clean on the 5 files; browser checks wait for Task 15 |
| 11 Dec | Task 8: the Volunteers API gates on `requireApiPage("configuration", "edit")` (its 403 carries `error`, which the card shows); a dashboard user (admin or staff) at `existing` or `replaces` gets 409 "That email is a dashboard user: change it on Configuration → Access"; both deletes `.in("role", [...VOLUNTEER_ROLES])`; the three `revalidateTag` calls use `ALLOWLIST_TAG`; header comment rewritten. `VolunteersTab` gets `isAdmin` (not the whole session) and passes `userCount` (admin + staff) and `isAdmin`; the card's pill reads "N dashboard users not shown: see Access" (a link for admins). `route.ts` and `VolunteersCard.tsx` were CRLF in the working tree: written back LF. tsc and eslint clean on the 3 files |
| 11 Dec | Task 9: the nine single-page routes gate on `requireApiPage` as in the table (14 handlers; `const session = gate.session` only where the handler uses it: registrations PATCH and DELETE, mark-paid POST, other, categories); `export` refuses without contact details (403 `CONTACT_REFUSED`); `push` refuses staff (403 `READ_REFUSED`, header comment updated); `kit/handover-photo` checks staff by `needEdit("corporate")`, everyone else as before. The CRLF working-tree copies (`registrations/[id]`, `bulk-import`, `other`, `export`, `handover-photo`) written back LF. tsc and eslint clean on the 11 files; `grep authorized src/app/api` → `access/route.ts`, `kit/route.ts` (Task 10) and `kit/handover-photo` (its non-staff branch, Step 3's code) |
| 11 Dec | Task 10: Step 1: no dashboard screen outside the picker, restock and print stations sends `desk-search`, `swap-size`, `inv-setup`, `retail-board`, `stock-create`, `stock-expo`, `create-cartons` or any picker / restock / print / packing action (screens post `action: "…"`; checked by that pattern), so choice F stands unchanged. `ACTION_PAGE` tables in the four kit routes as written; staff skip `allowed()` after `levelRefusal`, everyone else as before. Choice G in `expo`: `admin = asAdmin(session)` for the three `p_is_admin` and `alertRefusal(…, admin ? "admin" : role, …)` (its local renamed `alertRefused`, the outer `refusal` being the gate's); support search and runner take `seesContact(session)` (in `support.ts` the flag only unmasks the phone, so admins and super users are unchanged); `corporate` reprint `!asAdmin(session)`; `inventory` kit-build-cancel `p_is_admin: asAdmin(session)`. `grep role === "admin" src/app/api` → only the three `allowed()` functions (staff never reach them). `kit/route.ts`, `corporate` and `expo` were CRLF in the working tree: written back LF. tsc (every `Record` complete) and eslint clean on the 4 routes |
| 11 Dec | Task 11: search (`CONTACT_FIELDS`, `searchFieldsFor`, `parseSearchField(v, contact)`, `buildRegistrationSearchFilter(…, contact)` as in Step 1), `redactContact` + `listRegistrations({ contact })`, and the four pages as in Steps 3–6. Notes: `AdjustmentFlag` needed no change (redaction nulls each adjustment's `poc_name`, so the `POC:` line drops out); the `×N` group link is a small `GroupSize` component, in the Name cell or, without it, beside the Group ID; table min-width 860 without the two contact columns; Deleted keeps no separate Name/Phone/POC columns (they were inside the Registration and Paid through cells): with contact off the select leaves them out and the Registration cell shows the codes only; its select string is typed `string` (two literals made tsc's union too complex, TS2590), rows cast through `unknown`; Collections skips `getPocTotals` when contact is off, blanks `fullName`/`poc` on the page's rows, and its Dashboard crumb is a link only when the level can open the Dashboard; `PaymentsTable` drops the Name and POC columns (min-width 840); Dashboard: the Collected directly card is a plain `KpiCard` (no chevron, no 'see breakup') without Registrations; `RaceCategoriesCard` gets `configHref` by level now and its `readOnly` in Task 12 Step 1 (the prop doesn't exist yet; its API already refuses staff without Configuration Edit). `font-mono` dropped on the rewritten lines (Reg. ID, Deleted's code line, the payment reference). All seven files were CRLF in the working tree except `registration-search.ts`: written back LF. tsc and eslint clean on the 7 files |
| 11 Dec | Task 12: `readOnly` (default false) on `RaceCategoriesCard`, `UploadAssetCard`, `WhatsAppGroupsCard`, `VolunteersCard`; `assets/page.tsx` passes it to each tab; the volunteer-app sheet uses `requirePage("configuration")`; the Dashboard (deferred from Task 11) passes `readOnly={!canEdit(session, "configuration")}` to the card. Notes: the card already showed each state as a pill (Open / Not available / Not on the form), so at View it keeps those words and only drops the Action column and its confirm (not the plan's "Open / Closed"); WhatsApp at View shows each saved link as text ("Not set" when empty) and the live 6K group, no Save; Volunteers at View drops the Actions column on both lists, Add a volunteer and its hint, the row editor (a stale `?add` tab reads as the list), and the old-sign-ins note reads "Added before user IDs: they need re-adding with a user ID."; Copy link and Print stay. `UploadAssetCard` and `WhatsAppGroupsCard` were CRLF in the working tree: written back LF. tsc and eslint clean on the 7 files (the 6 + Dashboard `page.tsx`) |
| 11 Dec | Task 13: View mode on the six pages as in Steps 1–5; every prop `readOnly?` (default false), write controls not rendered. Inventory: one switch in the print context hides every print button and Storage's Add; Retail spare, desk and box settings, Recount, item Edit and Learn code hidden; Inbound at View has Look up and Stock only (Look up without count, move, reprint or the opened note). Corporate: `requirePage("corporate")`, `ViewTitle`; Open handover desk at Edit only, Corporate board by `canOpen(floor)` (also the Overview card's board link, not in the plan), the Expo word a link by `canOpen(expo)`; `CompanyPanel` without Make expo/corporate, Create order, Add/Remove receiver, Override code; `OrderPanel` without Pack first (a marked order shows its pill), the SUPERHERO BIBs form, Make top-up / Close (an open short shows an Open pill), Report short; handover desk `requirePage("corporate", { need: "edit" })`. Expo: tab parsed first, a Support-only level redirected to Support, then `requirePage(support or expo)`; header buttons filtered (Open desk by `canEdit(expo)`, Floor board by `canOpen(floor)`, TV by `canOpen(expo)`); tabs filtered by level; the order panel without Cancel order (and its Open on floor board link by `canOpen(floor)`); `SupportDesk` → search, remarks and the runner card take `readOnly` and `registrationsLink`, the card's five actions off at View; `SpecialTasksPanel` without its button row and confirm. Desk `requirePage("expo", { need: "edit" })`, TV `requirePage("expo")`. Floor board: `requirePage("floor")`; `BoardShell` shows the View pill; `FloorBoard` without AlertSettings, Seen, Release (alerts, pickers, the clickable task pills), Refilled, Cancel, and its TV link by `canOpen(expo)`; `AlertCards` gets `readOnly` (Not seen pill instead of Seen; no Release) for `CorpBoard`, whose Pack first order and Make top-up links need `canOpen(corporate)`. Labels: `requirePage("labels")` and `ViewTitle` on both headers (`KindList` takes `readOnly`). Left as links (a staff without the target page lands on the No access screen): Expo Overview's check links and Desks' Set up link, CorpBoard's Volunteers link. `grep requireAdmin src/app/(app)/admin` → no hits. Working-tree CRLF copies written back LF (31 files checked). tsc and eslint clean on the 31 files |
| 11 Dec | Task 14: tsc silent; eslint `--max-warnings=0` on the 76 changed and new files under `src` silent; `next build --webpack` succeeds (only warning: the existing `middleware` → `proxy` notice), `/admin/no-access` and `/api/admin/access` dynamic (ƒ); `git ls-files --eol` → 67 tracked files `w/lf`, and no changed or new file (untracked included) has a CRLF. Sweep kept: `access/route.ts` (`session.authorized`: admins only), `assets/page.tsx` (Access tab and the Volunteers card's Access link by `authorized`; userCount counts admin + staff), `layout.tsx` (`isAdmin={session.authorized}` for the shell), `actions.ts` (event switcher: admin or staff), `admin/denied` (admins and staff with a page go to /admin), `kit/route.ts` (`staff || authorized || handover`), `kit/handover-photo` (non-staff branch), the three `allowed()` functions in `kit/corporate`, `kit/expo`, `kit/inventory` (staff never reach them), `push.ts` `alertRefusal` (expo passes `asAdmin`), `access.ts` / `access-admin.ts` / `admin-auth.ts` (the definitions), the `/v` pages (`requireVolunteerApp` sends staff to /admin; admin previews), `api/v/battery` (refuses staff). `requireAdmin` has no caller left; kept in `admin-auth.ts` (fail-closed: staff to their pages) |
| 11 Dec | Task 15 part A (admin, read only, Claude in Chrome: Playwright's browser was held by an old session): A1 every page loads as before with its buttons, no "View only" anywhere, no level pill, alerts card shown (fetched all 23 URLs incl. every tab; Registrations shows Export, Name and Contact). A2 Users view as specified (You + "Your own level", "Set up in SQL", Last change "—", footer, Levels card); typed an email, not submitted. Levels: two changes → yellow cells and "2 unsaved changes, marked in yellow." (Delete reads "save or discard your changes first"), Discard → "No unsaved changes."; Add level → Cancel; Rename → Escape; Delete Viewer → inline confirm → Cancel. Nothing saved. 390 px: Levels scrolls inside its card; **Users widened the page to 720 px** (the header's sr-only "Actions", absolute with no positioned ancestor, escaped the scroller): fixed with `relative` on the scroller, re-measured 375 px, no sideways scroll. A3 Volunteers: "3 dashboard users not shown: see Access" (link). A4 `/admin/no-access?page=labels` → Labels (a streamed redirect: `fetch` sees 200, the tab lands on /admin/labels); `/admin/denied` → `/admin`. A5 `POST /api/admin/access` `{action:"nonsense"}` → 400 with the message; a bad email → 400 "Type the email they sign in with (Google)" (zod refuses before any RPC). A6 no console errors (Access, Expo Support, Floor board, Corporate Orders, Inventory Inbound, Registrations). Part B waits for the user's yes |
| 11 Dec | Task 15 part B (the user's yes; the user switched an existing admin account, not a new one, to Viewer): B1 Viewer PASSED: sidebar 8 pages, no Configuration, topbar "Viewer", "View only" on all 18 page/tab URLs, no write button in any page's HTML, no 10-digit mobile and none of the runner names seen as admin in any payload; Registrations banner, no Name/Contact columns, search menu without contact fields, no Export / Other / Bulk / edit; `/api/admin/export` 403 "Your level can't see runner contact details."; `/admin/assets` → "No access to Configuration" + page list; `/admin/kit/desk` → Expo, `/admin/kit/handover` → Corporate, `/v` → `/admin`; Expo header Floor board + TV screen, no Open desk; both boards without Seen/Release/Refilled/Cancel/alert settings (Corporate board keeps Pack first order: Viewer opens Corporate); Support desk card mobile "···9229", no actions. B2 (switched to Support) PASSED for pages on the next click (Support desk without the pill, Change kit / Resend QR link / Print QR; Registrations still View, banner "Your level, Support") but **the shell stayed stale** (topbar pill "Viewer" until a reload): a layout does not re-render on navigation. Control probe as Support: `support-remark-close` with nonsense ids → 200 "Runner not found" (passes the level gate, writes nothing). B3 and B4 skipped by the user. **Fix (the user's yes):** `accessSig(session)` in `access.ts` (role; staff: level id, name, contact, every page's mode); the layout passes it to `AdminShell`; `GET /api/admin/access` returns `{sig}` (no-store; 401 when signed out); `AdminShell`'s `useLevelSync` fetches it after each pathname/tab change (not on first render) and `router.refresh()`es on a different sig or a 401. tsc + eslint clean on the 4 files; one click = one access GET + the page request, no refresh loop. NOT yet seen with a real level change (the user's switch back to Admin hadn't happened when the session ended). Cleanup owed by the user: set that account back to Admin |
| 11 Dec | Task 15 DONE: the shell fix seen with a real level change. The user set the second account back to Admin in another browser; in the Chrome tab left open as Support, one sidebar click (no reload) → the "Support" pill gone and Configuration back in the sidebar. Account restored to Admin, so no cleanup left. B3 and B4 skipped by the user. Task 16 waits for the user's yes |
| 11 Dec | Task 16 DONE (the user's yes): `git fetch`: origin/main had not moved (no rebase, Task 14 not rerun); 80 files committed as 16aac2b and pushed with the sidebar commit 5c07809 (4426e22..16aac2b); Vercel production deploy READY on tgcg.run. Live check (read only, admin): Configuration → Access opens: Users view with 3 users, all Admin (the second account's Last change "Support → Admin · 11 Dec"), Levels card Admin 3, Support 0, Viewer 0. Plan complete |
