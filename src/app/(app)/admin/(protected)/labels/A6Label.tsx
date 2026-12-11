import type { CSSProperties } from "react";
import type { LabelData } from "@/lib/inventory-shared";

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
export type DrawnLabel = Pick<LabelData, "code" | "title" | "subtitle" | "lines" | "qr" | "table">;

/** Table rows a manifest shows before "+ 3 more lines". */
const TABLE_ROWS = 8;

const cell: CSSProperties = { padding: "0.03in 0.04in", borderBottom: "1px solid #000", fontSize: "12pt", lineHeight: 1.2 };

/**
 * A manifest (0047): the company and box top left, a smaller QR (the manifest's code) top right, the contents as a
 * table in the middle, the total, who packed it and when at the bottom.
 */
function ManifestLabel({ label, onQrLoad }: { label: DrawnLabel; onQrLoad?: () => void }) {
  const rows = label.table ?? [];
  const shown = rows.slice(0, TABLE_ROWS);
  const more = rows.length - shown.length;
  return (
    <div style={{ ...page, alignItems: "stretch", justifyContent: "flex-start", gap: "0.12in" }} data-label={label.code}>
      <div style={{ display: "flex", gap: "0.12in", alignItems: "flex-start" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ ...title, fontSize: "20pt", textAlign: "left" }}>{label.title}</p>
          {label.subtitle && <p style={{ ...line, textAlign: "left", whiteSpace: "normal", fontSize: "12pt", marginTop: "0.06in" }}>{label.subtitle}</p>}
          <p style={{ ...line, textAlign: "left", fontWeight: 700, marginTop: "0.06in" }}>Manifest</p>
        </div>
        <div style={{ flexShrink: 0, textAlign: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={label.qr} alt={label.code} onLoad={onQrLoad} style={{ width: "1.8in", height: "1.8in", display: "block" }} />
          <p style={{ margin: 0, fontFamily: "'Courier New', Courier, monospace", fontSize: "10pt", fontWeight: 700, whiteSpace: "nowrap" }}>
            {label.code}
          </p>
        </div>
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse", flex: 1, alignSelf: "stretch" }}>
        <thead>
          <tr>
            <th style={{ ...cell, textAlign: "left", borderBottom: "2px solid #000" }}>Item</th>
            <th style={{ ...cell, textAlign: "left", borderBottom: "2px solid #000" }}>Size</th>
            <th style={{ ...cell, textAlign: "right", borderBottom: "2px solid #000" }}>Qty</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(([item, size, qty], i) => (
            <tr key={i}>
              <td style={cell}>{item}</td>
              <td style={cell}>{size}</td>
              <td style={{ ...cell, textAlign: "right", fontWeight: 700 }}>{qty}</td>
            </tr>
          ))}
          {more > 0 && (
            <tr>
              <td colSpan={3} style={{ ...cell, borderBottom: 0 }}>
                + {more} more {more === 1 ? "line" : "lines"}
              </td>
            </tr>
          )}
          {/* Takes the rest of the height, so the footer sits at the bottom. */}
          <tr style={{ height: "100%" }}>
            <td colSpan={3} />
          </tr>
        </tbody>
      </table>
      <div style={{ width: "100%" }}>
        {label.lines.map((l, i) => (
          <p key={i} style={{ ...line, textAlign: "left", fontWeight: i === 0 ? 700 : 400, fontSize: i === 0 ? "16pt" : "12pt" }}>
            {l}
          </p>
        ))}
      </div>
    </div>
  );
}

/**
 * One A6 (4 × 6 inch, portrait) label. Inline styles only: the print station prints it inside an iframe with no
 * Tailwind, and the Labels page prints the same thing. Black on white. Top: the title (up to 2 lines). Middle: the
 * QR, about 3.2 inches. Under it: the code, large. Bottom: the lines.
 */
export default function A6Label({ label, onQrLoad }: { label: DrawnLabel; onQrLoad?: () => void }) {
  if (label.table) return <ManifestLabel label={label} onQrLoad={onQrLoad} />;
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
          fontFamily: "'Courier New', Courier, monospace",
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
