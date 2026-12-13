/*
 * Readable labels (docs/readable-labels-design.md): what each A6 label shows, and the size rule that keeps long text
 * on the label. Pure, no imports: the server label builders, the Labels page, the inbound practice and a Node check
 * use it. A6Label draws a face.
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
  /** The very large line(s): M, 30, A1, Z-01, 30001 and 30100, BOX 5. */
  hero: string[];
  /** The biggest size for a hero line, in px. */
  heroMax: number;
  /** Lines one hero entry may wrap to (a location's name: 3). Default 1. */
  heroLines?: number;
  /** A small word between two hero lines ("to"). */
  heroJoin?: string;
  /** Under the hero, bold: 10 pcs, Medium, Desk A, T-shirt. */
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

/** A stock box, kit boxes too. `itemName` is ITEM_NAME's word ("T-shirt", "Bib clip set"). */
export function stockBoxFace(b: {
  item: string;
  itemName: string;
  size: string | null;
  qty: number;
  retail: boolean;
  supplierRef: string | null;
  buildCode: string | null;
}): LabelFace {
  const n = b.qty.toLocaleString("en-IN");
  const retail = b.retail || b.item === "kit";
  const band = { text: retail ? "RETAIL" : "CORPORATE", solid: !retail };
  if (b.item === "kit") {
    return { band, name: "KITS", hero: [n], heroMax: 150, sub: "ready-made kits", foot: [b.buildCode ? `Kit box · ${b.buildCode}` : "Kit box"] };
  }
  const foot = ["Stock box", ...(b.supplierRef ? [`Supplier box ${b.supplierRef}`] : [])];
  const name = b.itemName.toUpperCase();
  return b.size
    ? { band, name, hero: [b.size], heroMax: 150, sub: `${n} pcs`, foot }
    : { band, name, hero: [n], heroMax: 110, sub: "pcs", foot };
}

export function locationFace(name: string): LabelFace {
  return { kicker: "LOCATION", hero: [name], heroMax: 190, heroLines: 3, foot: [] };
}

export function zoneFace(code: string, sizeTag: string): LabelFace {
  const tag = sizeTag ? sizeTag.charAt(0).toUpperCase() + sizeTag.slice(1) : "";
  return { kicker: "ZONE", hero: [code], heroMax: 124, ...(tag ? { sub: tag } : {}), foot: ["Corporate boxes wait here"] };
}

/** BF-30001-30100: 30001 / to / 30100 and the category. BF-MISC: MISC. */
export function folderFace(code: string, category: string | null): LabelFace {
  const [, from, to] = code.split("-");
  if (code === "BF-MISC" || !from || !to) {
    return { kicker: "BIB FOLDER", hero: ["MISC"], heroMax: 124, note: "BIBs outside the numbered folders", foot: [] };
  }
  return { kicker: "BIB FOLDER", hero: [from, to], heroJoin: "to", heroMax: 96, ...(category ? { note: category } : {}), foot: [] };
}

export function orderBoxFace(b: { company: string; boxNo: number; item: string; orderCode: string }): LabelFace {
  return {
    band: { text: b.company, solid: true },
    hero: [`BOX ${b.boxNo}`],
    heroMax: 120,
    sub: b.item,
    ...(b.orderCode ? { note: `Order ${b.orderCode}` } : {}),
    foot: [],
  };
}

/** A manifest: the company, BOX n and where it came from at the top; the table is LabelData.table. */
export function manifestFace(m: {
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
    hero: [`BOX ${m.boxNo}`],
    heroMax: 44,
    note: `${m.orderCode} · ${m.boxCode} · Manifest`,
    foot: [`Total ${m.total}`, `Packed by ${m.packedBy} · ${m.at}`],
  };
}

/** A desk's kit stack (BAG-A) or SUPERHERO stack (KID-A). */
export function deskStackFace(code: string, station: string, superhero: boolean): LabelFace {
  return {
    kicker: superhero ? "DESK SUPERHERO STACK" : "DESK KIT STACK",
    hero: [code],
    heroMax: 124,
    sub: `Desk ${station}`,
    foot: [superhero ? "Scan with a SUPERHERO box at restock" : "Scan once per kit at handover"],
  };
}

export function pigeonholeFace(label: string, station: string): LabelFace {
  return { kicker: "PIGEONHOLE", hero: [label], heroMax: 124, sub: `Desk ${station}`, foot: ["Any order"] };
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
  const box = (item: string, itemName: string, size: string | null, qty: number, retail: boolean, supplierRef: string | null, buildCode: string | null) =>
    stockBoxFace({ item, itemName, size, qty, retail, supplierRef, buildCode });
  return [
    sample("SAMPLE-SB-T", box("tshirt", "T-shirt", "M", 10, false, "17", null)),
    sample("SAMPLE-SB-X", box("tshirt", "T-shirt", "XXXL", 40, true, null, null)),
    sample("SAMPLE-SB-B", box("bottle", "Bottle", null, 30, true, null, null)),
    sample("SAMPLE-SB-C", box("clip", "Bib clip set", null, 1200, false, null, null)),
    sample("SAMPLE-SB-K", box("kit", "Kit", null, 50, true, null, "MK-0004")),
    sample("SAMPLE-LOC-1", locationFace("A1")),
    sample("SAMPLE-LOC-2", locationFace("Registration hall rack 12 shelf B")),
    sample("SAMPLE-Z", zoneFace("Z-01", "medium")),
    sample("SAMPLE-BF", folderFace("BF-30001-30100", "Other")),
    sample("SAMPLE-BF-M", folderFace("BF-MISC", null)),
    sample("SAMPLE-KB", orderBoxFace({ company: "Sample Industries Private Limited", boxNo: 12, item: "T-shirt", orderCode: "O-0000" })),
    sample(
      "SAMPLE-MF",
      manifestFace({ company: "Sample Industries Private Limited", boxNo: 12, boxCode: "KB-000000", orderCode: "O-0000", total: "70", packedBy: "Sample Picker", at: "17 Dec, 6:20 pm" }),
      [["T-shirt", "XS", "10"], ["T-shirt", "S", "10"], ["T-shirt", "M", "10"], ["T-shirt", "L", "10"], ["T-shirt", "XL", "10"], ["T-shirt", "XXL", "10"], ["T-shirt", "XXXL", "10"]],
    ),
    sample("SAMPLE-BAG-A", deskStackFace("BAG-A", "A", false)),
    sample("SAMPLE-A1-S", pigeonholeFace("A1-S", "A")),
  ];
}
