import { NextResponse, after } from "next/server";
import { z } from "zod";
import { asAdmin, getAdminSession, levelRefusal, type AdminRole } from "@/lib/admin-auth";
import { needEdit, needView, type ActionRule } from "@/lib/access";
import { createServiceClient } from "@/lib/supabase/server";
import { loadCorpOrders, loadCorpTask } from "@/lib/corporate";
import { loadOpenAlerts, pushSweep } from "@/lib/push";
import { dispatch } from "@/lib/expo";
import { loadCorpBoard } from "@/lib/corp-board";

export const runtime = "nodejs";

/*
 * Corporate packing, Part 2 (0047; docs/inventory-and-corporate-orders-plan-part2.md, Task 5).
 * Orders (list, preview, create) and, from 0048, shorts, top-ups and closing a short: admins. Packing (a task's state and every step of it): pickers and admins. The 0047
 * functions check that the task is accepted by the signed-in email (kit_corp_check), so a picker can only work on
 * their own task. The actor is always the session's email, never the body.
 * 0050 (choice I): pack-first marks or clears an order's Pack first (admins); kit_dispatch offers those orders first.
 * 0053 (choice R): corp-board is the Corporate floor board (admins): it keeps offers moving like the Expo board.
 * Refusals come back as 200 {ok:false, message} in the function's own words; server errors as 500 "Server error: try
 * again". Every answer that changes a task carries the fresh task (loadCorpTask), so the screen redraws from one source.
 * No runner data leaves here: companies, codes, items, sizes, quantities, BIB numbers and locations only.
 * 0058: staff by their level's page (ACTION_PAGE); packing stays with pickers and admins.
 * 0072: take adds the task's item to another box of the same order (kit_corp_box_take), so a small order isn't one
 * half-empty box per item; leave finishes a task whose item is all packed and leaves its box open for the next item.
 * 0073: the packed boxes go in any free zone: zone-check answers the zone label scanned, and the first box dropped takes
 * the zone (kit_corp_drop). No zone is given out and none fills up: zone and zone-full stay for a page not reloaded.
 * 0074: drop takes a box's manifest (MF-) as well as its label (CB-): kit_corp_drop finds the box (newest manifest only).
 */

const uuid = z.string().uuid();
const eventId = uuid;
const taskId = uuid;
const code = z.string().trim().min(1).max(60);
const station = z.string().trim().min(1).max(20);
const company = z.string().trim().min(1).max(200);

const bodySchema = z.discriminatedUnion("action", [
  // admin
  z.object({ action: z.literal("orders"), eventId }),
  z.object({ action: z.literal("corp-board"), eventId }),
  z.object({ action: z.literal("preview"), eventId, company }),
  z.object({ action: z.literal("create"), eventId, company }),
  // admin, 0048: shorts from the Corporate page (choice L), top-ups (choice M), closing a short (choice K)
  z.object({
    action: z.literal("short"),
    eventId,
    orderId: uuid,
    item: z.string().trim().min(1, "Pick the item").max(20),
    size: z.string().trim().max(5).nullable().optional(),
    qty: z.number().int().min(0).max(100000),
    note: z.string().trim().max(200, "Keep the note to 200 characters").nullable().optional(),
  }),
  z.object({ action: z.literal("topup"), eventId, shortId: uuid }),
  // admin, 0050 (choice I)
  z.object({ action: z.literal("pack-first"), eventId, orderId: uuid, on: z.boolean() }),
  // admin, 0077: the order's BIBs (grouped by hand) as one packet: its label printed, straight to the handover.
  z.object({ action: z.literal("bib-packet"), eventId, orderId: uuid, station }),
  z.object({
    action: z.literal("short-close"),
    eventId,
    shortId: uuid,
    reason: z.string().trim().min(3, "Enter a reason (at least 3 characters)").max(200),
  }),
  // picker
  z.object({ action: z.literal("task"), taskId }),
  z.object({ action: z.literal("box-new"), taskId, station }),
  z.object({ action: z.literal("box-label"), taskId, code }),
  // 0072: add this task's item to a box of the same order (the box's label scanned).
  z.object({ action: z.literal("take"), taskId, box: code }),
  // 0072: the item is all packed: leave the open box for the next item and finish the task.
  z.object({ action: z.literal("leave"), taskId }),
  z.object({ action: z.literal("whole"), taskId, code }),
  z.object({ action: z.literal("source"), taskId, code }),
  z.object({
    action: z.literal("add"),
    taskId,
    qty: z.number().int().min(0).max(100000),
    grams: z.number().min(0).max(1000000).nullable().optional(),
  }),
  z.object({ action: z.literal("shirt"), taskId, code }),
  z.object({
    action: z.literal("bib"),
    taskId,
    folder: code,
    first: code,
    last: code,
    count: z.number().int().min(0).max(100000).nullable().optional(),
  }),
  // 0065 (choice N): one SUPERHERO BIB from a SUPERHERO file (the file scanned, then the common SUPERHERO QR).
  z.object({ action: z.literal("hero"), taskId, file: code, code }),
  z.object({ action: z.literal("undo"), taskId }),
  z.object({ action: z.literal("close"), taskId, station }),
  z.object({ action: z.literal("check"), taskId, manifest: code, box: code }),
  z.object({ action: z.literal("reopen"), taskId, box: code }),
  z.object({ action: z.literal("reprint"), taskId, kind: z.enum(["order_box", "manifest"]), code, station }),
  // 0073: the zone label scanned on the drop screen (any free zone). zone and zone-full: the page before 0073 only.
  z.object({ action: z.literal("zone-check"), taskId, zone: code }),
  z.object({ action: z.literal("zone"), taskId }),
  z.object({ action: z.literal("zone-full"), taskId }),
  z.object({ action: z.literal("drop"), taskId, zone: code, box: code }),
]);

type Body = z.infer<typeof bodySchema>;
type Action = Body["action"];

const ADMIN_ONLY = new Set<Action>(["orders", "corp-board", "preview", "create", "short", "topup", "short-close", "pack-first", "bib-packet"]);

/** What each action needs from a staff level (0058; docs/access-management-plan.md Task 10). */
const ACTION_PAGE: Record<Action, ActionRule> = {
  orders: needView("corporate"),
  // The Floor board's Corporate board polls it (choice D).
  "corp-board": needView("floor"),
  preview: needView("corporate"),
  create: needEdit("corporate"),
  short: needEdit("corporate"),
  topup: needEdit("corporate"),
  "pack-first": needEdit("corporate"),
  "bib-packet": needEdit("corporate"),
  "short-close": needEdit("corporate"),
  // Packing: pickers (and admins) only.
  task: null,
  "box-new": null,
  "box-label": null,
  take: null,
  leave: null,
  whole: null,
  source: null,
  add: null,
  shirt: null,
  bib: null,
  hero: null,
  undo: null,
  close: null,
  check: null,
  reopen: null,
  reprint: null,
  "zone-check": null,
  zone: null,
  "zone-full": null,
  drop: null,
};

function allowed(role: AdminRole | null, action: Action): boolean {
  if (role === "admin") return true;
  if (role === "picker") return !ADMIN_ONLY.has(action);
  return false;
}

type RpcResult = { ok: boolean; message?: string } & Record<string, unknown>;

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
  // 0053 (choice C): offers and alerts ring from the requests, after the answer is sent.
  if ("eventId" in body) {
    const sweepEvent = body.eventId;
    after(() => pushSweep(sweepEvent));
  }

  const supabase = createServiceClient();
  const email = session.email.toLowerCase();

  /** Calls a 0047 function. null = a server error (logged). */
  async function call(fn: string, args: Record<string, unknown>): Promise<RpcResult | null> {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) {
      console.error(`${fn} failed`, error);
      return null;
    }
    return data as RpcResult;
  }

  /** A packing step: the function's answer plus the task as it is now. */
  async function step(fn: string, args: Record<string, unknown>) {
    const result = await call(fn, args);
    if (!result) return SERVER_ERROR();
    const task = "taskId" in body ? await loadCorpTask(body.taskId) : null;
    return NextResponse.json({ ...result, task });
  }

  try {
    switch (body.action) {
      case "orders":
        return NextResponse.json({ ok: true, orders: await loadCorpOrders(body.eventId) });

      case "corp-board": {
        await dispatch(body.eventId);
        const [board, alerts] = await Promise.all([loadCorpBoard(body.eventId), loadOpenAlerts(body.eventId)]);
        return NextResponse.json({ ok: true, board, alerts, now: new Date().toISOString() });
      }

      case "preview": {
        const res = await call("kit_corp_order_preview", { p_event_id: body.eventId, p_group: body.company });
        return res ? NextResponse.json(res) : SERVER_ERROR();
      }

      case "create": {
        const res = await call("kit_corp_order_create", { p_event_id: body.eventId, p_group: body.company, p_admin: email });
        return res ? NextResponse.json(res) : SERVER_ERROR();
      }

      // Each answers with the fresh orders, so the Corporate page's Orders tab redraws from one source. The order must
      // be the event's: the shorts and top-ups are checked against it by the function, the event here.
      case "short": {
        const { data: o } = await supabase.from("kit_orders").select("id").eq("id", body.orderId).eq("event_id", body.eventId).maybeSingle();
        if (!o) return NextResponse.json({ ok: false, message: "Order not found" });
        const res = await call("kit_corp_short_report", {
          p_order: body.orderId,
          p_item: body.item,
          p_size: body.size ?? null,
          p_qty: body.qty,
          p_note: body.note ?? null,
          p_source: "admin",
          p_actor: email,
        });
        return res ? NextResponse.json({ ...res, orders: await loadCorpOrders(body.eventId) }) : SERVER_ERROR();
      }

      case "bib-packet": {
        const { data: o } = await supabase.from("kit_orders").select("id").eq("id", body.orderId).eq("event_id", body.eventId).maybeSingle();
        if (!o) return NextResponse.json({ ok: false, message: "Order not found" });
        const res = await call("kit_corp_bib_packet", { p_order: body.orderId, p_station: body.station, p_admin: email });
        return res ? NextResponse.json({ ...res, orders: await loadCorpOrders(body.eventId) }) : SERVER_ERROR();
      }

      case "pack-first": {
        const { data: o } = await supabase.from("kit_orders").select("id").eq("id", body.orderId).eq("event_id", body.eventId).maybeSingle();
        if (!o) return NextResponse.json({ ok: false, message: "Order not found" });
        const res = await call("kit_corp_pack_first", { p_order: body.orderId, p_on: body.on, p_admin: email });
        return res ? NextResponse.json({ ...res, orders: await loadCorpOrders(body.eventId) }) : SERVER_ERROR();
      }

      case "topup":
      case "short-close": {
        const { data: sh } = await supabase
          .from("kit_order_shorts")
          .select("id, kit_orders!inner(event_id)")
          .eq("id", body.shortId)
          .eq("kit_orders.event_id", body.eventId)
          .maybeSingle();
        if (!sh) return NextResponse.json({ ok: false, message: "Short not found" });
        const res =
          body.action === "topup"
            ? await call("kit_corp_topup", { p_short: body.shortId, p_admin: email })
            : await call("kit_corp_short_close", { p_short: body.shortId, p_reason: body.reason, p_admin: email });
        return res ? NextResponse.json({ ...res, orders: await loadCorpOrders(body.eventId) }) : SERVER_ERROR();
      }

      case "task": {
        const task = await loadCorpTask(body.taskId);
        if (!task) return NextResponse.json({ ok: false, message: "Task not found" });
        return NextResponse.json({ ok: true, task });
      }

      case "box-new":
        return step("kit_corp_box_new", { p_task: body.taskId, p_station: body.station, p_email: email });

      case "box-label":
        return step("kit_corp_box_label", { p_task: body.taskId, p_code: body.code, p_email: email });

      case "take":
        return step("kit_corp_box_take", { p_task: body.taskId, p_box: body.box, p_email: email });

      case "leave":
        return step("kit_corp_box_leave", { p_task: body.taskId, p_email: email });

      case "whole":
        return step("kit_corp_take_whole", { p_task: body.taskId, p_stock: body.code, p_email: email });

      case "source":
        return step("kit_corp_source", { p_task: body.taskId, p_stock: body.code, p_email: email });

      case "add":
        return step("kit_corp_add", { p_task: body.taskId, p_qty: body.qty, p_grams: body.grams ?? null, p_email: email });

      case "shirt":
        return step("kit_corp_shirt", { p_task: body.taskId, p_code: body.code, p_email: email });

      case "bib":
        return step("kit_corp_bib", {
          p_task: body.taskId,
          p_folder: body.folder,
          p_first: body.first,
          p_last: body.last,
          p_count: body.count ?? null,
          p_email: email,
        });

      case "hero":
        return step("kit_corp_hero", { p_task: body.taskId, p_file: body.file, p_code: body.code, p_email: email });

      case "undo":
        return step("kit_corp_undo", { p_task: body.taskId, p_email: email });

      case "close":
        return step("kit_corp_box_close", { p_task: body.taskId, p_station: body.station, p_email: email });

      case "check":
        return step("kit_corp_box_check", { p_task: body.taskId, p_manifest: body.manifest, p_box: body.box, p_email: email });

      case "reopen":
        return step("kit_corp_box_reopen", { p_task: body.taskId, p_box: body.box, p_email: email });

      case "zone-check":
        return step("kit_corp_zone_check", { p_task: body.taskId, p_zone: body.zone, p_email: email });

      case "zone":
        return step("kit_corp_zone", { p_task: body.taskId, p_email: email });

      case "zone-full":
        return step("kit_corp_zone_full", { p_task: body.taskId, p_email: email });

      case "drop":
        return step("kit_corp_drop", { p_task: body.taskId, p_zone: body.zone, p_box: body.box, p_email: email });

      case "reprint": {
        // A picker reprints only a box (or its manifest) of the task they hold; an admin any of the event's.
        const { data: t } = await supabase
          .from("kit_tasks")
          .select("id, status, picker_id, kit_orders!kit_tasks_order_id_fkey!inner(event_id)")
          .eq("id", body.taskId)
          .maybeSingle();
        if (!t) return NextResponse.json({ ok: false, message: "Task not found" });
        const event = (t.kit_orders as unknown as { event_id: string }).event_id;
        const ref = body.code.toUpperCase();
        if (!asAdmin(session)) {
          const { data: mine } = t.picker_id
            ? await supabase.from("kit_pickers").select("email").eq("id", t.picker_id).maybeSingle()
            : { data: null };
          if (t.status !== "accepted" || (mine as { email: string } | null)?.email !== email) {
            return NextResponse.json({ ok: false, message: "Accept the task first" });
          }
          let boxCode = ref;
          if (body.kind === "manifest") {
            const { data: m } = await supabase.from("kit_manifests").select("box_id").eq("code", ref).maybeSingle();
            const { data: b } = m
              ? await supabase.from("kit_boxes").select("code, task_id").eq("id", (m as { box_id: string }).box_id).maybeSingle()
              : { data: null };
            if ((b as { task_id: string } | null)?.task_id !== body.taskId) {
              return NextResponse.json({ ok: false, message: `${ref} isn't a manifest of this task` });
            }
            boxCode = (b as { code: string }).code;
          }
          const { data: own } = await supabase.from("kit_boxes").select("id").eq("code", boxCode).eq("task_id", body.taskId).maybeSingle();
          if (!own) return NextResponse.json({ ok: false, message: `${boxCode} isn't a box of this task` });
        }
        const res = await call("kit_print_send", {
          p_event_id: event,
          p_station: body.station,
          p_kind: body.kind,
          p_refs: [ref],
          p_actor: email,
        });
        return res ? NextResponse.json(res) : SERVER_ERROR();
      }
    }
  } catch (err) {
    console.error(`corporate ${body.action} failed`, err);
    return SERVER_ERROR();
  }
}
