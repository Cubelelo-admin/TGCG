"use client";

/*
 * Web push in the page with no network (0053; docs/v-practice-run-part2-design.md 7.1): the service worker's "a push
 * arrived" message and the notification tray. Here, not in push-client, so the practice run (v/practice) can listen
 * for its ring without importing the push API client. push-client re-exports all three.
 */

export type PushScope = "/v" | "/admin";

/** Closes this scope's notifications (all, or those whose tag starts with the prefix): an offer may have moved on. */
export async function closeNotifications(scope: PushScope, tagPrefix?: string) {
  const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration(scope) : undefined;
  if (!reg) return;
  for (const n of await reg.getNotifications()) {
    if (!tagPrefix || n.tag.startsWith(tagPrefix)) n.close();
  }
}

/** Calls `cb` when the service worker says a push arrived (the screen polls at once). Returns the unsubscribe. */
export function onPush(cb: (kind: string | null) => void): () => void {
  if (!("serviceWorker" in navigator)) return () => undefined;
  const handler = (e: MessageEvent) => {
    const d = e.data as { type?: string; kind?: string | null } | null;
    if (d?.type === "push") cb(d.kind ?? null);
  };
  navigator.serviceWorker.addEventListener("message", handler);
  return () => navigator.serviceWorker.removeEventListener("message", handler);
}
