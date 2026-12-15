import type { StockBox } from "@/lib/expo";
import type { BibFolder, StockLine, TshirtCode, Unfiled } from "@/lib/inventory";
import { retailRow, retailState, type RetailBoard } from "@/lib/inventory-shared";

/** The Overview tab's four figures (spec 4.1). Pure: the page passes what it loaded. */
export interface OverviewFigures {
  /** Kits made for Retail against the expo need; null before migration 0050. */
  kits: { made: number; need: number; state: string } | null;
  /** Desk and floor boxes (T-M, A-0) below their alert level. */
  low: { count: number; total: number; codes: string[] };
  /** Stock boxes made but not put away, and BIB files in no BIB box (0063). */
  waiting: { boxes: number; folders: number };
  /** What has no code yet: "T-shirt M", and "SUPERHERO BIB" when the event has child runners and it isn't learned. */
  learn: string[];
}

export function overviewFigures(d: {
  retail: RetailBoard | null;
  desk: StockBox[];
  stock: StockLine[];
  folders: BibFolder[];
  /** BIBs in no file yet, per race (0065): SUPERHERO counts child runners not filed yet. */
  unfiled: Unfiled[];
  codes: TshirtCode[];
  heroCode: string | null;
}): OverviewFigures {
  const kit = d.retail ? retailRow(d.retail, "kit", null) : undefined;
  const made = kit?.have ?? 0;
  const need = kit?.need ?? 0;
  const low = d.desk.filter((b) => b.count < b.threshold);
  // 0065: the event has child runners when a SUPERHERO file is filled or SUPERHERO BIBs wait for a file.
  const hasHero = d.folders.some((f) => f.hero) || d.unfiled.some((u) => u.race === "SUPERHERO" && u.n > 0);
  return {
    kits: d.retail ? { made, need, state: retailState({ need, have: made }).text } : null,
    low: { count: low.length, total: d.desk.length, codes: low.map((b) => b.code) },
    waiting: {
      boxes: d.stock.reduce((n, s) => n + s.waitingBoxes, 0),
      folders: d.folders.filter((f) => !f.box && !f.location).length,
    },
    learn: [...d.codes.filter((c) => !c.code).map((c) => `T-shirt ${c.size}`), ...(hasHero && !d.heroCode ? ["SUPERHERO BIB"] : [])],
  };
}

/** "6 stock boxes · 2 BIB files", "1 stock box", "All put away". */
export function waitingText(w: OverviewFigures["waiting"]): string {
  const parts = [
    w.boxes > 0 ? `${w.boxes} stock ${w.boxes === 1 ? "box" : "boxes"}` : "",
    w.folders > 0 ? `${w.folders} BIB ${w.folders === 1 ? "file" : "files"}` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "All put away";
}
