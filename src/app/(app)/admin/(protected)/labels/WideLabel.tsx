import type { CSSProperties } from "react";
import type { LabelData } from "@/lib/inventory-shared";
import { fitPx, type LabelFace } from "@/lib/label-face";

/*
 * Landscape labels (16 Dec): every label is drawn 6 × 4 in. The label printer still takes a 4 × 6 in portrait page, so
 * in print the drawing turns 90° inside it (LABEL_PAGE_CSS): the printer gets the page it always had, and the sticker
 * reads landscape once turned. On screen it shows the right way round. Inline styles only: the print station prints
 * it inside an iframe with no Tailwind; the Labels page and the practice screens draw the same thing.
 */

/**
 * The page rule: one 4 × 6 in page per label, no margin; in print the 6 × 4 drawing turns to fit it. Backgrounds print
 * (17 Dec): Chrome leaves them out by default, so a solid band (an order box's company, CORPORATE) printed as white
 * text on white paper, nothing to see.
 */
export const LABEL_PAGE_CSS =
  "@page { size: 4in 6in; margin: 0 } html, body { margin: 0; padding: 0; background: #fff } " +
  "* { -webkit-print-color-adjust: exact; print-color-adjust: exact } " +
  "@media print { .label-sheet { width: 4in !important; height: 6in !important } " +
  ".label-face { transform: translate(4in, 0) rotate(90deg) !important } }";
/** Wrap each label in .label-item inside .label-list: a new page before every label but the first. */
export const LABEL_LIST_CSS = ".label-list > .label-item + .label-item { break-before: page; page-break-before: always }";

/** What a label draws: a print job's LabelData, or one built on the Labels page. */
export type DrawnLabel = Pick<LabelData, "code" | "title" | "subtitle" | "lines" | "qr" | "table" | "face">;

/** qr: the QR with the words beside it (a stock box or a manifest: their own layouts). code: the code alone, very large. */
export type LabelStyle = "qr" | "code";

/** 6 × 4 in, in CSS px (96 per inch), and the margin. */
const W = 576;
const H = 384;
const P = 24;
/** Manifest rows before "+ N more lines". */
const TABLE_ROWS = 7;

const sheet: CSSProperties = {
  position: "relative",
  boxSizing: "border-box",
  width: "6in",
  height: "4in",
  overflow: "hidden",
  background: "#fff",
};

const faceBox: CSSProperties = {
  position: "absolute",
  top: 0,
  left: 0,
  width: "6in",
  height: "4in",
  transformOrigin: "0 0",
  background: "#fff",
  color: "#000",
  fontFamily: "Arial, Helvetica, sans-serif",
  overflow: "hidden",
};

/** Arial / Helvetica Bold letter widths, in em (from the font's metrics): narrow I, 1 and - no longer count as wide. */
const EM_WIDTH: Record<string, number> = {
  ...Object.fromEntries([..."ABCDHKNRU"].map((c) => [c, 0.722])),
  ...Object.fromEntries([..."EPSVXY"].map((c) => [c, 0.667])),
  ...Object.fromEntries([..."FLTZ"].map((c) => [c, 0.611])),
  ...Object.fromEntries([..."GOQ"].map((c) => [c, 0.778])),
  ...Object.fromEntries([..."0123456789J"].map((c) => [c, 0.556])),
  M: 0.833,
  W: 0.944,
  I: 0.278,
  "-": 0.333,
  " ": 0.278,
  "·": 0.278,
  ".": 0.278,
};

/** The size (px) for one line of `text` in `width` px: `max` when it fits; measured letter by letter, 4 % to spare. */
const fitLine = (text: string, max: number, width: number) => {
  const em = [...text.trim()].reduce((sum, c) => sum + (EM_WIDTH[c] ?? (c >= "a" && c <= "z" ? 0.58 : 0.72)), 0);
  return em > 0 ? Math.max(12, Math.floor(Math.min(max, width / (em * 1.04)))) : max;
};

/** A bold line of label text: no margin; it wraps between words and breaks a too-long word rather than running off. */
const text = (size: number, extra: CSSProperties = {}): CSSProperties => ({
  margin: 0,
  fontSize: `${size}px`,
  fontWeight: 700,
  lineHeight: 1.05,
  overflowWrap: "anywhere",
  ...extra,
});

/** The big text: the face's (a Test print label's QR holds SAMPLE-…, its face the real-looking code), else the code. */
const heroText = (label: DrawnLabel) => (label.face ? label.face.hero.join("") : label.code).trim();

/** The code, on one line, or a location's name on two (TSHIRT / XXXL) rather than one small line. */
function heroLines(label: DrawnLabel): string[] {
  const code = heroText(label);
  const at = code.indexOf("-");
  return label.face?.heroSame && at > 0 ? [code.slice(0, at), code.slice(at + 1)] : [code];
}

function Qr({ label, size, left, top, onQrLoad }: { label: DrawnLabel; size: number; left: number; top: number; onQrLoad?: () => void }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={label.qr}
      alt={label.code}
      onLoad={onQrLoad}
      style={{ position: "absolute", left: `${left}px`, top: `${top}px`, width: `${size}px`, height: `${size}px`, display: "block" }}
    />
  );
}

/** RETAIL (outline), CORPORATE or a company (solid). */
function Band({ band, width, max }: { band: NonNullable<LabelFace["band"]>; width: number; max: number }) {
  return (
    <p
      style={text(fitPx(band.text, max, width - 20, 2), {
        alignSelf: "flex-start",
        letterSpacing: "0.04em",
        padding: band.solid ? "6px 10px" : "2px 8px",
        background: band.solid ? "#000" : "#fff",
        color: band.solid ? "#fff" : "#000",
        border: band.solid ? "0" : "4px solid #000",
      })}
    >
      {band.text}
    </p>
  );
}

/** The code alone, as big as fits (two lines for a location's name). */
function CodeOnly({ label }: { label: DrawnLabel }) {
  const lines = heroLines(label);
  const px = Math.min(...lines.map((l) => fitLine(l, lines.length > 1 ? 160 : 300, W - 2 * P)));
  return (
    <div style={{ ...faceBox, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: `${Math.round(px * 0.08)}px` }}>
      {lines.map((l, i) => (
        <p key={i} style={text(px, { lineHeight: 0.95, textAlign: "center", whiteSpace: "nowrap" })}>
          {l}
        </p>
      ))}
    </div>
  );
}

/** The QR (2.8 in) on the left; the heading, the code and one line on the right. */
function QrWords({ label, onQrLoad }: { label: DrawnLabel; onQrLoad?: () => void }) {
  const f = label.face;
  const q = 269;
  const left = 48 + q + 29;
  const width = W - P - left;
  const kicker = f ? (f.kicker ?? f.name ?? "") : label.title;
  const sub = f ? (f.sub ?? f.note ?? "") : label.lines.join(" · ");
  const lines = heroLines(label);
  const heroPx = Math.min(...lines.map((l) => fitLine(l, 150, width)), Math.floor(180 / lines.length));
  return (
    <div style={faceBox}>
      <Qr label={label} size={q} left={48} top={(H - q) / 2} onQrLoad={onQrLoad} />
      <div
        style={{
          position: "absolute",
          left: `${left}px`,
          top: `${P}px`,
          width: `${width}px`,
          height: `${H - 2 * P}px`,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: "10px",
        }}
      >
        {kicker && <p style={text(fitLine(kicker, 28, width * 0.94), { letterSpacing: "0.04em" })}>{kicker}</p>}
        <div>
          {lines.map((l, i) => (
            <p key={i} style={text(heroPx, { lineHeight: 1, whiteSpace: "nowrap" })}>
              {l}
            </p>
          ))}
        </div>
        {sub && <p style={text(fitPx(sub, 17, width, 2, 11))}>{sub}</p>}
      </div>
    </div>
  );
}

/**
 * A box (a stock box, a kit box, an order box; 16 Dec): the top half has the details on the left (band, item, count,
 * where it came from) and the QR on the right; the bottom half has the code across the label.
 */
function BoxLabel({ label, face: f, onQrLoad }: { label: DrawnLabel; face: LabelFace; onQrLoad?: () => void }) {
  const half = H / 2;
  const q = half - P - 10;
  const width = W - 2 * P - q - 20;
  const subLines = (f.sub ?? "").split(" · ").filter(Boolean);
  const foot = f.foot.join(" · ");
  const code = heroText(label);
  const codePx = fitLine(code, 170, W - 2 * P);
  return (
    <div style={faceBox}>
      <div
        style={{
          position: "absolute",
          left: `${P}px`,
          top: `${P}px`,
          width: `${width}px`,
          height: `${q}px`,
          display: "flex",
          flexDirection: "column",
          gap: "6px",
          overflow: "hidden",
        }}
      >
        {f.band && <Band band={f.band} width={width} max={26} />}
        {subLines.map((l, i) => (
          // An order box's company band can take 2 lines and it has an order line too: its item lines are smaller. A stock
          // box has one line (T-shirt M; no count since 16 Dec): a size bigger.
          <p key={i} style={text(fitLine(l, f.note ? 24 : subLines.length === 1 ? 40 : 34, width))}>
            {l}
          </p>
        ))}
        {f.note && <p style={text(fitPx(f.note, 16, width), { fontWeight: 400 })}>{f.note}</p>}
        {foot && <p style={text(fitPx(foot, 15, width, 2), { fontWeight: 400, lineHeight: 1.2 })}>{foot}</p>}
      </div>
      <Qr label={label} size={q} left={W - P - q} top={P} onQrLoad={onQrLoad} />
      <div style={{ position: "absolute", left: `${P}px`, right: `${P}px`, top: `${half}px`, borderTop: "2px solid #000" }} />
      <div
        style={{
          position: "absolute",
          left: `${P}px`,
          right: `${P}px`,
          top: `${half + 4}px`,
          bottom: `${P - 6}px`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <p style={text(codePx, { lineHeight: 1, whiteSpace: "nowrap" })}>{code}</p>
      </div>
    </div>
  );
}

const cell = (extra: CSSProperties = {}): CSSProperties => ({
  padding: "3px 2px",
  borderBottom: "1px solid #000",
  fontSize: "17px",
  lineHeight: 1.1,
  textAlign: "left",
  ...extra,
});

/** A manifest: company, MF code, where it came from and the QR on the left; the table, the total and who packed it right. */
function ManifestLabel({ label, face: f, onQrLoad }: { label: DrawnLabel; face: LabelFace; onQrLoad?: () => void }) {
  const rows = label.table ?? [];
  const shown = rows.length > TABLE_ROWS ? rows.slice(0, TABLE_ROWS - 1) : rows;
  const more = rows.length - shown.length;
  const lw = 221;
  const q = 163;
  const tx = P + lw + 29;
  const tw = W - P - tx;
  const [total, ...rest] = f.foot;
  return (
    <div style={faceBox}>
      <div style={{ position: "absolute", left: `${P}px`, top: `${P}px`, width: `${lw}px`, display: "flex", flexDirection: "column", gap: "4px" }}>
        {f.name && <p style={text(fitPx(f.name, 22, lw, 2), { lineHeight: 1.1 })}>{f.name}</p>}
        <p style={text(fitLine(f.hero[0] ?? label.code, 44, lw), { lineHeight: 1 })}>{f.hero[0] ?? label.code}</p>
        {f.note && <p style={text(fitPx(f.note, 13, lw, 2), { fontWeight: 400 })}>{f.note}</p>}
      </div>
      <Qr label={label} size={q} left={P} top={H - P - q} onQrLoad={onQrLoad} />
      <div
        style={{
          position: "absolute",
          left: `${tx}px`,
          top: `${P}px`,
          width: `${tw}px`,
          height: `${H - 2 * P}px`,
          display: "flex",
          flexDirection: "column",
          gap: "8px",
        }}
      >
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
        {total && <p style={text(fitPx(total, 24, tw))}>{total}</p>}
        <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: "2px" }}>
          {rest.map((l, i) => (
            <p key={i} style={text(fitPx(l, 13, tw, 2), { fontWeight: 400 })}>
              {l}
            </p>
          ))}
          {label.code !== f.hero[0] && <p style={text(fitPx(label.code, 13, tw))}>{label.code}</p>}
        </div>
      </div>
    </div>
  );
}

/**
 * One landscape label (6 × 4 in on screen; turned inside a 4 × 6 in page in print). A manifest and a box (one with a
 * band: stock, kit and order boxes) have their own layouts; every other label: the QR with its words, or the code alone.
 */
export default function WideLabel({ label, style = "qr", onQrLoad }: { label: DrawnLabel; style?: LabelStyle; onQrLoad?: () => void }) {
  const f = label.face;
  let inner;
  if (style === "code") inner = <CodeOnly label={label} />;
  else if (f && label.table) inner = <ManifestLabel label={label} face={f} onQrLoad={onQrLoad} />;
  else if (f?.band) inner = <BoxLabel label={label} face={f} onQrLoad={onQrLoad} />;
  else inner = <QrWords label={label} onQrLoad={onQrLoad} />;
  return (
    <div className="label-sheet" style={sheet} data-label={label.code}>
      <div className="label-face" style={faceBox}>
        {inner}
      </div>
    </div>
  );
}
