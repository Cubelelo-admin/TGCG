import "server-only";
import QRCode from "qrcode";
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";

/*
 * BIB file spine strips (16 Dec), for the print shop: the same sheet as the one printed for FA-1 to FE-12. Strips of
 * 25.5 × 6 cm, 6 to a 18 × 12 in sheet, each with a 3 mm bleed; crop marks (solid) and fold marks (dashed) outside it.
 * Across a strip: 0.6 cm flap | 2.1 cm spine | 3.3 cm front. Flap, spine and the BIB FILE band in the series colour;
 * the code turned on the spine (top and bottom); the series letters and number big on the white front; the QR (the
 * code) at the bottom.
 */

const CM = 72 / 2.54;
const IN = 72;
const W = 18 * IN;
const H = 12 * IN;
const SW = 6 * CM;
const SL = 25.5 * CM;
const FOLDS = [0.6 * CM, 2.7 * CM];
const PER_SHEET = 6;
const BL = 0.3 * CM;
const PITCH = SW + 2 * BL;
/** Helvetica Bold's cap height, in em. */
const CAP = 0.718;

/** A colour per series letter (FA red … FE purple, as printed), then on round. ink: 1 = white text on it, 0 = black. */
const COLOURS: { name: string; rgb: [number, number, number]; ink: 0 | 1 }[] = [
  { name: "Red", rgb: [0.84, 0.16, 0.16], ink: 1 },
  { name: "Blue", rgb: [0.12, 0.37, 0.82], ink: 1 },
  { name: "Green", rgb: [0.16, 0.6, 0.29], ink: 1 },
  { name: "Yellow", rgb: [0.98, 0.78, 0.0], ink: 0 },
  { name: "Purple", rgb: [0.48, 0.25, 0.71], ink: 1 },
  { name: "Orange", rgb: [0.96, 0.5, 0.1], ink: 0 },
  { name: "Teal", rgb: [0.0, 0.55, 0.55], ink: 1 },
  { name: "Pink", rgb: [0.91, 0.35, 0.6], ink: 1 },
  { name: "Brown", rgb: [0.5, 0.3, 0.15], ink: 1 },
  { name: "Grey", rgb: [0.45, 0.45, 0.45], ink: 1 },
];
const colourOf = (letter: string) => COLOURS[(letter.charCodeAt(0) - 65) % COLOURS.length];

const BLACK = rgb(0, 0, 0);
const WHITE = rgb(1, 1, 1);
const gray = (g: number) => rgb(g, g, g);

/** The QR as solid runs of modules (no hairline seams between squares). */
function drawQr(page: PDFPage, code: string, x: number, y: number, size: number) {
  const m = QRCode.create(code, { errorCorrectionLevel: "M" }).modules;
  const n = m.size;
  const u = size / n;
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (m.get(r, c)) {
        const start = c;
        while (c < n && m.get(r, c)) c++;
        page.drawRectangle({ x: x + start * u, y: y + (n - 1 - r) * u, width: (c - start) * u, height: u + 0.01, color: BLACK });
      } else c++;
    }
  }
}

/** Text reading bottom to top, centred on (cx, cy). */
function turned(page: PDFPage, font: PDFFont, text: string, cx: number, cy: number, size: number, color: RGB) {
  const w = font.widthOfTextAtSize(text, size);
  page.drawText(text, { x: cx + (CAP * size) / 2, y: cy - w / 2, size, font, color, rotate: degrees(90) });
}

/** Upright characters one under another; top = the top of the first capital. Returns the next top. */
function stacked(page: PDFPage, font: PDFFont, chars: string[], cx: number, top: number, size: number, pitch: number, color: RGB) {
  let y = top;
  for (const ch of chars) {
    if (ch !== " ") page.drawText(ch, { x: cx - font.widthOfTextAtSize(ch, size) / 2, y: y - CAP * size, size, font, color });
    y -= pitch;
  }
  return y;
}

function strip(page: PDFPage, font: PDFFont, x: number, y0: number, code: string) {
  const [series, num] = code.split("-");
  const c = colourOf(series[1]);
  const fill = rgb(...c.rgb);
  const ink = c.ink ? WHITE : BLACK;
  const q = 2.4 * CM;
  const fcx = x + (FOLDS[1] + SW) / 2;
  // flap + spine (bleed left, top and bottom), and the band behind BIB FILE (bleed top and right)
  page.drawRectangle({ x: x - BL, y: y0 - BL, width: FOLDS[1] + BL, height: SL + 2 * BL, color: fill });
  page.drawRectangle({ x: x + FOLDS[1], y: y0 + SL - 9 * CM, width: SW - FOLDS[1] + BL, height: 9 * CM + BL, color: fill });
  // light dotted fold lines along the strip
  for (const f of FOLDS) {
    page.drawLine({ start: { x: x + f, y: y0 }, end: { x: x + f, y: y0 + SL }, thickness: 0.3, color: gray(0.75), dashArray: [1, 2] });
  }
  // spine: the code at the top and at the bottom
  const scx = x + (FOLDS[0] + FOLDS[1]) / 2;
  turned(page, font, code, scx, y0 + SL - 3.2 * CM, 40, ink);
  turned(page, font, code, scx, y0 + 3.2 * CM, 40, ink);
  // front: BIB / FILE stacked on the band, then F, A and the number big, then the QR
  let top = y0 + SL - 1.1 * CM;
  top = stacked(page, font, [..."BIB"], fcx, top, 24, 0.95 * CM, ink);
  top -= 0.75 * CM;
  top = stacked(page, font, [..."FILE"], fcx, top, 24, 0.95 * CM, ink);
  top -= 0.9 * CM;
  top = stacked(page, font, [...series], fcx, top, 66, 2.3 * CM, BLACK);
  stacked(page, font, [num], fcx, top, 66, 2.3 * CM, BLACK);
  drawQr(page, code, fcx - q / 2, y0 + 1.1 * CM, q);
}

/** Crop marks (solid) at every cut line and fold marks (dashed), all outside the bleed. */
function marks(page: PDFPage, x0: number, y0: number, n: number) {
  const gap = BL + 0.15 * CM;
  const len = 0.6 * CM;
  const starts = Array.from({ length: n }, (_, i) => x0 + i * PITCH);
  const line = (x1: number, y1: number, x2: number, y2: number, dashed = false) =>
    page.drawLine({
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      thickness: 0.5,
      color: dashed ? gray(0.4) : BLACK,
      ...(dashed ? { dashArray: [2, 2] } : {}),
    });
  for (const sx of starts) {
    for (const x of [sx, sx + SW]) {
      line(x, y0 + SL + gap, x, y0 + SL + gap + len);
      line(x, y0 - gap, x, y0 - gap - len);
    }
    for (const f of FOLDS) {
      line(sx + f, y0 + SL + gap, sx + f, y0 + SL + gap + len, true);
      line(sx + f, y0 - gap, sx + f, y0 - gap - len, true);
    }
  }
  const left = starts[0];
  const right = starts[starts.length - 1] + SW;
  for (const y of [y0, y0 + SL]) {
    line(left - gap, y, left - gap - len, y);
    line(right + gap, y, right + gap + len, y);
  }
}

/** The spine sheet PDF for these file codes (FA-1 …), 6 strips a sheet, in order. */
export async function spineSheetPdf(codes: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const plain = await doc.embedFont(StandardFonts.Helvetica);
  const title = codes.length ? `BIB file spine labels ${codes[0]} to ${codes[codes.length - 1]}` : "BIB file spine labels";
  doc.setTitle(title);
  const letters = [...new Set(codes.map((c) => c[1]))];
  const legend = letters.map((l) => `F${l} ${colourOf(l).name}`).join(", ");
  const sheets: string[][] = [];
  for (let i = 0; i < codes.length; i += PER_SHEET) sheets.push(codes.slice(i, i + PER_SHEET));
  const x0 = (W - PER_SHEET * PITCH) / 2 + BL;
  const y0 = (H - SL) / 2;
  sheets.forEach((sheet, i) => {
    const page = doc.addPage([W, H]);
    sheet.forEach((code, j) => strip(page, font, x0 + j * PITCH, y0, code));
    marks(page, x0, y0, sheet.length);
    page.drawText(
      `BIB file spine labels  |  sheet ${i + 1} of ${sheets.length}  |  ${sheet[0]} to ${sheet[sheet.length - 1]}  |  ${legend}  |  ` +
        "strip 25.5 x 6 cm + 3 mm bleed  |  cut on solid marks, fold on dashed (0.6 | 2.1 | 3.3 cm)  |  print at 100%, no scaling",
      { x: x0 - BL, y: y0 - 1.6 * CM, size: 7, font: plain, color: gray(0.35) },
    );
  });
  return doc.save();
}
