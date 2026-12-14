"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import { Banner, Button, Icon, InstallPrompt, useInstallStep } from "@/components/ds";
import type { AdminRole, VolunteerRole } from "@/lib/admin-auth";
import {
  alertsState,
  closeNotifications,
  isIos,
  registerSw,
  testRing,
  turnOnAlerts,
  type AlertsState,
} from "@/lib/push-client";

/*
 * The volunteer app's two steps before the role's screen (0053, choices K, L, M):
 *  1. on a phone in a browser tab, the full-screen install card (no close button);
 *  2. in the installed app, Turn on alerts. Pickers and desk volunteers can't pass it until alerts are on (an iPhone
 *     too old for web push, or a browser without it, is let through with its words); every other role gets Not now.
 * Admins previewing /v skip both. The service worker is registered for /v on every load and old notifications are
 * closed (an offer may have moved on).
 */

const APP = { appId: "volunteer", appName: "TGCG Crew", iconSrc: "/app-icons/volunteer-192.png" } as const;
const SNOOZE_KEY = "tgcg.alerts.v.snoozedUntil";
const SNOOZE_DAYS = 7;

function snoozed() {
  return Number(window.localStorage.getItem(SNOOZE_KEY) ?? 0) > Date.now();
}

export default function AppGate({
  role,
  view,
  children,
}: {
  role: AdminRole;
  view: VolunteerRole;
  children: ReactNode;
}) {
  if (role === "admin") return <>{children}</>;
  return <VolunteerGate view={view}>{children}</VolunteerGate>;
}

function VolunteerGate({ view, children }: { view: VolunteerRole; children: ReactNode }) {
  const step = useInstallStep(APP.appId);
  if (step === "checking") return <div className="min-h-dvh bg-surface-page" />;
  if (step !== "hidden") {
    return (
      <InstallPrompt
        variant="required"
        {...APP}
        description="Install it on your home screen: it opens full screen and your phone can ring when you're needed."
      />
    );
  }
  // Keyed by whether alerts are a must: a volunteer moved live from a role that may skip them (Not now) to picker or
  // desk gets the gate again, instead of keeping the old pass (review 14 Dec, finding 3).
  return (
    <AlertsGate key={view === "picker" || view === "desk" ? "must" : "may"} view={view}>
      {children}
    </AlertsGate>
  );
}

function AlertsGate({ view, children }: { view: VolunteerRole; children: ReactNode }) {
  const must = view === "picker" || view === "desk";
  const [state, setState] = useState<AlertsState | "checking">("checking");
  // Set when the card was shown this visit: alerts just turned on stay on screen for the test ring.
  const [shown, setShown] = useState(false);
  const [passed, setPassed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const check = useCallback(() => {
    void alertsState("/v")
      .catch((): AlertsState => "unsupported")
      .then(setState);
  }, []);

  useEffect(() => {
    void registerSw("/v").then(() => closeNotifications("/v"));
    void alertsState("/v")
      .catch((): AlertsState => "unsupported")
      .then((s) => {
        setState(s);
        if (s === "on" || (!must && snoozed())) setPassed(true);
        else setShown(true);
      });
    // Back from the phone's settings: look again.
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [check, must]);

  if (passed || (!shown && state === "on")) return <>{children}</>;
  if (state === "checking") return <div className="min-h-dvh bg-surface-page" />;

  async function turnOn() {
    setBusy(true);
    setNote(null);
    // Straight from the tap: an iPhone shows the permission prompt only then.
    const res = await turnOnAlerts("/v");
    setState(res.state);
    if (res.message) setNote({ ok: false, text: res.message });
    setBusy(false);
  }

  async function ring() {
    setBusy(true);
    const res = await testRing("/v");
    setNote({ ok: res.ok, text: res.message });
    setBusy(false);
  }

  function notNow() {
    window.localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_DAYS * 86_400_000));
    setPassed(true);
  }

  const why =
    view === "picker"
      ? "Your phone rings when a task is offered to you, until you accept or decline it."
      : view === "desk"
        ? "Your phone rings when a task at your desk is declined or slow."
        : "Your phone can ring when a task needs you.";
  const ios = isIos();

  let title = "Turn on alerts";
  let body: ReactNode;
  // Let through with words where alerts can't work on this phone (choice L).
  let canGoOn = !must;
  if (state === "on") {
    title = "Alerts are on";
    canGoOn = true;
    body = (
      <>
        <p className="text-14 text-ink-tertiary">Send yourself a test ring to check the sound.</p>
        <Button onClick={ring} disabled={busy} className="h-12! w-full text-16!">
          <Icon name="phone" size={18} />
          Send a test ring
        </Button>
      </>
    );
  } else if (state === "default") {
    body = (
      <Button variant="dark" onClick={turnOn} disabled={busy} className="h-12! w-full text-16!">
        <Icon name="phone" size={18} />
        Turn on alerts
      </Button>
    );
  } else if (state === "denied") {
    title = "Alerts are blocked";
    body = (
      <>
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-14 text-ink">
          {ios ? (
            <>
              <li>Open the iPhone&apos;s Settings, then Notifications</li>
              <li>Tap {APP.appName} and turn on Allow Notifications</li>
            </>
          ) : (
            <>
              <li>Open the phone&apos;s Settings, then Apps</li>
              <li>Tap {APP.appName}, then Notifications, and allow them</li>
            </>
          )}
          <li>Come back here and tap Check again</li>
        </ol>
        <Button onClick={check} className="h-12! w-full text-16!">
          Check again
        </Button>
      </>
    );
  } else if (state === "ios-too-old") {
    title = "This iPhone can't get alerts";
    canGoOn = true;
    body = (
      <p className="text-14 text-ink">Update to iOS 16.4 or later. Keep this screen open while you work.</p>
    );
  } else if (state === "no-keys") {
    title = "Alerts aren't set up yet";
    canGoOn = true;
    body = <p className="text-14 text-ink">Tell the supervisor. Keep this screen open while you work.</p>;
  } else {
    // unsupported, ios-not-installed
    title = "This browser can't get alerts";
    canGoOn = true;
    body = (
      <p className="text-14 text-ink">
        Use Chrome (Android) or Safari (iPhone), installed on the home screen. Until then, keep this screen open while you
        work.
      </p>
    );
  }

  return (
    <div className="fixed inset-0 z-[80] flex flex-col overflow-y-auto bg-surface-page px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(2.5rem,env(safe-area-inset-top))]">
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-5">
        <Image src={APP.iconSrc} alt="" width={72} height={72} className="h-[72px] w-[72px] rounded-16 border border-line-secondary" />
        <div className="flex flex-col gap-2">
          <h1 className="text-24 font-semibold text-ink">{title}</h1>
          {state !== "ios-too-old" && <p className="text-14 text-ink-tertiary">{why}</p>}
        </div>
        {body}
        {note && (
          <Banner tone={note.ok ? "info" : "danger"} title={note.text}>
            {null}
          </Banner>
        )}
        {ios && state !== "ios-too-old" && (
          <p className="text-12 text-ink-tertiary">
            On an iPhone alerts don&apos;t vibrate: the phone plays its notification sound. The silent switch and Focus
            mute them.
          </p>
        )}
        {canGoOn && (
          <Button
            variant={state === "on" ? "dark" : "outline"}
           
            onClick={state === "on" || must ? () => setPassed(true) : notNow}
            className="h-12! w-full text-16!"
          >
            {state === "on" || must ? "Continue" : "Not now"}
          </Button>
        )}
      </div>
    </div>
  );
}
