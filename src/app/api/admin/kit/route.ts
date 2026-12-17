import { NextResponse, after } from "next/server";
import { z } from "zod";
import { getAdminSession, levelRefusal } from "@/lib/admin-auth";
import { needEdit, needView, type ActionRule } from "@/lib/access";
import { createServiceClient } from "@/lib/supabase/server";
import { HANDOVER_PHOTO_BUCKET, searchDeskRunners } from "@/lib/kit";
import { loadHandoverOrder, loadHandoverOrders } from "@/lib/corporate-handover";
import { lockMessage } from "@/lib/kit-lock";
import { createOverrideCode, sendHandoverCode, verifyAdminCode, verifyHandoverCode } from "@/lib/kit-handover-codes";
import { notifyCorpCollected } from "@/lib/corp-collected";
import { TSHIRT_SIZES } from "@/lib/registration-schema";

export const runtime = "nodejs";

const code = z.string().trim().min(1).max(60);
const eventId = z.string().uuid();
const group = z.string().trim().min(1).max(200);
const orderId = z.string().uuid();
const sixDigits = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code");

/*
 * The Expo counter (lookup, collect) and desk-collect went on 10 Dec: every runner goes through a desk
 * (docs/expo-page-design.md sections 2.5, 6.1). kit_collect and kit_desk_collect stay in the database (frozen tests).
 */
const bodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("set-channel"),
    eventId,
    pocName: z.string().trim().min(1).max(200),
    channel: z.enum(["expo", "corporate"]),
  }),
  // 0048: the corporate handover desk works on orders (the old stage and groups actions are gone).
  z.object({ action: z.literal("handover-orders"), eventId }),
  z.object({ action: z.literal("handover-order"), eventId, orderId }),
  z.object({
    action: z.literal("handover"),
    eventId,
    orderId,
    // 0042: an authorised receiver, a verified code (WhatsApp or admin) and the uploaded photo.
    receiverId: z.string().uuid("Pick the receiver"),
    codeId: z.string().uuid("Verify the WhatsApp code first"),
    photoPath: z.string().trim().min(1, "Take a photo of the receiver with the boxes").max(200),
    boxCodes: z.array(code).min(1, "Scan every box out").max(500),
    // 0048 (choice B): hand over the boxes in a zone although items are still to come.
    confirmPart: z.boolean().optional(),
    // 17 Dec: an admin skipped scanning the boxes out (they had already gone to the company): logged.
    scanSkipped: z.boolean().optional(),
  }),
  // 0048 (choice J): the rep counted fewer than the list. kit_corp_short_report checks item, size and how many.
  z.object({
    action: z.literal("short"),
    eventId,
    orderId,
    item: z.string().trim().min(1, "Pick the item").max(20),
    size: z.string().trim().max(5).nullable().optional(),
    qty: z.number().int().min(0).max(100000),
    note: z.string().trim().max(200, "Keep the note to 200 characters").nullable().optional(),
  }),
  z.object({ action: z.literal("handover-send-code"), eventId, group, receiverId: z.string().uuid("Pick the receiver") }),
  z.object({ action: z.literal("handover-verify-code"), codeId: z.string().uuid("Send a code first"), code: sixDigits }),
  z.object({ action: z.literal("handover-admin-code"), eventId, group, code: sixDigits }),
  z.object({
    action: z.literal("receiver-add"),
    eventId,
    group,
    name: z.string().trim().min(2, "Enter the receiver's name").max(120),
    mobile: z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a 10-digit mobile number"),
  }),
  z.object({ action: z.literal("receiver-remove"), receiverId: z.string().uuid() }),
  z.object({
    action: z.literal("override-code"),
    eventId,
    group,
    reason: z.string().trim().min(3, "Enter a reason (at least 3 characters)").max(200),
  }),
  z.object({ action: z.literal("handover-photo-url"), handoverId: z.string().uuid() }),
  z.object({ action: z.literal("desk-search"), eventId, term: z.string().trim().min(2, "Type at least 2 characters").max(100) }),
  z.object({
    action: z.literal("swap-size"),
    registrationId: z.string().uuid(),
    size: z.enum(TSHIRT_SIZES),
    reason: z.string().trim().max(200).optional(),
  }),
]);

type Body = z.infer<typeof bodySchema>;
type RpcResult = { ok: boolean; message?: string } & Record<string, unknown>;

/** What each action needs from a staff level (0058; docs/access-management-plan.md Task 10). */
const ACTION_PAGE: Record<Body["action"], ActionRule> = {
  "set-channel": needEdit("corporate"),
  "handover-orders": needView("corporate"),
  "handover-order": needView("corporate"),
  handover: needEdit("corporate"),
  short: needEdit("corporate"),
  "handover-send-code": needEdit("corporate"),
  "handover-verify-code": needEdit("corporate"),
  "handover-admin-code": needEdit("corporate"),
  "receiver-add": needEdit("corporate"),
  "receiver-remove": needEdit("corporate"),
  "override-code": needEdit("corporate"),
  "handover-photo-url": needView("corporate"),
  // No dashboard screen sends these (choice F).
  "desk-search": null,
  "swap-size": null,
};

const HANDOVER_ACTIONS = new Set<z.infer<typeof bodySchema>["action"]>([
  "handover-orders",
  "handover-order",
  "handover",
  "short",
  "handover-send-code",
  "handover-verify-code",
  "handover-admin-code",
]);

export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session?.role) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  const body = parsed.data;
  // Admins: everything. Staff (0058): what their level allows (ACTION_PAGE). Handover volunteers (0031): the
  // corporate handover actions only, which carry company names, order and box codes, items and quantities, never
  // runner details. Everyone else: nothing.
  const refusal = levelRefusal(session, ACTION_PAGE[body.action]);
  if (refusal) return refusal;
  const allowed =
    session.role === "staff" || session.authorized || (session.role === "handover" && HANDOVER_ACTIONS.has(body.action));
  if (!allowed) return NextResponse.json({ error: "Not allowed for your role" }, { status: 403 });
  const supabase = createServiceClient();

  // The RPCs return {ok, message, ...}; a business rejection is a 200 with ok:false
  // so the scan screens can show the reason in their banner without special-casing.
  // A runner in a corporate order (0047's lock) answers 409 with the lock's words.
  async function rpc(fn: string, args: Record<string, unknown>) {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) {
      const lock = lockMessage(error);
      if (lock) return NextResponse.json({ ok: false, message: lock, error: lock }, { status: 409 });
      console.error(`${fn} failed`, error);
      return NextResponse.json({ ok: false, message: "Server error, scan again" }, { status: 500 });
    }
    return NextResponse.json(data as RpcResult);
  }

  // A handover desk step (0048): the function's answer plus the order as it is now, so the screen redraws from one
  // source. Nothing changed on a refusal, but the fresh order still shows what the desk should see.
  async function withOrder(event: string, order: string, fn: string, args: Record<string, unknown>, then?: (data: RpcResult) => void) {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) {
      console.error(`${fn} failed`, error);
      return NextResponse.json({ ok: false, message: "Server error: try again" }, { status: 500 });
    }
    then?.(data as RpcResult);
    return NextResponse.json({ ...(data as RpcResult), order: await loadHandoverOrder(event, order) });
  }

  switch (body.action) {
    case "set-channel": {
      // A company with a corporate order (0047) keeps its runners where they are: the order is packed from them.
      const { data: order } = await supabase
        .from("kit_orders")
        .select("code")
        .eq("event_id", body.eventId)
        .eq("kind", "corporate")
        .eq("kit_group", body.pocName)
        .maybeSingle();
      if (order) {
        return NextResponse.json({ ok: false, message: `${body.pocName} has an order: its runners can't change channel` });
      }
      // Only runners with no box yet: once a runner is boxed, changing channel would orphan their items.
      // A company can have over 1,000 runners: read them a page at a time, and send ids in batches (a long id list
      // in one request is refused as Bad Request).
      const PAGE = 1000;
      const BATCH = 200;
      const ids: string[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data: page, error: readError } = await supabase
          .from("registrations")
          .select("id")
          .eq("event_id", body.eventId)
          .eq("payment_status", "paid")
          .eq("poc_name", body.pocName)
          .order("id")
          .range(from, from + PAGE - 1);
        if (readError) {
          console.error("set-channel read failed", readError);
          return NextResponse.json({ ok: false, message: "Could not read registrations" }, { status: 500 });
        }
        ids.push(...(page ?? []).map((r) => r.id as string));
        if (!page || page.length < PAGE) break;
      }

      const boxedIds = new Set<string>();
      for (let i = 0; i < ids.length; i += BATCH) {
        const { data: boxed, error: boxedError } = await supabase
          .from("kit_items")
          .select("registration_id")
          .in("registration_id", ids.slice(i, i + BATCH));
        if (boxedError) {
          console.error("set-channel boxed read failed", boxedError);
          return NextResponse.json({ ok: false, message: "Could not read boxed runners" }, { status: 500 });
        }
        for (const r of boxed ?? []) boxedIds.add(r.registration_id as string);
      }
      const free = ids.filter((id) => !boxedIds.has(id));

      let done = 0;
      for (let i = 0; i < free.length; i += BATCH) {
        const { error } = await supabase
          .from("registrations")
          .update({
            kit_channel: body.channel,
            kit_group: body.channel === "corporate" ? body.pocName : null,
          })
          .in("id", free.slice(i, i + BATCH));
        if (error) {
          const lock = lockMessage(error);
          if (lock) return NextResponse.json({ ok: false, message: lock, error: lock }, { status: 409 });
          console.error("set-channel failed", error);
          const part = done > 0 ? `: ${done} of ${free.length} changed, try again to finish` : "";
          return NextResponse.json({ ok: false, message: `Could not update channel${part}` }, { status: 500 });
        }
        done += Math.min(BATCH, free.length - i);
      }
      return NextResponse.json({
        ok: true,
        updated: free.length,
        skipped: ids.length - free.length,
        message:
          ids.length - free.length > 0
            ? `${free.length} updated, ${ids.length - free.length} already boxed (unchanged)`
            : `${free.length} updated`,
      });
    }

    case "handover-orders":
      return NextResponse.json({ ok: true, orders: await loadHandoverOrders(body.eventId) });

    case "handover-order": {
      const order = await loadHandoverOrder(body.eventId, body.orderId);
      if (!order) return NextResponse.json({ ok: false, message: "Order not found" });
      return NextResponse.json({ ok: true, order });
    }

    case "handover": {
      // An order of this event only (the photo path is checked against the order's event in kit_corp_handover).
      if (!(await loadHandoverOrder(body.eventId, body.orderId))) {
        return NextResponse.json({ ok: false, message: "Order not found" });
      }
      if (body.scanSkipped && !session.authorized) {
        return NextResponse.json({ ok: false, message: "Only an admin can skip scanning the boxes out" });
      }
      // kit_corp_handover checks the path's shape and that no other handover used it; this checks it was uploaded.
      const { data: uploaded } = await supabase.storage.from(HANDOVER_PHOTO_BUCKET).exists(body.photoPath);
      if (!uploaded) {
        return NextResponse.json({ ok: false, message: "The photo upload wasn't recognised: take it again" });
      }
      return withOrder(
        body.eventId,
        body.orderId,
        "kit_corp_handover",
        {
          p_order: body.orderId,
          p_receiver_id: body.receiverId,
          p_code_id: body.codeId,
          p_photo_path: body.photoPath,
          p_codes: body.boxCodes,
          p_actor: session.email,
          p_confirm_part: body.confirmPart ?? false,
        },
        (data) => {
          // Gap 6: the order is complete, so its runners get "collected by HR", after this answer (the desk never waits).
          if (data.ok && data.fulfilled === true) after(() => notifyCorpCollected(body.orderId));
          // 17 Dec: the boxes weren't scanned out at the desk: say so in the log.
          if (data.ok && body.scanSkipped) {
            after(async () => {
              const { data: o } = await supabase.from("kit_orders").select("code, kit_group").eq("id", body.orderId).maybeSingle();
              const { error } = await supabase.from("kit_log").insert({
                event_id: body.eventId,
                action: "handover-note",
                detail: `${o?.code ?? "?"} ${o?.kit_group ?? ""}: ${body.boxCodes.length} boxes not scanned out at the desk (an admin skipped the scan: the boxes had already gone)`,
                actor: session.email,
              });
              if (error) console.error("handover-note log failed", error);
            });
          }
        }
      );
    }

    case "short": {
      if (!(await loadHandoverOrder(body.eventId, body.orderId))) {
        return NextResponse.json({ ok: false, message: "Order not found" });
      }
      return withOrder(body.eventId, body.orderId, "kit_corp_short_report", {
        p_order: body.orderId,
        p_item: body.item,
        p_size: body.size ?? null,
        p_qty: body.qty,
        p_note: body.note ?? null,
        p_source: "desk",
        p_actor: session.email,
      });
    }

    case "handover-send-code":
      return NextResponse.json(await sendHandoverCode(body.eventId, body.group, body.receiverId));

    case "handover-verify-code":
      return NextResponse.json(await verifyHandoverCode(body.codeId, body.code));

    case "handover-admin-code":
      return NextResponse.json(await verifyAdminCode(body.eventId, body.group, body.code));

    case "receiver-add":
      return rpc("kit_receiver_add", {
        p_event_id: body.eventId,
        p_group: body.group,
        p_name: body.name,
        p_mobile: body.mobile,
        p_admin: session.email,
      });

    case "receiver-remove":
      return rpc("kit_receiver_remove", { p_id: body.receiverId, p_admin: session.email });

    case "override-code":
      return NextResponse.json(await createOverrideCode(body.eventId, body.group, body.reason, session.email));

    case "handover-photo-url": {
      const { data: h } = await supabase.from("kit_handovers").select("photo_path").eq("id", body.handoverId).maybeSingle();
      if (!h?.photo_path) return NextResponse.json({ ok: false, message: "No photo for this handover" });
      const { data: signed, error } = await supabase.storage
        .from(HANDOVER_PHOTO_BUCKET)
        .createSignedUrl(h.photo_path as string, 600);
      if (error || !signed) return NextResponse.json({ ok: false, message: "Could not open the photo" });
      return NextResponse.json({ ok: true, url: signed.signedUrl });
    }

    case "desk-search":
      return NextResponse.json({ ok: true, runners: await searchDeskRunners(body.eventId, body.term) });

    case "swap-size":
      // 0051 (choice I): a size swap is a kit change, stock-checked, on the runner. kit_swap_size stays in the
      // database (frozen tests); a screen open from before the update gets the words.
      return NextResponse.json({ ok: false, message: "Size swaps are made with Change kit on the support desk" });
  }
}
