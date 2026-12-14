"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The phone's battery (0056): sent to /api/v/battery about once a minute and when it changes, also while the app is
 * hidden (as far as the phone lets a page run), and once as it goes hidden or comes back.
 * Chrome on Android reads it (navigator.getBattery); an iPhone can't, so it reports as an iPhone with no level and
 * gets an hourly "check your battery" instead (iphoneCheck, dismissed with doneCheck).
 */

type BatteryManager = EventTarget & { level: number; charging: boolean };
type Device = "android" | "iphone" | "other";

export interface BatteryState {
  device: Device;
  /** 0-100, null when the phone can't tell. */
  level: number | null;
  charging: boolean | null;
  /** Under 20% and not charging. */
  low: boolean;
  /** Under 10% and not charging: a picker gets no new task. */
  blocked: boolean;
}

const CHECK_KEY = "tgcg-battery-check";
const HOUR = 3_600_000;

function isIphone(): boolean {
  const ua = navigator.userAgent;
  // iPadOS reports as a Mac with touch.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

export function useBattery(eventId: string | null): {
  battery: BatteryState | null;
  iphoneCheck: boolean;
  doneCheck: () => void;
} {
  const [battery, setBattery] = useState<BatteryState | null>(null);
  const [iphoneCheck, setIphoneCheck] = useState(false);
  const managerRef = useRef<BatteryManager | null>(null);
  const deviceRef = useRef<Device | null>(null);

  const report = useCallback(async () => {
    if (!eventId) return;
    if (deviceRef.current === null) {
      const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManager> };
      if (isIphone()) deviceRef.current = "iphone";
      else if (nav.getBattery) {
        managerRef.current = await nav.getBattery().catch(() => null);
        deviceRef.current = managerRef.current ? "android" : "other";
      } else deviceRef.current = "other";
    }
    const m = managerRef.current;
    const body = {
      eventId,
      device: deviceRef.current,
      level: m ? Math.round(m.level * 100) : null,
      charging: m ? m.charging : null,
    };
    const res = await fetch("/api/v/battery", {
      method: "POST",
      // Still sent when the page is going hidden or being frozen.
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const json = res?.ok ? ((await res.json().catch(() => null)) as Partial<BatteryState> & { ok?: boolean } | null) : null;
    setBattery({
      device: body.device,
      level: body.level,
      charging: body.charging,
      // Worked out here too, so the banner shows even before 0056 is applied.
      low: json?.ok ? !!json.low : body.level !== null && body.level < 20 && !body.charging,
      blocked: json?.ok ? !!json.blocked : body.level !== null && body.level < 10 && !body.charging,
    });
    if (body.device === "iphone") {
      const last = Number(localStorage.getItem(CHECK_KEY) ?? 0);
      setIphoneCheck(Date.now() - last >= HOUR);
    }
  }, [eventId]);

  // Not usePoll, which skips hidden ticks: the server counts a reading for 10 minutes only (the under-10% block and the
  // low-battery push), so a pocketed phone keeps reporting while the browser lets it, and stamps a fresh reading as
  // it goes hidden (review 14 Dec, finding 1). Back on screen: at once.
  useEffect(() => {
    if (!eventId) return;
    const run = () => void report().catch(() => undefined);
    run();
    const timer = setInterval(run, 60_000);
    document.addEventListener("visibilitychange", run);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", run);
    };
  }, [eventId, report]);

  // Report at once when the level or charging changes (Android).
  useEffect(() => {
    const m = managerRef.current;
    if (!m) return;
    const on = () => void report();
    m.addEventListener("levelchange", on);
    m.addEventListener("chargingchange", on);
    return () => {
      m.removeEventListener("levelchange", on);
      m.removeEventListener("chargingchange", on);
    };
  }, [report, battery?.device]);

  const doneCheck = useCallback(() => {
    localStorage.setItem(CHECK_KEY, String(Date.now()));
    setIphoneCheck(false);
  }, []);

  return { battery, iphoneCheck, doneCheck };
}
