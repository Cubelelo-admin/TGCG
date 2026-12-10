"use client";

import { useEffect, useRef } from "react";

/**
 * The support desk's master-detail (docs/expo-page-design.md section 4.3): the list 7 of 12 on the left, the picked
 * runner's card 5 of 12 on the right (sticky, scrolling inside itself when taller than the screen). Stacked, the card
 * sits under the list: always on /v, and below lg on the admin page.
 */
export function splitClasses(stacked: boolean) {
  return stacked
    ? { grid: "flex flex-col gap-4", list: "min-w-0 space-y-4", card: "min-w-0 scroll-mt-4" }
    : {
        grid: "grid gap-4 lg:grid-cols-12 lg:items-start",
        list: "min-w-0 space-y-4 lg:col-span-7",
        card: "min-w-0 scroll-mt-[69px] lg:sticky lg:top-[69px] lg:col-span-5 lg:max-h-[calc(100dvh-85px)] lg:overflow-y-auto",
      };
}

/** When the card stacks under the list (a phone, or /v), a newly picked runner's card is scrolled into view. */
export function useRevealCard<T extends HTMLElement>(id: string | null, stacked: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!id || !ref.current) return;
    if (!stacked && window.matchMedia("(min-width: 1024px)").matches) return;
    ref.current.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [id, stacked]);
  return ref;
}
