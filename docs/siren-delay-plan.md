# Picker siren delay Implementation Plan

> **For agentic workers:** steps use checkbox (`- [ ]`) syntax for tracking. Tick each step when it is done and add a Progress row.

**Goal:** A new picker offer on an open screen chimes once and buzzes once; the loud siren starts only if the offer is still unanswered X seconds after it was made (default 10, 0–60, 0 = at once). An admin sets X on Configuration → Volunteers. The picker practice follows the same X.

**Design:** `docs/siren-delay-design.md` (approved 12 Dec 2026). Answers: chime once + buzz before the siren; picker offers only (desk and board alerts siren at once); the practice follows the setting.

**Architecture:** migration 0061 adds `kit_stock_settings.siren_after_s` (default 10, check 0–60) and `kit_siren_settings(event, seconds, by)` (like 0053's `kit_alert_settings`). The server reads it with `loadSirenAfterS` (10 when there is no row, before 0061 or on a failure) and sends it with every `picker-state` answer and to the `/v` page. `PickerStation` chimes and buzzes on a new young offer and calls `useRinging` only once the offer is X s old by the server's clock. `PracticeRunner` does the same, timed from the start of the ring step. The setting is saved from a new **Picker ring** card on the Volunteers tab through a new expo API action `siren-settings` (admins; staff need Edit on Configuration).

**Tech stack:** Supabase Postgres (plpgsql, service-role functions), Next.js 16.3 App Router (server components, route handler with zod), React 19.2 client components, the Dock design system (`Card`, `TextField`, `Button`), `kit/sound.ts` (`chime`, `buzz`, `useRinging`).

**Testing note:** no JS test runner. SQL: the 0061 test is written first (Task 1) and run on PGlite before and after the migration (Task 2); the user applies 0061 to production and runs the test there (Task 9). App: per task `npx tsc --noEmit` and `npx eslint --max-warnings=0 <files>`; then `npx next build --webpack`; then read-only browser checks on `http://localhost:3000` in the user's Chrome with the oscillator recorder (Task 10). The user does the iPhone check (Task 12).

**Commit:** one, at Task 11, only after the user's yes and a `git fetch`: the code, 0061 and its test, this plan, the design doc, and the uncommitted Task 13 Step 3 tick in `docs/siren-and-scan-sounds-plan.md`.

**Deploy order:** either order is safe. Before 0061 is applied, `loadSirenAfterS` answers 10 (the column is missing: error 42703, not logged), so the picker already waits 10 s; only Save on the card fails ("function not found") until 0061 is applied.

Short paths: `kit/…` = `src/app/(app)/admin/(protected)/kit/…`, `v/…` = `src/app/(app)/v/…`, `assets/…` = `src/app/(app)/admin/(protected)/assets/…`.

---

## Ground rules

- Never edit migrations 0001–0060 or their tests. No Supabase MCP writes: the user applies 0061 and runs its test.
- A practice run still writes no kit data, and `v/practice/**` imports no kit API client (`@/lib/alerts-shared` and `kit/sound.ts` are allowed: no requests).
- Files stay LF (check with Python; edit via Python with `newline=''` where a file is CRLF in the tree). No `window.confirm`. Codes are never monospace. The user's email goes into no file, commit or SQL: tests use `test0061`.
- Dev server: `http://localhost:3000`, never `127.0.0.1`. It uses the production database, so browser checks are read only: **no Save on the Picker ring card, never Start or Pause on the real picker station**, practice clicks only inside `[role=dialog]`.
- Other people push to `main`: `git fetch` before the push.

## Choices this plan makes

| | Choice | Why |
|---|---|---|
| A | **The value travels with the answers the screens already fetch:** `picker-state` gets a top-level `sirenAfterS` (beside `now` and `assigned`); the `/v` page passes it as a prop. `PickerState` is unchanged. | No new request; `loadPickerState` has three return points that stay as they are. |
| B | **The age of an offer** is the server's: `PickerStation` uses `ringingFor(offeredAt, now + offset)` (the card's counter) for the siren, and `Date.parse(res.now) - Date.parse(offeredAt)` for the chime decision inside `refresh` (the `offset` state there is one poll old). | Design 2: reopening the app doesn't restart the count. |
| C | **The chime plays once per offer id**, on the poll that first sees it, only when `sirenAfterS > 0` and the offer is younger than `sirenAfterS`. | Design 2: an offer already older than X sirens at once with no chime; X = 0 sirens at once. |
| D | **The practice** times the siren from the ring step's own start (`since`), using the step's existing 1 s tick (`tick: true`); the chime and buzz play when a ring step starts, under the same rule as C. | Design 4.3. |
| E | **`siren-settings` is in no volunteer role's action list**, so `allowed()` lets admins only; staff pass by `ACTION_PAGE["siren-settings"] = needEdit("configuration")`. | Design 4.1: saving needs Edit on Configuration, checked on the server. |
| F | **The card validates 0–60 whole seconds on the phone** before sending, with the server's own words ("Siren after 0 to 60 seconds"); the server checks again. | Same as `AlertSettings`. |
| G | **`DEFAULT_SIREN_AFTER_S = 10` and `SIREN_AFTER_MAX_S = 60`** live in `src/lib/alerts-shared.ts` (client-safe, already imported by the boards). | One source for the client, the loader and the card. |

## File map

| File | Change |
|---|---|
| `supabase/tests/0061_siren_delay_test.sql` | new: the 0061 test (Task 1) |
| `supabase/migrations/0061_siren_delay.sql` | new: column, check, `kit_siren_settings`, rights (Task 2) |
| `src/lib/alerts-shared.ts` | `DEFAULT_SIREN_AFTER_S`, `SIREN_AFTER_MAX_S` (Task 3) |
| `src/lib/expo.ts` | `loadSirenAfterS` (Task 3) |
| `src/app/api/admin/kit/expo/route.ts` | `siren-settings` action; `sirenAfterS` in `picker-state` (Task 4) |
| `kit/picker/PickerStation.tsx` | chime once, siren after X (Task 5) |
| `v/page.tsx`, `v/VolunteerApp.tsx`, `v/practice/PracticeRunner.tsx` | the practice follows X (Task 6) |
| `assets/PickerRingCard.tsx` | new: the Picker ring card (Task 7) |
| `assets/page.tsx` | load X, render the card in the Volunteers tab (Task 7) |
| `docs/siren-delay-plan.md`, `docs/siren-delay-design.md` | this plan, the design |

---

## Task 1: The 0061 test, failing first

**Files:** Create `supabase/tests/0061_siren_delay_test.sql`

- [x] **Step 1:** write the test:

```sql
-- Test script for 0061_siren_delay.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it checks the picker siren delay
-- (design: docs/siren-delay-design.md; plan: docs/siren-delay-plan.md):
--   - the shape: kit_stock_settings.siren_after_s, int, not null, default 10, check 0-60;
--   - kit_siren_settings: refuses null, -1 and 61; stores 0, 60 and 10; the same value answers "already";
--     one kit_log line per change; a missing settings row is created (the other settings keep their defaults);
--   - rights.
-- The event's settings row is changed for the run, by actor test0061. Everything is rolled back.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change.
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

do $$
declare
  ev uuid;
  who text := 'test0061';
  res jsonb;
  logs int;
  ok boolean;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  if ev is null then raise exception 'TEST REPORT: cannot run, no event'; end if;

  -- -------------------------------------------------------------------------------------------- 1. Shape
  out := out || pg_temp.chk('siren_after_s: int, not null, default 10',
    exists (select 1 from information_schema.columns where table_name = 'kit_stock_settings'
            and column_name = 'siren_after_s' and data_type = 'integer' and is_nullable = 'NO'
            and column_default = '10'), null);
  out := out || pg_temp.chk('check constraint 0 to 60',
    exists (select 1 from pg_constraint where conname = 'kit_stock_settings_siren_after_s_check'
            and pg_get_constraintdef(oid) like '%0%' and pg_get_constraintdef(oid) like '%60%'), null);
  delete from kit_stock_settings where event_id = ev;
  insert into kit_stock_settings (event_id) values (ev);
  out := out || pg_temp.chk('a new settings row reads 10',
    (select siren_after_s = 10 from kit_stock_settings where event_id = ev), null);
  begin
    update kit_stock_settings set siren_after_s = 61 where event_id = ev;
    ok := false;
  exception when check_violation then
    ok := true;
  end;
  out := out || pg_temp.chk('61 written directly breaks the check', ok, null);

  -- -------------------------------------------------------------------------------------------- 2. Refusals
  res := kit_siren_settings(ev, null, who);
  out := out || pg_temp.chk('null refused', not (res->>'ok')::boolean and res->>'message' = 'Siren after 0 to 60 seconds', res);
  res := kit_siren_settings(ev, -1, who);
  out := out || pg_temp.chk('-1 refused', not (res->>'ok')::boolean and res->>'message' = 'Siren after 0 to 60 seconds', res);
  res := kit_siren_settings(ev, 61, who);
  out := out || pg_temp.chk('61 refused, value still 10',
    not (res->>'ok')::boolean and (select siren_after_s = 10 from kit_stock_settings where event_id = ev), res);

  -- -------------------------------------------------------------------------------------------- 3. Stores
  res := kit_siren_settings(ev, 0, who);
  out := out || pg_temp.chk('0 stored: straight away',
    (res->>'ok')::boolean and res->>'message' = 'The siren now starts straight away'
    and (select siren_after_s = 0 and updated_by = who from kit_stock_settings where event_id = ev), res);
  res := kit_siren_settings(ev, 60, who);
  out := out || pg_temp.chk('60 stored',
    (res->>'ok')::boolean and res->>'message' = 'The siren now starts after 60 s unanswered'
    and (select siren_after_s = 60 from kit_stock_settings where event_id = ev), res);
  res := kit_siren_settings(ev, 10, who);
  out := out || pg_temp.chk('10 stored', (res->>'ok')::boolean
    and (select siren_after_s = 10 from kit_stock_settings where event_id = ev), res);
  select count(*) into logs from kit_log where event_id = ev and action = 'siren-settings' and actor = who;
  out := out || pg_temp.chk('one kit_log line per change (3)',
    logs = 3 and exists (select 1 from kit_log where event_id = ev and action = 'siren-settings' and actor = who
                         and detail = 'siren after 60 s'), to_jsonb(logs));
  res := kit_siren_settings(ev, 10, who);
  out := out || pg_temp.chk('the same value: ok, already, no new log line',
    (res->>'ok')::boolean and res->>'message' like '%already%'
    and (select count(*) from kit_log where event_id = ev and action = 'siren-settings' and actor = who) = 3, res);

  -- -------------------------------------------------------------------------------------------- 4. No row
  delete from kit_stock_settings where event_id = ev;
  res := kit_siren_settings(ev, 25, who);
  out := out || pg_temp.chk('no settings row: created with 25, alert_after_s keeps its default 60',
    (res->>'ok')::boolean
    and (select siren_after_s = 25 and alert_after_s = 60 from kit_stock_settings where event_id = ev), res);

  -- -------------------------------------------------------------------------------------------- 5. Rights
  out := out || pg_temp.chk('kit_siren_settings: service role only',
    not has_function_privilege('anon', 'kit_siren_settings(uuid, int, text)', 'execute')
    and not has_function_privilege('authenticated', 'kit_siren_settings(uuid, int, text)', 'execute')
    and has_function_privilege('service_role', 'kit_siren_settings(uuid, int, text)', 'execute'), null);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
```

- [x] **Step 2:** copy the PGlite runner into this session's scratchpad (`cp -r C:/Users/USER/AppData/Local/Temp/claude/s/482060304615/scratchpad/pg/{run2.mjs,seed.sql,package.json,node_modules} <scratchpad>/pg/`; if `node_modules` is gone, `npm i` there). Run it with migrations up to 0060:

```bash
cd <scratchpad>/pg && MAX=0060 node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "e:/GitHub/Cloned Repo/TGCG/supabase/tests/0061_siren_delay_test.sql" 2>&1 | grep "TEST REPORT\|FAIL\|^== " | tail -5
```

Expected: it fails (the first check fails: no column; or an error naming `siren_after_s`).

## Task 2: Migration 0061, then PGlite to 0 failed

**Files:** Create `supabase/migrations/0061_siren_delay.sql`

- [x] **Step 1:** write the migration:

```sql
-- Picker siren delay (design: docs/siren-delay-design.md; plan: docs/siren-delay-plan.md, 12 Dec 2026).
--
-- A new picker offer on an open screen chimes once; the siren starts only when the offer is still unanswered
-- siren_after_s seconds after it was made (0 = at once). Set per event on Configuration -> Volunteers.
--
--   kit_stock_settings    siren_after_s int not null default 10, check 0-60.
--   new                   kit_siren_settings(event, seconds, by): saves it, one kit_log line per change.
--
-- Safe to re-run. Service role only, like every kit function.

begin;

alter table kit_stock_settings add column if not exists siren_after_s int not null default 10;
alter table kit_stock_settings drop constraint if exists kit_stock_settings_siren_after_s_check;
alter table kit_stock_settings add constraint kit_stock_settings_siren_after_s_check
  check (siren_after_s between 0 and 60);

create or replace function kit_siren_settings(p_event_id uuid, p_seconds int, p_admin text) returns jsonb as $$
declare
  v_old int;
begin
  if p_seconds is null or p_seconds not between 0 and 60 then
    return jsonb_build_object('ok', false, 'message', 'Siren after 0 to 60 seconds');
  end if;
  select siren_after_s into v_old from kit_stock_settings where event_id = p_event_id;
  if v_old = p_seconds then
    return jsonb_build_object('ok', true, 'message',
      case when p_seconds = 0 then 'The siren already starts straight away'
           else 'The siren already starts after ' || p_seconds || ' s' end);
  end if;
  insert into kit_stock_settings (event_id, siren_after_s, updated_by, updated_at)
  values (p_event_id, p_seconds, p_admin, now())
  on conflict (event_id) do update
    set siren_after_s = excluded.siren_after_s, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'siren-settings', 'siren after ' || p_seconds || ' s', p_admin);
  return jsonb_build_object('ok', true, 'message',
    case when p_seconds = 0 then 'The siren now starts straight away'
         else 'The siren now starts after ' || p_seconds || ' s unanswered' end);
end;
$$ language plpgsql;

revoke execute on function kit_siren_settings(uuid, int, text) from public, anon, authenticated;
grant execute on function kit_siren_settings(uuid, int, text) to service_role;

commit;
```

- [x] **Step 2:** PGlite, all migrations (0001–0061), seed, the 0061 test:

```bash
cd <scratchpad>/pg && node run2.mjs "e:/GitHub/Cloned Repo/TGCG/supabase/migrations" seed.sql "e:/GitHub/Cloned Repo/TGCG/supabase/tests/0061_siren_delay_test.sql" 2>&1 | grep "TEST REPORT\|FAIL\|^== " | tail -5
```

Expected: `TEST REPORT: 0 failed` (14 checks). Then re-run safety: pass 0061 again as an extra file before the test (`... seed.sql "<…>/0061_siren_delay.sql" "<…>/0061_siren_delay_test.sql"`): still 0 failed.

- [x] **Step 3:** the 0060 test after 0061 (same command with `supabase/tests/0060_continuous_ring_test.sql`): still `TEST REPORT: 0 failed`.

## Task 3: Shared constants and the loader

**Files:** Modify `src/lib/alerts-shared.ts` (end), `src/lib/expo.ts` (after `loadStockSettings`, ≈ line 542)

- [x] **Step 1 (`alerts-shared.ts`):** append:

```ts
/** The picker siren delay (0061): an open offer sirens once it is this many seconds old. 0 = at once. */
export const DEFAULT_SIREN_AFTER_S = 10;
export const SIREN_AFTER_MAX_S = 60;
```

- [x] **Step 2 (`expo.ts`):** add `import { DEFAULT_SIREN_AFTER_S } from "@/lib/alerts-shared";` to the imports (the file has none from it yet), and after `loadStockSettings`:

```ts
/**
 * The picker siren delay (0061, kit_stock_settings.siren_after_s). DEFAULT_SIREN_AFTER_S when the event has no
 * settings row, before 0061 (the column is missing: 42703, not logged) or on a failure.
 */
export async function loadSirenAfterS(eventId: string): Promise<number> {
  const { data, error } = await createServiceClient()
    .from("kit_stock_settings")
    .select("siren_after_s")
    .eq("event_id", eventId)
    .maybeSingle();
  if (error && error.code !== "42703") console.error("loadSirenAfterS failed", error);
  return (data as { siren_after_s?: number } | null)?.siren_after_s ?? DEFAULT_SIREN_AFTER_S;
}
```

- [x] **Step 3:** `npx tsc --noEmit` exit 0; `npx eslint --max-warnings=0 src/lib/alerts-shared.ts src/lib/expo.ts` 0.

## Task 4: The API

**Files:** Modify `src/app/api/admin/kit/expo/route.ts` (doc comment ≈ 52, schema ≈ 121, `ACTION_PAGE` ≈ 264, `picker-state` ≈ 603, `alert-settings` case ≈ 597)

- [x] **Step 1:** add `loadSirenAfterS,` to the multi-line `import { … } from "@/lib/expo";` (lines 7–17, beside `loadPickerState,`).
- [x] **Step 2:** in the doc comment, after `alert-settings: admins`, add `; siren-settings (0061): admins, staff with Edit on Configuration`.
- [x] **Step 3:** schema, after the `alert-settings` line:

```ts
  z.object({ action: z.literal("siren-settings"), eventId, seconds: z.number().int() }),
```

- [x] **Step 4:** `ACTION_PAGE`, after `"alert-settings": needEdit("floor"),`:

```ts
  "siren-settings": needEdit("configuration"),
```

- [x] **Step 5:** after the `alert-settings` case:

```ts
    case "siren-settings":
      return rpc("kit_siren_settings", { p_event_id: body.eventId, p_seconds: body.seconds, p_admin: email });
```

- [x] **Step 6:** in `picker-state`, after `now: new Date().toISOString(),`:

```ts
        // 0061: an open offer sirens once it is this many seconds old (Configuration -> Volunteers).
        sirenAfterS: await loadSirenAfterS(body.eventId),
```

- [x] **Step 7:** tsc 0; eslint on the route 0. `siren-settings` is in no role's action set, so `allowed()` gives it to admins only (choice E).

## Task 5: Picker station

**Files:** Modify `kit/picker/PickerStation.tsx` (imports ≈ 4-7, state ≈ 57, `refresh` ≈ 89-134, ringing ≈ 166-169)

- [x] **Step 1:** imports: add `import { DEFAULT_SIREN_AFTER_S } from "@/lib/alerts-shared";` (`chime` and `buzz` are already imported from `../expo-client`).
- [x] **Step 2:** after `const [now, setNow] = useState(() => Date.now());`:

```ts
  // 0061: the offer sirens once it is this many seconds old; until then one chime and one buzz.
  const [sirenAfterS, setSirenAfterS] = useState(DEFAULT_SIREN_AFTER_S);
```

- [x] **Step 3:** the poll's answer type becomes `{ state?: PickerState; now?: string; assigned?: ExpoKind[] | null; sirenAfterS?: number }`, and after `if (res.now) setOffset(...)`:

```ts
    const delay = res.sirenAfterS ?? DEFAULT_SIREN_AFTER_S;
    setSirenAfterS(delay);
```

- [x] **Step 4:** in the new-offer branch (`if (next.task?.status === "offered" && next.task.id !== lastTaskId.current) {`), replace the comment `// The ringing itself is useRinging's (0053): it starts with the card.` with:

```ts
      // 0061: a young offer chimes and buzzes once; the siren (useRinging below) waits until it is `delay` s old.
      // An offer already that old, or a delay of 0, goes straight to the siren. Ages by the server's clock.
      const serverNow = res.now ? Date.parse(res.now) : received;
      const age = next.task.offeredAt ? (serverNow - Date.parse(next.task.offeredAt)) / 1000 : 0;
      if (delay > 0 && age < delay) {
        chime();
        buzz(300);
      }
```

- [x] **Step 5:** replace `useRinging(!!offered && !busy);` with:

```ts
  useRinging(!!offered && !busy && ringingFor(offered.offeredAt, now + offset) >= sirenAfterS);
```

and in the comment above it, after "the offer card rings until Accept or Decline", add "; since 0061 the siren waits until the offer is `sirenAfterS` s old (the 1 s tick moves `now`)".

- [x] **Step 6:** tsc 0; eslint on the file 0; LF (the file was CRLF before 3aa7ad3: check with Python).

## Task 6: The practice follows X

**Files:** Modify `v/page.tsx`, `v/VolunteerApp.tsx`, `v/practice/PracticeRunner.tsx`

- [x] **Step 1 (`v/page.tsx`):** import `loadSirenAfterS` from `@/lib/expo` (with `listStations`) and `DEFAULT_SIREN_AFTER_S` from `@/lib/alerts-shared`. After `const practised = …`:

```ts
  // 0061: the picker practice's ring step waits like a real offer.
  const sirenAfterS = view === "picker" && event ? await loadSirenAfterS(event.id) : DEFAULT_SIREN_AFTER_S;
```

and pass `sirenAfterS={sirenAfterS}` to `<VolunteerApp …>` (its only caller).

- [x] **Step 2 (`v/VolunteerApp.tsx`):** add the prop to the destructuring and the props type:

```ts
  /** 0061: the picker practice's siren waits this many seconds (Configuration -> Volunteers). */
  sirenAfterS: number;
```

and pass `sirenAfterS={sirenAfterS}` to the `PracticeRunner` whose `script={PICKER_SCRIPT}` (≈ line 298). The desk one gets nothing (its default).

- [x] **Step 3 (`PracticeRunner.tsx`):** import `chime` beside `buzz` and `useRinging` from `../../admin/(protected)/kit/sound`, and `DEFAULT_SIREN_AFTER_S` from `@/lib/alerts-shared`. Add the prop:

```ts
  sirenAfterS = DEFAULT_SIREN_AFTER_S,
```

with its type `/** 0061: a ring step chimes once, then sirens after this many seconds. */ sirenAfterS?: number;`. Replace `useRinging(!!step?.ring);` with:

```ts
  // 0061: a ring step chimes and buzzes once, then sirens once it has rung sirenAfterS seconds (0 = at once).
  // The ring step ticks every second (tick: true), so now moves on; since is the step's start.
  const ringing = !!step?.ring;
  useRinging(ringing && (now - since) / 1000 >= sirenAfterS);
  useEffect(() => {
    if (!ringing || sirenAfterS <= 0) return;
    chime();
    buzz(300);
  }, [ringing, sirenAfterS]);
```

- [x] **Step 4:** tsc 0; eslint on the three files 0; `grep` shows `v/practice/**` imports no `expo-client`, `inventory-client` or `corporate-client`, and its only fetches are `/api/v/practice` and `/api/v/practice/ring`.

## Task 7: The Picker ring card

**Files:** Create `assets/PickerRingCard.tsx`; Modify `assets/page.tsx` (imports, `VolunteersTab` ≈ 155-226)

- [x] **Step 1:** create the card:

```tsx
"use client";

import { useState } from "react";
import { Button, Card, TextField } from "@/components/ds";
import { SIREN_AFTER_MAX_S } from "@/lib/alerts-shared";
import { ResultBanner } from "../kit/ScanInput";
import { useAction } from "../inventory/useAction";

/**
 * Configuration -> Volunteers (0061): how long a picker's offer rings softly (one chime and one buzz) before the
 * siren starts. Saving needs Edit on Configuration (the API checks it again); View shows the value only.
 */
export default function PickerRingCard({
  eventId,
  sirenAfterS,
  readOnly,
}: {
  eventId: string;
  sirenAfterS: number;
  readOnly: boolean;
}) {
  const action = useAction("expo");
  const [value, setValue] = useState(String(sirenAfterS));
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const text = value.trim();
    const seconds = Number(text);
    if (text === "" || !Number.isInteger(seconds) || seconds < 0 || seconds > SIREN_AFTER_MAX_S) {
      setError(`Siren after 0 to ${SIREN_AFTER_MAX_S} seconds`);
      return;
    }
    setError(null);
    await action.run({ action: "siren-settings", eventId, seconds });
  }

  return (
    <Card title="Picker ring">
      {readOnly ? (
        <p className="text-14 text-ink">
          {sirenAfterS === 0 ? "Siren straight away" : `Siren after ${sirenAfterS} seconds unanswered`}
        </p>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-[240px]">
            <TextField
              label="Siren after (seconds unanswered)"
              type="number"
              inputMode="numeric"
              min={0}
              max={SIREN_AFTER_MAX_S}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
            />
          </div>
          <Button variant="dark" onClick={() => void save()} disabled={action.busy}>
            {action.busy ? "Saving…" : "Save"}
          </Button>
        </div>
      )}
      {error && <p className="mt-2 text-12 text-[#B42318]">{error}</p>}
      <p className="mt-2 text-12 text-ink-tertiary">
        Until then the phone chimes once and buzzes. 0 = siren straight away. A locked phone gets a notification every
        5 s either way.
      </p>
      <ResultBanner banner={action.alert} className="mt-3" />
    </Card>
  );
}
```

- [x] **Step 2 (`assets/page.tsx`):** import `PickerRingCard from "./PickerRingCard"`, and `loadSirenAfterS` with `listStations` from `@/lib/expo`. In `VolunteersTab`, after `const stations = …`:

```ts
  // 0061: the Picker ring card's value (10 before 0061 or on a failure).
  const sirenAfterS = event ? await loadSirenAfterS(event.id) : null;
```

and wrap the returned card:

```tsx
  return (
    <div className="flex flex-col gap-4">
      <VolunteersCard
        volunteers={volunteers}
        stations={stations}
        userCount={rows.filter((r) => r.role === "admin" || r.role === "staff").length}
        isAdmin={isAdmin}
        readOnly={readOnly}
        app={{ url: appUrl, label: volunteerAppLabel(appUrl), qrSvg }}
      />
      {event && sirenAfterS !== null && (
        <PickerRingCard eventId={event.id} sirenAfterS={sirenAfterS} readOnly={readOnly} />
      )}
    </div>
  );
```

- [x] **Step 3:** tsc 0; eslint on both files 0.

## Task 8: Whole checks

- [x] **Step 1:** `npx tsc --noEmit` exit 0.
- [x] **Step 2:** `npx eslint --max-warnings=0` on every changed `.ts`/`.tsx` file: 0.
- [x] **Step 3:** LF on every changed and new file (Python: no `\r`).
- [x] **Step 4:** practice safety as Task 6 Step 4.
- [x] **Step 5:** `npx next build --webpack` exit 0.

## Task 9: 0061 on production (the user)

- [x] **Step 1:** ask the user to apply `supabase/migrations/0061_siren_delay.sql` in the Supabase SQL editor, then run `supabase/tests/0061_siren_delay_test.sql`: expected `TEST REPORT: 0 failed`. (Before this, the app answers 10 and the card's Save fails; see Deploy order.)

## Task 10: Browser checks (read only, `http://localhost:3000`, the user's Chrome, admin)

Install the recorder after load (wrap `OscillatorNode.prototype.start` / `stop`, record `type`, `frequency.value` and time into `window.__osc`), as in the siren plan's Task 10.

- [x] **Step 1 (picker practice, `/v?as=picker`):** open Practice run from the account menu (a real click: it unlocks the sound), Begin, Start (inside `[role=dialog]`). At the ring step (≈ 10 s after Start): one 880 Hz + one 1320 Hz sine (the chime) at once, no 865 Hz square for ≈ 10 s, then the siren (square 865 Hz + square 1.11 Hz) starts once and doesn't restart. Accept stops it. Leave the practice.
- [x] **Step 2 (`/admin/assets?tab=volunteers`):** the Picker ring card shows 10 with Save, and the help line; no console errors. **Don't press Save** (production).
- [x] **Step 3 (`/v?as=picker`):** the real station renders, no console errors (no offer is expected; don't press Start).

## Task 11: Commit and push (after the user's yes)

- [x] **Step 1:** `git fetch`; rebase if `main` moved. One commit: the code, 0061 and its test, this plan, the design doc and the Task 13 Step 3 tick in `docs/siren-and-scan-sounds-plan.md`. Message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never `.env.local`, `.taste-skill/`, `shots/`, `.playwright-mcp/`, `AGENTS.md`, `CLAUDE.md`.
- [x] **Step 2:** push; check that the Vercel production deploy is READY.

## Task 12: Phone check (the user)

- [ ] **Step 1 (iPhone, app reopened):** picker practice: at the ring step one chime and a buzz, then the siren after ≈ 10 s, stopped by Accept.
- [ ] **Step 2:** set 0 on the card, reopen the practice: the siren at once, no chime. Set it back to 10 (or the event's choice).
- [ ] **Step 3:** a real offer to a test picker with the app open: chime, then the siren after X s until Accept or Decline.

## Spec coverage

| Design | Where |
|---|---|
| 2 Behaviour: chime once + buzz, siren after X, server clock, already-old offer, X = 0, unchanged parts | Tasks 5, 6 (choices B, C, D) |
| 3 Storage: column, check, `kit_siren_settings`, kit_log, rights, test | Tasks 1, 2, 9 |
| 4.1 Picker ring card, View, Edit on Configuration | Tasks 4 (choice E), 7 |
| 4.2 Picker station | Tasks 3, 4, 5 |
| 4.3 Practice | Task 6 |
| 5 Testing | Tasks 8, 10, 12 |

## Progress

| Date | What |
|---|---|
| 2026-12-12 | Plan written (design `docs/siren-delay-design.md` approved; code surveyed: PickerStation refresh and ringing, PracticeRunner ring step, `/v` page props, expo API `ACTION_PAGE` and `allowed`, Volunteers tab, 0053 `kit_alert_settings`). |
| 2026-12-12 | Plan approved. Task 1: test written; on PGlite up to 0060 it fails (`column "siren_after_s" does not exist`). |
| 2026-12-12 | Task 2: 0061 written; PGlite 0001–0061 + seed + test: TEST REPORT: 0 failed (14 checks); 0061 applied twice: 0 failed; the 0060 test after 0061: 0 failed. |
| 2026-12-12 | Tasks 3–8 DONE (uncommitted): loader + constants, API (`siren-settings`, `sirenAfterS` in picker-state), PickerStation (chime once, siren after X by the server clock), practice (page → VolunteerApp → PracticeRunner), Picker ring card on the Volunteers tab. tsc 0, eslint 0 on 9 files, no CR, practice safety ok, `next build --webpack` exit 0. Next: Task 9 (the user applies 0061 + runs the test). |
| 2026-12-12 | Task 9 DONE: the user applied 0061 and ran its test on production: TEST REPORT: 0 failed (14 PASS); checked read-only through the app's server client: siren_after_s = 10 (alert_after_s 60), no test0061 kit_log lines left. |
| 2026-12-12 | Task 10 DONE (read only, the user's Chrome, localhost, admin): picker practice at 10 s: at the ring one 880 + 1320 Hz chime and a 300 ms buzz, then the siren (square 865 + square 1.11 Hz) started once 10.0 s later with the [400,200,400] buzz every 2 s; Accept stopped it within 4 ms; left with Leave; the real station stayed paused, no errors. Volunteers tab: the Picker ring card shows 10, the field, Save and the help line, under the volunteers list; no console errors; Save not pressed. |
| 2026-12-12 | Task 11 DONE: main had not moved; one commit b583817 (14 files), pushed; every committed file 0 CR (Python); Vercel production deploy READY. Left: Task 12 iPhone check (the user). |
