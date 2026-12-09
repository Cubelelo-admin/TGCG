import { requireAdmin } from "@/lib/admin-auth";
import { getAdminEvent } from "@/lib/admin-event";
import { Card, EmptyState } from "@/components/ds";
import FloorBoard from "./FloorBoard";
import CorpBoard from "./CorpBoard";

/*
 * The floor board (0053, choices Q and R): Expo by default, Corporate with ?board=corporate. Each board draws its own
 * header (BoardShell) with the switch between them.
 */
export default async function KitFloorPage({ searchParams }: { searchParams: Promise<{ board?: string }> }) {
  // Supervisors only: the board can release tasks and cancel orders.
  await requireAdmin();
  const [{ event }, { board }] = await Promise.all([getAdminEvent(), searchParams]);

  if (!event) {
    return (
      <Card>
        <EmptyState title="No active event found." />
      </Card>
    );
  }
  return board === "corporate" ? <CorpBoard eventId={event.id} /> : <FloorBoard eventId={event.id} />;
}
