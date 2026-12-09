/**
 * The Inventory page's tabs (docs/inventory-page-design.md, section 2): the tab, and on Storage the list, live in the
 * URL. No tab or an unknown one is Overview; no list or an unknown one is Locations. Safe on the server and the client.
 */
export const TABS = [
  { key: "overview", label: "Overview" },
  { key: "inbound", label: "Inbound" },
  { key: "desks", label: "Desks" },
  { key: "storage", label: "Storage" },
  { key: "items", label: "Items & codes" },
] as const;
export type TabKey = (typeof TABS)[number]["key"];

export const LISTS = ["locations", "zones", "folders"] as const;
export type ListKey = (typeof LISTS)[number];

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function parseTab(v: string | string[] | undefined): TabKey {
  const s = first(v);
  return TABS.find((t) => t.key === s)?.key ?? "overview";
}

export function parseList(v: string | string[] | undefined): ListKey {
  const s = first(v);
  return LISTS.find((l) => l === s) ?? "locations";
}

/** "/admin/inventory", "/admin/inventory?tab=desks", "/admin/inventory?tab=storage&list=zones". */
export function inventoryHref(tab: TabKey = "overview", list: ListKey = "locations"): string {
  if (tab === "overview") return "/admin/inventory";
  if (tab === "storage" && list !== "locations") return `/admin/inventory?tab=storage&list=${list}`;
  return `/admin/inventory?tab=${tab}`;
}
