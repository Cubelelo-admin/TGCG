import { Fragment, type CSSProperties } from "react";
import type { LabelData } from "@/lib/inventory-shared";
import { FACE_WIDTH, FOOT_WIDTH, fitPx, type LabelFace } from "@/lib/label-face";

/** The A6 page rule: one 4 × 6 inch label per page, no margin. Several labels: a page break between each (A6_LIST_CSS). */
export const A6_PAGE_CSS = "@page { size: 4in 6in; margin: 0 } html, body { margin: 0; padding: 0; background: #fff }";
/** Wrap each label in .a6-item inside .a6-list: a new page before every label but the first (no blank page at the end). */
export const A6_LIST_CSS = ".a6-list > .a6-item + .a6-item { break-before: page; page-break-before: always }";

const page: CSSProperties = {
  boxSizing: "border-box",
  width: "4in",
  height: "6in",
  padding: "0.22in 0.25in",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "space-between",
  background: "#fff",
  color: "#000",
  fontFamily: "Arial, Helvetica, sans-serif",
  overflow: "hidden",
};

const title: CSSProperties = {
  width: "100%",
  margin: 0,
  fontSize: "26pt",
  fontWeight: 700,
  lineHeight: 1.1,
  textAlign: "center",
  // Up to 2 lines, then cut.
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
  wordBreak: "break-word",
};

const line: CSSProperties = {
  width: "100%",
  margin: 0,
  fontSize: "13pt",
  lineHeight: 1.25,
  textAlign: "center",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

/** What a label draws: a print job's LabelData, or one of the Labels page's older kinds. */
export type DrawnLabel = Pick<LabelData, "code" | "title" | "subtitle" | "lines" | "qr" | "table" | "face">;

/**
 * Today's drawing, for a label with no face (choice G): the title (up to 2 lines) at the top, the QR (about 3.2
 * inches) in the middle, the code under it, the lines at the bottom.
 */
function ClassicLabel({ label, onQrLoad }: { label: DrawnLabel; onQrLoad?: () => void }) {
  return (
    <div style={page} data-label={label.code}>
      <div style={{ width: "100%" }}>
        <p style={title}>{label.title}</p>
        {label.subtitle && <p style={{ ...line, fontSize: "15pt", marginTop: "0.04in" }}>{label.subtitle}</p>}
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={label.qr} alt={label.code} onLoad={onQrLoad} style={{ width: "3.2in", height: "3.2in", display: "block" }} />
      <p
        style={{
          margin: 0,
          fontSize: "28pt",
          fontWeight: 700,
          letterSpacing: "0.02em",
          lineHeight: 1,
          whiteSpace: "nowrap",
        }}
      >
        {label.code}
      </p>
      <div style={{ width: "100%" }}>
        {label.lines.map((l, i) => (
          <p key={i} style={{ ...line, fontWeight: i === 0 ? 600 : 400 }}>
            {l}
          </p>
        ))}
      </div>
    </div>
  );
}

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
  // A split name (a location's): both lines at the size the longer one needs.
  const heroPx = f.heroSame ? Math.min(...f.hero.map((h) => fitPx(h, f.heroMax, FACE_WIDTH, lines))) : null;
  // The code under the QR is left out when the big text already is the code (split over lines, too).
  const codeShown = label.code !== f.hero[0] && label.code.replace(/\s+/g, "") !== f.hero.join("").replace(/\s+/g, "");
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
          <p style={text(heroPx ?? fitPx(h, f.heroMax, FACE_WIDTH, lines), { lineHeight: lines > 1 ? 1.02 : 0.9 })}>{h}</p>
        </Fragment>
      ))}
      {f.sub && <p style={text(fitPx(f.sub, 32, FACE_WIDTH))}>{f.sub}</p>}
      {f.note && <p style={text(fitPx(f.note, 22, FACE_WIDTH, 2), { fontWeight: 400 })}>{f.note}</p>}
      <div style={{ display: "flex", gap: "16px", alignItems: "flex-end", marginTop: "auto" }}>
        <Qr label={label} size={QR_PX} onQrLoad={onQrLoad} />
        <div style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: 0 }}>
          {codeShown && <p style={text(fitPx(label.code, 26, FOOT_WIDTH))}>{label.code}</p>}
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
        {label.code !== f.hero[0] && <p style={text(fitPx(label.code, 18, FACE_WIDTH))}>{label.code}</p>}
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
