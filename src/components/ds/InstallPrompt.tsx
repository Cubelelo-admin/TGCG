'use client';

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import Image from 'next/image';
import { Button } from './Button';
import { Icon } from './Icon';

/*
 * "Install this app" prompt for an installable web app (PWA). Three paths:
 *  - Chrome / Edge / Samsung (desktop and Android): the browser's own install dialog, from a
 *    captured `beforeinstallprompt`, behind one Install button.
 *  - iPhone / iPad (any browser): there is no install API, so it shows the two taps
 *    (Share, then Add to Home Screen).
 *  - Safari on Mac: File → Add to Dock.
 * Nothing shows when the app is already running installed, when the browser can't install
 * (e.g. Firefox desktop), or while the user's "Not now" snooze lasts.
 *
 * 'required' (0053, choice K): on a phone in a browser tab, a full-screen card with no close button, so the app
 * is used installed (web push needs it on an iPhone). Three more cases there: a browser that can't install (an
 * in-app browser such as Instagram's, Firefox) is sent to Chrome or Safari; Android Chrome with no Install button
 * yet gets the menu steps; an app already installed (this phone ran it, or just installed it) says to open it from
 * the home screen. Laptops, TVs and the installed app pass straight through (useInstallStep → 'hidden').
 */

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// Captured at module load: Chrome fires beforeinstallprompt once per page, often before React
// hydrates, so a listener added in an effect could miss it.
let deferred: BeforeInstallPromptEvent | null = null;
let justInstalled = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // we show our own prompt; the browser's install icon still works
    deferred = e as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    justInstalled = true;
    deferred = null;
    emit();
  });
}

type Mode = 'hidden' | 'prompt' | 'ios' | 'mac-safari';
/** The required step's cases ('checking' until the browser is known, so nothing flashes). */
export type InstallStep = Mode | 'checking' | 'android-menu' | 'open-browser' | 'open-installed';

function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function platformMode(): Mode {
  if (justInstalled || isStandalone()) return 'hidden';
  if (deferred) return 'prompt';
  const ua = navigator.userAgent;
  const iOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (iOS) return 'ios';
  const macSafari = /Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox/.test(ua);
  if (macSafari) return 'mac-safari';
  return 'hidden';
}

const snoozeKey = (appId: string) => `tgcg.install.${appId}.snoozedUntil`;
/** Set once this phone has run the app installed (Android shares storage between the app and Chrome). */
const installedKey = (appId: string) => `tgcg.install.${appId}.installed`;

/** A phone or small tablet: touch first and a screen under 900 px wide. */
function isPhone() {
  return window.matchMedia('(pointer: coarse)').matches && Math.min(window.screen.width, window.screen.height) < 900;
}

/** The required step for this browser (see the header). */
function requiredStep(appId: string): InstallStep {
  if (!isPhone()) return 'hidden';
  if (isStandalone()) return 'hidden';
  const ua = navigator.userAgent;
  if (/FBAN|FBAV|Instagram|Line\/|Snapchat|GSA\/|; wv\)/.test(ua)) return 'open-browser';
  if (justInstalled) return 'open-installed';
  if (deferred) return 'prompt';
  const iOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (iOS) return 'ios';
  if (window.localStorage.getItem(installedKey(appId)) === '1') return 'open-installed';
  const chrome = /Chrome\//.test(ua) && !/SamsungBrowser|EdgA|OPR|YaBrowser|Firefox/.test(ua);
  return chrome ? 'android-menu' : 'open-browser';
}
const SNOOZE_EVENT = 'tgcg-install-snooze';

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener(SNOOZE_EVENT, cb);
  window.addEventListener('storage', cb);
  const mq = window.matchMedia('(display-mode: standalone)');
  mq.addEventListener('change', cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener(SNOOZE_EVENT, cb);
    window.removeEventListener('storage', cb);
    mq.removeEventListener('change', cb);
  };
}

function useInstallMode(appId: string): Mode {
  return useSyncExternalStore(
    subscribe,
    () => {
      const until = Number(window.localStorage.getItem(snoozeKey(appId)) ?? 0);
      if (until > Date.now()) return 'hidden';
      return platformMode();
    },
    () => 'hidden'
  );
}

/**
 * Whether the required install step stands for this browser: 'hidden' = go on to the app. Also remembers, on
 * Android, that the app has been installed (so a later visit in Chrome says to open it from the home screen).
 */
export function useInstallStep(appId: string): InstallStep {
  const step = useSyncExternalStore<InstallStep>(
    subscribe,
    () => requiredStep(appId),
    () => 'checking'
  );
  useEffect(() => {
    if (isStandalone() || justInstalled) window.localStorage.setItem(installedKey(appId), '1');
    else if (deferred) window.localStorage.removeItem(installedKey(appId)); // Chrome offers install: it isn't installed
  }, [appId, step]);
  return step;
}

interface InstallPromptProps {
  /** Storage key for the snooze, e.g. "admin" or "volunteer". */
  appId: string;
  /** Name as it will appear under the icon, e.g. "TGCG Admin". */
  appName: string;
  /** One line on why to install. */
  description: string;
  iconSrc: string;
  /**
   * 'banner': an inline strip at the top of a desktop page. 'sheet': a card pinned to the bottom of a phone screen.
   * 'required': the full-screen step on phones (0053): no close button, the snooze ignored.
   */
  variant?: 'banner' | 'sheet' | 'required';
  /** How long "Not now" hides it (default 7 days). */
  snoozeDays?: number;
  className?: string;
}

export function InstallPrompt({
  appId,
  appName,
  description,
  iconSrc,
  variant = 'banner',
  snoozeDays = 7,
  className = '',
}: InstallPromptProps) {
  if (variant === 'required') {
    return <RequiredInstall appId={appId} appName={appName} description={description} iconSrc={iconSrc} />;
  }
  return (
    <OptionalInstall
      appId={appId}
      appName={appName}
      description={description}
      iconSrc={iconSrc}
      variant={variant}
      snoozeDays={snoozeDays}
      className={className}
    />
  );
}

function OptionalInstall({
  appId,
  appName,
  description,
  iconSrc,
  variant,
  snoozeDays,
  className,
}: Required<Omit<InstallPromptProps, 'variant'>> & { variant: 'banner' | 'sheet' }) {
  const mode = useInstallMode(appId);
  if (mode === 'hidden') return null;

  function snooze() {
    window.localStorage.setItem(snoozeKey(appId), String(Date.now() + snoozeDays * 86_400_000));
    window.dispatchEvent(new Event(SNOOZE_EVENT));
  }

  async function install() {
    const e = deferred;
    if (!e) return;
    await e.prompt();
    const { outcome } = await e.userChoice;
    // The event can only be used once either way.
    deferred = null;
    if (outcome === 'dismissed') snooze();
    else emit();
  }

  const steps =
    mode === 'ios' ? (
      <ol className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-12 text-ink-secondary">
        <li className="inline-flex items-center gap-1">
          Tap <Icon name="share" size={16} className="text-link" /> <span className="font-medium text-ink">Share,</span>
        </li>
        <li className="inline-flex items-center gap-1">
          then <Icon name="plusSquare" size={16} className="text-ink" />{' '}
          <span className="font-medium text-ink">Add to Home Screen</span>
        </li>
      </ol>
    ) : mode === 'mac-safari' ? (
      <p className="mt-1 text-12 text-ink-secondary">
        In the menu bar choose <span className="font-medium text-ink">File → Add to Dock</span>.
      </p>
    ) : null;

  const icon = <Image src={iconSrc} alt="" width={44} height={44} className="h-11 w-11 shrink-0 rounded-8 border border-line-secondary" />;
  const text = (
    <div className="min-w-0 flex-1">
      <p className="text-14 font-semibold text-ink">Install {appName}</p>
      <p className="text-12 text-ink-tertiary">{description}</p>
      {steps}
    </div>
  );
  const dismiss = (
    <button
      type="button"
      onClick={snooze}
      aria-label="Not now"
      title="Not now"
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-6 text-ink-tertiary hover:bg-surface-tertiary hover:text-ink"
    >
      <Icon name="close" size={18} />
    </button>
  );

  if (variant === 'sheet') {
    return (
      <div
        role="region"
        aria-label={`Install ${appName}`}
        className={`fixed inset-x-3 bottom-3 z-40 rounded-12 border border-line-secondary bg-white p-4 shadow-dock-xl pb-[max(1rem,env(safe-area-inset-bottom))] ${className}`}
      >
        <div className="flex items-start gap-3">
          {icon}
          {text}
          {dismiss}
        </div>
        {mode === 'prompt' && (
          <Button variant="dark" onClick={install} className="mt-3 h-12! w-full text-16!">
            <Icon name="download" size={18} />
            Install app
          </Button>
        )}
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label={`Install ${appName}`}
      className={`flex items-center gap-3 rounded-12 border border-line-secondary bg-surface-secondary px-4 py-3 ${className}`}
    >
      {icon}
      {text}
      {mode === 'prompt' && (
        <Button variant="dark" onClick={install}>
          <Icon name="download" size={16} />
          Install
        </Button>
      )}
      {dismiss}
    </div>
  );
}

/** Line in the required card: a number in a circle and what to do. */
function StepLine({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 text-16 text-ink">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-dark text-14 font-semibold text-white">
        {n}
      </span>
      <span className="pt-0.5">{children}</span>
    </li>
  );
}

function RequiredInstall({
  appId,
  appName,
  description,
  iconSrc,
}: Pick<InstallPromptProps, 'appId' | 'appName' | 'description' | 'iconSrc'>) {
  const step = useInstallStep(appId);
  const [copied, setCopied] = useState(false);
  if (step === 'hidden' || step === 'checking') return null;

  async function install() {
    const e = deferred;
    if (!e) return;
    await e.prompt();
    await e.userChoice;
    deferred = null; // usable once; 'appinstalled' moves the card on
    emit();
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      // The link is on screen to copy by hand.
    }
  }

  let title = `Install ${appName}`;
  let body: ReactNode = null;
  if (step === 'prompt') {
    body = (
      <Button variant="dark" onClick={install} className="h-12! w-full text-16!">
        <Icon name="download" size={18} />
        Install app
      </Button>
    );
  } else if (step === 'ios') {
    body = (
      <ol className="flex flex-col gap-3">
        <StepLine n={1}>
          Tap <Icon name="share" size={18} className="inline align-text-bottom text-link" />{' '}
          <span className="font-semibold">Share</span> at the bottom of the screen
        </StepLine>
        <StepLine n={2}>
          Tap <Icon name="plusSquare" size={18} className="inline align-text-bottom" />{' '}
          <span className="font-semibold">Add to Home Screen</span>, then <span className="font-semibold">Add</span>
        </StepLine>
        <StepLine n={3}>Open {appName} from your home screen and sign in there</StepLine>
      </ol>
    );
  } else if (step === 'android-menu') {
    body = (
      <ol className="flex flex-col gap-3">
        <StepLine n={1}>
          Tap <span className="font-semibold">⋮</span> in Chrome, then <span className="font-semibold">Install app</span>{' '}
          (or <span className="font-semibold">Add to Home screen</span>)
        </StepLine>
        <StepLine n={2}>Open {appName} from your home screen</StepLine>
      </ol>
    );
  } else if (step === 'open-installed') {
    title = `Open ${appName} from your home screen`;
    body = (
      <p className="text-14 text-ink-tertiary">
        It&apos;s installed on this phone. Not on your home screen? Tap <span className="font-medium text-ink">⋮</span> in
        Chrome, then <span className="font-medium text-ink">Install app</span>.
      </p>
    );
  } else if (step === 'open-browser') {
    title = 'Open this link in Chrome (Android) or Safari (iPhone)';
    body = (
      <div className="flex flex-col gap-3">
        <p className="text-14 text-ink-tertiary">This browser can&apos;t install {appName}. Copy the link and paste it there.</p>
        <p className="break-all rounded-8 bg-surface-tertiary px-3 py-2 text-14 text-ink">{typeof window !== 'undefined' ? window.location.href : ''}</p>
        <Button variant="dark" onClick={copyLink} className="h-12! w-full text-16!">
          {copied ? 'Copied' : 'Copy link'}
        </Button>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[80] flex flex-col overflow-y-auto bg-surface-page px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(2.5rem,env(safe-area-inset-top))]"
    >
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6">
        <Image src={iconSrc} alt="" width={72} height={72} className="h-[72px] w-[72px] rounded-16 border border-line-secondary" />
        <div className="flex flex-col gap-2">
          <h1 className="text-24 font-semibold text-ink">{title}</h1>
          {step !== 'open-browser' && step !== 'open-installed' && <p className="text-14 text-ink-tertiary">{description}</p>}
        </div>
        {body}
      </div>
    </div>
  );
}
