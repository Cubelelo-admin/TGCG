import { requireAdmin } from "@/lib/admin-auth";
import Link from "next/link";
import { getAdminEvent } from "@/lib/admin-event";
import { listStations, loadCartonBatches, loadStock, loadStockSettings } from "@/lib/expo";
import { Card, EmptyState, PageHeader } from "@/components/ds";
import {
  inventoryReady,
  loadBibFolderSize,
  loadBibFolders,
  loadHeroCode,
  loadInvItems,
  loadLocations,
  loadRetailBoard,
  loadStockSummary,
  loadTshirtCodes,
  loadZones,
} from "@/lib/inventory";
import StockAdmin from "./StockAdmin";
import InventoryAdmin from "./InventoryAdmin";

/**
 * Inventory (0046): items, T-shirt codes and (0049) the SUPERHERO BIB code, locations, zones, BIB folders and stock boxes for inbound. Kit flow v2 (0037):
 * desks A/B/C, size box sizes and alert level, carton batches, count corrections. 0050: the Retail card (the expo's
 * need against Retail stock, and the spare %).
 */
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
  const [stock, batches, stations, ready, items, codes, heroCode, locations, zones, folders, folderSize, stockBoxes, retail] =
    await Promise.all([
      loadStock(event.id, settings),
      loadCartonBatches(event.id),
      listStations(event.id),
      inventoryReady(),
      loadInvItems(event.id),
      loadTshirtCodes(event.id),
      loadHeroCode(event.id),
      loadLocations(event.id),
      loadZones(event.id),
      loadBibFolders(event.id),
      loadBibFolderSize(event.id),
      loadStockSummary(event.id),
      loadRetailBoard(event.id),
    ]);

  return (
    <div>
      <PageHeader
        title="Stock & desks"
        subtitle={
          <>
            {event.name}. Items, stock boxes and labels for inbound; desks and expo counts below.{" "}
            <Link href="/admin/kit" className="text-link underline decoration-dashed underline-offset-4">
              Back to kit
            </Link>
          </>
        }
      />
      <InventoryAdmin
        eventId={event.id}
        initial={{ ready, items, codes, heroCode, locations, zones, folders, folderSize, stock: stockBoxes }}
        retail={retail}
      />
      <StockAdmin eventId={event.id} settings={settings} stock={stock} batches={batches} stations={stations} />
    </div>
  );
}
