import type { DeskLookup, DeskOrder, DeskRunner, PickerTask } from "@/lib/expo";
import { PRETEND } from "../practice-codes";

/*
 * The practice run's pretend runner, order and tasks, typed as the real screens' data: if those types change, tsc
 * fails here, so the practice can't drift from the real cards without anyone noticing. Sample data only: Asha K is
 * not a runner, and nothing here is ever sent.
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
