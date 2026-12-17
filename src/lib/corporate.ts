import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { SIZES, type LabelData } from "@/lib/inventory-shared";
import { allRows, labelQr, quiet } from "@/lib/inventory";
import { manifestFace, orderBoxFace } from "@/lib/label-face";
import { summaryUrl } from "@/lib/handover-summary-link";
import {
  CORP_ITEM_NAME,
  CORP_ITEM_ORDER,
  PICKER_FOR,
  PICKER_ITEM_LABEL,
  isCorpItem,
  type CorpBibRun,
  type CorpHeroFile,
  type CorpBox,
  type CorpBoxStatus,
  type CorpDue,
  type CorpLine,
  type CorpLineHow,
  type CorpOpenBox,
  type CorpOrder,
  type CorpOrderLine,
  type CorpOrderTask,
  type CorpShareBox,
  type CorpShort,
  type CorpSizeSources,
  type CorpTaskView,
  type CorpItem,
} from "@/lib/corporate-shared";

/*
 * Read side of corporate packing (0047; docs/inventory-and-corporate-orders-plan-part2.md, Task 3). Writes go through
 * the 0047 functions (/api/admin/kit/corporate). Nothing here reads a runner's name, phone or email: the picker screen,
 * the labels, the manifests and the progress view show companies, codes, items, sizes, quantities, BIB numbers and
 * stock locations only (spec 14).
 */

const sizeRank = (s: string | null) => (s ? SIZES.indexOf(s as (typeof SIZES)[number]) : -1);
const itemRank = (i: string) => CORP_ITEM_ORDER.indexOf(i as CorpItem);

const IST = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

/** A volunteer's name for a label: kit_pickers.name, else the email before the @ (choice P). */
async function pickerName(eventId: string, email: string | null): Promise<string> {
  if (!email) return "—";
  const { data } = await createServiceClient()
    .from("kit_pickers")
    .select("name")
    .eq("event_id", eventId)
    .eq("email", email.toLowerCase())
    .maybeSingle();
  return (data as { name: string | null } | null)?.name?.trim() || email.split("@")[0];
}

/* ------------------------------------------------------------------ shorts (0048) */

/** Every short of these orders, oldest first, with the state of its top-up's task. Empty before 0048. */
export async function loadCorpShorts(orderIds: string[]): Promise<Map<string, CorpShort[]>> {
  const out = new Map<string, CorpShort[]>();
  if (orderIds.length === 0) return out;
  const supabase = createServiceClient();
  type Row = {
    id: string;
    order_id: string;
    item: CorpShort["item"];
    size: string | null;
    qty: number;
    note: string | null;
    source: CorpShort["source"];
    status: CorpShort["status"];
    reported_at: string;
    reported_by: string | null;
    closed_reason: string | null;
    task_id: string | null;
  };
  const rows = await allRows<Row>("loadCorpShorts", (from, to) =>
    supabase
      .from("kit_order_shorts")
      .select("id, order_id, item, size, qty, note, source, status, reported_at, reported_by, closed_reason, task_id")
      .in("order_id", orderIds)
      .order("reported_at")
      .order("id")
      .range(from, to)
  );
  const taskIds = [...new Set(rows.map((r) => r.task_id).filter((x): x is string => !!x))];
  const { data: tasks } = taskIds.length
    ? await supabase.from("kit_tasks").select("id, status").in("id", taskIds)
    : { data: [] as { id: string; status: CorpTaskView["status"] }[] };
  const taskStatus = new Map(((tasks ?? []) as { id: string; status: CorpTaskView["status"] }[]).map((t) => [t.id, t.status]));
  for (const r of rows) {
    const list = out.get(r.order_id) ?? [];
    list.push({
      id: r.id,
      item: r.item,
      size: r.size,
      qty: r.qty,
      note: r.note,
      source: r.source,
      status: r.status,
      reportedAt: r.reported_at,
      reportedBy: r.reported_by,
      closedReason: r.closed_reason,
      taskId: r.task_id,
      taskStatus: r.task_id ? (taskStatus.get(r.task_id) ?? null) : null,
    });
    out.set(r.order_id, list);
  }
  return out;
}

/* ------------------------------------------------------------------ the picker's task */

type BoxRow = {
  id: string;
  code: string;
  box_no: number;
  status: CorpBoxStatus;
  label_checked_at: string | null;
  source_id: string | null;
  zone_id: string | null;
};

type LineRow = {
  id: number;
  box_id: string;
  stock_box_id: string | null;
  item: CorpItem;
  size: string | null;
  qty: number;
  how: CorpLineHow;
  grams: number | string | null;
  bib_from: number | null;
  bib_to: number | null;
  folder: string | null;
};

type OrderBoxRow = Pick<BoxRow, "id" | "code" | "box_no" | "status" | "zone_id"> & { task_id: string | null };
type OrderLineRow = { id: number; box_id: string; item: CorpItem; size: string | null; qty: number; how: CorpLineHow };

/** What a box holds, a quantity per item and size in the usual order: "24 × Bag, 11 × T-shirt M". Empty = nothing. */
function boxContents(lines: OrderLineRow[]): string {
  const sum = new Map<string, { item: CorpItem; size: string | null; qty: number }>();
  for (const l of lines) {
    const k = `${l.item}|${l.size ?? ""}`;
    const row = sum.get(k) ?? { item: l.item, size: l.size, qty: 0 };
    row.qty += l.qty;
    sum.set(k, row);
  }
  return [...sum.values()]
    .sort((a, b) => itemRank(a.item) - itemRank(b.item) || sizeRank(a.size) - sizeRank(b.size))
    .map((r) => `${r.qty.toLocaleString("en-IN")} × ${CORP_ITEM_NAME[r.item] ?? r.item}${r.size ? ` ${r.size}` : ""}`)
    .join(", ");
}

/**
 * One corporate task as the packing screen draws it: due, packed and left per size, where to take from, the
 * unfinished box with its contents, the task's boxes and the order's zone. null = no such task, or not corporate.
 */
export async function loadCorpTask(taskId: string): Promise<CorpTaskView | null> {
  const supabase = createServiceClient();
  const { data: task, error } = await supabase.from("kit_tasks").select("id, kind, status, order_id").eq("id", taskId).maybeSingle();
  quiet(error, "loadCorpTask");
  if (!task || !isCorpItem(task.kind)) return null;
  const { data: order } = await supabase
    .from("kit_orders")
    .select("id, code, kind, kit_group, event_id")
    .eq("id", task.order_id)
    .maybeSingle();
  if (!order || order.kind !== "corporate") return null;
  const item = task.kind as CorpItem;

  const [needs, boxes, orderBoxes, orderTasks, inv, sources, topup] = await Promise.all([
    supabase.from("kit_order_needs").select("size, qty").eq("order_id", order.id).eq("item", item),
    allRows<BoxRow>("loadCorpTask boxes", (from, to) =>
      supabase
        .from("kit_boxes")
        .select("id, code, box_no, status, label_checked_at, source_id, zone_id")
        .eq("task_id", taskId)
        .order("box_no")
        .range(from, to)
    ),
    // Every box of the order, for packed (kit_corp_packed's rule): a top-up task (0048) packs against the order's
    // boxes of this item, including those of the item's first task and those already handed over. 0072: also the
    // boxes this task can add its item to (shareable).
    allRows<OrderBoxRow>("loadCorpTask order boxes", (from, to) =>
      supabase.from("kit_boxes").select("id, code, box_no, status, task_id, zone_id").eq("order_id", order.id).order("id").range(from, to)
    ),
    supabase.from("kit_tasks").select("id, kind, status").eq("order_id", order.id),
    supabase.from("kit_inv_items").select("weigh, unit_g, tolerance_pct").eq("event_id", order.event_id).eq("item", item).maybeSingle(),
    supabase.rpc("kit_corp_sources", { p_task: taskId }),
    // 0048 (choice N): a short's top-up went into this task. Before 0048 the table is missing: no pill.
    supabase.from("kit_order_shorts").select("id", { count: "exact", head: true }).eq("task_id", taskId),
  ]);
  quiet(needs.error, "loadCorpTask needs");
  quiet(orderTasks.error, "loadCorpTask order tasks");
  quiet(topup.error, "loadCorpTask topup");
  quiet(sources.error, "kit_corp_sources");

  const boxIds = boxes.map((b) => b.id);
  const orderBoxIds = orderBoxes.map((b) => b.id);
  const [lines, orderLines] = await Promise.all([
    boxIds.length === 0
      ? Promise.resolve([] as LineRow[])
      : allRows<LineRow>("loadCorpTask lines", (from, to) =>
          supabase
            .from("kit_box_lines")
            .select("id, box_id, stock_box_id, item, size, qty, how, grams, bib_from, bib_to, folder")
            .in("box_id", boxIds)
            .order("id")
            .range(from, to)
        ),
    orderBoxIds.length === 0
      ? Promise.resolve([] as OrderLineRow[])
      : allRows<OrderLineRow>("loadCorpTask order lines", (from, to) =>
          supabase.from("kit_box_lines").select("id, box_id, item, size, qty, how").in("box_id", orderBoxIds).order("id").range(from, to)
        ),
  ]);

  // The task's unfinished box: open or closed first (0072: a box taken from another task can have a lower number than
  // a packed box of this one), else the newest packed one waiting to be dropped.
  const newestFirst = [...boxes].reverse();
  const open =
    newestFirst.find((b) => b.status === "open" || b.status === "closed") ?? newestFirst.find((b) => b.status === "ready") ?? null;

  // 0072: the order's other boxes this task can add its item to (kit_corp_box_take's rule), with what is in them.
  const taskRows = (orderTasks.data ?? []) as { id: string; kind: string; status: string }[];
  const itemOfTask = new Map(taskRows.map((t) => [t.id, t.kind]));
  const othersOpen = taskRows.filter((t) => t.id !== taskId && t.status !== "done" && t.status !== "cancelled").length;
  const linesByBox = new Map<string, OrderLineRow[]>();
  for (const l of orderLines) linesByBox.set(l.box_id, [...(linesByBox.get(l.box_id) ?? []), l]);
  const shareRows = orderBoxes
    .filter(
      (b) =>
        (b.status === "open" || b.status === "closed" || b.status === "ready" || b.status === "staged") &&
        !(b.task_id === taskId && b.status !== "staged") &&
        !(linesByBox.get(b.id) ?? []).some((l) => l.how === "whole")
    )
    // A box left open for the next item (no task) first: the next picker adds to it before a new box (0072).
    .sort((a, b) => Number(a.task_id !== null) - Number(b.task_id !== null) || a.box_no - b.box_no);

  // The stock boxes the lines came from and the one being counted from; the zones the order's boxes were dropped in.
  const stockIds = [...new Set([...lines.map((l) => l.stock_box_id), open?.source_id].filter((x): x is string => !!x))];
  const zoneIds = [...new Set([...boxes, ...orderBoxes].map((b) => b.zone_id).filter((x): x is string => !!x))];
  const [stock, zones, manifest] = await Promise.all([
    stockIds.length
      ? supabase.from("kit_stock_boxes").select("id, code, size, qty_left, sponsor").in("id", stockIds)
      : Promise.resolve({ data: [] as unknown[] }),
    zoneIds.length ? supabase.from("kit_zones").select("id, code").in("id", zoneIds) : Promise.resolve({ data: [] as unknown[] }),
    open ? supabase.from("kit_manifests").select("code").eq("box_id", open.id).eq("current", true).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  type StockRow = { id: string; code: string; size: string | null; qty_left: number; sponsor: string | null };
  const stockById = new Map(((stock.data ?? []) as StockRow[]).map((s) => [s.id, s]));
  const zoneById = new Map(((zones.data ?? []) as { id: string; code: string }[]).map((z) => [z.id, z.code]));

  // Due, packed and left per size (one row for an item with no sizes), order-wide as kit_corp_due/kit_corp_packed.
  // Packed counts open boxes too (choice L).
  const due = new Map<string, CorpDue>();
  const key = (s: string | null) => s ?? "";
  for (const n of (needs.data ?? []) as { size: string | null; qty: number }[]) {
    const row = due.get(key(n.size)) ?? { size: n.size, due: 0, packed: 0, left: 0 };
    row.due += n.qty;
    due.set(key(n.size), row);
  }
  for (const l of orderLines) {
    if (l.item !== item) continue;
    const row = due.get(key(l.size)) ?? { size: l.size, due: 0, packed: 0, left: 0 };
    row.packed += l.qty;
    due.set(key(l.size), row);
  }
  const dueRows = [...due.values()].map((r) => ({ ...r, left: Math.max(r.due - r.packed, 0) })).sort((a, b) => sizeRank(a.size) - sizeRank(b.size));
  const total = dueRows.reduce((t, r) => ({ due: t.due + r.due, packed: t.packed + r.packed, left: t.left + r.left }), { due: 0, packed: 0, left: 0 });

  const toBox = (b: Pick<BoxRow, "code" | "box_no" | "status" | "zone_id">): CorpBox => ({ code: b.code, no: b.box_no, status: b.status, zone: b.zone_id ? (zoneById.get(b.zone_id) ?? null) : null });
  const shareable = shareRows.map((b): CorpShareBox => {
    const withKind = b.task_id ? itemOfTask.get(b.task_id) : undefined;
    return {
      ...toBox(b),
      contents: boxContents(linesByBox.get(b.id) ?? []),
      withItem: withKind && isCorpItem(withKind) ? withKind : null,
    };
  });
  let openBox: CorpOpenBox | null = null;
  if (open) {
    const src = open.source_id ? stockById.get(open.source_id) : undefined;
    openBox = {
      ...toBox(open),
      labelChecked: open.label_checked_at !== null,
      source: src ? { code: src.code, size: src.size, qtyLeft: src.qty_left, sponsor: src.sponsor ?? null } : null,
      lines: lines
        .filter((l) => l.box_id === open.id)
        .map(
          (l): CorpLine => ({
            id: l.id,
            item: l.item,
            size: l.size,
            qty: l.qty,
            how: l.how,
            grams: l.grams === null ? null : Number(l.grams),
            bibFrom: l.bib_from,
            bibTo: l.bib_to,
            folder: l.folder,
            stock: l.stock_box_id ? (stockById.get(l.stock_box_id)?.code ?? null) : null,
          })
        ),
      manifest: (manifest.data as { code: string } | null)?.code ?? null,
    };
  }

  const src = (sources.data ?? {}) as {
    sizes?: CorpSizeSources[];
    bib?: CorpBibRun[];
    files?: CorpHeroFile[];
    sponsor?: string | null;
  };
  const w = inv.data as { weigh: boolean; unit_g: number | string | null; tolerance_pct: number | string } | null;
  return {
    id: task.id,
    status: task.status,
    item,
    orderCode: order.code,
    company: order.kit_group ?? "",
    // 0075: kit_corp_sources says whose shirts the order takes (T-shirt task only).
    sponsor: src.sponsor ?? null,
    due: dueRows,
    total,
    sources: { sizes: src.sizes ?? [], bib: src.bib ?? [], files: src.files ?? [] },
    open: openBox,
    boxes: boxes.map(toBox),
    shareable,
    othersOpen,
    // 0073: the zones the order's boxes wait in: more of its boxes go there when there is room, else in any free zone.
    zones: [
      ...new Set(
        orderBoxes.filter((b) => b.status === "staged" && b.zone_id).map((b) => zoneById.get(b.zone_id!)).filter((z): z is string => !!z)
      ),
    ].sort((a, b) => a.localeCompare(b, "en", { numeric: true })),
    weigh: w?.weigh && w.unit_g != null ? { unitG: Number(w.unit_g), tolerancePct: Number(w.tolerance_pct) } : null,
    topup: (topup.count ?? 0) > 0,
  };
}

/* ------------------------------------------------------------------ the Corporate page */

/**
 * Every corporate order of the event with its progress per item and size (due, packed, dropped), each task's state
 * and why a queued one waits (choice Q), its zones, and how many paid runners of the company are not in it.
 */
export async function loadCorpOrders(eventId: string): Promise<CorpOrder[]> {
  const supabase = createServiceClient();
  type OrderRow = {
    id: string;
    code: string;
    kit_group: string;
    status: CorpOrder["status"];
    created_at: string;
    ready_at: string | null;
    pack_first_at: string | null;
  };
  const orders = await allRows<OrderRow>("loadCorpOrders", (from, to) =>
    supabase
      .from("kit_orders")
      .select("id, code, kit_group, status, created_at, ready_at, pack_first_at")
      .eq("event_id", eventId)
      .eq("kind", "corporate")
      .order("created_at")
      .range(from, to)
  );
  if (orders.length === 0) return [];
  const ids = orders.map((o) => o.id);
  const companies = [...new Set(orders.map((o) => o.kit_group))];

  type TaskRow = { id: string; order_id: string; kind: string; status: CorpTaskView["status"]; picker_id: string | null };
  type OBoxRow = { id: string; order_id: string; status: CorpBoxStatus; zone_id: string | null };
  type PickerRow = { id: string; email: string; name: string | null; active: boolean; specialties: string[] };
  const [needs, tasks, boxes, zones, pickers, runners, regs] = await Promise.all([
    allRows<{ order_id: string; item: CorpItem; size: string | null; qty: number }>("loadCorpOrders needs", (from, to) =>
      supabase.from("kit_order_needs").select("order_id, item, size, qty").in("order_id", ids).order("id").range(from, to)
    ),
    allRows<TaskRow>("loadCorpOrders tasks", (from, to) =>
      supabase.from("kit_tasks").select("id, order_id, kind, status, picker_id").in("order_id", ids).order("id").range(from, to)
    ),
    allRows<OBoxRow>("loadCorpOrders boxes", (from, to) =>
      supabase.from("kit_boxes").select("id, order_id, status, zone_id").in("order_id", ids).order("id").range(from, to)
    ),
    allRows<{ id: string; code: string; order_id: string | null; assigned_at: string | null }>("loadCorpOrders zones", (from, to) =>
      supabase.from("kit_zones").select("id, code, order_id, assigned_at").eq("event_id", eventId).order("code").range(from, to)
    ),
    allRows<PickerRow>("loadCorpOrders pickers", (from, to) =>
      supabase.from("kit_pickers").select("id, email, name, active, specialties").eq("event_id", eventId).order("id").range(from, to)
    ),
    allRows<{ order_id: string; registration_id: string }>("loadCorpOrders runners", (from, to) =>
      supabase.from("kit_order_runners").select("order_id, registration_id").in("order_id", ids).order("registration_id").range(from, to)
    ),
    allRows<{ id: string; poc_name: string; checked_in: boolean }>("loadCorpOrders regs", (from, to) =>
      supabase
        .from("registrations")
        .select("id, poc_name, checked_in")
        .eq("event_id", eventId)
        .eq("payment_status", "paid")
        .in("poc_name", companies)
        .order("id")
        .range(from, to)
    ),
  ]);

  const boxIds = boxes.map((b) => b.id);
  const [lines, shorts, noStock] = await Promise.all([
    boxIds.length === 0
      ? Promise.resolve([])
      : allRows<{ box_id: string; item: CorpItem; size: string | null; qty: number }>("loadCorpOrders lines", (from, to) =>
          supabase.from("kit_box_lines").select("box_id, item, size, qty").in("box_id", boxIds).order("id").range(from, to)
        ),
    loadCorpShorts(ids),
    // 0076: queued tasks with no stock to take from are offered to no one (kit_dispatch). Before 0076: none.
    supabase.rpc("kit_corp_no_stock_tasks", { p_event_id: eventId }).then(({ data, error }) => {
      quiet(error, "loadCorpOrders no stock");
      return new Set((data ?? []) as string[]);
    }),
  ]);

  const boxById = new Map(boxes.map((b) => [b.id, b]));
  const zoneCode = new Map(zones.map((z) => [z.id, z.code]));
  const pickerById = new Map(pickers.map((p) => [p.id, p]));
  const nameOf = (p: PickerRow | undefined) => (p ? p.name?.trim() || p.email.split("@")[0] : "a picker");
  const inOrder = new Set(runners.map((r) => r.registration_id));
  // Pack first (0050, choice I): open orders marked, in the order marked, as kit_dispatch offers them.
  const marked = orders
    .filter((o) => o.pack_first_at && o.status !== "fulfilled" && o.status !== "cancelled")
    .sort((a, b) => (a.pack_first_at ?? "").localeCompare(b.pack_first_at ?? "") || a.id.localeCompare(b.id))
    .map((o) => o.id);

  return orders.map((o): CorpOrder => {
    // Progress per item and size.
    const byKey = new Map<string, CorpOrderLine>();
    const k = (item: string, size: string | null) => `${item}|${size ?? ""}`;
    for (const n of needs) {
      if (n.order_id !== o.id) continue;
      const row = byKey.get(k(n.item, n.size)) ?? { item: n.item, size: n.size, due: 0, packed: 0, dropped: 0 };
      row.due += n.qty;
      byKey.set(k(n.item, n.size), row);
    }
    for (const l of lines) {
      const b = boxById.get(l.box_id);
      if (!b || b.order_id !== o.id) continue;
      const row = byKey.get(k(l.item, l.size)) ?? { item: l.item, size: l.size, due: 0, packed: 0, dropped: 0 };
      row.packed += l.qty;
      if (b.status === "staged" || b.status === "handed_over") row.dropped += l.qty;
      byKey.set(k(l.item, l.size), row);
    }

    // 17 Dec: BIBs handed over outside the app: the item's task is done and none of it went in a box. They count as
    // packed and dropped in full, so every progress figure made from these lines (Orders, Overview, the floor) is 100%.
    const apart = new Set(
      (["bib", "superhero"] as const).filter(
        (item) =>
          tasks.some((t) => t.order_id === o.id && t.kind === item && t.status === "done") &&
          tasks.every((t) => t.order_id !== o.id || t.kind !== item || t.status === "done" || t.status === "cancelled") &&
          [...byKey.values()].every((r) => r.item !== item || r.packed === 0)
      )
    );
    const handedApart = (item: string) => (apart as Set<string>).has(item);
    for (const r of byKey.values()) {
      if (!handedApart(r.item)) continue;
      r.separately = true;
      r.packed = r.due;
      r.dropped = r.due;
    }

    const myBoxes = boxes.filter((b) => b.order_id === o.id);
    // Zones: those its boxes wait in, then the ones it holds, oldest first.
    const held = zones
      .filter((z) => z.order_id === o.id)
      .sort((a, b) => (a.assigned_at ?? "").localeCompare(b.assigned_at ?? ""))
      .map((z) => z.code);
    const used = myBoxes.map((b) => (b.zone_id ? zoneCode.get(b.zone_id) : undefined)).filter((z): z is string => !!z);
    const zoneList = [...new Set([...held, ...used])].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

    const orderShorts = shorts.get(o.id) ?? [];
    const orderTasks: CorpOrderTask[] = tasks
      .filter((t) => t.order_id === o.id && t.status !== "cancelled" && isCorpItem(t.kind))
      .sort((a, b) => itemRank(a.kind) - itemRank(b.kind))
      .map((t) => {
        const item = t.kind as CorpItem;
        const base = { id: t.id, item, status: t.status, topup: orderShorts.some((s) => s.taskId === t.id) };
        const p = t.picker_id ? pickerById.get(t.picker_id) : undefined;
        if (t.status === "done") return { ...base, state: handedApart(item) ? "Handed over separately" : "Done", stuck: false };
        if (t.status === "offered") return { ...base, state: `Offered to ${nameOf(p)}`, stuck: false };
        if (t.status === "accepted") return { ...base, state: `Packing: ${nameOf(p)}`, stuck: false };
        if (noStock.has(t.id)) return { ...base, state: `Waiting: no ${CORP_ITEM_NAME[item]} stock put away`, stuck: true };
        const able = pickers.some((x) => x.active && (x.specialties ?? []).includes(PICKER_FOR[item]));
        return able
          ? { ...base, state: "Waiting for a free picker", stuck: false }
          : { ...base, state: `Waiting: no active picker has ${PICKER_ITEM_LABEL[PICKER_FOR[item]]}`, stuck: true };
      });

    const hero = byKey.get(k("superhero", null));
    return {
      id: o.id,
      code: o.code,
      company: o.kit_group,
      status: o.status,
      createdAt: o.created_at,
      readyAt: o.ready_at,
      heroes: { due: hero?.due ?? 0, packed: hero?.packed ?? 0 },
      zones: zoneList,
      boxes: {
        total: myBoxes.length,
        dropped: myBoxes.filter((b) => b.status === "staged" || b.status === "handed_over").length,
        handedOver: myBoxes.filter((b) => b.status === "handed_over").length,
      },
      summaryUrl: myBoxes.some((b) => b.status === "handed_over") ? summaryUrl(o.id) : null,
      lines: [...byKey.values()].sort((a, b) => itemRank(a.item) - itemRank(b.item) || sizeRank(a.size) - sizeRank(b.size)),
      tasks: orderTasks,
      late: regs.filter((r) => r.poc_name === o.kit_group && !inOrder.has(r.id) && !r.checked_in).length,
      runners: runners.filter((r) => r.order_id === o.id).length,
      shorts: shorts.get(o.id) ?? [],
      packFirst: marked.includes(o.id) ? marked.indexOf(o.id) + 1 : null,
    };
  });
}

/* ------------------------------------------------------------------ labels */

type Qr = (text: string) => Promise<string>;

/** An order box's label: the company, `Box 3` (not "of 7": choice R), the order code and item. null = no such box. */
export async function orderBoxLabel(eventId: string, code: string, qr: Qr = labelQr): Promise<LabelData | null> {
  const supabase = createServiceClient();
  const { data } = await supabase
    .from("kit_boxes")
    .select("id, code, box_no, kit_group, order_id, task_id")
    .eq("event_id", eventId)
    .eq("code", code.trim().toUpperCase())
    .eq("kind", "order_box")
    .maybeSingle();
  const b = data as { id: string; code: string; box_no: number; kit_group: string | null; order_id: string; task_id: string | null } | null;
  if (!b) return null;
  const [{ data: order }, { data: task }, { data: inBox }] = await Promise.all([
    supabase.from("kit_orders").select("code").eq("id", b.order_id).maybeSingle(),
    b.task_id ? supabase.from("kit_tasks").select("kind").eq("id", b.task_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("kit_box_lines").select("item, qty").eq("box_id", b.id),
  ]);
  // 0072: a box can hold several items (kit_corp_box_take). One item: its name; more: "Mixed"; none yet: the task's.
  const rows = (inBox ?? []) as { item: string; qty: number }[];
  const items = [...new Set(rows.map((l) => l.item))];
  const kind = items.length === 1 ? items[0] : (task as { kind: string } | null)?.kind;
  // 0077: a BIB packet (BIBs and SUPERHERO BIBs only): "BIB packet" and how many of each.
  const packet = items.length > 0 && items.every((i) => i === "bib" || i === "superhero");
  const sum = (i: string) => rows.filter((l) => l.item === i).reduce((n, l) => n + Number(l.qty), 0);
  const counts = packet
    ? [sum("bib") ? `${sum("bib")} BIB${sum("bib") === 1 ? "" : "s"}` : "", sum("superhero") ? `${sum("superhero")} SUPERHERO` : ""]
        .filter(Boolean)
        .join(" + ")
    : "";
  const item = packet ? "BIB packet" : items.length > 1 ? "Mixed" : kind && isCorpItem(kind) ? CORP_ITEM_NAME[kind] : "Order box";
  const orderCode = (order as { code: string } | null)?.code ?? "";
  return {
    code: b.code,
    kind: "order_box",
    title: b.kit_group ?? "Order box",
    lines: [`Box ${b.box_no}`, `${orderCode} · ${item}${counts ? ` · ${counts}` : ""}`],
    face: orderBoxFace({ code: b.code, company: b.kit_group ?? "Order box", boxNo: b.box_no, item, orderCode, counts }),
    qr: await qr(b.code),
  };
}

/**
 * A box's manifest (spec 5): what is in it as a table (item, size or BIB run, quantity), the total, who packed it and
 * when. The QR is the manifest's own code: the picker scans it, then the box label. null = no such manifest.
 */
export async function manifestLabel(eventId: string, code: string, qr: Qr = labelQr): Promise<LabelData | null> {
  const supabase = createServiceClient();
  const { data: m } = await supabase
    .from("kit_manifests")
    .select("code, box_id, created_by, created_at")
    .eq("code", code.trim().toUpperCase())
    .maybeSingle();
  const man = m as { code: string; box_id: string; created_by: string | null; created_at: string } | null;
  if (!man) return null;
  const { data: bx } = await supabase
    .from("kit_boxes")
    .select("id, code, box_no, kit_group, order_id, event_id")
    .eq("id", man.box_id)
    .eq("event_id", eventId)
    .maybeSingle();
  const box = bx as { id: string; code: string; box_no: number; kit_group: string | null; order_id: string } | null;
  if (!box) return null;
  const [{ data: order }, { data: lineData }, packedBy] = await Promise.all([
    supabase.from("kit_orders").select("code").eq("id", box.order_id).maybeSingle(),
    supabase.from("kit_box_lines").select("item, size, qty, how, bib_from, bib_to").eq("box_id", box.id).order("id"),
    pickerName(eventId, man.created_by),
  ]);
  type L = { item: CorpItem; size: string | null; qty: number; how: CorpLineHow; bib_from: number | null; bib_to: number | null };
  const rows: [string, string, number, number][] = []; // item, size or run, qty, sort key
  const sum = new Map<string, number>();
  let total = 0;
  for (const l of (lineData ?? []) as L[]) {
    total += l.qty;
    if (l.how === "bib") {
      rows.push(["BIB", `${l.bib_from}–${l.bib_to}`, l.qty, (l.bib_from ?? 0) / 1e9]);
    } else {
      const k = `${l.item}|${l.size ?? ""}`;
      sum.set(k, (sum.get(k) ?? 0) + l.qty);
    }
  }
  for (const [k, qty] of sum) {
    const [item, size] = k.split("|") as [CorpItem, string];
    rows.push([CORP_ITEM_NAME[item] ?? item, size, qty, itemRank(item) * 100 + sizeRank(size || null)]);
  }
  rows.sort((a, b) => a[3] - b[3]);
  const orderCode = (order as { code: string } | null)?.code ?? "";
  return {
    code: man.code,
    kind: "manifest",
    title: box.kit_group ?? "Manifest",
    subtitle: `${box.code} · Box ${box.box_no} · ${orderCode}`,
    lines: [`Total ${total.toLocaleString("en-IN")}`, `Packed by ${packedBy}`, IST.format(new Date(man.created_at))],
    face: manifestFace({
      code: man.code,
      company: box.kit_group ?? "Manifest",
      boxNo: box.box_no,
      boxCode: box.code,
      orderCode,
      total: total.toLocaleString("en-IN"),
      packedBy,
      at: IST.format(new Date(man.created_at)),
    }),
    table: rows.map(([item, size, qty]) => [item, size, qty.toLocaleString("en-IN")]),
    qr: await qr(man.code),
  };
}
