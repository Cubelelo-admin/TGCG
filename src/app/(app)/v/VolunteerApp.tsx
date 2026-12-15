"use client";

import { accountLabel } from "@/lib/volunteer-account";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Button,
  Card,
  EmptyState,
  Icon,
  InstallPrompt,
  MenuItem,
  Popover,
  SegmentedControl,
} from "@/components/ds";
import type { AdminRole, VolunteerRole } from "@/lib/admin-auth";
import { hasPracticeScript, type PracticeRole } from "@/lib/practice-shared";
import PracticeOffer, { useNotNow } from "./practice/PracticeOffer";
import PracticeRunner from "./practice/PracticeRunner";
import { SCRIPTS } from "./practice/scripts";
import DeskStation from "../admin/(protected)/kit/desk/DeskStation";
import PickerStation from "../admin/(protected)/kit/picker/PickerStation";
import HandoverStation from "../admin/(protected)/kit/handover/HandoverStation";
import RestockStation from "../admin/(protected)/kit/restock/RestockStation";
import InboundStation from "../admin/(protected)/kit/inbound/InboundStation";
import KitsStation from "../admin/(protected)/kit/kits/KitsStation";
import PrintStation from "../admin/(protected)/kit/print/PrintStation";
import SpecialTasksPanel from "../admin/(protected)/kit/SpecialTasksPanel";
import SignOutButton from "../admin/(protected)/SignOutButton";
import { usePoll } from "../admin/(protected)/kit/expo-client";
import { NoticeBell, PrintNoticesProvider, PrinterMenuItem } from "../admin/(protected)/kit/print/PrintNotices";
import AppGate from "./AppGate";
import { useBattery, type BatteryState } from "./useBattery";

export const ROLE_TITLE: Record<VolunteerRole, string> = {
  desk: "Collection desk",
  picker: "Picker",
  handover: "Corporate handover",
  restock: "Restock",
  inbound: "Inbound",
  kits: "Kits",
  print: "Print station",
  tv: "TV screen",
};

/**
 * The volunteer app: one URL, the role picks the screen. Polls the role so an admin's change in
 * Configuration → Volunteers switches this phone's screen within ~10 s (and a removed volunteer
 * is signed out of the screen). Admins get a switcher to see any role's screen.
 */
export default function VolunteerApp({
  email,
  role,
  view,
  eventId,
  eventName,
  stations,
  assignedDesk,
  specialTasks,
  practised,
  hasScript,
  sirenAfterS,
}: {
  email: string;
  /** The signed-in user's real role. */
  role: AdminRole;
  /** The screen being shown: the volunteer's role, or the admin's chosen preview. */
  view: VolunteerRole;
  eventId: string | null;
  eventName: string;
  stations: string[];
  /** Desk volunteers: the desk the admin assigned (0033), null = none yet. */
  assignedDesk: string | null;
  /** Super users and admins (0038): the special-tasks panel above the role's screen. */
  specialTasks: boolean;
  /** This volunteer finished this role's practice (0059). Admins: always false (a preview is never saved). */
  practised: boolean;
  /** The role on screen has a practice run (PRACTICE_ROLES). */
  hasScript: boolean;
  /** 0061: the picker practice's siren waits this many seconds (Configuration -> Volunteers). */
  sirenAfterS: number;
}) {
  const router = useRouter();
  const isAdmin = role === "admin";
  // Kept up to date by the desk screen's poll, for the header.
  const [desk, setDesk] = useState(assignedDesk);
  const roleRef = useRef(role);
  // Not for an admin's preview: a laptop's battery is no volunteer's (review 14 Dec, finding 2).
  const { battery, iphoneCheck, doneCheck } = useBattery(isAdmin ? null : eventId);
  // The practice run, for the role it was started for (a role change closes it: choice T).
  const [running, setRunning] = useState<PracticeRole | null>(null);
  // A real offer, task or desk alert on the station underneath (spec 6.3).
  const [attention, setAttention] = useState(false);
  const [notNowHidden, hideNotNow, clearNotNow] = useNotNow(view);
  const [notNowNote, setNotNowNote] = useState(false);
  const practisedRef = useRef(practised);
  useEffect(() => {
    practisedRef.current = practised;
  }, [practised]);
  const initial = (accountLabel(email).trim()[0] ?? "?").toUpperCase();
  const practiceRole = hasScript && hasPracticeScript(view) ? view : null;
  const offerPractice = !isAdmin && practiceRole !== null && !practised && !notNowHidden && eventId !== null && running === null;
  const practiceInMenu = practiceRole !== null && (isAdmin || !practised);
  const script = practiceRole ? SCRIPTS[practiceRole] : null;
  // The screens that print labels (Inbound, Kits, a picker's corporate task): the bell and the printer in the menu.
  const prints = eventId !== null && (view === "inbound" || view === "kits" || view === "picker");

  usePoll(async () => {
    const res = await fetch("/api/v/me", { cache: "no-store" }).catch(
      () => null,
    );
    if (!res) return;
    if (res.status === 401) {
      router.replace("/v/login");
      return;
    }
    const json = (await res.json().catch(() => null)) as {
      role: AdminRole | null;
      practised?: boolean | null;
    } | null;
    if (!json) return;
    if (json.role !== roleRef.current) {
      roleRef.current = json.role ?? roleRef.current;
      // The server page re-reads the role and renders the new screen (or the denied page).
      router.refresh();
    } else if (typeof json.practised === "boolean" && json.practised !== practisedRef.current) {
      // Practise again on Configuration → Volunteers (or a finish on another phone): the card comes back, or goes.
      practisedRef.current = json.practised;
      router.refresh();
    }
  }, 10_000);

  return (
    <AppGate role={role} view={view}>
      <PrintNoticesProvider eventId={eventId}>
      <div className="min-h-dvh bg-surface-page">
        <header className="sticky top-0 z-30 bg-dark text-white pt-[env(safe-area-inset-top)]">
          <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-3">
            <Image
              src="/app-icons/volunteer-192.png"
              alt=""
              width={32}
              height={32}
              className="h-8 w-8 rounded-8"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-16 font-semibold">
                {ROLE_TITLE[view]}
                {view === "desk" && !isAdmin && desk ? ` · ${desk}` : ""}
              </p>
              <p className="truncate text-12 text-white/60">{eventName}</p>
            </div>
            {battery?.level != null && (
              <span
                title={battery.charging ? "Battery, charging" : "Battery"}
                className={`rounded-full px-2 py-0.5 text-12 font-semibold tabular-nums ${
                  battery.low ? "bg-tint-red text-on-tint-red" : "bg-white/15 text-white"
                }`}
              >
                {battery.level}%{battery.charging ? " · charging" : ""}
              </span>
            )}
            {(prints || (eventId !== null && view === "restock")) && <NoticeBell />}
            <Popover
              align="right"
              trigger={({ open, toggle }) => (
                <button
                  type="button"
                  onClick={toggle}
                  aria-expanded={open}
                  aria-label="Account"
                  className={`flex h-9 w-9 items-center justify-center rounded-full text-14 font-semibold ${
                    open ? "bg-white text-dark" : "bg-white/15 text-white"
                  }`}
                >
                  {initial}
                </button>
              )}
            >
              {(close) => (
                <div className="w-[min(300px,calc(100vw-24px))] p-1.5">
                  <div className="rounded-4 bg-surface-tertiary px-3 py-2">
                    <p className="text-14 text-ink-tertiary">Signed in as</p>
                    <p className="truncate text-14 font-medium text-ink">
                      {accountLabel(email)}
                    </p>
                    <p className="text-14 text-ink-tertiary">
                      {isAdmin
                        ? "Admin (previewing)"
                        : ROLE_TITLE[role as VolunteerRole]}
                    </p>
                  </div>
                  <div className="my-1.5 h-px bg-line-secondary" />
                  {practiceInMenu && script && (
                    <>
                      <MenuItem
                        icon={<Icon name="sparkle" size={16} className="text-ink-tertiary" />}
                        trailing={<span className="text-14 text-ink-tertiary">{script.minutes} min</span>}
                        onClick={() => {
                          close();
                          setRunning(practiceRole);
                        }}
                      >
                        Practice run
                      </MenuItem>
                      <p className="px-3 pb-1.5 text-14 text-ink-tertiary">
                        {isAdmin ? "Admin preview: never saved." : "Practice run leaves this menu once you finish it."}
                      </p>
                    </>
                  )}
                  {prints && <PrinterMenuItem onPick={close} />}
                  <SignOutButton variant="menu" to="/v/login" />
                </div>
              )}
            </Popover>
          </div>
          {isAdmin && (
            <div className="mx-auto max-w-5xl overflow-x-auto px-3 pb-2">
              <SegmentedControl
                ariaLabel="Preview a volunteer screen"
                value={view}
                onChange={(next) => router.replace(`/v?as=${next}`)}
                options={(Object.keys(ROLE_TITLE) as VolunteerRole[]).map(
                  (r) => ({
                    value: r,
                    label:
                      r === "handover"
                        ? "Handover"
                        : r === "print"
                          ? "Print"
                          : r === "tv"
                            ? "TV"
                          : ROLE_TITLE[r].replace("Collection desk", "Desk"),
                  }),
                )}
              />
            </div>
          )}
        </header>

        <main
          className={`mx-auto px-3 pb-8 pt-4 ${view === "desk" || view === "print" ? "max-w-5xl" : "max-w-lg"}`}
        >
          {eventId ? (
            <>
              {offerPractice && script && (
                <PracticeOffer
                  minutes={script.minutes}
                  offer={script.offer}
                  onStart={() => setRunning(practiceRole)}
                  onNotNow={() => {
                    hideNotNow();
                    setNotNowNote(true);
                  }}
                />
              )}
              {notNowNote && notNowHidden && !practised && (
                <p className="mb-4 text-14 text-ink-tertiary">
                  Hidden on this phone. It stays in the account menu (tap {initial}) until you finish it.
                </p>
              )}
              <BatteryNotice battery={battery} picker={view === "picker"} iphoneCheck={iphoneCheck} onDone={doneCheck} />
              {/* Special tasks (docs/volunteer-now-card-design.md 2): hidden at 0; under the picker's offer or task. */}
              {specialTasks && view !== "print" && !(view === "picker" && attention) && (
                <SpecialTasksPanel key="special" eventId={eventId} me={email} isAdmin={isAdmin} onScreen />
              )}
              {view === "desk" && (
                <DeskStation
                  key="desk"
                  eventId={eventId}
                  stations={stations}
                  canCancel={isAdmin}
                  assignedDesk={isAdmin ? undefined : assignedDesk}
                  onDeskChange={setDesk}
                  onAttention={setAttention}
                />
              )}
              {view === "picker" && (
                <PickerStation key="picker" eventId={eventId} onAttention={setAttention} />
              )}
              {view === "handover" && (
                <HandoverStation key="handover" eventId={eventId} />
              )}
              {view === "restock" && (
                <RestockStation key="restock" eventId={eventId} onAttention={setAttention} />
              )}
              {view === "inbound" && (
                <InboundStation key="inbound" eventId={eventId} isAdmin={isAdmin} />
              )}
              {view === "kits" && (
                <KitsStation key="kits" eventId={eventId} isAdmin={isAdmin} />
              )}
              {view === "print" && (
                <PrintStation key="print" eventId={eventId} />
              )}
              {specialTasks && view === "picker" && attention && (
                <SpecialTasksPanel key="special" eventId={eventId} me={email} isAdmin={isAdmin} onScreen />
              )}
            </>
          ) : (
            <Card>
              <EmptyState title="No active event found." />
            </Card>
          )}
        </main>

        {running !== null && running === view && (
          <PracticeRunner
            key={running}
            script={SCRIPTS[running]}
            sirenAfterS={sirenAfterS}
            save={!isAdmin}
            attention={attention}
            onLeave={() => setRunning(null)}
            onSaved={() => {
              clearNotNow();
              router.refresh();
            }}
          />
        )}

        <InstallPrompt
          variant="sheet"
          appId="volunteer"
          appName="TGCG Crew"
          description="Add it to your home screen: it opens full screen, like an app."
          iconSrc="/app-icons/volunteer-192.png"
          snoozeDays={1}
        />
      </div>
      </PrintNoticesProvider>
    </AppGate>
  );
}

/**
 * Battery (0056): under 20% and not charging, charge soon; under 10%, a picker gets no new task (the server skips
 * them) until the phone charges. An iPhone can't tell its level: every hour it asks the volunteer to check.
 */
function BatteryNotice({
  battery,
  picker,
  iphoneCheck,
  onDone,
}: {
  battery: BatteryState | null;
  picker: boolean;
  iphoneCheck: boolean;
  onDone: () => void;
}) {
  if (battery?.blocked) {
    return (
      <div role="alert" className="mb-4 rounded-8 bg-tint-red px-3 py-2.5 text-14 text-on-tint-red">
        <p className="font-semibold">Battery {battery.level}%: charge your phone now</p>
        {picker && <p className="mt-0.5">No new tasks until it charges. Finish the task you have.</p>}
      </div>
    );
  }
  if (battery?.low) {
    return (
      <div role="status" className="mb-4 rounded-8 bg-tint-orange px-3 py-2.5 text-14 text-on-tint-orange">
        <p className="font-semibold">Battery {battery.level}%: charge your phone soon</p>
        {picker && <p className="mt-0.5">Under 10% you get no new tasks.</p>}
      </div>
    );
  }
  if (iphoneCheck) {
    return (
      <div role="status" className="mb-4 flex items-start gap-3 rounded-8 bg-tint-orange px-3 py-2.5 text-14 text-on-tint-orange">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Check your battery</p>
          <p className="mt-0.5">
            {picker ? "Under 10%? Tap Pause below and charge your phone." : "Under 20%? Charge your phone soon."}
          </p>
        </div>
        <Button className="h-11!" onClick={onDone}>
          Done
        </Button>
      </div>
    );
  }
  return null;
}
