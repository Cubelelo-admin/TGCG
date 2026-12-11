/*
 * Practice codes (docs/v-practice-run-design.md section 3). They are printed on the practice sheet and scanned only
 * inside a practice run. Every one starts with PRACTICE-. A real scan field (ScanInput, the picker's TaskScreen)
 * refuses them on the phone and sends nothing. Inside a run, fromPractice() turns each one into the code the real card
 * checks against, so the cards keep their own checks.
 * No imports: the real stations, the run and the practice sheet page (server) all use this file.
 */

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
  },
  {
    code: "PRACTICE-HOLE-B4",
    stands: PRETEND.hole,
    kind: "Pigeonhole",
    name: "B4",
    use: "Desk: opens the handover. Picker: the last scan of a task.",
    pretendLabel: "pigeonhole B4",
    wrong: "PRACTICE-PASS-ASHA",
  },
  {
    code: "PRACTICE-BAG-B",
    stands: PRETEND.bagBox,
    kind: "Bag box",
    name: "BAG-B",
    use: "Desk: one scan per bag handed over.",
    pretendLabel: "bag box BAG-B",
    wrong: "PRACTICE-TEE-M",
  },
  {
    code: "PRACTICE-TEE-M",
    stands: PRETEND.shirt,
    kind: "T-shirt",
    name: "Size M",
    use: "Picker: scan once for each shirt.",
    pretendLabel: "T-shirt M",
    wrong: "PRACTICE-HOLE-B4",
  },
  {
    code: "PRACTICE-BIN-BIB",
    stands: PRETEND.bibBin,
    kind: "BIB bin",
    name: "BF-10201-10300",
    use: "Picker: opens the BIB bin, before the BIB.",
    pretendLabel: "BIB bin BF-10201-10300",
    wrong: "PRACTICE-BIB-10234",
  },
  {
    code: "PRACTICE-BIB-10234",
    stands: PRETEND.bib,
    kind: "BIB",
    name: "10234",
    use: "Picker: scan the BIB itself.",
    pretendLabel: "BIB 10234",
    wrong: "PRACTICE-TEE-M",
  },
];

const BY_CODE = new Map(PRACTICE_CODES.map((c) => [c.code, c]));
const BY_STANDS = new Map(PRACTICE_CODES.map((c) => [c.stands, c]));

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
