"use client";

import { useEffect } from "react";

/*
 * The volunteer screens' sounds, all from one shared AudioContext (no audio files). Here, not in expo-client, so the
 * practice run (v/practice) can ring and beep without importing the kit API client. expo-client re-exports them.
 *
 * Phones let a page make sound only after a tap, and an iPhone resumes a context only inside one: so every tap or key
 * press (the lift of the finger counts on a phone, not the press) unlocks it, or resumes it if the phone suspended it.
 * A scan sound asked for while that tap's resume is still on its way waits for it (up to 1 s); otherwise a sound asked
 * for while the context can't play is skipped, never played late.
 *
 * iPhone (12 Dec fix): the audio session is "playback" where Safari offers it, and while the app is on screen a silent
 * looping <audio> plays from the first tap on. That makes iOS treat the app as media: the silent switch doesn't mute
 * it (on every iOS version), and it wakes a context that says "running" but has gone quiet after the app came back on
 * screen (WebKit bug 291892). Hidden, the silent loop pauses. Locked or in the background no web app can sound: the
 * 5 s pushes ring there. The media volume sets how loud these sounds are.
 */

/** What a scan handler answers: true = accepted (beep), false = refused (low tone), nothing = no sound. */
export type ScanVerdict = boolean | void;

let ctx: AudioContext | null = null;
let unlocked = false;
/** When the last tap or key press was (ms): a sound just after it may wait for the resume that tap started. */
let tappedAt = 0;
/** iPhone only: the silent looping <audio> that keeps the app on the media audio path. */
let keepAlive: HTMLAudioElement | null = null;

const isIos = () =>
  typeof navigator !== "undefined" &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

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
    // Not offered: the default session (the silent loop below covers the iPhone).
  }
  try {
    ctx = new Ctx();
  } catch {
    return null;
  }
  return ctx;
}

/** A 0.1 s silent 8-bit mono WAV, as a blob URL (no audio file to ship). */
function silentWav(): string {
  const rate = 8000;
  const n = 800;
  const v = new DataView(new ArrayBuffer(44 + n));
  const text = (at: number, s: string) => [...s].forEach((ch, i) => v.setUint8(at + i, ch.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, 36 + n, true);
  text(8, "WAVE");
  text(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  text(36, "data");
  v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([v.buffer], { type: "audio/wav" }));
}

/** iPhone, app on screen: (re)start the silent loop. Its first start must be inside a tap. */
function startKeepAlive() {
  if (!isIos() || document.visibilityState !== "visible") return;
  if (!keepAlive) {
    try {
      const el = document.createElement("audio");
      el.src = silentWav();
      el.loop = true;
      el.preload = "auto";
      el.controls = false;
      el.disableRemotePlayback = true;
      el.setAttribute("playsinline", "");
      keepAlive = el;
    } catch {
      return;
    }
  }
  if (keepAlive.paused) void keepAlive.play().catch(() => undefined);
}

/** Inside a tap or key press: resume the context; the first time, play one silent sample (iPhone's unlock). */
function wake() {
  tappedAt = Date.now();
  startKeepAlive();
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
  for (const type of ["pointerdown", "pointerup", "touchend", "click", "keydown"] as const) {
    document.addEventListener(type, wake, { capture: true, passive: true });
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      startKeepAlive();
      if (ctx && ctx.state !== "running") void ctx.resume().catch(() => undefined);
    } else {
      keepAlive?.pause();
    }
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

/**
 * Plays now when the context can; when a tap under 1 s ago started a resume that hasn't landed yet (the tap that
 * scanned is often the one that unlocks), plays once it lands, if that is still within the second; else skips.
 */
function play(sound: (c: AudioContext) => void) {
  const c = ready();
  if (c) {
    sound(c);
    return;
  }
  const waiting = ctx;
  const asked = Date.now();
  if (!waiting || asked - tappedAt > 1000) return;
  void waiting.resume().then(
    () => {
      if (waiting.state === "running" && Date.now() - asked < 1000) sound(waiting);
    },
    () => undefined,
  );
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
  play((c) => {
    tone(c, 880, 0, 0.16, 0.25, "sine");
    tone(c, 1320, 0.18, 0.16, 0.25, "sine");
  });
}

/** An accepted scan: one short bright beep. */
export function scanOk() {
  play((c) => tone(c, 1800, 0, 0.12, 0.35, "sine"));
}

/** A refused scan: two low blips. */
export function scanRefused() {
  play((c) => {
    tone(c, 220, 0, 0.14, 0.22, "square");
    tone(c, 220, 0.22, 0.14, 0.22, "square");
  });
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
