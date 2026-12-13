import type { BinAlert, DeskLookup, DeskOrder, DeskRunner, PickerTask, RefillRow, RestockBoard, StockBox } from "@/lib/expo";
import type { HandoverOrderRow, HandoverOrderView } from "@/lib/corporate-shared";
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
    },
  ],
  tasks: [
    { kind: "bib", status: "done" },
    { kind: "tshirt", status: "accepted" },
  ],
  bagsNeeded: 1,
  heroesNeeded: 0,
  heroCode: null,
  special: null,
};

/** Desk step 3: being picked. */
export const PICKING_ORDER = ORDER;

/** Desk steps 4-5: ready; the handover takes one bag from BAG-B. */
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

/** Picker steps 2-4: 2 T-shirts size M from bin TS-M for pigeonhole B4. */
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
        code: "TS-M",
        size: "M",
        count: SHIRTS,
        picked,
        opened: true,
        empty: false,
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

/** Picker step 5: BIB 10234 from bin BF-10201-10300 for B4. Its number shows once the bin is open, as on the day. */
export function bibTask(opened: boolean, picked: boolean): PickerTask {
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
        opened,
        empty: false,
        lines: [{ lineId: "practice-bib-1", size: null, bib: opened ? PRETEND.bib : null, picked }],
      },
    ],
    allPicked: picked,
    corp: null,
  };
}

/* ------------------------------------------------- Handover (Part 2 spec 2.3, choice N) */

/** As the real list shows an order with items still to come: in progress, 2 boxes in Z-03. */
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
};

/* ------------------------------------------------- Restock (Part 2 spec 2.4) */

/** Bin TS-M: 3 left, below the refill level. */
export const TEE_FLOOR: StockBox = { code: "TS-M", kind: "tshirt", size: "M", station: null, count: 3, threshold: 10, cap: 60 };

/** SB-000417, as refill-box-info answers it. */
export const TEE_BOX: BoxInfo = {
  code: PRETEND.teeBox,
  item: "tshirt",
  size: "M",
  qtyLeft: 40,
  status: "stock",
  retail: true,
  location: "Rack A",
};

export const REFILL_QTY = 20;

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
          sources: [{ code: PRETEND.teeBox, qty: TEE_BOX.qtyLeft, location: "Rack A", open: false, retail: true }],
        },
      ],
      recent: [],
      stock: [TEE_FLOOR],
      myLastRefill: null,
      recentRefills: [],
    };
  }
  const stock = [{ ...TEE_FLOOR, count: TEE_FLOOR.count + REFILL_QTY }];
  if (moment === "bib") return { open: [{ ...bib, sources: null }], recent: [], stock, myLastRefill: refill, recentRefills: [refill] };
  return { open: [], recent: [{ ...bib, resolvedAt: raisedAt }], stock, myLastRefill: refill, recentRefills: [refill] };
}
