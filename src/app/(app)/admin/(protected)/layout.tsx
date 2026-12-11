import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getAdminSession, isVolunteer, VOLUNTEER_HOME } from "@/lib/admin-auth";
import { accessSig, levelName, openPages } from "@/lib/access";
import { getAdminEvent } from "@/lib/admin-event";
import AdminShell from "./AdminShell";

/**
 * Shell only. This check is NOT the access control: a layout doesn't stop its pages from rendering (Next 16 docs,
 * "Layouts and auth checks"), so every page calls requirePage() itself, and every API route checks the level.
 * Volunteers use the volunteer app (/v). Staff see only the pages their level opens (0058).
 */
export default async function AdminProtectedLayout({ children }: { children: ReactNode }) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (!session.role) redirect("/admin/denied");
  if (isVolunteer(session.role)) redirect(VOLUNTEER_HOME);
  const pages = openPages(session);
  if (pages.length === 0) redirect("/admin/denied");

  const { event, events } = await getAdminEvent();

  return (
    <AdminShell
      email={session.email}
      level={session.role === "staff" ? levelName(session) : null}
      isAdmin={session.authorized}
      pages={pages}
      accessSig={accessSig(session)}
      events={events.map((e) => ({ slug: e.slug, name: e.name, is_active: e.is_active }))}
      selectedSlug={event?.slug ?? null}
    >
      {children}
    </AdminShell>
  );
}
