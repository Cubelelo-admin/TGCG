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
export type DrawnLabel = Pick<LabelData, "code" | "title" | "subtitle" | "lines" | "qr">;

/**
 * One A6 (4 × 6 inch, portrait) label. Inline styles only: the print station prints it inside an iframe with no
 * Tailwind, and the Labels page prints the same thing. Black on white. Top: the title (up to 2 lines). Middle: the
 * QR, about 3.2 inches. Under it: the code, large. Bottom: the lines.
 */
export default function A6Label({ label, onQrLoad }: { label: DrawnLabel; onQrLoad?: () => void }) {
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
