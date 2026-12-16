import { requirePage } from "@/lib/admin-auth";
import Link from "next/link";
import { getAdminEvent } from "@/lib/admin-event";
import { listStations, loadHoleCounts, loadStock, loadStockSettings } from "@/lib/expo";
import { Card, EmptyState, PageHeader } from "@/components/ds";
import {
  inventoryReady,
  loadBibFolderSize,
  loadFileSeries,
  loadFilesPerSeries,
  loadUnfiled,
  loadBibBoxes,
  loadBibFolders,
  loadHeroCode,
  loadInvItems,
  loadLocations,
  loadRetailBoard,
  loadStockSummary,
  loadStoreBoxes,
  loadTshirtCodes,
  loadZones,
} from "@/lib/inventory";
import { TABS, inventoryHref, parseList, parseTab, type ListKey, type TabKey } from "./tabs";
import { InventoryPrintPicker, InventoryPrintProvider } from "./print";
import { overviewFigures } from "./overview";
import { NotReady } from "./ui";
import OverviewTab from "./OverviewTab";
import InboundTab from "./InboundTab";
import DesksTab from "./DesksTab";
import StorageTab from "./StorageTab";
import ItemsTab from "./ItemsTab";
import { ViewTitle } from "../view-only";

/**
 * Inventory (docs/inventory-page-design.md; was Kit → Stock & desks): what is in store, at the desks and on the
 * shelves, and the codes and labels behind it. Five tabs in the URL, each loading only its own data; a change reloads
 * the tab (router.refresh). The header's print station is this browser's, shared by every tab. Admins, and staff by
 * their level (0058): at View no print station and no form (choice U). No runner names or mobiles: codes, items and
 * counts.
 */
export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[]; list?: string | string[] }>;
}) {
  const { readOnly } = await requirePage("inventory");
  const params = await searchParams;
  const tab = parseTab(params.tab);
  const { event } = await getAdminEvent();
  if (!event) {
    return (
      <Card>
        <EmptyState title="No active event found." />
      </Card>
    );
  }

  return (
    <InventoryPrintProvider eventId={event.id} readOnly={readOnly}>
      <PageHeader
        title={<ViewTitle title="Inventory" readOnly={readOnly} />}
        subtitle={<>{event.name}. What is in store, at the desks and on the shelves, and the codes and labels behind it.</>}
        actions={readOnly ? undefined : <InventoryPrintPicker />}
      />
      <TabBar active={tab} />
      <div className="mt-5">
        <TabBody tab={tab} list={parseList(params.list)} eventId={event.id} readOnly={readOnly} />
      </div>
    </InventoryPrintProvider>
  );
}

/** Dock underline tabs, as links: the tab lives in the URL (as on Configuration). */
function TabBar({ active }: { active: TabKey }) {
  return (
    <div role="tablist" aria-label="Inventory" className="flex gap-5 overflow-x-auto overflow-y-hidden border-b border-line-secondary">
      {TABS.map((t) => {
        const on = t.key === active;
        return (
          <Link
            key={t.key}
            role="tab"
            aria-selected={on}
            href={inventoryHref(t.key)}
            className={`-mb-px shrink-0 border-b-2 pb-2.5 pt-2 text-14 ${
              on ? "border-ink-disabled font-medium text-ink" : "border-transparent text-ink-tertiary hover:text-ink"
            }`}
          >
            {t.label}
          </Link>
        );
      })}
    </div>
  );
}

async function TabBody({ tab, list, eventId, readOnly }: { tab: TabKey; list: ListKey; eventId: string; readOnly: boolean }) {
  // Inbound and Storage read readOnly from the print provider (one switch with their print buttons).
  switch (tab) {
    case "inbound":
      return <InboundTab eventId={eventId} />;
    case "desks": {
      const settings = await loadStockSettings(eventId);
      const [stock, stations, holes] = await Promise.all([
        loadStock(eventId, settings),
        listStations(eventId),
        loadHoleCounts(eventId),
      ]);
      return <DesksTab eventId={eventId} settings={settings} stock={stock} stations={stations} holes={holes} readOnly={readOnly} />;
    }
    case "storage": {
      const [ready, locations, zones, folders, bibBoxes, folderSize, perSeries, series, unfiled, boxes] = await Promise.all([
        inventoryReady(),
        loadLocations(eventId),
        loadZones(eventId),
        loadBibFolders(eventId),
        loadBibBoxes(eventId),
        loadBibFolderSize(eventId),
        loadFilesPerSeries(eventId),
        loadFileSeries(eventId),
        loadUnfiled(eventId),
        loadStoreBoxes(eventId),
      ]);
      if (!ready) return <NotReady />;
      return (
        <StorageTab
          key={list}
          eventId={eventId}
          list={list}
          locations={locations}
          zones={zones}
          folders={folders}
          bibBoxes={bibBoxes}
          folderSize={folderSize}
          perSeries={perSeries}
          series={series}
          unfiled={unfiled}
          boxes={boxes}
        />
      );
    }
    case "items": {
      const [ready, items, codes, heroCode] = await Promise.all([
        inventoryReady(),
        loadInvItems(eventId),
        loadTshirtCodes(eventId),
        loadHeroCode(eventId),
      ]);
      if (!ready) return <NotReady />;
      return <ItemsTab eventId={eventId} items={items} codes={codes} heroCode={heroCode} readOnly={readOnly} />;
    }
    default: {
      const [ready, retail, desk, stock, folders, unfiled, codes, heroCode] = await Promise.all([
        inventoryReady(),
        loadRetailBoard(eventId),
        loadStock(eventId),
        loadStockSummary(eventId),
        loadBibFolders(eventId),
        loadUnfiled(eventId),
        loadTshirtCodes(eventId),
        loadHeroCode(eventId),
      ]);
      return (
        <OverviewTab
          eventId={eventId}
          ready={ready}
          retail={retail}
          stock={stock}
          figures={overviewFigures({ retail, desk, stock, folders, unfiled, codes, heroCode })}
          readOnly={readOnly}
        />
      );
    }
  }
}
