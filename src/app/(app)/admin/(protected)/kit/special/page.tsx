import Link from "next/link";
import { requireAdmin } from "@/lib/admin-auth";
import { getAdminEvent } from "@/lib/admin-event";
import { Card, EmptyState, PageHeader } from "@/components/ds";
import SpecialTasksPanel from "../SpecialTasksPanel";

/**
 * Special tasks (0038) for admins: the same list super users see on their phone, so an order is
 * never stuck when no super user is on duty.
 */
export default async function KitSpecialPage() {
  const session = await requireAdmin();
  const { event } = await getAdminEvent();

  return (
    <div>
      <PageHeader
        title="Special tasks"
        subtitle={
          <>
            Orders whose runners have a special remark. The order turns Ready only once the task is marked done. Super users (Configuration
            → Volunteers) see this list on their phone.{" "}
            <Link href="/admin/kit" className="text-link underline decoration-dashed underline-offset-4">
              Back to kit
            </Link>
          </>
        }
      />
      {event ? (
        <SpecialTasksPanel eventId={event.id} me={session.email} isAdmin />
      ) : (
        <Card>
          <EmptyState title="No active event found." />
        </Card>
      )}
    </div>
  );
}
