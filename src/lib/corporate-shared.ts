/*
 * Corporate packing (0047): what the screens and the server share. No server-only import here: the picker's packing
 * screen and the Kit page import it. The server loaders are in ./corporate.ts.
 * No runner data in any of these shapes: companies, order and box codes, items, sizes, quantities, BIB numbers and
 * stock locations only (spec 14).
 */

/** A picker's items (0047, choice E), in the order screens list them. A corporate task's kind is one of them. */
export const PICKER_ITEMS = ["bib", "tshirt", "bag", "bottle", "napkin", "clip"] as const;
export type PickerItem = (typeof PICKER_ITEMS)[number];

/** The words on the picker item ticks and pills. */
export const PICKER_ITEM_LABEL: Record<PickerItem, string> = {
  bib: "BIB",
  tshirt: "T-shirt",
  bag: "Bag",
  bottle: "Bottle",
  napkin: "Napkin",
  clip: "Bib clips",
};

export const isPickerItem = (x: string): x is PickerItem => (PICKER_ITEMS as readonly string[]).includes(x);

/** Same names as kit_inv_item_name (0046), so the screens read like the SQL messages. */
export const CORP_ITEM_NAME: Record<PickerItem, string> = {
  tshirt: "T-shirt",
  bib: "BIB",
  bag: "Bag",
  bottle: "Bottle",
  napkin: "Napkin",
  clip: "Bib clip set",
};

const NOUN: Record<PickerItem, [string, string]> = {
  bib: ["BIB", "BIBs"],
  tshirt: ["T-shirt", "T-shirts"],
  bag: ["bag", "bags"],
  bottle: ["bottle", "bottles"],
  napkin: ["napkin", "napkins"],
  clip: ["bib clip set", "bib clip sets"],
};

/** "1,000" (the SQL's kit_n). */
export const fmt = (n: number) => n.toLocaleString("en-IN");

/** "1,000 bottles", "1 BIB". */
export function itemNoun(item: PickerItem, n: number): string {
  return `${fmt(n)} ${NOUN[item][n === 1 ? 0 : 1]}`;
}

/** Order the items are listed in (the order kit_corp_order_create makes the tasks). */
export const CORP_ITEM_ORDER: PickerItem[] = ["tshirt", "bib", "bottle", "bag", "napkin", "clip"];

/* ------------------------------------------------------------------ the picker's task */

/** kit_boxes.status of an order box (choice F). handed_over comes in Part 3. */
export type CorpBoxStatus = "open" | "closed" | "ready" | "staged" | "handed_over";

/** A stock box to take from (kit_corp_sources). */
export interface CorpSource {
  code: string;
  qtyLeft: number;
  location: string;
}

/** Where to take one size from (one group for an item with no sizes). */
export interface CorpSizeSources {
  size: string | null;
  due: number;
  left: number;
  /** Whole stock boxes that fit into what is left, largest first. */
  whole: CorpSource[];
  /** The one box that covers the rest best. */
  part: CorpSource | null;
}

/** A run of the order's BIBs not packed yet, inside one folder. location null = the folder isn't put away. */
export interface CorpBibRun {
  from: number;
  to: number;
  count: number;
  folder: string;
  location: string | null;
}

export type CorpLineHow = "whole" | "scan" | "typed" | "weighed" | "bib";

export interface CorpLine {
  id: number;
  item: PickerItem;
  size: string | null;
  qty: number;
  how: CorpLineHow;
  grams: number | null;
  bibFrom: number | null;
  bibTo: number | null;
  folder: string | null;
  /** The stock box it came from (null for BIBs). */
  stock: string | null;
}

export interface CorpBox {
  code: string;
  no: number;
  status: CorpBoxStatus;
  /** The zone it was dropped in. */
  zone: string | null;
}

/** The task's unfinished box (open, closed or ready), with its contents. */
export interface CorpOpenBox extends CorpBox {
  labelChecked: boolean;
  /** The stock box being counted from. */
  source: { code: string; size: string | null; qtyLeft: number } | null;
  lines: CorpLine[];
  /** The current manifest's code once closed. */
  manifest: string | null;
}

export interface CorpDue {
  /** null for items with no sizes. */
  size: string | null;
  due: number;
  packed: number;
  left: number;
}

export interface CorpTaskView {
  id: string;
  status: "queued" | "offered" | "accepted" | "done" | "cancelled";
  item: PickerItem;
  orderCode: string;
  company: string;
  /** A row per size for T-shirts, one row otherwise. */
  due: CorpDue[];
  total: { due: number; packed: number; left: number };
  sources: { sizes: CorpSizeSources[]; bib: CorpBibRun[] };
  open: CorpOpenBox | null;
  boxes: CorpBox[];
  /** The order's zone in use (choice K); null = none taken yet. */
  zone: string | null;
  /** Set for an item weighed on the scale (kit_inv_items). */
  weigh: { unitG: number; tolerancePct: number } | null;
}

/** The step the packing screen shows, from the task's state alone (so a reload resumes at the right step). */
export type CorpStep = "new-box" | "label" | "choose" | "count" | "bib" | "check" | "packed" | "done";

export function corpStep(t: CorpTaskView): CorpStep {
  const box = t.open;
  if (!box) return t.total.left > 0 ? "new-box" : "done";
  if (box.status === "closed") return "check";
  if (box.status === "ready") return "packed";
  if (!box.labelChecked) return "label";
  if (t.item === "bib") return "bib";
  if (box.lines.some((l) => l.how === "whole")) return "count"; // only Close is left
  return box.source || box.lines.length > 0 ? "count" : "choose";
}

/* ------------------------------------------------------------------ the Kit page */

export interface CorpOrderLine {
  item: PickerItem;
  size: string | null;
  due: number;
  packed: number;
  /** In boxes dropped in a zone. */
  dropped: number;
}

export interface CorpOrderTask {
  item: PickerItem;
  status: CorpTaskView["status"];
  /** "Offered to Ravi", "Packing: Ravi", "Waiting: no active picker has Bottle", "Done". */
  state: string;
  /** true = waiting with no picker able to take it (choice Q). */
  stuck: boolean;
}

export interface CorpOrder {
  id: string;
  code: string;
  company: string;
  status: "picking" | "ready" | "fulfilled" | "cancelled";
  createdAt: string;
  readyAt: string | null;
  /** Zones its boxes are in or it holds, oldest first. */
  zones: string[];
  boxes: { total: number; dropped: number };
  lines: CorpOrderLine[];
  tasks: CorpOrderTask[];
  /** Paid runners of the company who are not in the order (registered or paid later, or made expo). */
  late: number;
}

/** kit_corp_order_preview. */
export interface CorpPreview {
  ok: boolean;
  message?: string;
  company?: string;
  runners?: number;
  leftOut?: number;
  noBib?: number;
  noSize?: number;
  bibs?: number;
  bibRuns?: { from: number; to: number; count: number }[];
  tshirts?: Record<string, number>;
  pack?: number;
  tasks?: number;
  canCreate?: boolean;
}
