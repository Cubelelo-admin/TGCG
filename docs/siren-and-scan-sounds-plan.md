# Siren and scan sounds Implementation Plan

> **For agentic workers:** steps use checkbox (`- [ ]`) syntax for tracking. Tick each step when it is done and add a Progress row.

**Goal:** While the app is open, a ringing offer or alert plays a loud two-tone siren non-stop until someone answers it, in place of today's soft chime every 2 s. Every scan makes a sound: a short bright beep when the scan is accepted, a low double tone when it's refused. The sounds play even when an iPhone is on silent.

**Why (12 Dec 2026):** on the user's locked iPhone the continuous ring (0060) gives a standard notification tone every ~5 s. They want it to ring like a phone call. A web app can't do that on a locked phone (no call-style ring and no custom or looping sound for web push, on iPhone or Android), so the call-like ring happens **while the app is open**: the picker station already keeps the screen awake while the picker is on shift. With the phone locked, the 5 s pushes stay as the backup.

**Answers (12 Dec 2026, in chat):** 1 = two-tone siren (high-low, ambulance style, non-stop); 2 = the siren replaces the chime for **offers and for desk and floor alerts**; 3 = a beep on an accepted scan plus a low tone on a refused one; 4 = play even when the iPhone is on silent.

**Architecture:** all sound moves to one shared `AudioContext` in `kit/sound.ts`. The first touch or key press anywhere unlocks it, and later touches resume it if the phone suspended it. On iPhone the page asks for a "playback" audio session, which ignores the silent switch. The siren is a square-wave tone whose pitch a slow square wave flips between 960 Hz and 770 Hz every 0.45 s. It runs as long as `useRinging(true)` and the page is visible. Scan verdicts come back from each station's scan handler as `true` (accepted), `false` (refused) or nothing (no sound). The two scan fields play the sound: `ScanInput` and the picker's `TaskScreen`. No migration, no server change.

**Tech stack:** React 19.2 client components, the Web Audio API (`AudioContext`, `OscillatorNode`, `GainNode`), `navigator.audioSession` (Safari 16.4+, feature-detected), `navigator.vibrate` (Android only, as today).

**Testing note:** no JS test runner and no server change. Per task: `npx tsc --noEmit` and `npx eslint --max-warnings=0 <files>`. Then `npx next build --webpack`. Browser checks on `http://localhost:3000` cannot hear sound: they count the oscillators the page starts by wrapping `AudioContext.prototype.createOscillator` from the page console (Task 10). The user does the phone checks (Task 12).

**Commit:** one, at Task 11, only after the user's yes and a `git fetch`. The uncommitted Task 9–10 ticks in `docs/continuous-ring-plan.md` go in the same commit.

Short paths: `kit/…` = `src/app/(app)/admin/(protected)/kit/…`, `v/…` = `src/app/(app)/v/…`.

---

## Ground rules

- No migration and no server change. A practice run still writes no kit data, and `v/practice/**` imports no kit API client. Importing `kit/sound.ts` is allowed there, as it already is.
- Files stay LF (check with Python). No `window.confirm`. Codes are never monospace. The user's email goes into no file, commit or log line.
- Dev server: `http://localhost:3000`, never `127.0.0.1`. It uses the production database, so browser checks are read only. **Never press Start or Pause on the real picker station.** On the practice, click only inside `[role=dialog]`.
- Other people push to `main`: `git fetch` before the push.

## Choices this plan makes

| | Choice | Why |
|---|---|---|
| A | **One shared `AudioContext`** for every sound. `chime()` moves onto it too. Today each chime makes a new context, and on iPhone a context made outside a touch stays suspended, so a chime after a server reply may never sound. | iPhone only resumes a context inside a touch. |
| B | **Unlock and resume on any touch or key press**: document-level `pointerdown`, `touchend` and `keydown` listeners in the capture phase, kept for the page's life. The first one also plays a one-sample silent buffer. Becoming visible tries `resume()` as well. A sound asked for while the context isn't running is **skipped**, not queued, so a beep never plays late. | A hardware scanner's key presses unlock it too. A late beep would mislead. |
| C | **iPhone silent switch:** set `navigator.audioSession.type = "playback"` before the context is made, where the API exists (Safari 16.4+). Elsewhere nothing changes. Side effect: these sounds pause the phone's music. | Answer 4. Loudness follows the **media volume**, not the ringer volume: Task 12 and the event checklist say so. |
| D | **Siren:** a square-wave carrier at 865 Hz with ±95 Hz from a 1.11 Hz square LFO, giving 960 Hz then 770 Hz, 0.45 s each, starting high. Level 0.2, with a 50 ms fade in and out. One node graph runs until it is stopped, so it never re-schedules. | Answer 1. Non-stop with no gaps or timer jitter. |
| E | **`useRinging(on)`** keeps its name and its callers. While `on` and visible it runs the siren (started on the next 2 s tick if the context was still locked) and vibrates `[400, 200, 400]` every 2 s on Android. Hidden: the siren stops. Visible again: it restarts. `on` turning false, or unmount: it stops at once. | Callers today: picker offer (`PickerStation`), desk alerts (`DeskStation`), practice ring step (`PracticeRunner`). All get the siren with no change. |
| F | **Floor board and Corporate board** add `useRinging(alerts.some((a) => a.ringing))` for their own pushed alerts (Floor: expo alerts; Corporate: corporate alerts). It rings until **Seen**, as the desk does. Their one-off chime and `buzz(300)` for a new red issue stay. | Answer 2. Restock's new-alert chime is not a desk or floor alert: it stays a chime. |
| G | **Scan sounds:** `scanOk()` is an 1800 Hz sine for 120 ms at 0.35. `scanRefused()` is two 220 Hz square blips, 140 ms each, 80 ms apart, at 0.22. `scanSound(verdict)` plays `true` → ok, `false` → refused, nothing → no sound. Vibration stays as it is today (the stations' own `buzz` / `buzzFor`, and the camera's 60 ms read buzz). | Answer 3. The sound is added to the vibration; it doesn't replace it. |
| H | **Verdict type:** `export type ScanVerdict = boolean \| void` in `kit/sound.ts`. `ScanInput`'s `onScan` becomes `(value: string) => ScanVerdict \| Promise<ScanVerdict>` and it calls `scanSound(await onScan(v))`. `TaskScreen` already gets a boolean from `onScan` and calls `scanSound(moved)`. Each field's own practice-code refusal (`ScanInput` 55-60, `TaskScreen` 96-100) calls `scanRefused()`. | Two places play sound; the handlers only report. |
| I | **What counts as accepted:** the code was recognised and taken for this step, **even when an amber note shows** (e.g. a desk lookup of an already collected runner shows the runner). **Refused:** wrong code, not found, not in this part, already scanned, or the server said no (including the picker's amber `already` / `bin-first` / `not-all-picked` answers: the task didn't move on). **No sound:** empty input, no desk chosen, a camera repeat of a used code. | One rule for every station (survey of 12 Dec). |
| J | **Desk runner QR (the hand-over's last scan)** beeps when the pop-up's own check passes; the server call runs after the pop-up closes. If the server then refuses, `handOver` adds `scanRefused()` next to its existing `buzz()`. | The scan is fire-and-forget by design (instant hand-over). |
| K | **No double sounds:** the picker's shirt chime (`PickerStation` 226) and the practice shirt chime (`v/practice/scripts/picker.tsx` 82) go: the beep replaces them. The corporate task's "task done" chime (`onDone`) stays: beep for the scan, then the chime for done. | A shirt scan would otherwise beep and chime together. |
| L | **Inventory Items "learn" scan** (an admin page) gets the sounds too: it's a `ScanInput`. | Same field, same behaviour. |

## File map

| File | Change |
|---|---|
| `kit/sound.ts` | shared context, unlock, `chime`, `scanOk`, `scanRefused`, `scanSound`, `ScanVerdict`, siren, `useRinging` |
| `kit/expo-client.ts` | re-export `scanOk`, `scanRefused`, `scanSound` beside `buzz, chime, useRinging` |
| `kit/ScanInput.tsx` | `onScan` verdict type; `scanSound`; practice refusal tone |
| `kit/picker/TaskScreen.tsx` | `scanSound(moved)`; practice refusal tone |
| `kit/picker/PickerStation.tsx` | drop the shirt chime |
| `kit/picker/CorporateTask.tsx` | `onScan`, `scanDrop`, `scanBib`, `checkRun` return a verdict |
| `kit/desk/DeskStation.tsx` | `onScan` and the hand-over pop-up's `onScan` return a verdict; `handOver` refusal tone |
| `kit/handover/HandoverStation.tsx` | `scanOut` returns a verdict |
| `kit/restock/RestockStation.tsx` | `onScan`, `openBox`, `refilled` return a verdict |
| `kit/inbound/InboundStation.tsx` | `onScan`, `hold`, `place`, `reprintScan`, `look` return a verdict |
| `kit/inbound/MakeKits.tsx` | the inline `onScan` returns `res?.ok` |
| `inventory/ItemsTab.tsx` (`src/app/(app)/admin/(protected)/inventory/`) | `learn` returns `res.ok` |
| `kit/floor/FloorBoard.tsx`, `kit/floor/CorpBoard.tsx` | `useRinging` on ringing alerts |
| `v/practice/scripts/desk.tsx` | the two inline `onScan`s return a verdict |
| `v/practice/scripts/picker.tsx` | drop the shirt chime |
| `docs/siren-and-scan-sounds-plan.md` | this plan |

---

## Task 1: The sound engine (`kit/sound.ts`)

- [x] **Step 1:** replace the file with:

```ts
"use client";

import { useEffect } from "react";

/*
 * The volunteer screens' sounds, all from one shared AudioContext (no audio files). Here, not in expo-client, so the
 * practice run (v/practice) can ring and beep without importing the kit API client. expo-client re-exports them.
 *
 * Phones let a page make sound only after a touch, and an iPhone resumes a context only inside one: so the first
 * touch or key press anywhere unlocks it, and every later one resumes it if the phone suspended it. A sound asked
 * for while it can't play is skipped, never played late. On iPhone the audio session is "playback", so the silent
 * switch doesn't mute these sounds (the media volume sets how loud they are).
 */

/** What a scan handler answers: true = accepted (beep), false = refused (low tone), nothing = no sound. */
export type ScanVerdict = boolean | void;

let ctx: AudioContext | null = null;
let unlocked = false;

function context(): AudioContext | null {
  if (ctx) return ctx;
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    // Safari 16.4+: play like media, so the silent switch doesn't mute it.
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = "playback";
  } catch {
    // Not offered: the default session.
  }
  try {
    ctx = new Ctx();
  } catch {
    return null;
  }
  return ctx;
}

/** Inside a touch or key press: resume the context; the first time, play one silent sample (iPhone's unlock). */
function wake() {
  const c = context();
  if (!c) return;
  if (c.state !== "running") void c.resume().catch(() => undefined);
  if (!unlocked) {
    unlocked = true;
    try {
      const source = c.createBufferSource();
      source.buffer = c.createBuffer(1, 1, 22050);
      source.connect(c.destination);
      source.start(0);
    } catch {
      unlocked = false;
    }
  }
}

if (typeof window !== "undefined") {
  for (const type of ["pointerdown", "touchend", "keydown"] as const) {
    document.addEventListener(type, wake, { capture: true, passive: true });
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && ctx && ctx.state !== "running") void ctx.resume().catch(() => undefined);
  });
}

/** The context when it can sound now; otherwise null (and a quiet try to resume it). */
function ready(): AudioContext | null {
  const c = ctx;
  if (!c) return null;
  if (c.state !== "running") {
    void c.resume().catch(() => undefined);
    return null;
  }
  return c;
}

/** One tone: `at` seconds from now, `length` seconds long, with 10 ms / 20 ms edges so it doesn't click. */
function tone(c: AudioContext, freq: number, at: number, length: number, level: number, wave: OscillatorType) {
  const t = c.currentTime + at;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = wave;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(level, t + 0.01);
  gain.gain.setValueAtTime(level, t + length - 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(c.destination);
  osc.start(t);
  osc.stop(t + length + 0.01);
}

/** Short two-tone chime: something new to look at (a ready order, a refilled bin, a task done). */
export function chime() {
  const c = ready();
  if (!c) return;
  tone(c, 880, 0, 0.16, 0.25, "sine");
  tone(c, 1320, 0.18, 0.16, 0.25, "sine");
}

/** An accepted scan: one short bright beep. */
export function scanOk() {
  const c = ready();
  if (c) tone(c, 1800, 0, 0.12, 0.35, "sine");
}

/** A refused scan: two low blips. */
export function scanRefused() {
  const c = ready();
  if (!c) return;
  tone(c, 220, 0, 0.14, 0.22, "square");
  tone(c, 220, 0.22, 0.14, 0.22, "square");
}

/** The sound for a scan handler's answer (see ScanVerdict). */
export function scanSound(verdict: ScanVerdict) {
  if (verdict === true) scanOk();
  else if (verdict === false) scanRefused();
}

export function buzz(ms = 200) {
  if (typeof navigator !== "undefined") navigator.vibrate?.(ms);
}

const SIREN_HIGH = 960;
const SIREN_LOW = 770;
/** Seconds on each pitch. */
const SIREN_HALF = 0.45;
const SIREN_LEVEL = 0.2;

/** Starts the two-tone siren; answers its stop, or null when the context can't sound yet. */
function startSiren(): (() => void) | null {
  const c = ready();
  if (!c) return null;
  const osc = c.createOscillator();
  const lfo = c.createOscillator();
  const depth = c.createGain();
  const gain = c.createGain();
  osc.type = "square";
  osc.frequency.value = (SIREN_HIGH + SIREN_LOW) / 2;
  // A square LFO flips the pitch between high and low; it starts on its high half.
  lfo.type = "square";
  lfo.frequency.value = 1 / (2 * SIREN_HALF);
  depth.gain.value = (SIREN_HIGH - SIREN_LOW) / 2;
  lfo.connect(depth).connect(osc.frequency);
  const t = c.currentTime;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(SIREN_LEVEL, t + 0.05);
  osc.connect(gain).connect(c.destination);
  osc.start(t);
  lfo.start(t);
  return () => {
    const now = c.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(Math.max(gain.gain.value, 0.0001), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.stop(now + 0.06);
    lfo.stop(now + 0.06);
  };
}

/**
 * 0053 (choice D) → 12 Dec siren: while `on` and the page is visible, the two-tone siren sounds non-stop and an
 * Android phone vibrates every 2 s, so an offer or an alert keeps ringing in the open app until someone acts on it.
 * Hidden: the siren stops; visible again: it starts again. Not yet unlocked (no touch yet): it starts on the first
 * 2 s tick after one.
 */
export function useRinging(on: boolean) {
  useEffect(() => {
    if (!on) return;
    let stop: (() => void) | null = null;
    const tick = () => {
      if (document.visibilityState !== "visible") {
        stop?.();
        stop = null;
        return;
      }
      stop ??= startSiren();
      if (typeof navigator !== "undefined") navigator.vibrate?.([400, 200, 400]);
    };
    tick();
    const timer = setInterval(tick, 2000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      stop?.();
      if (typeof navigator !== "undefined") navigator.vibrate?.(0);
    };
  }, [on]);
}
```

- [x] **Step 2:** in `kit/expo-client.ts` line 7: `export { buzz, chime, scanOk, scanRefused, scanSound, useRinging } from "./sound";` and `export type { ScanVerdict } from "./sound";`.
- [x] **Step 3:** `npx tsc --noEmit`; eslint on both files.

## Task 2: The two scan fields

- [x] **Step 1 (`kit/ScanInput.tsx`):** import `{ buzz, scanRefused, scanSound, type ScanVerdict } from "./sound"`. The prop type becomes `onScan: (value: string) => ScanVerdict | Promise<ScanVerdict>;`. In `submit`: in the practice-code refusal, call `scanRefused()` after `buzz()`. Replace `await onScan(v);` with `scanSound(await onScan(v));`.
- [x] **Step 2 (`kit/picker/TaskScreen.tsx`):** import `{ buzz, scanRefused, scanSound } from "../sound"`. In `scan()`: the practice-code refusal calls `scanRefused()` after `buzz()`. Replace the last line with:

```ts
    const moved = await onScan(value);
    scanSound(moved);
    if (moved && task.kind !== "tshirt") usedCodes.current.add(value);
```

- [x] **Step 3:** tsc + eslint. Until Tasks 3–8 are done, a handler that still returns nothing just stays silent (no error).

## Task 3: Desk (`kit/desk/DeskStation.tsx`) and the desk practice

Line numbers from the 12 Dec survey; check them before editing.

- [x] **Step 1:** `onScan` (175-223) becomes `async function onScan(raw: string): Promise<ScanVerdict>`: the `!station` return → `return;`; the stock/hero refusal (179-186), the failed order preview (192-195) and the failed lookup (205-209) → `return false;`; the pop-up opening (197-200) → `return true;`; the end (lookup shown, amber or not) → `return true;` (choice I).
- [x] **Step 2:** the hand-over pop-up's `onScan` (706-756), synchronous: `function onScan(raw: string): ScanVerdict`. Every branch that calls `wrong(...)` returns `false` (write `{ wrong(...); return false; }` where it's a one-line `else`); every branch that moves the step (hole 709-714, bag 717-725, hero 732-739) returns `true`; the runner QR that calls `onConfirm` (755) returns `true` (choice J).
- [x] **Step 3:** `handOver`: where the server refusal calls `buzz()` (296-299), add `scanRefused()`.
- [x] **Step 4 (`v/practice/scripts/desk.tsx`):** the inline `onScan` at ~98 and ~152 return `true` on the accepted path (99, 153) and `false` on the two coached refusals (100-101, 155-156).
- [x] **Step 5:** tsc + eslint on both.

## Task 4: Picker (`PickerStation`, `CorporateTask`, picker practice)

- [x] **Step 1 (`kit/picker/PickerStation.tsx`):** in `onTaskScan` (219-231), drop `else if (res.result === "shirt") chime();` (choice K). It already returns `res.ok`, which `TaskScreen` turns into the sound. Remove `chime` from the import only if nothing else in the file uses it (the refilled-bin chime and `onDone` still do).
- [x] **Step 2 (`kit/picker/CorporateTask.tsx`):** `onScan` (197-231) and its helpers `scanDrop`, `scanBib` and `checkRun` return `Promise<ScanVerdict>`: each `say(false, …)` path returns `false`, each `say(true, …)` path returns `true`, each `await act(…)` path returns `res?.ok ?? false`, and the early return at 199 returns nothing. `onScan` returns what the helper returns (`return scanDrop(v)` etc.).
- [x] **Step 3 (`v/practice/scripts/picker.tsx`):** drop the `chime()` in `teeScan` (82) and its import if unused. `teeScan` and `bibScan` already return booleans.
- [x] **Step 4:** tsc + eslint on the three.

## Task 5: Handover and Restock

- [x] **Step 1 (`kit/handover/HandoverStation.tsx`):** `scanOut` (210-218) returns `ScanVerdict`: no order or empty → nothing; "isn't waiting for this handover" (213) and "already scanned" (214) → `false`; scanned out (215-217) → `true`.
- [x] **Step 2 (`kit/restock/RestockStation.tsx`):** `openBox` and `refilled` return `Promise<boolean>` (refusals `false`, success `true`, `refilled` = `res.ok`). `onScan` (169-187) returns `Promise<ScanVerdict>`: the `refuse(...)` paths (171, 177, 182, 183) → `false`; the stack chosen (178-180) → `true`; `return openBox(v)`, `return refilled(v)`.
- [x] **Step 3:** tsc + eslint on both.

## Task 6: Inbound (`InboundStation`, `MakeKits`)

- [x] **Step 1 (`kit/inbound/InboundStation.tsx`):** `hold` and `place` return `Promise<boolean>` (`res.ok`, and `false` on their early refusals). `onScan` (528-541): `return hold(v)`, the "no box held" refusal (531-538) → `false`, `return place(v)`. `reprintScan` (544-557): the early refusal → `false`; the end → `sent.tone === "done"`. `look` (675-694): the BIB-folder refusal (677-680) and the failed lookup (684-688) → `false`; found → `true`.
- [x] **Step 2 (`kit/inbound/MakeKits.tsx`):** the inline `onScan` (288-292) ends `return res?.ok ?? false;` (with `const res = await act(…)`).
- [x] **Step 3:** tsc + eslint on both.

## Task 7: Inventory Items learn scan

- [x] **Step 1 (`src/app/(app)/admin/(protected)/inventory/ItemsTab.tsx`):** `learn` (174-176) returns `(await action.run(…))?.ok ?? false` (check `useAction`'s return shape at `useAction.ts:25-32`).
- [x] **Step 2:** tsc + eslint.

## Task 8: Floor and Corporate boards ring until Seen

- [x] **Step 1 (`kit/floor/FloorBoard.tsx`):** add `useRinging` to the `../expo-client` import; after `const alerts = …` (≈ line 109): `useRinging(alerts.some((a) => a.ringing));`.
- [x] **Step 2 (`kit/floor/CorpBoard.tsx`):** the same after `const alerts = …` (line 79).
- [x] **Step 3:** tsc + eslint on both.

## Task 9: Whole checks

- [x] **Step 1:** `npx tsc --noEmit` exit 0.
- [x] **Step 2:** `npx eslint --max-warnings=0` on every changed file: 0.
- [x] **Step 3:** LF on every changed file (Python: no `\r`).
- [x] **Step 4:** practice safety: `v/practice/**` imports no kit API client (the lint rule passes), and its only fetches are still `/api/v/practice` and `/api/v/practice/ring`.
- [x] **Step 5:** `npx next build --webpack` exit 0.

## Task 10: Browser checks (read only, `http://localhost:3000`, admin)

Sound can't be heard here. Before each check, run in the page console (javascript tool) a counter that wraps `AudioContext.prototype.createOscillator` and records each oscillator's `type` and `frequency.value` into `window.__osc`.

- [x] **Step 1 (picker practice, `/v?as=picker`):** Begin, Start (clicks inside `[role=dialog]` only). At the ring step: one square oscillator at 865 Hz plus a square LFO at ~1.11 Hz start once, not every 2 s. Accept → the siren stops (gain ramps down; no new oscillators). The T-shirt scans (Pretend scan): one 1800 Hz sine per accepted shirt, and no chime (880/1320). "Try a wrong code" → two 220 Hz squares.
- [x] **Step 2 (desk practice, `/v?as=desk`):** Pretend scan → a beep; a wrong code → the low tone; the hand-over pop-up's scans the same.
- [x] **Step 3:** a real station refuses a `PRACTICE-` code with the low tone (type one into the real desk scan field without submitting anything else; it never reaches the server).
- [x] **Step 4:** Floor board and Corporate board render with no console errors. If an alert is ringing on production, the siren starts; if none is, note "not seen".
- [x] **Step 5:** before any touch on a fresh load, no oscillator starts (the context is locked) and nothing throws.

## Task 11: Commit and push (after the user's yes)

- [x] **Step 1:** `git fetch`; rebase if `main` moved. One commit with the code, this plan, and the `docs/continuous-ring-plan.md` ticks. Message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- [x] **Step 2:** push; check that the Vercel deploy is READY.

## Task 12: Phone checks (the user)

- [ ] **Step 1 (iPhone, silent switch ON, media volume up):** picker practice with the app open. The siren sounds non-stop from the ring step and stops on Accept. Scans beep; a wrong code gives the low tone.
- [ ] **Step 2 (iPhone):** lock the phone during the ring step. The 5 s pushes arrive. Open the app: the siren sounds (at the latest, after the first touch).
- [ ] **Step 3 (Android):** the same, plus vibration with the siren.
- [ ] **Step 4:** a real offer on a test picker with the app open: the siren runs until Accept or Decline. A desk alert and a Floor board alert run the siren until Seen.
- [ ] **Step 5 (event checklist):** volunteers turn up the **media** volume (the ringer volume doesn't set it), and keep the app open on screen during their shift.

## Task 13: iPhone unlock fix (after the user's iPhone heard nothing, 12 Dec)

The user's iPhone (home-screen app, reopened after the deploy, media volume up) played no siren and no scan beep in the picker practice. Decision in chat: no native app and no lock-screen siren (a web app can't sound while locked or in the background); volunteers keep the app on screen; the 5 s pushes stay as the locked-phone ring.

- [x] **Step 1 (`kit/sound.ts`):** unlock on `pointerdown`, `pointerup`, `touchend`, `click` and `keydown` (on a phone the lift of the finger is the tap, not the press); iPhone only, a silent looping `<audio>` (a 0.1 s WAV built in the page as a blob URL) starts on a tap while the app is on screen and pauses when hidden, so iOS treats the app as media (the silent switch doesn't mute it on any iOS version, and a context that went quiet while "running" after the app came back, WebKit bug 291892, wakes); `chime`, `scanOk` and `scanRefused` go through `play()`, which waits up to 1 s for a resume started by a tap under 1 s ago instead of skipping the sound. The siren and `useRinging` are unchanged.
- [x] **Step 2:** tsc 0, eslint 0, LF; localhost (the user's Chrome): with no earlier gesture, one real Enter on `PRACTICE-B4` in the real desk field plays the two 220 Hz squares (before: skipped); the silent WAV decodes (0.1 s) and plays; `next build --webpack` exit 0.
- [x] **Step 3:** commit + push (after the user's yes); deploy READY.
- [ ] **Step 4 (the user, iPhone):** fully close the app, reopen, Practice run: the first Pretend scan beeps, the ring step sirens until Accept; then the same with the silent switch ON. If it's still silent, say the iOS version (Settings > General > About).

## Spec coverage

| Ask | Where |
|---|---|
| Call-like ring until answered (app open) | Task 1 (siren, `useRinging`), callers unchanged; Task 8 boards |
| Siren also for desk and floor alerts | choice F, Tasks 1 and 8 |
| Sound on every successful scan | choices G–L, Tasks 2–7 |
| Low tone on a refused scan | choices G–I, Tasks 2–7 |
| Plays on iPhone silent | choice C, Task 1; checked in Task 12 |

## Progress

| Date | What |
|---|---|
| 2026-12-12 | Plan written (answers 1–4 in chat; scan handlers surveyed). |
| 2026-12-12 | Plan approved. Tasks 1–6 DONE (uncommitted): sound.ts engine + siren + scan sounds, expo-client re-exports; ScanInput + TaskScreen play the verdict; verdicts in Desk (+ hand-over pop-up, handOver refusal tone), desk practice, CorporateTask (`say` answers ok), PickerStation (shirt chime dropped), picker practice (chime dropped), Handover, Restock (`refuse` answers false), Inbound (hold/place/reprintScan/look), MakeKits. tsc 0 and eslint 0 after each task. DeskStation, HandoverStation, PickerStation and v/practice/scripts/picker.tsx were CRLF in the working tree: written back LF. Session ended by the user before Task 7 (ItemsTab `learn`: return `(await action.run(…)).ok`; `useAction.run` returns `res`) and Task 8 (FloorBoard line ~109 and CorpBoard line 79: `useRinging(alerts.some((a) => a.ringing))`, add `useRinging` to their `../expo-client` import). |
| 2026-12-12 | Tasks 7–9 DONE (uncommitted): ItemsTab `learn` returns `(await action.run(…)).ok` (Promise<boolean>), so a learned code beeps and a refused one gives the low tone; FloorBoard and CorpBoard call `useRinging(alerts.some((a) => a.ringing))` (FloorBoard was CRLF in the working tree: written back LF). Whole checks: tsc 0, eslint 0 on all 16 changed files, no CR in any changed file, v/practice imports no kit API client (sound.ts imports only react) and fetches only /api/v/practice and /api/v/practice/ring, `next build --webpack` exit 0. Next: Task 10 browser checks after the user's yes. |
| 2026-12-12 | Task 10 DONE (read only, the user's Chrome on http://localhost:3000, admin; recorder wrapped OscillatorNode start/stop). Step 5: fresh /v load, no touch: 0 oscillators, no errors. Step 1 (picker practice, dialog buttons only; the real station stayed paused): the siren (square 865 Hz + square LFO 1.11 Hz) started once ~10 s after Start and never restarted over ~15 s of ringing; Accept stopped both within 4 ms; each shirt and the pigeonhole: one 1800 Hz sine; wrong code: two 220 Hz squares; no 880/1320 chime at all. Step 2 (desk practice + hand-over pop-up): pass, pigeonhole, bag box and pass each one 1800 Hz sine; wrong code two 220 Hz squares (both in the page and the pop-up); left with Leave. Step 3: PRACTICE-B4 in the real desk field: two 220 Hz squares + "That's a practice code", nothing sent. Step 4: Floor (Expo) and Corporate boards render, no console errors; production has no kit alerts (the 14 Expo items are low-stock issues), so no siren: "not seen" live. A ringing alert injected into the board poll response in the page only: the siren started once on each board and stopped when it went away; the boards' existing new-red chime (880/1320) plays once with it. |
| 2026-12-12 | Task 11 DONE: main had not moved; one commit 3aa7ad3 (16 code files + both plans), pushed; Vercel production deploy READY. Left: Task 12 phone checks (the user). |
| 2026-12-12 | Task 13 Steps 1-2 DONE (uncommitted): iPhone unlock fix in sound.ts (silent <audio> loop on iOS while on screen, unlock on the finger's lift and click, scan sounds wait up to 1 s for the tap's resume). Decision: app on screen + 5 s pushes; no native app. |
| 2026-12-12 | Task 13 Step 3 DONE: pushed 552cc78, Vercel production deploy READY. Left: Step 4 iPhone check (the user). |
