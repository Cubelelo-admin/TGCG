import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { SIZES } from "@/lib/inventory-shared";
import { allRows, quiet } from "@/lib/inventory";
import { loadCorpShorts } from "@/lib/corporate";
import {
  CORP_ITEM_ORDER,
  isPickerItem,
  type CorpBoxStatus,
  type CorpHandoverInfo,
  type CorpRunnerStatus,
  type HandoverLine,
  type HandoverOrderRow,
  type HandoverOrderView,
  type PickerItem,
} from "@/lib/corporate-shared";

/*
 * Read side of the corporate handover (0048; docs/inventory-and-corporate-orders-plan-part3.md, Task 3). Writes go
 * through kit_corp_handover and the short functions (/api/admin/kit, /api/admin/kit/corporate).
 * The desk's shapes (the order list, one order) hold companies, order and box codes, items, sizes, quantities, BIB
 * runs, zones and the company's receivers (name and last 4 digits): no runner details (spec 14). The Kit page's info
 * (full receiver mobiles) and the exceptions desk's per-runner status are for admins and desk staff only.
 * Every loader returns empty before 0048 is applied, as the inventory loaders do.
 */

const sizeRank = (s: string | null) => (s ? SIZES.indexOf(s as (typeof SIZES)[number]) : -1);
const itemRank = (i: string) => CORP_ITEM_ORDER.indexOf(i as PickerItem);
const zoneSort = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

const IST = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});
const ist = (iso: string) => IST.format(new Date(iso));

type OrderRow = {
  id: string;
  code: string;
  kit_group: string;
  status: "picking" | "ready" | "fulfilled" | "cancelled";
  ready_at: string | null;
  created_at: string;
  fulfilled_at: string | null;
};
type TaskRow = { order_id: string; kind: string; status: string };
type BoxRow = { id: string; order_id: string; code: string; box_no: number; status: CorpBoxStatus; zone_id: string | null };
type Verified = "otp" | "override" | null;

/** The orders, tasks, boxes and zones the desk's rows are made from. orderIds null = every corporate order. */
async function readOrders(eventId: string, orderIds: string[] | null) {
  const supabase = createServiceClient();
  const orders = (
    await allRows<OrderRow>("handover orders", (from, to) => {
      let q = supabase
        .from("kit_orders")
        .select("id, code, kit_group, status, ready_at, created_at, fulfilled_at")
        .eq("event_id", eventId)
        .eq("kind", "corporate");
      if (orderIds) q = q.in("id", orderIds);
      return q.order("created_at").range(from, to);
    })
  ).filter((o) => o.status !== "cancelled");
  const ids = orders.map((o) => o.id);
  if (ids.length === 0) return { orders, tasks: [] as TaskRow[], boxes: [] as BoxRow[], zoneCode: new Map<string, string>(), openShorts: new Map<string, number>() };

  const [tasks, boxes, zones, shorts] = await Promise.all([
    allRows<TaskRow>("handover tasks", (from, to) =>
      supabase.from("kit_tasks").select("order_id, kind, status").in("order_id", ids).order("id").range(from, to)
    ),
    allRows<BoxRow>("handover boxes", (from, to) =>
      supabase.from("kit_boxes").select("id, order_id, code, box_no, status, zone_id").in("order_id", ids).order("box_no").range(from, to)
    ),
    allRows<{ id: string; code: string }>("handover zones", (from, to) =>
      supabase.from("kit_zones").select("id, code").eq("event_id", eventId).order("code").range(from, to)
    ),
    allRows<{ order_id: string }>("handover shorts", (from, to) =>
      supabase.from("kit_order_shorts").select("order_id").in("order_id", ids).eq("status", "open").order("id").range(from, to)
    ),
  ]);
  const openShorts = new Map<string, number>();
  for (const s of shorts) openShorts.set(s.order_id, (openShorts.get(s.order_id) ?? 0) + 1);
  return { orders, tasks, boxes, zoneCode: new Map(zones.map((z) => [z.id, z.code])), openShorts };
}

function toRow(o: OrderRow, data: Awaited<ReturnType<typeof readOrders>>): HandoverOrderRow {
  const tasks = data.tasks.filter((t) => t.order_id === o.id && t.status !== "cancelled");
  const boxes = data.boxes.filter((b) => b.order_id === o.id);
  const staged = boxes.filter((b) => b.status === "staged");
  const zones = [...new Set(staged.map((b) => (b.zone_id ? data.zoneCode.get(b.zone_id) : undefined)).filter((z): z is string => !!z))];
  return {
    id: o.id,
    code: o.code,
    company: o.kit_group,
    status: o.status as HandoverOrderRow["status"],
    readyAt: o.ready_at,
    zones: zones.sort(zoneSort),
    tasks: { done: tasks.filter((t) => t.status === "done").length, total: tasks.length },
    boxes: { total: boxes.length, staged: staged.length, handedOver: boxes.filter((b) => b.status === "handed_over").length },
    openShorts: data.openShorts.get(o.id) ?? 0,
  };
}

const STATUS_RANK: Record<HandoverOrderRow["status"], number> = { ready: 0, picking: 1, fulfilled: 2 };

/** The desk's list (choice D): ready first (oldest ready first), then in progress, then handed over. */
export async function loadHandoverOrders(eventId: string): Promise<HandoverOrderRow[]> {
  const data = await readOrders(eventId, null);
  return data.orders
    .map((o) => toRow(o, data))
    .sort(
      (a, b) =>
        STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
        (a.status === "ready" ? (a.readyAt ?? "").localeCompare(b.readyAt ?? "") : 0) ||
        a.company.localeCompare(b.company)
    );
}

/** Lines of one box as the desk shows them: a quantity per item and size, BIB lines as runs (touching runs joined). */
function boxLines(lines: LineRow[]): HandoverLine[] {
  const sums = new Map<string, HandoverLine>();
  const runs: HandoverLine[] = [];
  for (const l of lines) {
    if (l.item === "bib" && l.bib_from != null && l.bib_to != null) {
      runs.push({ item: "bib", size: null, qty: l.qty, bibFrom: l.bib_from, bibTo: l.bib_to });
      continue;
    }
    const k = `${l.item}|${l.size ?? ""}`;
    const row = sums.get(k) ?? { item: l.item, size: l.size, qty: 0, bibFrom: null, bibTo: null };
    row.qty += l.qty;
    sums.set(k, row);
  }
  runs.sort((a, b) => (a.bibFrom ?? 0) - (b.bibFrom ?? 0));
  const joined: HandoverLine[] = [];
  for (const r of runs) {
    const last = joined.at(-1);
    if (last && last.bibTo != null && r.bibFrom === last.bibTo + 1) {
      last.bibTo = r.bibTo;
      last.qty += r.qty;
    } else joined.push({ ...r });
  }
  const rest = [...sums.values()].sort((a, b) => itemRank(a.item) - itemRank(b.item) || sizeRank(a.size) - sizeRank(b.size));
  const bibAt = rest.findIndex((l) => itemRank(l.item) > itemRank("bib"));
  return bibAt < 0 ? [...rest, ...joined] : [...rest.slice(0, bibAt), ...joined, ...rest.slice(bibAt)];
}

type LineRow = { box_id: string; item: PickerItem; size: string | null; qty: number; bib_from: number | null; bib_to: number | null };

/** One order at the desk (choice E): the part's boxes with their lines, the totals, shorts and parts before. */
export async function loadHandoverOrder(eventId: string, orderId: string): Promise<HandoverOrderView | null> {
  const data = await readOrders(eventId, [orderId]);
  const order = data.orders[0];
  if (!order) return null;
  const supabase = createServiceClient();
  const boxes = data.boxes;
  const boxIds = boxes.map((b) => b.id);

  const [lines, needs, receivers, handovers, shorts] = await Promise.all([
    boxIds.length === 0
      ? Promise.resolve([] as LineRow[])
      : allRows<LineRow>("handover lines", (from, to) =>
          supabase.from("kit_box_lines").select("box_id, item, size, qty, bib_from, bib_to").in("box_id", boxIds).order("id").range(from, to)
        ),
    allRows<{ item: PickerItem; size: string | null; qty: number }>("handover needs", (from, to) =>
      supabase.from("kit_order_needs").select("item, size, qty").eq("order_id", order.id).order("id").range(from, to)
    ),
    supabase.from("kit_group_receivers").select("id, name, mobile").eq("event_id", eventId).eq("kit_group", order.kit_group).order("created_at"),
    allRows<{ receiver_name: string; handed_at: string; box_count: number; verified_by: Verified }>("handover parts", (from, to) =>
      supabase
        .from("kit_handovers")
        .select("receiver_name, handed_at, box_count, verified_by")
        .eq("order_id", order.id)
        .order("handed_at")
        .range(from, to)
    ),
    loadCorpShorts([order.id]),
  ]);
  quiet(receivers.error, "handover receivers");

  const boxById = new Map(boxes.map((b) => [b.id, b]));
  const staged = boxes.filter((b) => b.status === "staged");
  const part = staged
    .sort((a, b) => a.box_no - b.box_no)
    .map((b) => ({
      code: b.code,
      no: b.box_no,
      zone: b.zone_id ? (data.zoneCode.get(b.zone_id) ?? null) : null,
      lines: boxLines(lines.filter((l) => l.box_id === b.id)),
    }));

  // Totals per item, and per size for T-shirts; BIB as one row.
  type Total = HandoverOrderView["totals"][number];
  const totals = new Map<string, Total>();
  const row = (item: PickerItem, size: string | null) => {
    const k = `${item}|${item === "bib" ? "" : (size ?? "")}`;
    const t = totals.get(k) ?? { item, size: item === "bib" ? null : size, due: 0, handedBefore: 0, inPart: 0, toCome: 0 };
    totals.set(k, t);
    return t;
  };
  for (const n of needs) row(n.item, n.size).due += n.qty;
  for (const l of lines) {
    const status = boxById.get(l.box_id)?.status;
    if (status === "handed_over") row(l.item, l.size).handedBefore += l.qty;
    else if (status === "staged") row(l.item, l.size).inPart += l.qty;
  }

  const toCome = [
    ...new Set(
      data.tasks
        .filter((t) => t.status !== "done" && t.status !== "cancelled" && isPickerItem(t.kind))
        .map((t) => t.kind as PickerItem)
    ),
  ].sort((a, b) => itemRank(a) - itemRank(b));

  return {
    row: toRow(order, data),
    receivers: ((receivers.data ?? []) as { id: string; name: string; mobile: string }[]).map((r) => ({
      id: r.id,
      name: r.name,
      mobileLast4: String(r.mobile).slice(-4),
    })),
    part,
    totals: [...totals.values()]
      .map((t) => ({ ...t, toCome: Math.max(t.due - t.handedBefore - t.inPart, 0) }))
      .sort((a, b) => itemRank(a.item) - itemRank(b.item) || sizeRank(a.size) - sizeRank(b.size)),
    itemsToCome: toCome,
    shorts: shorts.get(order.id) ?? [],
    parts: handovers.map((h) => ({
      receiverName: h.receiver_name,
      at: ist(h.handed_at),
      boxes: Number(h.box_count),
      verifiedBy: h.verified_by ?? null,
    })),
  };
}

/** Per company, for the Kit page (admin): receivers with the full mobile, boxes out and the parts. */
export async function loadCorpHandoverInfo(eventId: string): Promise<Record<string, CorpHandoverInfo>> {
  const supabase = createServiceClient();
  const out: Record<string, CorpHandoverInfo> = {};
  const get = (g: string) =>
    (out[g] ??= { receivers: [], hasOrder: false, fulfilled: false, openBoxes: 0, totalBoxes: 0, handovers: [] });

  const [receivers, orders, handovers] = await Promise.all([
    allRows<{ id: string; kit_group: string; name: string; mobile: string }>("handover info receivers", (from, to) =>
      supabase.from("kit_group_receivers").select("id, kit_group, name, mobile").eq("event_id", eventId).order("created_at").range(from, to)
    ),
    allRows<{ id: string; kit_group: string; status: string }>("handover info orders", (from, to) =>
      supabase.from("kit_orders").select("id, kit_group, status").eq("event_id", eventId).eq("kind", "corporate").order("id").range(from, to)
    ),
    allRows<{ id: string; kit_group: string; receiver_name: string; verified_by: Verified; photo_path: string | null; box_count: number }>(
      "handover info parts",
      (from, to) =>
        supabase
          .from("kit_handovers")
          .select("id, kit_group, receiver_name, verified_by, photo_path, box_count")
          .eq("event_id", eventId)
          .not("order_id", "is", null)
          .order("handed_at")
          .range(from, to)
    ),
  ]);
  for (const r of receivers) get(r.kit_group).receivers.push({ id: r.id, name: r.name, mobile: r.mobile });

  const companyOf = new Map(orders.map((o) => [o.id, o.kit_group]));
  for (const o of orders) {
    get(o.kit_group).hasOrder = true;
    get(o.kit_group).fulfilled = o.status === "fulfilled";
  }
  const boxes =
    orders.length === 0
      ? []
      : await allRows<{ order_id: string; status: CorpBoxStatus }>("handover info boxes", (from, to) =>
          supabase.from("kit_boxes").select("order_id, status").in("order_id", [...companyOf.keys()]).order("id").range(from, to)
        );
  for (const b of boxes) {
    const g = get(companyOf.get(b.order_id) as string);
    g.totalBoxes += 1;
    if (b.status !== "handed_over") g.openBoxes += 1;
  }
  // Ordered by handed_at, so the parts come oldest first.
  for (const h of handovers) {
    get(h.kit_group).handovers.push({
      id: h.id,
      receiverName: h.receiver_name,
      verifiedBy: h.verified_by ?? null,
      hasPhoto: !!h.photo_path,
      boxCount: Number(h.box_count),
    });
  }
  return out;
}

/**
 * Where each corporate runner's kit is, for the exceptions desk card (choice R). Runners who aren't corporate are
 * left out of the map.
 */
export async function corporateStatusFor(regIds: string[]): Promise<Map<string, CorpRunnerStatus>> {
  const out = new Map<string, CorpRunnerStatus>();
  if (regIds.length === 0) return out;
  const supabase = createServiceClient();

  const { data: regData, error } = await supabase
    .from("registrations")
    .select("id, event_id, kit_channel, kit_group")
    .in("id", regIds)
    .eq("kit_channel", "corporate")
    .not("kit_group", "is", null);
  quiet(error, "corporateStatusFor");
  const regs = (regData ?? []) as { id: string; event_id: string; kit_group: string }[];
  if (regs.length === 0) return out;

  const companies = [...new Set(regs.map((r) => r.kit_group))];
  const [{ data: orderData }, { data: memberData }] = await Promise.all([
    supabase
      .from("kit_orders")
      .select("id, event_id, code, kit_group, status, fulfilled_at")
      .eq("kind", "corporate")
      .in("kit_group", companies),
    supabase.from("kit_order_runners").select("order_id, registration_id").in("registration_id", regs.map((r) => r.id)),
  ]);
  const orders = (orderData ?? []) as (Pick<OrderRow, "id" | "code" | "kit_group" | "status" | "fulfilled_at"> & { event_id: string })[];
  const memberOf = new Map(((memberData ?? []) as { order_id: string; registration_id: string }[]).map((m) => [m.registration_id, m.order_id]));
  const orderIds = orders.map((o) => o.id);

  const [{ data: boxData }, { data: handData }, collected] = await Promise.all([
    orderIds.length
      ? supabase.from("kit_boxes").select("order_id, status, zone_id").in("order_id", orderIds)
      : Promise.resolve({ data: [] }),
    orderIds.length
      ? supabase
          .from("kit_handovers")
          .select("id, order_id, receiver_name, handed_at, verified_by, photo_path")
          .in("order_id", orderIds)
          .order("handed_at")
      : Promise.resolve({ data: [] }),
    Promise.all(
      regs.map(async (r) => {
        const { data } = await supabase.rpc("kit_reg_collected", { p_reg: r.id });
        return [r.id, data === true] as const;
      })
    ),
  ]);
  const boxes = (boxData ?? []) as { order_id: string; status: CorpBoxStatus; zone_id: string | null }[];
  const parts = (handData ?? []) as {
    id: string;
    order_id: string;
    receiver_name: string;
    handed_at: string;
    verified_by: Verified;
    photo_path: string | null;
  }[];
  const zoneIds = [...new Set(boxes.filter((b) => b.status === "staged" && b.zone_id).map((b) => b.zone_id as string))];
  const { data: zoneData } = zoneIds.length
    ? await supabase.from("kit_zones").select("id, code").in("id", zoneIds)
    : { data: [] as { id: string; code: string }[] };
  const zoneCode = new Map(((zoneData ?? []) as { id: string; code: string }[]).map((z) => [z.id, z.code]));
  const isCollected = new Map(collected);

  for (const r of regs) {
    const order = orders.find((o) => o.event_id === r.event_id && o.kit_group === r.kit_group);
    const base = { company: r.kit_group, zones: [], boxesOut: 0, boxesTotal: 0, lastHandover: null, collected: !!isCollected.get(r.id) };
    if (!order) {
      out.set(r.id, { ...base, orderCode: null, state: "no_order" });
      continue;
    }
    if (memberOf.get(r.id) !== order.id) {
      out.set(r.id, { ...base, orderCode: order.code, state: "not_in_order" });
      continue;
    }
    const mine = boxes.filter((b) => b.order_id === order.id);
    const out_ = mine.filter((b) => b.status === "handed_over").length;
    const zones = [
      ...new Set(mine.filter((b) => b.status === "staged" && b.zone_id).map((b) => zoneCode.get(b.zone_id as string)).filter((z): z is string => !!z)),
    ].sort(zoneSort);
    // The part that fulfilled the order (its handed_at is the order's first fulfilled_at), else the latest part.
    const myParts = parts.filter((p) => p.order_id === order.id);
    const fulfilledAt = order.fulfilled_at ? new Date(order.fulfilled_at).getTime() : null;
    const last =
      (fulfilledAt !== null ? myParts.filter((p) => new Date(p.handed_at).getTime() <= fulfilledAt).at(-1) : undefined) ?? myParts.at(-1);
    const state: CorpRunnerStatus["state"] =
      fulfilledAt !== null ? "handed" : out_ > 0 ? "partly" : order.status === "ready" ? "ready" : "packing";
    out.set(r.id, {
      ...base,
      orderCode: order.code,
      state,
      zones,
      boxesOut: out_,
      boxesTotal: mine.length,
      lastHandover: last
        ? { id: last.id, receiverName: last.receiver_name, at: ist(last.handed_at), verifiedBy: last.verified_by ?? null, hasPhoto: !!last.photo_path }
        : null,
    });
  }
  return out;
}
