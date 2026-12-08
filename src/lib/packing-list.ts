/*
 * The supplier's packing list (0050, choice G): a CSV or Excel file read in the browser, one row per box size.
 * Browser only: SheetJS is loaded on demand, so the inbound screen stays light until a file is chosen. kit_inbound_list
 * checks every row in its own words ("Row 3: unknown item "cap""); this file only finds the columns.
 */

import type { InboundRowIn } from "@/lib/inventory-shared";

type Column = "item" | "size" | "qty" | "boxes" | "ref";

/** Header names, compared in lower case with letters and digits only ("Qty per box" = "qtyperbox"). */
const HEADERS: Record<Column, string[]> = {
  item: ["item", "items", "product"],
  size: ["size"],
  qty: ["qty", "quantity", "qtyperbox", "quantityperbox", "perbox"],
  boxes: ["boxes", "boxcount", "noofboxes", "numberofboxes"],
  ref: ["ref", "box", "boxno", "boxnumber", "supplierbox", "supplierboxno", "supplierboxnumber"],
};

const key = (s: unknown) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** "1,000" (Excel's formatted text) → "1000"; "50.00" → "50". Anything else is sent as is for the function to refuse. */
const whole = (s: string) => s.replace(/[,\s]/g, "").replace(/\.0+$/, "");

/** At most what kit_inbound_list takes. */
export const PACKING_LIST_MAX_ROWS = 300;

export interface PackingList {
  rows: InboundRowIn[];
  error: string | null;
}

/** The first sheet's rows under its header row. row = the file's line number, so a refusal points at the right line. */
export async function readPackingList(file: File): Promise<PackingList> {
  let grid: unknown[][];
  try {
    const XLSX = await import("xlsx");
    const csv = file.name.toLowerCase().endsWith(".csv");
    const book = csv ? XLSX.read(await file.text(), { type: "string" }) : XLSX.read(await file.arrayBuffer(), { type: "array" });
    const sheet = book.Sheets[book.SheetNames[0]];
    grid = sheet ? XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false, blankrows: true }) : [];
  } catch {
    return { rows: [], error: "Couldn't read that file: choose a .csv or .xlsx packing list" };
  }

  const filled = (r: unknown[] | undefined) => (r ?? []).some((c) => String(c ?? "").trim() !== "");
  const headerAt = grid.findIndex(filled);
  if (headerAt < 0) return { rows: [], error: "The file is empty" };

  const col: Partial<Record<Column, number>> = {};
  grid[headerAt].forEach((h, i) => {
    const k = key(h);
    for (const c of Object.keys(HEADERS) as Column[]) if (col[c] === undefined && HEADERS[c].includes(k)) col[c] = i;
  });
  for (const c of ["item", "qty"] as const) {
    if (col[c] === undefined) return { rows: [], error: `No "${c}" column: the header row needs item, size, qty, boxes` };
  }

  const cell = (r: unknown[], c: Column) => (col[c] === undefined ? "" : String(r[col[c]] ?? "").trim().slice(0, 60));
  const rows: InboundRowIn[] = [];
  for (let i = headerAt + 1; i < grid.length; i++) {
    const r = grid[i];
    if (!filled(r)) continue;
    rows.push({
      row: String(i + 1),
      item: cell(r, "item"),
      size: cell(r, "size"),
      qty: whole(cell(r, "qty")),
      boxes: whole(cell(r, "boxes")),
      ref: cell(r, "ref"),
    });
  }
  if (rows.length === 0) return { rows: [], error: "No rows under the header" };
  if (rows.length > PACKING_LIST_MAX_ROWS) return { rows: [], error: `At most ${PACKING_LIST_MAX_ROWS} rows at a time` };
  return { rows, error: null };
}

/** The template: the header and two example rows (a mixed-size carton is one row per size). */
export function packingListTemplate(): string {
  return ["item,size,qty,boxes,ref", "T-shirt,M,50,4,S-17", "Bottle,,100,2,S-18", ""].join("\n");
}
