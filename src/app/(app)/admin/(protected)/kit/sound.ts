"use client";

import { useEffect } from "react";

/*
 * The volunteer screens' sounds. Here, not in expo-client, so the practice run (v/practice) can ring and buzz without
 * importing the kit API client. expo-client re-exports them.
 */

/** Short two-tone chime (no audio file). Browsers only allow it after the user has tapped the page once. */
export function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.18 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.18 + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.18);
      osc.stop(ctx.currentTime + i * 0.18 + 0.17);
    });
    setTimeout(() => void ctx.close(), 600);
  } catch {
    // Sound is a nice-to-have.
  }
}

export function buzz(ms = 200) {
  if (typeof navigator !== "undefined") navigator.vibrate?.(ms);
}

/**
 * 0053 (choice D): chimes and vibrates every 2 s while `on` and the page is visible, so an offer or an alert keeps
 * ringing in the open app until someone acts on it. The first ring sounds at once.
 */
export function useRinging(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const ring = () => {
      if (document.visibilityState !== "visible") return;
      chime();
      if (typeof navigator !== "undefined") navigator.vibrate?.([300, 150, 300]);
    };
    ring();
    const timer = setInterval(ring, 2000);
    return () => {
      clearInterval(timer);
      if (typeof navigator !== "undefined") navigator.vibrate?.(0);
    };
  }, [on]);
}
