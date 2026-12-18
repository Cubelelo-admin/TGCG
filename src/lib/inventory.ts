import "server-only";
import QRCode from "qrcode";
import { createServiceClient } from "@/lib/supabase/server";
import {
  INV_ITEMS,
  ITEM_NAME,
  KIT_PARTS,
  SIZES,
  fileHolds,
  kitPicks,
  type KitCanMake,
  type KitPickBox,
  type KitPart,
  type InvItem,
  type KitBuild,
  type LabelData,
  type PrintJobState,
  type PrintKind,
  type RetailBoard,
  type StockItem,
} from "@/lib/inventory-shared";
import { bibBoxFace, folderFace, kitQrFace, locationFace, stockBoxFace, zoneFace } from "@/lib/label-face";
import { DESK_KIT, bibFileOk, codeKind, codeSort, itemHome } from "@/lib/codes";

/*
 * Read side of the inventory (0046). Writes go through the 0046 functions (/api/admin/kit/inventory).
 * Codes, items, sizes, BIB ranges and location names only: inbound and print volunteers see no registrations.
 * Every loader returns empty when a table is missing (before 0046 is applied), as loadStock does.
 */

export type DbError = { code?: string; message?: string } | null;

/** A table or function that isn't there yet (0046 not applied): say nothing, the screens say "Run migration 0046". */
export function quiet(error: DbError, what: string) {
  if (!error) return;
  const missing = ["42P01", "42883", "42703", "PGRST202", "PGRST204", "PGRST205"].includes(error.code ?? "");
  if (!missing) console.error(`${what} failed`, error);
}

/** Every row of a query, past PostgREST's 1000-row cap. Empty on an error. */
export async function allRows<T>(
  what: string,
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: DbError }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) {
      quiet(error, what);
      return [];
    }
    const got = (data ?? []) as T[];
    rows.push(...got);
    if (got.length < 1000) return rows;
  }
}

const sizeRank = (s: string | null) => (s ? SIZES.indexOf(s as (typeof SIZES)[number]) : -1);
const itemRank = (i: string) => INV_ITEMS.indexOf(i as InvItem);

/** True once 0046 is applied: the screens show "Run migration 0046 first" until then. */
export async function inventoryReady(): Promise<boolean> {
  const { error } = await createServiceClient().from("kit_locations").select("id", { head: true, count: "exact" }).limit(1);
  quiet(error, "inventoryReady");
  return !error;
}

/* ------------------------------------------------------------------ items */

export interface InvItemSetup {
  item: InvItem;
  name: string;
  lotSizes: number[];
  weigh: boolean;
  unitG: number | null;
  tolerancePct: number;
  /** 0049 (choice G): the learned SUPERHERO BIB code, on the superhero row only; null otherwise. */
  code: string | null;
}

/** Every item, with the defaults (no lots, no weighing, 2%) for one with no row yet. */
export async function loadInvItems(eventId: string): Promise<InvItemSetup[]> {
  const { data, error } = await createServiceClient()
    .from("kit_inv_items")
    .select("item, lot_sizes, weigh, unit_g, tolerance_pct, code")
    .eq("event_id", eventId);
  quiet(error, "loadInvItems");
  type Row = {
    item: InvItem;
    lot_sizes: number[] | null;
    weigh: boolean;
    unit_g: number | string | null;
    tolerance_pct: number | string;
    code: string | null;
  };
  const byItem = new Map(((data ?? []) as Row[]).map((r) => [r.item, r]));
  return INV_ITEMS.map((item) => {
    const r = byItem.get(item);
    return {
      item,
      name: ITEM_NAME[item],
      lotSizes: (r?.lot_sizes ?? []).map(Number),
      weigh: r?.weigh ?? false,
      unitG: r?.unit_g == null ? null : Number(r.unit_g),
      tolerancePct: r ? Number(r.tolerance_pct) : 2,
      code: r?.code ?? null,
    };
  });
}

/** 0049 (choice G): the event's learned SUPERHERO BIB code (kit_hero_code), or null. null before 0049 too. */
export async function loadHeroCode(eventId: string): Promise<string | null> {
  const { data, error } = await createServiceClient()
    .from("kit_inv_items")
    .select("code")
    .eq("event_id", eventId)
    .eq("item", "superhero")
    .maybeSingle();
  quiet(error, "loadHeroCode");
  return (data as { code: string | null } | null)?.code ?? null;
}

/* ---------------------------------------------------------- T-shirt codes */

export interface TshirtCode {
  size: string;
  /** null = not learned yet. */
  code: string | null;
  learnedBy: string | null;
  learnedAt: string | null;
}

/** One row per size, in size order. */
export async function loadTshirtCodes(eventId: string): Promise<TshirtCode[]> {
  const { data, error } = await createServiceClient()
    .from("kit_tshirt_codes")
    .select("code, size, learned_by, learned_at")
    .eq("event_id", eventId);
  quiet(error, "loadTshirtCodes");
  type Row = { code: string; size: string; learned_by: string | null; learned_at: string };
  const bySize = new Map(((data ?? []) as Row[]).map((r) => [r.size, r]));
  return SIZES.map((size) => {
    const r = bySize.get(size);
    return { size, code: r?.code ?? null, learnedBy: r?.learned_by ?? null, learnedAt: r?.learned_at ?? null };
  });
}

/* -------------------------------------------------------------- locations */

export interface InvLocation {
  code: string;
  name: string;
  /** Stock boxes in store there (status stock). */
  boxes: number;
  /** BIB boxes put away there (0063). */
  bibBoxes: number;
}

type LocationRow = { id: string; code: string; name: string };

async function locationRows(eventId: string): Promise<LocationRow[]> {
  const supabase = createServiceClient();
  return allRows<LocationRow>("loadLocations", (from, to) =>
    supabase.from("kit_locations").select("id, code, name").eq("event_id", eventId).order("code").range(from, to)
  );
}

export async function loadLocations(eventId: string): Promise<InvLocation[]> {
  const supabase = createServiceClient();
  const [locs, boxes, folders] = await Promise.all([
    locationRows(eventId),
    allRows<{ location_id: string }>("loadLocations boxes", (from, to) =>
      supabase
        .from("kit_stock_boxes")
        .select("location_id")
        .eq("event_id", eventId)
        .eq("status", "stock")
        .not("location_id", "is", null)
        .order("id")
        .range(from, to)
    ),
    allRows<{ location_id: string }>("loadLocations bib boxes", (from, to) =>
      supabase
        .from("kit_bib_boxes")
        .select("location_id")
        .eq("event_id", eventId)
        .not("location_id", "is", null)
        .order("code")
        .range(from, to)
    ),
  ]);
  const tally = (rows: { location_id: string }[]) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.location_id, (m.get(r.location_id) ?? 0) + 1);
    return m;
  };
  const b = tally(boxes);
  const f = tally(folders);
  return locs.map((l) => ({ code: l.code, name: l.name, boxes: b.get(l.id) ?? 0, bibBoxes: f.get(l.id) ?? 0 }));
}

/* ------------------------------------------------------------------ zones */

export type ZoneSize = "large" | "medium" | "small";

export interface InvZone {
  code: string;
  sizeTag: ZoneSize;
  /** The corporate order holding it or whose boxes wait in it (0047, choice K); null = none. */
  orderCode: string | null;
  /** No box waits in it and no packing order holds it (kit_corp_zone_free's rule). */
  free: boolean;
}

export async function loadZones(eventId: string): Promise<InvZone[]> {
  const supabase = createServiceClient();
  const [rows, staged] = await Promise.all([
    allRows<{ id: string; code: string; size_tag: ZoneSize; order_id: string | null }>("loadZones", (from, to) =>
      supabase.from("kit_zones").select("id, code, size_tag, order_id").eq("event_id", eventId).order("code").range(from, to)
    ),
    // Boxes waiting in a zone (0047). Before 0047 the column is missing: every zone then reads as free.
    allRows<{ zone_id: string }>("loadZones boxes", (from, to) =>
      supabase
        .from("kit_boxes")
        .select("zone_id")
        .eq("event_id", eventId)
        .eq("status", "staged")
        .not("zone_id", "is", null)
        .order("id")
        .range(from, to)
    ),
  ]);
  const busy = new Set(staged.map((b) => b.zone_id));
  const orderIds = [...new Set(rows.map((r) => r.order_id).filter((id): id is string => Boolean(id)))];
  const orders = new Map<string, { code: string; status: string }>();
  if (orderIds.length > 0) {
    const { data } = await supabase.from("kit_orders").select("id, code, status").in("id", orderIds);
    for (const o of (data ?? []) as { id: string; code: string; status: string }[]) orders.set(o.id, o);
  }
  return rows
    .map((r) => {
      const o = r.order_id ? orders.get(r.order_id) : undefined;
      return {
        code: r.code,
        sizeTag: r.size_tag,
        orderCode: o?.code ?? null,
        free: !busy.has(r.id) && o?.status !== "picking",
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
}

/* ------------------------------------------------------------ BIB folders */

/** The event's BIB folder size (kit_stock_settings.bib_folder_size), 100 when there is no row or before 0046. */
export async function loadBibFolderSize(eventId: string): Promise<number> {
  const { data, error } = await createServiceClient()
    .from("kit_stock_settings")
    .select("bib_folder_size")
    .eq("event_id", eventId)
    .maybeSingle();
  quiet(error, "loadBibFolderSize");
  return (data as { bib_folder_size?: number } | null)?.bib_folder_size ?? 100;
}

/** How many series of BIB files (0069, kit_stock_settings.file_series): 5 = FA–FE. 26 (any) with no row or before 0069. */
export async function loadFileSeries(eventId: string): Promise<number> {
  const { data, error } = await createServiceClient()
    .from("kit_stock_settings")
    .select("file_series")
    .eq("event_id", eventId)
    .maybeSingle();
  // Before 0069 the column is missing: no limit, as then.
  if (error) return 26;
  return (data as { file_series?: number } | null)?.file_series ?? 26;
}

/** BIB files per series (0065, kit_stock_settings.files_per_series): FA-1 … FA-N. 10 with no row or before 0065. */
export async function loadFilesPerSeries(eventId: string): Promise<number> {
  const { data, error } = await createServiceClient()
    .from("kit_stock_settings")
    .select("files_per_series")
    .eq("event_id", eventId)
    .maybeSingle();
  quiet(error, "loadFilesPerSeries");
  return (data as { files_per_series?: number } | null)?.files_per_series ?? 10;
}

/** A filled BIB file (0065): what Fill a file put in it, its BIB box and where that is. */
export interface BibFolder {
  code: string;
  /** "42K", "21K", "10K", "6K", "Other", or "SUPERHERO". */
  race: string;
  hero: boolean;
  first: number | null;
  last: number | null;
  /** "BIB 42001–42100" or "SUPERHERO". */
  holds: string;
  /** Paid BIBs in its range now (a SUPERHERO file: the typed count). */
  bibs: number;
  expo: number;
  corporate: number;
  /** The count Fill a file saved. */
  filled: number;
  filledBy: string | null;
  filledAt: string | null;
  /** The BIB box it is in (0063), null = not put in one yet. */
  box: string | null;
  /** Where its box is. null = not put away yet. */
  location: string | null;
  locationCode: string | null;
}

export interface BibBox {
  code: string;
  location: string | null;
  /** The files in it, in file order. */
  files: string[];
}

/** BIBs not in a file yet (0065, kit_bib_unfiled): per race with some, and SUPERHERO always. */
export interface Unfiled {
  race: string;
  n: number;
}

type FolderListRow = { code: string; bibs: number; expo: number; corporate: number; categories: string[] | null };
type FillRow = {
  code: string;
  race: string;
  first_bib: number | null;
  last_bib: number | null;
  count: number;
  filled_by: string | null;
  filled_at: string;
};

async function folderList(eventId: string): Promise<FolderListRow[]> {
  const { data, error } = await createServiceClient().rpc("kit_bib_folder_list", { p_event_id: eventId });
  quiet(error, "kit_bib_folder_list");
  return (data ?? []) as FolderListRow[];
}

async function fillRows(eventId: string): Promise<FillRow[]> {
  const supabase = createServiceClient();
  return allRows<FillRow>("fillRows", (from, to) =>
    supabase
      .from("kit_bib_file_fills")
      .select("code, race, first_bib, last_bib, count, filled_by, filled_at")
      .eq("event_id", eventId)
      .order("code")
      .range(from, to)
  );
}

/** The BIBs not in a file yet, per race (0065). Empty before 0065. */
export async function loadUnfiled(eventId: string): Promise<Unfiled[]> {
  const { data, error } = await createServiceClient().rpc("kit_bib_unfiled", { p_event_id: eventId });
  quiet(error, "kit_bib_unfiled");
  return ((data ?? []) as { race: string; n: number }[]).map((u) => ({ race: u.race, n: Number(u.n) }));
}

type BibBoxRow = { code: string; location_id: string | null };

/** The BIB boxes that have held a file or been put away (0063). */
async function bibBoxRows(eventId: string): Promise<BibBoxRow[]> {
  const supabase = createServiceClient();
  return allRows<BibBoxRow>("bibBoxRows", (from, to) =>
    supabase.from("kit_bib_boxes").select("code, location_id").eq("event_id", eventId).order("code").range(from, to)
  );
}

type PlacedFile = { code: string; location_id: string | null; bib_box: string | null };

async function placedFiles(eventId: string): Promise<PlacedFile[]> {
  const supabase = createServiceClient();
  return allRows<PlacedFile>("placedFiles", (from, to) =>
    supabase.from("kit_bib_folders").select("code, location_id, bib_box").eq("event_id", eventId).order("code").range(from, to)
  );
}

/** Every filled file (0065), in series order, with its BIB box and where that is. */
export async function loadBibFolders(eventId: string): Promise<BibFolder[]> {
  const [list, fills, placed, boxes, locs] = await Promise.all([
    folderList(eventId),
    fillRows(eventId),
    placedFiles(eventId),
    bibBoxRows(eventId),
    locationRows(eventId),
  ]);
  const fill = new Map(fills.map((f) => [f.code, f]));
  const at = new Map(placed.map((p) => [p.code, p]));
  const boxAt = new Map(boxes.map((b) => [b.code, b.location_id]));
  const loc = new Map(locs.map((l) => [l.id, l]));
  return list
    .map((f): BibFolder => {
      const x = fill.get(f.code);
      const hero = x?.race === "SUPERHERO";
      const first = x?.first_bib ?? null;
      const last = x?.last_bib ?? null;
      const p = at.get(f.code);
      const box = p?.bib_box ?? null;
      const l = loc.get((box ? boxAt.get(box) : p?.location_id) ?? "");
      return {
        code: f.code,
        race: f.categories?.[0] ?? "",
        hero,
        first,
        last,
        holds: fileHolds({ hero, first, last }),
        bibs: f.bibs,
        expo: f.expo,
        corporate: f.corporate,
        filled: x?.count ?? f.bibs,
        filledBy: x?.filled_by ?? null,
        filledAt: x?.filled_at ?? null,
        box,
        location: l?.code ?? null,
        locationCode: l?.code ?? null,
      };
    })
    .sort((a, b) => codeSort(a.code, b.code));
}

/** The BIB boxes (0063): where each is and the files in it. */
export async function loadBibBoxes(eventId: string): Promise<BibBox[]> {
  const [boxes, placed, locs] = await Promise.all([bibBoxRows(eventId), placedFiles(eventId), locationRows(eventId)]);
  const loc = new Map(locs.map((l) => [l.id, l.code]));
  return boxes
    .map((b) => ({
      code: b.code,
      location: b.location_id ? (loc.get(b.location_id) ?? null) : null,
      files: placed.filter((p) => p.bib_box === b.code).map((p) => p.code).sort(codeSort),
    }))
    .sort((a, b) => codeSort(a.code, b.code));
}

/* ------------------------------------------------------------ stock boxes */

/** A put-away stock box at a location that isn't its own (0070): switched Retail ↔ Corporate after put away. */
/** A stock box in store or waiting to be put away: what is in it now (Storage → Locations opens a location's boxes). */
export interface StoreBox {
  code: string;
  item: StockItem;
  size: string | null;
  qtyIn: number;
  qtyLeft: number;
  retail: boolean;
  /** Its location's code; null = not put away yet. */
  location: string | null;
  madeAt: string;
  putAwayAt: string | null;
}

/** Every stock box with something in it (status stock), in code order. */
export async function loadStoreBoxes(eventId: string): Promise<StoreBox[]> {
  const supabase = createServiceClient();
  type Row = {
    code: string;
    item: StockItem;
    size: string | null;
    qty_in: number;
    qty_left: number;
    for_expo: boolean;
    location_id: string | null;
    created_at: string;
    put_away_at: string | null;
  };
  const [rows, locs] = await Promise.all([
    allRows<Row>("loadStoreBoxes", (from, to) =>
      supabase
        .from("kit_stock_boxes")
        .select("code, item, size, qty_in, qty_left, for_expo, location_id, created_at, put_away_at")
        .eq("event_id", eventId)
        .eq("status", "stock")
        .order("code")
        .order("id")
        .range(from, to)
    ),
    locationRows(eventId),
  ]);
  const loc = new Map(locs.map((l) => [l.id, l.code]));
  return rows
    .map((r) => ({
      code: r.code,
      item: r.item,
      size: r.size,
      qtyIn: r.qty_in,
      qtyLeft: r.qty_left,
      retail: r.for_expo,
      location: r.location_id ? (loc.get(r.location_id) ?? null) : null,
      madeAt: r.created_at,
      putAwayAt: r.put_away_at,
    }))
    .sort((a, b) => codeSort(a.code, b.code));
}

/** One line of a box's history (kit_log): made, put away, moved, corrected… */
export interface BoxEvent {
  at: string;
  action: string;
  detail: string | null;
  /** Who, without the mail domain. */
  by: string;
}

/** A box's history, oldest first (the last 50 lines). */
export async function loadBoxHistory(eventId: string, code: string): Promise<BoxEvent[]> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("kit_log")
    .select("created_at, action, detail, actor")
    .eq("event_id", eventId)
    .eq("box_code", code.trim().toUpperCase())
    .order("created_at", { ascending: false })
    .limit(50);
  quiet(error, "loadBoxHistory");
  return ((data ?? []) as { created_at: string; action: string; detail: string | null; actor: string | null }[])
    .map((r) => ({ at: r.created_at, action: r.action, detail: r.detail, by: (r.actor ?? "").split("@")[0] }))
    .reverse();
}

/** A stock box made and not put away yet, and the location it goes to (null: any). */
export interface NotPutAway {
  code: string;
  home: string | null;
}

/** Every stock box not put away yet, made on any phone, in code order (Put away lists them so none is forgotten). */
export async function loadNotPutAway(eventId: string): Promise<NotPutAway[]> {
  return (await loadWaitingStockBoxes(eventId)).map((b) => ({ code: b.code, home: itemHome(b.item, b.size, b.retail) }));
}

export interface ToMove {
  code: string;
  /** Where it is now. */
  at: string;
  /** Where it goes: KIT-PREP for a Retail kit part, BAG for a Corporate bag… */
  home: string;
}

/** The boxes to move (0070), in code order: Put away lists them; the same two scans move each. [] on a read error. */
export async function loadToMove(eventId: string): Promise<ToMove[]> {
  const supabase = createServiceClient();
  const [boxes, locs] = await Promise.all([
    supabase
      .from("kit_stock_boxes")
      .select("code, item, size, for_expo, location_id")
      .eq("event_id", eventId)
      .eq("status", "stock")
      .not("location_id", "is", null),
    locationRows(eventId),
  ]);
  quiet(boxes.error, "loadToMove");
  if (boxes.error) return [];
  const loc = new Map(locs.map((l) => [l.id, l.code]));
  const out: ToMove[] = [];
  for (const b of (boxes.data ?? []) as { code: string; item: string; size: string | null; for_expo: boolean; location_id: string }[]) {
    const at = loc.get(b.location_id);
    const home = itemHome(b.item, b.size, b.for_expo);
    if (at && home && at !== home) out.push({ code: b.code, at, home });
  }
  return out.sort((a, b) => codeSort(a.code, b.code));
}

export type StockBoxStatus = "stock" | "whole" | "empty";

export interface StockLine {
  item: StockItem;
  name: string;
  /** T-shirts only. */
  size: string | null;
  /** Put away (has a location) and status stock: what pickers can take. */
  storeBoxes: number;
  storeQty: number;
  /** Made but not put away yet. */
  waitingBoxes: number;
  waitingQty: number;
  wholeBoxes: number;
  emptyBoxes: number;
  /** 0050 (choice A): of the boxes in store and waiting, the Retail ones (for the expo), and their count. */
  retailBoxes: number;
  retailQty: number;
}

/** Per item and size (sizes in order): in store, waiting to be put away, gone out whole, empty; Retail apart. */
export async function loadStockSummary(eventId: string): Promise<StockLine[]> {
  const supabase = createServiceClient();
  type Row = { item: StockItem; size: string | null; qty_left: number; status: StockBoxStatus; location_id: string | null; for_expo: boolean };
  const rows = await allRows<Row>("loadStockSummary", (from, to) =>
    supabase
      .from("kit_stock_boxes")
      .select("item, size, qty_left, status, location_id, for_expo")
      .eq("event_id", eventId)
      .order("id")
      .range(from, to)
  );
  const lines = new Map<string, StockLine>();
  for (const r of rows) {
    const key = `${r.item}|${r.size ?? ""}`;
    const l = lines.get(key) ?? {
      item: r.item,
      name: ITEM_NAME[r.item] ?? r.item,
      size: r.size,
      storeBoxes: 0,
      storeQty: 0,
      waitingBoxes: 0,
      waitingQty: 0,
      wholeBoxes: 0,
      emptyBoxes: 0,
      retailBoxes: 0,
      retailQty: 0,
    };
    if (r.status === "stock" && r.for_expo) {
      l.retailBoxes += 1;
      l.retailQty += r.qty_left;
    }
    if (r.status === "whole") l.wholeBoxes += 1;
    else if (r.status === "empty") l.emptyBoxes += 1;
    else if (r.location_id) {
      l.storeBoxes += 1;
      l.storeQty += r.qty_left;
    } else {
      l.waitingBoxes += 1;
      l.waitingQty += r.qty_left;
    }
    lines.set(key, l);
  }
  return [...lines.values()].sort((a, b) => itemRank(a.item) - itemRank(b.item) || sizeRank(a.size) - sizeRank(b.size));
}

export interface StockBoxDetail {
  code: string;
  item: StockItem;
  size: string | null;
  qtyIn: number;
  qtyLeft: number;
  status: StockBoxStatus;
  /** 0050 (choice A): Retail (for the expo) or Corporate. A kit box is always Retail. */
  retail: boolean;
  /** 0050 (choice G): the supplier's box number from the packing list, or null. */
  supplierRef: string | null;
  /** 0050 (choice J): the kit build (MK-) a kit box came from, or null. */
  buildCode: string | null;
  /**
   * 0050 (choice E): something was taken from it, or a picker or kit build counts from it now. Only an unopened box
   * moves between Retail and Corporate (kit_stock_box_retail's rule).
   */
  opened: boolean;
  /** null = not put away yet. */
  location: string | null;
  locationCode: string | null;
}

/** One stock box with its location (the inbound Correct and Put away tabs). null = no such box in this event. */
export async function loadStockBox(eventId: string, code: string): Promise<StockBoxDetail | null> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("kit_stock_boxes")
    .select("id, code, item, size, qty_in, qty_left, status, location_id, for_expo, supplier_ref, build_id")
    .eq("event_id", eventId)
    .eq("code", code.trim().toUpperCase())
    .maybeSingle();
  quiet(error, "loadStockBox");
  if (!data) return null;
  const b = data as {
    id: string;
    code: string;
    item: StockItem;
    size: string | null;
    qty_in: number;
    qty_left: number;
    status: StockBoxStatus;
    location_id: string | null;
    for_expo: boolean | null;
    supplier_ref: string | null;
    build_id: string | null;
  };
  const head = { head: true, count: "exact" } as const;
  const [l, build, lines, buildLines, packing, building] = await Promise.all([
    b.location_id ? supabase.from("kit_locations").select("code, name").eq("id", b.location_id).maybeSingle() : null,
    b.build_id ? supabase.from("kit_kit_builds").select("code").eq("id", b.build_id).maybeSingle() : null,
    supabase.from("kit_box_lines").select("id", head).eq("stock_box_id", b.id),
    supabase.from("kit_kit_build_lines").select("id", head).eq("stock_box_id", b.id),
    supabase.from("kit_boxes").select("id", head).eq("source_id", b.id).eq("status", "open"),
    supabase.from("kit_kit_builds").select("id", head).eq("source_id", b.id).eq("status", "open"),
  ]);
  const loc = (l?.data as { code: string; name: string } | null) ?? null;
  return {
    code: b.code,
    item: b.item,
    size: b.size,
    qtyIn: b.qty_in,
    qtyLeft: b.qty_left,
    status: b.status,
    retail: b.for_expo === true,
    supplierRef: b.supplier_ref ?? null,
    buildCode: (build?.data as { code: string } | null)?.code ?? null,
    opened: [lines, buildLines, packing, building].some((r) => (r.count ?? 0) > 0),
    location: loc?.name ?? null,
    locationCode: loc?.code ?? null,
  };
}

/** What a stock box's label needs (choice F). */
export interface StockBoxLabelInfo {
  code: string;
  item: string;
  size: string | null;
  qtyLeft: number;
  retail: boolean;
  supplierRef: string | null;
  buildCode: string | null;
}

/** Stock boxes not put away yet, in code order (the Labels page's A4 sheet / A6 labels). */
export async function loadWaitingStockBoxes(eventId: string): Promise<StockBoxLabelInfo[]> {
  const supabase = createServiceClient();
  type Row = {
    code: string;
    item: StockItem;
    size: string | null;
    qty_left: number;
    for_expo: boolean;
    supplier_ref: string | null;
    build_id: string | null;
  };
  const [rows, builds] = await Promise.all([
    allRows<Row>("loadWaitingStockBoxes", (from, to) =>
      supabase
        .from("kit_stock_boxes")
        .select("code, item, size, qty_left, for_expo, supplier_ref, build_id")
        .eq("event_id", eventId)
        .eq("status", "stock")
        .is("location_id", null)
        .order("code")
        .range(from, to)
    ),
    allRows<{ id: string; code: string }>("loadWaitingStockBoxes builds", (from, to) =>
      supabase.from("kit_kit_builds").select("id, code").eq("event_id", eventId).order("code").range(from, to)
    ),
  ]);
  const buildCode = new Map(builds.map((x) => [x.id, x.code]));
  return rows.map((r) => ({
    code: r.code,
    item: r.item,
    size: r.size,
    qtyLeft: r.qty_left,
    retail: r.for_expo === true,
    supplierRef: r.supplier_ref ?? null,
    buildCode: r.build_id ? (buildCode.get(r.build_id) ?? null) : null,
  }));
}

/* ------------------------------------------------------------- Retail (0050) */

/** The Retail board (kit_retail_board). null = before 0050, or a server error (logged): the screens say so. */
export async function loadRetailBoard(eventId: string): Promise<RetailBoard | null> {
  const { data, error } = await createServiceClient().rpc("kit_retail_board", { p_event_id: eventId });
  quiet(error, "kit_retail_board");
  return error ? null : ((data as RetailBoard | null) ?? null);
}

/**
 * The volunteer's open kit build (kit_kit_build_state), or null: none open, or before 0050. With `picks`: for every
 * part still short, the Retail boxes to take it from, last in first out (kitPicks). A failed read leaves picks out.
 */
export async function loadKitBuild(eventId: string, email: string): Promise<KitBuild | null> {
  const supabase = createServiceClient();
  const { data, error } = await supabase.rpc("kit_kit_build_state", { p_event_id: eventId, p_actor: email });
  quiet(error, "kit_kit_build_state");
  const build = error ? null : ((data as KitBuild | null) ?? null);
  if (!build) return null;
  const short = KIT_PARTS.filter((p) => (build.counts[p] ?? 0) < build.qty);
  if (short.length === 0) return build;
  const boxes = await supabase
    .from("kit_stock_boxes")
    .select("code, item, qty_in, qty_left, location_id, put_away_at")
    .eq("event_id", eventId)
    .in("item", short)
    .eq("for_expo", true)
    .eq("status", "stock")
    .gt("qty_left", 0)
    .not("location_id", "is", null);
  quiet(boxes.error, "loadKitBuild boxes");
  if (boxes.error) return build;
  const rows = (boxes.data ?? []) as {
    code: string;
    item: string;
    qty_in: number;
    qty_left: number;
    location_id: string;
    put_away_at: string | null;
  }[];
  const ids = [...new Set(rows.map((r) => r.location_id))];
  const places = ids.length
    ? await supabase.from("kit_locations").select("id, name").in("id", ids)
    : { data: [] as { id: string; name: string }[], error: null };
  quiet(places.error, "loadKitBuild locations");
  const where = new Map(((places.data ?? []) as { id: string; name: string }[]).map((l) => [l.id, l.name]));
  const picks: Partial<Record<KitPart, ReturnType<typeof kitPicks>>> = {};
  for (const p of short) {
    const mine: KitPickBox[] = rows
      .filter((r) => r.item === p)
      .map((r) => ({
        code: r.code,
        location: where.get(r.location_id) ?? "",
        qtyIn: r.qty_in,
        qtyLeft: r.qty_left,
        putAwayAt: r.put_away_at,
      }));
    picks[p] = kitPicks(build.qty - (build.counts[p] ?? 0), mine, codeSort);
  }
  return { ...build, picks };
}

/**
 * How many kits can be started now (Make kits: never more than the scarcest part). Per part: the Retail boxes put away
 * (what pickers of kit parts take from) less what the open builds still need, since what they took is already off the
 * boxes. null = a read failed (the start is then refused).
 */
export async function loadKitCanMake(eventId: string): Promise<KitCanMake | null> {
  const supabase = createServiceClient();
  const [boxes, builds] = await Promise.all([
    supabase
      .from("kit_stock_boxes")
      .select("item, qty_left")
      .eq("event_id", eventId)
      .in("item", [...KIT_PARTS])
      .eq("for_expo", true)
      .eq("status", "stock")
      .gt("qty_left", 0)
      .not("location_id", "is", null),
    supabase.from("kit_kit_builds").select("id, qty").eq("event_id", eventId).eq("status", "open"),
  ]);
  quiet(boxes.error, "loadKitCanMake boxes");
  quiet(builds.error, "loadKitCanMake builds");
  if (boxes.error || builds.error) return null;
  const open = (builds.data ?? []) as { id: string; qty: number }[];
  const lines = open.length
    ? await supabase.from("kit_kit_build_lines").select("build_id, item, qty").in("build_id", open.map((b) => b.id))
    : { data: [] as { build_id: string; item: string; qty: number }[], error: null };
  quiet(lines.error, "loadKitCanMake lines");
  if (lines.error) return null;
  const free = Object.fromEntries(KIT_PARTS.map((p) => [p, 0])) as Record<KitPart, number>;
  for (const b of (boxes.data ?? []) as { item: KitPart; qty_left: number }[]) free[b.item] += b.qty_left;
  const taken = (lines.data ?? []) as { build_id: string; item: string; qty: number }[];
  for (const b of open) {
    for (const p of KIT_PARTS) {
      const got = taken.filter((l) => l.build_id === b.id && l.item === p).reduce((s, l) => s + l.qty, 0);
      free[p] -= Math.max(0, b.qty - got);
    }
  }
  for (const p of KIT_PARTS) free[p] = Math.max(0, free[p]);
  const short = KIT_PARTS.reduce((a, p) => (free[p] < free[a] ? p : a), KIT_PARTS[0] as KitPart);
  return { max: free[short], free, short };
}

/* ---------------------------------------------------------- print station */

/** Seen within this long = online (the station polls every 2 s). */
const ONLINE_MS = 10_000;

export interface PrintStationInfo {
  name: string;
  lastSeenAt: string;
  online: boolean;
}

/** Online stations first, then by name. */
export async function loadPrintStations(eventId: string): Promise<PrintStationInfo[]> {
  const { data, error } = await createServiceClient()
    .from("kit_print_stations")
    .select("name, last_seen_at")
    .eq("event_id", eventId);
  quiet(error, "loadPrintStations");
  const now = Date.now();
  return ((data ?? []) as { name: string; last_seen_at: string }[])
    .map((s) => ({ name: s.name, lastSeenAt: s.last_seen_at, online: now - Date.parse(s.last_seen_at) < ONLINE_MS }))
    .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name, "en", { numeric: true }));
}

export interface PrintJobInfo {
  id: string;
  ref: string;
  kind: PrintKind;
  status: PrintJobState;
  sentAt: string;
  printedAt: string | null;
}

/** The jobs a phone sent (its status lines). Ids of another event are simply not found. */
export async function loadPrintJobs(eventId: string, ids: string[]): Promise<PrintJobInfo[]> {
  if (ids.length === 0) return [];
  const { data, error } = await createServiceClient()
    .from("kit_print_jobs")
    .select("id, ref, kind, status, sent_at, printed_at")
    .eq("event_id", eventId)
    .in("id", ids);
  quiet(error, "loadPrintJobs");
  return ((data ?? []) as { id: string; ref: string; kind: PrintKind; status: PrintJobState; sent_at: string; printed_at: string | null }[]).map(
    (j) => ({ id: j.id, ref: j.ref, kind: j.kind, status: j.status, sentAt: j.sent_at, printedAt: j.printed_at })
  );
}

/** The station's recent jobs (its screen), newest first. */
export async function loadStationJobs(eventId: string, station: string, limit = 10): Promise<PrintJobInfo[]> {
  const { data, error } = await createServiceClient()
    .from("kit_print_jobs")
    .select("id, ref, kind, status, sent_at, printed_at")
    .eq("event_id", eventId)
    .eq("station", station)
    .eq("status", "printed")
    .order("printed_at", { ascending: false })
    .limit(limit);
  quiet(error, "loadStationJobs");
  return ((data ?? []) as { id: string; ref: string; kind: PrintKind; status: PrintJobState; sent_at: string; printed_at: string | null }[]).map(
    (j) => ({ id: j.id, ref: j.ref, kind: j.kind, status: j.status, sentAt: j.sent_at, printedAt: j.printed_at })
  );
}

/* ----------------------------------------------------------------- labels */

/** 600 px: sharp at about 3 inches on the 4 × 6 label. */
export const labelQr = (text: string) => QRCode.toDataURL(text, { margin: 1, width: 600, errorCorrectionLevel: "M" });

/** Makes a label's QR: labelQr for A6, a smaller one for an A4 sticker sheet. */
type Qr = (text: string) => Promise<string>;

/* The label builders: the print station (labelFor) and the Labels page use the same words. */

export async function locationLabel(l: { code: string; name: string }, qr: Qr = labelQr): Promise<LabelData> {
  return { code: l.code, kind: "location", title: l.code, lines: ["Location"], face: locationFace(l.code), qr: await qr(l.code) };
}

export async function zoneLabel(z: { code: string; sizeTag: string }, qr: Qr = labelQr): Promise<LabelData> {
  const tag = z.sizeTag.charAt(0).toUpperCase() + z.sizeTag.slice(1);
  return { code: z.code, kind: "zone", title: "Zone", lines: [tag], face: zoneFace(z.code, z.sizeTag), qr: await qr(z.code) };
}

/** A blank BIB file label (0065, choice H): the code very large; Fill a file decides what it holds. */
export async function folderLabel(code: string, qr: Qr = labelQr): Promise<LabelData> {
  return { code, kind: "bib_folder", title: code, lines: ["BIB file", "Fill it on Inbound"], face: folderFace(code), qr: await qr(code) };
}

/** A BIB box (0063): BIB-1 to BIB-999 print without a row. `files`: the files kept in it (0069), in file order. */
export async function bibBoxLabel(code: string, qr: Qr = labelQr, files: string[] = []): Promise<LabelData> {
  const face = bibBoxFace(code, files);
  return { code, kind: "bib_box", title: code, lines: ["BIB box", ...(files.length ? [face.sub ?? ""] : [])], face, qr: await qr(code) };
}

/** The common kit QR (DESK-KIT, 0079): one copy per desk, scanned once per kit at handover. */
export async function kitQrLabel(qr: Qr = labelQr): Promise<LabelData> {
  return {
    code: DESK_KIT,
    kind: "kit_qr",
    title: DESK_KIT,
    lines: ["Kit QR · every desk", "Scan once per kit at handover"],
    face: kitQrFace(DESK_KIT),
    qr: await qr(DESK_KIT),
  };
}

/**
 * A stock box (choice F): RETAIL or CORPORATE (the volunteers shelve by it), `T-shirt M` (no count since 16 Dec: it goes
 * stale), then `Stock box` and `Supplier box 17` when the packing list gave one. A kit box: RETAIL, `Kits`, `Kit box · MK-0004`.
 */
export async function stockBoxLabel(b: StockBoxLabelInfo, qr: Qr = labelQr): Promise<LabelData> {
  const lines =
    b.item === "kit"
      ? [b.buildCode ? `Kit box · ${b.buildCode}` : "Kit box"]
      : ["Stock box", ...(b.supplierRef ? [`Supplier box ${b.supplierRef}`] : [])];
  return {
    code: b.code,
    kind: "stock_box",
    title: b.code,
    subtitle: b.retail || b.item === "kit" ? "RETAIL" : "CORPORATE",
    lines,
    face: stockBoxFace({
      code: b.code,
      item: b.item,
      itemName: ITEM_NAME[b.item as InvItem] ?? b.item,
      size: b.size,
      retail: b.retail,
      supplierRef: b.supplierRef,
      buildCode: b.buildCode,
    }),
    qr: await qr(b.code),
  };
}

/** The label a print job draws, from its code alone. null = no such code in this event (or a kind not printed yet). */
export async function labelFor(eventId: string, kind: PrintKind, ref: string): Promise<LabelData | null> {
  const code = ref.trim().toUpperCase();
  const supabase = createServiceClient();
  switch (kind) {
    case "stock_box": {
      const b = await loadStockBox(eventId, code);
      return b ? stockBoxLabel(b) : null;
    }
    case "location": {
      const { data } = await supabase.from("kit_locations").select("code, name").eq("event_id", eventId).eq("code", code).maybeSingle();
      return data ? locationLabel(data as { code: string; name: string }) : null;
    }
    case "zone": {
      const { data } = await supabase.from("kit_zones").select("code, size_tag").eq("event_id", eventId).eq("code", code).maybeSingle();
      const z = data as { code: string; size_tag: string } | null;
      return z ? zoneLabel({ code: z.code, sizeTag: z.size_tag }) : null;
    }
    case "bib_folder":
      return bibFileOk(code, await loadFilesPerSeries(eventId), await loadFileSeries(eventId)) ? folderLabel(code) : null;
    case "bib_box": {
      if (codeKind(code) !== "bib_box") return null;
      const box = (await loadBibBoxes(eventId)).find((b) => b.code === code);
      return bibBoxLabel(code, labelQr, box?.files ?? []);
    }
    case "kit_qr":
      return code === DESK_KIT ? kitQrLabel() : null;
    case "order_box":
    case "manifest": {
      // Corporate packing (0047). Loaded on demand: lib/corporate imports this file.
      const { manifestLabel, orderBoxLabel } = await import("@/lib/corporate");
      return kind === "order_box" ? orderBoxLabel(eventId, code) : manifestLabel(eventId, code);
    }
    default:
      return null;
  }
}
