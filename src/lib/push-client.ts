"use client";

/**
 * Web push in the browser (0053, choices B, J, L, M). One service worker file, /sw.js, registered for the app's
 * scope: "/v" (the volunteer app) or "/admin" (the admin app). The subscription is saved on the server with the
 * signed-in email (POST /api/admin/push), so the sweep can ring this phone.
 */

export type PushScope = "/v" | "/admin";
export type PushApp = "v" | "admin";

export type AlertsState =
  | "no-keys" // the server has no VAPID key: alerts aren't set up yet
  | "unsupported" // this browser has no web push (an in-app browser, an old browser)
  | "ios-too-old" // an iPhone before iOS 16.4
  | "ios-not-installed" // an iPhone in a Safari tab: push only once installed
  | "default" // not asked yet
  | "denied" // blocked: the phone's settings must allow it
  | "on"; // allowed and subscribed

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

export const appFor = (scope: PushScope): PushApp => (scope === "/admin" ? "admin" : "v");

export function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/** [major, minor] of iOS, or null. iPadOS that reports as a Mac gives null (it is new enough for push). */
export function iosVersion(): [number, number] | null {
  const m = navigator.userAgent.match(/OS (\d+)_(\d+)/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

export function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: window-controls-overlay)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** "iPhone", "Android", "Windows", "Mac" or "Browser", for Configuration → Volunteers. */
export function deviceLabel(): string {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iPad";
  if (/iPhone|iPod/.test(ua)) return "iPhone";
  if (/Android/.test(ua)) return "Android";
  if (/Windows/.test(ua)) return "Windows";
  if (/Macintosh/.test(ua)) return "Mac";
  return "Browser";
}

function hasPush(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = window.atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Registers /sw.js for the scope (every load: a changed worker is picked up). Null where there is no service worker. */
export async function registerSw(scope: PushScope): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js", { scope, updateViaCache: "none" });
  } catch (e) {
    console.error("service worker", e);
    return null;
  }
}

async function registration(scope: PushScope): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration(scope)) ?? (await registerSw(scope));
}

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; message?: string; sent?: number }> {
  const res = await fetch("/api/admin/push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!res) return { ok: false, message: "No connection: try again" };
  const json = (await res.json().catch(() => null)) as { ok?: boolean; message?: string; error?: string; sent?: number } | null;
  return { ok: !!json?.ok, message: json?.message ?? json?.error, sent: json?.sent };
}

async function saveSubscription(sub: PushSubscription, app: PushApp) {
  const json = sub.toJSON();
  return post({
    action: "subscribe",
    endpoint: sub.endpoint,
    keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
    app,
    device: deviceLabel(),
  });
}

/** Where this browser stands. Saves an existing subscription again (the signed-in email may have changed). */
export async function alertsState(scope: PushScope): Promise<AlertsState> {
  if (!PUBLIC_KEY) return "no-keys";
  if (isIos()) {
    const v = iosVersion();
    if (v && (v[0] < 16 || (v[0] === 16 && v[1] < 4))) return "ios-too-old";
    if (!isStandalone() || !hasPush()) return "ios-not-installed";
  }
  if (!hasPush()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission === "default") return "default";
  const reg = await registration(scope);
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return "default";
  await saveSubscription(sub, appFor(scope));
  return "on";
}

/**
 * Asks for permission and subscribes. Call it straight from a tap: an iPhone shows the prompt only then, so the
 * permission request comes before anything awaited.
 */
export async function turnOnAlerts(scope: PushScope): Promise<{ state: AlertsState; message?: string }> {
  if (!PUBLIC_KEY) return { state: "no-keys" };
  if (!hasPush()) return { state: isIos() ? "ios-not-installed" : "unsupported" };
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return { state: permission === "denied" ? "denied" : "default" };
  const reg = await registration(scope);
  if (!reg) return { state: "unsupported" };
  await navigator.serviceWorker.ready;
  try {
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUBLIC_KEY) }));
    const saved = await saveSubscription(sub, appFor(scope));
    if (!saved.ok) return { state: "default", message: saved.message ?? "Couldn't save: try again" };
    return { state: "on" };
  } catch (e) {
    console.error("push subscribe", e);
    return { state: "default", message: "This browser refused: try again, or use Chrome (Android) or Safari (iPhone)" };
  }
}

/** One "Test ring" to this phone. */
export async function testRing(scope: PushScope): Promise<{ ok: boolean; message: string }> {
  const reg = await registration(scope);
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return { ok: false, message: "Turn alerts on first" };
  const res = await post({ action: "test", endpoint: sub.endpoint });
  return { ok: res.ok, message: res.message ?? (res.ok ? "Sent: it rings in a moment" : "Try again") };
}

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
