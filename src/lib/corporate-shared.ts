/*
 * Corporate packing (0047): what the screens and the server share. No server-only import here: the picker's packing
 * screen and the Corporate page import it. The server loaders are in ./corporate.ts.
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

/**
 * A corporate order's items (0049): the picker items plus the child runners' SUPERHERO BIB. A corporate task's kind,
 * need, box line and short are one of them. superhero is not a picker specialty (choice I): PICKER_FOR names the
 * specialty that serves it.
 */
export const CORP_ITEMS = [...PICKER_ITEMS, "superhero"] as const;
export type CorpItem = (typeof CORP_ITEMS)[number];

export const isCorpItem = (x: string): x is CorpItem => (CORP_ITEMS as readonly string[]).includes(x);

/** The words on the item pills: PICKER_ITEM_LABEL plus the SUPERHERO BIB. */
export const CORP_ITEM_LABEL: Record<CorpItem, string> = { ...PICKER_ITEM_LABEL, superhero: "SUPERHERO BIB" };

/** The picker specialty a corporate task is offered by (kit_dispatch, 0049): a SUPERHERO BIB task goes to BIB pickers. */
export const PICKER_FOR: Record<CorpItem, PickerItem> = {
  bib: "bib",
  tshirt: "tshirt",
  bag: "bag",
  bottle: "bottle",
  napkin: "napkin",
  clip: "clip",
  superhero: "bib",
};

/** Same names as kit_inv_item_name (0046, 0049), so the screens read like the SQL messages. */
export const CORP_ITEM_NAME: Record<CorpItem, string> = {
  tshirt: "T-shirt",
  bib: "BIB",
  bag: "Bag",
  bottle: "Bottle",
  napkin: "Napkin",
  clip: "Bib clip set",
  superhero: "SUPERHERO BIB",
};

const NOUN: Record<CorpItem, [string, string]> = {
  bib: ["BIB", "BIBs"],
  tshirt: ["T-shirt", "T-shirts"],
  bag: ["bag", "bags"],
  bottle: ["bottle", "bottles"],
  napkin: ["napkin", "napkins"],
  clip: ["bib clip set", "bib clip sets"],
  superhero: ["SUPERHERO BIB", "SUPERHERO BIBs"],
};

/** "1,000" (the SQL's kit_n). */
export const fmt = (n: number) => n.toLocaleString("en-IN");

/** "1,000 bottles", "1 BIB", "3 SUPERHERO BIBs". */
export function itemNoun(item: CorpItem, n: number): string {
  return `${fmt(n)} ${NOUN[item][n === 1 ? 0 : 1]}`;
}

/** "bags", "T-shirts": "Add your bags to box 1". */
export const itemPlural = (item: CorpItem) => NOUN[item][1];

/** Order the items are listed in (the order kit_corp_order_create makes the tasks; 0049 choice H). */
export const CORP_ITEM_ORDER: CorpItem[] = ["tshirt", "bib", "superhero", "bottle", "bag", "napkin", "clip"];

/** "T-shirt M", "Bottle", "SUPERHERO BIB" (the handover desk's words). */
export const corpItemText = (item: CorpItem, size: string | null) => `${CORP_ITEM_LABEL[item]}${size ? ` ${size}` : ""}`;

/* ------------------------------------------------------------------ the picker's task */

/** kit_boxes.status of an order box (choice F); handed_over once a part goes out (0048). */
export type CorpBoxStatus = "open" | "closed" | "ready" | "staged" | "handed_over";

/** A stock box to take from (kit_corp_sources). */
export interface CorpSource {
  code: string;
  qtyLeft: number;
  location: string;
  /** 0050 (choice H), on the part only: true = a box already opened, false = an unopened one. */
  open?: boolean;
  /** 0075, T-shirts: the sponsor printed on the shirts in it; null = not mapped yet (the picker reads the print). */
  sponsor?: string | null;
}

/** Where to take one size from (one group for an item with no sizes). */
export interface CorpSizeSources {
  size: string | null;
  due: number;
  left: number;
  /** Whole stock boxes that fit into what is left, newest put away first (0050, choice H: last in, first out). */
  whole: CorpSource[];
  /** The box to count the rest from: one already open first, else the newest unopened one. */
  part: CorpSource | null;
}

/** A run of the order's BIBs not packed yet, inside one folder. location null = the folder isn't put away. */
export interface CorpBibRun {
  from: number;
  to: number;
  count: number;
  /** The BIB file (FA-12), its BIB box (0063) and where that box is. */
  folder: string;
  box?: string | null;
  location: string | null;
}

/** 0065 (choice N): a SUPERHERO file with BIBs left by its typed count, its BIB box and where that box is. */
export interface CorpHeroFile {
  code: string;
  left: number;
  box: string | null;
  location: string | null;
}

/** "file" (0065): one SUPERHERO BIB taken from a SUPERHERO file. */
export type CorpLineHow = "whole" | "scan" | "typed" | "weighed" | "bib" | "file";

export interface CorpLine {
  id: number;
  item: CorpItem;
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
  /** The stock box being counted from; sponsor (0075): printed on its shirts, null = not mapped yet. */
  source: { code: string; size: string | null; qtyLeft: number; sponsor: string | null } | null;
  lines: CorpLine[];
  /** The current manifest's code once closed. */
  manifest: string | null;
}

/**
 * 0072: a box of the same order this task can add its item to (kit_corp_box_take): one another task is filling, a
 * closed or packed one, or one waiting in a zone. Not handed over, not a whole stock box, not this task's unfinished one.
 */
export interface CorpShareBox extends CorpBox {
  /** "24 × Bag, 11 × T-shirt M"; empty when nothing is in it yet. */
  contents: string;
  /** The item of the task the box is with now; null = left open for the next item (kit_corp_box_leave). */
  withItem: CorpItem | null;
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
  item: CorpItem;
  orderCode: string;
  company: string;
  /** 0075, T-shirt task: the order takes shirts printed with this sponsor only; null = any shirts. */
  sponsor: string | null;
  /** A row per size for T-shirts, one row otherwise. */
  due: CorpDue[];
  total: { due: number; packed: number; left: number };
  sources: { sizes: CorpSizeSources[]; bib: CorpBibRun[]; files: CorpHeroFile[] };
  open: CorpOpenBox | null;
  boxes: CorpBox[];
  /** 0072: the order's other boxes this task can add its item to: those left open first, then by box number. */
  shareable: CorpShareBox[];
  /** 0072: the order's other tasks not done yet. 0 = this is the last item: a box can't be left open. */
  othersOpen: number;
  /** 0073: the zones the order's boxes wait in (none yet: []). A packed box goes there when there is room, else in any
   *  free zone: the drop takes it. */
  zones: string[];
  /** Set for an item weighed on the scale (kit_inv_items). */
  weigh: { unitG: number; tolerancePct: number } | null;
  /** 0048 (choice N): a short's top-up went into this task. */
  topup: boolean;
}

/** The step the packing screen shows, from the task's state alone (so a reload resumes at the right step). */
export type CorpStep = "new-box" | "label" | "choose" | "count" | "bib" | "hero" | "check" | "packed" | "done";

export function corpStep(t: CorpTaskView): CorpStep {
  const box = t.open;
  if (!box) return t.total.left > 0 ? "new-box" : "done";
  if (box.status === "closed") return "check";
  if (box.status === "ready") return "packed";
  if (!box.labelChecked) return "label";
  if (t.item === "bib") return "bib";
  // 0065: SUPERHERO BIBs come from SUPERHERO files, one scan per child (no stock boxes).
  if (t.item === "superhero") return "hero";
  if (box.lines.some((l) => l.how === "whole")) return "count"; // only Close is left
  return box.source || box.lines.length > 0 ? "count" : "choose";
}

/* ------------------------------------------------------------------ the Corporate page */

export interface CorpOrderLine {
  item: CorpItem;
  size: string | null;
  due: number;
  packed: number;
  /** In boxes dropped in a zone. */
  dropped: number;
  /** 17 Dec: BIBs (or SUPERHERO BIBs) handed over outside the app: the task is done and none was packed. */
  separately?: boolean;
}

export interface CorpOrderTask {
  id: string;
  item: CorpItem;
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
  /** 0051 (choice L): SUPERHERO BIBs due (kit_corp_due) and packed (kit_corp_packed); the support desk sets due. */
  heroes: { due: number; packed: number };
  /** Zones its boxes are in or it holds, oldest first. */
  zones: string[];
  /** dropped counts boxes in a zone or handed over; handedOver (0048) those handed over only. */
  boxes: { total: number; dropped: number; handedOver: number };
  /** The handover summary PDF's link, once a box is handed over; else null. */
  summaryUrl: string | null;
  lines: CorpOrderLine[];
  tasks: CorpOrderTask[];
  /** Paid runners of the company who are not in the order (registered or paid later, or made expo). */
  late: number;
  /** Runners in the order (kit_order_runners): "320 runners", and "runners collected" once it is fulfilled. */
  runners: number;
  /** 0048: every short of the order, oldest first. */
  shorts: CorpShort[];
  /** 0050 (choice I): its place among the open orders marked Pack first (1 = offered first); null = not marked. */
  packFirst: number | null;
}

/* ------------------------------------------------------------------ the handover (0048) */

/** The items a short can be for (0048 choice I: no BIB; 0049 choice L: the SUPERHERO BIB). */
export const SHORT_ITEMS = ["tshirt", "superhero", "bag", "bottle", "napkin", "clip"] as const satisfies readonly CorpItem[];
export type ShortItem = (typeof SHORT_ITEMS)[number];

/** A short the rep counted (kit_order_shorts). */
export interface CorpShort {
  id: string;
  item: ShortItem;
  size: string | null;
  qty: number;
  note: string | null;
  /** desk = the handover desk; admin = the Corporate page (choice L). */
  source: "desk" | "admin";
  status: "open" | "topped_up" | "closed";
  reportedAt: string;
  reportedBy: string | null;
  closedReason: string | null;
  /** The top-up's task, once topped up, and its state: still packing or done. */
  taskId: string | null;
  taskStatus: CorpTaskView["status"] | null;
}

/** Where a short was reported, in the screens' words (the stored source stays desk / admin). */
export const SHORT_SOURCE: Record<CorpShort["source"], string> = { desk: "Handover desk", admin: "Corporate page" };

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
  item: CorpItem;
  size: string | null;
  qty: number;
  bibFrom: number | null;
  bibTo: number | null;
}

/** "BIB 61001–61320 (320)", "BIB 61001", "110 × T-shirt M": one line of a box, on the desk and the Corporate page. */
export function boxLineText(l: HandoverLine): string {
  if (l.item === "bib" && l.bibFrom !== null) {
    return l.bibTo !== null && l.bibTo !== l.bibFrom ? `BIB ${l.bibFrom}–${l.bibTo} (${fmt(l.qty)})` : `BIB ${l.bibFrom}`;
  }
  return `${fmt(l.qty)} × ${corpItemText(l.item, l.size)}`;
}

/** One order opened at the desk (choice E). No runner details. */
export interface HandoverOrderView {
  row: HandoverOrderRow;
  /** The company's authorised receivers (0042): never the full mobile at the desk. */
  receivers: { id: string; name: string; mobileLast4: string }[];
  /** The boxes of this part: every box waiting in a zone. */
  part: {
    code: string;
    no: number;
    zone: string | null;
    lines: HandoverLine[];
    /** 18 Dec: the box's newest manifest (MF-…): scanning it counts as scanning the box. */
    manifest?: string | null;
    /** Its older manifests (the box was reopened or corrected): refused, naming the newest. */
    oldManifests?: string[];
  }[];
  /** A row per item, and per size for T-shirts. toCome = due − handed over before − in this part, never below 0. */
  totals: { item: CorpItem; size: string | null; due: number; handedBefore: number; inPart: number; toCome: number; separately?: boolean }[];
  /** Items of tasks not done yet, in item order. */
  itemsToCome: CorpItem[];
  shorts: CorpShort[];
  /** Parts handed over before, oldest first. at is IST. */
  parts: { receiverName: string; at: string; boxes: number; verifiedBy: "otp" | "override" | null }[];
  /** The handover summary PDF's link (no sign-in; the QR the receiver scans), once a box is handed over; else null. */
  summaryUrl: string | null;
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
  /** 0049 (choice H): children with BIB ticked, one SUPERHERO BIB each. Missing before 0049. */
  superhero?: number;
  pack?: number;
  tasks?: number;
  canCreate?: boolean;
}
