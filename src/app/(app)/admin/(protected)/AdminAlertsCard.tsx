"use client";

import { useEffect, useState } from "react";
import { Button, Icon } from "@/components/ds";
import {
  alertsState,
  closeNotifications,
  registerSw,
  testRing,
  turnOnAlerts,
  type AlertsState,
} from "@/lib/push-client";

/*
 * Turn on alerts in the admin app (0053, choice L): declined and over-60 s alerts ring every admin. Registers /sw.js
 * for /admin on every load and closes old notifications. A card under the install banner, on any device, with
 * Not now (7 days). Nothing shows once alerts are on, or where this browser can't get them.
 */

const SNOOZE_KEY = "tgcg.alerts.admin.snoozedUntil";
const SNOOZE_DAYS = 7;

export default function AdminAlertsCard({ className = "" }: { className?: string }) {
  const [state, setState] = useState<AlertsState | "checking">("checking");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void registerSw("/admin").then(() => closeNotifications("/admin"));
    void alertsState("/admin")
      .catch((): AlertsState => "unsupported")
      .then((s) => {
        setState(s);
        const snoozed = Number(window.localStorage.getItem(SNOOZE_KEY) ?? 0) > Date.now();
        setOpen(!snoozed && s !== "on" && s !== "unsupported" && s !== "ios-too-old");
      });
  }, []);

  if (!open || state === "checking") return null;

  function notNow() {
    window.localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_DAYS * 86_400_000));
    setOpen(false);
  }

  async function turnOn() {
    setBusy(true);
    setNote(null);
    const res = await turnOnAlerts("/admin");
    setState(res.state);
    if (res.message) setNote(res.message);
    setBusy(false);
  }

  async function ring() {
    setBusy(true);
    const res = await testRing("/admin");
    setNote(res.message);
    setBusy(false);
  }

  const text: Record<Exclude<AlertsState, "unsupported" | "ios-too-old">, { title: string; body: string }> = {
    default: {
      title: "Turn on alerts",
      body: "This device rings when a picker declines a task or an expo task is slow, until someone taps Seen.",
    },
    on: { title: "Alerts are on", body: "Send a test ring to check the sound." },
    denied: {
      title: "Alerts are blocked",
      body: "Allow notifications for this site in the browser's site settings (the icon left of the address), then reload.",
    },
    "ios-not-installed": {
      title: "Turn on alerts",
      body: "On an iPhone, alerts work only in the installed app: Share, then Add to Home Screen, and sign in there.",
    },
    "no-keys": { title: "Alerts aren't set up yet", body: "The push keys are missing on the server (Vercel env)." },
  };
  const t = text[state as keyof typeof text];
  if (!t) return null;

  return (
    <div
      role="region"
      aria-label={t.title}
      className={`flex flex-wrap items-center gap-3 rounded-12 border border-line-secondary bg-surface-secondary px-4 py-3 ${className}`}
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-8 border border-line-secondary bg-white">
        <Icon name="phone" size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-14 font-semibold text-ink">{t.title}</p>
        <p className="text-12 text-ink-tertiary">{note ?? t.body}</p>
      </div>
      {state === "default" && (
        <Button variant="dark" onClick={turnOn} disabled={busy}>
          Turn on alerts
        </Button>
      )}
      {state === "on" && (
        <Button onClick={ring} disabled={busy}>
          Send a test ring
        </Button>
      )}
      {state === "on" ? (
        <Button variant="dark" onClick={() => setOpen(false)}>
          Done
        </Button>
      ) : (
        <button
          type="button"
          onClick={notNow}
          aria-label="Not now"
          title="Not now"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-6 text-ink-tertiary hover:bg-surface-tertiary hover:text-ink"
        >
          <Icon name="close" size={18} />
        </button>
      )}
    </div>
  );
}
