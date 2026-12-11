# Access management (levels and a page grid in Configuration): design

Status: agreed design, 11 Dec 2026: approved with every recommended answer (section 10 all confirmed). Not built yet. Plan: `docs/access-management-plan.md` (next).
Mockup (approved 11 Dec with its proposals note; 4 boards: Users, Levels, View-only Registrations, No access; Dock design system, sample emails only): https://claude.ai/artifact/HSMWqLjFiZXkDCAJREJKH6
Pattern: `docs/corporate-page-design.md`. Today's access: `src/lib/admin-auth.ts`.

## 1. Why

Today an email on `admin_allowlist` is either `admin` (every page, every action, every runner's contact details) or a volunteer role that only uses the volunteer app (`/v`). There is nothing in between: to let someone run the Support desk, or just look at the numbers, they have to be made a full admin.

This adds **access levels**. Every dashboard user has one level, and the level says, for each page, **No access**, **View** or **Edit**, plus whether they see **runner contact details**. Admins manage it in Configuration → Access.

## 2. Where it lives

1. A new tab **Access** on the Configuration page: `/admin/assets?tab=access`, after Volunteers. Admins only: the tab is hidden for everyone else, whatever their level says about Configuration, and its API refuses them.
2. Two views in the URL: `&view=users` (default) and `&view=levels`, switched by a segmented control **Users · N | Levels · N**.
3. Under the switch: "Only admins see this tab. Volunteers with a PIN are on Volunteers." (Volunteers links to `?tab=volunteers`.)

## 3. The model

### 3.1 Pages

The grid has the sidebar's 9 pages (the sidebar lost Desk and Handover desk on 11 Dec, commit 5c07809):

| Page key | Page | Also covers (pages with no sidebar item follow their parent) |
|---|---|---|
| `dashboard` | Dashboard (`/admin`) | |
| `registrations` | Registrations | Deleted registrations (`/admin/registrations/deleted`); Collections (`/admin/collections`, open question 2) |
| `inventory` | Inventory | |
| `corporate` | Corporate | Handover desk (`/admin/kit/handover`) |
| `expo` | Expo (every tab but Support) | Desk station (`/admin/kit/desk`), Expo TV (`/admin/kit/tv`) |
| `support` | Support desk (`/admin/expo?tab=support`) | Special tasks and remarks (they live in the Support desk) |
| `floor` | Floor board (`/admin/kit/floor`) | |
| `labels` | Labels | |
| `configuration` | Configuration (Race Assets, Race categories, WA Group, Volunteers) | Volunteer app QR page (`/admin/assets/volunteer-app`). Never the Access tab |

### 3.2 Modes

- **No access**: the page is gone from the sidebar; opening its URL shows the No access screen (section 4.4); its APIs refuse.
- **View**: the page opens with a grey **View only** pill beside its title; every button, form and switch that changes something is gone; its read APIs answer, its write APIs refuse.
- **Edit**: as an admin sees it today.

### 3.3 Levels

1. **Admin** is fixed: Edit everywhere, contact details on, and the only level that sees the Access tab. It is not stored as a row: it is the `admin` role (section 5).
2. **Support** and **Viewer** are seeded with the user's defaults:
   - Support: Edit on Support desk, View on the 7 other pages, No access to Configuration, contact details off.
   - Viewer: View on the 8 pages, No access to Configuration, contact details off.
3. Admins can **add** a level (a name, starting from Viewer's pages, Support's pages, or No access anywhere), **rename** one, and **delete** one that no user has ("Delete: move its users first" otherwise). Names: 1 to 30 characters, unique ignoring case, never "Admin".
4. Grid changes wait for **Save changes** (with **Discard**); changed cells are marked until then. A save writes the whole grid in one go.

### 3.4 Runner contact details

A switch per level; Admin is always on, new levels start off.

- **Off**: on Registrations, Deleted registrations and Collections, runner names, emails, phone numbers, POC names, Aadhar and date of birth are not sent to the browser; those columns go; search skips those fields; **Export CSV** is gone and its API refuses. The Support desk shows mobiles as the last 4 digits (as super users see them today) and no Registrations link.
- **On**: those pages show what an admin sees, and **Export CSV** is back, at View too (the user's answer ties export to this switch).
- **Edit on Registrations needs contact details**: choosing Edit there turns the switch on and locks it ("On: needed for Edit on Registrations").

### 3.5 Users

1. A user is a Google sign-in email with one level. Volunteers (PIN accounts) stay on Configuration → Volunteers, unchanged. An email is either a user or a volunteer, as today: adding one that is the other is refused ("That email is a volunteer: remove it on Volunteers first", and the Volunteers API refuses a user as it refuses an admin today).
2. Only admins add, change and remove users.
3. Nobody can change or remove themselves. The last admin can't be changed or removed. Both rules are enforced in the database (section 5.2), not only on screen.

## 4. The screens

### 4.1 Users (`?tab=access`)

1. Intro: "People who sign in to this dashboard with Google. Each has one level, and the level decides which pages they see and whether they can change things there. A change reaches them on their next click."
2. **Add**: "Email they sign in with (Google)", **Level** (select), **Add user** (dark). Lower-cased and trimmed; an existing user or volunteer is refused with the reason. Banner: "{email} added as {level}. They sign in at tgcg.run/admin with Google."
3. Table, one row per user (admins first, then by email): **Email** ("You" badge on your own row), **Level** (a select; your own row and the last admin show the level as a pill with "Your own level" / "The last admin"), **Added by** (email and date), **Last change** ("Viewer → Support · 10 Dec 18:20 · you"), and **Remove**.
4. A level change saves at once, with a banner "{email} is now {level}. It applies on their next click."
5. **Remove** asks inline (no `window.confirm`): the row turns red, "Remove access? Applies on their next click." **Remove** / **Cancel**. Banner after: "{email} was removed. Their next click goes to Access denied."
6. Footer: "N admins. Nobody can change or remove themselves, and the last admin can't be changed or removed."
7. On the right, **Levels**: each level with its user count and a one-line summary ("Edit: Support desk · View: the 7 other pages · No access: Configuration · contact details off"), and **Edit page grid**.

### 4.2 Levels (`?tab=access&view=levels`)

1. Header: "What each level can open", "Admin is fixed: Edit everywhere, contact details on. Changes wait for Save." **Add level** opens the inline form (Name, Start from, Add, Cancel).
2. The grid: pages down the side (with what each also covers, section 3.1), levels across. The **Admin** column shows a locked "Edit" in every row. Every other cell is a three-way control **No access · View · Edit** (Edit dark, View white, No access grey). Column headers: the name, "N users", **Rename** (inline) and **Delete** (inline confirm; only with no users).
3. Last row: **Runner contact details**, a switch per level (Admin: "Always on").
4. Footer bar: "N unsaved changes, marked in yellow." **Discard**, **Save changes**. After a save: "Saved N changes. It applies to the N users on their next click."
5. Under the card: "Pages without a sidebar item follow their parent. The Access tab inside Configuration is admins only, whatever the Configuration row says. Edit on Registrations needs contact details, so it turns them on."

### 4.3 A page at View

Shown on Registrations in the mockup; every page follows the same rules (section 7 lists what goes on each):

- The **View only** pill beside the title (Dock `StatusPill`, grey).
- Every write control is not rendered (not just disabled). Reading controls stay: search, filters, tabs, pagination, links to other pages the level can open.
- On Registrations with contact details off, a note banner: "View only. Your level, Viewer, can read this page but not change it. Runner names, emails and phone numbers are hidden, search skips them and there is no export. Ask an admin if you need them."
- The topbar shows the level beside the email (a grey badge), for everyone but Admin.

### 4.4 No access, and the sidebar

1. **The sidebar** shows only the pages the level can open (View or Edit); View and Edit look the same there. Configuration (below the divider) goes when it is No access.
2. **Landing**: `/admin` is the Dashboard; a level with No access to it is sent to its first page in sidebar order.
3. **Opening a No access page** (an old link, a bookmark): a screen inside the shell, so the sidebar stays: a lock, "No access to {page}", "Your level, {level}, can't open this page. An admin can change that in Configuration → Access.", **Go to Dashboard** (or the first page they can open), and "Pages you can open" as links. Nothing of the page is loaded: the check runs before it renders.
4. **A level with No access on every page**: today's full-screen `/admin/denied`, with "{email} is signed in, but the level {level} has no pages yet. Ask an admin to change it in Configuration → Access." An email that is not a user at all keeps today's text.
5. **A page left open after a change**: its next save is refused by the API with "Your level can't change this page any more. Reload to see what you can do now." Its next navigation shows the page at its new mode.

## 5. Data: migration 0058

0001–0057 and their tests stay frozen. The SQL goes in `supabase/migrations/0058_access_levels.sql` for the user to run, with `supabase/tests/0058_access_levels_test.sql` (PGlite first, then production, ending "TEST REPORT: 0 failed"), as before.

### 5.1 Tables

- `access_levels`: `id` uuid, `name` text (1–30 characters, unique on `lower(name)`, not "admin"), `contact_details` boolean default false, `created_at`, `created_by`, `updated_at`, `updated_by`.
- `access_level_pages`: `level_id` (on delete cascade), `page` text (check: the 9 keys), `mode` text (check: `view`, `edit`); primary key (`level_id`, `page`). No row = No access.
- `admin_allowlist` gains `level_id` (references `access_levels`, on delete **restrict**: a level can't be deleted while a user has it), `added_by`, `changed_at`, `changed_by`. Its role check adds **`staff`** (open question 1), with `check ((role = 'staff') = (level_id is not null))`.
- `access_log`: `id`, `at`, `actor`, `action` (user-add, user-level, user-remove, levels-save, level-delete), `target`, `detail` jsonb. Written by the functions below; the Users table's Last change reads it. Nothing shows the whole log (open question 6).
- Seeds: Support and Viewer with the defaults in section 3.3. No user moves: every `role = 'admin'` row stays an admin, so on the day it ships nothing changes for anyone.

### 5.2 Functions

All writes go through SQL functions, each taking the actor's email, each checking the actor is an admin, each writing `access_log`, each in one transaction:

- `access_user_add(p_actor, p_email, p_level)`: `p_level` null = Admin. Refuses an existing user or volunteer.
- `access_user_set(p_actor, p_email, p_level)`: refuses the actor's own row; refuses demoting the last admin.
- `access_user_remove(p_actor, p_email)`: refuses the actor's own row and the last admin; refuses volunteers (they are removed on Volunteers).
- `access_levels_save(p_actor, p_levels jsonb)`: the whole grid: new levels, renames, modes, contact switches. Forces contact details on where Registrations is Edit.
- `access_level_delete(p_actor, p_level)`: refuses a level with users.

The last-admin rule takes a lock on the admin rows first (`select … for update`), so two admins demoting each other at the same moment can't leave none.

## 6. Server: who may do what

### 6.1 The session

- `AdminRole` gains `staff`. `isVolunteer()` changes to "in `VOLUNTEER_ROLES`": today it is "not admin", which would send staff to `/v`.
- `AdminSession` gains `level`: `{ id, name, contact, pages: Record<PageKey, "view" | "edit"> }` for staff, null otherwise. `authorized` keeps meaning **full admin**, so every check not yet converted stays admin-only (fails closed).
- New helpers in `src/lib/access.ts`: `PAGE_KEYS`, labels and parents; `pageMode(session, page)` → `none | view | edit` (admin: edit); `seesContact(session)`; `firstPage(session)`.
- The allowlist cache key becomes `admin-allowlist-entry-v3` (new fields); the level grid is cached under its own tag `access-levels`. Every Access write clears both tags, so a change applies on the person's next request, not up to a minute later.

### 6.2 Pages

- `requirePage(page)` replaces `requireAdmin()` on every page but the Access tab: no session → login; volunteer → `/v`; not a user → `/admin/denied`; mode none → `/admin/no-access?page={key}` (or `/admin/denied` when the level has no page at all); else it returns the session and the mode. The page passes `readOnly` (mode = view) and `contact` down to its components.
- `requireAdmin()` stays for the Access tab and anything admin-only.
- The layout lets staff in (today it sends every non-admin role to `/v` or denied) and passes the visible page keys to `AdminShell`, which filters `NAV` and `BOTTOM_NAV` and shows the level badge.
- `/v` refuses staff (open question 8). The event switcher's server action (`selectAdminEvent`) accepts staff: it only sets which event they look at.

### 6.3 APIs

Every admin API checks the page its action belongs to: reads need View, writes need Edit. Hiding buttons is only the look; the API is the guard.

- Each route with several actions gets a table `ACTION_PAGE: Record<Action, { page, mode } | null>`. Being a `Record` over the action union, TypeScript refuses to build until every action is classified. `null` = admins and volunteers only (station actions staff never use).
- The existing volunteer checks (`allowed()` per role) stay as they are, after the staff check.
- Refusal: 403 with "Your level can't change this page any more. Reload to see what you can do now." for a write, "Your level can't open this page." for a read.

The classification, by route (the plan lists every action):

| Route | Page | View (reads) | Edit (writes) |
|---|---|---|---|
| `registrations/[id]`, `…/mark-paid`, `registrations/bulk-import`, `registrations/other`, `resend-wa` | Registrations | the GETs | everything else |
| `export` | Registrations | View **and** contact details | |
| `categories` | Configuration (open question 3) | | the switches |
| `assets/[id]`, `settings/wa-groups`, `volunteers` | Configuration | | all |
| `push` | admins only (alerts stay with Admin, confirmed) | | |
| `kit/handover-photo`, `kit` (handover-orders, handover-order, handover-photo-url) | Corporate | yes | |
| `kit` (set-channel, receiver-add/-remove, override-code, handover, short, handover codes) | Corporate | | yes |
| `kit` (desk-search, swap-size) | Expo (Desk station) | desk-search | swap-size |
| `kit/corporate` (orders, corp-board, preview) / (create, short, pack-first, topup, short-close) | Corporate | first group | second group |
| `kit/corporate` picker actions (task, box-*, add, shirt, bib, zone, drop…) | null | | |
| `kit/expo` (desk-board, desk-lookup, order-preview) / (create-order, fulfil, cancel-order, order-edit) | Expo | first group | second group |
| `kit/expo` (tv-board) | Expo | yes | |
| `kit/expo` (floor-board) / (alert-seen, alert-release, alert-settings, release-task, bin-refilled) | Floor board | first | second |
| `kit/expo` (support-search, support-runner, support-remarks, support-stock, special-list) / (support-kit, support-remark-close, support-cancel-order, support-resend-qr, support-print-qr, special-take, -release, -done) | Support desk | first group | second group |
| `kit/expo` (corp-heroes) | Corporate | | yes |
| `kit/expo` (stock-settings, create-cartons, hero-stack, stock-set, setup-desks) | Inventory | | yes |
| `kit/expo` picker and restock station actions | null | | |
| `kit/inventory` (boards, lists, lookup, print-stations, print-status) / (setup, items, stock, kit builds, print-send) | Inventory | first group | second group |
| `kit/inventory` (print-take, print-done) | null (print station) | | |
| new `access` | admins only | | |

## 7. What goes at View, page by page

| Page | Gone at View |
|---|---|
| Dashboard | Race categories switches (open question 3); Install prompt and alerts card stay as today for admins only |
| Registrations | Other Registration, Bulk upload, Resend WhatsApp, Mark paid, Edit; Export CSV unless contact details are on |
| Deleted registrations | nothing: it is a read-only list today (contact details still apply) |
| Inventory | every tab's setup, save, create, place, correct, kit build and print-send controls |
| Corporate | Make expo / corporate, Create order, receivers Add / Remove, Override code, Pack first, SUPERHERO BIBs Save, Report short, Make top-up, Close short; the header's Open handover desk |
| Expo | the tabs' write controls (Change kit rules, cancel, edit order); the header's Open desk |
| Support desk | Hand over kit, close remark, cancel order, Resend QR, Print QR, special task Take / Release / Done |
| Floor board | alert Seen / Release, alert settings, release task, bin refilled |
| Labels | nothing: it has no writes today, so View and Edit behave the same (kept in the grid for later) |
| Configuration | upload / replace asset, category switches, WA group save, every volunteer action |

## 8. How it reaches existing admins

1. The user applies 0058 to production and runs its test; then the code is pushed (the code reads the new tables, so the migration goes first, as with 0055–0057).
2. Every current `admin` row stays `admin`: the Admin level. Nothing changes for anyone until an admin adds a user or changes a level.
3. The Volunteers card's "N admins not shown" becomes "N dashboard users not shown: see Access".

## 9. Confirmed (11 Dec)

The user approved the mockup and its proposals note:

1. Volunteers (PIN accounts on `/v`) stay on Configuration → Volunteers, unchanged; Users are the Google sign-ins only.
2. Pages without a sidebar item follow their parent; the Access tab is admins only whatever the grid says.
3. Contact details off hides names, emails, phone numbers and POC names, search skips them, no Export CSV; Edit on Registrations turns the switch on.
4. Every write API is checked against its page (Edit), every page and read API against View.
5. Migration 0058 with levels, the page grid, the allowlist's new columns and a log; Support and Viewer seeded.
6. Existing admins stay admins; a change applies on the person's next click; a page left open refuses its next save.
7. Admin alerts (the alerts card, phone pushes) stay with the Admin level.
8. A level with no pages gets the full-screen Access denied; everyone else lands on their first page.

And the sidebar change (11 Dec, committed as 5c07809): no Desk or Handover desk items; Support desk is its own item.

## 10. Open questions (answered 11 Dec: all as recommended)

Each has my recommendation; the user chose every one.

1. **How a non-admin user is stored.** Recommended: a new role **`staff`** with a `level_id`; `admin` stays the Admin level. Every check that says "admin" today keeps refusing staff until it is converted, so a missed check fails closed. The alternative (every user `admin`, the level deciding) would open every unconverted check to every user.
2. **Collections** (`/admin/collections`, linked from the Dashboard: direct payments with payer names). Recommended: it follows **Registrations** (View to open it, contact details for names). The alternative is to follow the Dashboard.
3. **Race categories switches** (on the Dashboard and on Configuration). Recommended: changing them needs **Edit on Configuration**; on the Dashboard they show read-only to everyone else. The alternative is Edit on either page.
4. **Support desk mobiles for staff.** Recommended: full with contact details on, last 4 digits with it off; the Registrations link only with View on Registrations.
5. **Volunteers tab at Edit on Configuration.** Recommended: yes, a level with Edit on Configuration manages volunteers (PINs, roles, desks), since the tab is part of Configuration. The alternative is to keep Volunteers admins only, like Access.
6. **The access log.** Recommended: only the Users table's Last change shows it; the full log stays in the database for SQL. The alternative is a "History" list under Users.
7. **Rename "staff"?** It never shows on screen (people see their level), so recommended: keep `staff` as the stored role.
8. **Staff in `/v`.** Recommended: refused and sent to `/admin` (the volunteer app is for volunteers and admins). Today any allowlisted role gets in.

## 11. What stays the same

- Admins see and do everything they do today.
- Volunteers, their roles, the volunteer app and the Volunteers tab.
- Every database function before 0058 and every API action's behaviour for admins and volunteers.
- No `window.confirm` (Remove and Delete confirm inline). Codes are never monospace. Emails in the mockup were samples; the app shows the real ones only to admins on the Access tab.

## 12. Code shape

- `src/lib/access.ts` (new): page keys, labels, parents, path → page, modes, `pageMode`, `seesContact`, `firstPage`, the refusal messages.
- `src/lib/admin-auth.ts`: `staff`, `isVolunteer` by list, `level` on the session, the v3 cache key, `requirePage`.
- `src/app/(app)/admin/(protected)/assets/AccessTab.tsx` with `UsersPanel` and `LevelsGrid` (client), loaded by `assets/page.tsx` for admins only; `src/app/api/admin/access/route.ts` (admins only) calling the 0058 functions and clearing both cache tags.
- `src/app/(app)/admin/(protected)/no-access/page.tsx` (new, in the shell); `denied/page.tsx` gains the "level has no pages" text.
- `layout.tsx` and `AdminShell.tsx`: staff allowed in; the sidebar filtered by `pages`; the level badge.
- Every page: `requirePage(key)` and `readOnly` / `contact` props down to its write controls (section 7). Registrations, Deleted and Collections: the contact columns and search fields dropped server-side when contact details are off.
- Every API route in section 6.3: the staff check through its `ACTION_PAGE` table.
- `VolunteersCard`: the "not shown" text; the volunteers API refuses staff rows.
- Next 16: read the bundled docs (`node_modules/next/dist/docs/`) for `unstable_cache`, `revalidateTag` and `redirect` before writing them.

## 13. Checks

- 0058: the test on PGlite first (seeds, constraints, every function's refusals: self, last admin under two sessions, level with users, volunteer email, Edit forcing contact), then the user runs it on production.
- `npx tsc --noEmit`, `npx eslint --max-warnings=0` on the changed files, `npx next build --webpack`.
- Browser on `localhost:3000` (production database, so read-only) as an admin: the Access tab both views, every page unchanged.
- Staff in the browser needs a staff row on production (a write): only with the user's yes, with a second Google account they own, and with a cleanup SQL. Then each level's sidebar, a View page per section 7, the No access screen, Registrations with contact off and on, and a refused write from a page left open.
