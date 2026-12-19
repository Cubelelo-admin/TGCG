/**
 * Label codes since 0063 (docs/short-codes-design.md), BIB files since 0065 (docs/superhero-files-plan.md). The same
 * rules as kit_code_kind and kit_bib_file_ok in SQL: change both together. No server imports: screens and route
 * handlers use it.
 *
 *   stock box   T-XS-1 … T-XXXL-n, BG-n bag, WB-n bottle, NK-n napkin, BC-n bib clip, KIT-n kit, SH-n SUPERHERO
 *   floor box   T-XS … T-XXXL (the T-shirt boxes on the expo floor)
 *   BIB file    FA-1 … FA-N, FB-1 …, up to FZ (N files per series, Inventory → Storage); Fill a file decides what it holds
 *   BIB box     BIB-1 … BIB-999
 *   zone        ZA-1 (row A)       corporate box  CB-n      manifest  MF-n      PACK
 *   desk stack  A-0                pigeonhole     A-1    (desks of 1-3 letters that look like no other label)
 *   kit QR      DESK-KIT (0079): the one common QR every desk scans once per kit at handover; the A-0 stacks went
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
  ["bib_file", /^F[A-Z]-[1-9]\d*$/],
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

/** Kit parts (0070): a Retail box of one goes to KIT-PREP, where kits are made. Same list as KIT_PARTS. */
const KIT_PART_ITEMS = ["bag", "bottle", "napkin", "clip"];

/**
 * The one location a stock box of this item goes to (0069): TSHIRT-M for a T-shirt M, BAG, BOTTLE, NAPKIN, CLIP, KIT;
 * 0070: a Retail box of a kit part goes to KIT-PREP. null = no rule (SUPERHERO). Same as kit_box_location in SQL:
 * change both together.
 */
export function itemHome(item: string, size: string | null, retail = false): string | null {
  if (retail && KIT_PART_ITEMS.includes(item.trim().toLowerCase())) return "KIT-PREP";
  switch (item.trim().toLowerCase()) {
    case "tshirt":
      return size && size.trim() ? `TSHIRT-${size.trim().toUpperCase()}` : null;
    case "bag":
      return "BAG";
    case "bottle":
      return "BOTTLE";
    case "napkin":
      return "NAPKIN";
    case "clip":
      return "CLIP";
    case "kit":
      return "KIT";
    default:
      return null;
  }
}

/**
 * Where a box goes, from its label (0069): T-M-3 → TSHIRT-M, BG-2 → BAG, BIB-1 → BIB; null = no rule (SH-n). `retail`
 * (0070): a Retail kit-part box (BG, WB, NK, BC) → KIT-PREP.
 */
export function boxHome(raw: string, retail = false): string | null {
  const c = normCode(raw);
  const tee = new RegExp(`^T-${SIZES}-[1-9]\\d*$`).exec(c);
  if (tee) return itemHome("tshirt", tee[1]);
  if (codeKind(c) === "bib_box") return "BIB";
  const prefix: Record<string, string> = { BG: "bag", WB: "bottle", NK: "napkin", BC: "clip", KIT: "kit" };
  const m = /^([A-Z]+)-[1-9]\d*$/.exec(c);
  return m && prefix[m[1]] && codeKind(c) === "stock_box" ? itemHome(prefix[m[1]], null, retail) : null;
}

/** A location put away sends boxes to by name (0069, KIT-PREP 0070): it keeps its name. Same list as kit_location_fixed. */
export const locationFixed = (code: string) =>
  [
    "TSHIRT-XS",
    "TSHIRT-S",
    "TSHIRT-M",
    "TSHIRT-L",
    "TSHIRT-XL",
    "TSHIRT-XXL",
    "TSHIRT-XXXL",
    "BAG",
    "BOTTLE",
    "NAPKIN",
    "CLIP",
    "KIT",
    "BIB",
    "KIT-PREP",
  ].includes(code.trim().toUpperCase());

/** The T-shirt box on the expo floor for a size: T-M. */
export const floorTee = (size: string) => `T-${size.trim().toUpperCase()}`;
/**
 * The common kit QR (0079): every desk keeps a copy and scans it once per kit at handover. Same as kit_kit_qr. Not KIT,
 * which is the kit store's location label.
 */
export const DESK_KIT = "DESK-KIT";
/** A desk's kit stack: A-0. Gone in 0079 (DESK_KIT): an old A-0 label is refused at handover. */
export const deskStack = (station: string) => `${station.trim().toUpperCase()}-0`;
/** The desk a pigeonhole or kit stack belongs to: "A" for A-3 or A-0. */
export const deskOf = (code: string) => /^([A-Z]{1,3})-\d+$/.exec(normCode(code))?.[1] ?? null;

/** A runner's BIB in no filled file yet (0065): the line's bin, the picker scans the BIB itself. */
export const NO_FILE = "NO-FILE";

/** An Other BIB never printed (30061 on, 0085): the picker takes a spare 40xxx BIB (0086). Same as kit_bib_unprinted. */
export const isUnprintedBib = (bib: string | null | undefined) => !!bib && /^3\d{4}$/.test(bib) && Number(bib) >= 30061;

/**
 * A file of the event: FA-1 … with N files per series, series A up to the event's last (0069 file_series: tgcg-2026
 * FA–FE; 26 = any). Same as kit_bib_file_ok.
 */
export function bibFileOk(raw: string, perSeries: number, series = 26): boolean {
  const m = /^F([A-Z])-([1-9]\d?)$/.exec(normCode(raw));
  return !!m && Number(m[2]) <= perSeries && m[1].charCodeAt(0) - 64 <= series;
}

/** The series letter of the event's last series: E for 5 (0069). */
export const lastSeries = (series: number) => String.fromCharCode(64 + Math.min(26, Math.max(1, series)));

/** "FA-1 to FE-12": the event's files, for messages (same as kit_file_range). */
export const fileRange = (perSeries: number, series: number) => `FA-1 to F${lastSeries(series)}-${perSeries}`;

/** Blank file labels for series from–to (letters), N each: FA-1 … FA-N, FB-1 … (choice H). */
export function fileSeries(from: string, to: string, perSeries: number): string[] {
  const a = normCode(from).charCodeAt(0);
  const b = normCode(to).charCodeAt(0);
  const out: string[] = [];
  for (let c = a; c <= b && c <= 90; c++) {
    if (c < 65) continue;
    for (let n = 1; n <= perSeries; n++) out.push(`F${String.fromCharCode(c)}-${n}`);
  }
  return out;
}

/**
 * The race a scanned BIB looks like, for the Fill a file screen only ("42K" for 42001; Other for 3xxxx and 7xxxx); null
 * when it isn't a five-digit BIB. The server decides from the runner's category (kit_bib_race).
 */
export function raceOfBib(raw: string): string | null {
  const b = raw.trim();
  if (!/^\d{5}$/.test(b)) return null;
  if (/^[37]/.test(b)) return "Other";
  for (const p of ["42", "21", "10"]) if (b.startsWith(p)) return `${p}K`;
  return b.startsWith("6") ? "6K" : null;
}

/** "42K" for prefix 42 … "Other" for 3 and 7; SUPERHERO as it is (same as kit_bib_race_name). */
export function raceName(race: string): string {
  const r = race.trim().toUpperCase();
  const names: Record<string, string> = { "42": "42K", "21": "21K", "10": "10K", "6": "6K", "3": "Other", "7": "Other" };
  return names[r] ?? race;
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
