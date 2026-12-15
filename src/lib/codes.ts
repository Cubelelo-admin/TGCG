/**
 * Label codes since 0063 (docs/short-codes-design.md). The same rules as kit_code_kind and kit_bib_file_range in SQL:
 * change both together. No server imports: screens and route handlers use it.
 *
 *   stock box   T-XS-1 … T-XXXL-n, BG-n bag, WB-n bottle, NK-n napkin, BC-n bib clip, KIT-n kit, SH-n SUPERHERO
 *   floor box   T-XS … T-XXXL (the T-shirt boxes on the expo floor)
 *   BIB file    FA-n 42K, FB-n 21K, FC-n 10K, FD-n 6K, FE-n Other, FM-1 misc
 *   BIB box     BIB-1 … BIB-999
 *   zone        ZA-1 (row A)       corporate box  CB-n      manifest  MF-n      PACK
 *   desk stack  A-0                pigeonhole     A-1    (desks of 1-3 letters that look like no other label)
 * A location is any code in kit_locations (TSHIRT, BIB…): it has no shape of its own.
 */
export type CodeKind =
  | "stock_box"
  | "floor_box"
  | "bib_file"
  | "bib_box"
  | "zone"
  | "order_box"
  | "manifest"
  | "pack"
  | "desk_stack"
  | "pigeonhole";

export const TEE_SIZES = ["XS", "S", "M", "L", "XL", "XXL", "XXXL"] as const;

const SIZES = `(${TEE_SIZES.join("|")})`;
/** In this order: two-letter and longer prefixes before the one-letter desk shapes. */
const RULES: [CodeKind, RegExp][] = [
  ["stock_box", new RegExp(`^(T-${SIZES}|BG|WB|NK|BC|KIT|SH)-[1-9]\\d*$`)],
  ["floor_box", new RegExp(`^T-${SIZES}$`)],
  ["bib_file", /^F([A-EM]|\d{1,2})-[1-9]\d*$/],
  ["bib_box", /^BIB-[1-9]\d{0,2}$/],
  ["zone", /^Z[A-Z]-[1-9]\d*$/],
  ["order_box", /^CB-[1-9]\d*$/],
  ["manifest", /^MF-[1-9]\d*$/],
  ["pack", /^PACK$/],
  ["desk_stack", /^[A-Z]{1,3}-0$/],
  ["pigeonhole", /^[A-Z]{1,3}-[1-9]\d*$/],
];

/** A desk name that would make its pigeonholes look like another label (BG-1, ZA-1, FA-1). Same as kit_desk_name_bad. */
export function deskNameBad(raw: string): boolean {
  const d = normCode(raw);
  return !/^[A-Z]{1,3}$/.test(d) || ["BG", "WB", "NK", "BC", "KIT", "SH", "BIB", "CB", "MF", "T"].includes(d) || /^[ZF][A-Z]$/.test(d);
}

export const normCode = (raw: string) => raw.trim().toUpperCase();

/** The kind of one of our labels, or null (a location, a runner pass, a BIB, a product barcode). */
export function codeKind(raw: string): CodeKind | null {
  const c = normCode(raw);
  for (const [kind, re] of RULES) {
    if (!re.test(c)) continue;
    if ((kind === "desk_stack" || kind === "pigeonhole") && deskNameBad(c.split("-")[0])) return null;
    return kind;
  }
  return null;
}

/** "a pigeonhole", "a BIB box": for messages. Same words as kit_code_word. */
export const CODE_WORD: Record<CodeKind, string> = {
  stock_box: "a stock box",
  floor_box: "a T-shirt floor box",
  bib_file: "a BIB file",
  bib_box: "a BIB box",
  zone: "a zone",
  order_box: "a corporate box",
  manifest: "a manifest",
  pack: "the packing-bag box",
  desk_stack: "a desk kit stack",
  pigeonhole: "a pigeonhole",
};

/** A label printed before 0063 (SB-000178, LOC-0001, BF-42001-42100, Z-01, KB-…, TS-M, BAG-A, KID-A, CT-…). */
export const isOldCode = (raw: string) => /^(SB|LOC|BF|Z|KB|TS|BAG|KID|CT)-/.test(normCode(raw));

/** What a volunteer reads when they scan an old label. */
export const OLD_LABEL = "That's an old label: ask for a new one to be printed";

/** A kit box (KIT-1): what the Kits role puts away and reprints (0064, docs/kits-role-plan.md choices A and D). */
export const isKitBox = (raw: string) => /^KIT-[1-9]\d*$/.test(normCode(raw));

/** What a Kits volunteer reads for any other code on Put away. */
export const KIT_BOXES_ONLY = "Kits puts away kit boxes only (KIT-1, KIT-2…)";

/** The T-shirt box on the expo floor for a size: T-M. */
export const floorTee = (size: string) => `T-${size.trim().toUpperCase()}`;
/** A desk's kit stack: A-0. */
export const deskStack = (station: string) => `${station.trim().toUpperCase()}-0`;
/** The desk a pigeonhole or kit stack belongs to: "A" for A-3 or A-0. */
export const deskOf = (code: string) => /^([A-Z]{1,3})-\d+$/.exec(normCode(code))?.[1] ?? null;

const LETTER_PREFIX: Record<string, string> = { A: "42", B: "21", C: "10", D: "6", E: "3" };
const LETTER_RACE: Record<string, string> = { A: "42K", B: "21K", C: "10K", D: "6K", E: "Other", M: "Misc" };

/** First and last BIB of a file (FA-2 at 100 → 42101–42200); null for FM-1 or a bad code. Same as kit_bib_file_range. */
export function fileRange(code: string, size: number): { from: number; to: number } | null {
  const m = /^F([A-E]|\d{1,2})-([1-9]\d*)$/.exec(normCode(code));
  if (!m || !(size > 0)) return null;
  const prefix = LETTER_PREFIX[m[1]] ?? m[1];
  const digits = 5 - prefix.length;
  const n = Number(m[2]);
  const first = (n - 1) * size + 1;
  const top = 10 ** digits - 1;
  if (digits < 1 || first > top) return null;
  const pad = (v: number) => Number(prefix + String(v).padStart(digits, "0"));
  return { from: pad(first), to: pad(Math.min(n * size, top)) };
}

/** The race a file holds: "42K", "21K", "10K", "6K", "Other", "Misc", or "" when unknown. */
export function fileRace(code: string): string {
  const l = /^F([A-Z]|\d{1,2})-/.exec(normCode(code))?.[1];
  return l ? (LETTER_RACE[l] ?? "") : "";
}

/** "42001–42100", or "" for FM-1. */
export function fileRangeText(code: string, size: number): string {
  const r = fileRange(code, size);
  return r ? `${r.from}–${r.to}` : "";
}

/** Sort key for codes with a number at the end: FA-2 before FA-10, ZA-3 before ZB-1. */
export function codeSort(a: string, b: string): number {
  const split = (c: string) => {
    const m = /^(.*?)(\d+)$/.exec(c);
    return m ? ([m[1], Number(m[2])] as const) : ([c, -1] as const);
  };
  const [pa, na] = split(a);
  const [pb, nb] = split(b);
  return pa === pb ? na - nb : pa < pb ? -1 : 1;
}

/** Desk colours in the app (design §8): Dock tint tokens. Labels print in black. */
export type DeskColour = { name: string; dot: string; tint: string; text: string };
const COLOURS: Record<string, DeskColour> = {
  A: { name: "Red", dot: "bg-on-tint-red", tint: "bg-tint-red", text: "text-on-tint-red" },
  B: { name: "Blue", dot: "bg-on-tint-blue", tint: "bg-tint-blue", text: "text-on-tint-blue" },
  C: { name: "Green", dot: "bg-on-tint-green", tint: "bg-tint-green", text: "text-on-tint-green" },
  D: { name: "Orange", dot: "bg-on-tint-orange", tint: "bg-tint-orange", text: "text-on-tint-orange" },
};
const GREY: DeskColour = { name: "", dot: "bg-on-tint-grey", tint: "bg-tint-grey", text: "text-on-tint-grey" };
export const deskColour = (station: string | null | undefined): DeskColour =>
  COLOURS[(station ?? "").trim().toUpperCase()] ?? GREY;
