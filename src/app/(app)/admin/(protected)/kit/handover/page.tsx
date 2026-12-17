import { requirePage } from "@/lib/admin-auth";
import { getAdminEvent } from "@/lib/admin-event";
import { EmptyState, PageHeader } from "@/components/ds";
import HandoverStation from "./HandoverStation";

export default async function KitHandoverPage() {
  // The desk writes handovers: Edit on Corporate (0058); at View the page sends the user back to Corporate.
  const { session } = await requirePage("corporate", { need: "edit" });
  const { event } = await getAdminEvent();
  if (!event) return <EmptyState title="No event found." />;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Corporate handover"
        subtitle="Hand each company its boxes from its zones. The rep counts against the list before signing."
      />
      <HandoverStation eventId={event.id} canSkipScan={session.authorized} />
    </div>
  );
}
