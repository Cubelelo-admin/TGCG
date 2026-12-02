import { requireAdmin } from "@/lib/admin-auth";
import Link from "next/link";
import { getAdminEvent } from "@/lib/admin-event";
import { listStations, loadCartonBatches, loadStock, loadStockSettings } from "@/lib/expo";
import { Card, EmptyState, PageHeader } from "@/components/ds";
import StockAdmin from "./StockAdmin";

/** Kit flow v2 (0037): desks A/B/C, stock box sizes and alert level, carton batches, count corrections. */
export default async function KitStockPage() {
  await requireAdmin();
  const { event } = await getAdminEvent();
  if (!event) {
    return (
      <Card>
        <EmptyState title="No active event found." />
      </Card>
    );
  }

  const settings = await loadStockSettings(event.id);
  const [stock, batches, stations] = await Promise.all([loadStock(event.id, settings), loadCartonBatches(event.id), listStations(event.id)]);

  return (
    <div>
      <PageHeader
        title="Stock & desks"
        subtitle={
          <>
            {event.name}. T-shirt size boxes and desk bag boxes keep a count; below the alert level restock is called and refills
            from a carton.{" "}
            <Link href="/admin/kit" className="text-link underline decoration-dashed underline-offset-4">
              Back to kit
            </Link>
          </>
        }
      />
      <StockAdmin eventId={event.id} settings={settings} stock={stock} batches={batches} stations={stations} />
    </div>
  );
}
