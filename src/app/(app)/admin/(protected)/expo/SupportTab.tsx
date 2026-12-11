import { getRecentExceptions } from "@/lib/kit";
import { loadSpecialTasks } from "@/lib/expo";
import { loadSupportRemarks } from "@/lib/support";
import SupportDesk from "./support/SupportDesk";
import type { ExceptionLogRow } from "./support/ExceptionLog";
import type { ViewKey } from "./tabs";

/**
 * Support (spec 4.3): the support desk on the admin page, its view in the URL. The switch's counts (open desk remarks,
 * open special tasks) and Recent changes come from here; an ok change in the desk refreshes them (router.refresh).
 */
export default async function SupportTab({
  eventId,
  view,
  me,
  readOnly = false,
  registrationsLink = true,
}: {
  eventId: string;
  view: ViewKey;
  me: string;
  /** View on the Support desk (0058). */
  readOnly?: boolean;
  /** The level opens Registrations: the runner card's link. */
  registrationsLink?: boolean;
}) {
  const [recent, remarks, special] = await Promise.all([
    getRecentExceptions(eventId),
    loadSupportRemarks(eventId, "open"),
    loadSpecialTasks(eventId),
  ]);

  // Formatted here (not in the client table) so server and browser render the same string.
  const log: ExceptionLogRow[] = recent.map((e) => ({
    id: e.id,
    when: new Date(e.createdAt).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }),
    ok: e.ok,
    what: e.detail ?? e.action,
    actor: e.actor,
  }));

  return (
    <SupportDesk
      eventId={eventId}
      surface="admin"
      view={view}
      counts={{ remarks: remarks.open, special: special.length }}
      log={log}
      me={me}
      readOnly={readOnly}
      registrationsLink={registrationsLink}
    />
  );
}
