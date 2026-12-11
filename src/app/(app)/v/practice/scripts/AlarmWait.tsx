"use client";

import { useEffect, useRef } from "react";
import { Card, Icon } from "@/components/ds";
import { onPush } from "@/lib/push-listen";
import type { Coach } from "../script";

/*
 * The picker practice's alarm (docs/v-practice-run-part2-design.md 2.2): ask the server for one real push, then wait
 * for it with the phone locked. The coaching says how it went. Its only request: POST /api/v/practice/ring.
 */

/** The server rings this long after the ask; with no push to come, the app rings after the same wait (decision 3). */
const RING_MS = 10_000;
/** No push after this long on screen: the phone didn't ring. Counts only while the page is visible (decision 4). */
const FALLBACK_MS = 25_000;
/** After the page comes back on screen (a tap on the notification), this long before the fallback counts again. */
const GRACE_MS = 2_000;

export const RANG_LOCKED: Coach = { head: "It rang:", text: "that's what a real task sounds like with the screen off." };
export const RANG_OPEN: Coach = { head: "It rang.", text: "Next time lock the phone first: it rings the same way in your pocket." };
export const NO_RING: Coach = {
  head: "Your phone didn't ring:",
  text: "alerts may be off on this phone. Tell the supervisor before your shift; here the task rings in the app.",
};
export const PREVIEW_RING: Coach = { head: "Admin preview:", text: "the task rings in the app only." };

/** The ask in flight. React's dev double effect mounts twice: a second mount within 2 s reuses it (choice E). */
let lastAsk: { at: number; push: Promise<boolean> } | null = null;

/** Asks for one ring. True = a push is coming; false = none can come (push off, no subscription, an error). */
function askRing(): Promise<boolean> {
  const at = Date.now();
  if (lastAsk && at - lastAsk.at < 2_000) return lastAsk.push;
  const push = fetch("/api/v/practice/ring", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: window.location.pathname + window.location.search }),
  })
    .then((r) => r.json() as Promise<{ ok?: boolean; push?: boolean }>)
    .then((res) => res.ok === true && res.push === true)
    .catch(() => false);
  lastAsk = { at, push };
  return push;
}

/** Picker step 2's card. Calls onRing once: the push arrived, or the fallback, or (admin preview) after 10 s. */
export default function AlarmWait({ preview, onRing }: { preview: boolean; onRing: (coach: Coach) => void }) {
  // The latest onRing, for the timers and the listener the effect sets up once.
  const ringRef = useRef(onRing);
  useEffect(() => {
    ringRef.current = onRing;
  });

  useEffect(() => {
    let done = false;
    const ring = (c: Coach) => {
      if (done) return;
      done = true;
      ringRef.current(c);
    };
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (preview) {
      timers.push(setTimeout(() => ring(PREVIEW_RING), RING_MS));
      return () => {
        done = true;
        timers.forEach(clearTimeout);
      };
    }

    const askedAt = Date.now();
    // Hidden at any moment since the ask: the screen went off, or the app went to the back.
    let wasHidden = document.visibilityState === "hidden";
    // The fallback counts on-screen seconds from the ask, and pauses GRACE_MS each time the page comes back.
    let countFrom = 0;
    let onScreen = 0;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") wasHidden = true;
      else countFrom = Date.now() + GRACE_MS;
    };
    document.addEventListener("visibilitychange", onVisibility);
    const stopListening = onPush((kind) => {
      if (kind === "practice") ring(wasHidden ? RANG_LOCKED : RANG_OPEN);
    });
    const counter = setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() >= countFrom) onScreen += 1_000;
      if (onScreen >= FALLBACK_MS) ring(NO_RING);
    }, 1_000);
    void askRing().then((push) => {
      if (!push) timers.push(setTimeout(() => ring(NO_RING), Math.max(0, RING_MS - (Date.now() - askedAt))));
    });

    return () => {
      done = true;
      document.removeEventListener("visibilitychange", onVisibility);
      stopListening();
      clearInterval(counter);
      timers.forEach(clearTimeout);
    };
  }, [preview]);

  return (
    <Card>
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#EFF8FF] text-on-tint-blue">
          <Icon name="phone" size={28} />
        </span>
        <p className="text-18 font-semibold text-ink">A task will ring in about 10 s</p>
        <p className="text-14 text-ink-secondary">
          Lock the phone or put it in your pocket now. It rings and vibrates the way a real task does, even with the
          screen off.
        </p>
        <p className="text-14 text-ink-tertiary">You&apos;re active · waiting for a task</p>
      </div>
    </Card>
  );
}
