import { requireVolunteerApp, VOLUNTEER_ROLES, type VolunteerRole } from "@/lib/admin-auth";
import { getAdminEvent } from "@/lib/admin-event";
import { listStations, loadSirenAfterS } from "@/lib/expo";
import { DEFAULT_SIREN_AFTER_S } from "@/lib/alerts-shared";
import { loadPractised } from "@/lib/practice";
import { hasPracticeScript } from "@/lib/practice-shared";
import Link from "next/link";
import VolunteerApp from "./VolunteerApp";
import TvScreen from "../admin/(protected)/kit/tv/TvScreen";

/**
 * The volunteer app (installable). The signed-in role decides the screen; the page guard runs
 * here (a layout check would not stop this page rendering, Next 16 "Layouts and auth checks").
 * Admins can preview any screen with ?as=desk|picker|handover|restock|inbound|print|tv.
 * The tv role (0053, choice N) sees the TV screen alone: no header, tabs or install step.
 * A volunteer whose role has a practice run (PRACTICE_ROLES) and who hasn't finished their role's practice run (0059) is offered it.
 */
export default async function VolunteerAppPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireVolunteerApp();
  const [{ event }, sp] = await Promise.all([getAdminEvent(), searchParams]);

  const asParam = typeof sp.as === "string" ? sp.as : "";
  const view: VolunteerRole =
    session.role === "admin"
      ? ((VOLUNTEER_ROLES as readonly string[]).includes(asParam) ? (asParam as VolunteerRole) : "desk")
      : session.role;

  if (view === "tv" && event) {
    // An admin's preview keeps a way back to the other screens.
    return (
      <>
        <TvScreen eventId={event.id} watchRole={session.role === "tv"} />
        {session.role === "admin" && (
          <Link
            href="/v"
            className="fixed left-3 top-3 z-[70] rounded-8 bg-white/10 px-3 py-2 text-14 text-white/80 hover:bg-white/20"
          >
            Back to the volunteer app
          </Link>
        )}
      </>
    );
  }

  const stations = view === "desk" && event ? await listStations(event.id) : [];
  // A desk volunteer's desk (0033). One that isn't a desk of this event counts as none.
  const assignedDesk = session.role === "desk" && session.desk && stations.includes(session.desk) ? session.desk : null;

  const hasScript = hasPracticeScript(view);
  // An admin's preview is never saved, so it never counts as practised (the menu item stays). A read error counts as
  // practised for this render: no card on a glitch; the app's poll brings it back if it's really due.
  const practised = session.role !== "admin" && hasScript ? ((await loadPractised(session.email, view)) ?? true) : false;
  // 0061: the picker practice's ring step waits like a real offer.
  const sirenAfterS = view === "picker" && event ? await loadSirenAfterS(event.id) : DEFAULT_SIREN_AFTER_S;

  return (
    <VolunteerApp
      email={session.email}
      role={session.role}
      view={view}
      eventId={event?.id ?? null}
      eventName={event?.name ?? ""}
      stations={stations}
      assignedDesk={assignedDesk}
      specialTasks={session.role === "admin" || session.superUser}
      practised={practised}
      hasScript={hasScript}
      sirenAfterS={sirenAfterS}
    />
  );
}
