# Alerts and screens (0053): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On 17 and 18 Dec nobody has to watch a screen to keep the floor moving. A picker's phone rings and vibrates
when a task is offered, every ~10 s until they accept or decline it, even with the phone locked in a pocket. When a
picker declines a task, or an expo task isn't done 60 s (configurable) after it was accepted, the order's desk
volunteers and the admins get a ringing alert that they mark **Seen** or **Release**. Volunteers install the app and
turn alerts on before they can work. One TV on the floor shows runners their BIB number moving from Being picked to
Ready to Collected. The floor board is rebuilt as two 1440 × 900 boards, Expo and Corporate, as drawn in the approved
mockups.

**Architecture:** One migration, 0053. It adds tables and columns only and replaces no function: a decline goes
through a new `kit_task_decline` (0047's `kit_decline_task`, then the alert row), a Release from an alert through
`kit_alert_release` (0047's `kit_release_task`, then the alert closed), and `kit_dispatch` is untouched. One function,
`kit_push_sweep`, does everything time-based: it raises over-60 s alerts, closes alerts whose task moved on, and
answers which pushes are due (offers, alerts, "you're paused"), marking them sent. There is no cron: every request to
the expo and corporate routes runs the sweep after its answer (`after()`), throttled to once per 2 s per event; the
TV and the floor board poll all day, so the sweep keeps running. The app sends the pushes with `web-push` (VAPID
keys in Vercel env) to subscriptions in `kit_push_subs`, through one service worker, `/sw.js`, registered for `/v`
and for `/admin`.

**Tech Stack:** Supabase Postgres (plpgsql, service-role RPCs), Next.js 16 App Router (route handlers, `after()`,
client components), Web Push (`web-push`, VAPID, a service worker), zod.

**Spec:** [docs/inventory-and-corporate-orders-design.md](inventory-and-corporate-orders-design.md), decisions 44–46
(8 Dec) and section 16, part 4c. Approved mockups (Dock design system): https://claude.ai/artifact/95LKYfmSLpJ2NSD9VyswmT
(Expo floor board, Corporate board, TV).

**The user's answers of 8 Dec** (the 0053 design, before this plan):
1. The mockups are approved. The Expo floor board and the Corporate board are each one 1440 × 900 screen with no
   scrolling: a header, 6 figures, then sub-pages. A sub-page with something to act on shows a count badge and its
   name in red. Expo / Corporate switch on both. TV: BIB numbers only, Being picked / Ready (BIB + desk) / Collected
   (time taken), English and Hindi, and an amber band at the bottom, "Lost your pass or need any other help? Go to the
   Support desk".
2. The TV opens through a new volunteer role, `tv`: it signs in once and shows the TV screen only.
3. An offer that rings out after 60 s still pauses that picker, as today.
4. Decline and over-60 s alerts ring on the order's desk volunteers and on the admins. Corporate declines ring on the
   admins only. The floor board shows them all.
5. The support desk's Cancel order and Change kit stay as they are. "No change once an order is created" is a printed
   notice for the desks only (Task 16).

**The user's answers of 8 Dec** (asked while writing this plan; all four as recommended):
1. A decline alert stops ringing when someone taps **Seen**, or when another picker accepts the task. It stays in
   Needs attention until someone taps Seen.
2. Desk volunteers get **Seen and Release** on over-60 s alerts of their own desk's orders.
3. On a phone, the volunteer app is **blocked by a full-screen install step** until it is opened as the installed
   app. A browser that can't install is told to open the link in Chrome or Safari. Laptops and the TV are not affected.
4. The **Turn on alerts** step blocks **pickers and desk volunteers** until alerts are allowed (an iPhone too old for
   web push is told so and let through). The other roles and admins get a card they can skip.

**Approved 8 Dec** as written.

**How this plan is written:** as for 0051. It gives every table change in full and, for every function, its inputs,
rules and exact messages. The test checks those rules. It also covers each screen's steps and wording.

---

## Ground rules (read first)

- Windows; Git Bash and PowerShell. Files are LF (`core.autocrlf` is true).
- Migrations 0001–0052 are applied to production and frozen: never edit them. This plan adds 0053. Tests
  `supabase/tests/0030`–`0052` are frozen too. 0053 may **replace** an earlier function only where every earlier test
  still passes; this plan replaces none (choice A).
- The user applies migrations **by hand** in the TGCG Supabase SQL editor. Never use the Supabase MCP (another
  project).
- SQL dry runs use PGlite (no Docker). The runner is gone from this session's scratchpad: rebuild it as the 0050 plan
  says (`npm i @electric-sql/pglite`; `run2.mjs` applies every migration in order, then each extra file; stub schemas
  `auth`, `storage` and roles `anon`, `authenticated`, `service_role` first; pgcrypto from PGlite's contrib; the seed is
  0050's: 52 paid runners, 40 expo and 12 corporate in two companies, plus 3 expo children).
  ```bash
  node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "<test file>" ...
  ```
- Next.js 16: read the relevant guide in `node_modules/next/dist/docs/` before writing a route handler, `after()`, a
  page or the service worker: `01-app/02-guides/progressive-web-apps.md` and `01-app/03-api-reference/04-functions/after.md`.
- **No runner names or mobiles** on the picker, label, manifest, handover or TV screens, or in any push. Pushes and
  boards may name volunteers (pickers, desk volunteers) and companies, as the picker screen and the mockups do. The TV
  shows BIB numbers and desks only.
- Plain wording; no `window.confirm` (Release confirms inline).
- Never change prices or tax.
- **Secrets:** the VAPID private key goes into `.env.local` and Vercel env only, never into chat, a commit or a log.
  The VAPID subject is `https://tgcg.run`, not anyone's email.
- Production writes (browser checks, cleanup, Vercel env) only after the user's yes. Commit and push only on the
  user's go-ahead (Task 18). Never commit `.taste-skill/` or `shots/`.

## Choices this plan makes

| | Choice | Why |
|---|---|---|
| A | **Nothing frozen is replaced.** 0053 adds tables and columns and new functions. The decline route calls `kit_task_decline`, which calls 0047's `kit_decline_task` unchanged and then writes the alert; an alert's Release calls `kit_alert_release`, which calls 0047's `kit_release_task` unchanged. `kit_dispatch` (0050) is untouched: the sweep reads the offers it made. The `admin_allowlist` role check is dropped and added again with `tv` (as 0046 did for `inbound` and `print`). | The 0050 rule. Every earlier test keeps running unchanged. |
| B | **Web push.** VAPID keys in env: `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`https://tgcg.run`), in `.env.local` and in Vercel (Production, Preview, Development). The `web-push` package sends, on the Node runtime. A subscription is a `kit_push_subs` row: the endpoint (unique), its two keys, the signed-in email, the app (`v` or `admin`) and a device label (`iPhone`, `Android`, `Windows`, `Mac`). One service worker file, `public/sw.js`, registered twice: scope `/v` by the volunteer app, scope `/admin` by the admin app. It handles `push` and `notificationclick` only (no caching, no fetch handler). With no keys set, push is off and everything else works; the alerts step says `Alerts aren't set up yet: tell the supervisor`. | The Next.js PWA guide. One file, two installed apps. |
| C | **The poll sweep, no cron.** Every POST to `/api/admin/kit/expo` and `/api/admin/kit/corporate` schedules `after(() => pushSweep(eventId))`, so the sweep runs after the answer is sent. `kit_push_sweep` is throttled per event: it works only if 2 s have passed since the last sweep (`kit_push_state`, row lock, `clock_timestamp()`), so 20 phones polling every 2 s cost one sweep each 2 s. The TV polls every 5 s and the floor board every 3 s, all day, so the sweep keeps running while either is open. | The user's finding: every poll already runs `kit_dispatch`. Vercel cron runs at most once a minute; offers need ~10 s. |
| D | **The offer rings** on the picker's phones: at once, then every 10 s while the offer stands (`kit_tasks.offer_rung_at`), so at most 6 times in its 60 s. Every ring of one offer has the same tag (`offer-<task id>`), so it replaces the last notification and rings again (`renotify`, `requireInteraction`, vibrate `[300, 150, 300, 150, 600]`, urgency high, TTL 30 s). In the open app the offer card chimes and vibrates every 2 s until Accept or Decline. While the picker is Active, the picker screen keeps the phone's screen awake (Screen Wake Lock; released on Pause or when hidden). | Decision 44. A screen that stays on keeps the 2 s poll running too, which is the strongest backup on an iPhone. |
| E | **Rang out:** an offer that runs out still pauses the picker (`kit_dispatch`, as today). The sweep then sends that picker one push, `Offer ran out: you're paused` / `Open the app and tap Start when you're ready.` (`kit_tasks.offer_rung_to` and `offer_rung_until` remember whom the offer rang and when it runs out). Only an offer that reached its end sends it (see Task 2). | The user's answer 3. A paused picker gets no more offers, so they must know. |
| F | **Alerts** are `kit_alerts` rows of two kinds. **Declined** (expo and corporate): written by `kit_task_decline`; `given_back` when the task had been accepted. **Over-60 s** (expo only; special tasks excluded): written by the sweep when a task has been accepted for `kit_stock_settings.alert_after_s` seconds (default 60, 20–600, set by admins under **Alert settings**). One over-60 s alert per acceptance (unique on task and `accepted_at`), so a task released and accepted again can alert again. | Decision 44; the user's answer 8 of 8 Dec (corporate: decline only). |
| G | **Who an alert rings on:** an expo order's alerts ring on the desk volunteers of its desk (role `desk`, that desk) and on every admin; a corporate order's on the admins only. Only phones and browsers with alerts on (a `kit_push_subs` row) ring. Recipients are read when each ring is sent, so a desk reassigned in Volunteers takes effect at the next ring. | The user's answer 4. |
| H | **When an alert stops ringing:** it rings every 10 s (same tag, `alert-<id>`, TTL 60 s). A declined alert stops when someone taps Seen, or when the task is accepted again, done or cancelled; it stays in Needs attention until Seen. An over-60 s alert stops when Seen; it stays in Needs attention (`Seen by Desk A`) until the task leaves that picker (done, released, given back or cancelled). | The user's plan answer 1; the mockup's first alert. |
| I | **Seen and Release:** any recipient can tap Seen (one Seen stops it for everyone; it shows `Seen by Desk A` for a desk volunteer, the person's name for an admin). Release is on over-60 s alerts only: it gives the task to the next free picker and pauses the slow picker (as the supervisor's Release does today). Desk volunteers: Seen and Release on their own desk's alerts only. On Android an alert notification also carries a **Seen** button; the service worker posts it to `/api/admin/push`. iPhones show no notification buttons. | The user's plan answer 2. |
| J | **Tapping a notification** opens the app it came to: in the volunteer app, `/v`; in the admin app, an offer opens `/admin/kit/picker` and an alert `/admin/kit/floor`. An open window of that app is focused rather than a new one opened. On opening, the app closes that scope's old notifications (an offer may have moved on). | Stale notifications can't be withdrawn by push (every push must show something). |
| K | **The install step (volunteer app, phones):** on a phone (coarse pointer and a screen under 900 px wide) in a browser tab, `/v` shows only a full-screen install card: the Install button where the browser offers one; Share → Add to Home Screen on an iPhone; Chrome's menu → Install app on Android when no button came; in a browser that can't install (an in-app browser such as WhatsApp's, Firefox) `Open this link in Chrome (Android) or Safari (iPhone)` with a Copy link button. Once the app is installed but opened in a tab: `Open TGCG Crew from your home screen`. No close button. Admins previewing on a laptop, the TV and every laptop see no change. The admin app keeps its dismissable banner. | The user's plan answer 3. |
| L | **The Turn on alerts step** follows, in the installed app, for the role's screen: a card `Turn on alerts`, `Your phone rings when a task is offered to you` (pickers) / `when a task at your desk is declined or slow` (desk), a **Turn on alerts** button (the permission prompt must follow a tap on an iPhone), then **Send a test ring**. Blocked: the steps to allow it in the phone's settings and **Check again**. Pickers and desk volunteers can't pass it until alerts are on; an iPhone before iOS 16.4 (no web push) shows `This iPhone can't get alerts: update to iOS 16.4 or later. Keep this screen open while you work.` and lets them through. Other roles, super users on the support desk and admins get the same card with **Not now**. Admins get it as a card in the admin app (`/admin`), on any device. | The user's plan answer 4. |
| M | **The iPhone limits,** said on screen and in the run sheet: web push only once the app is on the home screen and opened from there (iOS 16.4+); the installed app has its own sign-in, so the volunteer signs in once more inside it; no vibration (no Vibration API: the phone plays its notification sound and haptic as its settings say); the silent switch and Focus mute it; the in-app chime needs one tap first (Start does it). | Spec decision 44: Android and iPhone. |
| N | **The `tv` role.** A volunteer with role `tv` (user ID and PIN, set in Configuration → Volunteers) signs in once on the TV's browser at `/v/login` and sees only the TV screen: full screen, no header, no install or alerts step, the screen kept awake, a Full screen button. Admins open the same screen from the floor board's **Open TV screen** (`/admin/kit/tv`). | The user's answer 2. |
| P | **The TV** (expo orders only): **Being picked** = BIBs of orders still picking (oldest first; what doesn't fit shows `and 4 more`); **Ready: collect now** = BIB and desk of ready orders; **Collected** = BIBs handed over in the last 10 minutes, newest first, each with `in 3 min 40 s` (order created → handed over); the header shows the time and `Average today: 4 min 12 s, desk to kit`. Every text as in the mockup, English and Hindi. A child runner with no BIB number shows nothing. It polls every 5 s. | The user's answer 1. BIB numbers only. |
| Q | **The Expo floor board** as drawn: header (`Expo · Thu 18 Dec · 4 desks open · alerts after 60 s · updated 2 s ago`, Expo / Corporate switch, **Alert settings** for admins, **Open TV screen**), 6 figures (Being picked (n waiting), Ready at desks, Handed over (n last hour), Pickers busy, Pass to handover, Open alerts), sub-pages **Needs attention**, **Desks**, **Who is doing what**, **In progress** (8 orders a page, oldest first, BIB numbers only), **Floor stock**, **Last hour**. Needs attention holds the declined and over-60 s alerts (Seen, Release), low floor counts (with the stock box to take, as 0051's suggestions) and desks with no free large pigeonhole. | The user's answer 1. |
| R | **The Corporate board** as drawn: header (`Wed 17 Dec · 6 orders · handover from 15:00 · updated 2 s ago`, switch, **Pack first order**), 6 figures (Items packed, Orders ready, Boxes in zones, Pickers busy, Zones in use, Open alerts), sub-pages **Needs attention**, **Orders × items** (packed / due per item, who per cell), **Who is doing what**, **Just done** (the last 12 `kit_log` rows of corporate work), **Zones**, **Kits, inbound, print**. Needs attention holds declined alerts (Seen), corporate tasks waiting with no active picker who has the item (**Volunteers**), and shorts with no top-up (**Make top-up**). | The user's answer 1. |
| S | **Two differences from the mockups.** (1) Alerts the board works out (low stock, pigeonholes, no picker, short) aren't pushed and have no Seen: they leave when fixed. Only pushed alerts (declined, over-60 s) carry `Seen by`. The mockup's `Seen by Harsh` on a Short is dropped. (2) The corporate "step on the packing screen" comes from the data (choice T); the mockup's `Typing the count` isn't in the data and isn't shown. | Board alerts are states, not events; there is nothing to ring or to mark. |
| T | **The packing step** of a corporate picker: an open box → `Box KB-000241 (9 of the order): 62 in`; a closed box whose current manifest isn't checked → `Manifest MF-000236-1 printed: scan it`; manifest checked, label not → `Scan the box label of KB-000241`; boxes packed and not dropped → `Dropping boxes: 2 of 4 in Z-05`; else `–`. | Choice S (2). |
| U | **"Sent to support desk"** (Desks, Last hour): when `kit_desk_order` refuses with `result` `support`, the expo route writes a `kit_log` row (action `sent-to-support`, box code = the desk, detail = the pass code). `6 back through a desk` counts those runners with an order made since. | The mockup's figures; 0051 logged nothing for a refusal. |
| V | **Alerts on, per volunteer:** Configuration → Volunteers shows `Alerts on: 2 phones` / `Alerts off` beside each volunteer (from `kit_push_subs`), so the supervisor can check every picker and desk phone before 17 Dec. | Rehearsal needs a way to see who is missing. |
| W | **Not in this part:** pushes for low stock, shorts or pigeonholes; Accept from the notification (the picker accepts on the screen, where the task is); offers to a specific picker; a TV per desk. The support desk is unchanged. | Section 16. |

## File map

| File | Status | Responsibility |
|---|---|---|
| `supabase/tests/0053_alerts_and_screens_test.sql` | create | Checks every rule below, then rolls back by raising the report |
| `supabase/migrations/0053_alerts_and_screens.sql` | create | Role `tv`, the columns, `kit_push_subs`, `kit_alerts`, `kit_push_state`, the functions, rights |
| `package.json`, `package-lock.json` | modify | `web-push`, `@types/web-push` |
| `public/sw.js` | create | The service worker: `push` (show or replace the notification), `notificationclick` (Seen button, open or focus) |
| `next.config.ts` | modify | `/sw.js` headers: `Cache-Control: no-cache, no-store, must-revalidate`, `Content-Type: application/javascript; charset=utf-8` |
| `src/lib/push.ts` | create | Server only: `pushSweep(eventId)` (calls `kit_push_sweep`, sends with `web-push`, reports back with `kit_push_result`), `sendTestRing(email, endpoint)` |
| `src/lib/push-client.ts` | create | Client: register `/sw.js` for a scope, permission state, subscribe and send it to the server, close old notifications, the device label |
| `src/app/api/admin/push/route.ts` | create | `subscribe`, `unsubscribe`, `test`, `seen` (from the service worker's button) |
| `src/app/api/admin/kit/expo/route.ts` | modify | `after(pushSweep)`; `decline` → `kit_task_decline`; `alert-seen`, `alert-release`, `alert-settings`; `tv-board`; desk board carries its alerts; the `sent-to-support` log |
| `src/app/api/admin/kit/corporate/route.ts` | modify | `after(pushSweep)`; `corp-board` |
| `src/lib/admin-auth.ts`, `src/app/api/admin/volunteers/route.ts`, `assets/VolunteersCard.tsx` | modify | Role `tv`; Alerts on per volunteer |
| `src/lib/expo.ts` | modify | `loadFloorBoard` grows to the mockup (desks, pickers, last hour, alerts, floor stock); `loadTvBoard` |
| `src/lib/corp-board.ts` | create | `loadCorpBoard` (figures, alerts, orders × items, pickers with their step, feed, zones, kits/inbound/print) |
| `src/components/ds/InstallPrompt.tsx` | modify | `required` mode: full screen, no close, the in-app browser and "open from home screen" cases |
| `src/app/(app)/v/AppGate.tsx` | create | Install step, then Turn on alerts, before the role's screen |
| `src/app/(app)/v/page.tsx`, `VolunteerApp.tsx` | modify | The gate; role `tv` renders the TV screen alone |
| `src/app/(app)/admin/(protected)/AdminShell.tsx` | modify | Registers `/sw.js` for `/admin`; the Turn on alerts card for admins |
| `kit/expo-client.ts` | modify | `useRinging(on)` (chime + vibrate every 2 s), `useWakeLock(on)` |
| `kit/picker/PickerStation.tsx` | modify | The offer rings until Accept or Decline; wake lock while Active; old notifications closed |
| `kit/desk/DeskStation.tsx` | modify | The desk's open alerts on top, ringing until Seen, with Seen and Release |
| `kit/floor/page.tsx`, `kit/floor/FloorBoard.tsx`, new `kit/floor/CorpBoard.tsx`, new `kit/floor/AlertSettings.tsx`, new `kit/floor/BoardShell.tsx` | modify / create | The two boards (choice Q, R) |
| new `kit/tv/page.tsx`, new `kit/tv/TvScreen.tsx` | create | The TV (choice P), for admins and the `tv` role |
| `public/manifests/*.webmanifest` | none | Scopes `/v` and `/admin` already match the service worker's |

---

## The data (0053)

Every new function: execute revoked from `public, anon, authenticated`, granted to `service_role`. Every new table:
RLS on, no policies. Safe to re-run.

```sql
-- The TV (choice N).
alter table admin_allowlist drop constraint if exists admin_allowlist_role_check;
alter table admin_allowlist add constraint admin_allowlist_role_check
  check (role in ('admin', 'desk', 'picker', 'handover', 'restock', 'inbound', 'print', 'tv'));

-- Over-60 s (choice F).
alter table kit_stock_settings add column if not exists alert_after_s int not null default 60;
alter table kit_stock_settings drop constraint if exists kit_stock_settings_alert_after_s_check;
alter table kit_stock_settings add constraint kit_stock_settings_alert_after_s_check
  check (alert_after_s between 20 and 600);

-- Offer rings (choices D, E).
alter table kit_tasks add column if not exists offer_rung_at timestamptz;   -- the last ring of the current offer
alter table kit_tasks add column if not exists offer_rung_to uuid;          -- the picker it rang
alter table kit_tasks add column if not exists offer_rung_until timestamptz;   -- when that offer runs out

create table if not exists kit_push_subs (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  endpoint text not null unique check (endpoint like 'https://%' and length(endpoint) <= 1000),
  p256dh text not null check (length(p256dh) <= 200),
  auth text not null check (length(auth) <= 100),
  app text not null check (app in ('v', 'admin')),
  device text check (length(device) <= 40),
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  fails int not null default 0
);
create index if not exists kit_push_subs_email_idx on kit_push_subs (email);

create table if not exists kit_alerts (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  kind text not null check (kind in ('declined', 'overdue')),
  task_id uuid not null references kit_tasks (id) on delete cascade,
  order_id uuid not null references kit_orders (id) on delete cascade,
  picker_id uuid references kit_pickers (id),
  task_kind text not null,
  given_back boolean not null default false,       -- declined after accepting
  started_at timestamptz,                          -- overdue: the accepted_at it counts from
  raised_at timestamptz not null default clock_timestamp(),
  rung_at timestamptz,
  rings int not null default 0,
  seen_by text,
  seen_label text,                                 -- "Desk A" or the admin's name
  seen_at timestamptz,
  ended_at timestamptz,
  ended_how text check (ended_how in ('accepted', 'done', 'released', 'given-back', 'cancelled'))
);
create unique index if not exists kit_alerts_overdue_idx on kit_alerts (task_id, started_at) where kind = 'overdue';
create index if not exists kit_alerts_event_idx on kit_alerts (event_id, raised_at desc);

-- The sweep's throttle (choice C).
create table if not exists kit_push_state (
  event_id uuid primary key references events (id) on delete cascade,
  swept_at timestamptz not null default '-infinity'
);
```

An alert **rings** while `seen_at` and `ended_at` are both null. It is **listed** (Needs attention, the desk) while:
declined, `seen_at` null; over-60 s, `ended_at` null.

Logging: `kit_log` rows (`actor` = the email): `alert` (`seen declined T-shirt task of O-0213`, `released BIB task of
O-0207 (over 60 s)`), `alert-settings` (`alerts after 90 s`), and from the route `sent-to-support` (choice U).

## The functions (0053)

`kit_task_label(kind)`: `bib` BIB, `tshirt` T-shirt, `pack` Kit, `bag` Bag, `bottle` Bottle, `napkin` Napkin, `clip`
Bib clips, `superhero` SUPERHERO BIB. A picker's name is `kit_pickers.name`, else the part of the email before `@`.
`m:ss` is minutes and seconds.

### Subscriptions (choice B)

**`kit_push_subscribe(p_email text, p_endpoint text, p_p256dh text, p_auth text, p_app text, p_device text) → jsonb`**:
not `https://`, over 1000 characters, or a key missing → `This browser's alerts can't be saved: try Chrome or Safari`;
an app other than `v` / `admin` → `Unknown app`. Otherwise upsert on the endpoint (the email, keys, app and device
replaced, `fails` 0: a phone handed to another volunteer moves to them): ok, `Alerts are on for this phone`.

**`kit_push_unsubscribe(p_endpoint text) → jsonb`**: deletes the row; ok, `Alerts are off for this phone`.

**`kit_push_result(p_ok text[], p_gone text[], p_failed text[])`**: endpoints that took the push → `last_ok_at`, `fails`
0; gone (404 or 410) → deleted; failed otherwise → `fails` + 1, deleted at 5.

### Decline (choice F)

**`kit_task_decline(p_task uuid, p_email text) → jsonb`**: reads the task (its status, picker, order) and calls
`kit_decline_task(p_task, p_email)`. Its answer is returned unchanged. When it is ok: a `declined` alert
(`given_back` = the task was `accepted`), and an open over-60 s alert of the task ends (`given-back`).

### The sweep (choices C–H)

**`kit_push_sweep(p_event_id uuid, p_force boolean default false) → jsonb`**: `{swept, sends: [{endpoint, p256dh,
auth, ttl, payload: {title, body, tag, url, kind, alertId, renotify}}]}`. In order:

1. **Throttle:** unless `p_force`, sets `kit_push_state.swept_at` to now only if it is 2 s old or more (the row is
   made the first time); otherwise answers `{swept: false, sends: []}`.
2. **Alerts end:** a declined alert whose task is now `accepted`, `done` or `cancelled` → `accepted` / `done` /
   `cancelled`. An over-60 s alert whose task is no longer `accepted` from its `started_at` → `done`, `cancelled` or
   `released` (a give back has already ended it).
3. **Over-60 s:** every expo task of the event (not `special`) `accepted` for `alert_after_s` or more → an `overdue`
   alert (`started_at` = `accepted_at`; one per acceptance).
4. **Offers:** every task of the event `offered`, its offer not run out, never rung in this offer
   (`offer_rung_at` null or before `offered_at`) or rung 10 s ago or more → `offer_rung_at` now, `offer_rung_to` the
   picker; a send to each of the picker's subscriptions.
5. **Rang out:** every task with `offer_rung_to` set that is no longer offered to that picker → `offer_rung_to` null;
   when that picker is now paused (`active` false), one send to them.
6. **Alerts ring:** every alert that rings (choice H) and was never rung or rung 10 s ago or more → `rung_at` now,
   `rings` + 1; a send to each subscription of its recipients (choice G), each email once.

| Send | Title | Body | Tag · URL |
|---|---|---|---|
| expo offer | `New T-shirt task` | `O-0213 · Desk B. Open the app to accept: 52 s left.` | `offer-<task>` · `/v` (admin app `/admin/kit/picker`) |
| corporate offer | `New Bottle task` | `O-0012 Pinecrest Steel. Open the app to accept: 52 s left.` | as above |
| rang out | `Offer ran out: you're paused` | `Open the app and tap Start when you're ready.` | `paused-<picker>` · as above |
| declined, expo | `Declined: T-shirt task of O-0213` | `Desk B · B3. Ravi declined it: back in the queue.` (`gave it back`) | `alert-<id>` · `/v` (admin app `/admin/kit/floor`) |
| declined, corporate | `Declined: Napkin task of O-0014 Raipur Power` | `Imran declined it: back in the queue.` | as above |
| over-60 s | `Over 60 s: BIB task of O-0207` (the setting's seconds) | `Desk A · A2. Asha accepted it 1:24 ago.` | as above |

Offers and the rang-out push have TTL 30 s, alerts 60 s. Every payload has `renotify` true except rang out.

### Seen, Release, settings (choice I)

**`kit_alert_seen(p_alert uuid, p_actor text, p_label text) → jsonb`**: no such alert → `Alert not found`; already seen
→ ok, `Already seen by Desk A`; else `seen_*` set: ok, `Seen: the ringing stops`. Log `alert`.

**`kit_alert_release(p_alert uuid, p_actor text) → jsonb`**: no such alert → `Alert not found`; declined → `Only an
over-60 s alert can be released`; ended (or the task no longer `accepted` from `started_at`) → `The task has already
moved on`; else `kit_release_task(task, p_actor)`, the alert ended `released` (and seen, if it wasn't): ok, `Released:
the task goes to the next free picker`. Log `alert`.

The route checks a desk volunteer's alert is their own desk's (`<code> is at desk B: not your desk`) before either.

**`kit_alert_settings(p_event_id uuid, p_seconds int, p_admin text) → jsonb`**: null or not 20–600 → `Alert after 20 to
600 seconds`; ok, `Over-60 s alerts now come after 90 s` (`Alerts already come after 90 s`). Log `alert-settings`.

**`kit_alerts_open(p_event_id uuid, p_station text default null) → jsonb`**: the listed alerts (newest first), of one
desk when `p_station` is given: `[{id, kind, givenBack, orderId, orderCode, orderKind, company, station, hole,
taskKind, picker, raisedAt, startedAt, rings, seenLabel, seenAt, ended, ringing}]`, plus `afterS` (the setting). No
runner names.

---

### Task 1: The failing test

**Files:**
- Create: `supabase/tests/0053_alerts_and_screens_test.sql`

- [x] **Step 1: Write the test script**, in the pattern of the 0051 test (`pg_temp.chk`, `pg_temp.no`, `pg_temp.yes`,
  the live event, one `do` block, raise the report). Test rows: names starting `Test 0053`, company `Test 0053 Co`,
  desk `TY` (pigeonholes `TY1`–`TY4` small), pickers `test0053-a@test.local` and `test0053-b@test.local` (items `bib`,
  `tshirt`), desk volunteers `test0053-desk@test.local` (desk `TY`) and `test0053-deskz@test.local` (desk `TZ`), admin
  `test0053-admin@test.local`, endpoints `https://push.test/0053/<who>`. Other pickers of the event are paused, and
  `kit_push_state` is set back before each sweep (or `p_force` used). Sends are checked by the test endpoints only
  (real admins' phones may be in the answer: everything rolls back). Time passes by moving `offered_at`,
  `offer_rung_at`, `accepted_at` and `rung_at` back.

  It checks:
  1. **Shape:** role `tv` accepted in `admin_allowlist`; the columns, tables and the unique over-60 s index; the frozen
     `kit_decline_task`, `kit_release_task` and `kit_dispatch` still exist.
  2. **Subscriptions:** subscribe ok; the same endpoint under another email moves; an `http://` endpoint and app `x`
     refused; `kit_push_result` gone → deleted, 5 fails → deleted, ok → `fails` 0.
  3. **Throttle:** a sweep right after another → `swept` false; with `swept_at` 2 s back → true.
  4. **Offer rings:** an expo order at `TY` offers a BIB task to picker A: the sweep sends `New BIB task` to A's
     endpoint only, tag `offer-<task>`, body naming `O-…` and `Desk TY`; again at once (throttle set back) → no offer
     send; `offer_rung_at` 10 s back → sent again; the offer run out → no ring; accepted → no ring.
  5. **Rang out:** an offer run out and `kit_dispatch` → picker paused; the sweep sends `Offer ran out: you're paused`
     once; the next sweep sends nothing to A.
  6. **Declined:** `kit_task_decline` on an offer → `kit_decline_task`'s message, a `declined` alert (`given_back`
     false); the sweep rings the `TY` desk volunteer and the admin, not the `TZ` one; not again within 10 s; picker B
     accepts → the alert ends `accepted`, rings no more, still listed by `kit_alerts_open` until `kit_alert_seen`. A
     give back (accept, then decline) → `given_back` true, body `gave it back`. A refused decline (not the caller's
     task) writes no alert.
  7. **Corporate:** a `Test 0053 Co` order: a declined task rings the admin only (`Declined: … of O-… Test 0053 Co`);
     an accepted corporate task 2 minutes old raises no over-60 s alert.
  8. **Over-60 s:** an expo task with `accepted_at` 61 s back → one `overdue` alert, ringing `Over 60 s: BIB task of
     O-…`; a second sweep → no second alert; `kit_alert_seen` → rings no more, still listed with its `seenLabel`;
     `kit_alert_release` → the task `queued`, the picker paused, the alert ended `released`; release again → `The task
     has already moved on`; release of a declined alert refused. Another task done → its alert ends `done`. Setting
     90 s: a task 61 s accepted raises nothing; 91 s does, titled `Over 90 s`.
  9. **Settings:** 19 and 601 refused with the words; 90 ok; 90 again `Alerts already come after 90 s`.
  10. **Rights:** every new function service role only.

  Expected once the migration exists: an error that starts with `TEST REPORT: 0 failed`.

  **As written (8 Dec), it differs from the list above in these ways:** each section makes its own order (a decline
  or a lapse leaves the picker on the task's `declined_by`, so a task can't be reused), and the sections run offers,
  over-60 s (with Seen and Release), rang out, declined, corporate, settings. A helper `pg_temp.free` takes a task
  out of the way. Extra checks: a key missing, unsubscribe, an alert ringing again after 10 s, Seen of an unknown
  alert, and the 2-hour window (choice F, see Task 2).

- [x] **Step 2: Run it before the migration exists, to see it fail** (expected: `function kit_push_subscribe(…) does
  not exist` or `new row for relation "admin_allowlist" violates check constraint`). Ran on PGlite (0001–0052 + seed):
  `function kit_alert_settings(uuid, integer, text) does not exist` (the setup calls it first).

### Task 2: Migration 0053

**Files:**
- Create: `supabase/migrations/0053_alerts_and_screens.sql`

- [x] **Step 1: Write the migration:** header comment (what changes; choices A–W in short; "Safe to re-run. Service
  role only."), `begin;`, the data section, the functions, the revoke/grant loop, `commit;`.
  Done, with these beyond the plan: a third column, `kit_tasks.offer_rung_until` (when the rung offer runs out), so
  the rang-out push goes only when an offer reached its end: a picker who pauses themselves or declines gets none,
  and neither does one whose offer a supervisor releases (choice E narrowed). Over-60 s alerts start only for tasks
  accepted in the last 2 hours, so tasks left accepted before 0053 don't all ring at once. Helpers `kit_task_label`,
  `kit_picker_label`, `kit_mmss` and `kit_alert_text` (one alert's title and body, used by the sweep and the list).
  `kit_alert_release` doesn't mark the alert seen: an ended alert neither rings nor is listed.
- [x] **Step 2: Run the 0053 test on PGlite.** Expected: `TEST REPORT: 0 failed`. Fix the migration (not the test),
  unless the test is wrong against this plan; write any such case here. Prove the test can fail: a copy with one
  expected message changed gives `1 failed`.
  `TEST REPORT: 0 failed` (60 checks). One test fix on the way: its report variable `fails` clashed with the column
  `kit_push_subs.fails` (`column reference "fails" is ambiguous`), so it became `v_fails`. A copy with `next free
  picker` changed to `NEXT free picker` gives `1 failed`. No migration change.
- [x] **Step 3: Run the earlier tests that still run**: 0030, 0035, 0037, 0038, 0040, 0042–0052. Expected, as after
  0051: 0030 = 9 failed, 0035 = 4, 0042 = 1, 0046 = 2 (the same checks by name), the rest 0. 0032, 0033 (decline and
  roles) and 0047 (decline and release) matter most. Write any change here with the reason.
  As after 0051: 0030 = 9, 0035 = 4, 0042 = 1, 0046 = 2, the same checks by name; 0037, 0038, 0040, 0043–0045,
  0047–0050, 0052 = 0. 0051 = 0 alone (with and without 0053) and in one batch run, but 2 failed (`undo: the kits
  back in the box`, `undo: the SUPERHERO BIBs back`) in two batch runs: PGlite's clock moves in 1 ms steps, the test's
  KID-TX and BAG-TX refills can fall in the same millisecond, and `kit_refill_undo`'s tie-break (`id desc`, a random
  uuid) then picks either. Not 0053's doing (a debug copy showed the two times); production Postgres has microsecond
  steps. 0032 = 5 and 0033 = 7 failed, before and after 0053, the same checks by name (0047 changed the
  decline and the picker items: 0032's `decline time recorded` is the older issue that 0047's decline sets no
  `declined_at`, so a decliner can be offered the task again at once).
- [x] **Step 4: Run the migration twice** to prove it re-runs, then the 0053 test again: `0 failed`. Both runs ok,
  then `TEST REPORT: 0 failed`.

### Task 3: Push plumbing

**Files:**
- Modify: `package.json`, `package-lock.json`, `next.config.ts`, `.env.local` (not committed)
- Create: `public/sw.js`, `src/lib/push.ts`, `src/lib/push-client.ts`, `src/app/api/admin/push/route.ts`

- [x] **Step 1: Packages and keys.** `npm i web-push` and `npm i -D @types/web-push`. Generate the VAPID pair with
  `npx web-push generate-vapid-keys --json` piped straight into `.env.local` (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`,
  `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=https://tgcg.run`) by a small script, so the private key is never printed.
- [x] **Step 2: `public/sw.js`.** `push`: parse the payload, `showNotification(title, {body, tag, renotify,
  requireInteraction: true, vibrate, icon, badge, data: {url, alertId}, actions: alertId ? [{action: 'seen', title:
  'Seen'}] : []})`, then `postMessage({type: 'push', kind})` to the open windows of its scope (they poll at once).
  `notificationclick`: `seen` → `fetch('/api/admin/push', {method: 'POST', credentials: 'same-origin', body: {action:
  'seen', alertId}})` and close; else focus a window of the scope (navigate it to `url`) or `openWindow(url)`.
- [x] **Step 3: `next.config.ts`:** the `/sw.js` headers of the file map.
- [x] **Step 4: `src/lib/push.ts`** (server only): `webpush.setVapidDetails` once from env (no keys → `pushReady`
  false and every send skipped); `pushSweep(eventId)` calls `kit_push_sweep`, sends all in parallel
  (`Promise.allSettled`, urgency `high`, the send's TTL), sorts the endpoints into ok / gone (404, 410) / failed, and
  calls `kit_push_result`. Errors are logged, never thrown (it runs in `after()`). `sendTestRing(email)`: one
  `Test ring` / `Alerts work on this phone.` to the email's subscriptions.
- [x] **Step 5: `src/lib/push-client.ts`:** `registerSw(scope)` (`/sw.js`, `updateViaCache: 'none'`),
  `alertsState()` (`unsupported` / `ios-too-old` / `not-installed-ios` / `default` / `denied` / `granted-off` / `on`),
  `turnOnAlerts(app)` (permission after a tap, `pushManager.subscribe({userVisibleOnly: true, applicationServerKey})`,
  POST `subscribe` with `deviceLabel()`), `closeOldNotifications()`.
- [x] **Step 6: `/api/admin/push`** (any signed-in role, `getAdminSession`): `subscribe` (`endpoint`, `keys`, `app`,
  `device`; zod), `unsubscribe`, `test`, `seen` (`alertId`: the expo route's alert rules: a desk volunteer's own desk
  only).

  As written (8 Dec): `web-push` is pinned to **3.6.7**: npm's newest, 4.0.0 (6 Nov 2026, ESM only), is a month old
  and alone in its major; 3.6.7 has been stable since Jan 2024 and matches `@types/web-push`. The keys went into
  `.env.local` by a script that printed only the names. `/sw.js` also gets a `Content-Security-Policy` of `'self'`.
  The Seen rule (`alertRefusal`) and the Seen label (`seenLabel`: `Desk A`, or the name) live in `push.ts`, for this
  route and the expo route. Every route answer before 0053 is applied reads `Run migration 0053 first`.

### Task 4: The routes

**Files:**
- Modify: `src/app/api/admin/kit/expo/route.ts`, `src/app/api/admin/kit/corporate/route.ts`

- [x] **Step 1: The sweep:** both routes, after any action with an event id, `after(() => pushSweep(eventId))`.
- [x] **Step 2: expo route:** `decline` calls `kit_task_decline`. New `alert-seen` (`alertId`), `alert-release`
  (`alertId`) for admins and desk volunteers (their desk's only), `alert-settings` (`seconds`, admins), `tv-board`
  (role `tv` and admins; `loadTvBoard`). `desk-board` answers the desk's `kit_alerts_open`. `create-order`: a
  `support` refusal writes the `sent-to-support` log row.
- [x] **Step 3: corporate route:** `corp-board` (admins; `dispatch` then `loadCorpBoard`).

  As written (8 Dec), Steps 1-2: `tv-board` also runs `dispatch` (the TV polls all day, like the floor board).
  `decline` falls back to 0047's `kit_decline_task` if `kit_task_decline` is missing. Step 3 comes with Task 11.
  As written (8 Dec), Step 3: `corp-board` also answers `kit_alerts_open` and the server time, like `floor-board`.

### Task 5: Role `tv` and alerts per volunteer

**Files:**
- Modify: `src/lib/admin-auth.ts`, `src/app/api/admin/volunteers/route.ts`, `assets/VolunteersCard.tsx`,
  `src/app/(app)/v/page.tsx`, `src/app/(app)/v/VolunteerApp.tsx`

- [x] **Step 1:** `tv` in `AdminRole`, `VOLUNTEER_ROLES` and the volunteers route's enum; the role select reads
  **TV screen**. The `tv` role is allowed `tv-board` only.
- [x] **Step 2:** the Volunteers card shows `Alerts on: 2 phones` (device labels in the tooltip) or `Alerts off`
  (choice V).
- [x] **Step 3:** `/v` for role `tv` renders `TvScreen` alone (no header, gate or tabs). The admin preview switcher
  gets **TV**.

  As written (8 Dec): the Volunteers card's new **Alerts** column: `Alerts on: 2 phones` (green, devices in the
  tooltip), `Alerts off` (orange for pickers and desk volunteers, grey for the rest), `Not needed` for the TV. The
  `tv` role is refused every action but `tv-board`, Super user or not. An admin previewing the TV in `/v` gets a
  **Back to the volunteer app** link.

### Task 6: Install step and Turn on alerts

**Files:**
- Modify: `src/components/ds/InstallPrompt.tsx`, `src/app/(app)/v/VolunteerApp.tsx`,
  `src/app/(app)/admin/(protected)/AdminShell.tsx`
- Create: `src/app/(app)/v/AppGate.tsx`

- [x] **Step 1: `InstallPrompt` `required`:** full screen, no close button, and two more cases: an in-app or
  non-installing browser (`Open this link in Chrome (Android) or Safari (iPhone)`, **Copy link**), and an Android
  phone with no install button yet (`Tap ⋮ in Chrome, then Install app`). The snooze is ignored in this mode.
- [x] **Step 2: `AppGate`** (choice K, L), wrapped around the volunteer app's screen: phone in a tab → the required
  install card; installed → the Turn on alerts card (blocking for pickers and desk volunteers, **Not now** for the
  rest, `ios-too-old` lets through with its words); alerts on → the screen. The service worker is registered for
  `/v` on every load; old notifications are closed. A super user's Support desk tab sits behind the same gate.
- [x] **Step 3: Admin app:** registers `/sw.js` for `/admin`; the Turn on alerts card (with **Not now**, 7 days) under
  the install banner; the existing banner unchanged.

  As written (8 Dec): `useInstallStep` (exported with `InstallPrompt`) says whether the step stands; on Android a
  phone that ran the app installed is remembered, so Chrome later says `Open TGCG Crew from your home screen` (with
  the menu steps in case it was removed). In-app browsers are told apart by their user agent (Instagram, Facebook,
  Line, Snapchat, the Google app, Android web views); WhatsApp on an iPhone opens Safari's own view, which can't be
  told apart: there the iPhone steps show. Admins skip the gate in `/v`. Pushes go only to pickers, desk volunteers
  and admins, so the other roles' card says `Your phone can ring when a task needs you.` with **Not now**. The admin
  card shows nothing where the browser can't get alerts.

### Task 7: The picker rings

**Files:**
- Modify: `kit/expo-client.ts`, `kit/picker/PickerStation.tsx`

- [x] **Step 1:** `useRinging(on)`: `chime()` and `navigator.vibrate?.([300, 150, 300])` every 2 s while `on` and the
  page is visible. `useWakeLock(on)`: `navigator.wakeLock.request('screen')` while `on`, again when the page becomes
  visible.
- [x] **Step 2:** the offer card rings until Accept or Decline (or the offer goes); Active keeps the screen awake. A
  `push` message from the service worker polls at once. Accept and Decline close the offer's notification.

  As written (8 Dec): the old one-off chime on a new offer is replaced by the ringing (which starts at once). Any
  offer notification closes when the screen next shows no offer; **Start** closes the `you're paused` one.

### Task 8: The desk's alerts

**Files:**
- Modify: `kit/desk/DeskStation.tsx`

- [x] **Step 1:** above the desk board, each listed alert of the desk: red card, the title as the push's, `Ravi
  declined it: now with the next picker` / `Asha accepted it 1:24 ago` (live), **Seen** (outline) and, on an over-60 s
  alert, **Release** (dark, inline confirm `Release the BIB task of O-0207? Asha is paused and the next picker gets
  it.` **Yes, release** / **Keep waiting**). It rings (choice D's `useRinging`) while any alert of the desk rings; a
  seen over-60 s alert stays with `Seen by Desk A` until it ends.

  As written (8 Dec): the cards are `kit/AlertCards.tsx`, shared with the floor board (Task 10). A declined alert
  reads `Ravi declined it: back in the queue` until the task is accepted again, then `now with the next picker`.
  Seen and Release close that alert's notification on this device.

### Task 9: The TV

**Files:**
- Create: `kit/tv/page.tsx` (admins), `kit/tv/TvScreen.tsx`
- Modify: `src/lib/expo.ts` (`loadTvBoard`)

- [x] **Step 1: `loadTvBoard(eventId)`** (choice P): `{now, avgToday, picking: [bib], ready: [{bib, desk}], done:
  [{bib, took}]}`, expo orders only, BIB numbers and desks only.
- [x] **Step 2: `TvScreen`:** the mockup's layout at 1920 × 1080 and 1280 × 720 (no scrolling; overflow → `and 4
  more`), every text as drawn in English and Hindi, the amber band, polls every 5 s (which also runs the sweep),
  wake lock, **Full screen** (hidden once full screen). A new BIB in Ready gets a short highlight.

  As written (8 Dec): `loadTvBoard` lives in its own `src/lib/tv-board.ts` (not `expo.ts`). Today's average is the
  mean of today's (IST) handed-over expo orders, read at most once a minute per server. The stage is the mockup's
  1920 × 1080, scaled to the screen. Ready shows 8 at a time; more turn pages every 8 s (`1 / 2`), so no BIB is
  hidden. After 15 s without an answer: `No connection: the board isn't updating`. Browser check in Task 13.

### Task 10: The Expo floor board

**Files:**
- Modify: `kit/floor/page.tsx`, `kit/floor/FloorBoard.tsx`, `src/lib/expo.ts` (`loadFloorBoard`)
- Create: `kit/floor/BoardShell.tsx`, `kit/floor/AlertSettings.tsx`

- [x] **Step 1: `loadFloorBoard`** grows to the mockup: the 6 figures; per desk (people on it, picking, ready, handed
  over, pass to handover, ready the longest, pigeonholes free small/large, kit and SUPERHERO stacks, sent to support
  desk today, its note); per picker (items, now with time, order and desk, done today, average pick, declined today,
  `Offer rang out at 11:20` when paused); orders oldest first with each task's state; floor counts with their refill
  box; desk stacks; recent refills; the last hour's 8 figures; `kit_alerts_open` plus the board's own alerts.
- [x] **Step 2: `BoardShell`:** the 1440 × 900 frame (full height, no page scroll at 1440 × 900 and above), header,
  Expo / Corporate switch (`?board=corporate`), the 6 figures, the sub-page tabs with count badges (red name when it
  has any), polling every 3 s.
- [x] **Step 3: `FloorBoard`:** the six sub-pages as drawn. Needs attention: red first, Seen and Release (inline
  confirm as Task 8), a chime when a new red alert appears. In progress pages 8 orders at a time. **Alert settings**
  (`AlertSettings.tsx`, admins): `Alert when an expo task isn't done … seconds after it is accepted` (20–600), Save.
  **Open TV screen** opens `/admin/kit/tv` in a new tab.

  As written (8 Dec): `loadFloorBoard` gained only each order's BIB numbers; the rest is `loadFloorExtra` in a new
  `src/lib/floor-board.ts` (per desk, per picker, refill boxes, recent refills, the last hour), whose day figures are
  read at most every 20 s per server. A paused picker reads `Paused`: `Offer rang out at 11:20` can't be shown, as
  nothing records an offer that runs out (`offer_rung_to` is cleared). `Accepted first time` = the hour's accepted
  expo tasks with no decline alert. The board's own issues stay (special tasks, stuck with no over-60 s alert,
  queued waiting, ready not collected, low floor stock with its refill box, empty bins, no free pigeonhole) and have
  no Seen. Corporate alerts show on the Corporate board only. The floor page drops its page header: `BoardShell`
  draws it. Browser check in Task 13.

### Task 11: The Corporate board

**Files:**
- Create: `src/lib/corp-board.ts`, `kit/floor/CorpBoard.tsx`

- [x] **Step 1: `loadCorpBoard`** (choice R, T): the figures; alerts (declined from `kit_alerts_open`, no picker,
  shorts with no top-up); orders (Pack first first, then oldest) × items BIB, T-shirt, Bag, Bottle, Napkin, Bib clips,
  SUPERHERO with packed, due and who (`Ravi · box 9`, `Queued`, `Offered to Kunal`, `Declined: queued`, `No picker`,
  `Done`, `Short 20: top-up?`), boxes and zones; pickers with their step; the last 12 corporate `kit_log` rows with
  the actor's name; the zones; kits made of the need, the open build, kit boxes at Kits, inbound put away and waiting,
  Retail need met, print stations.
- [x] **Step 2: `CorpBoard`:** the six sub-pages as drawn, in `BoardShell`. **Pack first order** opens the Kit page's
  corporate orders; **Make top-up** the order there; **Volunteers** Configuration → Volunteers.

  As written (8 Dec): the figures, the alerts and the badges are worked out on the screen from the board.
  Runners = BIBs + SUPERHERO BIBs due. Handed-over orders come last. The Just done feed reads `kit_log` (orders
  made, whole boxes, BIBs, close, manifest check, drop, zone taken, task done, order ready, handover, short, top-up,
  Pack first marked, kit build done); the handover row stops before the receiver, so no name or mobile shows.
  Volunteers by picker name or user ID, anyone else as `Admin`. A paused picker shows only if they packed or
  declined today. The day figures (boxes and items per picker, declines, kits, inbound, print) are read at most every
  20 s per server. The Kit page's corporate orders got anchors (`#corporate-orders`, `#order-O-0011`, scrolled to
  once the orders load). Browser check in Task 13.

### Task 12: App checks

- [x] **Step 1:**
```bash
cd "e:/GitHub/Cloned Repo/TGCG"
npx tsc --noEmit
npx eslint <every changed or new file> --max-warnings=0
npx next build --webpack
```
Then `grep -rn "kit_decline_task\|VAPID_PRIVATE_KEY" src public` and check each hit is `push.ts` or a comment.

  As run (8 Dec): tsc clean, eslint clean on the 35 changed or new files, `next build --webpack` built. The grep finds
  `push.ts` (the key, read from the env) and the expo route's `decline` falling back to `kit_decline_task` when
  `kit_task_decline` is missing (Task 4); no key in a file. `.env.local` is git-ignored.

### Task 13: Browser checks (local, prod data)

Use `localhost`, not `127.0.0.1`. Production data is read only through the app's own API. Test rows are named so
they can be found and deleted. Mock the OTP routes. Desktop Chrome on `localhost` takes web push, so the whole loop can
run before the deploy.

- [ ] **Step 1 (before 0053 is applied):** the boards, the TV, the picker and the desk load and say "Run migration
  0053 first" where they need it, not a crash.

  As run (9 Dec, 0053 already applied, so Step 1 is moot): read-only checks in a separate Chrome (the Playwright
  browser was held by another session), signed in as admin. Both boards load at 1440 × 900 with every sub-page,
  no console errors; each page scrolls inside the board. The page itself scrolls only by the Install and Turn on
  alerts cards (172 px), which leave once dismissed or on. The TV renders scaled, over the admin frame. Two fixes:
  `elapsed()` read `9724:10` for stock low since setup: it now reads `1:12:40` past an hour and `6 d 18 h` past a
  day (every kit screen uses it); desk volunteers and pickers on Google accounts showed their full email on the
  boards: now the name before the @.
- [x] **Step 2 (after the user applies 0053; Task 14), with the user's yes before any write:**
  1. Alerts on: the admin app's card turns alerts on in this browser; **Send a test ring** arrives.
  2. Offer: a test picker (`Test 0053 …`, items BIB) signed in at `/v` in a second browser profile with alerts on, its
     tab hidden; a test expo runner ordered at a desk: the offer notification arrives and comes again ~10 s later;
     in the tab, the offer card chimes until Accept.
  3. Decline: Decline → the desk volunteer's screen and the admin's floor board show it, the admin browser rings;
     another picker accepts → the ringing stops, the board keeps it until Seen.
  4. Over-60 s: Alert settings 20 s; accept and wait → the alert rings; Seen (the ringing stops, the card stays
     `Seen by …`), then Release (inline confirm) → the task goes to the next picker, the slow picker's screen says
     they are paused (no push: choice E covers offers only). Settings back to 60.
  5. TV: `/admin/kit/tv` shows the test BIB in Being picked, then Ready with its desk, then Collected with its time.
  6. Boards: each sub-page of both boards at 1440 × 900 with no page scroll; badges red where something waits.
  7. Install step: a phone-sized context (touch, 390 × 844) at `/v` shows the full-screen install card with no close.

  As run (9 Dec, on prod, the user's yes): one Chrome on `localhost`, the admin on `localhost:3000` and the test
  picker test0053a on `picker.localhost:3000` (its own cookies; an Incognito window can't allow notifications at
  all). Runner "Test 0053 Runner" (Other, BIB 30001, TGCG-3651) ordered at desk C as O-0057.
  1. Admin and picker: alerts on, test ring arrived through FCM ("Alerts work on this device.").
  2. Offer push `New BIB task · O-0057 · Desk C. Open the app to accept: 60 s left.` (no runner name); card counts down.
  3. Decline: the admin got `Declined: BIB task of O-0057 · Desk C · C1. test0053a declined it: back in the queue.`;
     the floor board and desk C list it. With one active BIB picker, 0050's dispatch offered it straight back to
     the same picker, who accepted (test0053b was not needed): the offer notification closed, the alert stopped
     ringing and stayed as `Now with the next picker` until Seen at desk C. Seen at the desk closed its notification.
  4. Settings 20 s: `Over 20 s: BIB task of O-0057 … accepted it 0:28 ago` rang; Seen → `Seen by <admin>`; Release →
     inline `Yes, release / Keep waiting` → `Released: the task goes to the next free picker`, the picker saw
     `You were paused`. Settings back to 60. One fix: the two boards' Seen and Release didn't close the alert's
     notification on that device (the desk's did): both now call `closeNotifications("/admin", "alert-<id>")`.
  5. TV: 30001 in Being picked → `Ready: collect now · Desk C` → `Collected · in 3 min 58 s`; no names.
     The desk handover takes the runner's ticket QR (TGCG-3651), not the BIB (0051's rule).
  6. Boards: checked in Step 1; after the loop the Expo board had no pushed alerts left and the admin tray was empty.
  7. Install: 390 × 844 touch at `/v`: the full-screen `Install TGCG Crew` card, one `Install app` button, no close,
     no scroll.
  Wording (the user, 9 Dec): after a Decline the picker's toast said `Sent to another picker` and the alert `Now with
  the next picker`, even when dispatch gave the task back to the same picker. Now the toast says `Declined: back in
  the queue` (the expo route rewrites the frozen functions' message; Give back says `Given back: back in the queue`),
  and an alert whose task was taken again says `Taken again`.
- [x] **Step 3: Clean up:** a SQL block for the user, written at the time with the codes made: test orders (as
  0051's cleanup), alerts, subscriptions of test emails, the test runners through `delete_registration`, the test
  volunteers. A check query follows.

  As written (9 Dec): one guarded DO block (O-0057 and its tasks, lines and alerts; TGCG-3651 through
  `delete_registration`, BIB 30001 back to the Other pool; booking TGCG-G-3413; test0053a/b allowlist, kit_pickers,
  sign-in accounts and push subscriptions; the test browser's admin subscription by its endpoint) and a check query.
  Dry run on PGlite with seeded rows: every count as expected, unrelated rows kept, a second run stops. Run by the
  user on 9 Dec.

### Task 14: Production (the user)

- [x] **Step 1:** the user applies 0053. Expected: `Success. No rows returned`.
- [x] **Step 2:** the user runs the 0053 test. Expected: `TEST REPORT: 0 failed`.
- [x] **Step 3:** the VAPID keys in Vercel (Production, Preview, Development): the user adds the three variables from
  `.env.local` in the Vercel dashboard, or Claude does with `vercel env add` on the user's yes (the private key piped
  from the file, never shown).

  As run (9 Dec): Claude added all three with `vercel env add` on the user's yes, each value piped from `.env.local`
  and never shown (Production and Preview store them as Secret; Development as Config).

  0053 drops nothing. Applied before the push, the live app is unchanged: declines still call `kit_decline_task`
  (no alert rows), and nothing calls the sweep.

### Task 15: Phones (after the deploy, with the user)

- [ ] **Step 1: Android** (Chrome): install from `/v`, sign in, turn alerts on, test ring; lock the phone; an offer
  rings and vibrates every ~10 s; Seen from the notification on a desk alert.
- [ ] **Step 2: iPhone** (iOS 16.4+, Safari): the install card's steps, sign in again inside the app, turn alerts on,
  test ring; locked, an offer rings (sound, no vibration). Note what the phone did.
- [ ] **Step 3:** the TV signs in as the `tv` volunteer and stays on for an hour with the screen awake.

### Task 16: Event checklist (the user, before 17 Dec)

- [ ] Print one notice per desk and put it up at the desk: **"No change once an order is created. Need a change? Go to
  the Support desk."** / **"ऑर्डर बनने के बाद कोई बदलाव नहीं। बदलाव चाहिए? सपोर्ट डेस्क पर जाएँ।"** (the user checks
  the Hindi). The support desk's Cancel order and Change kit stay as they are.
- [ ] Every picker and desk phone: the app installed, alerts on (Configuration → Volunteers shows `Alerts on`), a test
  ring heard. iPhones on iOS 16.4 or later, silent switch off, Focus off. Android: battery saver off for Chrome,
  Chrome's notifications allowed with sound.
- [ ] The TV on all day (it keeps the alerts and offers ringing; choice C), and the floor board open on the
  supervisor's laptop.
- [ ] A `tv` volunteer made in Configuration → Volunteers and signed in on the TV.

### Task 17: Spec and memory

- [x] **Step 1:** `docs/inventory-and-corporate-orders-design.md`: status line (0053 live), section 16 part 4c links
  this plan, section 14 lists role `tv`, section 15 lists `kit_push_subs`, `kit_alerts`, `kit_push_state` and the new
  columns.
- [x] **Step 2:** update the backlog memory: 0053 status.

### Task 18: Commit and push (on the user's go-ahead only)

- [x] **Step 1: Commit**: the migration, the test, this plan, the spec, `package.json`, `package-lock.json`,
  `next.config.ts`, `public/sw.js` and every changed `src/` file by path (not `.env.local`, `.taste-skill/` or
  `shots/`). Message `0053: alerts and screens: web push offers and alerts, install and alerts steps, TV, floor and
  corporate boards`, with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- [x] **Step 2: Push** (deploys production, after Task 14 Step 3): `git fetch`, rebase if the teammate pushed, then
  `GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never timeout 45 git push origin main`.
- [x] **Step 3: After the deploy:** on www.tgcg.run, `/sw.js` is served with no-cache, the floor board and the TV load,
  with no write. Then Task 15.

  As run (9 Dec): committed 77fdd3e, pushed 6f3a3cc..77fdd3e, deploy Ready in about a minute. On tgcg.run:
  `/sw.js` 200 with `no-cache, no-store, must-revalidate`; the floor board shows Turn on alerts and its bundle holds the
  public key; the Corporate board and the TV load.

## Schedule

| Day | Work |
|---|---|
| 8 Dec | This plan (approval) |
| 9 Dec | Tasks 1–2 (test and migration on PGlite); the user applies 0053 and runs the test (Task 14 Steps 1–2); Task 3 |
| 10 Dec | Tasks 4–8 |
| 11 Dec | Tasks 9–11 |
| 12 Dec | Task 12; Task 13 with the user; fixes; cleanup |
| 13 Dec | VAPID keys in Vercel (Task 14 Step 3); Tasks 17–18 (deploy); Task 15 on real phones |
| 14 Dec | Fixes from the phones; Task 16 starts (phones set up as volunteers arrive) |
| 15 Dec | **0053 live** (the target) |
| 15–16 Dec | Rehearsal |
