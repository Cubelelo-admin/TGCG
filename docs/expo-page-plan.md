# Expo page (and 0057) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The retail expo flow leaves Kit for its own admin page, **Expo** (`/admin/expo`), with three tabs in the URL (Overview, Orders, Support). The support desk and special tasks move into Support. The support desk can no longer hand a kit over (Mark collected goes); it gets **Resend QR link** and **Print QR**. **Change kit** gets the mockup's rules: BIB fixed, rows that come and go, live free counts, struck-through add chips. The Expo counter is dropped. Migration **0057** makes a saved Change kit **hold** its extra items until the runner's order is made.

**Architecture:** One server page reads `?tab=` (and each tab's own params), loads only that tab's data from a new `src/lib/expo-page.ts`, and renders one tab component, as `inventory/page.tsx` does. Overview is a server component with links only. Orders is server-rendered, with a small client part for the desk picker and the open order's Cancel. Support mounts the moved support desk (`kit/exceptions/*` → `expo/support/*`), whose switch view lives in the URL on the admin page and in state on `/v`. Writes use the existing expo API actions, plus two new ones (`support-resend-qr`, `support-print-qr`). On success the client calls `router.refresh()` or reloads its list, as today. 0057 replaces three functions and adds one helper: no new table or column.

**Tech Stack:** Supabase Postgres (plpgsql and SQL functions, service-role RPCs), Next.js 16 App Router (`searchParams` is a Promise; `redirect` from `next/navigation`; `useSearchParams` in the admin shell, whose layout is dynamic), React client components, Tailwind v4, Dock design system (`@/components/ds`), zod, `qrcode`.

**Spec:** `docs/expo-page-design.md` (approved 10 Dec 2026, every recommended answer). Mockup (read only, never publish): artifact slug `8f5fee06-3995-4922-9752-6d30329fe352` (Overview, Orders, Support boards).

**Testing note:** no JS test runner (the user does not want one). SQL: the 0057 test runs on PGlite first (0 failed), then the user applies 0057 and runs the test on production. App: `npx tsc --noEmit` and targeted `npx eslint --max-warnings=0` per task, then `npx next build --webpack`, then read-only browser checks on `http://localhost:3000` (the **production** database: no Save kit, Cancel, Close remark, Resend or Print without the user's yes).

**Commits:** one commit at the end (Task 13), only after the user's yes. Never stage `.env.local`, `.taste-skill/`, `shots/` or `.playwright-mcp/`.

---

## Ground rules (read first)

- Windows; Git Bash and PowerShell. Every file this plan touches is LF: keep it LF (edit with the Edit tool, or Python with `newline=''` and `PYTHONUTF8=1`).
- Migrations 0001–0056 and their tests are frozen: never edit them. 0057 replaces functions with `create or replace`. A frozen test that pins what 0057 changes fails there by design; Task 2 lists every such check in 0057's header, as 0055 did.
- The user applies migrations and runs tests and cleanup SQL **by hand** in the TGCG Supabase SQL editor. Never use the Supabase MCP.
- SQL dry runs use PGlite (no Docker). The runner from the 0056 session is at `C:\Users\USER\AppData\Local\Temp\claude\s\582537231373\scratchpad\pg` (`run2.mjs`, `seed.sql`, `rt.sh`, `node_modules` with `@electric-sql/pglite`). Copy it into this session's scratchpad (or rebuild it: `npm i @electric-sql/pglite`; `run2.mjs` stubs `auth`, `storage` and the roles `anon`, `authenticated`, `service_role`, loads pgcrypto, applies every migration in order (or up to `MAX=00NN`), then each extra file; the seed is 0050's: 52 paid runners, 40 expo and 12 corporate, plus 3 expo children).
  ```bash
  node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "<test file>" 2>&1 | grep "TEST REPORT\|FAIL\|^== "
  ```
- Next.js 16: before writing a route or page, read `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/page.md` (`searchParams` is a Promise) and `.../04-functions/redirect.md` (`redirect` throws; outside `try`).
- **Privacy:** no runner names or mobiles on the Overview and Orders tabs, the floor board, the TV, picker, labels, manifests or handover screens. The support desk shows names and masks mobiles for super users, as today. Kit log lines written by the support desk may carry the runner's name (they are shown only on the support desk's Recent changes).
- No `window.confirm`: every destructive step confirms inline (`InlineConfirm` or the card's inline panels). Codes are never monospace (drop `font-mono` in every file this plan moves or rewrites). Never change prices or tax.
- Production writes (browser checks, cleanup) only after the user's yes. Commit and push only on the user's go-ahead.

## Choices this plan makes

Each one is a detail the spec leaves open. Approving the plan approves these.

| | Choice | Why |
|---|---|---|
| A | **The held count** (`kit_expo_held(event, item, size)`): over the event's paid expo runners with a saved kit (`kit_items` not null), not collected (`kit_reg_collected`), and in no open order (`picking` or `ready`, the runner a key of `bags_by_runner` or on a line not cancelled): the sum of `max(saved − usual, 0)` for that item and size. `kit_expo_stock` gains `held`, and `free = max(floor + boxes − open − held, 0)`. | Spec 7.1–7.2: held until the order is made; back on cancel (the order is no longer open); ends on collect or back to usual (`kit_items` null). No new table: it is read from what is already stored. |
| B | **"Not enough" names the held items only when there are some:** `Not enough T-shirt L: 0 free (floor 1 + boxes 0 − 0 for open orders − 1 held by saved kits); this kit needs 1 more`. With nothing held the message is 0051's word for word. | The 0051 test pins the message without a hold. |
| C | **Lock order in `kit_support_kit_save`:** read the runner's event (no lock), take `kit_support:{event}`, then lock the runner's row. `kit_desk_order` takes the same lock first thing. | Spec 7.4–7.5. Both now take the advisory lock before any row lock. |
| D | **BIB on the server:** a save (not Back to the usual kit) whose BIB differs from the usual kit's is refused with `The BIB is set in Edit registration`, after 0051's item checks. | Spec 7.6. |
| E | **The frozen 0051 test changes by design:** its runner X saves `T-shirt L × 2` over a usual M, which 0057 holds. Its checks from "stock: a Corporate box doesn't count while the company packs" on see 2 fewer L. Task 2 runs every frozen test before and after 0057 on PGlite and writes the exact list into 0057's header. | 0055 did the same for its by-design failures. |
| F | **Recent changes shows the support desk's changes too:** `getRecentExceptions` reads `action in ('exception', 'support')` or `ok = false` (today: exceptions and rejected scans only). Its card title stays "Recent changes and rejected scans". | Kit changes, Close remark, Resend and Print log `support` lines; without this the Print log the spec promises would show nowhere. |
| G | **Collected** (Overview, by category, Desks): a runner is collected when they are a key of a **fulfilled** expo order's `bags_by_runner` (every runner of an order is, since 0038). Per hour and in the last hour: by the order's `fulfilled_at`, counting runners. | One read of the event's expo orders serves Overview and Orders. Pre-0030 expo bags no longer exist. |
| H | **Orders reads every expo order of the event once and filters on the server** (code, BIB or pass code, desk, status; 50 a page). A BIB or pass-code search finds the runner, then the orders holding them. The status counts follow the search and desk filters. | A runner with only a kit is in no line, only in `bags_by_runner`, which PostgREST can't search by key. A few thousand orders at most. |
| I | **Resend QR link** (`support-resend-qr`): a new `resendWhatsAppConfirmation(id)` in `lib/notify.ts` sends only the WhatsApp half of `notifyRegistrationPaid` and returns whether it went. No mobile: `No mobile on the registration: nothing sent`. A failed send: `WhatsApp didn't send: try again in a minute`. Logged only once sent. | Spec 6.2: WhatsApp only, the registered mobile only. |
| J | **Print QR** (`support-print-qr`): reason 3–200 characters. The server writes the log line first (`QR printed: {name} (BIB …) · {reason}`); if that fails, nothing is returned. Then it answers the sheet: QR (data URL of the pass code), pass code, BIB, category, event name, event date, printed-at time. The client shows the A6 sheet in a modal with **Print** (`window.print()`, `@page { size: A6; margin: 8mm }`, only the sheet visible in print). | Spec 6.3 and 8 (build question 2). |
| K | **Header date** on Expo: today's date in India ("Thu 18 Dec"), as every Overview figure is today's. | The expo day is not the race date (`event_date`). |
| L | **Order-mode editor** (special tasks' Edit order): the new row look and add chips; a T-shirt size at 0 loses its row there too; BIB and Kit bag keep their steppers; no free counts. | Spec 5.9. |
| M | **The Change kit's live free count** = the server's free − (this change − the kit the runner had when the editor opened), per item and size. + is disabled when it would go below 0, and at the limits (5 T-shirts in all, 5 kits, 5 SUPERHERO BIBs). | Spec 5.4–5.6. The server checks the same thing against the kit before the change. |

---

## File map

Paths are relative to `src/app/(app)/admin/(protected)/` unless they start with `src/`, `supabase/` or `docs/`.

| File | What |
|---|---|
| Create `supabase/tests/0057_saved_kit_hold_test.sql` | Task 1: guarded, rolled back, `TEST REPORT: N failed` |
| Create `supabase/migrations/0057_saved_kit_hold.sql` | Task 2: `kit_expo_held`; replaced `kit_expo_stock`, `kit_desk_order`, `kit_support_kit_save`; rights |
| Modify `src/lib/support-shared.ts` | `StockNumbers.held`; `SupportRunner.usualBib`; `QrSheet` type |
| Modify `src/lib/support.ts` | `usualBib` in `toSupportRunners` |
| Modify `src/lib/notify.ts` | `resendWhatsAppConfirmation` |
| Modify `src/lib/kit.ts` | `getRecentExceptions` reads `support` too; `lookupRunner` (and its type, if unused) deleted |
| Modify `src/app/api/admin/kit/expo/route.ts` | `support-resend-qr`, `support-print-qr`; `support-collect` gone |
| Modify `src/app/api/admin/kit/route.ts` | `lookup`, `collect`, `desk-collect` gone |
| Create `src/lib/expo-page.ts` | Loaders: `loadExpoHeader`, `loadExpoOverview`, `loadExpoOrders`, `loadExpoOrder`; types |
| Create `expo/tabs.ts` | `TABS`, `VIEWS`, `STATUSES`, `parseTab`, `parseView`, `parseStatus`, `expoHref` |
| Create `expo/page.tsx` | Server: header, tab bar with badges, per-tab loading |
| Create `expo/OverviewTab.tsx` | Four figures, Collections per hour, Ready for the expo, Desks, By race category |
| Create `expo/OrdersTab.tsx`, `expo/OrderFilters.tsx`, `expo/OrderPanel.tsx` | The list (server), desk picker and search (client), one order with Cancel (client) |
| Create `expo/SupportTab.tsx` | Server: the log rows and switch counts, mounts `SupportDesk` |
| Move `kit/exceptions/*` → `expo/support/*` | `git mv`; `ExceptionsDesk.tsx` → `SupportDesk.tsx`; `page.tsx` stays behind as a redirect |
| Modify `expo/support/SupportDesk.tsx` | The switch: four views (admin, URL) or two (`/v`, state); master-detail Search |
| Modify `expo/support/RemarksList.tsx` | Master-detail: rows left, the card right; the summary line |
| Modify `expo/support/SupportRunnerCard.tsx` | Resend QR link, Print QR; Mark collected gone; Cancel order reachable from Change kit |
| Create `expo/support/QrSheet.tsx` | The printable A6 sheet in a modal |
| Modify `expo/support/ChangeKit.tsx` | Save kit / Back to the usual kit / Back; the "Cancel O-xxxx first" panel with Cancel order |
| Modify `kit/ItemEditor.tsx` | Section 5's rows, fixed BIB line, live free counts, add chips |
| Move `expo/support/CorpHeroes.tsx` → `kit/CorpHeroes.tsx` | Beside Corporate orders on the Kit page |
| Rewrite `kit/exceptions/page.tsx`, `kit/special/page.tsx`, `kit/counter/page.tsx` | Redirects |
| Delete `kit/counter/CounterStation.tsx` | The Expo counter |
| Modify `AdminShell.tsx` | NAV: Expo (Desk, Support desk) between Inventory and Kit; query-aware match |
| Modify `kit/page.tsx` | Corporate only: three buttons and the Expo runners figure gone; CorpHeroes card |
| Modify `src/app/(app)/v/VolunteerApp.tsx` | Imports `SupportDesk` from the new place, `surface="volunteer"` |

---

### Task 1: The 0057 test (write it first)

**Files:**
- Create: `supabase/tests/0057_saved_kit_hold_test.sql`

- [x] **Step 1: Write the test**

```sql
-- Test script for 0057_saved_kit_hold.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it checks that a saved Change kit holds its extras:
--   - the helper and the stock's fourth number;
--   - the desk order and the kit save both take the kit_support:{event} lock, the save before its row lock;
--   - held: counted in free, a second desk can't take the last one; the held runner may save again, not more;
--   - held stops when the order is made, comes back on cancel, ends on collect and on Back to the usual kit;
--   - a size swap holds nothing (but still needs a free one);
--   - the BIB can't change here;
--   - rights.
-- Test rows use names starting "Test 0057" and desk TH (pigeonholes TH1-TH3). For the run: live pickers are paused,
-- live open expo orders set cancelled, live saved kits cleared, the event's floor counts set to 0 and its T-shirt,
-- kit and SUPERHERO stock boxes marked empty. Everything is rolled back.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change
-- (order and registration codes skip a few numbers).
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

-- A paid expo test runner. Returns the id. (A paid runner gets a BIB number from the triggers.)
create or replace function pg_temp.reg(p_event uuid, p_cat uuid, p_name text, p_size text, p_bib boolean)
returns uuid language plpgsql as $$
declare
  v uuid;
begin
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_bib, kit_tshirt, kit_bag, kit_channel)
  values (p_event, p_cat, 'paid', 0, p_name, 'manual', p_size, true, true, p_bib, true, true, 'expo')
  returning id into v;
  return v;
end $$;

-- A kit's items, for short.
create or replace function pg_temp.k(p_tshirt jsonb, p_bags int, p_hero int, p_bib int default 0)
returns jsonb language sql as $$
  select jsonb_build_object('bib', p_bib, 'tshirt', p_tshirt, 'bags', p_bags, 'superhero', p_hero)
$$;

-- {floor, boxes, open, held, free} as a compact text for the checks: "1/0/0/1/0".
create or replace function pg_temp.st(p_event uuid, p_item text, p_size text) returns text language sql as $$
  select concat_ws('/', s->>'floor', s->>'boxes', s->>'open', s->>'held', s->>'free')
  from (select kit_expo_stock(p_event, p_item, p_size) s) x
$$;

-- This session holds the transaction-level advisory lock kit_support:{event} (one bigint key: objid = its low 32 bits).
create or replace function pg_temp.lock_held(p_event uuid) returns boolean language sql as $$
  select exists (select 1 from pg_locks
                 where locktype = 'advisory' and pid = pg_backend_pid() and granted and objsubid = 1
                   and objid::bigint = (hashtext('kit_support:' || p_event::text)::bigint & 4294967295))
$$;

do $$
declare
  ev uuid;
  cat uuid;
  who text := 'test0057';
  res jsonb;
  st jsonb;
  v_def text;
  rA uuid; rB uuid; rS uuid; rS2 uuid; rBib uuid;
  o uuid;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id into cat from ticket_categories
  where event_id = ev and bib_prefix is not null and not hidden_from_picker and bib_fixed_label is null
  order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no race category'; end if;

  -- The run's own world (all rolled back).
  update kit_pickers set active = false where event_id = ev;
  update kit_orders set status = 'cancelled' where event_id = ev and kind = 'expo' and status in ('picking', 'ready');
  update registrations set kit_items = null where event_id = ev and kit_items is not null;
  res := kit_setup_desks(ev, array['TH'], 3, who);
  if not (res->>'ok')::boolean then raise exception 'TEST REPORT: cannot run, desks: %', res; end if;
  insert into kit_stock (event_id, code, kind, size)
  select ev, 'TS-' || s, 'tshirt', s from unnest(array['M', 'L']) s
  on conflict (event_id, code) do nothing;
  update kit_stock set count = 0 where event_id = ev and kind in ('tshirt', 'bag', 'superhero');
  update kit_stock_boxes set status = 'empty', qty_left = 0
  where event_id = ev and item in ('tshirt', 'kit', 'superhero') and status = 'stock';
  perform kit_stock_set(ev, 'TS-M', 10, who);
  perform kit_stock_set(ev, 'TS-L', 1, who);
  perform kit_stock_set(ev, 'BAG-TH', 2, who);
  perform kit_stock_set(ev, 'KID-TH', 1, who);

  -- Runners: usual kit T-shirt M + Kit; rBib's has the BIB too.
  rA   := pg_temp.reg(ev, cat, 'Test 0057 A', 'M', false);
  rB   := pg_temp.reg(ev, cat, 'Test 0057 B', 'M', false);
  rS   := pg_temp.reg(ev, cat, 'Test 0057 Swap', 'M', false);
  rS2  := pg_temp.reg(ev, cat, 'Test 0057 Swap 2', 'M', false);
  rBib := pg_temp.reg(ev, cat, 'Test 0057 Bib', 'M', true);
  if (select count(*) from registrations where id in (rS2, rBib) and bib_number is not null) <> 2 then
    raise exception 'TEST REPORT: cannot run, the test runners got no BIB number';
  end if;

  -- -------------------------------------------------------------------------------------------- 1. Shape
  out := out || pg_temp.chk('new helper kit_expo_held(uuid, text, text)',
    to_regprocedure('kit_expo_held(uuid, text, text)') is not null, null);
  st := kit_expo_stock(ev, 'tshirt', 'L');
  out := out || pg_temp.chk('kit_expo_stock: floor, boxes, open, held, free; L = 1/0/0/0/1',
    (select array_agg(k order by k) from jsonb_object_keys(st) k) = array['boxes', 'floor', 'free', 'held', 'open']
    and pg_temp.st(ev, 'tshirt', 'L') = '1/0/0/0/1', st);

  -- -------------------------------------------------------------------------------------------- 2. One lock, taken first
  out := out || pg_temp.chk('lock: not held before the first desk order', not pg_temp.lock_held(ev), null);
  res := kit_desk_order(ev, array[rB], 'TH', who);
  out := out || pg_temp.chk('lock: the desk order takes kit_support:{event}',
    (res->>'ok')::boolean and pg_temp.lock_held(ev), res);
  perform kit_cancel_order((res->>'orderId')::uuid, 'test 0057', who);
  v_def := pg_get_functiondef('kit_desk_order(uuid, uuid[], text, text)'::regprocedure);
  out := out || pg_temp.chk('lock: kit_desk_order takes it before it makes the order',
    strpos(v_def, 'pg_advisory_xact_lock(hashtext(''kit_support:''') > 0
    and strpos(v_def, 'pg_advisory_xact_lock(hashtext(''kit_support:''') < strpos(v_def, 'kit_create_order('), null);
  v_def := pg_get_functiondef('kit_support_kit_save(uuid, jsonb, text, text)'::regprocedure);
  out := out || pg_temp.chk('lock: kit_support_kit_save takes it before the runner''s row lock',
    strpos(v_def, 'pg_advisory_xact_lock(hashtext(''kit_support:''') > 0
    and strpos(v_def, 'pg_advisory_xact_lock(hashtext(''kit_support:''') < strpos(v_def, 'for update'), null);

  -- -------------------------------------------------------------------------------------------- 3. Held
  res := kit_support_kit_save(rA, pg_temp.k('{"M": 1, "L": 1}', 1, 0), null, who);
  out := out || pg_temp.chk('A saves M + L: one L held, no M held; L free 0',
    pg_temp.yes(res, 'Saved: Test 0057 A collects T-shirt M · T-shirt L · Kit. Send them to the desk.')
    and kit_expo_held(ev, 'tshirt', 'L') = 1 and kit_expo_held(ev, 'tshirt', 'M') = 0
    and pg_temp.st(ev, 'tshirt', 'L') = '1/0/0/1/0' and kit_expo_available(ev, 'tshirt', 'L') = 0, res);
  st := kit_support_stock(ev);
  out := out || pg_temp.chk('the editor''s numbers carry held', (st->'tshirt'->'L'->>'held')::int = 1, st);
  res := kit_support_kit_save(rB, pg_temp.k('{"M": 1, "L": 1}', 1, 0), null, who);
  out := out || pg_temp.chk('B can''t take the L A holds',
    pg_temp.no(res, 'Not enough T-shirt L: 0 free (floor 1 + boxes 0 − 0 for open orders − 1 held by saved kits); this kit needs 1 more')
    and (select kit_items is null from registrations where id = rB), res);
  res := kit_support_kit_save(rA, pg_temp.k('{"M": 1, "L": 1}', 1, 0), 'same again', who);
  out := out || pg_temp.chk('A saves the same kit again: nothing goes up, saved', (res->>'ok')::boolean, res);
  res := kit_support_kit_save(rA, pg_temp.k('{"M": 1, "L": 2}', 1, 0), null, who);
  out := out || pg_temp.chk('A can''t take a second L',
    pg_temp.no(res, 'Not enough T-shirt L: 0 free (floor 1 + boxes 0 − 0 for open orders − 1 held by saved kits); this kit needs 1 more'),
    res);
  res := kit_support_kit_save(rA, pg_temp.k('{"M": 1, "L": 1}', 2, 1), null, who);
  out := out || pg_temp.chk('A adds a kit and a SUPERHERO BIB: one of each held',
    (res->>'ok')::boolean and kit_expo_held(ev, 'kit', null) = 1 and kit_expo_held(ev, 'superhero', null) = 1
    and pg_temp.st(ev, 'kit', null) = '2/0/0/1/1' and pg_temp.st(ev, 'superhero', null) = '1/0/0/1/0', res);

  -- -------------------------------------------------------------------------------------------- 4. Order, cancel
  res := kit_desk_order(ev, array[rA], 'TH', who);
  o := (res->>'orderId')::uuid;
  out := out || pg_temp.chk('the order made: nothing held, the order''s need instead',
    (res->>'ok')::boolean and kit_expo_held(ev, 'tshirt', 'L') = 0 and kit_expo_held(ev, 'kit', null) = 0
    and kit_expo_held(ev, 'superhero', null) = 0
    and pg_temp.st(ev, 'tshirt', 'L') = '1/0/1/0/0' and pg_temp.st(ev, 'kit', null) = '2/0/2/0/0'
    and pg_temp.st(ev, 'superhero', null) = '1/0/1/0/0', res);
  res := kit_support_kit_save(rB, pg_temp.k('{"M": 1, "L": 1}', 1, 0), null, who);
  out := out || pg_temp.chk('a save sees the order (nothing held: 0051''s words)',
    pg_temp.no(res, 'Not enough T-shirt L: 0 free (floor 1 + boxes 0 − 1 for open orders); this kit needs 1 more'), res);
  perform kit_cancel_order(o, 'test 0057', who);
  out := out || pg_temp.chk('the order cancelled: held again',
    kit_expo_held(ev, 'tshirt', 'L') = 1 and kit_expo_held(ev, 'kit', null) = 1
    and pg_temp.st(ev, 'tshirt', 'L') = '1/0/0/1/0', null);

  -- -------------------------------------------------------------------------------------------- 5. Collected, back to usual
  res := kit_desk_order(ev, array[rA], 'TH', who);
  update kit_orders set status = 'fulfilled', fulfilled_at = now(), fulfilled_by = who
  where id = (res->>'orderId')::uuid;
  out := out || pg_temp.chk('collected: nothing held, L free again',
    (res->>'ok')::boolean and kit_reg_collected(rA) and kit_expo_held(ev, 'tshirt', 'L') = 0
    and kit_expo_held(ev, 'kit', null) = 0 and pg_temp.st(ev, 'tshirt', 'L') = '1/0/0/0/1', res);
  res := kit_support_kit_save(rB, pg_temp.k('{"M": 1, "L": 1}', 1, 0), null, who);
  out := out || pg_temp.chk('B now takes the L', (res->>'ok')::boolean and kit_expo_held(ev, 'tshirt', 'L') = 1, res);
  res := kit_support_kit_save(rB, null, null, who);
  out := out || pg_temp.chk('B back to the usual kit: nothing held',
    pg_temp.yes(res, 'Back to the usual kit: T-shirt M · Kit')
    and (select kit_items is null from registrations where id = rB) and kit_expo_held(ev, 'tshirt', 'L') = 0, res);

  -- -------------------------------------------------------------------------------------------- 6. A size swap
  res := kit_support_kit_save(rS, pg_temp.k('{"L": 1}', 1, 0), null, who);
  out := out || pg_temp.chk('swap M → L: the usual kit becomes L, nothing held, L still free',
    (res->>'ok')::boolean
    and (select tshirt_size = 'L' and kit_items is null from registrations where id = rS)
    and kit_expo_held(ev, 'tshirt', 'L') = 0 and pg_temp.st(ev, 'tshirt', 'L') = '1/0/0/0/1', res);
  perform kit_support_kit_save(rB, pg_temp.k('{"M": 1, "L": 1}', 1, 0), null, who);
  res := kit_support_kit_save(rS2, pg_temp.k('{"L": 1}', 1, 0), null, who);
  out := out || pg_temp.chk('a swap still needs a free L',
    pg_temp.no(res, 'Not enough T-shirt L: 0 free (floor 1 + boxes 0 − 0 for open orders − 1 held by saved kits); this kit needs 1 more')
    and (select tshirt_size = 'M' from registrations where id = rS2), res);

  -- -------------------------------------------------------------------------------------------- 7. BIB
  res := kit_support_kit_save(rBib, pg_temp.k('{"M": 1}', 1, 0, 0), null, who);
  out := out || pg_temp.chk('BIB off refused', pg_temp.no(res, 'The BIB is set in Edit registration'), res);
  res := kit_support_kit_save(rS2, pg_temp.k('{"M": 1}', 1, 0, 1), null, who);
  out := out || pg_temp.chk('BIB on refused', pg_temp.no(res, 'The BIB is set in Edit registration'), res);
  out := out || pg_temp.chk('the refusals changed nothing',
    (select count(*) from registrations where id in (rBib, rS2) and kit_items is null) = 2, null);
  res := kit_support_kit_save(rBib, pg_temp.k('{"M": 1}', 2, 0, 1), null, who);
  out := out || pg_temp.chk('the usual BIB kept, a kit added: saved, one kit held',
    pg_temp.yes(res, 'Saved: Test 0057 Bib collects BIB · T-shirt M · Kit × 2. Send them to the desk.')
    and kit_expo_held(ev, 'kit', null) = 1, res);

  -- -------------------------------------------------------------------------------------------- 8. Rights
  select coalesce(jsonb_agg(fn.sig), '[]'::jsonb) into res
  from (values
    ('kit_expo_held(uuid, text, text)'),
    ('kit_expo_stock(uuid, text, text)'),
    ('kit_desk_order(uuid, uuid[], text, text)'),
    ('kit_support_kit_save(uuid, jsonb, text, text)')) fn(sig)
  where case when to_regprocedure(fn.sig) is null then true
             else not has_function_privilege('service_role', fn.sig, 'execute')
                  or has_function_privilege('anon', fn.sig, 'execute')
                  or has_function_privilege('authenticated', fn.sig, 'execute') end;
  out := out || pg_temp.chk('the new and replaced functions: service role only (4)', res = '[]'::jsonb, res);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
```

- [x] **Step 2: Run it on PGlite before 0057 exists**

Run: `MAX=0056 node run2.mjs "<migrations>" seed.sql "<0057 test>" 2>&1 | grep "TEST REPORT\|^== 0057"`
Expected: the test stops with an error naming `kit_expo_held` or a FAIL list (the function is missing). That shows the test runs and reaches 0057's checks.

**Result (10 Dec 2026):** `== 0057_saved_kit_hold_test.sql ERROR: function kit_expo_held(uuid, unknown, unknown) does not exist`, as expected. The test was copied from this plan word for word.

---

### Task 2: Migration 0057, on PGlite to 0 failed

**Files:**
- Create: `supabase/migrations/0057_saved_kit_hold.sql`

- [x] **Step 1: Write the migration**

```sql
-- 0057: A saved Change kit holds its extras (10 Dec 2026, docs/expo-page-design.md section 7).
--
-- Until now Change kit checked the free count when it saved, but put nothing aside: between the save and the runner
-- reaching a desk, another support desk could save a kit taking the same last L. Now:
--   1. kit_expo_held(event, item, size): what saved kits hold, the increase over each runner's usual kit, item by item
--      and size by size, for paid expo runners not collected and in no open order. (Back to the usual kit stores null,
--      and a swap of the one T-shirt changes the usual kit itself: neither holds anything.)
--   2. kit_expo_stock gains "held", and free = floor + boxes - open - held. kit_expo_available and kit_support_stock
--      read it, so the Change kit editor and the save check follow.
--   3. kit_desk_order takes the kit_support:{event} lock first, so a save always sees every order made before it.
--   4. kit_support_kit_save takes that lock before it locks the runner's row (kit_create_order locks the runners'
--      rows after the desk took the lock: the same order everywhere, no deadlock), and refuses a BIB that differs from
--      the usual kit's ("The BIB is set in Edit registration"). "Not enough …" names what is held when anything is.
--      Nothing else in it changes.
--
-- Frozen tests that change here by design (checked on PGlite, <date>): <filled in by Task 2 Step 3>.
-- 0001-0056 are not edited (functions are replaced here). Safe to re-run.

begin;

-- ---------------------------------------------------------------------------
-- 1. What saved kits hold
-- ---------------------------------------------------------------------------
create or replace function kit_expo_held(p_event_id uuid, p_item text, p_size text)
returns int as $$
  select coalesce(sum(greatest(
    case p_item
      when 'tshirt' then coalesce((k.saved->'tshirt'->>upper(coalesce(p_size, '')))::int, 0)
                       - coalesce((k.usual->'tshirt'->>upper(coalesce(p_size, '')))::int, 0)
      when 'kit' then (k.saved->>'bags')::int - (k.usual->>'bags')::int
      when 'superhero' then (k.saved->>'superhero')::int - (k.usual->>'superhero')::int
      else 0 end, 0)), 0)::int
  from (
    select kit_kit_norm(r.kit_items) saved, kit_usual_items(r.id) usual
    from registrations r
    where r.event_id = p_event_id and r.kit_channel = 'expo' and r.payment_status = 'paid'
      and r.kit_items is not null
      and not kit_reg_collected(r.id)
      and not exists (
        select 1 from kit_orders o
        where o.event_id = r.event_id and o.status in ('picking', 'ready')
          and (o.bags_by_runner ? r.id::text
               or exists (select 1 from kit_order_lines l
                          where l.order_id = o.id and l.registration_id = r.id and l.status <> 'cancelled')))
  ) k
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 2. The stock: 0051's, plus held
-- ---------------------------------------------------------------------------
create or replace function kit_expo_stock(p_event_id uuid, p_item text, p_size text)
returns jsonb as $$
  with v as (
    select
      case p_item
        when 'tshirt' then (select coalesce(sum(count), 0) from kit_stock
                            where event_id = p_event_id and code = 'TS-' || upper(coalesce(p_size, '')))
        when 'kit' then (select coalesce(sum(count), 0) from kit_stock where event_id = p_event_id and kind = 'bag')
        when 'superhero' then (select coalesce(sum(count), 0) from kit_stock
                               where event_id = p_event_id and kind = 'superhero')
        else 0 end::int floor,
      (select coalesce(sum(b.qty_left), 0) from kit_stock_boxes b
       where b.event_id = p_event_id and b.item = p_item
         and b.size is not distinct from case when p_item = 'tshirt' then upper(p_size) end
         and b.status = 'stock' and b.location_id is not null
         and (b.for_expo or not kit_corp_packing(p_event_id)))::int boxes,
      case p_item
        when 'tshirt' then (select count(*) from kit_order_lines l join kit_orders o on o.id = l.order_id
                            where o.event_id = p_event_id and o.kind = 'expo' and o.status in ('picking', 'ready')
                              and l.kind = 'tshirt' and l.size = upper(p_size) and l.status = 'pending'
                              and l.picked_at is null)
        when 'kit' then (select coalesce(sum(e.value::text::int), 0) from kit_orders o, jsonb_each(o.bags_by_runner) e
                         where o.event_id = p_event_id and o.kind = 'expo' and o.status in ('picking', 'ready'))
        when 'superhero' then (select coalesce(sum(e.value::text::int), 0)
                               from kit_orders o, jsonb_each(o.heroes_by_runner) e
                               where o.event_id = p_event_id and o.kind = 'expo' and o.status in ('picking', 'ready'))
        else 0 end::int open,
      kit_expo_held(p_event_id, p_item, p_size) held
  )
  select jsonb_build_object('floor', floor, 'boxes', boxes, 'open', open, 'held', held,
                            'free', greatest(floor + boxes - open - held, 0))
  from v
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 3. The desk: 0051's, with the support lock first
-- ---------------------------------------------------------------------------
create or replace function kit_desk_order(p_event_id uuid, p_reg_ids uuid[], p_station text, p_admin text)
returns jsonb as $$
declare
  r record;
begin
  perform pg_advisory_xact_lock(hashtext('kit_support:' || p_event_id::text));
  select g.id, g.full_name into r
  from registrations g
  where g.id = any (coalesce(p_reg_ids, '{}')) and g.event_id = p_event_id
    and nullif(trim(coalesce(g.desk_remark, '')), '') is not null and g.desk_remark_done_at is null
  order by g.full_name, g.id
  limit 1;
  if found then
    return jsonb_build_object('ok', false, 'result', 'support', 'registrationId', r.id,
      'message', r.full_name || ' has a desk remark: send them to the support desk');
  end if;
  return kit_create_order(p_event_id, p_reg_ids, p_station, p_admin, null);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 4. The support desk's save: 0051's, the lock first, the BIB fixed, held named
-- ---------------------------------------------------------------------------
create or replace function kit_support_kit_save(p_reg uuid, p_items jsonb, p_reason text, p_actor text)
returns jsonb as $$
declare
  r registrations;
  v_event uuid;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_code text;
  v_order uuid;
  v_msg text;
  v_old jsonb;
  v_usual jsonb;
  v_new jsonb;
  v_save jsonb;
  v_size text := null;
  v_ut jsonb;
  v_nt jsonb;
  s record;
  v_st jsonb;
  v_what text;
  v_diff text;
  v_note text;
  v_open boolean;
begin
  select event_id into v_event from registrations where id = p_reg;
  if not found then return kit_corp_no('Runner not found'); end if;
  -- Two support desks can't both take the last L, and a desk order never lands halfway through this check.
  perform pg_advisory_xact_lock(hashtext('kit_support:' || v_event::text));
  select * into r from registrations where id = p_reg for update;
  if r.payment_status <> 'paid' then return kit_corp_no(r.full_name || ': not paid'); end if;
  if r.kit_channel = 'corporate' then
    return kit_corp_no(r.full_name || ' is a corporate runner: the kit goes with the company order');
  end if;
  if kit_reg_collected(p_reg) then return kit_corp_no(r.full_name || ': kit already collected'); end if;
  select o.id, o.code into v_order, v_code
  from kit_orders o
  where o.event_id = r.event_id and o.kind = 'expo' and o.status in ('picking', 'ready')
    and (o.bags_by_runner ? p_reg::text
         or exists (select 1 from kit_order_lines l
                    where l.order_id = o.id and l.registration_id = p_reg and l.status <> 'cancelled'))
  order by o.created_at desc limit 1;
  if v_order is not null then
    return jsonb_build_object('ok', false, 'result', 'in-order', 'orderId', v_order,
      'message', r.full_name || ' is in open order ' || v_code || ': cancel it first');
  end if;
  v_usual := kit_usual_items(p_reg);
  if p_items is not null then
    v_msg := kit_support_check_items(p_reg, p_items);
    if v_msg is not null then return kit_corp_no(v_msg); end if;
    if (kit_kit_norm(p_items)->>'bib') is distinct from (v_usual->>'bib') then
      return kit_corp_no('The BIB is set in Edit registration');
    end if;
  end if;

  v_old := kit_default_items(p_reg);
  v_new := case when p_items is null then v_usual else kit_kit_norm(p_items) end;

  -- Only what goes up is checked (M -> L checks L). Free leaves out what saved kits hold, this runner's own included:
  -- the increase is counted from the kit saved now, so their own hold is not counted twice.
  for s in
    select 'tshirt' item, t.key size, t.value::text::int - coalesce((v_old->'tshirt'->>t.key)::int, 0) inc
    from jsonb_each(v_new->'tshirt') t
    union all
    select 'kit', null, (v_new->>'bags')::int - (v_old->>'bags')::int
    union all
    select 'superhero', null, (v_new->>'superhero')::int - (v_old->>'superhero')::int
  loop
    continue when s.inc <= 0;
    v_st := kit_expo_stock(r.event_id, s.item, s.size);
    if s.inc > (v_st->>'free')::int then
      v_what := case s.item when 'tshirt' then 'T-shirt ' || s.size when 'kit' then 'Kit' else 'SUPERHERO BIB' end;
      return kit_corp_no('Not enough ' || v_what || ': ' || (v_st->>'free') || ' free (floor ' || (v_st->>'floor')
        || ' + boxes ' || (v_st->>'boxes') || ' − ' || (v_st->>'open') || ' for open orders'
        || case when (v_st->>'held')::int > 0 then ' − ' || (v_st->>'held') || ' held by saved kits' else '' end
        || '); this kit needs ' || s.inc || ' more');
    end if;
  end loop;

  if length(coalesce(v_reason, '')) > 200 then return kit_corp_no('The reason is at most 200 characters'); end if;

  -- The shortcuts (0051 choice I): the usual kit is null; a swap of the one T-shirt's size sets tshirt_size.
  v_save := v_new;
  if v_new = v_usual then
    v_save := null;
  else
    v_ut := v_usual->'tshirt';
    v_nt := v_new->'tshirt';
    if (select count(*) from jsonb_each(v_ut)) = 1 and (select count(*) from jsonb_each(v_nt)) = 1
       and (select value::text from jsonb_each(v_ut)) = '1' and (select value::text from jsonb_each(v_nt)) = '1'
       and (v_usual - 'tshirt') = (v_new - 'tshirt') then
      v_size := (select key from jsonb_each(v_nt));
      v_save := null;
    end if;
  end if;

  v_diff := kit_kit_diff(v_old, v_new);
  v_note := left(v_diff || coalesce(' · ' || v_reason, ''), 200);
  v_open := nullif(trim(coalesce(r.desk_remark, '')), '') is not null and r.desk_remark_done_at is null;

  update registrations set
    kit_items = v_save,
    tshirt_size = coalesce(v_size, tshirt_size),
    desk_remark_done_by = case when v_open then p_actor else desk_remark_done_by end,
    desk_remark_done_at = case when v_open then now() else desk_remark_done_at end,
    desk_remark_done_note = case when v_open then v_note else desk_remark_done_note end
  where id = p_reg;

  insert into kit_log (event_id, action, detail, actor)
  values (r.event_id, 'support', 'kit ' || r.registration_code || ': ' || v_note, p_actor);

  return jsonb_build_object('ok', true, 'items', v_new, 'remarkClosed', v_open,
    'message', case when p_items is null then 'Back to the usual kit: ' || kit_kit_text(v_new)
                    else 'Saved: ' || r.full_name || ' collects ' || kit_kit_text(v_new) || '. Send them to the desk.' end);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 5. Lock the functions down to the service role
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'kit_expo_held(uuid, text, text)',
    'kit_expo_stock(uuid, text, text)',
    'kit_desk_order(uuid, uuid[], text, text)',
    'kit_support_kit_save(uuid, jsonb, text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
```

Notes for the writer:
- Before writing, diff section 4 against 0051's `kit_support_kit_save` (`supabase/migrations/0051_expo_for_18_dec.sql`, from `create or replace function kit_support_kit_save`). The only changes allowed: the event read and the lock moved to the top; `v_usual` read before the item checks; the BIB check; the "held" clause of the message; the dropped `v_inc` variable (unused in 0051). Every other line and message stays 0051's.
- No comment inside `kit_desk_order`'s body may contain `kit_create_order(` before the lock, and none inside `kit_support_kit_save`'s before the lock may contain `for update`: the test reads the function's text.

- [x] **Step 2: Run the 0057 test on PGlite**

Run: `node run2.mjs "<migrations>" seed.sql "<0057 test>" 2>&1 | grep "TEST REPORT\|FAIL\|^== "`
Expected: `== 0057_saved_kit_hold.sql ok`, then `TEST REPORT: 0 failed`. Fix the migration, not the test, unless a check is wrong about the spec (then say so to the user). If PGlite shows no row in `pg_locks` for the advisory lock (the two `lock:` checks that read it fail while the two that read the function's text pass), note it here and keep the checks: production has the lock manager. Record the result under this step.

**Result (10 Dec 2026):** the migration was copied from this plan word for word. Its `kit_support_kit_save` against 0051's differs only in the allowed changes (event read and lock at the top, `v_usual` earlier, the BIB check, the held clause, `v_inc` dropped) plus two comments; no migration after 0051 redefines the three functions. `== 0057_saved_kit_hold.sql ok`, then `TEST REPORT: 0 failed` (25 checks) on the first run. The `pg_locks` quirk did not occur: both `lock:` checks that read `pg_locks` passed on PGlite.

- [x] **Step 3: Frozen tests before and after**

Copy `rt.sh`; add `0055 0056` to its list. Run it twice: `MAX=0056 bash rt.sh before57`, then `bash rt.sh after57`. Diff `before57.fails` against `after57.fails`.
Expected: only 0051 changes, from its check "stock: a Corporate box doesn't count while the company packs" on (choice E). Any other new FAIL is a bug in 0057: fix it. Write the exact list (test, check name, why) into 0057's header in place of `<filled in by Task 2 Step 3>`, then run the 0057 test once more.

**Result (10 Dec 2026):** `rt.sh` now runs 0055 and 0056 too. Before → after, every frozen test is the same except 0051: 1 → 14 failed. One more check than expected changes: "stock: L = floor 1 + boxes 4 − 3 for the open order = 2 free; Corporate boxes out" has the same numbers but compares the whole stock object, which now has `"held": 0`. The other 12 new FAILs are X's held L × 2 (Corporate box, counts once packed, extras on an adult refused) and everything built on runner A's extras after that refusal (retail need, order lines, QR picking, handover). "QR: another pigeonhole (0035)" failed before already (0055) and still does. 0053 can't run after 0055 ("No free pigeonhole at TY"), before and after alike. The list is in 0057's header; the 0057 test run again: `TEST REPORT: 0 failed`.

- [x] **Step 4: Stop for the user**

Show the report and the header's list. The user applies 0057 to production and runs the 0057 test there (expected `TEST REPORT: 0 failed`). The app tasks below don't depend on it being applied: with 0057 missing, `held` is absent and read as 0, and the server keeps 0051's rules.

**Result (10 Dec 2026):** the user applied 0057 to production and ran its test there: `TEST REPORT: 0 failed`.

---

### Task 3: Shared types, the usual BIB, Resend's sender

**Files:**
- Modify: `src/lib/support-shared.ts`, `src/lib/support.ts`, `src/lib/notify.ts`

- [x] **Step 1: `support-shared.ts`**

`StockNumbers` gains `/** Held by saved Change kits (0057); missing before 0057 = 0. */ held?: number;` and its comment reads "floor + boxes that may refill − open expo orders − held by saved kits = free". `SupportRunner` gains:

```ts
  /** The usual kit's BIB (kit_bib, a BIB number, not a child): Change kit keeps it as it is (0057, spec 5.2). */
  usualBib: 0 | 1;
```

and a new type for Print QR:

```ts
/** Print QR's sheet (support-print-qr): no name, no mobile (spec section 8). */
export interface QrSheet {
  qr: string;          // data URL of the pass code
  passCode: string;
  bib: string | null;
  category: string | null;
  event: string;
  eventDate: string;   // "20 Dec 2026"
  printedAt: string;   // "18 Dec, 13:42"
}
```

- [x] **Step 2: `support.ts`**

In `toSupportRunners`, add to the returned object:

```ts
      usualBib: x && x.kit_bib && x.bib_number && x.bib_number !== "SUPERHERO" ? 1 : 0,
```

- [x] **Step 3: `notify.ts`**

Below `notifyRegistrationPaid`, add (same query, WhatsApp only):

```ts
/**
 * The support desk's Resend QR link (docs/expo-page-design.md section 6): the WhatsApp half of notifyRegistrationPaid,
 * to the mobile on the registration only. "no-phone" when there is none; false when the send failed.
 */
export async function resendWhatsAppConfirmation(registrationId: string): Promise<boolean | "no-phone"> {
  ...the same select and cast as notifyRegistrationPaid...
  if (!registration) return false;
  if (!registration.phone) return "no-phone";
  return sendWhatsAppConfirmation(supabase, registration, bookingCode, getEventProfile(registration.events?.slug));
}
```

Factor the shared select into a small local `loadForNotify(supabase, id)` used by both, so the two never drift.

- [x] **Step 4: Type-check**

Run: `npx tsc --noEmit`
Expected: no output.

**Result (10 Dec 2026):** `tsc` clean; `eslint --max-warnings=0` on the three files clean. `usualBib` matches 0051's `kit_usual_items` (kit_bib, a BIB number, not SUPERHERO). notify.ts's working copy had been checked out CRLF (core.autocrlf); it is LF again, as in the index.

---

### Task 4: The APIs

**Files:**
- Modify: `src/app/api/admin/kit/expo/route.ts`, `src/app/api/admin/kit/route.ts`, `src/lib/kit.ts`

- [x] **Step 1: Expo API: Resend and Print in, Mark collected out**

1. Schema: delete the `support-collect` object; add

```ts
  // 10 Dec (docs/expo-page-design.md section 6): the support desk never hands a kit over; it resends or prints the QR.
  z.object({ action: z.literal("support-resend-qr"), eventId, registrationId: uuid }),
  z.object({
    action: z.literal("support-print-qr"),
    eventId,
    registrationId: uuid,
    reason: z.string().trim().min(3, "A reason is required").max(200, "At most 200 characters"),
  }),
```

2. `SUPPORT_ACTIONS`: remove `"support-collect"`, add the two (admins and super users: section 8, question 1).
3. A helper above `POST`: `supportTarget(eventId, id)` loads `id, full_name, bib_number, registration_code, payment_status, kit_channel, ticket_categories(name)` for that event and answers `{ ok: false, message }` or the row. The rule (spec 6.4): `Runner not found`; `{name}: not paid`; `{name} is a corporate runner: the kit goes with the company order`; collected (`kit_reg_collected` via `supabase.rpc`) → `{name}: kit already collected`.
4. The cases:

```ts
    case "support-resend-qr": {
      const t = await supportTarget(body.eventId, body.registrationId);
      if (!t.ok) return NextResponse.json(t);
      const sent = await resendWhatsAppConfirmation(t.row.id);
      if (sent === "no-phone") return NextResponse.json({ ok: false, message: "No mobile on the registration: nothing sent" });
      if (!sent) return NextResponse.json({ ok: false, message: "WhatsApp didn't send: try again in a minute" });
      await supportLog(body.eventId, `QR link resent to the registered mobile: ${t.row.full_name} (BIB ${t.row.bib_number ?? "none"})`, email);
      return NextResponse.json({ ok: true, message: `QR link sent on WhatsApp to ${t.row.full_name}'s registered mobile` });
    }

    case "support-print-qr": {
      const t = await supportTarget(body.eventId, body.registrationId);
      if (!t.ok) return NextResponse.json(t);
      if (!t.row.registration_code) return NextResponse.json({ ok: false, message: "No pass code yet: nothing to print" });
      // The log first: no pass prints without its line (section 6.3).
      const logged = await supportLog(body.eventId, `QR printed: ${t.row.full_name} (BIB ${t.row.bib_number ?? "none"}) · ${body.reason}`, email);
      if (!logged) return NextResponse.json({ ok: false, message: "Could not log the print: nothing printed. Try again." });
      return NextResponse.json({ ok: true, message: "Logged. Print the sheet.", sheet: await qrSheet(body.eventId, t.row) });
    }
```

`supportLog` inserts `{ event_id, action: "support", detail, actor }` into `kit_log` and returns whether it worked (console.error on failure), as `sent-to-support` does. `qrSheet` builds `QrSheet`: `QRCode.toDataURL(code, { margin: 1, width: 600, errorCorrectionLevel: "M" })`, the event's name and `event_date` (`events` row by id), dates in `Asia/Kolkata`.
5. Delete the `support-collect` case and update the header comment's support line.

- [x] **Step 2: Kit API: `lookup`, `collect`, `desk-collect` out**

Delete the three schema objects and cases, `lookupRunner` from the import, and each from any role set that lists them. Update the header comment: "The Expo counter (lookup, collect) and desk-collect went on 10 Dec: every runner goes through a desk (docs/expo-page-design.md sections 2.5, 6.1). kit_collect and kit_desk_collect stay in the database (frozen tests)."

- [x] **Step 3: `lib/kit.ts`**

Run `git grep -n "lookupRunner\|KitRunnerLookup" src`. Delete `lookupRunner`, and `KitRunnerLookup` if nothing else uses it. In `getRecentExceptions`, read `.or("action.in.(exception,support),ok.eq.false")` (choice F) and say so in its comment.

- [x] **Step 4: Type-check and lint**

Run: `npx tsc --noEmit` and `npx eslint --max-warnings=0 src/app/api/admin/kit/expo/route.ts src/app/api/admin/kit/route.ts src/lib/kit.ts src/lib/notify.ts src/lib/support.ts src/lib/support-shared.ts`
Expected: `tsc` reports `CounterStation.tsx` and `SupportRunnerCard.tsx` still sending removed actions only if they type-check the body (they post untyped bodies, so expect no output). Both files go in Tasks 6 and 9.

**Result (10 Dec 2026):** `tsc` and the eslint run are clean. Still sending removed actions (as expected): `kit/counter/CounterStation.tsx` (lookup, collect: Task 6) and `kit/exceptions/SupportRunnerCard.tsx` (support-collect: Task 9). `KitRunnerLookup` stays (`DeskRunner` extends it); only `lookupRunner` went. `kit/route.ts` had no header comment: the note sits above its schema. Print QR's event date is read as a plain date (UTC, no day shift); printed-at is India time. `kit/route.ts`'s working copy was CRLF (core.autocrlf): LF again.

---

### Task 5: The loaders (`src/lib/expo-page.ts`)

**Files:**
- Create: `src/lib/expo-page.ts`

`import "server-only"`. Uses `createServiceClient`, `allRows` (from `lib/inventory`, for reads over 1000 rows), `todayIst` (from `lib/floor-board`), `listStations`, `loadHoleCounts`, `loadStock`, `loadStockSettings`, `loadSpecialTasks` (from `lib/expo`), `loadRetailBoard` (from `lib/inventory`), `loadSupportRemarks` (from `lib/support`). Times are IST. No runner names or mobiles in anything it returns.

- [x] **Step 1: One read of the event's expo orders**

```ts
interface OrderRow {
  id: string; code: string; station: string; status: "picking" | "ready" | "fulfilled" | "cancelled";
  pigeonhole_id: string | null; created_at: string; created_by: string | null; ready_at: string | null;
  fulfilled_at: string | null; fulfilled_by: string | null;
  bags_by_runner: Record<string, number>; heroes_by_runner: Record<string, number>;
}
async function expoOrders(eventId: string): Promise<OrderRow[]>  // kind = 'expo', newest first, allRows
```

- [x] **Step 2: Header badges** — `loadExpoHeader(eventId): Promise<{ orders: number; support: number }>`: the expo order count, and open desk remarks (`loadSupportRemarks(eventId, "open").open`) + open special tasks (`loadSpecialTasks`, not done).

- [x] **Step 3: Overview** — `loadExpoOverview(eventId): Promise<ExpoOverview>`:

```ts
export interface ExpoOverview {
  runners: number;               // paid expo runners
  heroes: number;                // of them, BIB SUPERHERO
  collected: number;
  collectedLastHour: number;
  picking: number;
  ready: number;
  perHour: { hour: number; runners: number }[];   // 8..20, today, IST, by fulfilled_at (choice G)
  nowHour: number | null;        // the current IST hour if within 8..20
  avgToHandoverMin: number | null;                // fulfilled today: fulfilled_at - created_at
  checks: ReadyCheck[];          // open items only
  desks: ExpoDeskRow[];
  holesPerDesk: number | null;
  categories: { name: string; runners: number; collected: number }[];
}
export interface ReadyCheck { key: string; title: string; text: string; href: string }
export interface ExpoDeskRow {
  station: string; volunteersOn: number; holesUsed: number; holesTotal: number;
  picking: number; ready: number; handedToday: number; avgToHandoverMin: number | null;
  bagBox: { code: string; count: number; cap: number; low: boolean } | null;
}
```

Sources:
1. Runners: `registrations` (event, `payment_status` paid, `kit_channel` expo): `id, bib_number, ticket_category_id`; category names from `ticket_categories`. Collected = keys of fulfilled orders' `bags_by_runner` (choice G).
2. Checks, in this order, each only when open:
   - `retail`: `loadRetailBoard` rows other than `kit` with `have < need` → title **Retail stock**, text `Short: T-shirt M by 40, XL by 12` (T-shirt sizes joined after the first "T-shirt"; other items by their label, as Inventory's Retail card names them), href `/admin/inventory`.
   - `kits`: the `kit` row with `have < need` → **Kits made for Retail**, `{have} of {need} made`, `/admin/inventory?tab=inbound`.
   - `desks`: `listStations` empty → **Desks**, `No desks set up`, `/admin/inventory?tab=desks`.
   - `volunteers`: stations with no `admin_allowlist` row `role = 'desk'` and that `desk`, and/or no row `role = 'picker'` → **Volunteers**, `Desk B has no desk volunteer · No picker` (the parts that apply), `/admin/assets?tab=volunteers`.
   - `floor`: `loadStock(eventId, settings)` boxes with `count < threshold` → **Floor stock**, `2 of 13 boxes low: BAG-B, TS-M`, `/admin/kit/floor`.
   - `remarks`: open desk remarks > 0 → **Desk remarks open**, `N to resolve before the runner reaches a desk`, `/admin/expo?tab=support&view=remarks`.
   - `special`: open special tasks > 0 → **Special tasks open**, `N orders waiting on their special task`, `/admin/expo?tab=support&view=special`.
3. Desks: per `listStations` station: volunteers on = `kit_battery` rows of the event `reported_at` in the last 10 minutes whose email is an `admin_allowlist` desk volunteer of that desk; holes from `loadHoleCounts`; picking / ready from open orders; handed today and average from orders fulfilled today; bag box `BAG-{station}` from `loadStock` (`low` = count < threshold).
4. By category: per category with any expo runner, runners and collected, sorted as `ticket_categories.sort_order`.

- [x] **Step 4: Orders** — `loadExpoOrders(eventId, f: { status; q; desk; page })`:

```ts
export interface ExpoOrderRow {
  id: string; code: string; station: string; hole: string | null; status: OrderRow["status"];
  bibs: string[];                 // the runners' BIBs (a child's SUPERHERO left out), no names
  runners: number; kit: string;   // "3 BIB · T-shirt M ×2, L · 2 kits · 1 SUPERHERO"
  madeAt: string;                 // "13:37" (today) or "17 Dec 13:37"
  toHandover: string;             // "6.5 min" | "3 min so far" | "—"
}
export interface ExpoOrdersPage {
  rows: ExpoOrderRow[]; total: number; page: number; pages: number;
  counts: Record<"all" | "picking" | "ready" | "fulfilled" | "cancelled", number>;   // after q and desk (choice H)
  desks: string[];
}
```

Filters (choice H): `q` matches the order code (case-insensitive, `O-0663` or `663`), or a runner whose `bib_number` equals it or whose `registration_code` matches it case-insensitively (then the orders with that runner as a key of `bags_by_runner`). `desk` = station. `status` = one of the four, or all. 50 a page, newest first. Kit text from the page's `kit_order_lines` (BIB lines, T-shirt lines by size) plus `bags_by_runner` and `heroes_by_runner` sums.

- [x] **Step 5: One order** — `loadExpoOrder(eventId, id): Promise<ExpoOrderDetail | null>`:

```ts
export interface ExpoOrderDetail extends ExpoOrderRow {
  runnersList: { bib: string | null; category: string | null }[];   // by BIB, no names
  timeline: { at: string; text: string }[];
}
```

Timeline, oldest first: `Made at desk A · pigeonhole A2 · by {who}`; per task `BIB task accepted by {picker name}` and `… done`; `Ready`; `Handed over by {who}`; or `Cancelled by {who}: {reason}` from the `kit_log` line `action = 'exception'`, `detail like 'cancel {code} (%'`. Picker names from `kit_pickers`; `who` = the part before `@`.

- [x] **Step 6: Type-check and lint** (`npx tsc --noEmit`; `npx eslint --max-warnings=0 src/lib/expo-page.ts`).

**Result (10 Dec 2026):** `src/lib/expo-page.ts` written; `tsc` and eslint clean (LF). Not yet read against data: the page that calls it comes in Task 6, the browser checks in Task 11. Details the plan left open, as built:
- Collections per hour: 13 bars, 08 to 20 inclusive. Collected counts only runners still paid expo; per-hour and last-hour count every runner key of the fulfilled orders.
- Desks: picking, ready and handed over today count **orders**; volunteers on match `kit_battery` emails (last 10 min) to desk volunteers of that desk, lower-case. `holesPerDesk` is null unless every desk has the same count.
- Volunteers check: `Desk B has no desk volunteer`, `Desks B, C have no desk volunteer`, `No picker`, joined with ` · `; shown only once desks exist. Retail check: item names from `ITEM_NAME`, sizes after the first "T-shirt" bare.
- Orders search: order code exact or by number (`O-0663`, `o0663`, `663`), plus a runner whose BIB equals it or whose pass code matches it case-insensitively (only for `[A-Za-z0-9-]` terms, which keeps the PostgREST `or` filter safe). Desks = stations plus any desk an order has.
- Kit text: a cancelled order shows the lines it had (cancel marks every line cancelled); others leave cancelled lines out. "—" when nothing.
- Pass to handover: under 10 min to 0.1 ("6.5 min"), then whole minutes; open = whole minutes so far.
- Timeline: times shown as "13:37"; a special task's accepted = `taken_at` by `taken_by`; the cancel reason from `kit_orders.note` (falling back to the log line), who from the log line's actor.

---

### Task 6: The support desk moves (Search first, master-detail, Resend, Print)

**Files:**
- Move: `kit/exceptions/{ExceptionsDesk,SupportRunnerCard,ChangeKit,RemarksList,ExceptionLog,CorpHeroes}.tsx` → `expo/support/` (`ExceptionsDesk.tsx` renamed `SupportDesk.tsx`); then `git mv expo/support/CorpHeroes.tsx kit/CorpHeroes.tsx`
- Create: `expo/support/QrSheet.tsx`
- Modify: `src/app/(app)/v/VolunteerApp.tsx`

- [x] **Step 1: Move with git** (`git mv`, so history follows). Fix relative imports (`../ScanInput` → `../../kit/ScanInput`, `../expo-client` → `../../kit/expo-client`, `../ItemEditor` → `../../kit/ItemEditor`, `../ReceiverControls` → `../../kit/ReceiverControls`, `../SpecialTasksPanel` → `../../kit/SpecialTasksPanel`). `kit/exceptions/page.tsx` stays (Task 9 rewrites it).

- [x] **Step 2: `SupportDesk.tsx`** (was `ExceptionsDesk`)

```ts
export type SupportView = "search" | "remarks" | "special" | "log";
export default function SupportDesk(props: {
  eventId: string;
  isAdmin?: boolean;
  /** "admin": four views, the view in the URL (?tab=support&view=…). "volunteer" (/v): Search and Remarks, in state. */
  surface?: "admin" | "volunteer";
  view?: SupportView;                 // admin: from the URL
  counts?: { remarks: number; special: number };
  log?: ExceptionLogRow[];            // admin: Recent changes
  me?: string;                        // admin: SpecialTasksPanel's `me`
})
```

- The switch (`SegmentedControl`): `Search · Remarks · N · Special tasks · N · Recent changes` on admin (counts hidden at 0), `Search · Remarks` on `/v`. Admin: changing it does `router.replace(expoHref("support", { view }))` (scroll false). Beside it (admin): "Admins and super users. Super users see mobiles masked. Every change is logged with who made it."
- **Search**: a 12-column grid at `lg` (`lg:grid-cols-12`): left `lg:col-span-7` the field + results as rows; right `lg:col-span-5` the picked runner's card (sticky at `lg`). Below `lg` (and on `/v`) the card stacks under the list. Field placeholder `Name, mobile or BIB number`; the server search is unchanged (a pass code still finds the runner). Empty (no search yet): "Search by name, mobile or BIB number: a lost pass, an unpaid runner, a kit to change." No result: "No runner found." A row: name, BIB, category, pills (Paid/unpaid, Expo/Corporate, open order); the picked row is highlighted; picking loads nothing new (the search returned the cards). After a change (`onDone`), search again and keep the same runner picked.
- **Remarks**: `<RemarksList>` (Step 3).
- **Special tasks** (admin): `<SpecialTasksPanel eventId me isAdmin />` full width.
- **Recent changes** (admin): `<Card title="Recent changes and rejected scans"><ExceptionLog rows={log} /></Card>`.
- `CorpHeroes` is no longer here.

- [x] **Step 3: `RemarksList.tsx`: master-detail**

Same grid as Search: the list left (7), the card right (5); stacked on `/v` and below `lg`. Above the list: "{open} open desk remarks · {closed} closed", the `Open · Closed · All` switch, and the narrow field (placeholder `Name, pass code or BIB`). A row: name, BIB, the remark (who set it in Registrations, when), what they collect, its state. Picking a row loads its card (`support-runner`) on the right instead of under the row. Polling every 30 s stays.

- [x] **Step 4: `SupportRunnerCard.tsx`**

1. Delete Mark collected: `collectOpen`, `collectReason`, `canCollect`, the button and the `Modal`.
2. `type Panel = "kit" | "close" | "cancel" | "resend" | "print" | null`. `canResend = canPrint = paid && !corporate && !collected` (spec 6.4). Buttons, in this order: **Change kit**, **Close remark**, **Cancel order**, **Resend QR link** (icon `whatsapp`), **Print QR** (icon `print`).
3. Resend panel: "Sent on WhatsApp to the mobile on the registration only, never to another number, so nobody else can collect the BIB. The runner then shows the QR at a desk as usual." **Yes, resend** (dark, `run({ action: "support-resend-qr", registrationId })`) / **Back**.
4. Print panel: "Only when there is a genuine need, e.g. the runner's phone is dead or lost. Check a photo ID against the registration first. Logged with your name and the reason; the runner then goes to a desk as usual." `TextField` **Reason** (required, 3–200). **Print QR** (dark, disabled under 3 characters) posts `support-print-qr`; on ok it opens `<QrSheet sheet=… onClose=… />` and calls `onDone(true, message)` (the log line is written) / **Back**.
5. `ChangeKit` gets `onCancelOrder={() => setPanel("cancel")}` (spec 5.8).
6. Text tweaks from the spec: subtitle line `category · T-shirt · mobile · ID last 4`; codes without `font-mono`.

- [x] **Step 5: `QrSheet.tsx`**

A Dock `Modal` titled "Print QR" showing the sheet as it will print, with **Print** (`window.print()`) and **Close**. The sheet: QR large (about 70 mm), the pass code under it, `BIB {bib} · {category}`, `{event} · {eventDate}`, and `Printed at the support desk · {printedAt}`. No name, no mobile. Print CSS in a `<style>` the component renders while open:

```css
@page { size: A6; margin: 8mm }
@media print {
  body * { visibility: hidden !important }
  .qr-sheet, .qr-sheet * { visibility: visible !important }
  .qr-sheet { position: fixed; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center }
}
```

- [x] **Step 6: `/v`**

`VolunteerApp.tsx`: `import SupportDesk from "../admin/(protected)/expo/support/SupportDesk";` and `<SupportDesk key="support" eventId={eventId} isAdmin={isAdmin} surface="volunteer" />`.

- [x] **Step 7: Type-check and lint** the moved and changed files.

**Result (10 Dec 2026):** `tsc` clean; `eslint --max-warnings=0` clean on every moved and changed file; all LF. Not yet seen in a browser (Task 11). As built:
- `git mv` kept history: `kit/exceptions/{ExceptionsDesk→SupportDesk, SupportRunnerCard, ChangeKit, RemarksList, ExceptionLog}.tsx` → `expo/support/`, `CorpHeroes.tsx` → `kit/CorpHeroes.tsx`. One import the plan didn't list: `kit/CorporateOrders.tsx` imports `HeroesControl` from it (now `./CorpHeroes`). `font-mono` dropped in the moved files (BIB and pass code on the card, the log's time, CorpHeroes' order code).
- `expo/tabs.ts` written now, word for word as Task 8 Step 1 (SupportDesk needs `expoHref`); Task 8 Step 1 is ticked.
- New `expo/support/split.ts`: the master-detail classes shared by Search and Remarks (7 + 5 at `lg`, the card sticky under the 53 px top bar and scrolling inside itself when taller than the screen; stacked on `/v` and below `lg`) and `useRevealCard`, which scrolls a newly picked card into view when it sits under the list.
- `SupportDesk`: the view shows at once on a click and the URL follows (`router.replace`, scroll false); a link that changes `view=` in the URL wins (state adjusted from the prop in render). Admin: an ok banner also calls `router.refresh()`, so the switch counts and Recent changes follow. Search: a new search picks its only result when there is one; after a change the same search runs again with the same runner picked; on `lg` with several results and none picked, "Pick a runner to see their card." `SupportView` = `ViewKey`.
- `RemarksList`: a row is picked, not toggled; a slow card answer for a row picked before is dropped. Rows say "Set in Registrations by …" and carry an Open / Closed pill.
- `SupportRunnerCard`: Print's errors show in the card's error banner; on ok the sheet opens, the panel closes and `onDone` runs (the parent searches again; the card keeps its key, so the sheet stays open). The subtitle says "no mobile" and "ID last 4 1234".
- `ChangeKit` already takes `onCancelOrder`: its open-order panel has **Cancel order** (dark) and **Back** now ("Cancel it (picked items go back to the floor)"); Task 7 does the rest of Step 4.
- `kit/exceptions/page.tsx` stays until Task 9: it mounts `SupportDesk` (admin surface, `log`, `me`). Switching views there goes to `/admin/expo?tab=support&view=…`, which exists from Task 8.

---

### Task 7: Change kit rules (ItemEditor, ChangeKit)

**Files:**
- Modify: `kit/ItemEditor.tsx`, `expo/support/ChangeKit.tsx`

Read the mockup's Support board (Change kit panel) with `read_artifact` first for the row look; never publish.

- [x] **Step 1: `ItemEditor` props**

```ts
  /** Support mode: the kit when the editor opened, for the live free counts (choice M). */
  base?: Record<string, RunnerItems>;
```

`EditorRunner` gains `usualBib?: 0 | 1`.

- [x] **Step 2: Support mode rows** (spec 5.1–5.6)

For one runner, in this order:
1. **BIB**: when `items.bib === 1`, a fixed line `BIB {bib} · Always included · on/off in Edit registration`, no stepper. No line when the BIB is 0 or for a child.
2. **Kit** (when `bags > 0`), **SUPERHERO BIB** (when `superhero > 0`), then one row per **T-shirt size** with `n > 0` (size order). Each: label, `{n} free` (red at 0), stepper. − to 0 removes the row (the item goes to 0; `cleanItems` drops the size).
3. **Add an item**: chips **Kit** and **SUPERHERO BIB** for the ones at 0 (brings it back at 1). **Add a T-shirt size**: one chip per size not in a row, while the T-shirt total is under 5. Last.
4. Live free (choice M): `liveFree = (server free) − (value − base)` for that item and size; sizes missing from the stock map count 0 free. + is disabled when `liveFree <= 0`, or at 5 T-shirts in all, 5 kits, 5 SUPERHERO BIBs. A chip whose `liveFree <= 0` is struck through (`line-through`, `aria-disabled`, `title="Out of stock"`) and does nothing.
5. A child runner (BIB SUPERHERO): SUPERHERO BIB only (0–5 in support mode, as the server allows); no T-shirt or Kit chips.

- [x] **Step 3: Order mode** (special tasks' Edit order; choice L): the same row look and chips; BIB and Kit bag keep their steppers; T-shirt sizes at 0 lose their row; the size `Select` becomes chips; no free counts; a child runner SUPERHERO 0–1 as today.

- [x] **Step 4: `ChangeKit.tsx`**

1. Initial value: `{ ...r.kit, bib: r.usualBib }` (a kit saved before 0057 with another BIB is saved back with the usual BIB); `base` = that value.
2. In an open order: "Cancel {code} first" / "The runner is in an open order. Cancel it (picked items go back to the floor), then change the kit." with **Cancel order** (`onCancelOrder`) and **Back**.
3. Buttons: **Save kit** (dark), **Back to the usual kit** (when `r.savedKit`), **Back**. Reason field unchanged (optional).
4. Pass `usualBib` on the editor runner, `support`, `stock`, `base`.

- [x] **Step 5: Type-check and lint** `kit/ItemEditor.tsx`, `expo/support/ChangeKit.tsx`, `kit/SpecialTasksPanel.tsx` (it uses the editor in order mode).

**Result (10 Dec 2026):** `tsc` clean; eslint clean on the three files; all LF. Not yet seen in a browser (Task 11). The live counts were walked through by hand with the mockup's sample stock (M 0 free, L 1, kits 31, SUPERHERO 4): the rows, + limits and struck chips come out as the mockup's. As built:
- Support mode, as the mockup's Change kit panel: the fixed BIB line, **Kit**, **SUPERHERO BIB**, then **Add an item**, then the T-shirt rows, then **Add a T-shirt size** (the mockup puts Add an item straight under Kit and SUPERHERO, before the T-shirts; the plan's list didn't fix where). The fixed line shows when `usualBib` (or, without it, the kit's BIB) is 1, never for a child. Support mode leaves out the runner's name, remark and frame (the card around it shows them). Chips sit in a grey group (`bg-surface-tertiary`), struck through in red with "Out of stock" on hover when nothing is free; otherwise the hover says "{n} free".
- Live free (choice M) = free − (now − when the editor opened). While the counts load (`stock` null) there is no free count and no stock limit on +; the server checks on Save.
- Order mode: BIB stepper, T-shirt rows with n > 0, Kit bag stepper, then size chips (the `Select` is gone); a child runner keeps SUPERHERO BIB 0–1. The runner's line reads `BIB 61866`, or `child runner, no BIB` (no `font-mono`).
- ChangeKit: `base` = `{ ...r.kit, bib: r.usualBib }` (kept in state, so it never changes while the editor is open), and the starting value. Header "Change kit · Up to 5 T-shirts · 5 kits · 5 SUPERHERO BIBs"; the mockup's note on what free means and that the extras are held from Save until the order is made; buttons **Save kit**, **Back to the usual kit** (with a saved kit), **Back**. The open-order panel was done in Task 6.

---

### Task 8: The Expo page

**Files:**
- Create: `expo/tabs.ts`, `expo/page.tsx`, `expo/OverviewTab.tsx`, `expo/OrdersTab.tsx`, `expo/OrderFilters.tsx`, `expo/OrderPanel.tsx`, `expo/SupportTab.tsx`

- [x] **Step 1: `expo/tabs.ts`** (server and client safe; written in Task 6, which needs `expoHref`)

```ts
/**
 * The Expo page's tabs (docs/expo-page-design.md, section 2.3): the tab and each tab's params live in the URL.
 * No tab or an unknown one is Overview; no view is Search; no status is All.
 */
export const TABS = [
  { key: "overview", label: "Overview" },
  { key: "orders", label: "Orders" },
  { key: "support", label: "Support" },
] as const;
export type TabKey = (typeof TABS)[number]["key"];

export const VIEWS = ["search", "remarks", "special", "log"] as const;
export type ViewKey = (typeof VIEWS)[number];

export const STATUSES = [
  { key: "all", label: "All" },
  { key: "picking", label: "Being picked" },
  { key: "ready", label: "Ready" },
  { key: "fulfilled", label: "Handed over" },
  { key: "cancelled", label: "Cancelled" },
] as const;
export type StatusKey = (typeof STATUSES)[number]["key"];

type Param = string | string[] | undefined;
const first = (v: Param) => (Array.isArray(v) ? v[0] : v);

export const parseTab = (v: Param): TabKey => TABS.find((t) => t.key === first(v))?.key ?? "overview";
export const parseView = (v: Param): ViewKey => VIEWS.find((x) => x === first(v)) ?? "search";
export const parseStatus = (v: Param): StatusKey => STATUSES.find((s) => s.key === first(v))?.key ?? "all";
export const parsePage = (v: Param): number => Math.max(1, Math.min(1000, Number.parseInt(first(v) ?? "1", 10) || 1));

/** "/admin/expo?tab=orders&status=ready&desk=A": empty and default values left out. */
export function expoHref(tab: TabKey, params: Record<string, string | number | null | undefined> = {}): string {
  const q = new URLSearchParams();
  if (tab !== "overview") q.set("tab", tab);
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === "" || (k === "page" && v === 1) || (k === "status" && v === "all") || (k === "view" && v === "search")) continue;
    q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `/admin/expo?${s}` : "/admin/expo";
}
```

- [x] **Step 2: `expo/page.tsx`** (server), as `inventory/page.tsx`

`searchParams: Promise<{ tab?, view?, status?, q?, desk?, page?, order? }>`. `requireAdmin()`; `getAdminEvent()`; no event → EmptyState. `PageHeader` title **Expo**, subtitle `{event.name} · {today, IST (choice K)}. Runners without a company collect here: the desk scans the pass, pickers fill a pigeonhole, the desk hands the kit over.`, actions: **Open desk** (dark, `/admin/kit/desk`, icon `qr`), **Floor board** (`/admin/kit/floor`, `eye`), **TV screen** (`/admin/kit/tv`, `chart`). Tab bar as Inventory's, with `loadExpoHeader`: Orders' total as a grey badge, Support's count as an orange badge (hidden at 0). Then the tab body:
- overview → `<OverviewTab o={await loadExpoOverview(id)} />`
- orders → `<OrdersTab page={await loadExpoOrders(...)} open={order ? await loadExpoOrder(id, order) : null} filters=… />`
- support → `<SupportTab eventId view={parseView(view)} me={session.email} />`

- [x] **Step 3: `OverviewTab.tsx`** (server component; links only)

1. `KpiRow` of four `KpiCard`s: **Expo runners (paid)** (`{heroes} SUPERHERO runners included`), **Collected** (green; `{pct}% · {lastHour} in the last hour`), **Still to collect** (`{pct}% of expo runners`), **Open orders** (orange; `{picking} being picked · {ready} ready at desks`).
2. A 12-column grid: **Collections per hour** (8 of 12): Dock `BarChart`, hours 08–20, the current hour lighter with the legend "This hour so far"; under the title `Average pass to handover today: {n} min` (or "No handovers yet today"). **Ready for the expo** (4 of 12): "{n} open" badge; each check a link row (title, text, chevron) to its `href`; none open → green tick and **All set up**.
3. **Desks** card: table Desk · Volunteers on · Pigeonholes ("5 of 6", "6 of 6 · full" orange) · Being picked · Ready · Handed over · Pass to handover · Bag box ("BAG-A · 18 of 30", a "low" pill). Footer row totals. Under it: `Set up on Inventory → Desks · {holesPerDesk} pigeonholes each` (link).
4. **By race category** card: Category · Expo runners · Collected · To collect · a progress bar. Note "Expo runners only · corporate runners are on Kit".

No runner names.

- [x] **Step 4: Orders** (`OrdersTab.tsx` server; `OrderFilters.tsx`, `OrderPanel.tsx` client)

1. Filters: status switch as links (`expoHref("orders", { ...filters, status, page: 1 })`), each label with its count; search as a GET form (`name="q"`, hidden `tab=orders`, `status`, `desk`; placeholder `Order code, BIB or pass code`); desk `Select` (All desks, Desk A…) doing `router.push`.
2. Table (8 of 12; full width when no order is open): **Order** (a link setting `order=`), **Desk** ("A · A2"), **Runners** ("3 runners" and the BIBs), **Kit**, **Status** (pill: Being picked info, Ready warning, Handed over active, Cancelled expired), **Made**, **Pass to handover**. Previous / Next with "Page n of N". Empty: "No orders match."
3. `OrderPanel` (4 of 12): code, `Desk A · pigeonhole A2 · made 13:37`, the status pill; **Runners** by BIB with category, and the line "Names and mobiles: open the runner in Registrations"; **Timeline**. On an open order: **Open on floor board** (`/admin/kit/floor`) and **Cancel order**: a required reason (3–200), then `InlineConfirm` "Cancel {code}? It frees pigeonhole {hole} and stops the picking; items already in it go back to their boxes." → `postExpo({ action: "support-cancel-order", eventId, orderId, reason })`, banner, `router.refresh()`. **Close** drops `order=`.

- [x] **Step 5: `SupportTab.tsx`** (server)

Loads the log rows (`getRecentExceptions`, formatted as `kit/exceptions/page.tsx` does today) and the switch counts (`loadSupportRemarks(…, "open").open`, open special tasks), then `<SupportDesk eventId surface="admin" view={view} counts={…} log={rows} me={me} />`.

- [x] **Step 6: Type-check and lint** the new files.

**Result (10 Dec 2026):** `tsc` clean; `eslint --max-warnings=0` clean on `expo/{page,OverviewTab,OrdersTab,OrderFilters,OrderPanel,SupportTab}.tsx` and `expo/tabs.ts`; all LF. Not yet run against data or seen in a browser (Task 11). As built:
- `page.tsx`: header date `Thu 10 Dec` (India, choice K); actions are links styled as buttons. Tab badges: Orders always (grey), Support only above 0 (orange). `order=` is read only when it is a UUID. The search is trimmed to 60 characters.
- Overview: Collections per hour is Dock `BarChart` (one row per hour, 08:00 to 20:00), as the plan says; the mockup drew vertical columns. The current hour is the lighter blue `#9EC5F8`, with the caption "This hour so far" on its row and the legend under the chart. The tables use Inventory's `PlainTable`; Desks has an **All** row (the totals, with today's overall average). With no desks: "No desks set up." and the Inventory → Desks link.
- Orders: `STATUS_PILL` added to `tabs.ts` (shared by the table and the panel; tones as the plan: Being picked info, Ready warning, Handed over active, Cancelled expired). The status switch looks like Dock's SegmentedControl but is links; the search is a `next/form` GET form (Enter submits); the desk `Select` does `router.push`. Each of the three starts again at page 1 and closes the open order. A row shows up to three BIBs, then "+n". The order panel is sticky at `lg`; Close (×) drops `order=` and keeps the filters and page.
- Cancel order: Reason field and the `InlineConfirm` in one step ("Yes, cancel O-xxxx" / "Keep it"); under 3 characters it says so and posts nothing. On ok: the server's message in a banner, `router.refresh()`.
- `SupportTab.tsx`: Recent changes formatted as `kit/exceptions/page.tsx` does; the counts from `loadSupportRemarks(…, "open").open` and `loadSpecialTasks(…).length`.

---

### Task 9: Redirects, the Counter gone, sidebar, Kit page

**Files:**
- Rewrite: `kit/exceptions/page.tsx`, `kit/special/page.tsx`, `kit/counter/page.tsx`
- Delete: `kit/counter/CounterStation.tsx`
- Modify: `AdminShell.tsx`, `kit/page.tsx`

- [x] **Step 1: Redirects** (as `kit/stock/page.tsx`)

```ts
import { redirect } from "next/navigation";

/** The support desk moved to Expo → Support (10 Dec, docs/expo-page-design.md section 2.4). */
export default function KitExceptionsPage() {
  redirect("/admin/expo?tab=support");
}
```

`kit/special/page.tsx` → `/admin/expo?tab=support&view=special`; `kit/counter/page.tsx` → `/admin/expo` ("The Expo counter was dropped: there are no pre-packed expo bags since 0030."). `git rm "src/app/(app)/admin/(protected)/kit/counter/CounterStation.tsx"`.

- [x] **Step 2: `AdminShell.tsx`**

```ts
type NavEntry = { key: string; label: string; href: string; icon: IconName; sub?: boolean };

// Expo's and Kit's stations sit under them (indented in the expanded sidebar). Configuration goes below the divider.
const NAV: NavEntry[] = [
  { key: "dashboard", label: "Dashboard", href: "/admin", icon: "dashboard" },
  { key: "registrations", label: "Registrations", href: "/admin/registrations", icon: "registrations" },
  { key: "inventory", label: "Inventory", href: "/admin/inventory", icon: "package" },
  { key: "expo", label: "Expo", href: "/admin/expo", icon: "userCheck" },
  { key: "expo-desk", label: "Desk", href: "/admin/kit/desk", icon: "qr", sub: true },
  { key: "expo-support", label: "Support desk", href: "/admin/expo?tab=support", icon: "warning", sub: true },
  { key: "kit", label: "Kit", href: "/admin/kit", icon: "kit" },
  { key: "kit-picker", label: "Picker", href: "/admin/kit/picker", icon: "package", sub: true },
  { key: "kit-floor", label: "Floor board", href: "/admin/kit/floor", icon: "eye", sub: true },
  { key: "kit-handover", label: "Handover", href: "/admin/kit/handover", icon: "handover", sub: true },
  { key: "kit-labels", label: "Labels", href: "/admin/kit/labels", icon: "label", sub: true },
];

/**
 * The sidebar item for a path: the longest nav href that is the path or a parent of it. An href with a query
 * (Support desk: ?tab=support) matches only on that tab, and then wins over its page's own item.
 */
function activeKeyFor(pathname: string, tab: string | null): string {
  let best: NavEntry | undefined;
  for (const item of [...NAV, ...BOTTOM_NAV]) {
    const [path, query] = item.href.split("?");
    const wantTab = query ? new URLSearchParams(query).get("tab") : null;
    const match = (pathname === path || pathname.startsWith(`${path}/`)) && (!wantTab || wantTab === tab);
    if (match && (!best || item.href.length > best.href.length)) best = item;
  }
  return best?.key ?? "";
}
```

In the component: `const tab = useSearchParams().get("tab");` (`next/navigation`; the admin layout is dynamic, so no Suspense is needed; if `next build` says otherwise, wrap the shell's sidebar in `<Suspense>` as `use-search-params.md` shows) and `activeKeyFor(pathname, tab)`. Update the NAV comment.

- [x] **Step 3: `kit/page.tsx`: corporate only**

1. `STATIONS`: keep **Floor board** and **Corporate handover** only.
2. The `KpiRow`: drop **Expo runners (paid)**; keep **Corporate runners (paid)**.
3. Subtitle: `{event.name}. Each corporate company gets one order, packed into boxes by the pickers and handed to its rep on day 0. Runners without a company collect at the expo: see Expo.` (Expo a link to `/admin/expo`).
4. Beside Corporate orders: a **Corporate SUPERHERO BIBs** card mounting `CorpHeroes` (proposal 1). It needs a banner: a small client wrapper `kit/CorpHeroesCard.tsx` with its own `ResultBanner` state passing `onBanner`.

- [x] **Step 4: Old links**

Run `git grep -n "kit/exceptions\|kit/special\|kit/counter\|ExceptionsDesk\|CounterStation" src docs/expo-page-design.md`. Every hit in `src` other than the three redirect pages points at the new place (`/admin/expo?tab=support…`).

- [x] **Step 5: Type-check and lint** the changed files.

**Result (10 Dec 2026):** `tsc` clean; `eslint --max-warnings=0` clean on `AdminShell.tsx`, `kit/{page,CorpHeroesCard,CorpHeroes,ScanInput}.tsx` and the three redirect pages; all LF (`kit/ScanInput.tsx`'s working copy had come out CRLF: LF again). Not yet seen in a browser (Task 11); `next build` (Task 10) will confirm that `useSearchParams` in the shell needs no Suspense. As built:
- Redirects: `kit/exceptions` → `/admin/expo?tab=support`, `kit/special` → `…&view=special`, `kit/counter` → `/admin/expo`; `CounterStation.tsx` removed with `git rm`.
- Sidebar: NAV as the plan; the active item comes from the path plus `?tab=` (Support desk lights up on `?tab=support` only; Expo's other tabs light up Expo). The sub-item comment now says "under Expo or Kit".
- Kit page: Floor board and Corporate handover only; the Expo runners figure gone. The Corporate runners figure is capped at 360 px wide so one tile doesn't stretch across the page. Subtitle with the Expo link. The new `kit/CorpHeroesCard.tsx` (its own `ResultBanner`) sits under Corporate orders, above Groups (by POC). `CorpHeroes.tsx`'s header comment updated.
- Old links: `git grep` and a working-tree grep find no link to the three old pages in `src` or `public` (only the redirect pages themselves). One stale comment in `kit/ScanInput.tsx` named the counter and the exceptions screen: now "pick & pack, handover, restock, floor and support desk screens".

---

### Task 10: Whole checks

- [x] **Step 1:** `npx tsc --noEmit` → no output.
- [x] **Step 2:** `npx eslint --max-warnings=0 $(git diff --name-only HEAD -- src) $(git ls-files --others --exclude-standard src)` (only files that exist) → silent.
- [x] **Step 3:** `npx next build --webpack` → the route table lists `/admin/expo` as dynamic (ƒ); no new warnings.

**Result (10 Dec 2026):** `tsc` no output. eslint silent on all 32 changed and new files under `src` (the git lines it prints are core.autocrlf notices; the working copies are LF). `next build --webpack` (Next 16.3.5) succeeded: `/admin/expo` is ƒ, and so are the three redirect pages `/admin/kit/{counter,exceptions,special}`. `useSearchParams` in the admin shell needed no Suspense (no CSR bail-out error). Nothing new among the warnings: the `middleware` → `proxy` deprecation is an old one, and the public `/raipur/gallery` page took over 60 s on its first static try and built on the retry (a page this work doesn't touch).

---

### Task 11: Browser checks (read only)

`http://localhost:3000` (never 127.0.0.1), admin signed in by the user. Production database: never press Save kit, Yes close it, Yes cancel, Yes resend, Print QR (the submit), or a desk/picker action.

1. Sidebar: Expo between Inventory and Kit with Desk and Support desk under it; Kit has Picker, Floor board, Handover, Labels. On `/admin/expo` Expo is active; on `?tab=support` Support desk is; on `/admin/kit/desk` Desk is.
2. Redirects: `/admin/kit/exceptions` → Support; `/admin/kit/special` → Support, Special tasks; `/admin/kit/counter` → Overview. `?tab=nonsense` → Overview.
3. Header: date, three buttons open Desk, Floor board, TV. Tab badges.
4. Overview: four figures add up (collected + to collect = runners); the chart's hours; each Ready check opens its page; Desks rows and totals; By race category. No names anywhere.
5. Orders: each status link and count; search an order code, a BIB, a pass code; the desk picker; paging; open an order: runners by BIB, timeline; Cancel order opens the reason and the inline confirm, then Keep / Back (no cancel).
6. Support: the four views and the URL's `view=`; Search: a name, a mobile, a BIB, a pass code; the card on the right; Change kit opens (rows, fixed BIB, free counts move with + / −, + stops at 0 free, struck-through chips), then Back; Close remark, Cancel order, Resend QR link and Print QR panels open and close without submitting. Remarks: master-detail. Special tasks and Recent changes render.
7. Kit page: corporate only, Corporate SUPERHERO BIBs card present.
8. `/v?as=…` as a super user preview (or the user's phone): Support desk tab with Search and Remarks only, the card under the list.
9. Phone width (390 px): tabs scroll, the grids stack, tables scroll.
10. Console: no errors on any tab.

Anything that writes (Save kit, Cancel, Resend, Print) only with the user's yes, on a test runner, with a cleanup SQL for what it leaves.

**Result (10 Dec 2026), read only, Claude in Chrome on localhost (production data), nothing written:**
1. Sidebar: Expo (Desk, Support desk) between Inventory and Kit; Kit has Picker, Floor board, Handover, Labels. Active: Expo on Overview, Support desk on `?tab=support`, Desk on `/admin/kit/desk`, Kit on `/admin/kit`. ✓
2. Redirects: `kit/exceptions` → Support, `kit/special` → Support · Special tasks, `kit/counter` → Overview; `?tab=nonsense` → Overview. ✓ (In dev the redirect happens after the page streams, so a plain `fetch` sees 200; the browser lands right.)
3. Header "LetsRun TGCG 2026 · Thu 10 Dec", Open desk / Floor board / TV point at `/admin/kit/{desk,floor,tv}`; badges Orders 6, Support hidden at 0. ✓
4. Overview: 4,072 runners = 0 collected + 4,072 to collect; 48 SUPERHERO = the Child Runner category's 48; categories add up to 4,072; chart 08:00–20:00 with "This hour so far" at 16:00; four open checks (Retail stock, Kits made for Retail, Volunteers "Desks B, C have no desk volunteer · No picker", Floor stock "14 of 14 boxes low") linking to Inventory, Inventory → Inbound, Configuration → Volunteers, Floor board; Desks A–C with All row, bag boxes "BAG-A · 0 of 30 · low". No runner names. ✓
5. Orders: **two fixes**. (a) Every order showed "0 runners" and no BIBs: the six orders on production (O-0008…O-0016, desk D1, 26–30 Nov) predate 0038 and hold their runners only in `kit_order_lines`. `toRows` now takes an order's runners from `bags_by_runner`, `heroes_by_runner` **and** its lines (lines read first, then the runners); `loadExpoOrder`'s runner list uses the same. (b) A BIB search found nothing for the same reason: `loadExpoOrders` now also matches orders through `kit_order_lines.registration_id` of the runners found. After: counts All 6 = Handed over 1 + Cancelled 5; `O-0009`, `9`, `o0016` find their order; BIBs 60013 → O-0009, 60002 → O-0012 O-0011, 21001 → O-0010 O-0008, 42027 → O-0016; `zzz` "No orders match"; status and desk filters (and both together) right; typing in the search box + Enter keeps tab, drops `order=`; the desk menu (All desks, A, B, C, D1) keeps the search. O-0009's panel: BIB 60013 / 60014 with category, "Names and mobiles…" line, full timeline ending "Cancelled by dryrun-super: dry run", no Cancel (cancelled). **Not seen:** Cancel order's reason + confirm (no open expo order on production; making one would be a write) and paging (6 orders: one page; `page=2` falls back to 1). Pass-code search not tried (no pass code known without reading one out).
6. Support: Search (BIB 60013 → 3 runners; the card on the right; "Pick a runner to see their card" before). Change kit: fixed "BIB 60013 · Always included · on/off in Edit registration", Kit and T-shirt L rows "0 free" in red with + disabled, SUPERHERO BIB and every size struck through (floor stock is 0); − on T-shirt L removed the row and brought back an L chip not struck (live free 1); **Back** (nothing saved). Resend QR link and Print QR panels open with the plan's words; Print's submit disabled with no reason; both closed with Back. Close remark / Cancel order not shown (no remark, no open order: as designed). The four views render and set `view=` (none for Search). Remarks: "0 open desk remarks · 0 closed": master-detail not seen with data. Going back to Search starts with an empty search (the view remounts).
7. Kit page: Floor board, Corporate handover and label links only; Corporate runners (paid) only; subtitle links Expo; cards Corporate orders, Corporate SUPERHERO BIBs, Groups (by POC). ✓
8. `/v?as=desk` as admin: the Support desk pane shows Search and Remarks only. **One fix:** its intro still said "kits handed over without a scan"; now "Desk remarks, kit changes and lost passes (resend or print the QR). Every runner still collects at a desk. Every change is logged with who made it." (`v/VolunteerApp.tsx`).
9. 390 px (same-origin frame of 390 px): no page-level sideways overflow on Overview, Orders (order open), Support (Recent changes) or Kit; every table scrolls inside its card; the three tabs fit. ✓
10. Console: no errors on Overview, Orders (order open) or Support (Remarks). ✓

After the fixes `tsc` and eslint (`src/lib/expo-page.ts`, `v/VolunteerApp.tsx`) are clean; LF.

---

### Task 12: Production (the user)

- [x] **Step 1:** The user applies `0057_saved_kit_hold.sql` in the SQL editor and runs `0057_saved_kit_hold_test.sql`. Expected: `TEST REPORT: 0 failed`. (Done 10 Dec: applied, 0 failed.)
- [x] **Step 2:** The 0056 battery test report (owed since 9 Dec): expected `TEST REPORT: 0 failed`. (Done 11 Dec: 0056 applied, 0 failed.)

---

### Task 13: Commit and push (after the user's yes)

- [x] **Step 1:** Show `git status` and the diff summary; ask the user.
- [x] **Step 2:** Commit (the `git mv` and `git rm` are already staged):

```bash
git add docs/expo-page-design.md docs/expo-page-plan.md \
  supabase/migrations/0057_saved_kit_hold.sql supabase/tests/0057_saved_kit_hold_test.sql \
  "src/app/(app)/admin/(protected)/expo" \
  "src/app/(app)/admin/(protected)/kit" \
  "src/app/(app)/admin/(protected)/AdminShell.tsx" \
  "src/app/(app)/v/VolunteerApp.tsx" \
  src/app/api/admin/kit/expo/route.ts src/app/api/admin/kit/route.ts \
  src/lib/expo-page.ts src/lib/support.ts src/lib/support-shared.ts src/lib/notify.ts src/lib/kit.ts
git commit -m "Expo page /admin/expo (Overview, Orders, Support) out of Kit; support desk: Resend QR link and Print QR, no Mark collected; Change kit rules; Expo counter dropped; 0057 saved kits hold their extras

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

**Result (10 Dec 2026):** committed on the user's yes, then the push was rejected: main had three Raipur race-ready commits (feab39d, dff027b, 6fcb3cd). Rebased onto them. One conflict, `src/lib/notify.ts`: both sides added `resendWhatsAppConfirmation`. Kept ours (shares `loadForNotify` with `notifyRegistrationPaid`, can return `"no-phone"`); the public `api/bib/resend/route.ts` now checks `sent !== true` (it already refuses a runner with no phone first). `next build --webpack`, tsc and eslint clean on the combined tree. Pushed as **0dcf556**.

---

## Spec coverage

| Spec | Task |
|---|---|
| 1 why; 2.1 page, admins only | 8 |
| 2.2 sidebar | 9 |
| 2.3 tab and params in the URL | 8 (`tabs.ts`), 6 (view) |
| 2.4 redirects | 9 |
| 2.5 Expo counter dropped, `lookup` / `collect` gone | 4, 9 |
| 2.6 Desk, Floor board, TV from the header | 8 |
| 3 header, tabs, badges | 8, 5 (`loadExpoHeader`) |
| 4.1 Overview | 5, 8 |
| 4.2 Orders, one order, Cancel | 5, 8 |
| 4.3 Support views, the runner card, `/v` | 6 |
| 5 Change kit | 7 (server side: 2) |
| 6 Resend QR link, Print QR, Mark collected and `desk-collect` gone | 4, 6 |
| 7 migration 0057 | 1, 2, 12 |
| 8.1 CorpHeroes to Kit; Orders no migration; Orders Cancel = support Cancel | 9, 5, 8 |
| 8.2 super users Resend and Print; the printed QR | 4, 6 |
| 9 what stays; privacy; no `window.confirm`; codes not monospace | throughout |
| 10 code shape | file map |
| 11 checks | 2, 10, 11, 12 |

## Progress

| Date | Done |
|---|---|
| 10 Dec | Plan written; approved by the user with every choice (A–M) as written |
| 10 Dec | Tasks 1–5 done (0057 applied to production, its test 0 failed); Task 6 done (support desk in `expo/support/`, `tabs.ts` early), tsc + eslint clean |
| 10 Dec | Task 7 done (Change kit rules in ItemEditor and ChangeKit), tsc + eslint clean |
| 10 Dec | Task 8 done (the Expo page: Overview, Orders, Support), tsc + eslint clean |
| 10 Dec | Task 9 done (redirects, the Counter gone, sidebar, Kit page corporate only), tsc + eslint clean |
| 10 Dec | Task 10 done: tsc, eslint (32 files) and next build clean; /admin/expo dynamic |
| 10 Dec | Task 11 done (read only): 3 fixes (pre-0038 orders' runners and BIB search from their lines; /v support intro); not seen: Cancel order panel, paging, Remarks with data |
| 10 Dec | Task 12 Step 1 (0057 on production, 0 failed); Task 13: pushed 0dcf556 (rebased onto the Raipur race-ready commits, `notify.ts` conflict resolved) |
| 11 Dec | Task 12 Step 2: 0056 applied to production, its test 0 failed (everything rolled back); plan complete |
