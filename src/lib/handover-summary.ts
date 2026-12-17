import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { createServiceClient } from "@/lib/supabase/server";
import { SIZES } from "@/lib/inventory-shared";
import { allRows } from "@/lib/inventory";
import { loadCorpShorts } from "@/lib/corporate";
import { boxLines } from "@/lib/corporate-handover";
import { CORP_ITEM_ORDER, boxLineText, corpItemText, fmt, type CorpItem, type CorpShort } from "@/lib/corporate-shared";

/*
 * The handover summary (17 Dec): one PDF per corporate order listing every box handed over so far, part by part, the
 * items ordered against those handed over, and the shorts. The desk shows a QR of its link after each sign-off, for
 * the receiver to scan and download; the Corporate page links it too.
 * The link (handover-summary-link.ts) needs no sign-in.
 * Companies, order and box codes, items, sizes, quantities, BIB runs and receiver names: no runner details, no mobiles.
 */

/* ------------------------------------------------------------------ Data */

const IST = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const ist = (iso: string | Date) => IST.format(typeof iso === "string" ? new Date(iso) : iso);

const sizeRank = (s: string | null) => (s ? SIZES.indexOf(s as (typeof SIZES)[number]) : -1);
const itemRank = (i: string) => CORP_ITEM_ORDER.indexOf(i as CorpItem);

type LineRow = {
  box_id: string;
  item: CorpItem;
  size: string | null;
  qty: number;
  bib_from: number | null;
  bib_to: number | null;
};

export interface HandoverSummary {
  event: string;
  company: string;
  code: string;
  complete: boolean;
  boxesTotal: number;
  /** separately: BIBs (or SUPERHERO BIBs) handed over outside the app: the task is done with nothing packed. */
  items: {
    what: string;
    ordered: number;
    handed: number;
    toCome: number;
    separately: boolean;
  }[];
  parts: {
    no: number;
    at: string;
    receiver: string;
    check: string;
    boxes: number;
  }[];
  boxes: { code: string; part: number; contents: string }[];
  shorts: string[];
}

function shortLine(s: CorpShort): string {
  const what = `${fmt(s.qty)} × ${corpItemText(s.item as CorpItem, s.size)}`;
  const state =
    s.status === "open"
      ? "open"
      : s.status === "closed"
        ? `closed${s.closedReason ? `: ${s.closedReason}` : ""}`
        : s.taskStatus === "done"
          ? "topped up"
          : "top-up being packed";
  return `${what} · ${state}${s.note ? ` · ${s.note}` : ""}`;
}

/** What the PDF shows; null for an order that isn't corporate (or doesn't exist). */
export async function loadHandoverSummary(orderId: string): Promise<HandoverSummary | null> {
  const supabase = createServiceClient();
  const { data: o } = await supabase
    .from("kit_orders")
    .select("id, event_id, code, kit_group, status, kind")
    .eq("id", orderId)
    .maybeSingle();
  if (!o || o.kind !== "corporate" || o.status === "cancelled") return null;

  const [{ data: ev }, tasks, needs, boxes, parts, shorts] = await Promise.all([
    supabase.from("events").select("name").eq("id", o.event_id).maybeSingle(),
    allRows<{ kind: string; status: string }>("summary tasks", (from, to) =>
      supabase.from("kit_tasks").select("kind, status").eq("order_id", o.id).order("id").range(from, to)
    ),
    allRows<{ item: CorpItem; size: string | null; qty: number }>("summary needs", (from, to) =>
      supabase.from("kit_order_needs").select("item, size, qty").eq("order_id", o.id).order("id").range(from, to)
    ),
    allRows<{
      id: string;
      code: string;
      box_no: number;
      status: string;
      handover_id: string | null;
    }>("summary boxes", (from, to) =>
      supabase
        .from("kit_boxes")
        .select("id, code, box_no, status, handover_id")
        .eq("order_id", o.id)
        .order("box_no")
        .range(from, to)
    ),
    allRows<{
      id: string;
      handed_at: string;
      receiver_name: string;
      verified_by: "otp" | "override" | null;
      box_count: number;
    }>("summary parts", (from, to) =>
      supabase
        .from("kit_handovers")
        .select("id, handed_at, receiver_name, verified_by, box_count")
        .eq("order_id", o.id)
        .order("handed_at")
        .range(from, to)
    ),
    loadCorpShorts([o.id]),
  ]);

  const out = boxes.filter((b) => b.status === "handed_over");
  const outIds = new Set(out.map((b) => b.id));
  const allLines =
    boxes.length === 0
      ? []
      : await allRows<LineRow>("summary lines", (from, to) =>
          supabase
            .from("kit_box_lines")
            .select("box_id, item, size, qty, bib_from, bib_to")
            .in(
              "box_id",
              boxes.map((b) => b.id)
            )
            .order("id")
            .range(from, to)
        );
  const lines = allLines.filter((l) => outIds.has(l.box_id));
  // BIBs handed over outside the app (17 Dec): the item's task is done and none of it was packed into a box.
  const separately = (item: CorpItem) =>
    (item === "bib" || item === "superhero") &&
    tasks.some((t) => t.kind === item && t.status === "done") &&
    tasks.every((t) => t.kind !== item || t.status === "done" || t.status === "cancelled") &&
    !allLines.some((l) => l.item === item);

  // A row per item, and per size for T-shirts; BIB as one row.
  const rows = new Map<string, { item: CorpItem; size: string | null; ordered: number; handed: number }>();
  const row = (item: CorpItem, size: string | null) => {
    const sz = item === "tshirt" ? size : null;
    const k = `${item}|${sz ?? ""}`;
    const r = rows.get(k) ?? { item, size: sz, ordered: 0, handed: 0 };
    rows.set(k, r);
    return r;
  };
  for (const n of needs) row(n.item, n.size).ordered += n.qty;
  for (const l of lines) row(l.item, l.size).handed += l.qty;

  const partNo = new Map(parts.map((p, i) => [p.id, i + 1]));
  const items = [...rows.values()]
    .sort((a, b) => itemRank(a.item) - itemRank(b.item) || sizeRank(a.size) - sizeRank(b.size))
    .map((r) => {
      const apart = separately(r.item);
      return {
        what: corpItemText(r.item, r.size),
        ordered: r.ordered,
        handed: r.handed,
        toCome: apart ? 0 : Math.max(r.ordered - r.handed, 0),
        separately: apart,
      };
    });

  return {
    event: (ev?.name as string | undefined) ?? "",
    company: o.kit_group as string,
    code: o.code as string,
    complete: o.status === "fulfilled",
    boxesTotal: boxes.length,
    items,
    parts: parts.map((p, i) => ({
      no: i + 1,
      at: ist(p.handed_at),
      receiver: p.receiver_name,
      check: p.verified_by === "otp" ? "WhatsApp code" : p.verified_by === "override" ? "Admin code" : "-",
      boxes: Number(p.box_count),
    })),
    boxes: out.map((b) => ({
      code: b.code,
      part: (b.handover_id && partNo.get(b.handover_id)) || 0,
      contents:
        boxLines(lines.filter((l) => l.box_id === b.id))
          .map(boxLineText)
          .join(", ") || "Empty",
    })),
    shorts: (shorts.get(o.id) ?? []).map(shortLine),
  };
}

/* ------------------------------------------------------------------ PDF */

const PW = 595.28;
const PH = 841.89;
const M = 40;
const INK = rgb(0.1, 0.1, 0.1);
const SOFT = rgb(0.42, 0.42, 0.42);
const RULE = rgb(0.85, 0.85, 0.85);
const BAND = rgb(0.95, 0.95, 0.95);
const GREEN = rgb(0.03, 0.58, 0.33);
const ORANGE = rgb(0.71, 0.33, 0.04);

/** The standard fonts write WinAnsi only: anything else (another script, an emoji) prints as "?". */
const WIN_ANSI_EXTRA = new Set([..."€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ"]);
const safe = (s: string) =>
  [...s.replace(/[\u2010-\u2012]/g, "-").replace(/\u00a0/g, " ")]
    .map((c) => {
      const n = c.codePointAt(0) ?? 63;
      return (n >= 32 && n < 127) || (n >= 160 && n <= 255) || WIN_ANSI_EXTRA.has(c) ? c : "?";
    })
    .join("");

/** Words to lines of at most width; a word longer than a line is cut. */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of safe(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width) {
      line = next;
      continue;
    }
    if (line) out.push(line);
    let w = word;
    while (font.widthOfTextAtSize(w, size) > width) {
      let n = w.length - 1;
      while (n > 1 && font.widthOfTextAtSize(w.slice(0, n), size) > width) n--;
      out.push(w.slice(0, n));
      w = w.slice(n);
    }
    line = w;
  }
  if (line || out.length === 0) out.push(line);
  return out;
}

type Col = { title: string; width: number; align?: "left" | "right" };

/** The summary as an A4 PDF. */
export async function handoverSummaryPdf(s: HandoverSummary, madeAt = new Date()): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(safe(`Handover summary · ${s.company} · ${s.code}`));
  doc.setSubject(safe(s.event));
  doc.setProducer("tgcg.run");
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const plain = await doc.embedFont(StandardFonts.Helvetica);

  let page: PDFPage = doc.addPage([PW, PH]);
  let y = PH - M;

  const text = (t: string, x: number, size: number, font = plain, color = INK) =>
    page.drawText(safe(t), { x, y, size, font, color });

  function newPage() {
    page = doc.addPage([PW, PH]);
    y = PH - M;
    text(`${s.company} · ${s.code} · handover summary (continued)`, M, 9, plain, SOFT);
    y -= 18;
  }
  const ensure = (h: number) => {
    if (y - h < M + 24) newPage();
  };

  // Heading.
  if (s.event) {
    text(s.event, M, 10, plain, SOFT);
    y -= 22;
  }
  text("Kit handover summary", M, 20, bold);
  y -= 26;
  for (const l of wrap(s.company, bold, 16, PW - 2 * M)) {
    text(l, M, 16, bold);
    y -= 20;
  }
  const handed = s.boxes.length;
  text(
    `Order ${s.code} · ${fmt(handed)} of ${fmt(s.boxesTotal)} ${s.boxesTotal === 1 ? "box" : "boxes"} handed over`,
    M,
    11
  );
  y -= 16;
  const toCome = s.items.filter((i) => i.toCome > 0);
  if (s.complete) text("Complete: the order is fully handed over.", M, 11, bold, GREEN);
  else if (handed === 0) text("Nothing handed over yet.", M, 11, bold, ORANGE);
  else
    text(
      `Handed over so far: ${toCome.length ? "some items are still to come" : "the rest is still to come"}.`,
      M,
      11,
      bold,
      ORANGE
    );
  y -= 16;
  text(`Made ${ist(madeAt)} IST`, M, 9, plain, SOFT);
  y -= 26;

  function heading(t: string) {
    ensure(48);
    text(t, M, 13, bold);
    y -= 8;
    page.drawLine({
      start: { x: M, y },
      end: { x: PW - M, y },
      thickness: 1,
      color: INK,
    });
    y -= 16;
  }

  function table(cols: Col[], rows: string[][], size = 10) {
    const pad = 4;
    const lh = size + 3;
    const drawHead = () => {
      ensure(lh + 6 + lh);
      page.drawRectangle({
        x: M,
        y: y - 5,
        width: PW - 2 * M,
        height: lh + 4,
        color: BAND,
      });
      let x = M;
      for (const c of cols) {
        const w = bold.widthOfTextAtSize(c.title, 9);
        text(c.title, c.align === "right" ? x + c.width - pad - w : x + pad, 9, bold, SOFT);
        x += c.width;
      }
      y -= lh + 6;
    };
    drawHead();
    for (const r of rows) {
      const cells = r.map((v, i) => wrap(v, plain, size, cols[i].width - 2 * pad));
      const h = Math.max(...cells.map((c) => c.length)) * lh;
      if (y - h < M + 24) {
        newPage();
        drawHead();
      }
      let x = M;
      cells.forEach((lines, i) => {
        const c = cols[i];
        lines.forEach((l, j) => {
          const w = plain.widthOfTextAtSize(l, size);
          page.drawText(l, {
            x: c.align === "right" ? x + c.width - pad - w : x + pad,
            y: y - j * lh,
            size,
            font: plain,
            color: INK,
          });
        });
        x += c.width;
      });
      y -= h - lh;
      page.drawLine({
        start: { x: M, y: y - 5 },
        end: { x: PW - M, y: y - 5 },
        thickness: 0.5,
        color: RULE,
      });
      y -= lh + 4;
    }
    y -= 10;
  }

  const full = PW - 2 * M;

  heading("Items");
  table(
    [
      { title: "Item", width: full - 3 * 95 },
      { title: "Ordered", width: 95, align: "right" },
      { title: "Handed over", width: 95, align: "right" },
      { title: "Still to come", width: 95, align: "right" },
    ],
    s.items.map((i) => [
      i.what,
      fmt(i.ordered),
      i.separately ? "Separately" : fmt(i.handed),
      i.toCome ? fmt(i.toCome) : "-",
    ])
  );
  const apart = s.items.filter((i) => i.separately).map((i) => i.what);
  if (apart.length > 0) {
    for (const l of wrap(
      `${apart.join(" and ")}: handed over separately, outside the boxes listed below.`,
      plain,
      9,
      full
    )) {
      ensure(14);
      text(l, M, 9, plain, SOFT);
      y -= 13;
    }
    y -= 10;
  }

  heading("Handovers");
  if (s.parts.length === 0) {
    text("No handover yet.", M, 10, plain, SOFT);
    y -= 24;
  } else {
    table(
      [
        { title: "Part", width: 40 },
        { title: "Date and time (IST)", width: 140 },
        { title: "Received by", width: full - 40 - 140 - 100 - 55 },
        { title: "Checked by", width: 100 },
        { title: "Boxes", width: 55, align: "right" },
      ],
      s.parts.map((p) => [String(p.no), p.at, p.receiver, p.check, fmt(p.boxes)])
    );
  }

  heading(`Boxes handed over (${fmt(handed)})`);
  if (s.boxes.length === 0) {
    text("No box handed over yet.", M, 10, plain, SOFT);
    y -= 24;
  } else {
    table(
      [
        { title: "Box", width: 70 },
        { title: "Part", width: 40 },
        { title: "Contents", width: full - 110 },
      ],
      s.boxes.map((b) => [b.code, b.part ? String(b.part) : "-", b.contents])
    );
  }

  if (s.shorts.length > 0) {
    heading("Shorts");
    for (const l of s.shorts.flatMap((t) => wrap(`Short: ${t}`, plain, 10, full))) {
      ensure(14);
      text(l, M, 10);
      y -= 14;
    }
  }

  // Footers.
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const left = safe(`${s.company} · ${s.code}`);
    const right = `Page ${i + 1} of ${pages.length} · tgcg.run`;
    p.drawText(wrap(left, plain, 8, PW / 2)[0], {
      x: M,
      y: M - 14,
      size: 8,
      font: plain,
      color: SOFT,
    });
    p.drawText(right, {
      x: PW - M - plain.widthOfTextAtSize(right, 8),
      y: M - 14,
      size: 8,
      font: plain,
      color: SOFT,
    });
  });

  return doc.save();
}

/** A file name for the download: ASCII letters, digits, spaces and dashes. */
export function summaryFileName(s: Pick<HandoverSummary, "company" | "code">): string {
  const clean = (t: string) =>
    t
      .replace(/[^A-Za-z0-9 -]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  return `Handover summary - ${clean(s.company) || "order"} - ${clean(s.code)}.pdf`;
}
