/*
 * Practice codes (docs/v-practice-run-design.md section 3). They are printed on the practice sheet and scanned only
 * inside a practice run. Every one starts with PRACTICE-. A real scan field (ScanInput, the picker's TaskScreen)
 * refuses them on the phone and sends nothing. Inside a run, fromPractice() turns each one into the code the real card
 * checks against, so the cards keep their own checks.
 * No runtime imports (one type): the real stations, the run and the practice sheet page (server) all use this file.
 */

import type { SheetPage } from "@/lib/practice-shared";

/** What the practice codes stand for inside a run. scripts/data.ts builds the pretend runner, order and tasks from these. */
export const PRETEND = {
  /** Asha K's registration code: her runner pass. */
  pass: "TGCG-PR-ASHA",
  /** The pretend order's pigeonhole, at desk B. */
  hole: "B4",
  desk: "B",
  /** Desk B's bag box (bagBox("B")). */
  bagBox: "BAG-B",
  /** The QR every size M shirt carries in the run. */
  shirt: "SHIRT-M",
  /** The BIB bin of BIB 10234 (kit_bib_bin: BIBs 10201-10300). */
  bibBin: "BF-10201-10300",
  bib: "10234",
  /** Handover (Part 2): Acme Labs' order O-0612 waits in zone Z-03 in two boxes; Ravi reads out this WhatsApp code. */
  order: "O-0612",
  zone: "Z-03",
  box1: "KB-000901",
  box2: "KB-000902",
  handoverCode: "482913",
  /** Restock (Part 2): bin TS-M is low; it is refilled from this stock box on Rack A. */
  teeBox: "SB-000417",
  /** Inbound (Part 2): the first new box, Rack A's location, the Retail bottle box for kit build MK-0007. */
  newBox: "SB-000901",
  rack: "LOC-0007",
  bottleBox: "SB-000318",
} as const;

export type PracticeCode = {
  code: string;
  /** What it stands for inside a run. */
  stands: string;
  /** On the sheet: the kind, the name and one line of use. */
  kind: string;
  name: string;
  use: string;
  /** "Pretend scan: …" */
  pretendLabel: string;
  /** The code "Try a wrong code" scans when the card picks the Pretend scan (HandoverModal). */
  wrong: string;
  /** The practice sheet pages it is printed on (the sheet's ?role=). */
  sheet: readonly SheetPage[];
};

export const PRACTICE_CODES: readonly PracticeCode[] = [
  {
    code: "PRACTICE-PASS-ASHA",
    stands: PRETEND.pass,
    kind: "Runner pass",
    name: "Asha K · 10K",
    use: "Desk: scan first, and again last at handover.",
    pretendLabel: "Asha's runner pass",
    wrong: "PRACTICE-HOLE-B4",
    sheet: ["desk"],
  },
  {
    code: "PRACTICE-HOLE-B4",
    stands: PRETEND.hole,
    kind: "Pigeonhole",
    name: "B4",
    use: "Desk: opens the handover. Picker: the last scan of a task.",
    pretendLabel: "pigeonhole B4",
    wrong: "PRACTICE-PASS-ASHA",
    sheet: ["desk"],
  },
  {
    code: "PRACTICE-BAG-B",
    stands: PRETEND.bagBox,
    kind: "Bag box",
    name: "BAG-B",
    use: "Desk: one scan per bag handed over.",
    pretendLabel: "bag box BAG-B",
    wrong: "PRACTICE-TEE-M",
    sheet: ["desk"],
  },
  {
    code: "PRACTICE-TEE-M",
    stands: PRETEND.shirt,
    kind: "T-shirt",
    name: "Size M",
    use: "Picker: scan once for each shirt.",
    pretendLabel: "T-shirt M",
    wrong: "PRACTICE-HOLE-B4",
    sheet: ["desk"],
  },
  {
    code: "PRACTICE-SB-TEE",
    stands: PRETEND.teeBox,
    kind: "Stock box",
    name: "SB-000417 · T-shirt M",
    use: "Restock: scan it, type how many, Refill.",
    pretendLabel: "stock box SB-000417",
    wrong: "TS-M",
    sheet: ["restock"],
  },
  {
    code: "PRACTICE-BIN-BIB",
    stands: PRETEND.bibBin,
    kind: "BIB bin",
    name: "BF-10201-10300",
    use: "Picker: opens the BIB bin. Restock: closes its alert.",
    pretendLabel: "BIB bin BF-10201-10300",
    wrong: "PRACTICE-BIB-10234",
    sheet: ["desk", "restock"],
  },
  {
    code: "PRACTICE-BIB-10234",
    stands: PRETEND.bib,
    kind: "BIB",
    name: "10234",
    use: "Picker: scan the BIB itself.",
    pretendLabel: "BIB 10234",
    wrong: "PRACTICE-TEE-M",
    sheet: ["desk"],
  },
  {
    code: "PRACTICE-KB-1",
    stands: PRETEND.box1,
    kind: "Order box",
    name: "Acme Labs · box 1",
    use: "Handover: scan it out of zone Z-03.",
    pretendLabel: "Acme box 1",
    wrong: "KB-000777",
    sheet: ["handover"],
  },
  {
    code: "PRACTICE-KB-2",
    stands: PRETEND.box2,
    kind: "Order box",
    name: "Acme Labs · box 2",
    use: "Handover: scan it out too.",
    pretendLabel: "Acme box 2",
    wrong: "KB-000777",
    sheet: ["handover"],
  },
  {
    code: "PRACTICE-SB-NEW",
    stands: PRETEND.newBox,
    kind: "Stock box",
    name: "SB-000901 · T-shirt M",
    use: "Inbound: the new box, to put away.",
    pretendLabel: "new box SB-000901",
    wrong: "PRACTICE-LOC-A",
    sheet: ["inbound"],
  },
  {
    code: "PRACTICE-LOC-A",
    stands: PRETEND.rack,
    kind: "Location",
    name: "Rack A",
    use: "Inbound: scan it after the box.",
    pretendLabel: "Rack A",
    wrong: "LOC-9999",
    sheet: ["inbound"],
  },
  {
    code: "PRACTICE-SB-BOTTLE",
    stands: PRETEND.bottleBox,
    kind: "Stock box",
    name: "SB-000318 · Bottle",
    use: "Inbound: the Retail box for the kit build.",
    pretendLabel: "Retail box SB-000318",
    wrong: "SB-000903",
    sheet: ["inbound"],
  },
];

const BY_CODE = new Map(PRACTICE_CODES.map((c) => [c.code, c]));
const BY_STANDS = new Map(PRACTICE_CODES.map((c) => [c.stands, c]));

/** The codes printed on one page of the practice sheet, in sheet order. */
export const codesFor = (page: SheetPage) => PRACTICE_CODES.filter((c) => c.sheet.includes(page));

/** A code from the practice sheet (any PRACTICE- code, known or not). No real code starts with PRACTICE-. */
export const isPracticeCode = (code: string) => /^PRACTICE-/i.test(code.trim());

/** Inside a run: the code the real card checks. An unknown PRACTICE- code comes back upper-cased (the script coaches). */
export function fromPractice(code: string): string {
  const up = code.trim().toUpperCase();
  return BY_CODE.get(up)?.stands ?? up;
}

/** The dashed "Pretend scan" button: what it says, the code it scans, and the code "Try a wrong code" scans. */
export type Pretend = { label: string; code: string; wrongCode?: string };

/** The Pretend scan for a real code a card expects (HandoverModal). null when no practice code stands for it. */
export function pretendFor(real: string): Pretend | null {
  const c = BY_STANDS.get(real.trim().toUpperCase());
  return c ? { label: c.pretendLabel, code: c.code, wrongCode: c.wrong } : null;
}

/** What a real screen says to a practice code (spec 3.2), split by alertFrom into a title and a line. */
export const PRACTICE_REFUSED = "That's a practice code: open Practice run from the menu.";
