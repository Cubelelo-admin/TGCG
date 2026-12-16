import { NextResponse } from "next/server";
import { z } from "zod";
import { asAdmin, getAdminSession, levelRefusal, type AdminRole } from "@/lib/admin-auth";
import { needEdit, needView, type ActionRule } from "@/lib/access";
import { createServiceClient } from "@/lib/supabase/server";
import {
  inventoryReady,
  labelFor,
  loadHeroCode,
  loadBibBoxes,
  loadBibFolderSize,
  loadBibFolders,
  loadFileSeries,
  loadFilesPerSeries,
  loadInvItems,
  loadKitBuild,
  loadBoxHistory,
  loadKitCanMake,
  loadLocations,
  loadNotPutAway,
  loadPrintJobs,
  loadPrintStations,
  loadRetailBoard,
  loadStationJobs,
  loadStockBox,
  loadStockSummary,
  loadTshirtCodes,
  loadToMove,
  loadZones,
} from "@/lib/inventory";
import { KIT_PART_MANY, type LabelData, type PrintKind } from "@/lib/inventory-shared";
import { bibFileOk, codeKind, fileRange, isKitBox, isOldCode, itemHome, KIT_BOXES_ONLY, OLD_LABEL } from "@/lib/codes";

export const runtime = "nodejs";

/*
 * Inventory, Part 1 (0046; docs/inventory-and-corporate-orders-plan-part1.md, Task 5).
 * Setup (items, T-shirt codes, locations, zones, BIB folder size): admins. Inbound (make stock boxes, put away or
 * move, look up, correct): inbound volunteers and admins. The print station (take, done): print volunteers and
 * admins. Stations and job status: also pickers (they print order boxes in Part 2).
 * Part 2 (0047): stock-create takes For expo (T-shirts); stock-expo sets or clears it on a box (inbound, admins).
 * Child runners (0049): hero-learn stores the event's SUPERHERO BIB code (admins); inv-setup returns it as heroCode.
 * Stock for 17 Dec (0050; docs/stock-for-17-dec-plan.md, Task 4): retail-board, inbound-list (typed or a packing
 * list, with a dry run) and the kit-build-* steps: inbound volunteers and admins. stock-retail (move a box between
 * Retail and Corporate) and retail-spare: admins. stock-create now goes through kit_inbound_list (Retail is marked by
 * the need, so its forExpo is ignored); stock-expo (0047's T-shirt flag) is for admins only and no screen calls it.
 * The actor is always the signed-in email, never the body. The 0046 functions decide every business rule: the
 * schemas below only check shapes, so a refusal comes back in the function's own words (200 {ok:false, message}).
 * Kits role (0064; docs/kits-role-plan.md choices A, C, D): Make kits left Inbound. kits volunteers make kits, look up
 * and put away kit boxes (KIT-n) and reprint their labels (kitsRefusal); inbound volunteers no longer make kits.
 * Series BIB files (0065; docs/superhero-files-plan.md choices A, B, C, E): file-fill saves what a file holds (first
 * and last BIB, or a SUPERHERO count): inbound volunteers, admins, staff with Inventory Edit; files-per-series: admins.
 * stock-lookup answers a file with its fill (or "empty"). The spare Other folders setting (other-folders) went.
 * No runner data leaves here: codes, items, sizes, BIB ranges and location names only.
 */

const uuid = z.string().uuid();
const eventId = uuid;
const code = z.string().trim().min(1).max(60);
const station = z.string().trim().min(1).max(20);
const int = z.number().int();
/** A packing list cell: the file's text (or a number); kit_inbound_list checks it in its own words. */
const cellText = z.string().max(60, "A packing list cell is over 60 characters");
const cellValue = z.union([cellText, z.number()]);
const inboundRow = z.object({
  row: cellValue.optional(),
  item: cellText,
  size: cellText.nullable().optional(),
  qty: cellValue,
  boxes: cellValue.nullable().optional(),
  ref: cellText.nullable().optional(),
});

const bodySchema = z.discriminatedUnion("action", [
  // admin setup
  z.object({ action: z.literal("inv-setup"), eventId }),
  z.object({
    action: z.literal("item-save"),
    eventId,
    item: z.string().trim().min(1).max(20),
    lotSizes: z.array(int).max(20),
    weigh: z.boolean(),
    unitG: z.number().nullable(),
    tolerancePct: z.number(),
  }),
  z.object({ action: z.literal("tshirt-learn"), eventId, size: z.string().trim().max(10), code: z.string().max(400) }),
  // 0049 (choice G): kit_hero_code_learn refuses an empty or over-long code in its own words.
  z.object({ action: z.literal("hero-learn"), eventId, code: z.string().max(400) }),
  z.object({ action: z.literal("locations-add"), eventId, names: z.array(z.string().max(200)).max(500) }),
  // 0063: zones are numbered per row (ZA-1); the row is one letter, A when an older screen sends none.
  z.object({ action: z.literal("zones-add"), eventId, count: int, sizeTag: z.string().trim().max(20), row: z.string().trim().max(2).default("A") }),
  z.object({ action: z.literal("location-rename"), eventId, code: z.string().trim().max(40), to: z.string().trim().max(40) }),
  z.object({ action: z.literal("folder-size"), eventId, size: int }),
  z.object({ action: z.literal("files-per-series"), eventId, count: int }),
  z.object({ action: z.literal("file-series"), eventId, count: int }),
  // admin, 0050
  z.object({ action: z.literal("stock-retail"), eventId, box: code, retail: z.boolean() }),
  z.object({ action: z.literal("retail-spare"), eventId, pct: int }),
  // inbound
  z.object({ action: z.literal("inbound-board"), eventId }),
  z.object({ action: z.literal("retail-board"), eventId }),
  z.object({
    action: z.literal("inbound-list"),
    eventId,
    rows: z.array(inboundRow).min(1, "The list is empty").max(300, "At most 300 rows at a time"),
    dry: z.boolean(),
    station: station.nullable().optional(),
  }),
  z.object({
    action: z.literal("stock-create"),
    eventId,
    item: z.string().trim().min(1).max(20),
    size: z.string().trim().max(10).nullable(),
    lot: int,
    count: int,
    station: station.nullable().optional(),
    // 0047's For expo: ignored since 0050 (kit_inbound_list marks Retail by the need). Kept so open screens still parse.
    forExpo: z.boolean().optional(),
  }),
  z.object({ action: z.literal("stock-place"), eventId, box: code, location: code }),
  z.object({ action: z.literal("stock-lookup"), eventId, code }),
  // A box's history for Storage → Locations (read only).
  z.object({ action: z.literal("box-history"), eventId, code }),
  // 0065: kit_bib_file_fill checks every value in its own words (a scanned QR can be anything up to 200 characters).
  z.object({
    action: z.literal("file-fill"),
    eventId,
    code,
    first: z.string().max(200).nullable().optional(),
    last: z.string().max(200).nullable().optional(),
    count: int.nullable().optional(),
  }),
  z.object({ action: z.literal("stock-correct"), eventId, box: code, count: int, reason: z.string().max(400) }),
  z.object({ action: z.literal("stock-expo"), eventId, box: code, forExpo: z.boolean() }),
  // make kits (0050, choice J)
  z.object({ action: z.literal("kit-build"), eventId }),
  z.object({ action: z.literal("kit-build-start"), eventId, qty: int }),
  z.object({ action: z.literal("kit-build-source"), eventId, buildId: uuid, box: code }),
  z.object({
    action: z.literal("kit-build-add"),
    eventId,
    buildId: uuid,
    qty: int,
    grams: z.number().min(0).max(1000000).nullable().optional(),
  }),
  z.object({ action: z.literal("kit-build-undo"), eventId, buildId: uuid }),
  z.object({ action: z.literal("kit-build-finish"), eventId, buildId: uuid, lot: int, station: station.nullable().optional() }),
  z.object({ action: z.literal("kit-build-cancel"), eventId, buildId: uuid }),
  // print queue
  z.object({ action: z.literal("print-stations"), eventId }),
  z.object({
    action: z.literal("print-send"),
    eventId,
    station,
    kind: z.string().trim().min(1).max(20),
    refs: z.array(z.string().max(60)).max(1000),
  }),
  z.object({ action: z.literal("print-status"), eventId, ids: z.array(uuid).max(200) }),
  z.object({ action: z.literal("print-take"), eventId, station }),
  z.object({ action: z.literal("print-done"), eventId, jobId: uuid, station }),
]);

type Body = z.infer<typeof bodySchema>;
type Action = Body["action"];

/**
 * Admins only: setup, and from 0050 moving a box between Retail and Corporate, the spare, 0047's For expo flag. From
 * 9 Dec (docs/inventory-page-design.md, section 5) a count correction too: Correct is on the Inventory page only.
 */
const ADMIN_ONLY = new Set<Action>([
  "inv-setup",
  "item-save",
  "tshirt-learn",
  "hero-learn",
  "locations-add",
  "location-rename",
  "zones-add",
  "folder-size",
  "files-per-series",
  "file-series",
  "stock-retail",
  "stock-correct",
  "retail-spare",
  "stock-expo",
]);
const INBOUND = new Set<Action>([
  "inbound-board",
  "retail-board",
  "inbound-list",
  "stock-create",
  "stock-place",
  "stock-lookup",
  "file-fill",
  "print-stations",
  "print-send",
  "print-status",
]);
/** 0064: Make kits, and the kit boxes' put away and reprint (kitsRefusal narrows those to KIT-n). */
const KITS = new Set<Action>([
  "inbound-board",
  "stock-lookup",
  "stock-place",
  "kit-build",
  "kit-build-start",
  "kit-build-source",
  "kit-build-add",
  "kit-build-undo",
  "kit-build-finish",
  "kit-build-cancel",
  "print-stations",
  "print-send",
  "print-status",
]);
const PICKER = new Set<Action>(["print-stations", "print-status"]);
const PRINT = new Set<Action>(["print-take", "print-done"]);

/** What each action needs from a staff level (0058; docs/access-management-plan.md Task 10). */
const ACTION_PAGE: Record<Action, ActionRule> = {
  "inbound-board": needView("inventory"),
  "stock-lookup": needView("inventory"),
  "box-history": needView("inventory"),
  "kit-build": needView("inventory"),
  "print-stations": needView("inventory"),
  "print-status": needView("inventory"),
  "item-save": needEdit("inventory"),
  "tshirt-learn": needEdit("inventory"),
  "hero-learn": needEdit("inventory"),
  "locations-add": needEdit("inventory"),
  "location-rename": needEdit("inventory"),
  "zones-add": needEdit("inventory"),
  "folder-size": needEdit("inventory"),
  "files-per-series": needEdit("inventory"),
  "file-series": needEdit("inventory"),
  "stock-retail": needEdit("inventory"),
  "retail-spare": needEdit("inventory"),
  "inbound-list": needEdit("inventory"), // its dry run is the first step of a write
  "stock-place": needEdit("inventory"),
  "file-fill": needEdit("inventory"),
  "stock-correct": needEdit("inventory"),
  "kit-build-start": needEdit("inventory"),
  "kit-build-source": needEdit("inventory"),
  "kit-build-add": needEdit("inventory"),
  "kit-build-undo": needEdit("inventory"),
  "kit-build-finish": needEdit("inventory"),
  "kit-build-cancel": needEdit("inventory"),
  "print-send": needEdit("inventory"),
  // No dashboard screen sends these (choice F); the print station is the print role's.
  "inv-setup": null,
  "retail-board": null,
  "stock-create": null,
  "stock-expo": null,
  "print-take": null,
  "print-done": null,
};

function allowed(role: AdminRole | null, action: Action): boolean {
  if (role === "admin") return true;
  if (ADMIN_ONLY.has(action)) return false;
  if (role === "inbound") return INBOUND.has(action);
  if (role === "kits") return KITS.has(action);
  if (role === "picker") return PICKER.has(action);
  if (role === "print") return PRINT.has(action);
  return false;
}

/** A kits volunteer's look up, put away and reprint take kit boxes only (choices A, D). null = allowed. */
function kitsRefusal(body: Body): string | null {
  switch (body.action) {
    case "stock-lookup":
      return isKitBox(body.code) ? null : KIT_BOXES_ONLY;
    case "stock-place":
      return isKitBox(body.box) ? null : KIT_BOXES_ONLY;
    case "print-send":
      return body.kind === "stock_box" && body.refs.length > 0 && body.refs.every(isKitBox) ? null : "Kits reprints kit box labels only";
    default:
      return null;
  }
}

type RpcResult = { ok: boolean; message?: string } & Record<string, unknown>;

/** Midnight today in India, for the station's "printed today". */
function startOfTodayIst(): string {
  const ist = new Date(Date.now() + 330 * 60_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 330 * 60_000).toISOString();
}

const SERVER_ERROR = () => NextResponse.json({ ok: false, message: "Server error: try again" }, { status: 500 });

export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session?.role) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  const body = parsed.data;
  // 0058: staff by their level (ACTION_PAGE); everyone else by role, as before.
  const refusal = levelRefusal(session, ACTION_PAGE[body.action]);
  if (refusal) return refusal;
  if (session.role !== "staff" && !allowed(session.role, body.action)) {
    return NextResponse.json({ error: "Not allowed for your role" }, { status: 403 });
  }
  if (session.role === "kits") {
    const why = kitsRefusal(body);
    if (why) return NextResponse.json({ ok: false, message: why });
  }

  const supabase = createServiceClient();
  const email = session.email.toLowerCase();

  /** Calls a 0046 function. null = a server error (logged). */
  async function call(fn: string, args: Record<string, unknown>): Promise<RpcResult | null> {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) {
      console.error(`${fn} failed`, error);
      return null;
    }
    return data as RpcResult;
  }

  // Business refusals come back as 200 {ok:false, message} so the screens show them in the banner.
  async function rpc(fn: string, args: Record<string, unknown>) {
    const result = await call(fn, args);
    return result ? NextResponse.json(result) : SERVER_ERROR();
  }

  /** Stock box labels to the phone's print station. The boxes are made either way: a refused send says why. */
  async function printBoxes(event: string, name: string, codes: string[]) {
    const sent = await call("kit_print_send", { p_event_id: event, p_station: name, p_kind: "stock_box", p_refs: codes, p_actor: email });
    return sent ? { ok: sent.ok, message: sent.message, jobs: sent.jobs ?? [] } : { ok: false, message: "Server error: the labels weren't sent", jobs: [] };
  }

  /** A kit build step: the function's answer plus the volunteer's open build as it is now. */
  async function buildStep(event: string, fn: string, args: Record<string, unknown>) {
    const result = await call(fn, args);
    if (!result) return SERVER_ERROR();
    return NextResponse.json({ ...result, ...(await buildNow(event)) });
  }

  /** The caller's build; with none open, how many kits can be started (the Start screen's limit). */
  async function buildNow(event: string) {
    const build = await loadKitBuild(event, email);
    return build ? { build } : { build: null, canMake: await loadKitCanMake(event) };
  }

  /** The build must be the event's (an admin's cancel reaches any build; the functions check the rest). */
  async function buildInEvent(event: string, id: string) {
    const { data } = await supabase.from("kit_kit_builds").select("id").eq("id", id).eq("event_id", event).maybeSingle();
    return Boolean(data);
  }

  /** The station screen's history: today's count and the last 10 printed; and this deploy's build, to reload on a new one. */
  async function stationInfo(event: string, name: string) {
    const [{ count }, recent] = await Promise.all([
      supabase
        .from("kit_print_jobs")
        .select("id", { head: true, count: "exact" })
        .eq("event_id", event)
        .eq("station", name)
        .eq("status", "printed")
        .gte("printed_at", startOfTodayIst()),
      loadStationJobs(event, name, 10),
    ]);
    return { today: count ?? 0, recent, build: process.env.BUILD_SHA ?? "" };
  }

  try {
    switch (body.action) {
      case "inv-setup": {
        const [ready, items, codes, heroCode, locations, zones, folders, folderSize, stock] = await Promise.all([
          inventoryReady(),
          loadInvItems(body.eventId),
          loadTshirtCodes(body.eventId),
          loadHeroCode(body.eventId),
          loadLocations(body.eventId),
          loadZones(body.eventId),
          loadBibFolders(body.eventId),
          loadBibFolderSize(body.eventId),
          loadStockSummary(body.eventId),
        ]);
        return NextResponse.json({
          ok: true,
          setup: { ready, items, codes, heroCode, locations, zones, folders, folderSize, stock },
        });
      }

      case "item-save":
        return rpc("kit_inv_item_save", {
          p_event_id: body.eventId,
          p_item: body.item,
          p_lot_sizes: body.lotSizes,
          p_weigh: body.weigh,
          p_unit_g: body.unitG,
          p_tolerance_pct: body.tolerancePct,
          p_admin: email,
        });

      case "tshirt-learn":
        return rpc("kit_tshirt_code_learn", { p_event_id: body.eventId, p_size: body.size, p_code: body.code, p_admin: email });

      case "hero-learn":
        return rpc("kit_hero_code_learn", { p_event_id: body.eventId, p_code: body.code, p_admin: email });

      case "locations-add":
        return rpc("kit_location_create", { p_event_id: body.eventId, p_names: body.names, p_admin: email });

      case "zones-add":
        return rpc("kit_zone_create", {
          p_event_id: body.eventId,
          p_row: body.row,
          p_count: body.count,
          p_size_tag: body.sizeTag,
          p_admin: email,
        });

      case "location-rename":
        return rpc("kit_location_rename", { p_event_id: body.eventId, p_code: body.code, p_new: body.to, p_admin: email });

      case "folder-size":
        return rpc("kit_bib_folder_size_save", { p_event_id: body.eventId, p_size: body.size, p_admin: email });

      case "file-series":
        return rpc("kit_file_series_save", { p_event_id: body.eventId, p_n: body.count, p_admin: email });
      case "files-per-series":
        return rpc("kit_files_per_series_save", { p_event_id: body.eventId, p_n: body.count, p_admin: email });

      case "inbound-board": {
        const [ready, items, locations, stock, retail, toMove, waiting] = await Promise.all([
          inventoryReady(),
          loadInvItems(body.eventId),
          loadLocations(body.eventId),
          loadStockSummary(body.eventId),
          loadRetailBoard(body.eventId),
          loadToMove(body.eventId),
          loadNotPutAway(body.eventId),
        ]);
        return NextResponse.json({ ok: true, board: { ready, items, locations, stock, retail, toMove, waiting } });
      }

      case "box-history":
        return NextResponse.json({ ok: true, events: await loadBoxHistory(body.eventId, body.code) });

      case "retail-board":
        return NextResponse.json({ ok: true, retail: await loadRetailBoard(body.eventId) });

      case "retail-spare":
        return rpc("kit_retail_spare_save", { p_event_id: body.eventId, p_pct: body.pct, p_admin: email });

      case "stock-retail": {
        const res = await call("kit_stock_box_retail", { p_event_id: body.eventId, p_box: body.box, p_retail: body.retail, p_admin: email });
        if (!res) return SERVER_ERROR();
        // 0070: a put-away kit-part box now belongs elsewhere (KIT-PREP ↔ BAG…): say so; Put away lists it to move.
        if (res.ok) {
          const b = await loadStockBox(body.eventId, body.box);
          const home = b ? itemHome(b.item, b.size, b.retail) : null;
          if (b?.locationCode && home && b.locationCode !== home) {
            res.message = `${res.message ?? ""} Move it from ${b.locationCode} to ${home}: on Put away scan it, then ${home}.`.trim();
          }
        }
        return NextResponse.json(res);
      }

      // Typed (one row) or a packing list (many). The dry run makes nothing; a real run sends the labels.
      case "inbound-list":
      case "stock-create": {
        const rows =
          body.action === "inbound-list"
            ? body.rows
            : [{ item: body.item, size: body.size, qty: body.lot, boxes: body.count }];
        const dry = body.action === "inbound-list" && body.dry;
        const made = await call("kit_inbound_list", { p_event_id: body.eventId, p_rows: rows, p_dry: dry, p_admin: email });
        if (!made) return SERVER_ERROR();
        const boxes = (made.codes as { code: string; retail: boolean }[] | undefined) ?? [];
        const codes = boxes.map((b) => b.code);
        // stock-create answers codes as 0046 did (a list of codes), for screens opened before 0050.
        const answer = body.action === "stock-create" ? { ...made, codes } : made;
        if (!made.ok || dry || !body.station || codes.length === 0) return NextResponse.json(answer);
        return NextResponse.json({ ...answer, print: await printBoxes(body.eventId, body.station, codes) });
      }

      case "stock-place":
        return rpc("kit_stock_place", { p_event_id: body.eventId, p_box: body.box, p_location: body.location, p_actor: email });

      case "file-fill":
        return rpc("kit_bib_file_fill", {
          p_event_id: body.eventId,
          p_code: body.code,
          p_first: body.first ?? null,
          p_last: body.last ?? null,
          p_count: body.count ?? null,
          p_actor: email,
        });

      case "stock-lookup": {
        const term = body.code.trim().toUpperCase();
        const kind = codeKind(term);
        if (kind === "bib_file") {
          const [folders, perSeries, series, boxes] = await Promise.all([
            loadBibFolders(body.eventId),
            loadFilesPerSeries(body.eventId),
            loadFileSeries(body.eventId),
            loadBibBoxes(body.eventId),
          ]);
          if (!bibFileOk(term, perSeries, series)) {
            return NextResponse.json({ ok: false, message: `${term} isn't a BIB file of this event: files are ${fileRange(perSeries, series)}` });
          }
          // 0065: a file not filled yet is "empty"; a filled one says what it holds. 0069: an empty file may already be
          // in its BIB box (FA in BIB-1 …).
          const f = folders.find((x) => x.code === term);
          const kept = boxes.find((b) => b.files.includes(term)) ?? null;
          return NextResponse.json({
            ok: true,
            folder: f
              ? { code: f.code, filled: true, holds: f.holds, race: f.race, hero: f.hero, count: f.filled, box: f.box, location: f.location }
              : { code: term, filled: false, holds: "", race: "", hero: false, count: 0, box: kept?.code ?? null, location: kept?.location ?? null },
          });
        }
        if (kind === "bib_box") {
          const found = (await loadBibBoxes(body.eventId)).find((b) => b.code === term);
          return NextResponse.json({ ok: true, bibBox: found ?? { code: term, location: null, files: [] } });
        }
        if (isOldCode(term)) return NextResponse.json({ ok: false, message: OLD_LABEL });
        const box = await loadStockBox(body.eventId, term);
        if (!box) return NextResponse.json({ ok: false, message: `Unknown stock box ${term}` });
        return NextResponse.json({ ok: true, box });
      }

      case "stock-correct":
        return rpc("kit_stock_box_correct", {
          p_event_id: body.eventId,
          p_box: body.box,
          p_count: body.count,
          p_reason: body.reason,
          p_actor: email,
        });

      case "stock-expo":
        return rpc("kit_stock_box_set_expo", { p_event_id: body.eventId, p_box: body.box, p_for_expo: body.forExpo, p_actor: email });

      case "kit-build":
        return NextResponse.json({ ok: true, ...(await buildNow(body.eventId)) });

      // Never more kits than the scarcest part allows (15 Dec): checked here, the build itself is kit_kit_build_start's.
      case "kit-build-start": {
        const can = await loadKitCanMake(body.eventId);
        if (!can) return NextResponse.json({ ok: false, message: "Can't check the stock: try again", canMake: null });
        if (body.qty > can.max) {
          const noun = KIT_PART_MANY[can.short];
          return NextResponse.json({
            ok: false,
            message:
              can.max === 0
                ? `No kits can be made: no ${noun} free in Retail boxes put away`
                : `At most ${can.max.toLocaleString("en-IN")} ${can.max === 1 ? "kit" : "kits"} now: that's all the ${noun} free in Retail boxes put away`,
            build: null,
            canMake: can,
          });
        }
        return buildStep(body.eventId, "kit_kit_build_start", { p_event_id: body.eventId, p_qty: body.qty, p_actor: email });
      }

      case "kit-build-source":
      case "kit-build-add":
      case "kit-build-undo":
      case "kit-build-cancel": {
        if (!(await buildInEvent(body.eventId, body.buildId))) return NextResponse.json({ ok: false, message: "This isn't your kit build" });
        switch (body.action) {
          case "kit-build-source":
            return buildStep(body.eventId, "kit_kit_build_source", { p_build: body.buildId, p_box: body.box, p_actor: email });
          case "kit-build-add":
            return buildStep(body.eventId, "kit_kit_build_add", {
              p_build: body.buildId,
              p_qty: body.qty,
              p_grams: body.grams ?? null,
              p_actor: email,
            });
          case "kit-build-undo":
            return buildStep(body.eventId, "kit_kit_build_undo", { p_build: body.buildId, p_actor: email });
          case "kit-build-cancel":
            return buildStep(body.eventId, "kit_kit_build_cancel", {
              p_build: body.buildId,
              p_actor: email,
              p_is_admin: asAdmin(session),
            });
        }
        break;
      }

      // The kit boxes' labels print at the phone's station, as stock-create's do.
      case "kit-build-finish": {
        if (!(await buildInEvent(body.eventId, body.buildId))) return NextResponse.json({ ok: false, message: "This isn't your kit build" });
        const done = await call("kit_kit_build_finish", { p_build: body.buildId, p_lot: body.lot, p_actor: email });
        if (!done) return SERVER_ERROR();
        const codes = (done.codes as string[] | undefined) ?? [];
        const now = await buildNow(body.eventId);
        if (!done.ok || !body.station || codes.length === 0) return NextResponse.json({ ...done, ...now });
        return NextResponse.json({ ...done, ...now, print: await printBoxes(body.eventId, body.station, codes) });
      }

      case "print-stations":
        return NextResponse.json({ ok: true, stations: await loadPrintStations(body.eventId) });

      case "print-send":
        return rpc("kit_print_send", {
          p_event_id: body.eventId,
          p_station: body.station,
          p_kind: body.kind,
          p_refs: body.refs,
          p_actor: email,
        });

      case "print-status":
        return NextResponse.json({ ok: true, jobs: await loadPrintJobs(body.eventId, body.ids) });

      case "print-take": {
        const name = body.station.toUpperCase();
        // A job whose label can't be drawn (its code is gone) is marked printed and skipped, so it never blocks the
        // queue. A few in a row at most per poll; the next poll carries on.
        for (let i = 0; i < 5; i++) {
          const taken = await call("kit_print_take", { p_event_id: body.eventId, p_station: name, p_actor: email });
          if (!taken) return SERVER_ERROR();
          const job = taken.job as { id: string; kind: PrintKind; ref: string } | null | undefined;
          if (!taken.ok || !job) return NextResponse.json({ ...(await stationInfo(body.eventId, name)), ...taken, job: null });
          const label: LabelData | null = await labelFor(body.eventId, job.kind, job.ref);
          if (label) return NextResponse.json({ ok: true, job, label });
          console.error("print-take: no label for job", job);
          await call("kit_print_done", { p_job: job.id, p_station: name });
        }
        return NextResponse.json({ ok: true, job: null });
      }

      case "print-done": {
        const done = await call("kit_print_done", { p_job: body.jobId, p_station: body.station });
        if (!done) return SERVER_ERROR();
        return NextResponse.json({ ...done, ...(await stationInfo(body.eventId, body.station.toUpperCase())) });
      }
    }
  } catch (err) {
    console.error(`inventory ${body.action} failed`, err);
    return SERVER_ERROR();
  }
}
