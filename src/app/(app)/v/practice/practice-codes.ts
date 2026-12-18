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
  hole: "B-4",
  desk: "B",
  /** The desks' common kit QR (DESK_KIT, 0079; desk B's kit stack B-0 before). */
  kitQr: "DESK-KIT",
  /** The QR every size M shirt carries in the run. */
  shirt: "SHIRT-M",
  /** The BIB file of BIB 10234 (pretend: since 0065 a file holds what its fill says). */
  bibBin: "FC-3",
  bib: "10234",
  /** Handover (Part 2): Acme Labs' order O-0612 waits in zone ZA-3 in two boxes; Ravi reads out this WhatsApp code. */
  order: "O-0612",
  zone: "ZA-3",
  box1: "CB-901",
  box2: "CB-902",
  handoverCode: "482913",
  /** Restock (Part 2): bin T-M is low; it is refilled from this stock box at TSHIRT-M. */
  teeBox: "T-M-4",
  /** Inbound (Part 2): the first new box and its location, TSHIRT-M (0069). */
  newBox: "T-M-1",
  rack: "TSHIRT-M",
  /** Inbound (0065): Fill a file: file FA-1 gets BIBs 42001 to 42100, then goes into BIB box BIB-1. */
  file: "FA-1",
  fileFirst: "42001",
  fileLast: "42100",
  bibBox: "BIB-1",
  /** Kits (0064): the Retail bottle box for kit build MK-0007, the first kit box it makes and the KIT location. */
  bottleBox: "WB-3",
  kitBox: "KIT-1",
  kitRack: "KIT",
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
    name: "B-4",
    use: "Desk: opens the handover. Picker: the last scan of a task.",
    pretendLabel: "pigeonhole B-4",
    wrong: "PRACTICE-PASS-ASHA",
    sheet: ["desk"],
  },
  {
    // A practice sheet printed before 0079 still has the kit stack B-0: it scans as the kit QR. Printed on no page.
    code: "PRACTICE-B-0",
    stands: PRETEND.kitQr,
    kind: "Kit QR",
    name: "DESK-KIT",
    use: "Desk: one scan per kit handed over.",
    pretendLabel: "the kit QR DESK-KIT",
    wrong: "PRACTICE-TEE-M",
    sheet: [],
  },
  {
    // 0081: no kit scan at the desk any more; printed on no page.
    code: "PRACTICE-DESK-KIT",
    stands: PRETEND.kitQr,
    kind: "Kit QR",
    name: "DESK-KIT",
    use: "Desk: one scan per kit handed over.",
    pretendLabel: "the kit QR DESK-KIT",
    wrong: "PRACTICE-TEE-M",
    sheet: [],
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
    name: "T-M-4 · T-shirt M",
    use: "Restock: scan it, check how many, then scan the T-M box.",
    pretendLabel: "stock box T-M-4",
    wrong: "T-M",
    sheet: ["restock"],
  },
  {
    code: "PRACTICE-FLOOR-TM",
    stands: "T-M",
    kind: "T-shirt box",
    name: "T-M · size M on the expo floor",
    use: "Restock: scan it after putting the shirts in: that makes the refill.",
    pretendLabel: "T-shirt box T-M",
    wrong: "PRACTICE-SB-TEE",
    sheet: ["restock"],
  },
  {
    code: "PRACTICE-BIN-BIB",
    stands: PRETEND.bibBin,
    kind: "BIB file",
    name: "FC-3",
    use: "Restock: closes its alert. Pickers scan the BIB itself, not the file.",
    pretendLabel: "BIB file FC-3",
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
    use: "Handover: scan it out of zone ZA-3.",
    pretendLabel: "Acme box 1",
    wrong: "CB-777",
    sheet: ["handover"],
  },
  {
    code: "PRACTICE-KB-2",
    stands: PRETEND.box2,
    kind: "Order box",
    name: "Acme Labs · box 2",
    use: "Handover: scan it out too.",
    pretendLabel: "Acme box 2",
    wrong: "CB-777",
    sheet: ["handover"],
  },
  {
    code: "PRACTICE-SB-NEW",
    stands: PRETEND.newBox,
    kind: "Stock box",
    name: "T-M-1 · T-shirt M",
    use: "Inbound: the new box, to put away.",
    pretendLabel: "new box T-M-1",
    wrong: "PRACTICE-LOC-A",
    sheet: ["inbound"],
  },
  {
    code: "PRACTICE-LOC-A",
    stands: PRETEND.rack,
    kind: "Location",
    name: "TSHIRT-M",
    use: "Inbound: scan it after the box.",
    pretendLabel: "TSHIRT-M",
    wrong: "TABLEX",
    sheet: ["inbound"],
  },
  {
    code: "PRACTICE-FILE-FA1",
    stands: PRETEND.file,
    kind: "BIB file",
    name: "FA-1 · empty",
    use: "Inbound, Fill a file: the file first.",
    pretendLabel: "file FA-1",
    wrong: "PRACTICE-SB-NEW",
    sheet: ["inbound"],
  },
  {
    code: "PRACTICE-BIB-42001",
    stands: PRETEND.fileFirst,
    kind: "BIB",
    name: "BIB 42001 · 42K",
    use: "Inbound, Fill a file: the first BIB going in.",
    pretendLabel: "BIB 42001",
    wrong: "PRACTICE-SB-NEW",
    sheet: ["inbound"],
  },
  {
    code: "PRACTICE-BIB-42100",
    stands: PRETEND.fileLast,
    kind: "BIB",
    name: "BIB 42100 · 42K",
    use: "Inbound, Fill a file: the last BIB going in.",
    pretendLabel: "BIB 42100",
    wrong: "PRACTICE-SB-NEW",
    sheet: ["inbound"],
  },
  {
    code: "PRACTICE-BIBBOX-1",
    stands: PRETEND.bibBox,
    kind: "BIB box",
    name: "BIB-1",
    use: "Inbound, Fill a file: the BIB box the file goes into.",
    pretendLabel: "BIB box BIB-1",
    wrong: "PRACTICE-LOC-A",
    sheet: ["inbound"],
  },
  {
    code: "PRACTICE-SB-BOTTLE",
    stands: PRETEND.bottleBox,
    kind: "Stock box",
    name: "WB-3 · Bottle",
    use: "Kits: the Retail box for the kit build.",
    pretendLabel: "Retail box WB-3",
    wrong: "T-M-3",
    sheet: ["kits"],
  },
  {
    code: "PRACTICE-KIT-1",
    stands: PRETEND.kitBox,
    kind: "Kit box",
    name: "KIT-1 · 10 kits",
    use: "Kits: the kit box you made, to put away.",
    pretendLabel: "kit box KIT-1",
    wrong: "PRACTICE-SB-BOTTLE",
    sheet: ["kits"],
  },
  {
    code: "PRACTICE-LOC-KIT",
    stands: PRETEND.kitRack,
    kind: "Location",
    name: "KIT",
    use: "Kits: scan it after the kit box.",
    pretendLabel: "KIT",
    wrong: "TABLEX",
    sheet: ["kits"],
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
