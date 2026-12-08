/*
 * Inventory (0046): what the screens and the server share. No server-only import here: the inbound screen, the print
 * station and the admin cards import it. The server loaders are in ./inventory.ts.
 */

/** T-shirt sizes in size order. lib/expo re-exports it as TSHIRT_SIZES_ORDER (expo is server-only). */
export const SIZES = ["XS", "S", "M", "L", "XL", "XXL", "XXXL"] as const;
export type Size = (typeof SIZES)[number];

/** Every item of an event (kit_inv_items.item), in the order screens list them. superhero: the child runners' BIB (0049). */
export const INV_ITEMS = ["tshirt", "bib", "superhero", "bag", "bottle", "napkin", "clip", "kit"] as const;
export type InvItem = (typeof INV_ITEMS)[number];

/** Items a stock box can hold: BIBs stay in their folders. */
export type StockItem = Exclude<InvItem, "bib">;

/** Items inbound makes stock boxes of. Kit boxes come from Make kits (Part 4, choice K). */
export const CREATE_ITEMS = ["tshirt", "superhero", "bag", "bottle", "napkin", "clip"] as const satisfies readonly StockItem[];
export type CreateItem = (typeof CREATE_ITEMS)[number];

/** Same names as kit_inv_item_name (0046, 0049). */
export const ITEM_NAME: Record<InvItem, string> = {
  tshirt: "T-shirt",
  bib: "BIB",
  superhero: "SUPERHERO BIB",
  bag: "Bag",
  bottle: "Bottle",
  napkin: "Napkin",
  clip: "Bib clip set",
  kit: "Kit",
};

/** "50 × T-shirt M", "20 × Bottle": the words kit_stock_box_create uses. */
export function boxWhat(item: string, size: string | null, qty: number): string {
  const name = ITEM_NAME[item as InvItem] ?? item;
  return `${qty} × ${name}${size ? ` ${size}` : ""}`;
}

/** kit_print_jobs.kind. order_box and manifest print since 0047 (corporate packing). */
export type PrintKind = "stock_box" | "location" | "zone" | "bib_folder" | "order_box" | "manifest";
export type PrintJobState = "waiting" | "printing" | "printed";

export const PRINT_KIND_NAME: Record<PrintKind, string> = {
  stock_box: "Stock box",
  location: "Location",
  zone: "Zone",
  bib_folder: "BIB folder",
  order_box: "Order box",
  manifest: "Manifest",
};

/** Station names: kit_print_stations.name. */
export const STATION_NAME = /^[A-Z0-9]{1,6}$/;

/** One printed label (A6 at the station, or on the Labels page). Codes, items and places only: no runner data. */
export interface LabelData {
  code: string;
  kind: PrintKind;
  /** Large, at the top: the item, the location's name, the BIB range. */
  title: string;
  subtitle?: string;
  lines: string[];
  /** Manifests (0047): the contents as rows of item, size (or BIB run) and quantity. */
  table?: [string, string, string][];
  /** The QR as a data URL (the code). */
  qr: string;
}

/** "BIB 21001–21100" for BF-21001-21100; "BIB misc" for BF-MISC. */
export function folderRange(code: string): string {
  if (code === "BF-MISC") return "BIB misc";
  const [, from, to] = code.split("-");
  return from && to ? `BIB ${from}–${to}` : code;
}
