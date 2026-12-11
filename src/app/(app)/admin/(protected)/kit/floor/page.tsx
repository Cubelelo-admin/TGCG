import { requirePage } from "@/lib/admin-auth";
import { canOpen } from "@/lib/access";
import { getAdminEvent } from "@/lib/admin-event";
import { Card, EmptyState } from "@/components/ds";
import FloorBoard from "./FloorBoard";
import CorpBoard from "./CorpBoard";

/*
 * The floor board (0053, choices Q and R): Expo by default, Corporate with ?board=corporate. Each board draws its own
 * header (BoardShell) with the switch between them.
 */
export default async function KitFloorPage({ searchParams }: { searchParams: Promise<{ board?: string }> }) {
  // The board releases tasks and cancels orders: those need Edit on the Floor board; View reads it (0058).
  const { session, readOnly } = await requirePage("floor");
  const [{ event }, { board }] = await Promise.all([getAdminEvent(), searchParams]);

  if (!event) {
    return (
      <Card>
        <EmptyState title="No active event found." />
      </Card>
    );
  }
  return board === "corporate" ? (
    <CorpBoard eventId={event.id} readOnly={readOnly} corporateLink={canOpen(session, "corporate")} />
  ) : (
    <FloorBoard eventId={event.id} readOnly={readOnly} tvLink={canOpen(session, "expo")} />
  );
}
