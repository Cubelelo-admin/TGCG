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

/** kit_boxes.status of an order box (choice F); handed_over once a part goes out (0048). */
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
  /** 0048 (choice N): a short's top-up went into this task. */
  topup: boolean;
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
  id: string;
  item: PickerItem;
  /** 0048 (choice N): a short's top-up went into this task. An item can then have a done task and a top-up task. */
  topup: boolean;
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
  /** dropped counts boxes in a zone or handed over; handedOver (0048) those handed over only. */
  boxes: { total: number; dropped: number; handedOver: number };
  lines: CorpOrderLine[];
  tasks: CorpOrderTask[];
  /** Paid runners of the company who are not in the order (registered or paid later, or made expo). */
  late: number;
  /** 0048: every short of the order, oldest first. */
  shorts: CorpShort[];
}

/* ------------------------------------------------------------------ the handover (0048) */

/** The items a short can be for (choice I: no BIB). */
export const SHORT_ITEMS = ["tshirt", "bag", "bottle", "napkin", "clip"] as const satisfies readonly PickerItem[];
export type ShortItem = (typeof SHORT_ITEMS)[number];

/** A short the rep counted (kit_order_shorts). */
export interface CorpShort {
  id: string;
  item: ShortItem;
  size: string | null;
  qty: number;
  note: string | null;
  /** desk = the handover desk; admin = the Kit page (choice L). */
  source: "desk" | "admin";
  status: "open" | "topped_up" | "closed";
  reportedAt: string;
  reportedBy: string | null;
  closedReason: string | null;
  /** The top-up's task, once topped up, and its state: still packing or done. */
  taskId: string | null;
  taskStatus: CorpTaskView["status"] | null;
}

/** One order on the handover desk's list (choice D). */
export interface HandoverOrderRow {
  id: string;
  code: string;
  company: string;
  status: "picking" | "ready" | "fulfilled";
  readyAt: string | null;
  /** Zones its boxes wait in now. */
  zones: string[];
  /** Tasks done of tasks (cancelled ones left out): "4 of 6 items ready". */
  tasks: { done: number; total: number };
  boxes: { total: number; staged: number; handedOver: number };
  openShorts: number;
}

/** A line of a box as the desk shows it: a quantity of an item and size, or a BIB run. */
export interface HandoverLine {
  item: PickerItem;
  size: string | null;
  qty: number;
  bibFrom: number | null;
  bibTo: number | null;
}

/** One order opened at the desk (choice E). No runner details. */
export interface HandoverOrderView {
  row: HandoverOrderRow;
  /** The company's authorised receivers (0042): never the full mobile at the desk. */
  receivers: { id: string; name: string; mobileLast4: string }[];
  /** The boxes of this part: every box waiting in a zone. */
  part: { code: string; no: number; zone: string | null; lines: HandoverLine[] }[];
  /** A row per item, and per size for T-shirts. toCome = due − handed over before − in this part, never below 0. */
  totals: { item: PickerItem; size: string | null; due: number; handedBefore: number; inPart: number; toCome: number }[];
  /** Items of tasks not done yet, in item order. */
  itemsToCome: PickerItem[];
  shorts: CorpShort[];
  /** Parts handed over before, oldest first. at is IST. */
  parts: { receiverName: string; at: string; boxes: number; verifiedBy: "otp" | "override" | null }[];
}

/** Per company, for the Kit page's handover controls (admin only: the full mobile). */
export interface CorpHandoverInfo {
  receivers: { id: string; name: string; mobile: string }[];
  hasOrder: boolean;
  fulfilled: boolean;
  /** Order boxes not handed over yet. */
  openBoxes: number;
  totalBoxes: number;
  /** One per part, oldest first. */
  handovers: { id: string; receiverName: string; verifiedBy: "otp" | "override" | null; hasPhoto: boolean; boxCount: number }[];
}

/** Where a corporate runner's kit is, for the exceptions desk card (choice R). */
export interface CorpRunnerStatus {
  company: string;
  orderCode: string | null;
  state: "packing" | "ready" | "partly" | "handed" | "not_in_order" | "no_order";
  /** Zones the order's boxes wait in. */
  zones: string[];
  boxesOut: number;
  boxesTotal: number;
  /** The part that fulfilled the order (state handed), else the latest part. at is IST. */
  lastHandover: { id: string; receiverName: string; at: string; verifiedBy: "otp" | "override" | null; hasPhoto: boolean } | null;
  /** kit_reg_collected (choice H). */
  collected: boolean;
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
