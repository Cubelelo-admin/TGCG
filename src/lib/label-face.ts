/*
 * Readable labels (docs/readable-labels-design.md): what each A6 label shows, and the size rule that keeps long text
 * on the label. Pure, no imports: the server label builders, the Labels page, the inbound practice and a Node check
 * use it. WideLabel draws a face (landscape, 16 Dec).
 */

/** The A6 label's text width: 4 in less 2 × 24 px padding, in CSS px (96 per inch). */
export const FACE_WIDTH = 336;
/** Beside the 1.9 in QR (182 px) and its 16 px gap. */
export const FOOT_WIDTH = 138;

/** What a big-name label shows, top to bottom. The QR, the code and `foot` sit at the bottom. */
export interface LabelFace {
  /** CORPORATE (solid), RETAIL (outline), or an order box's company (solid). Up to 2 lines. */
  band?: { text: string; solid: boolean };
  /** A small heading: LOCATION, ZONE, BIB FOLDER… */
  kicker?: string;
  /** The item word, on one line: T-SHIRT, BOTTLE, KITS. A manifest's company. */
  name?: string;
  /** The very large line(s): the label's short code since 0063 (T-XS-3, FA-3, A-3, ZA-1, CB-4, TSHIRT). */
  hero: string[];
  /** The biggest size for a hero line, in px. */
  heroMax: number;
  /** Lines one hero entry may wrap to. Default 1. */
  heroLines?: number;
  /** Every hero line at one size, the smallest any of them needs: a name split over 2 lines (a location's). */
  heroSame?: boolean;
  /** A small word between two hero lines ("to"). */
  heroJoin?: string;
  /** Under the hero, bold: T-shirt M, Medium, Desk A. */
  sub?: string;
  /** Under that, plain: Order O-0072, the BIB category. */
  note?: string;
  /** Beside the QR, under the code. */
  foot: string[];
}

/** The width of an Arial Bold letter, digit or capital, in em: on the wide side, so text never runs off. */
const EM = 0.7;

/**
 * The font size (px) for `text` in a box `width` px wide on at most `lines` lines: `max` when it fits, smaller when it
 * doesn't, never under `min`. Counted from the text's length (wrapped text gets 15 % for ragged line ends): nothing is
 * measured, so the print station, the Labels page and a phone draw the same label.
 */
export function fitPx(text: string, max: number, width: number, lines = 1, min = 12): number {
  const t = text.trim().replace(/\s+/g, " ");
  if (!t) return max;
  const longest = Math.max(...t.split(" ").map((w) => w.length));
  const whole = lines <= 1 ? width / (t.length * EM) : (width * lines) / (t.length * EM * 1.15);
  const word = width / (longest * EM);
  return Math.max(min, Math.floor(Math.min(max, whole, word)));
}

/**
 * A stock box, kit boxes too (0063): the code very large, the item and size under it. No count (16 Dec): it goes stale
 * as stock is taken out. `itemName` is ITEM_NAME's word.
 */
export function stockBoxFace(b: {
  code: string;
  item: string;
  itemName: string;
  size: string | null;
  retail: boolean;
  supplierRef: string | null;
  buildCode: string | null;
}): LabelFace {
  const retail = b.retail || b.item === "kit";
  const band = { text: retail ? "RETAIL" : "CORPORATE", solid: !retail };
  if (b.item === "kit") {
    return { band, hero: [b.code], heroMax: 130, sub: "Kits", foot: [b.buildCode ? `Kit box · ${b.buildCode}` : "Kit box"] };
  }
  const foot = ["Stock box", ...(b.supplierRef ? [`Supplier box ${b.supplierRef}`] : [])];
  return { band, hero: [b.code], heroMax: 130, sub: `${b.itemName}${b.size ? ` ${b.size}` : ""}`, foot };
}

/**
 * A name in one or two lines rather than shrunk to fit one (15 Dec): one line while it fits at 2/3 of `max` or more
 * (CLIP), else two halves. The break goes at a hyphen or space when neither half is much longer than the other (kept
 * at the end of the first line: TABLE- / 12, EXPO / FLOOR), else in the middle of the word (BOT / TLE, TSH / IRT).
 */
export function splitHero(text: string, max: number, width = FACE_WIDTH): string[] {
  const t = text.trim();
  if (fitPx(t, max, width) >= (max * 2) / 3 || t.length < 2) return [t];
  const mid = Math.ceil(t.length / 2);
  let at = mid;
  let best = Infinity;
  for (let i = 1; i < t.length; i++) {
    if (t[i - 1] !== "-" && t[i - 1] !== " ") continue;
    const longest = Math.max(t.slice(0, i).trim().length, t.slice(i).trim().length);
    if (longest < best) {
      best = longest;
      at = i;
    }
  }
  if (best > Math.ceil(t.length * 0.75)) at = mid;
  return [t.slice(0, at).trim(), t.slice(at).trim()];
}

/** What goes to a fixed location (0069, 0070): TSHIRT-M → T-shirt boxes, size M. Same list as kit_box_location. */
export function locationHolds(code: string): string | undefined {
  const c = code.trim().toUpperCase();
  const tee = /^TSHIRT-(XS|S|M|L|XL|XXL|XXXL)$/.exec(c);
  if (tee) return `T-shirt boxes, size ${tee[1]}`;
  const fixed: Record<string, string> = {
    BAG: "Bag boxes",
    BOTTLE: "Bottle boxes",
    NAPKIN: "Napkin boxes",
    CLIP: "BIB clip boxes",
    KIT: "Kit boxes",
    BIB: "BIB boxes",
    "KIT-PREP": "Kit parts for making kits",
  };
  return fixed[c];
}

/** A location (0063): its code is its name (TSHIRT-M, TABLE-2). Two big lines rather than one small one (15 Dec). */
export function locationFace(code: string): LabelFace {
  const holds = locationHolds(code);
  return { kicker: "LOCATION", hero: splitHero(code, 150), heroMax: 150, heroSame: true, ...(holds ? { sub: holds } : {}), foot: [] };
}

/** ZA-1: the code, then its row and size. */
export function zoneFace(code: string, sizeTag: string): LabelFace {
  const tag = sizeTag ? sizeTag.charAt(0).toUpperCase() + sizeTag.slice(1) : "";
  const row = /^Z([A-Z])-/.exec(code)?.[1];
  const sub = [row ? `Row ${row}` : "", tag].filter(Boolean).join(" · ");
  return { kicker: "ZONE", hero: [code], heroMax: 130, ...(sub ? { sub } : {}), foot: ["Corporate boxes wait here"] };
}

/** A BIB file (0065): printed blank, FA-3 very large. Fill a file on Inbound decides what it holds. */
export function folderFace(code: string): LabelFace {
  return { kicker: "BIB FILE", hero: [code], heroMax: 150, sub: "BIB file", foot: ["Fill it on Inbound"] };
}

/** A BIB box (0063): holds BIB files of any race. `files`, in file order: its files (0069: FA-1 to FA-12). */
export function bibBoxFace(code: string, files: string[] = []): LabelFace {
  const sub = files.length === 0 ? "BIB files inside" : files.length === 1 ? files[0] : `${files[0]} to ${files[files.length - 1]}`;
  return { kicker: "BIB BOX", hero: [code], heroMax: 130, sub, foot: ["Put away at BIB"] };
}

/** A T-shirt box on the expo floor (0063): T-M. Pickers take shirts from it; restock refills it. */
export function floorBoxFace(size: string): LabelFace {
  return { kicker: "EXPO FLOOR", hero: [`T-${size}`], heroMax: 150, sub: `T-shirt ${size}`, foot: ["Refilled from T-shirt stock boxes"] };
}

export function orderBoxFace(b: {
  code: string;
  company: string;
  boxNo: number;
  item: string;
  orderCode: string;
  /** 0077: a BIB packet's counts ("227 BIBs + 11 SUPERHERO"). */
  counts?: string;
}): LabelFace {
  const note = [b.orderCode ? `Order ${b.orderCode}` : "", b.counts ?? ""].filter(Boolean).join(" · ");
  return {
    band: { text: b.company, solid: true },
    hero: [b.code],
    heroMax: 130,
    sub: `BOX ${b.boxNo} · ${b.item}`,
    ...(note ? { note } : {}),
    foot: [],
  };
}

/** A manifest: the company, its code and where it came from at the top; the table is LabelData.table. */
export function manifestFace(m: {
  code: string;
  company: string;
  boxNo: number;
  boxCode: string;
  orderCode: string;
  total: string;
  packedBy: string;
  at: string;
}): LabelFace {
  return {
    name: m.company,
    hero: [m.code],
    heroMax: 44,
    note: `${m.orderCode} · ${m.boxCode} · BOX ${m.boxNo}`,
    foot: [`Total ${m.total}`, `Packed by ${m.packedBy} · ${m.at}`],
  };
}

/** A desk's kit stack (A-0). The SUPERHERO stacks (KID-A) went in 0065: SUPERHERO BIBs are in files. */
export function deskStackFace(code: string, station: string): LabelFace {
  return { kicker: "DESK KIT STACK", hero: [code], heroMax: 150, sub: `Desk ${station}`, foot: ["Scan once per kit at handover"] };
}

export function pigeonholeFace(label: string, station: string): LabelFace {
  return { kicker: "PIGEONHOLE", hero: [label], heroMax: 150, sub: `Desk ${station}`, foot: ["Any order"] };
}

/** One Test print label: its code is the QR's text (SAMPLE-…, which no station knows). */
export interface SampleLabel {
  code: string;
  title: string;
  lines: string[];
  face: LabelFace;
  table?: [string, string, string][];
}

const sample = (code: string, face: LabelFace, table?: [string, string, string][]): SampleLabel => ({
  code,
  title: face.hero.join(" "),
  lines: [face.kicker ?? face.name ?? face.band?.text ?? "", face.sub ?? face.note ?? ""].filter(Boolean),
  face,
  ...(table ? { table } : {}),
});

/** Test print (design 4): one label of each kind, with the widest real cases (XXXL, a long location, a long company). */
export function sampleLabels(): SampleLabel[] {
  const box = (code: string, item: string, itemName: string, size: string | null, retail: boolean, supplierRef: string | null, buildCode: string | null) =>
    stockBoxFace({ code, item, itemName, size, retail, supplierRef, buildCode });
  return [
    sample("SAMPLE-SB-T", box("T-M-1", "tshirt", "T-shirt", "M", false, "17", null)),
    sample("SAMPLE-SB-X", box("T-XXXL-12", "tshirt", "T-shirt", "XXXL", true, null, null)),
    sample("SAMPLE-SB-B", box("WB-3", "bottle", "Bottle", null, true, null, null)),
    sample("SAMPLE-SB-C", box("BC-1", "clip", "Bib clip set", null, false, null, null)),
    sample("SAMPLE-SB-K", box("KIT-4", "kit", "Kit", null, true, null, "MK-0004")),
    sample("SAMPLE-LOC-1", locationFace("TSHIRT-XXXL")),
    sample("SAMPLE-LOC-2", locationFace("REGISTRATION-12")),
    sample("SAMPLE-Z", zoneFace("ZA-1", "medium")),
    sample("SAMPLE-BF", folderFace("FE-10")),
    sample("SAMPLE-BIB", bibBoxFace("BIB-12", ["FL-1", "FL-12"])),
    sample("SAMPLE-T", floorBoxFace("XXXL")),
    sample("SAMPLE-KB", orderBoxFace({ code: "CB-12", company: "Sample Industries Private Limited", boxNo: 12, item: "T-shirt", orderCode: "O-0000" })),
    sample(
      "SAMPLE-MF",
      manifestFace({ code: "MF-12", company: "Sample Industries Private Limited", boxNo: 12, boxCode: "CB-12", orderCode: "O-0000", total: "70", packedBy: "Sample Picker", at: "17 Dec, 6:20 pm" }),
      [["T-shirt", "XS", "10"], ["T-shirt", "S", "10"], ["T-shirt", "M", "10"], ["T-shirt", "L", "10"], ["T-shirt", "XL", "10"], ["T-shirt", "XXL", "10"], ["T-shirt", "XXXL", "10"]],
    ),
    sample("SAMPLE-BAG-A", deskStackFace("A-0", "A")),
    sample("SAMPLE-A1-S", pigeonholeFace("A-12", "A")),
  ];
}
