import type { BinAlert, DeskLookup, DeskOrder, DeskRunner, PickerTask, RefillRow, RestockBoard, StockBox } from "@/lib/expo";
import type { HandoverOrderRow, HandoverOrderView } from "@/lib/corporate-shared";
import type { InvItemSetup, StockBoxDetail } from "@/lib/inventory";
import type { InboundAnswer, KitBuild, RetailBoard, RetailRow } from "@/lib/inventory-shared";
import type { BoxInfo } from "../../../admin/(protected)/kit/restock/RestockView";
import { PRETEND } from "../practice-codes";

/*
 * The practice run's pretend runner, order and tasks, typed as the real screens' data: if those types change, tsc
 * fails here, so the practice can't drift from the real cards without anyone noticing. Sample data only: Asha K is
 * not a runner; Acme Labs, Ravi S and Meena P are made up too, and nothing here is ever sent.
 */

export const ASHA: DeskRunner = {
  registrationId: "practice-asha",
  name: "Asha K",
  registrationCode: PRETEND.pass,
  bib: PRETEND.bib,
  category: "10K",
  tshirt: "M",
  blocker: null,
  deskRemark: null,
  deskRemarkOpen: false,
  savedKit: false,
  hasSpecialRemark: false,
  defaultItems: { bib: 1, tshirt: { M: 1 }, bags: 1, superhero: 0 },
};

/** Desk step 1: what scanning her pass finds. */
export const LOOKUP: DeskLookup = { scanned: ASHA, group: [], bookingCode: null };

const ORDER: DeskOrder = {
  id: "practice-order",
  code: "K-0417",
  station: PRETEND.desk,
  status: "picking",
  crate: PRETEND.hole,
  createdAt: "2026-12-15T04:30:00.000Z",
  readyAt: null,
  fulfilledAt: null,
  runners: [
    {
      name: ASHA.name,
      bib: ASHA.bib,
      tshirt: "M",
      category: ASHA.category,
      registrationCode: PRETEND.pass,
      bookingCode: null,
      pocName: null,
    },
  ],
  tasks: [
    { kind: "bib", status: "done" },
    { kind: "tshirt", status: "accepted" },
  ],
  bagsNeeded: 1,
  bibMissing: [],
  special: null,
};

/** Desk step 3: being picked. */
export const PICKING_ORDER = ORDER;

/** Desk steps 4-5: ready; the handover gives one kit, counted by hand. */
export const READY_ORDER: DeskOrder = {
  ...ORDER,
  status: "ready",
  readyAt: ORDER.createdAt,
  tasks: [
    { kind: "bib", status: "done" },
    { kind: "tshirt", status: "done" },
  ],
};

export const SHIRTS = 2;

/** Picker steps 2-4: 2 T-shirts size M from bin T-M for pigeonhole B-4. */
export function teeTask(status: PickerTask["status"], picked: number): PickerTask {
  return {
    id: "practice-tee",
    kind: "tshirt",
    status,
    offeredAt: null,
    offerExpiresAt: null,
    orderCode: ORDER.code,
    orderKind: "expo",
    crate: PRETEND.hole,
    bins: [
      {
        code: "T-M",
        size: "M",
        count: SHIRTS,
        picked,
        opened: true,
        empty: false,
        path: null,
        lines: Array.from({ length: SHIRTS }, (_, i) => ({
          lineId: `practice-tee-${i + 1}`,
          size: "M",
          bib: null,
          picked: i < picked,
        })),
      },
    ],
    allPicked: picked >= SHIRTS,
    corp: null,
  };
}

/** Picker step 5: BIB 10234 from file FC-3 for B-4. Its number shows once the bin is open, as on the day. */
export function bibTask(picked: boolean): PickerTask {
  return {
    id: "practice-bib",
    kind: "bib",
    status: "accepted",
    offeredAt: null,
    offerExpiresAt: null,
    orderCode: ORDER.code,
    orderKind: "expo",
    crate: PRETEND.hole,
    bins: [
      {
        code: PRETEND.bibBin,
        size: null,
        count: 1,
        picked: picked ? 1 : 0,
        opened: picked,
        empty: false,
        path: { location: "BIB", box: "BIB-2" },
        lines: [{ lineId: "practice-bib-1", size: null, bib: PRETEND.bib, picked }],
      },
    ],
    allPicked: picked,
    corp: null,
  };
}

/* ------------------------------------------------- Handover (Part 2 spec 2.3, choice N) */

/** As the real list shows an order with items still to come: in progress, 2 boxes in ZA-3. */
export const ACME: HandoverOrderRow = {
  id: "practice-acme",
  code: PRETEND.order,
  company: "Acme Labs",
  status: "picking",
  readyAt: null,
  zones: [PRETEND.zone],
  tasks: { done: 2, total: 3 },
  boxes: { total: 2, staged: 2, handedOver: 0 },
  openShorts: 0,
};

/** Another company, not here yet. */
export const NORTHWIND: HandoverOrderRow = {
  id: "practice-northwind",
  code: "O-0598",
  company: "Northwind Foods",
  status: "picking",
  readyAt: null,
  zones: [],
  tasks: { done: 3, total: 7 },
  boxes: { total: 0, staged: 0, handedOver: 0 },
  openShorts: 0,
};

export const RAVI = { id: "practice-ravi", name: "Ravi S", mobileLast4: "4821" };
export const MEENA = { id: "practice-meena", name: "Meena P", mobileLast4: "1190" };

/** Acme opened at the desk: BIB 60 and Bag 60 in this part, 20 T-shirt XL still to come. */
export const ACME_ORDER: HandoverOrderView = {
  row: ACME,
  receivers: [RAVI, MEENA],
  part: [
    { code: PRETEND.box1, no: 1, zone: PRETEND.zone, lines: [{ item: "bib", size: null, qty: 60, bibFrom: 61001, bibTo: 61060 }] },
    { code: PRETEND.box2, no: 2, zone: PRETEND.zone, lines: [{ item: "bag", size: null, qty: 60, bibFrom: null, bibTo: null }] },
  ],
  totals: [
    { item: "bib", size: null, due: 60, handedBefore: 0, inPart: 60, toCome: 0 },
    { item: "bag", size: null, due: 60, handedBefore: 0, inPart: 60, toCome: 0 },
    { item: "tshirt", size: "XL", due: 20, handedBefore: 0, inPart: 0, toCome: 20 },
  ],
  itemsToCome: ["tshirt"],
  shorts: [],
  parts: [],
  summaryUrl: null,
};

/* ------------------------------------------------- Restock (Part 2 spec 2.4) */

/** Bin T-M: 3 left, below the refill level. */
export const TEE_FLOOR: StockBox = { code: "T-M", kind: "tshirt", size: "M", station: null, count: 3, threshold: 10, cap: 60 };

/** T-M-4, as refill-box-info answers it. */
export const TEE_BOX: BoxInfo = {
  code: PRETEND.teeBox,
  item: "tshirt",
  size: "M",
  qtyLeft: 40,
  status: "stock",
  retail: true,
  location: "TSHIRT-M",
};

/** What the task says to take: T-M needs 57 to be full, T-M-4 holds 40 (0066). */
export const REFILL_QTY = 40;

/** The restock board at each moment of the run. raisedAt: 5 s before the step began, so the timer reads 0:05. */
export function restockBoard(moment: "tee" | "bib" | "done", raisedAt: string): RestockBoard {
  const refill: RefillRow = { id: "practice-refill", floor: TEE_FLOOR.code, box: PRETEND.teeBox, qty: REFILL_QTY, at: raisedAt, undone: false };
  const bib: BinAlert = { id: "practice-bib-alert", bin: PRETEND.bibBin, raisedAt, reports: 1, resolvedAt: null, system: false };
  if (moment === "tee") {
    return {
      open: [
        {
          id: "practice-tee-alert",
          bin: TEE_FLOOR.code,
          raisedAt,
          reports: 1,
          resolvedAt: null,
          system: true,
          sources: [{ code: PRETEND.teeBox, qty: TEE_BOX.qtyLeft, location: "TSHIRT-M", open: false, retail: true }],
          taken: false,
        },
      ],
      mine: "practice-tee-alert",
      recent: [],
      stock: [TEE_FLOOR],
      myLastRefill: null,
      recentRefills: [],
    };
  }
  const stock = [{ ...TEE_FLOOR, count: TEE_FLOOR.count + REFILL_QTY }];
  if (moment === "bib") {
    return { open: [{ ...bib, sources: null, taken: false }], mine: bib.id, recent: [], stock, myLastRefill: refill, recentRefills: [refill] };
  }
  return { open: [], mine: null, recent: [{ ...bib, resolvedAt: raisedAt }], stock, myLastRefill: refill, recentRefills: [refill] };
}

/* ------------------------------------------------- Inbound (Part 2 spec 2.5) */

const setup = (item: InvItemSetup["item"], name: string, lotSizes: number[]): InvItemSetup => ({
  item,
  name,
  lotSizes,
  weigh: false,
  unitG: null,
  tolerancePct: 2,
  code: null,
});

export const INBOUND_ITEMS: InvItemSetup[] = [
  setup("tshirt", "T-shirt", [50, 100]),
  setup("superhero", "SUPERHERO BIB", [100]),
  setup("bag", "Bag", [100]),
  setup("bottle", "Bottle", [100, 200]),
  setup("napkin", "Napkin", [100]),
  setup("clip", "Bib clip set", [100]),
  setup("kit", "Kit", [10, 20]),
];

const retailRowOf = (r: Pick<RetailRow, "item" | "size" | "need" | "have">): RetailRow => ({
  runners: r.need,
  retailBoxes: 0,
  retailLeft: r.have,
  corporateBoxes: 0,
  corporateLeft: 0,
  waitingBoxes: 0,
  ...r,
});

/** Retail T-shirt M: 100 of 180, so of 3 new boxes of 50, two go to Retail and one to Corporate. */
export const INBOUND_RETAIL: RetailBoard = {
  sparePct: 5,
  noSize: 0,
  rows: [
    retailRowOf({ item: "tshirt", size: "M", need: 180, have: 100 }),
    retailRowOf({ item: "bottle", size: null, need: 400, have: 200 }),
    retailRowOf({ item: "kit", size: null, need: 400, have: 120 }),
  ],
  openBuilds: [],
};

/** Step 1's make: kit_inbound_list's answer, its labels "sent" to P1 (nothing is sent). */
export const MADE_ANSWER: InboundAnswer & { print: { ok: boolean; jobs: { id: string; ref: string }[] } } = {
  ok: true,
  message: "3 boxes of 50 × T-shirt M made · 2 Retail, 1 Corporate",
  retail: 2,
  corporate: 1,
  codes: [
    { code: PRETEND.newBox, retail: true },
    { code: "T-M-2", retail: true },
    { code: "T-M-3", retail: false },
  ],
  print: { ok: true, jobs: [] },
};

/** Step 4: stock-lookup's answer for the new box. */
export const NEW_BOX: StockBoxDetail = {
  code: PRETEND.newBox,
  item: "tshirt",
  size: "M",
  qtyIn: 50,
  qtyLeft: 50,
  status: "stock",
  retail: true,
  supplierRef: null,
  buildCode: null,
  opened: false,
  location: null,
  locationCode: null,
};

export const KIT_QTY = 40;
/** MK-0007: bags, napkins and bib clip sets in; 40 bottles to go. */
export const BUILD: KitBuild = {
  id: "practice-build",
  code: "MK-0007",
  qty: KIT_QTY,
  counts: { bag: KIT_QTY, bottle: 0, napkin: KIT_QTY, clip: KIT_QTY },
  source: null,
  lines: [
    { stock: "BC-2", item: "clip", qty: KIT_QTY },
    { stock: "NK-2", item: "napkin", qty: KIT_QTY },
    { stock: "BG-2", item: "bag", qty: KIT_QTY },
  ],
};
/** Step 9: 4 kit boxes of 10. */
export const KIT_BOXES = ["KIT-1", "KIT-2", "KIT-3", "KIT-4"];

/** Kits practice (0064): stock-lookup's answer for the first kit box made. */
export const KIT_BOX: StockBoxDetail = {
  code: PRETEND.kitBox,
  item: "kit",
  size: null,
  qtyIn: 10,
  qtyLeft: 10,
  status: "stock",
  retail: true,
  supplierRef: null,
  buildCode: BUILD.code,
  opened: false,
  location: null,
  locationCode: null,
};
