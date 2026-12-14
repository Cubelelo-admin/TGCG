# Readable labels Implementation Plan

> **For agentic workers:** steps use checkbox (`- [ ]`) syntax for tracking. Tick each step when it is done and add a Progress row.

**Goal:** Every A6 label shows the thing a volunteer looks for in very large type: a stock box's size or count, a location's name, the zone, the BIB range, the box number. The QR is smaller (1.9 in, bottom left) with the code beside it in Arial bold. CORPORATE is a solid black band and RETAIL a black outline band. A Test print on the Labels page prints one label of each kind.

**Design:** `docs/readable-labels-design.md` (approved 13 Dec 2026). Mockup: https://claude.ai/artifact/VBELoWo55bxmcYYz1dJw4R ("Big name, smaller QR").

**Architecture:**
- A new pure module, `src/lib/label-face.ts` (no imports), holds:
  - the size rule `fitPx`: a font size from the text's length, the box width and the lines allowed;
  - one face builder per label kind;
  - the Test print samples.
- `LabelData` gains an optional `face`. The server label builders in `src/lib/inventory.ts` and `src/lib/corporate.ts` fill it, and keep `title`, `subtitle` and `lines` for the A4 sheets.
- `A6Label` draws a face in the new layout (manifests in their own table layout). Anything without a face draws as today.
- The Labels page adds faces to the desk stack and pigeonhole labels and gains the Test print kind.
- The inbound practice label uses the same face.

**Tech stack:** Next.js 16.3 App Router (server components), React 19.2, inline styles in `A6Label` (it prints inside an iframe with no Tailwind), `qrcode`.

**Testing note:**
- There is no JS test runner. Task 1 writes a scratch Node check of `label-face.ts` first, sees it fail, then passes it. The check lives in the session scratchpad and is not committed.
- Per task: `npx tsc --noEmit` and `npx eslint --max-warnings=0 <files>`. Then `npx next build --webpack`.
- Then read-only browser checks on `http://localhost:3000` (Task 7).
- The user prints Test print on P1 (Task 9).

**Commit:** one, at Task 8, only after the user's yes and a `git fetch`. It holds the code, this plan, the design, and the uncommitted Task 8 ticks plus Progress row in `docs/corporate-collected-whatsapp-plan.md`.

**Deploy:** no migration. The new labels print as soon as the deploy is live. A print station page left open keeps the old drawing until it is reloaded.

Short paths: `labels/…` = `src/app/(app)/admin/(protected)/labels/…`, `practice/…` = `src/app/(app)/v/practice/…`.

---

## Ground rules

- No migration. No Supabase writes. Nothing is sent to the print station in the checks: the Labels page only draws, and no print job is made.
- Files stay LF. `src/lib/corporate.ts` and `src/lib/inventory-shared.ts` are CRLF in the working tree: edit them with Python (`newline=''`) and write them back LF.
- Codes are never monospace. No `window.confirm`. The user's email goes into no file or commit.
- `v/practice/**` imports no kit API client. `@/lib/label-face` makes no request, so it is allowed.
- The dev server is `http://localhost:3000`, never `127.0.0.1`. It uses the production database, so browser checks are read only.
- Other people push to `main`: `git fetch` before the push.

## Choices this plan makes

| | Choice | Why |
|---|---|---|
| A | **A face per kind, built by pure functions** in `src/lib/label-face.ts` and carried as `LabelData.face`. `title`, `subtitle` and `lines` stay as they are. | One source for the print station, the Labels page, the practice and the Node check. The A4 sheets and print lists keep working unchanged. |
| B | **`fitPx` counts characters; it measures nothing.** It assumes 0.7 em per Arial Bold character and adds 15 % for ragged line ends when text wraps. As a last guard, `overflow-wrap: anywhere` breaks a word rather than running it off the label. | The label is drawn in a print iframe, on the server and on a phone: all three must agree, and nothing can be measured before printing. |
| C | **The QR is 182 px (1.9 in)**, bottom left. The code sits beside it, fitted to 138 px (max 26 px), followed by up to two foot lines at 18 px. | Design 2. |
| D | **Bands:** CORPORATE is solid black with white text; RETAIL is a 5 px black outline. An order box puts its company in a solid band (up to 2 lines). | Design 2: the two sides differ at a glance, even in greyscale. |
| E | **Manifest:** up to 7 table rows at 21 px. With more, 6 rows show, then "+ N more lines". The QR is 126 px (1.3 in). The foot is 2 lines: Total, then "Packed by … · time". | Design 2: it fits the 6 inches with the larger type. |
| F | **Test print** is a Labels page kind (`?type=samples`): 14 labels with SAMPLE-… codes, as A6 or A4. | Design 4. Production has no stock, zones or orders now, so this is also how the browser checks see every kind. |
| G | **`A6Label` keeps today's drawing** (`ClassicLabel`) for any label without a face. | Nothing that prints today can break. Every builder gets a face in this plan, so it is a fallback only. |
| H | **Sizes in CSS px** (96 per inch): 336 px of text width = 4 in less 2 × 24 px padding. | The page is 4 in wide, so px map straight to the paper. |

## File map

| File | Change |
|---|---|
| `src/lib/label-face.ts` | new: `fitPx`, `LabelFace`, face builders, `sampleLabels` (Task 1) |
| `src/lib/inventory-shared.ts` | `LabelData.face` (Task 2) |
| `src/lib/inventory.ts` | location, zone, BIB folder and stock box labels get a face (Task 2) |
| `src/lib/corporate.ts` | order box and manifest labels get a face (Task 2) |
| `labels/A6Label.tsx` | the new layout (Task 3) |
| `labels/page.tsx` | faces on desk stacks and pigeonholes; the Test print kind (Task 4) |
| `practice/scripts/PracticeLabel.tsx`, `practice/scripts/inbound.tsx` | the practice label draws the face (Task 5) |
| `docs/readable-labels-plan.md`, `docs/readable-labels-design.md` | this plan, the design |

---

## Task 1: The size rule and the faces, check first

**Files:** Create `src/lib/label-face.ts`; scratch check `<scratchpad>/check-label-face.mts` (not committed).

- [x] **Step 1:** write the check:

```ts
// Scratch check for src/lib/label-face.ts (docs/readable-labels-plan.md, Task 1). Run: node check-label-face.mts
import assert from "node:assert/strict";
import { FACE_WIDTH, FOOT_WIDTH, fitPx, folderFace, locationFace, manifestFace, orderBoxFace, sampleLabels, stockBoxFace, zoneFace } from "file:///e:/GitHub/Cloned%20Repo/TGCG/src/lib/label-face.ts";

const fitsOneLine = (t: string, px: number, w: number) => t.length * 0.7 * px <= w + 0.001;

// The size rule.
assert.equal(fitPx("M", 150, FACE_WIDTH), 150);
assert.equal(fitPx("Z-01", 124, FACE_WIDTH), 120);
assert.ok(fitsOneLine("XXXL", fitPx("XXXL", 150, FACE_WIDTH), FACE_WIDTH));
assert.equal(fitPx("", 50, FACE_WIDTH), 50);
assert.equal(fitPx("x".repeat(500), 50, FACE_WIDTH), 12);
const loc = fitPx("Registration hall rack 12 shelf B", 190, FACE_WIDTH, 3);
assert.ok(loc >= 30 && loc <= 45, `location ${loc}`);
assert.ok(fitsOneLine("BF-30001-30100", fitPx("BF-30001-30100", 26, FOOT_WIDTH), FOOT_WIDTH));

// Faces.
const corp = stockBoxFace({ item: "tshirt", itemName: "T-shirt", size: "M", qty: 10, retail: false, supplierRef: "17", buildCode: null });
assert.deepEqual(corp.band, { text: "CORPORATE", solid: true });
assert.equal(corp.name, "T-SHIRT");
assert.deepEqual(corp.hero, ["M"]);
assert.equal(corp.sub, "10 pcs");
assert.deepEqual(corp.foot, ["Stock box", "Supplier box 17"]);
const bottle = stockBoxFace({ item: "bottle", itemName: "Bottle", size: null, qty: 1200, retail: true, supplierRef: null, buildCode: null });
assert.deepEqual(bottle.band, { text: "RETAIL", solid: false });
assert.deepEqual(bottle.hero, ["1,200"]);
assert.equal(bottle.heroMax, 110);
assert.equal(bottle.sub, "pcs");
const kit = stockBoxFace({ item: "kit", itemName: "Kit", size: null, qty: 50, retail: false, supplierRef: null, buildCode: "MK-0004" });
assert.deepEqual(kit.band, { text: "RETAIL", solid: false });
assert.equal(kit.name, "KITS");
assert.deepEqual(kit.foot, ["Kit box · MK-0004"]);
assert.deepEqual(locationFace("A1"), { kicker: "LOCATION", hero: ["A1"], heroMax: 190, heroLines: 3, foot: [] });
assert.equal(zoneFace("Z-01", "medium").sub, "Medium");
assert.deepEqual(folderFace("BF-30001-30100", "Other").hero, ["30001", "30100"]);
assert.equal(folderFace("BF-30001-30100", "Other").heroJoin, "to");
assert.deepEqual(folderFace("BF-MISC", null).hero, ["MISC"]);
assert.equal(orderBoxFace({ company: "Acme", boxNo: 5, item: "T-shirt", orderCode: "O-0072" }).note, "Order O-0072");
assert.deepEqual(manifestFace({ company: "Acme", boxNo: 5, boxCode: "KB-001373", orderCode: "O-0072", total: "3", packedBy: "Nitya", at: "13 Dec, 11:12 am" }).foot, ["Total 3", "Packed by Nitya · 13 Dec, 11:12 am"]);

// Test print: 14 labels, unique SAMPLE- codes, one manifest of 7 rows; every one-line text fits.
const s = sampleLabels();
assert.equal(s.length, 14);
assert.equal(new Set(s.map((l) => l.code)).size, 14);
assert.ok(s.every((l) => l.code.startsWith("SAMPLE-")));
assert.equal(s.filter((l) => l.table).length, 1);
assert.equal(s.find((l) => l.table)?.table?.length, 7);
for (const l of s) {
  const f = l.face;
  if (f.name) assert.ok(fitsOneLine(f.name, fitPx(f.name, 50, FACE_WIDTH), FACE_WIDTH), f.name);
  if (!f.heroLines) for (const h of f.hero) assert.ok(fitsOneLine(h, fitPx(h, f.heroMax, FACE_WIDTH), FACE_WIDTH), h);
  assert.ok(fitsOneLine(l.code, fitPx(l.code, 26, FOOT_WIDTH), FOOT_WIDTH), l.code);
}
console.log("label-face: ok");
```

- [x] **Step 2:** run `node <scratchpad>/check-label-face.mts`. Expected: it fails because the module is not found.
- [x] **Step 3:** write `src/lib/label-face.ts`:

```ts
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
```

- [x] **Step 4:** run the check again. Expected output: `label-face: ok`. Then run `npx tsc --noEmit` and `npx eslint --max-warnings=0 src/lib/label-face.ts`.

## Task 2: `LabelData.face` and the server builders

**Files:** Modify `src/lib/inventory-shared.ts`, `src/lib/inventory.ts` and `src/lib/corporate.ts`. The first and last are CRLF in the tree: edit them with Python and write them back LF.

- [x] **Step 1:** `src/lib/inventory-shared.ts`:
  - add `import type { LabelFace } from "./label-face";` at the top, under the header comment;
  - add to `LabelData`, after `qr`:

```ts
  /** The big-name A6 layout (docs/readable-labels-design.md). title, subtitle and lines stay for the A4 sheets. */
  face?: LabelFace;
```

- [x] **Step 2:** `src/lib/inventory.ts`:
  - import `{ folderFace, locationFace, stockBoxFace, zoneFace } from "@/lib/label-face"`;
  - replace the four builders:

```ts
export async function locationLabel(l: { code: string; name: string }, qr: Qr = labelQr): Promise<LabelData> {
  return { code: l.code, kind: "location", title: l.name, lines: ["Location"], face: locationFace(l.name), qr: await qr(l.code) };
}

export async function zoneLabel(z: { code: string; sizeTag: string }, qr: Qr = labelQr): Promise<LabelData> {
  const tag = z.sizeTag.charAt(0).toUpperCase() + z.sizeTag.slice(1);
  return { code: z.code, kind: "zone", title: "Zone", lines: [tag], face: zoneFace(z.code, z.sizeTag), qr: await qr(z.code) };
}

export async function folderLabel(f: { code: string; category: string | null }, qr: Qr = labelQr): Promise<LabelData> {
  return {
    code: f.code,
    kind: "bib_folder",
    title: folderRange(f.code),
    lines: [f.code === "BF-MISC" ? "BIBs outside the numbered folders" : (f.category ?? "BIB folder"), "BIB folder"],
    face: folderFace(f.code, f.code === "BF-MISC" ? null : f.category),
    qr: await qr(f.code),
  };
}
```

  In `stockBoxLabel`, add before `qr`:

```ts
    face: stockBoxFace({
      item: b.item,
      itemName: ITEM_NAME[b.item as InvItem] ?? b.item,
      size: b.size,
      qty: b.qtyLeft,
      retail: b.retail,
      supplierRef: b.supplierRef,
      buildCode: b.buildCode,
    }),
```

- [x] **Step 3:** `src/lib/corporate.ts`:
  - import `{ manifestFace, orderBoxFace } from "@/lib/label-face"`;
  - in `orderBoxLabel`, name the order code once (`const orderCode = (order as { code: string } | null)?.code ?? "";`), use it in `lines`, and add `face: orderBoxFace({ company: b.kit_group ?? "Order box", boxNo: b.box_no, item, orderCode })` before `qr`;
  - in `manifestLabel`, do the same with `orderCode`, and add before `table`:

```ts
    face: manifestFace({
      company: box.kit_group ?? "Manifest",
      boxNo: box.box_no,
      boxCode: box.code,
      orderCode,
      total: total.toLocaleString("en-IN"),
      packedBy,
      at: IST.format(new Date(man.created_at)),
    }),
```

- [x] **Step 4:** run `npx tsc --noEmit` and `npx eslint --max-warnings=0` on the three files. Check LF on all three with Python.

## Task 3: The new A6 layout

**Files:** Modify `labels/A6Label.tsx`.

- [x] **Step 1:** keep `A6_PAGE_CSS`, `A6_LIST_CSS`, `page`, `title` and `line`, and rename today's default export body to `function ClassicLabel` (the fallback, choice G). Remove today's `ManifestLabel`, `TABLE_ROWS` and `cell`.
- [x] **Step 2:** add `face` to `DrawnLabel`:

```ts
export type DrawnLabel = Pick<LabelData, "code" | "title" | "subtitle" | "lines" | "qr" | "table" | "face">;
```

- [x] **Step 3:** add the new drawing. Import `Fragment` from `react` and `{ FACE_WIDTH, FOOT_WIDTH, fitPx, type LabelFace } from "@/lib/label-face"`:

```tsx
/** A bold line of label text: no margin; it wraps between words and breaks a too-long word rather than running off. */
const text = (size: number, extra: CSSProperties = {}): CSSProperties => ({
  margin: 0,
  fontSize: `${size}px`,
  fontWeight: 700,
  lineHeight: 1.05,
  overflowWrap: "anywhere",
  ...extra,
});

const bigPage: CSSProperties = { ...page, padding: "22px 24px", alignItems: "stretch", justifyContent: "flex-start" };

/** The QR: 1.9 in on a label (choice C), 1.3 in on a manifest (choice E). */
const QR_PX = 182;
const MANIFEST_QR_PX = 126;
/** Manifest rows before "+ N more lines" (choice E). */
const TABLE_ROWS = 7;

function Qr({ label, size, onQrLoad }: { label: DrawnLabel; size: number; onQrLoad?: () => void }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={label.qr} alt={label.code} onLoad={onQrLoad} style={{ width: `${size}px`, height: `${size}px`, display: "block", flexShrink: 0 }} />;
}

/** The big-name label (docs/readable-labels-design.md 2): band or heading, the name very large, the QR bottom left. */
function BigLabel({ label, face: f, onQrLoad }: { label: DrawnLabel; face: LabelFace; onQrLoad?: () => void }) {
  const lines = f.heroLines ?? 1;
  return (
    <div style={{ ...bigPage, gap: "10px" }} data-label={label.code}>
      {f.band && (
        <p
          style={text(fitPx(f.band.text, 34, FACE_WIDTH - 20, 2), {
            textAlign: "center",
            letterSpacing: "0.04em",
            padding: f.band.solid ? "8px 10px" : "3px 10px",
            background: f.band.solid ? "#000" : "#fff",
            color: f.band.solid ? "#fff" : "#000",
            border: f.band.solid ? "0" : "5px solid #000",
          })}
        >
          {f.band.text}
        </p>
      )}
      {f.kicker && <p style={text(fitPx(f.kicker, 30, FACE_WIDTH), { letterSpacing: "0.06em" })}>{f.kicker}</p>}
      {f.name && <p style={text(fitPx(f.name, 50, FACE_WIDTH), { lineHeight: 1, marginTop: "4px" })}>{f.name}</p>}
      {f.hero.map((h, i) => (
        <Fragment key={i}>
          {i > 0 && f.heroJoin && <p style={text(40, { lineHeight: 1 })}>{f.heroJoin}</p>}
          <p style={text(fitPx(h, f.heroMax, FACE_WIDTH, lines), { lineHeight: lines > 1 ? 1.02 : 0.9 })}>{h}</p>
        </Fragment>
      ))}
      {f.sub && <p style={text(fitPx(f.sub, 32, FACE_WIDTH))}>{f.sub}</p>}
      {f.note && <p style={text(fitPx(f.note, 22, FACE_WIDTH, 2), { fontWeight: 400 })}>{f.note}</p>}
      <div style={{ display: "flex", gap: "16px", alignItems: "flex-end", marginTop: "auto" }}>
        <Qr label={label} size={QR_PX} onQrLoad={onQrLoad} />
        <div style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: 0 }}>
          <p style={text(fitPx(label.code, 26, FOOT_WIDTH))}>{label.code}</p>
          {f.foot.map((l, i) => (
            <p key={i} style={text(fitPx(l, 18, FOOT_WIDTH, 3), { fontWeight: 400, lineHeight: 1.2 })}>
              {l}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}

const cell = (extra: CSSProperties = {}): CSSProperties => ({
  padding: "4px 2px",
  borderBottom: "1px solid #000",
  fontSize: "21px",
  lineHeight: 1.15,
  textAlign: "left",
  ...extra,
});

/** A manifest (choice E): company, BOX n and where it came from top left, the QR top right, the table, the foot. */
function ManifestLabel({ label, face: f, onQrLoad }: { label: DrawnLabel; face: LabelFace; onQrLoad?: () => void }) {
  const rows = label.table ?? [];
  const shown = rows.length > TABLE_ROWS ? rows.slice(0, TABLE_ROWS - 1) : rows;
  const more = rows.length - shown.length;
  const left = FACE_WIDTH - MANIFEST_QR_PX - 12;
  return (
    <div style={{ ...bigPage, gap: "12px" }} data-label={label.code}>
      <div style={{ display: "flex", gap: "12px", alignItems: "flex-start" }}>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "4px" }}>
          {f.name && <p style={text(fitPx(f.name, 28, left, 2), { lineHeight: 1.1 })}>{f.name}</p>}
          <p style={text(fitPx(f.hero[0] ?? "", f.heroMax, left), { lineHeight: 1 })}>{f.hero[0]}</p>
          {f.note && <p style={text(fitPx(f.note, 18, left, 2), { fontWeight: 400 })}>{f.note}</p>}
        </div>
        <Qr label={label} size={MANIFEST_QR_PX} onQrLoad={onQrLoad} />
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={cell({ borderBottom: "3px solid #000" })}>Item</th>
            <th style={cell({ borderBottom: "3px solid #000" })}>Size</th>
            <th style={cell({ borderBottom: "3px solid #000", textAlign: "right" })}>Qty</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(([item, size, qty], i) => (
            <tr key={i}>
              <td style={cell()}>{item}</td>
              <td style={cell()}>{size}</td>
              <td style={cell({ textAlign: "right", fontWeight: 700 })}>{qty}</td>
            </tr>
          ))}
          {more > 0 && (
            <tr>
              <td colSpan={3} style={cell({ borderBottom: "0" })}>
                + {more} more {more === 1 ? "line" : "lines"}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: "4px" }}>
        {f.foot.map((l, i) => (
          <p key={i} style={text(i === 0 ? fitPx(l, 26, FACE_WIDTH) : fitPx(l, 18, FACE_WIDTH, 2), { fontWeight: i === 0 ? 700 : 400 })}>
            {l}
          </p>
        ))}
        <p style={text(fitPx(label.code, 18, FACE_WIDTH))}>{label.code}</p>
      </div>
    </div>
  );
}

/**
 * One A6 (4 × 6 inch, portrait) label. Inline styles only: the print station prints it inside an iframe with no
 * Tailwind, and the Labels page and the inbound practice draw the same thing. A label with a face: the big-name layout
 * (a manifest: its table layout). Without one: today's drawing (choice G).
 */
export default function A6Label({ label, onQrLoad }: { label: DrawnLabel; onQrLoad?: () => void }) {
  if (label.face) {
    return label.table ? (
      <ManifestLabel label={label} face={label.face} onQrLoad={onQrLoad} />
    ) : (
      <BigLabel label={label} face={label.face} onQrLoad={onQrLoad} />
    );
  }
  return <ClassicLabel label={label} onQrLoad={onQrLoad} />;
}
```

- [x] **Step 4:** in `ClassicLabel`, change the code line's `fontFamily` from Courier to inherit Arial: remove the `fontFamily` key (codes are never monospace). Then run `npx tsc --noEmit` and `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/labels/A6Label.tsx"`.

## Task 4: Labels page: desk stacks, pigeonholes, Test print

**Files:** Modify `labels/page.tsx`.

- [x] **Step 1:** import `{ deskStackFace, pigeonholeFace, sampleLabels } from "@/lib/label-face"`.
- [x] **Step 2:** add to `KINDS`, first in the list:

```ts
  { type: "samples", title: "Test print", note: "One label of each kind with made-up codes (SAMPLE-…): print it on the label printer to check the sizes. Scanning one answers Unknown." },
```

- [x] **Step 3:** in the stacks branch, add `face: deskStackFace(b.code, b.station ?? "", want === "superhero")` to the pushed label. In the crates branch, add `face: pigeonholeFace(c.label, c.station)`.
- [x] **Step 4:** add the samples branch after the crates branch:

```ts
  } else if (kind.type === "samples") {
    for (const s of sampleLabels()) labels.push({ ...s, qr: await qr(s.code) });
  }
```

  Add `"samples"` to the `large` list, so the A4 sheet draws them two to a row.
- [x] **Step 5:** run `npx tsc --noEmit` and `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/labels/page.tsx"`.

## Task 5: The practice label

**Files:** Modify `practice/scripts/PracticeLabel.tsx` and `practice/scripts/inbound.tsx`.

- [x] **Step 1:** in `PracticeLabel`, replace the props `title`, `subtitle` and `lines` with `face: LabelFace` (`import type { LabelFace } from "@/lib/label-face"`), and draw:

```tsx
<A6Label label={{ code, title: face.hero.join(" "), lines: face.foot, face, qr }} />
```

- [x] **Step 2:** in `inbound.tsx`, import `{ stockBoxFace } from "@/lib/label-face"` and pass:

```tsx
<PracticeLabel
  code={PRETEND.newBox}
  face={stockBoxFace({ item: "tshirt", itemName: "T-shirt", size: "M", qty: 50, retail: true, supplierRef: null, buildCode: null })}
  qrText={NEW_PRETEND.code}
/>
```

- [x] **Step 3:** run `npx tsc --noEmit` and `npx eslint --max-warnings=0` on both files. The practice-safety lint rule must still pass.

## Task 6: Whole checks and build

- [x] **Step 1:** run `npx tsc --noEmit` and `npx eslint --max-warnings=0` on every changed file.
- [x] **Step 2:** check LF with Python on every changed file. Expected: no CR anywhere.
- [x] **Step 3:** rerun the Task 1 check. Expected: `label-face: ok`.
- [x] **Step 4:** run `npx next build --webpack > <scratchpad>/build-labels.log`. Expected: exit 0.

## Task 7: Browser checks (read only, `http://localhost:3000`)

- [x] **Step 1:** Labels → Test print → A6 labels: 14 labels.
  - For each label, check in the DOM that no child of `[data-label]` reaches past the page's 4 × 6 box (`scrollHeight <= clientHeight` and `scrollWidth <= clientWidth` on each label page).
  - Screenshot the stock box, location, zone, BIB folder, order box and manifest labels.
- [x] **Step 2:** Labels → Test print → A4 sheet: it draws two to a row, as before.
- [x] **Step 3:** Labels → BIB folders → A6 labels: the real folders draw in the new layout. Spot-check that nothing runs off.
- [x] **Step 4:** `/v` inbound practice (admin preview, `?as=inbound`), step 2 at 390 px: the label draws at 70 %, with no sideways scroll.
- [x] **Step 5:** no console errors. Nothing is printed and no print job is made.

## Task 8: Commit and push (after the user's yes)

- [x] **Step 1:** `git fetch`, then commit:
  - `src/lib/label-face.ts`, `src/lib/inventory-shared.ts`, `src/lib/inventory.ts`, `src/lib/corporate.ts`;
  - the A6Label, Labels page, PracticeLabel and inbound files;
  - `docs/readable-labels-design.md`, `docs/readable-labels-plan.md`, `docs/corporate-collected-whatsapp-plan.md`.

  The message ends with the Co-Authored-By line. Rebase onto `origin/main` if it moved, then push.
- [x] **Step 2:** wait for the Vercel deploy to be READY. Live check: `/admin/labels?type=samples&format=a6` draws, with no console errors.

## Task 9: The user's checks

- [ ] **Step 1:** reload the print station page on P1, open Labels → Test print → A6 labels, and print them on the label printer. Judge them on paper, from about 1.5 m away.
- [ ] **Step 2:** scan two of them with a phone, for example at the Inbound put-away screen. Expected: "Unknown …", and nothing changes.

---

## Progress

| Date | Step | Result |
|---|---|---|
| 13 Dec 2026 | Plan written | approved by the user |
| 13 Dec 2026 | Tasks 1–6 | check failed first (module missing), then `label-face: ok`; tsc, eslint clean; LF; `next build --webpack` exit 0 |
| 13 Dec 2026 | Task 7 | 14 samples (A6): nothing past the 4 × 6 box; A4 sheet draws as before; 58 real BIB folder labels (A6): none past the box; inbound practice step 2 at 390 px: label drawn, no sideways scroll; no console errors; print jobs unchanged (2 + 3 + 18 waiting) |
| 13 Dec 2026 | Task 8 | rebased onto 7ac9aa9, PUSHED dd8ad7c; Vercel deploy READY; live Test print (A6): 14 labels, none past the 4 × 6 box, no console errors |
