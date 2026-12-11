import { requirePage } from "@/lib/admin-auth";
import { getAdminEvent } from "@/lib/admin-event";
import { Card, EmptyState } from "@/components/ds";
import TvScreen from "./TvScreen";

/** The TV screen for admins (0053, choice N): opened from the floor board's Open TV screen. The tv role uses /v. */
export default async function KitTvPage() {
  // Read only: View on Expo is enough (0058).
  await requirePage("expo");
  const { event } = await getAdminEvent();
  return event ? (
    <TvScreen eventId={event.id} />
  ) : (
    <Card>
      <EmptyState title="No active event found." />
    </Card>
  );
}
