import { NextResponse, after } from "next/server";
import { z } from "zod";
import QRCode from "qrcode";
import { asAdmin, getAdminSession, levelRefusal, type AdminRole } from "@/lib/admin-auth";
import { needEdit, needView, seesContact, type ActionRule } from "@/lib/access";
import { createServiceClient } from "@/lib/supabase/server";
import {
  TSHIRT_SIZES_ORDER,
  deskLookup,
  dispatch,
  findOpenOrder,
  loadDeskBoard,
  loadFloorBoard,
  loadPickerState,
  loadSirenAfterS,
  loadRestockBoard,
  loadSpecialTasks,
} from "@/lib/expo";
import { notifyKitCollected, resendWhatsAppConfirmation } from "@/lib/notify";
import { lockMessage } from "@/lib/kit-lock";
import { loadSupportRemarks, loadSupportRunner, loadSupportStock, searchSupport } from "@/lib/support";
import type { QrSheet } from "@/lib/support-shared";
import { loadStockBox } from "@/lib/inventory";
import { alertRefusal, loadOpenAlerts, pushSweep, seenLabel } from "@/lib/push";
import { loadTvBoard } from "@/lib/tv-board";
import { loadFloorExtra } from "@/lib/floor-board";
import { deskNameBad } from "@/lib/codes";

export const runtime = "nodejs";

/*
 * Expo on-demand flow (0030, bin alerts 0031). Desk actions: desk volunteers + admins.
 * Picker actions: pickers + admins. Restock actions: restock volunteers + admins.
 * Cancel, floor board and release: admins only (support / supervisor). The picker / restocker is always the signed-in email;
 * it is never taken from the request body.
 * Assignments (0033): a desk volunteer works at the desk the admin assigned, and a picker on the items the admin assigned;
 * the station or specialties their screen sends are ignored. Admins are not restricted.
 * Every scan during a picker's task goes to task-scan (kit_task_scan, 0035; kit_expo_scan since 0051), one call per scan. pick-bin, pick-item and
 * put-away stay so a phone still on the old screen keeps working; the new screen doesn't use them.
 * Kit flow v2 (0037): fulfil is the desk's handover (pigeonhole, kit stack A-0 × kits, runner's QR), and each runner then gets
 * the "kit collected" WhatsApp after the response. Since 0049 it calls kit_expo_handover (0038's kit_handover stays in the
 * database, unused here); its SUPERHERO inputs (heroCode, heroes) are ignored since 0065: the child's BIB is picked.
 * Stock settings, count corrections and desk setup are admin-only. The SUPERHERO stack size (0049) went with 0065.
 * Special tasks and editing an open order: admins, and volunteers the admin made Super user, whatever their role.
 * Expo for 18 Dec (0051): a T-shirt task's scans go to kit_expo_scan (each shirt's QR); the desk's create-order calls
 * kit_desk_order (a runner with an open desk remark goes to the support desk) and takes no item edits; restock refills
 * the floor from stock boxes (refill-box, refill-sources, refill-undo) and cartons are retired. The support desk
 * (support-*, corp-heroes): admins only since 11 Dec (the /v Support desk tab went; super users keep Special tasks).
 * Expo page (10 Dec, docs/expo-page-design.md section 6): the support desk never hands a kit over (support-collect went;
 * every runner goes through a desk). It resends the QR link on WhatsApp to the registered mobile (support-resend-qr) or
 * prints the QR with a reason (support-print-qr: the log line first, then the sheet; no name or mobile on the sheet).
 * Alerts and screens (0053): every request with an event id runs the push sweep after its answer (offers ring,
 * alerts ring; throttled in SQL). decline goes through kit_task_decline (the decline alert). alert-seen and
 * alert-release: admins, and desk volunteers on their own desk's alerts; alert-settings: admins; siren-settings (0061): admins, staff with Edit on Configuration. The desk board
 * carries its desk's open alerts. A desk refusal that sends a runner to the support desk is logged (sent-to-support).
 * 0058: staff by their level's page (ACTION_PAGE); inside a case they act as admins, and see mobiles by contact details.
 */

const CARTONS_RETIRED = "Cartons are retired: refill from a stock box (T-M-1, KIT-1…)";

const NO_DESK = "No desk assigned yet: ask the supervisor";

const uuid = z.string().uuid();
const eventId = uuid;
const code = z.string().trim().min(1).max(60);
const station = z.string().trim().min(1).max(10);
const kind = z.enum(["bib", "tshirt", "pack", "bag", "bottle", "napkin", "clip"]);
/**
 * One runner's items (0038): BIB 0/1, T-shirts per size, kit bags, and (0049) a child runner's SUPERHERO BIB 0/1
 * (missing = 0, so a screen from before 0049 still works). kit_check_items checks it again.
 */
const runnerItems = z.object({
  bib: z.union([z.literal(0), z.literal(1)]),
  // partialRecord: in Zod 4 a record keyed by an enum needs every key; only the sizes given are sent.
  tshirt: z.partialRecord(z.enum(TSHIRT_SIZES_ORDER), z.number().int().min(0).max(5)),
  bags: z.number().int().min(0).max(5),
  superhero: z.union([z.literal(0), z.literal(1)]).default(0),
});
const itemsByRunner = z.record(uuid, runnerItems);
/** The support desk's kit (0051, kit_support_check_items): SUPERHERO BIBs 0-5 for any runner. null = the usual kit. */
const supportItems = z.object({
  bib: z.union([z.literal(0), z.literal(1)]),
  tshirt: z.partialRecord(z.enum(TSHIRT_SIZES_ORDER), z.number().int().min(0).max(5)),
  bags: z.number().int().min(0).max(5),
  superhero: z.number().int().min(0).max(5),
});
const reason = z.string().trim().max(200, "At most 200 characters").nullable().optional();

const bodySchema = z.discriminatedUnion("action", [
  // desk
  z.object({ action: z.literal("desk-board"), eventId, station: station.nullable() }),
  z.object({ action: z.literal("desk-lookup"), eventId, code }),
  z.object({
    action: z.literal("create-order"),
    eventId,
    station,
    registrationIds: z.array(uuid).min(1).max(10),
    items: itemsByRunner.optional(),
    /** The codes scanned in this visit, added to the order's log line (2026-12-19). */
    scanned: z.array(code).max(20).optional(),
  }),
  z.object({ action: z.literal("order-preview"), eventId, code }),
  // bagCode / bags / runnerCode: the handover's bag and runner scans (0037); heroCode / heroes: the SUPERHERO BIB code
  // and how many times it was scanned (0049). Missing = a screen from before the update.
  z.object({
    action: z.literal("fulfil"),
    eventId,
    code,
    bagCode: z.string().trim().max(60).nullable().optional(),
    bags: z.number().int().min(0).max(20).optional(),
    heroCode: z.string().trim().max(200).nullable().optional(),
    heroes: z.number().int().min(0).max(20).optional(),
    runnerCode: z.string().trim().max(60).optional(),
  }),
  // support
  z.object({ action: z.literal("cancel-order"), orderId: uuid, reason: z.string().trim().min(3, "A reason is required").max(200) }),
  // 0082: the missing BIB turned up: pick it again.
  z.object({ action: z.literal("bib-retry"), orderId: uuid }),
  // supervisor
  z.object({ action: z.literal("floor-board"), eventId }),
  // 0053 (choice N, P): the TV by the desks. BIB numbers and desks only. The tv role and admins.
  z.object({ action: z.literal("tv-board"), eventId }),
  z.object({ action: z.literal("release-task"), taskId: uuid }),
  // alerts (0053)
  z.object({ action: z.literal("alert-seen"), eventId, alertId: uuid }),
  z.object({ action: z.literal("alert-release"), eventId, alertId: uuid }),
  z.object({ action: z.literal("alert-settings"), eventId, seconds: z.number().int() }),
  z.object({ action: z.literal("siren-settings"), eventId, seconds: z.number().int() }),
  // picker
  z.object({ action: z.literal("picker-state"), eventId }),
  z.object({ action: z.literal("set-active"), eventId, active: z.boolean(), specialties: z.array(kind).min(1).max(7).optional() }),
  z.object({ action: z.literal("accept"), taskId: uuid }),
  z.object({ action: z.literal("decline"), taskId: uuid }),
  z.object({ action: z.literal("pick-bin"), taskId: uuid, bin: code }),
  z.object({ action: z.literal("pick-item"), taskId: uuid, lineIds: z.array(uuid).min(1).max(20), scan: z.string().trim().max(60).optional() }),
  z.object({ action: z.literal("put-away"), taskId: uuid, crate: code }),
  z.object({ action: z.literal("task-scan"), taskId: uuid, code }),
  z.object({ action: z.literal("bin-empty"), taskId: uuid, bin: code }),
  // 0082: a BIB the picker can't find anywhere.
  z.object({ action: z.literal("bib-missing"), taskId: uuid, lineId: uuid }),
  // restock
  z.object({ action: z.literal("restock-board"), eventId }),
  z.object({ action: z.literal("bin-refilled"), eventId, bin: code }),
  z.object({ action: z.literal("refill"), eventId, carton: code, box: code }),
  // 0051 (choice D): a stock box to the floor. to = the desk's kit stack; qty = how many.
  z.object({
    action: z.literal("refill-box"),
    eventId,
    box: code,
    to: z.string().trim().max(20).nullable().optional(),
    qty: z.number().int().min(1, "Type how many").max(10000),
  }),
  z.object({ action: z.literal("refill-sources"), eventId, floor: code }),
  z.object({ action: z.literal("refill-box-info"), eventId, box: code }),
  z.object({ action: z.literal("refill-undo"), eventId }),
  // support desk (0051): admins and super users
  z.object({ action: z.literal("support-search"), eventId, term: z.string().trim().min(2, "Type at least 2 characters").max(100) }),
  z.object({ action: z.literal("support-runner"), eventId, registrationId: uuid }),
  z.object({ action: z.literal("support-remarks"), eventId, state: z.enum(["open", "closed", "all"]) }),
  z.object({ action: z.literal("support-stock"), eventId }),
  z.object({ action: z.literal("support-kit"), eventId, registrationId: uuid, items: supportItems.nullable(), reason }),
  z.object({ action: z.literal("support-remark-close"), eventId, registrationId: uuid, note: reason }),
  z.object({
    action: z.literal("support-cancel-order"),
    eventId,
    orderId: uuid,
    reason: z.string().trim().min(3, "A reason is required").max(200),
  }),
  // 10 Dec (docs/expo-page-design.md section 6): the support desk never hands a kit over; it resends or prints the QR.
  z.object({ action: z.literal("support-resend-qr"), eventId, registrationId: uuid }),
  z.object({
    action: z.literal("support-print-qr"),
    eventId,
    registrationId: uuid,
    reason: z.string().trim().min(3, "A reason is required").max(200, "At most 200 characters"),
  }),
  z.object({ action: z.literal("corp-heroes"), eventId, orderId: uuid, qty: z.number().int().min(0).max(1000) }),
  // special tasks (0038): admins and super users
  z.object({ action: z.literal("special-list"), eventId }),
  z.object({ action: z.literal("special-take"), taskId: uuid }),
  z.object({ action: z.literal("special-release"), taskId: uuid }),
  z.object({ action: z.literal("special-done"), taskId: uuid }),
  z.object({ action: z.literal("order-edit"), orderId: uuid, items: itemsByRunner }),
  // admin: stock and desks (0037)
  z.object({
    action: z.literal("stock-settings"),
    eventId,
    tshirtCap: z.number().int().min(1).max(10000),
    bagCap: z.number().int().min(1).max(10000),
    thresholdPct: z.number().int().min(1).max(100),
  }),
  z.object({
    action: z.literal("create-cartons"),
    eventId,
    kind: z.enum(["tshirt", "bag"]),
    size: z.enum(["XS", "S", "M", "L", "XL", "XXL", "XXXL"]).nullable(),
    qty: z.number().int().min(1).max(1000),
    count: z.number().int().min(1).max(200),
  }),
  z.object({ action: z.literal("stock-set"), eventId, code, count: z.number().int().min(0).max(100000) }),
  z.object({
    action: z.literal("setup-desks"),
    eventId,
    stations: z
      .array(z.string().trim().refine((s) => !deskNameBad(s), "Desk names are 1 to 3 letters that look like no other label"))
      .min(1)
      .max(10),
    holes: z.number().int().min(1).max(30), // pigeonholes per desk, one size (0055)
  }),
]);

type Body = z.infer<typeof bodySchema>;
const DESK_ACTIONS = new Set<Body["action"]>([
  "desk-board",
  "desk-lookup",
  "create-order",
  "order-preview",
  "fulfil",
  // 0053: the desk's own alerts (checked again with alertRefusal)
  "alert-seen",
  "alert-release",
]);
const PICKER_ACTIONS = new Set<Body["action"]>([
  "picker-state",
  "set-active",
  "accept",
  "decline",
  "pick-bin",
  "pick-item",
  "put-away",
  "task-scan",
  "bin-empty",
  "bib-missing",
]);
const RESTOCK_ACTIONS = new Set<Body["action"]>([
  "restock-board",
  "bin-refilled",
  "refill",
  "refill-box",
  "refill-sources",
  "refill-box-info",
  "refill-undo",
]);
const SPECIAL_ACTIONS = new Set<Body["action"]>(["special-list", "special-take", "special-release", "special-done", "order-edit"]);
/** The support desk (0051): admins only since 11 Dec, no volunteer (super user or not); staff by ACTION_PAGE. */
const SUPPORT_ACTIONS = new Set<Body["action"]>([
  "support-search",
  "support-runner",
  "support-remarks",
  "support-stock",
  "support-kit",
  "support-remark-close",
  "support-cancel-order",
  // 10 Dec (docs/expo-page-design.md section 8, question 1)
  "support-resend-qr",
  "support-print-qr",
  "corp-heroes",
]);

/** What each action needs from a staff level (0058; docs/access-management-plan.md Task 10; choices B, F, G, H). */
const ACTION_PAGE: Record<Body["action"], ActionRule> = {
  // The Desk station (Edit on Expo; its reads too: desk-lookup answers runner names, choice B).
  "desk-board": needEdit("expo"),
  "desk-lookup": needEdit("expo"),
  "create-order": needEdit("expo"),
  "order-preview": needEdit("expo"),
  fulfil: needEdit("expo"),
  "cancel-order": needEdit("expo"),
  "bib-retry": needEdit("expo"),
  "tv-board": needView("expo"),
  // The Floor board.
  "floor-board": needView("floor"),
  "release-task": needEdit("floor"),
  "alert-seen": needEdit("floor"),
  "alert-release": needEdit("floor"),
  "alert-settings": needEdit("floor"),
  "siren-settings": needEdit("configuration"),
  "bin-refilled": needEdit("floor"),
  // The Support desk.
  "support-search": needView("support"),
  "support-runner": needView("support"),
  "support-remarks": needView("support"),
  "support-stock": needView("support"),
  "special-list": needView("support"),
  "support-kit": needEdit("support"),
  "support-remark-close": needEdit("support"),
  "support-cancel-order": needEdit("support"),
  "support-resend-qr": needEdit("support"),
  "support-print-qr": needEdit("support"),
  "special-take": needEdit("support"),
  "special-release": needEdit("support"),
  "special-done": needEdit("support"),
  "order-edit": needEdit("support"),
  // Corporate's order panel.
  "corp-heroes": needEdit("corporate"),
  // Inventory → Desks.
  "stock-settings": needEdit("inventory"),
  "stock-set": needEdit("inventory"),
  "setup-desks": needEdit("inventory"),
  "create-cartons": null, // cartons are retired (choice F)
  // Pickers and restock: volunteers (and admins) only.
  "picker-state": null,
  "set-active": null,
  accept: null,
  decline: null,
  "pick-bin": null,
  "pick-item": null,
  "put-away": null,
  "task-scan": null,
  "bin-empty": null,
  "bib-missing": null,
  "restock-board": null,
  refill: null,
  "refill-box": null,
  "refill-sources": null,
  "refill-box-info": null,
  "refill-undo": null,
};

function allowed(role: AdminRole | null, action: Body["action"], superUser: boolean): boolean {
  if (role === "admin") return true;
  // The TV screen (0053): its board and nothing else, Super user or not.
  if (role === "tv") return action === "tv-board";
  if (SUPPORT_ACTIONS.has(action)) return false;
  if (SPECIAL_ACTIONS.has(action)) return superUser;
  if (role === "desk") return DESK_ACTIONS.has(action);
  if (role === "picker") return PICKER_ACTIONS.has(action);
  if (role === "restock") return RESTOCK_ACTIONS.has(action);
  return false;
}

type RpcResult = { ok: boolean; message?: string } & Record<string, unknown>;

type SupportTargetRow = {
  id: string;
  full_name: string;
  bib_number: string | null;
  registration_code: string | null;
  payment_status: string;
  kit_channel: string | null;
  ticket_categories: { name: string } | null;
};

/**
 * The runner Resend QR link and Print QR act on (docs/expo-page-design.md section 6.4): of this event, paid, expo, and
 * not collected. Answers the refusal, or the row.
 */
async function supportTarget(
  event: string,
  registrationId: string
): Promise<{ ok: false; message: string } | { ok: true; row: SupportTargetRow }> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("registrations")
    .select("id, full_name, bib_number, registration_code, payment_status, kit_channel, ticket_categories(name)")
    .eq("id", registrationId)
    .eq("event_id", event)
    .maybeSingle();
  if (error) console.error("support target failed", error);
  const row = data as unknown as SupportTargetRow | null;
  if (!row) return { ok: false, message: "Runner not found" };
  if (row.payment_status !== "paid") return { ok: false, message: `${row.full_name}: not paid` };
  if (row.kit_channel === "corporate") {
    return { ok: false, message: `${row.full_name} is a corporate runner: the kit goes with the company order` };
  }
  const { data: done, error: rpcError } = await supabase.rpc("kit_reg_collected", { p_reg: row.id });
  if (rpcError) {
    console.error("kit_reg_collected failed", rpcError);
    return { ok: false, message: "Server error: try again" };
  }
  if (done) return { ok: false, message: `${row.full_name}: kit already collected` };
  return { ok: true, row };
}

/** A support-desk line in kit_log (shown on Recent changes). Answers whether it was written. */
async function supportLog(event: string, detail: string, actor: string): Promise<boolean> {
  const { error } = await createServiceClient()
    .from("kit_log")
    .insert({ event_id: event, action: "support", detail, actor });
  if (error) console.error("support log failed", error);
  return !error;
}

/** Print QR's sheet: the pass code's QR, BIB, category, event name and date, when it was printed. No name or mobile. */
async function qrSheet(event: string, row: SupportTargetRow & { registration_code: string }): Promise<QrSheet> {
  const { data: ev } = await createServiceClient().from("events").select("name, event_date").eq("id", event).maybeSingle();
  const eventDate = ev?.event_date
    ? // A date without a time: read and shown in UTC so the day never shifts.
      new Date(`${ev.event_date as string}T00:00:00Z`).toLocaleDateString("en-GB", {
        timeZone: "UTC",
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const part = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    qr: await QRCode.toDataURL(row.registration_code, { margin: 1, width: 600, errorCorrectionLevel: "M" }),
    passCode: row.registration_code,
    bib: row.bib_number,
    category: row.ticket_categories?.name ?? null,
    event: (ev?.name as string | undefined) ?? "",
    eventDate,
    printedAt: `${part("day")} ${part("month")}, ${part("hour")}:${part("minute")}`,
  };
}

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
  if (session.role !== "staff" && !allowed(session.role, body.action, session.superUser)) {
    return NextResponse.json({ error: "Not allowed for your role" }, { status: 403 });
  }
  // 0053 (choice C): offers and alerts ring from the polls, after the answer is sent.
  if ("eventId" in body) {
    const sweepEvent = body.eventId;
    after(() => pushSweep(sweepEvent));
  }

  const supabase = createServiceClient();
  const email = session.email.toLowerCase();
  const role = session.role;
  const myDesk = session.desk;
  // Staff passed their level's check above: inside a case they act as admins (choice G).
  const admin = asAdmin(session);
  // Full runner mobiles: admins, and staff with contact details on; super users see them masked.
  const fullMobiles = seesContact(session);

  /** Desk volunteers see and hand over only their own desk's orders (0033). Returns the refusal, or null. */
  function otherDesk(order: { code: string; station: string }): string | null {
    if (role !== "desk") return null;
    if (!myDesk) return NO_DESK;
    return order.station === myDesk ? null : `${order.code} is at desk ${order.station}: send the runner there`;
  }

  /** A runner of this event (the support desk's writes take a registration id from the screen). */
  async function inEvent(event: string, registrationId: string) {
    const { data } = await supabase.from("registrations").select("id").eq("id", registrationId).eq("event_id", event).maybeSingle();
    return !!data;
  }

  // Business rejections come back as 200 {ok:false, message} so the screens show them in the banner.
  async function rpc(fn: string, args: Record<string, unknown>) {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) {
      // A runner in a corporate order (0047's lock): 409 with the lock's words.
      const lock = lockMessage(error);
      if (lock) return NextResponse.json({ ok: false, message: lock }, { status: 409 });
      console.error(`${fn} failed`, error);
      return NextResponse.json({ ok: false, message: "Server error: try again" }, { status: 500 });
    }
    return NextResponse.json(data as RpcResult);
  }

  switch (body.action) {
    case "desk-board": {
      await dispatch(body.eventId);
      if (role !== "desk") {
        const [board, alerts] = await Promise.all([
          loadDeskBoard(body.eventId, body.station),
          body.station ? loadOpenAlerts(body.eventId, body.station) : null,
        ]);
        return NextResponse.json({ ok: true, board, alerts });
      }
      // The assigned desk, whatever the screen asked for. A desk that isn't one of this event's counts as none.
      const [board, alerts] = await Promise.all([
        loadDeskBoard(body.eventId, myDesk),
        myDesk ? loadOpenAlerts(body.eventId, myDesk) : null,
      ]);
      const assignedDesk = myDesk && board.stations.includes(myDesk) ? myDesk : null;
      return NextResponse.json({ ok: true, board, assignedDesk, alerts: assignedDesk ? alerts : null });
    }

    case "desk-lookup": {
      const found = await deskLookup(body.eventId, body.code);
      if (!found) return NextResponse.json({ ok: false, message: `No paid runner or booking for "${body.code}"` });
      return NextResponse.json({ ok: true, lookup: found });
    }

    case "create-order": {
      const station = role === "desk" ? myDesk : body.station;
      if (!station) return NextResponse.json({ ok: false, message: NO_DESK });
      // 0051 (choice H): a desk screen from before the update may still send edited items.
      if (body.items && Object.keys(body.items).length > 0) {
        return NextResponse.json({ ok: false, message: "Item changes are made at the support desk" });
      }
      const sent = await rpc("kit_desk_order", {
        p_event_id: body.eventId,
        p_reg_ids: body.registrationIds,
        p_station: station,
        p_admin: email,
      });
      // 0053 (choice U): a runner sent to the support desk counts on the floor board.
      const answer = (await sent.clone().json().catch(() => null)) as
        | { ok?: boolean; code?: string; result?: string; registrationId?: string }
        | null;
      // The order's log line ("O-1131 8 runner(s) → B-1") gets the codes scanned for it: "· scanned TGCG-4119".
      if (answer?.ok && answer.code && body.scanned?.length) {
        const { data: line } = await supabase
          .from("kit_log")
          .select("id, detail")
          .eq("event_id", body.eventId)
          .eq("action", "order")
          .like("detail", `${answer.code} %`)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (line) {
          const codes = [...new Set(body.scanned.map((c) => c.toUpperCase()))].join(", ");
          const { error } = await supabase
            .from("kit_log")
            .update({ detail: `${line.detail as string} · scanned ${codes}` })
            .eq("id", line.id);
          if (error) console.error("order log scanned codes failed", error);
        }
      }
      if (answer?.result === "support" && answer.registrationId) {
        const { data: reg } = await supabase
          .from("registrations")
          .select("registration_code")
          .eq("id", answer.registrationId)
          .maybeSingle();
        const { error } = await supabase.from("kit_log").insert({
          event_id: body.eventId,
          box_code: station,
          action: "sent-to-support",
          detail: (reg?.registration_code as string | undefined) ?? answer.registrationId,
          actor: email,
        });
        if (error) console.error("sent-to-support log failed", error);
      }
      return sent;
    }

    case "order-preview": {
      const order = await findOpenOrder(body.eventId, body.code);
      if (!order) return NextResponse.json({ ok: false, message: `No open order for ${body.code.toUpperCase()}` });
      const refused = otherDesk(order);
      if (refused) return NextResponse.json({ ok: false, message: refused });
      return NextResponse.json({ ok: true, order });
    }

    case "fulfil": {
      if (role === "desk") {
        // The desk screen sends the order code (O-0012): one small lookup for its station, instead
        // of loading the whole order with its runners. A pigeonhole label falls back to the full lookup.
        const term = body.code.trim().toUpperCase();
        const { data: row } = await supabase
          .from("kit_orders")
          .select("code, station")
          .eq("event_id", body.eventId)
          .eq("code", term)
          .in("status", ["picking", "ready"])
          .maybeSingle();
        const order = row ?? (await findOpenOrder(body.eventId, body.code));
        const refused = order ? otherDesk(order) : myDesk ? null : NO_DESK;
        if (refused) return NextResponse.json({ ok: false, message: refused });
      }
      // A desk screen from before 0049 sends no heroes: it can't scan the SUPERHERO BIBs.
      if (body.runnerCode === undefined || body.bags === undefined || body.heroes === undefined) {
        return NextResponse.json({ ok: false, message: "This screen is out of date: reload the page" });
      }
      const { data, error } = await supabase.rpc("kit_expo_handover", {
        p_event_id: body.eventId,
        p_code: body.code,
        p_bag_code: body.bagCode ?? null,
        p_bags: body.bags,
        p_hero_code: body.heroCode ?? null,
        p_heroes: body.heroes,
        p_runner_code: body.runnerCode,
        p_admin: email,
      });
      if (error) {
        const lock = lockMessage(error);
        if (lock) return NextResponse.json({ ok: false, message: lock }, { status: 409 });
        console.error("kit_expo_handover failed", error);
        return NextResponse.json({ ok: false, message: "Server error: try again" }, { status: 500 });
      }
      const result = data as RpcResult & { registrationIds?: string[] };
      // The "kit collected" WhatsApp goes after the response, so the desk is never kept waiting.
      if (result.ok && result.registrationIds?.length) {
        const ids = result.registrationIds;
        after(() => notifyKitCollected(ids));
      }
      const reply = { ...result };
      delete reply.registrationIds; // runner ids stay on the server
      return NextResponse.json(reply);
    }

    case "cancel-order":
      return rpc("kit_cancel_order", { p_order: body.orderId, p_reason: body.reason, p_admin: email });

    case "bib-retry":
      return rpc("kit_bib_retry", { p_order: body.orderId, p_admin: email });

    case "floor-board": {
      await dispatch(body.eventId);
      // 0053 (choice Q): the board's desks, pickers, refills and last hour, and the declined and over-60 s alerts.
      const [board, alerts] = await Promise.all([loadFloorBoard(body.eventId), loadOpenAlerts(body.eventId)]);
      const extra = await loadFloorExtra(body.eventId, board);
      return NextResponse.json({ ok: true, board, extra, alerts, now: new Date().toISOString() });
    }

    case "tv-board":
      // The TV polls all day, so it keeps offers moving (and, after the answer, the sweep ringing) like the floor board.
      await dispatch(body.eventId);
      return NextResponse.json({ ok: true, board: await loadTvBoard(body.eventId) });

    case "alert-seen":
    case "alert-release": {
      const alertRefused = await alertRefusal(body.alertId, admin ? "admin" : role, myDesk);
      if (alertRefused) return NextResponse.json({ ok: false, message: alertRefused });
      return body.action === "alert-seen"
        ? rpc("kit_alert_seen", { p_alert: body.alertId, p_actor: email, p_label: seenLabel(session) })
        : rpc("kit_alert_release", { p_alert: body.alertId, p_actor: email });
    }

    case "alert-settings":
      return rpc("kit_alert_settings", { p_event_id: body.eventId, p_seconds: body.seconds, p_admin: email });

    case "siren-settings":
      return rpc("kit_siren_settings", { p_event_id: body.eventId, p_seconds: body.seconds, p_admin: email });

    case "release-task":
      return rpc("kit_release_task", { p_task: body.taskId, p_admin: email });

    case "picker-state":
      await dispatch(body.eventId);
      return NextResponse.json({
        ok: true,
        state: await loadPickerState(body.eventId, email),
        // Lets the phone correct its clock for the 60 s offer countdown.
        now: new Date().toISOString(),
        // 0061: an open offer sirens once it is this many seconds old (Configuration -> Volunteers).
        sirenAfterS: await loadSirenAfterS(body.eventId),
        // Volunteer pickers: the items the admin assigned (0033). null = an admin, who ticks them on the screen.
        assigned: role === "picker" ? session.items : null,
      });

    case "set-active": {
      // A volunteer picker works on the items the admin assigned (0033); only an admin's ticks count.
      if (role === "picker" && body.active && session.items.length === 0) {
        return NextResponse.json({ ok: false, message: "No items assigned yet: ask the supervisor" });
      }
      const specialties =
        role === "picker" ? (session.items.length > 0 ? session.items : null) : (body.specialties ?? null);
      return rpc("kit_picker_set_active", {
        p_event_id: body.eventId,
        p_email: email,
        p_name: session.name,
        p_active: body.active,
        p_specialties: specialties,
      });
    }

    case "accept":
      return rpc("kit_accept_task", { p_task: body.taskId, p_email: email });

    case "decline": {
      // 0053: kit_decline_task, then the decline alert. Before 0053 is applied: the decline alone.
      // The frozen decline functions answer "Declined: sent to another picker", but with one free picker the task
      // can come straight back to them: the screen says "back in the queue" instead (the user, 9 Dec).
      const args = { p_task: body.taskId, p_email: email };
      let { data, error } = await supabase.rpc("kit_task_decline", args);
      if (error?.code === "PGRST202") ({ data, error } = await supabase.rpc("kit_decline_task", args));
      if (error) {
        console.error("kit_task_decline failed", error);
        return NextResponse.json({ ok: false, message: "Server error: try again" }, { status: 500 });
      }
      const res = data as RpcResult;
      if (res?.ok && /another picker/i.test(res.message ?? "")) res.message = "Declined: back in the queue";
      return NextResponse.json(res);
    }

    case "pick-bin":
      // Returns the lines in that bin (size / BIB). The screen reloads state afterwards.
      return rpc("kit_pick_bin", { p_task: body.taskId, p_bin: body.bin, p_email: email });

    case "pick-item":
      return rpc("kit_pick_item", { p_task: body.taskId, p_line_ids: body.lineIds, p_scan: body.scan ?? null, p_email: email });

    case "put-away":
      return rpc("kit_put_away", { p_task: body.taskId, p_crate: body.crate, p_email: email });

    case "task-scan":
      // Answers {ok, result, message, hint}; the screen builds its alert from it (0035). kit_expo_scan (0051) takes a
      // T-shirt task's shirt QRs and passes everything else to kit_task_scan.
      return rpc("kit_expo_scan", { p_task: body.taskId, p_code: body.code, p_email: email });

    case "bin-empty":
      return rpc("kit_bin_empty", { p_task: body.taskId, p_bin: body.bin, p_email: email });

    case "bib-missing":
      return rpc("kit_bib_missing", { p_task: body.taskId, p_line: body.lineId, p_email: email });

    case "restock-board":
      // 0066: a volunteer is given one task; an admin's preview (/v?as=restock) claims nothing.
      return NextResponse.json({
        ok: true,
        board: await loadRestockBoard(body.eventId, email, session.role !== "admin"),
        now: new Date().toISOString(),
      });

    case "bin-refilled":
      return rpc("kit_bin_refilled", { p_event_id: body.eventId, p_bin: body.bin, p_email: email });

    case "refill":
      // 0051 (choice G): cartons are retired; kit_refill stays in the database for the frozen tests.
      return NextResponse.json({ ok: false, message: CARTONS_RETIRED });

    case "refill-box":
      return rpc("kit_refill_box", {
        p_event_id: body.eventId,
        p_box: body.box,
        p_to: body.to ?? null,
        p_qty: body.qty,
        p_email: email,
      });

    case "refill-sources": {
      const { data, error } = await supabase.rpc("kit_refill_sources", { p_event_id: body.eventId, p_floor: body.floor });
      if (error) {
        console.error("kit_refill_sources failed", error);
        return NextResponse.json({ ok: false, message: "Server error: try again" }, { status: 500 });
      }
      return NextResponse.json({ ok: true, sources: data ?? [] });
    }

    case "refill-box-info": {
      // The restock screen's box card (0051): what the scanned stock box (T-M-1…) holds. No runner data.
      const box = await loadStockBox(body.eventId, body.box);
      if (!box) return NextResponse.json({ ok: false, message: `Unknown stock box ${body.box.toUpperCase()}` });
      return NextResponse.json({
        ok: true,
        box: { code: box.code, item: box.item, size: box.size, qtyLeft: box.qtyLeft, status: box.status, retail: box.retail, location: box.location },
      });
    }

    case "refill-undo":
      return rpc("kit_refill_undo", { p_event_id: body.eventId, p_email: email });

    case "support-search":
      return NextResponse.json({ ok: true, runners: await searchSupport(body.eventId, body.term, fullMobiles) });

    case "support-runner": {
      const runner = await loadSupportRunner(body.eventId, body.registrationId, fullMobiles);
      if (!runner) return NextResponse.json({ ok: false, message: "Runner not found" });
      return NextResponse.json({ ok: true, runner });
    }

    case "support-remarks":
      return NextResponse.json({ ok: true, list: await loadSupportRemarks(body.eventId, body.state) });

    case "support-stock": {
      const stock = await loadSupportStock(body.eventId);
      if (!stock) return NextResponse.json({ ok: false, message: "Could not load the stock: try again" });
      return NextResponse.json({ ok: true, stock });
    }

    case "support-kit":
      if (!(await inEvent(body.eventId, body.registrationId))) return NextResponse.json({ ok: false, message: "Runner not found" });
      return rpc("kit_support_kit_save", {
        p_reg: body.registrationId,
        p_items: body.items,
        p_reason: body.reason ?? null,
        p_actor: email,
      });

    case "support-remark-close":
      if (!(await inEvent(body.eventId, body.registrationId))) return NextResponse.json({ ok: false, message: "Runner not found" });
      return rpc("kit_support_remark_close", { p_reg: body.registrationId, p_note: body.note ?? null, p_actor: email });

    case "support-cancel-order": {
      const { data: order } = await supabase
        .from("kit_orders")
        .select("id")
        .eq("id", body.orderId)
        .eq("event_id", body.eventId)
        .eq("kind", "expo")
        .maybeSingle();
      if (!order) return NextResponse.json({ ok: false, message: "Order not found" });
      return rpc("kit_cancel_order", { p_order: body.orderId, p_reason: body.reason, p_admin: email });
    }

    case "support-resend-qr": {
      const t = await supportTarget(body.eventId, body.registrationId);
      if (!t.ok) return NextResponse.json(t);
      const sent = await resendWhatsAppConfirmation(t.row.id);
      if (sent === "no-phone") return NextResponse.json({ ok: false, message: "No mobile on the registration: nothing sent" });
      if (!sent) return NextResponse.json({ ok: false, message: "WhatsApp didn't send: try again in a minute" });
      await supportLog(
        body.eventId,
        `QR link resent to the registered mobile: ${t.row.full_name} (BIB ${t.row.bib_number ?? "none"})`,
        email
      );
      return NextResponse.json({ ok: true, message: `QR link sent on WhatsApp to ${t.row.full_name}'s registered mobile` });
    }

    case "support-print-qr": {
      const t = await supportTarget(body.eventId, body.registrationId);
      if (!t.ok) return NextResponse.json(t);
      const passCode = t.row.registration_code;
      if (!passCode) return NextResponse.json({ ok: false, message: "No pass code yet: nothing to print" });
      // The log first: no pass prints without its line (section 6.3).
      const logged = await supportLog(
        body.eventId,
        `QR printed: ${t.row.full_name} (BIB ${t.row.bib_number ?? "none"}) · ${body.reason}`,
        email
      );
      if (!logged) return NextResponse.json({ ok: false, message: "Could not log the print: nothing printed. Try again." });
      const sheet = await qrSheet(body.eventId, { ...t.row, registration_code: passCode });
      return NextResponse.json({ ok: true, message: "Logged. Print the sheet.", sheet });
    }

    case "corp-heroes": {
      const { data: order } = await supabase
        .from("kit_orders")
        .select("id")
        .eq("id", body.orderId)
        .eq("event_id", body.eventId)
        .eq("kind", "corporate")
        .maybeSingle();
      if (!order) return NextResponse.json({ ok: false, message: "Not a corporate order" });
      return rpc("kit_corp_heroes", { p_order: body.orderId, p_qty: body.qty, p_actor: email });
    }

    case "special-list":
      return NextResponse.json({ ok: true, tasks: await loadSpecialTasks(body.eventId), now: new Date().toISOString() });

    case "special-take":
      return rpc("kit_special_take", { p_task: body.taskId, p_email: email });

    case "special-release":
      return rpc("kit_special_release", { p_task: body.taskId, p_email: email, p_is_admin: admin });

    case "special-done":
      return rpc("kit_special_done", { p_task: body.taskId, p_email: email, p_is_admin: admin });

    case "order-edit":
      return rpc("kit_order_edit", { p_order: body.orderId, p_items: body.items, p_email: email, p_is_admin: admin });

    case "stock-settings":
      return rpc("kit_stock_save_settings", {
        p_event_id: body.eventId,
        p_tshirt_cap: body.tshirtCap,
        p_bag_cap: body.bagCap,
        p_threshold_pct: body.thresholdPct,
        p_admin: email,
      });

    case "create-cartons":
      return NextResponse.json({ ok: false, message: CARTONS_RETIRED });


    case "stock-set":
      return rpc("kit_stock_set", { p_event_id: body.eventId, p_code: body.code, p_count: body.count, p_admin: email });

    case "setup-desks":
      return rpc("kit_setup_desks", {
        p_event_id: body.eventId,
        p_stations: body.stations.map((s) => s.toUpperCase()),
        p_holes: body.holes,
        p_admin: email,
      });
  }
}
