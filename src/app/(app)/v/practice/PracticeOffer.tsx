"use client";

import { useCallback, useSyncExternalStore } from "react";
import { Button } from "@/components/ds";

// "Not now" on this phone, per role (spec 9.1: no expiry; cleared when the practice is saved).
const NOT_NOW_EVENT = "tgcg-practice-not-now";
const notNowKey = (role: string) => `tgcg.practice.notNow.${role}`;
function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(NOT_NOW_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(NOT_NOW_EVENT, onChange);
  };
}

/** [hidden on this phone, hide it, clear the flag]. Hidden on the server, so the card never flashes. */
export function useNotNow(role: string): [boolean, () => void, () => void] {
  const key = notNowKey(role);
  const hidden = useSyncExternalStore(subscribe, () => window.localStorage.getItem(key) === "1", () => true);
  const hide = useCallback(() => {
    window.localStorage.setItem(key, "1");
    window.dispatchEvent(new Event(NOT_NOW_EVENT));
  }, [key]);
  const clear = useCallback(() => {
    window.localStorage.removeItem(key);
    window.dispatchEvent(new Event(NOT_NOW_EVENT));
  }, [key]);
  return [hidden, hide, clear];
}

/** The card at the top of a volunteer's screen until they finish their role's practice. */
export default function PracticeOffer({
  minutes,
  offer,
  onStart,
  onNotNow,
}: {
  minutes: number;
  /** The script's line (choice A). */
  offer: string;
  onStart: () => void;
  onNotNow: () => void;
}) {
  return (
    <section aria-label="Practice run" className="mb-4 rounded-12 border border-[#FEDF89] bg-[#FFFAEB] p-4">
      <p className="text-16 font-semibold text-ink">Practise your role · {minutes} min</p>
      <p className="mt-1 text-14 text-ink-secondary">{offer} Nothing you do in the practice is real.</p>
      <div className="mt-3 flex gap-2">
        <Button variant="dark" onClick={onStart} className="h-11! flex-1">
          Start practice
        </Button>
        <Button onClick={onNotNow} className="h-11!">
          Not now
        </Button>
      </div>
    </section>
  );
}
