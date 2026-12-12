# Picker siren delay: design

Status: agreed design, 12 Dec 2026. Brainstorm answers 1–3 and design sections 1–4 approved by the user on 12 Dec. Not built yet. Plan: `docs/siren-delay-plan.md` (next).
Builds on: `docs/siren-and-scan-sounds-plan.md` (the siren, live since 3aa7ad3; iPhone fix 552cc78) and `docs/continuous-ring-plan.md` (0060: an offer rings every 5 s until answered).

## 1. Why

Since 3aa7ad3, a new picker offer sets off the loud siren the moment it lands on an open screen. A picker looking at the screen answers in a few seconds, and the siren is too much for that. The user wants a softer start: the siren only if the offer stays unanswered for X seconds (default 10), with X set by an admin on the Volunteers page.

## 2. Behaviour

Brainstorm answers (12 Dec): (1) before the siren: **chime once + buzz**; (2) **picker offers only**; (3) the **practice follows the same setting**.

- **A new offer** on an open picker screen: one chime (880 + 1320 Hz) and one buzz (300 ms), once per offer.
- **Still unanswered X seconds after the offer was made:** the siren starts and runs non-stop until Accept or Decline, as today.
- X is counted from the offer's server time (`offered_at`, the clock of the card's "Ringing m:ss" counter), so reopening the app or a late poll doesn't restart the count. An app opened on an offer already older than X sirens at once, with no chime first.
- **X = 0:** the siren starts straight away, with no chime (today's behaviour).
- Range 0–60 s, default 10.
- **Unchanged:** desk and Floor/Corporate board alerts siren at once (they already mean something waited too long); a locked phone gets the push every 5 s from the offer (0060); the Not answered alert still comes after `alert_after_s` (20–600 s, 60 by default); scan sounds.

## 3. Setting and storage

- **Migration 0061 (`supabase/migrations/0061_siren_delay.sql`):** `kit_stock_settings.siren_after_s int not null default 10`, check `between 0 and 60`. Events without a settings row read as 10.
- **`kit_siren_settings(p_event_id uuid, p_seconds int, p_admin text) returns jsonb`**, written like `kit_alert_settings` (0053):
  - refuses a missing value or one outside 0–60 (`{ok: false, message: 'Siren after 0 to 60 seconds'}`);
  - the same value: `{ok: true}` with "already" in the message;
  - otherwise it upserts the row (`updated_by`, `updated_at`) and writes one `kit_log` line (`action 'siren-settings'`, detail `siren after N s`);
  - service role only (revoked from public, anon and authenticated).
- **Test (`supabase/tests/0061_siren_delay_test.sql`)** in the house style (raise-to-report, everything rolled back):
  - the column, its default of 10 and the check;
  - -1 and 61 refused; 0, 10 and 60 stored;
  - the same value answers "already";
  - one `kit_log` line per change;
  - rights.

  It runs on PGlite here first; then the user applies the migration and runs the test in the Supabase SQL editor.
- No earlier migration or test is edited.

## 4. Screens

### 4.1 Configuration → Volunteers: the Picker ring card

A small Dock card on the Volunteers tab (`/admin/assets?tab=volunteers`):

- Title **Picker ring**. One number field: "Siren after [10] seconds unanswered", then **Save**.
- Help line: "Until then the phone chimes once and buzzes. 0 = siren straight away. A locked phone gets a notification every 5 s either way."
- Save shows the answer as the usual banner and refreshes the tab.
- **View** access on Configuration: the value as text, no field and no Save. Saving needs **Edit** on Configuration, checked again on the server.

### 4.2 Picker station

- The picker state the station polls (`src/lib/expo.ts`) gains `sirenAfterS`.
- `PickerStation`:
  - a new offer id: `chime()` + `buzz(300)` once, unless the offer is already X s old when first seen or X is 0;
  - `useRinging(offered && !busy && ringingFor(offeredAt) >= sirenAfterS)`, using the 1 s tick that already runs while an offer stands.

### 4.3 Picker practice

- The `/v` page passes `sirenAfterS` (read on the server with the event) to the practice runner. The practice still imports no kit API client and still makes only its two requests.
- The ring step: chime + buzz when the ring starts, the siren once X seconds have passed since it started, stopped by Accept or Leave. The ring step lasts up to 60 s, so any X up to 60 is reached.
- The admin preview behaves the same.

## 5. Testing

- tsc, eslint (0 warnings), LF on every changed file; practice safety (no kit API client, only `/api/v/practice` and `/api/v/practice/ring`); `next build --webpack`.
- Browser checks: read only, on `http://localhost:3000` in the user's Chrome, with the oscillator recorder.
  - **Picker practice at the default 10 s:** one 880 + 1320 chime when the ring starts, no siren for about 10 s, then the siren starts once; Accept stops it.
  - **Volunteers tab:** the card shows 10.

  Saving a value writes to production: not done in the checks; the user tries other values.
- The user's iPhone: an offer chimes, then sirens after 10 s.
