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
