import { redirect } from "next/navigation";
import { inventoryHref, parseTab } from "../../inventory/tabs";

/** Stock & desks moved to its own page, Inventory (9 Dec). Old links land there, keeping a valid ?tab=. */
export default async function KitStockPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab } = await searchParams;
  redirect(inventoryHref(parseTab(tab)));
}
