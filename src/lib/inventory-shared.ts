/*
 * Inventory (0046): what the screens and the server share. No server-only import here: the inbound screen, the print
 * station and the admin cards import it. The server loaders are in ./inventory.ts.
 */

import type { LabelFace } from "./label-face";

/** T-shirt sizes in size order. lib/expo re-exports it as TSHIRT_SIZES_ORDER (expo is server-only). */
export const SIZES = ["XS", "S", "M", "L", "XL", "XXL", "XXXL"] as const;
export type Size = (typeof SIZES)[number];

/** Every item of an event (kit_inv_items.item), in the order screens list them. superhero: the child runners' BIB (0049). */
export const INV_ITEMS = ["tshirt", "bib", "superhero", "bag", "bottle", "napkin", "clip", "kit"] as const;
export type InvItem = (typeof INV_ITEMS)[number];

/** Items a stock box can hold: BIBs stay in their folders. */
export type StockItem = Exclude<InvItem, "bib">;

/** Items inbound makes stock boxes of. Kit boxes come from Make kits (0050, choice J); SUPERHERO BIBs go in files (0065). */
export const CREATE_ITEMS = ["tshirt", "bag", "bottle", "napkin", "clip"] as const satisfies readonly StockItem[];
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

/** kit_print_jobs.kind. order_box and manifest print since 0047 (corporate packing); kit_qr (DESK-KIT) since 0079. */
export type PrintKind = "stock_box" | "location" | "zone" | "bib_folder" | "bib_box" | "order_box" | "manifest" | "kit_qr";
export type PrintJobState = "waiting" | "printing" | "printed";

export const PRINT_KIND_NAME: Record<PrintKind, string> = {
  stock_box: "Stock box",
  location: "Location",
  zone: "Zone",
  bib_folder: "BIB file",
  bib_box: "BIB box",
  order_box: "Order box",
  manifest: "Manifest",
  kit_qr: "Kit QR",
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
  /** The big-name A6 layout (docs/readable-labels-design.md). title, subtitle and lines stay for the A4 sheets. */
  face?: LabelFace;
}

/* ------------------------------------------------------------------ Retail (0050) */

/** Numbers as the screens print them (1,200). */
export const fmt = (n: number) => n.toLocaleString("en-IN");

/** One item (and T-shirt size) of the Retail board (kit_retail_board, choices B and C). */
export interface RetailRow {
  item: StockItem;
  size: string | null;
  /** Paid expo runners who get it. */
  runners: number;
  /** runners plus the spare, rounded up. */
  need: number;
  /** What Retail holds (for kit: the kits made). */
  have: number;
  retailBoxes: number;
  retailLeft: number;
  corporateBoxes: number;
  corporateLeft: number;
  /** Boxes made but not put away yet. */
  waitingBoxes: number;
}

export interface RetailBoard {
  sparePct: number;
  /** Expo runners with a T-shirt but no size yet: in no size's need. */
  noSize: number;
  rows: RetailRow[];
  /** Kit builds still open: the build code, N and the volunteer's email. */
  openBuilds: { id: string; code: string; qty: number; by: string }[];
}

export type RetailStateKind = "none" | "short" | "met" | "over";

/** "Short by 40" (orange), "Met" (green), "40 over" (grey); "No need" when no expo runner gets it. */
export function retailState(r: Pick<RetailRow, "need" | "have">): { kind: RetailStateKind; text: string } {
  if (r.need === 0) return { kind: "none", text: "No need" };
  if (r.have < r.need) return { kind: "short", text: `Short by ${fmt(r.need - r.have)}` };
  if (r.have === r.need) return { kind: "met", text: "Met" };
  return { kind: "over", text: `${fmt(r.have - r.need)} over` };
}

/** The Retail row of an item and size, or undefined. */
export function retailRow(board: RetailBoard | null, item: string, size: string | null): RetailRow | undefined {
  return board?.rows.find((r) => r.item === item && (r.size ?? null) === (size ?? null));
}

/** What a kit is made of (choice J), in the order the Make kits tab lists them. */
export const KIT_PARTS = ["bag", "bottle", "napkin", "clip"] as const;
export type KitPart = (typeof KIT_PARTS)[number];
/** A kit part, plural and lower case: "no napkins free". */
export const KIT_PART_MANY: Record<KitPart, string> = { bag: "bags", bottle: "bottles", napkin: "napkins", clip: "bib clip sets" };

/** The volunteer's open kit build (kit_kit_build_state). */
export interface KitBuild {
  id: string;
  code: string;
  qty: number;
  counts: Record<KitPart, number>;
  /** The Retail box being counted from. */
  source: { code: string; item: KitPart; qtyLeft: number } | null;
  /** The last 10 lots, newest first. */
  lines: { stock: string; item: KitPart; qty: number }[];
  /**
   * Which Retail boxes to take each part still short from (loadKitBuild; none in practice runs): last in, first out,
   * as kit_corp_sources does for corporate packing.
   */
  picks?: Partial<Record<KitPart, KitPick[]>>;
}

/**
 * How many kits can be started now (loadKitCanMake): per part, what Retail boxes put away still hold less what open
 * builds still need; the part with the least sets `max`.
 */
export interface KitCanMake {
  max: number;
  free: Record<KitPart, number>;
  /** The part that runs out first. */
  short: KitPart;
}

/** One suggested Retail box for a kit part: take `take` of its `qtyLeft`. */
export interface KitPick {
  code: string;
  location: string;
  qtyLeft: number;
  take: number;
  /** Something was already taken from it. */
  open: boolean;
}

/** A Retail box put away and not empty, for kitPicks. */
export interface KitPickBox {
  code: string;
  location: string;
  qtyIn: number;
  qtyLeft: number;
  /** ISO time it was put away (null sorts last). */
  putAwayAt: string | null;
}

/**
 * The boxes to take `need` of one part from (8 Dec flow: last in, first out, the rule of kit_corp_sources):
 * whole unopened boxes, newest put away first, while they fit what is still needed; the rest from an open box first,
 * then a box that holds enough, newest first. `order` breaks ties between boxes put away at the same time.
 */
export function kitPicks(need: number, boxes: KitPickBox[], order: (a: string, b: string) => number): KitPick[] {
  const newest = (a: KitPickBox, b: KitPickBox) =>
    (b.putAwayAt ?? "").localeCompare(a.putAwayAt ?? "") || order(b.code, a.code);
  const isOpen = (b: KitPickBox) => b.qtyLeft < b.qtyIn;
  const picks: KitPick[] = [];
  const taken = new Set<string>();
  let left = need;
  for (const b of [...boxes].filter((x) => !isOpen(x)).sort(newest)) {
    if (left <= 0) break;
    if (b.qtyLeft > left) continue;
    picks.push({ code: b.code, location: b.location, qtyLeft: b.qtyLeft, take: b.qtyLeft, open: false });
    taken.add(b.code);
    left -= b.qtyLeft;
  }
  while (left > 0) {
    const rest = boxes.filter((x) => !taken.has(x.code));
    if (rest.length === 0) break;
    const b = rest.sort(
      (x, y) => Number(isOpen(y)) - Number(isOpen(x)) || Number(y.qtyLeft >= left) - Number(x.qtyLeft >= left) || newest(x, y)
    )[0];
    const take = Math.min(b.qtyLeft, left);
    picks.push({ code: b.code, location: b.location, qtyLeft: b.qtyLeft, take, open: isOpen(b) });
    taken.add(b.code);
    left -= take;
  }
  return picks;
}

/** One row sent to kit_inbound_list: typed (one row) or from a packing list. Strings as read from the file. */
export interface InboundRowIn {
  row?: string;
  item: string;
  size?: string | null;
  qty: string | number;
  boxes?: string | number | null;
  ref?: string | null;
}

/** One row of kit_inbound_list's answer: retail = how many of its boxes are Retail. */
export interface InboundRow {
  row: string;
  item: CreateItem;
  size: string | null;
  qty: number;
  boxes: number;
  retail: number;
  ref: string | null;
}

export interface InboundAnswer {
  ok: boolean;
  message: string;
  rows?: InboundRow[];
  retail?: number;
  corporate?: number;
  /** A real run: every box made, in order. */
  codes?: { code: string; retail: boolean }[];
}

/** What a filled file holds (0065): "BIB 42001–42100", or "SUPERHERO" for a SUPERHERO file. */
export function fileHolds(f: { hero: boolean; first: number | null; last: number | null }): string {
  return f.hero || f.first === null || f.last === null ? "SUPERHERO" : `BIB ${f.first}–${f.last}`;
}
