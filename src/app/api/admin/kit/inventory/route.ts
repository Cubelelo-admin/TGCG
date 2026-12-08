import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSession, type AdminRole } from "@/lib/admin-auth";
import { createServiceClient } from "@/lib/supabase/server";
import {
  inventoryReady,
  labelFor,
  loadHeroCode,
  loadBibFolderSize,
  loadBibFolders,
  loadInvItems,
  loadLocations,
  loadPrintJobs,
  loadPrintStations,
  loadStationJobs,
  loadStockBox,
  loadStockSummary,
  loadTshirtCodes,
  loadZones,
} from "@/lib/inventory";
import { folderRange, type LabelData, type PrintKind } from "@/lib/inventory-shared";

export const runtime = "nodejs";

/*
 * Inventory, Part 1 (0046; docs/inventory-and-corporate-orders-plan-part1.md, Task 5).
 * Setup (items, T-shirt codes, locations, zones, BIB folder size): admins. Inbound (make stock boxes, put away or
 * move, look up, correct): inbound volunteers and admins. The print station (take, done): print volunteers and
 * admins. Stations and job status: also pickers (they print order boxes in Part 2).
 * Part 2 (0047): stock-create takes For expo (T-shirts); stock-expo sets or clears it on a box (inbound, admins).
 * Child runners (0049): hero-learn stores the event's SUPERHERO BIB code (admins); inv-setup returns it as heroCode.
 * The actor is always the signed-in email, never the body. The 0046 functions decide every business rule: the
 * schemas below only check shapes, so a refusal comes back in the function's own words (200 {ok:false, message}).
 * No runner data leaves here: codes, items, sizes, BIB ranges and location names only.
 */

const uuid = z.string().uuid();
const eventId = uuid;
const code = z.string().trim().min(1).max(60);
const station = z.string().trim().min(1).max(20);
const int = z.number().int();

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
  z.object({ action: z.literal("zones-add"), eventId, count: int, sizeTag: z.string().trim().max(20) }),
  z.object({ action: z.literal("folder-size"), eventId, size: int }),
  // inbound
  z.object({ action: z.literal("inbound-board"), eventId }),
  z.object({
    action: z.literal("stock-create"),
    eventId,
    item: z.string().trim().min(1).max(20),
    size: z.string().trim().max(10).nullable(),
    lot: int,
    count: int,
    station: station.nullable().optional(),
    // 0047, choice M: T-shirt boxes only (kit_stock_box_create refuses the rest in its own words).
    forExpo: z.boolean().optional(),
  }),
  z.object({ action: z.literal("stock-place"), eventId, box: code, location: code }),
  z.object({ action: z.literal("stock-lookup"), eventId, code }),
  z.object({ action: z.literal("stock-correct"), eventId, box: code, count: int, reason: z.string().max(400) }),
  z.object({ action: z.literal("stock-expo"), eventId, box: code, forExpo: z.boolean() }),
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

const SETUP = new Set<Action>(["inv-setup", "item-save", "tshirt-learn", "hero-learn", "locations-add", "zones-add", "folder-size"]);
const INBOUND = new Set<Action>([
  "inbound-board",
  "stock-create",
  "stock-place",
  "stock-lookup",
  "stock-correct",
  "stock-expo",
  "print-stations",
  "print-send",
  "print-status",
]);
const PICKER = new Set<Action>(["print-stations", "print-status"]);
const PRINT = new Set<Action>(["print-take", "print-done"]);

function allowed(role: AdminRole | null, action: Action): boolean {
  if (role === "admin") return true;
  if (SETUP.has(action)) return false;
  if (role === "inbound") return INBOUND.has(action);
  if (role === "picker") return PICKER.has(action);
  if (role === "print") return PRINT.has(action);
  return false;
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
  if (!allowed(session.role, body.action)) return NextResponse.json({ error: "Not allowed for your role" }, { status: 403 });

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

  /** The station screen's history: today's count and the last 10 printed. */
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
    return { today: count ?? 0, recent };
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
        return rpc("kit_zone_create", { p_event_id: body.eventId, p_count: body.count, p_size_tag: body.sizeTag, p_admin: email });

      case "folder-size":
        return rpc("kit_bib_folder_size_save", { p_event_id: body.eventId, p_size: body.size, p_admin: email });

      case "inbound-board": {
        const [ready, items, locations, stock] = await Promise.all([
          inventoryReady(),
          loadInvItems(body.eventId),
          loadLocations(body.eventId),
          loadStockSummary(body.eventId),
        ]);
        return NextResponse.json({ ok: true, board: { ready, items, locations, stock } });
      }

      case "stock-create": {
        const made = await call("kit_stock_box_create", {
          p_event_id: body.eventId,
          p_item: body.item,
          p_size: body.size,
          p_lot: body.lot,
          p_count: body.count,
          p_for_expo: body.forExpo ?? false,
          p_admin: email,
        });
        if (!made) return SERVER_ERROR();
        const codes = (made.codes as string[] | undefined) ?? [];
        if (!made.ok || !body.station || codes.length === 0) return NextResponse.json(made);
        // The labels go to the phone's print station. The boxes are made either way: a refused send says why, and
        // the screen offers a reprint.
        const sent = await call("kit_print_send", {
          p_event_id: body.eventId,
          p_station: body.station,
          p_kind: "stock_box",
          p_refs: codes,
          p_actor: email,
        });
        return NextResponse.json({
          ...made,
          print: sent ? { ok: sent.ok, message: sent.message, jobs: sent.jobs ?? [] } : { ok: false, message: "Server error: the labels weren't sent", jobs: [] },
        });
      }

      case "stock-place":
        return rpc("kit_stock_place", { p_event_id: body.eventId, p_box: body.box, p_location: body.location, p_actor: email });

      case "stock-lookup": {
        const term = body.code.trim().toUpperCase();
        if (term.startsWith("BF-")) {
          const folder = (await loadBibFolders(body.eventId)).find((f) => f.code === term);
          if (!folder) return NextResponse.json({ ok: false, message: `${term} is not a BIB folder of this event` });
          return NextResponse.json({
            ok: true,
            folder: { code: folder.code, range: folderRange(folder.code), category: folder.category, location: folder.location },
          });
        }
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
