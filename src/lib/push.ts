import "server-only";
import { sendNotification, setVapidDetails, WebPushError, type PushSubscription } from "web-push";
import { createServiceClient } from "@/lib/supabase/server";
import { accountLabel } from "@/lib/volunteer-account";
import { NO_ALERTS, type KitAlerts } from "@/lib/alerts-shared";

/**
 * Web push (0053, choices B and C). `pushSweep` runs after every expo and corporate route request (`after()`): it
 * asks `kit_push_sweep` which pushes are due (offers, "you're paused", alerts; throttled in SQL to once per 2 s per
 * event), sends them, and reports back which endpoints took them, are gone (deleted) or failed.
 * With no VAPID keys in env, push is off and every send is skipped; the rest of the app works.
 * 0056: then `kit_battery_sweep` (once per 20 s per event): low batteries (the phone and the admins, hourly) and an
 * iPhone's hourly "check your battery".
 */

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY ?? "";
const SUBJECT = process.env.VAPID_SUBJECT || "https://tgcg.run";

export const pushReady = PUBLIC_KEY !== "" && PRIVATE_KEY !== "";
if (pushReady) setVapidDetails(SUBJECT, PUBLIC_KEY, PRIVATE_KEY);

export interface PushPayload {
  kind: "offer" | "paused" | "alert" | "test" | "battery" | "practice";
  title: string;
  body: string;
  tag?: string;
  url: string;
  alertId?: string;
  renotify?: boolean;
}

interface Send {
  endpoint: string;
  p256dh: string;
  auth: string;
  ttl: number;
  payload: PushPayload;
}

type Outcome = "ok" | "gone" | "failed";

async function sendOne(s: Send): Promise<Outcome> {
  const sub: PushSubscription = { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } };
  try {
    await sendNotification(sub, JSON.stringify(s.payload), { TTL: s.ttl, urgency: "high", timeout: 8000 });
    return "ok";
  } catch (e) {
    const code = e instanceof WebPushError ? e.statusCode : 0;
    if (code === 404 || code === 410) return "gone";
    console.error("push failed", code, e instanceof Error ? e.message : e);
    return "failed";
  }
}

/** Sends every push and tells the database what happened to each endpoint. Answers each send's outcome. */
async function sendAll(sends: Send[]): Promise<Outcome[]> {
  if (!pushReady || sends.length === 0) return [];
  const outcomes = await Promise.all(sends.map(sendOne));
  const by = (o: Outcome) => [...new Set(sends.filter((_, i) => outcomes[i] === o).map((s) => s.endpoint))];
  const { error } = await createServiceClient().rpc("kit_push_result", {
    p_ok: by("ok"),
    p_gone: by("gone"),
    p_failed: by("failed"),
  });
  if (error) console.error("kit_push_result failed", error);
  return outcomes;
}

/**
 * In-process guard (14 Dec review, item 7): every poll and battery report asks for a sweep, about 15 a second with 40
 * phones. The SQL throttle answers most of them with nothing, but each is still a round trip. One server instance
 * asks at most once a second per event; the SQL's 2 s decides the real pace, so a ring waits at most ~1 s more.
 */
const SWEEP_GAP_MS = 1000;
const lastSweep = new Map<string, number>();

/** The poll sweep. Never throws: it runs in `after()`. Before 0053 is applied the RPC is missing and it does nothing. */
export async function pushSweep(eventId: string) {
  const now = Date.now();
  if (now - (lastSweep.get(eventId) ?? 0) < SWEEP_GAP_MS) return;
  lastSweep.set(eventId, now);
  try {
    const { data, error } = await createServiceClient().rpc("kit_push_sweep", { p_event_id: eventId });
    if (error) {
      // PGRST202: 0053 not applied yet. Quiet, as every screen's "Run migration 0053 first".
      if (error.code !== "PGRST202") console.error("kit_push_sweep failed", error);
      return;
    }
    const sends = ((data as { sends?: Send[] } | null)?.sends ?? []).filter((s) => s?.endpoint);
    // Only when this sweep ran (at most every 2 s), not on every request; its own clock says every 20 s.
    if ((data as { swept?: boolean } | null)?.swept) {
      const battery = await createServiceClient().rpc("kit_battery_sweep", { p_event_id: eventId });
      // PGRST202: 0056 not applied yet.
      if (battery.error && battery.error.code !== "PGRST202") console.error("kit_battery_sweep failed", battery.error);
      sends.push(...((battery.data as { sends?: Send[] } | null)?.sends ?? []).filter((s) => s?.endpoint));
    }
    await sendAll(sends);
  } catch (e) {
    console.error("pushSweep failed", e);
  }
}

/** "Send a test ring": one push to each of the email's phones, or the one endpoint given. Answers how many took it. */
export async function sendTestRing(email: string, endpoint?: string): Promise<{ sent: number; total: number }> {
  if (!pushReady) return { sent: 0, total: 0 };
  let q = createServiceClient().from("kit_push_subs").select("endpoint, p256dh, auth, app").eq("email", email.toLowerCase());
  if (endpoint) q = q.eq("endpoint", endpoint);
  const { data, error } = await q;
  if (error || !data) return { sent: 0, total: 0 };
  const sends: Send[] = data.map((r) => ({
    endpoint: r.endpoint as string,
    p256dh: r.p256dh as string,
    auth: r.auth as string,
    ttl: 60,
    payload: {
      kind: "test",
      title: "Test ring",
      body: "Alerts work on this device.",
      tag: "test",
      renotify: true,
      url: r.app === "admin" ? "/admin" : "/v",
    },
  }));
  const outcomes = await sendAll(sends);
  return { sent: outcomes.filter((o) => o === "ok").length, total: sends.length };
}

/**
 * The picker practice's alarm (docs/v-practice-run-part2-design.md 6.1): a push that looks like a real offer, with
 * "· practice" at the end, to each of this email's volunteer-app phones (app 'v', never the admin app; decision 6).
 * The phones are read now, so the route can answer at once; send(n) rings them with ring n's own tag (0060, choice C:
 * the route rings every 5 s until the phone stops it) and reports each endpoint to kit_push_result, as the test ring
 * does. No kit table is touched.
 */
export async function practiceRing(
  email: string,
  url: string,
): Promise<{ phones: number; send: (n: number) => Promise<void> }> {
  const none = { phones: 0, send: async () => undefined };
  if (!pushReady) return none;
  const { data, error } = await createServiceClient()
    .from("kit_push_subs")
    .select("endpoint, p256dh, auth")
    .eq("email", email.toLowerCase())
    .eq("app", "v");
  if (error) {
    console.error("practice ring: kit_push_subs not read", error);
    return none;
  }
  const sends: Send[] = (data ?? []).map((r) => ({
    endpoint: r.endpoint as string,
    p256dh: r.p256dh as string,
    auth: r.auth as string,
    ttl: 10,
    payload: {
      kind: "practice",
      title: "New T-shirt task",
      body: "K-0417 · Desk B. Open the app to accept or decline · practice",
      renotify: true,
      url,
    },
  }));
  return {
    phones: sends.length,
    send: async (n) => {
      const outcomes = await sendAll(sends.map((s) => ({ ...s, payload: { ...s.payload, tag: `practice-ring-${n}` } })));
      // One line per ring so a real-phone try shows its answer in the logs (gone = the push service said 404/410).
      console.log(
        `practice ring ${n}:`,
        sends.map((s, i) => `${s.endpoint.split("/")[2] ?? "?"} ${outcomes[i] ?? "not sent"}`).join(", "),
      );
    },
  };
}

/**
 * The practice ring's run (0060, choice K): a new run for this email. Answers its key (the start time), or null when
 * 0060 isn't applied yet (PGRST202) or the call failed: then the route rings once, as before 0060.
 */
export async function practiceRingStart(email: string): Promise<string | null> {
  const { data, error } = await createServiceClient().rpc("kit_practice_ring_start", { p_email: email });
  if (error) {
    if (error.code !== "PGRST202") console.error("kit_practice_ring_start failed", error);
    return null;
  }
  return typeof data === "string" ? data : null;
}

/** True while that run is the email's latest, not stopped and under 75 s old. An error stops the ringing. */
export async function practiceRingLive(email: string, started: string): Promise<boolean> {
  const { data, error } = await createServiceClient().rpc("kit_practice_ring_live", {
    p_email: email,
    p_started: started,
  });
  if (error) console.error("kit_practice_ring_live failed", error);
  return data === true;
}

/** The phone accepted, or left the practice: the run's next check stops the ringing. */
export async function practiceRingStop(email: string): Promise<void> {
  const { error } = await createServiceClient().rpc("kit_practice_ring_stop", { p_email: email });
  if (error && error.code !== "PGRST202") console.error("kit_practice_ring_stop failed", error);
}

/** How a Seen shows: "Desk A" for a desk volunteer, the person's name (or user ID) for anyone else. */
export function seenLabel(s: { role: string | null; desk: string | null; name: string | null; email: string }): string {
  if (s.role === "desk" && s.desk) return `Desk ${s.desk}`;
  return s.name ?? accountLabel(s.email);
}

/**
 * Who may mark an alert Seen or Release it (choice I): admins any; a desk volunteer only an expo order's alert at
 * their own desk. Answers the refusal, or null.
 */
export async function alertRefusal(alertId: string, role: string | null, desk: string | null): Promise<string | null> {
  if (role === "admin") return null;
  if (role !== "desk") return "Not allowed for your role";
  if (!desk) return "No desk assigned yet: ask the supervisor";
  const { data } = await createServiceClient()
    .from("kit_alerts")
    .select("kit_orders!inner(code, kind, station)")
    .eq("id", alertId)
    .maybeSingle();
  const order = (data as { kit_orders?: { code: string; kind: string; station: string } } | null)?.kit_orders;
  if (!order) return "Alert not found";
  if (order.kind !== "expo" || order.station.toUpperCase() !== desk.toUpperCase()) {
    return `${order.code} is at desk ${order.station}: not your desk`;
  }
  return null;
}

/** The listed alerts of the event, or of one desk (`kit_alerts_open`). Empty before 0053 is applied. */
export async function loadOpenAlerts(eventId: string, station: string | null = null): Promise<KitAlerts> {
  const { data, error } = await createServiceClient().rpc("kit_alerts_open", { p_event_id: eventId, p_station: station });
  if (error) {
    if (error.code !== "PGRST202") console.error("kit_alerts_open failed", error);
    return NO_ALERTS;
  }
  return (data as KitAlerts | null) ?? NO_ALERTS;
}
