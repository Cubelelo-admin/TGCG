import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { volunteerUserId } from "@/lib/volunteer-account";
import { loadCorpOrders, loadCorpTask } from "@/lib/corporate";
import { loadPrintStations, loadRetailBoard, type PrintStationInfo } from "@/lib/inventory";
import { todayIst } from "@/lib/floor-board";
import {
  CORP_ITEMS,
  CORP_ITEM_LABEL,
  PICKER_ITEMS,
  PICKER_ITEM_LABEL,
  corpStep,
  isCorpItem,
  itemNoun,
  type CorpItem,
  type CorpOrder,
  type CorpTaskView,
} from "@/lib/corporate-shared";

/*
 * The Corporate floor board (0053, choices R and T): the orders × items grid with who is on each item, the pickers
 * and their step on the packing screen, the last things done, the zones, and kits, inbound and print. Companies,
 * order and box codes, items and counts only: no runner names or mobiles (the handover log's receiver is cut off).
 * Volunteers by picker name or user ID. The day's counts are read at most every 20 s per server instance.
 */

/** One order × item cell. who: "Ravi · box 9", "Queued", "Offered to Kunal", "Declined: queued", "No picker", "Done",
 * "Short 20: top-up?". stuck = orange (nobody can or will take it, or a short waits for its top-up). */
export interface CorpBoardCell {
  due: number;
  packed: number;
  who: string;
  stuck: boolean;
}

export interface CorpBoardOrder {
  id: string;
  code: string;
  company: string;
  runners: number;
  status: CorpOrder["status"];
  createdAt: string;
  packFirst: number | null;
  /** Keyed by item; an item the order doesn't need is missing. */
  cells: Partial<Record<CorpItem, CorpBoardCell>>;
  boxes: CorpOrder["boxes"];
  zones: string[];
  openShorts: { id: string; text: string; at: string }[];
  /** Tasks waiting with no active picker for their item. */
  noPicker: { item: CorpItem; taskId: string }[];
}

export interface CorpBoardPicker {
  id: string;
  name: string;
  items: string[];
  /** packing, ringing (offered), expo (on an expo task), free, paused. */
  now: "packing" | "ringing" | "expo" | "free" | "paused";
  nowText: string;
  /** When the current state began, for the timer. */
  since: string | null;
  order: string;
  step: string;
  boxesToday: number;
  itemsToday: number;
  declinedToday: number;
}

export interface CorpBoardFeed {
  at: string;
  who: string;
  what: string;
}

export interface CorpBoardZone {
  code: string;
  orderCode: string | null;
  company: string | null;
  boxes: number;
  /** green: the order is ready (or handed over in part); blue: still packing; free: grey. */
  state: "free" | "packing" | "ready";
}

export interface CorpBoardFloor {
  /** 0064 (choice K): every open build, one per kit maker; boxesAtKits = kit boxes put away (anywhere). */
  kits: { made: number; need: number; openBuilds: { code: string; by: string }[]; boxesAtKits: number; lastKitBox: string | null };
  inbound: { putAway: number; waiting: number; retailMet: number; retailItems: number; lastPutAway: string | null };
  print: { stations: PrintStationInfo[]; waiting: number; printedToday: number; lastPrint: string | null };
}

export interface CorpBoard {
  orders: CorpBoardOrder[];
  pickers: CorpBoardPicker[];
  feed: CorpBoardFeed[];
  zones: CorpBoardZone[];
  floor: CorpBoardFloor;
}

type Supabase = ReturnType<typeof createServiceClient>;

async function all<T>(what: string, page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < 10; i++) {
    const { data, error } = await page(i * 1000, i * 1000 + 999);
    if (error) {
      console.error(`corp board ${what} failed`, error);
      break;
    }
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

async function count(what: string, q: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> {
  const { count: n, error } = await q;
  if (error) console.error(`corp board ${what} failed`, error);
  return n ?? 0;
}

async function latest(what: string, q: PromiseLike<{ data: unknown; error: unknown }>, col: string): Promise<string | null> {
  const { data, error } = await q;
  if (error) console.error(`corp board ${what} failed`, error);
  const row = ((data ?? []) as Record<string, string | null>[])[0];
  return row?.[col] ?? null;
}

/* ------------------------------------------------------------------ the day's counts (cached 20 s) */

type DayBox = { id: string; packed_by: string | null };
type DayAlert = { picker_id: string | null; raised_at: string; kit_orders: { code: string } | null };
type Day = {
  at: number;
  boxes: DayBox[];
  items: Map<string, number>;
  declined: DayAlert[];
  floor: CorpBoardFloor;
};
const dayCache = new Map<string, Day>();

async function loadDay(supabase: Supabase, eventId: string, nameOf: (email: string | null) => string): Promise<Day> {
  const hit = dayCache.get(eventId);
  if (hit && Date.now() - hit.at < 20_000) return hit;
  const since = todayIst();

  const stock = () => supabase.from("kit_stock_boxes").select("id", { count: "exact", head: true }).eq("event_id", eventId);
  const [boxes, declined, retail, stations, kitBoxes, lastKit, putAway, waiting, lastPut, jobsWaiting, printed, lastPrint] =
    await Promise.all([
      all<DayBox>("boxes", (a, b) =>
        supabase
          .from("kit_boxes")
          .select("id, packed_by")
          .eq("event_id", eventId)
          .not("order_id", "is", null)
          .gte("packed_at", since)
          .order("packed_at")
          .range(a, b)
      ),
      all<DayAlert>("declined", (a, b) =>
        supabase
          .from("kit_alerts")
          .select("picker_id, raised_at, kit_orders!kit_alerts_order_id_fkey!inner(code, kind)")
          .eq("event_id", eventId)
          .eq("kind", "declined")
          .eq("kit_orders.kind", "corporate")
          .gte("raised_at", since)
          .order("raised_at")
          .range(a, b)
      ),
      loadRetailBoard(eventId),
      loadPrintStations(eventId),
      count("kit boxes", stock().eq("item", "kit").neq("status", "empty").not("location_id", "is", null)),
      latest(
        "last kit box",
        supabase.from("kit_stock_boxes").select("created_at").eq("event_id", eventId).eq("item", "kit").order("created_at", { ascending: false }).limit(1),
        "created_at"
      ),
      count("put away", stock().neq("item", "kit").not("location_id", "is", null)),
      count("waiting", stock().neq("item", "kit").neq("status", "empty").is("location_id", null)),
      latest(
        "last put away",
        supabase
          .from("kit_stock_boxes")
          .select("put_away_at")
          .eq("event_id", eventId)
          .not("put_away_at", "is", null)
          .order("put_away_at", { ascending: false })
          .limit(1),
        "put_away_at"
      ),
      count("jobs waiting", supabase.from("kit_print_jobs").select("id", { count: "exact", head: true }).eq("event_id", eventId).neq("status", "printed")),
      count(
        "printed today",
        supabase.from("kit_print_jobs").select("id", { count: "exact", head: true }).eq("event_id", eventId).eq("status", "printed").gte("printed_at", since)
      ),
      latest(
        "last print",
        supabase
          .from("kit_print_jobs")
          .select("printed_at")
          .eq("event_id", eventId)
          .not("printed_at", "is", null)
          .order("printed_at", { ascending: false })
          .limit(1),
        "printed_at"
      ),
    ]);

  // Items packed today, per box.
  const items = new Map<string, number>();
  const ids = boxes.map((b) => b.id);
  for (let i = 0; i < ids.length; i += 300) {
    const lines = await all<{ box_id: string; qty: number }>("box lines", (a, b) =>
      supabase.from("kit_box_lines").select("box_id, qty").in("box_id", ids.slice(i, i + 300)).order("id").range(a, b)
    );
    for (const l of lines) items.set(l.box_id, (items.get(l.box_id) ?? 0) + l.qty);
  }

  // Retail need met: an item counts when each of its sizes has what it needs.
  const rows = (retail?.rows ?? []).filter((r) => r.need > 0);
  const retailItems = [...new Set(rows.map((r) => r.item))];
  const kit = (retail?.rows ?? []).filter((r) => r.item === "kit");

  const day: Day = {
    at: Date.now(),
    boxes,
    items,
    declined: declined as unknown as DayAlert[],
    floor: {
      kits: {
        made: kit.reduce((n, r) => n + r.have, 0),
        need: kit.reduce((n, r) => n + r.need, 0),
        openBuilds: (retail?.openBuilds ?? []).map((b) => ({ code: b.code, by: nameOf(b.by) })),
        boxesAtKits: kitBoxes,
        lastKitBox: lastKit,
      },
      inbound: {
        putAway,
        waiting,
        retailMet: retailItems.filter((item) => rows.filter((r) => r.item === item).every((r) => r.have >= r.need)).length,
        retailItems: retailItems.length,
        lastPutAway: lastPut,
      },
      print: { stations, waiting: jobsWaiting, printedToday: printed, lastPrint },
    },
  };
  dayCache.set(eventId, day);
  return day;
}

/* ------------------------------------------------------------------ the feed */

/** The corporate kit_log actions the Just done page shows. */
const FEED_ACTIONS = [
  "corp-order",
  "box-whole",
  "box-bib",
  "box-close",
  "box-packed",
  "box-drop",
  "zone-take",
  "task-done",
  "order_ready",
  "handover",
  "short",
  "topup",
  "pack-first",
  "kit-build",
];

type LogRow = { box_code: string | null; action: string; detail: string | null; actor: string | null; created_at: string };

/** A log row in words, or null to leave it out. */
function feedLine(r: LogRow, who: string, companyOf: (code: string) => string | null): CorpBoardFeed | null {
  const d = r.detail ?? "";
  const box = r.box_code ?? "";
  const line = (what: string, by = who) => ({ at: r.created_at, who: by, what });
  switch (r.action) {
    case "corp-order":
      return line(`made order ${d}`);
    case "box-whole":
      return line(`whole box ${d.replace(" · ", " (")}) → ${box}`);
    case "box-bib": {
      const [, range] = d.split(" · ");
      return line(`packed BIBs ${range ?? d} into ${box}`);
    }
    case "box-close":
      return line(`closed ${box}: manifest ${d}`);
    case "box-packed":
      return line(`checked manifest ${d} with ${box}`);
    case "box-drop":
      return line(`dropped ${box} in ${d}`);
    case "zone-take":
      return line(`took zone ${box} for ${d}`);
    case "task-done": {
      const [code, item] = d.split(" · ");
      return line(`finished the ${item ?? ""} task of ${code}`);
    }
    case "order_ready": {
      // Corporate: "O-0015 for Bhilai Works"; an expo order's reads "… at A3".
      const m = /^(\S+) for (.+)$/.exec(d);
      return m ? line(`${m[1]} ready`, m[2]) : null;
    }
    case "handover": {
      // "O-0011 Mahanadi Cements → receiver (mobile) · boxes": the receiver stays off the board.
      const [order] = d.split(" → ");
      return line(`handed over ${order}`);
    }
    case "short":
      return line(`reported a short: ${d.replace(/ \((desk|admin)\)$/, "")}`);
    case "topup":
      return line(`made a top-up: ${d}`);
    case "pack-first": {
      if (d !== "marked") return null;
      const company = companyOf(box);
      return line(`marked ${box}${company ? ` ${company}` : ""} Pack first`);
    }
    case "kit-build":
      // Only a finished build: the start, each part and undo are steps.
      return d.startsWith("done: ") ? line(`finished kit build ${box}: ${d.slice(6)}`) : null;
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ the board */

function stepText(t: CorpTaskView): string {
  const box = t.open;
  const label = box ? `Box ${box.code} (${box.no} of the order)` : "";
  const packedIn = box ? box.lines.reduce((n, l) => n + l.qty, 0) : 0;
  switch (corpStep(t)) {
    case "new-box":
      return t.boxes.some((b) => b.status === "ready") ? "Dropping boxes in the zone" : "Starting a new box";
    case "label":
      return `${label}: checking its label`;
    case "choose":
      return `${label}: choosing a stock box`;
    case "count":
      if (box?.lines.some((l) => l.how === "whole")) return `${label}: whole box in, close it`;
      return `${label}: ${t.item === "tshirt" ? "scanning shirts" : t.weigh ? "weighing" : "counting"}, ${packedIn} in`;
    case "bib":
      return `${label}: BIBs, ${packedIn} in`;
    case "hero":
      return `${label}: SUPERHERO BIBs, ${packedIn} in`;
    case "check":
      return box?.manifest ? `Manifest ${box.manifest} printed: scan it` : `${label}: checking the manifest`;
    case "packed":
      return `${box?.code ?? "Box"} packed: drop it in the zone`;
    case "done":
      return "Finishing";
  }
}

export async function loadCorpBoard(eventId: string): Promise<CorpBoard> {
  const supabase = createServiceClient();
  type PickerRow = {
    id: string;
    email: string;
    name: string | null;
    active: boolean;
    specialties: string[];
    current_task_id: string | null;
    free_since: string;
  };
  type TaskRow = {
    id: string;
    order_id: string;
    kind: string;
    status: string;
    picker_id: string | null;
    offered_at: string | null;
    accepted_at: string | null;
    declined_by: string[] | null;
    kit_orders: { kind: string; code: string; kit_group: string | null } | null;
  };

  const [orders, pickers, zoneRows, staged, logs] = await Promise.all([
    loadCorpOrders(eventId),
    all<PickerRow>("pickers", (a, b) =>
      supabase
        .from("kit_pickers")
        .select("id, email, name, active, specialties, current_task_id, free_since")
        .eq("event_id", eventId)
        .order("id")
        .range(a, b)
    ),
    all<{ id: string; code: string; order_id: string | null }>("zones", (a, b) =>
      supabase.from("kit_zones").select("id, code, order_id").eq("event_id", eventId).order("code").range(a, b)
    ),
    all<{ zone_id: string; order_id: string | null }>("staged", (a, b) =>
      supabase
        .from("kit_boxes")
        .select("zone_id, order_id")
        .eq("event_id", eventId)
        .eq("status", "staged")
        .not("zone_id", "is", null)
        .order("id")
        .range(a, b)
    ),
    supabase
      .from("kit_log")
      .select("box_code, action, detail, actor, created_at")
      .eq("event_id", eventId)
      .eq("ok", true)
      .in("action", FEED_ACTIONS)
      .order("created_at", { ascending: false })
      .limit(80),
  ]);
  if (logs.error) console.error("corp board log failed", logs.error);

  const pickerById = new Map(pickers.map((p) => [p.id, p]));
  const pickerByEmail = new Map(pickers.map((p) => [p.email.toLowerCase(), p]));
  const pickerName = (p: PickerRow | undefined) =>
    p ? p.name?.trim() || volunteerUserId(p.email) || p.email.split("@")[0] : "a picker";
  // A volunteer by picker name or user ID; anyone else (an admin's email) as Admin.
  const nameOf = (email: string | null) => {
    if (!email) return "Someone";
    const p = pickerByEmail.get(email.toLowerCase());
    if (p) return pickerName(p);
    return volunteerUserId(email) ?? "Admin";
  };

  const day = await loadDay(supabase, eventId, nameOf);

  // The open corporate orders' tasks, and every task a picker holds or is offered (an expo one included).
  const openIds = orders.filter((o) => o.status === "picking").map((o) => o.id);
  const heldIds = pickers.map((p) => p.current_task_id).filter((id): id is string => !!id);
  const [orderTasks, heldTasks] = await Promise.all([
    openIds.length === 0
      ? Promise.resolve([] as TaskRow[])
      : all<TaskRow>("tasks", (a, b) =>
          supabase
            .from("kit_tasks")
            .select("id, order_id, kind, status, picker_id, offered_at, accepted_at, declined_by")
            .in("order_id", openIds)
            .order("id")
            .range(a, b)
        ),
    all<TaskRow>("held tasks", (a, b) =>
      supabase
        .from("kit_tasks")
        .select(
          "id, order_id, kind, status, picker_id, offered_at, accepted_at, declined_by, kit_orders!kit_tasks_order_id_fkey!inner(kind, code, kit_group, event_id)"
        )
        .eq("kit_orders.event_id", eventId)
        .or(heldIds.length ? `status.eq.offered,id.in.(${heldIds.join(",")})` : "status.eq.offered")
        .order("id")
        .range(a, b)
    ),
  ]);
  const taskById = new Map(orderTasks.map((t) => [t.id, t]));

  // The box each packing task is on (its number in the order).
  const acceptedIds = orderTasks.filter((t) => t.status === "accepted").map((t) => t.id);
  const boxNo = new Map<string, number>();
  if (acceptedIds.length > 0) {
    const { data, error } = await supabase
      .from("kit_boxes")
      .select("task_id, box_no, status")
      .in("task_id", acceptedIds)
      .in("status", ["open", "closed", "ready"]);
    if (error) console.error("corp board open boxes failed", error);
    for (const b of (data ?? []) as { task_id: string; box_no: number }[]) boxNo.set(b.task_id, b.box_no);
  }

  const companyByCode = new Map(orders.map((o) => [o.code, o.company]));

  const boardOrders: CorpBoardOrder[] = orders
    .filter((o) => o.status !== "cancelled")
    .map((o) => {
      const openShorts = o.shorts.filter((s) => s.status === "open");
      const cells: Partial<Record<CorpItem, CorpBoardCell>> = {};
      for (const item of CORP_ITEMS) {
        const lines = o.lines.filter((l) => l.item === item);
        const due = lines.reduce((n, l) => n + l.due, 0);
        const packed = lines.reduce((n, l) => n + l.packed, 0);
        if (due === 0 && packed === 0) continue;
        const short = openShorts.filter((s) => s.item === item).reduce((n, s) => n + s.qty, 0);
        // The live task (a top-up's after the first), else the last one.
        const tasks = o.tasks.filter((t) => t.item === item);
        const live = tasks.find((t) => t.status !== "done") ?? tasks[tasks.length - 1];
        let who = "";
        let stuck = false;
        if (short > 0 && (!live || live.status === "done")) {
          who = `Short ${short}: top-up?`;
          stuck = true;
        } else if (!live) {
          who = packed >= due ? "Done" : "No task";
        } else if (live.status === "done") {
          who = "Done";
        } else {
          const row = taskById.get(live.id);
          const p = row?.picker_id ? pickerById.get(row.picker_id) : undefined;
          if (live.status === "accepted") {
            const no = boxNo.get(live.id);
            who = `${pickerName(p)}${no ? ` · box ${no}` : ""}`;
          } else if (live.status === "offered") {
            who = `Offered to ${pickerName(p)}`;
          } else if (live.stuck) {
            who = "No picker";
            stuck = true;
          } else if ((row?.declined_by ?? []).length > 0) {
            who = "Declined: queued";
            stuck = true;
          } else {
            who = "Queued";
          }
        }
        cells[item] = { due, packed, who, stuck };
      }
      const bibDue = (cells.bib?.due ?? 0) + (cells.superhero?.due ?? 0);
      return {
        id: o.id,
        code: o.code,
        company: o.company,
        runners: bibDue,
        status: o.status,
        createdAt: o.createdAt,
        packFirst: o.packFirst,
        cells,
        boxes: o.boxes,
        zones: o.zones,
        openShorts: openShorts.map((s) => ({
          id: s.id,
          text: `${s.qty} ${itemNoun(s.item, s.qty)}${s.size ? ` ${s.size}` : ""} short${s.source === "desk" ? " at handover" : ""}`,
          at: s.reportedAt,
        })),
        noPicker: o.tasks.filter((t) => t.stuck).map((t) => ({ item: t.item, taskId: t.id })),
      };
    })
    // Pack first in turn, then the rest oldest first; handed over last.
    .sort((a, b) => {
      const rank = (o: CorpBoardOrder) => (o.status === "fulfilled" ? 2 : o.packFirst !== null ? 0 : 1);
      return rank(a) - rank(b) || (a.packFirst ?? 0) - (b.packFirst ?? 0) || a.createdAt.localeCompare(b.createdAt);
    });

  // Pickers: each picker's step on the packing screen.
  const held = new Map(heldTasks.map((t) => [t.id, t]));
  const offeredTo = new Map<string, TaskRow>();
  for (const t of heldTasks) if (t.status === "offered" && t.picker_id) offeredTo.set(t.picker_id, t);
  const corpHeld = pickers
    .map((p) => (p.current_task_id ? held.get(p.current_task_id) : undefined))
    .filter((t): t is TaskRow => !!t && t.kit_orders?.kind === "corporate" && t.status === "accepted");
  const views = new Map<string, CorpTaskView | null>(
    await Promise.all(corpHeld.map(async (t) => [t.id, await loadCorpTask(t.id)] as const))
  );

  const boxesBy = new Map<string, { boxes: number; items: number }>();
  for (const b of day.boxes) {
    if (!b.packed_by) continue;
    const k = b.packed_by.toLowerCase();
    const cur = boxesBy.get(k) ?? { boxes: 0, items: 0 };
    cur.boxes += 1;
    cur.items += day.items.get(b.id) ?? 0;
    boxesBy.set(k, cur);
  }

  const itemWord = (kind: string) => (isCorpItem(kind) ? CORP_ITEM_LABEL[kind] : kind);
  const boardPickers: CorpBoardPicker[] = pickers
    .map((p): CorpBoardPicker | null => {
      const stats = boxesBy.get(p.email.toLowerCase()) ?? { boxes: 0, items: 0 };
      const declined = day.declined.filter((a) => a.picker_id === p.id);
      const task = p.current_task_id ? held.get(p.current_task_id) : undefined;
      const offer = offeredTo.get(p.id);
      const base = {
        id: p.id,
        name: pickerName(p),
        items: PICKER_ITEMS.filter((i) => (p.specialties ?? []).includes(i)).map((i) => PICKER_ITEM_LABEL[i]),
        boxesToday: stats.boxes,
        itemsToday: stats.items,
        declinedToday: declined.length,
      };
      const orderText = (t: TaskRow) => `${t.kit_orders?.code ?? ""}${t.kit_orders?.kit_group ? ` ${t.kit_orders.kit_group}` : ""}`;
      if (task && task.status === "accepted" && task.kit_orders?.kind === "corporate") {
        const view = views.get(task.id);
        return {
          ...base,
          now: "packing",
          nowText: `Packing ${itemWord(task.kind)}`,
          since: task.accepted_at,
          order: orderText(task),
          step: view ? stepText(view) : "–",
        };
      }
      if (task && task.status === "accepted") {
        return { ...base, now: "expo", nowText: "On an expo task", since: task.accepted_at, order: task.kit_orders?.code ?? "", step: "–" };
      }
      if (offer) {
        return {
          ...base,
          now: "ringing",
          nowText: "Ringing",
          since: offer.offered_at,
          order: `${orderText(offer)}${offer.kit_orders?.kind === "corporate" ? ` · ${itemWord(offer.kind)}` : ""}`,
          step: "–",
        };
      }
      if (p.active) return { ...base, now: "free", nowText: "Free", since: p.free_since, order: "Waiting for a task", step: "–" };
      // Paused: shown when the picker did anything corporate today.
      if (stats.boxes === 0 && declined.length === 0) return null;
      const last = declined[declined.length - 1];
      const at = last
        ? new Date(last.raised_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })
        : null;
      return {
        ...base,
        now: "paused",
        nowText: "Paused",
        since: null,
        order: last ? `Declined ${last.kit_orders?.code ?? ""} at ${at}` : "",
        step: "–",
      };
    })
    .filter((p): p is CorpBoardPicker => !!p)
    .sort((a, b) => {
      const rank = { packing: 0, ringing: 1, expo: 2, free: 3, paused: 4 } as const;
      return rank[a.now] - rank[b.now] || a.name.localeCompare(b.name);
    });

  // Zones.
  const orderById = new Map(orders.map((o) => [o.id, o]));
  const stagedIn = new Map<string, number>();
  const stagedOrder = new Map<string, string>();
  for (const b of staged) {
    stagedIn.set(b.zone_id, (stagedIn.get(b.zone_id) ?? 0) + 1);
    if (b.order_id) stagedOrder.set(b.zone_id, b.order_id);
  }
  const zones: CorpBoardZone[] = zoneRows
    .map((z): CorpBoardZone => {
      const boxes = stagedIn.get(z.id) ?? 0;
      const o = orderById.get(stagedOrder.get(z.id) ?? z.order_id ?? "");
      // 0073: a zone is free when no box waits in it (kit_corp_zone_free), whichever order took it last.
      const busy = boxes > 0;
      return {
        code: z.code,
        orderCode: busy ? (o?.code ?? null) : null,
        company: busy ? (o?.company ?? null) : null,
        boxes,
        state: !busy ? "free" : o?.status === "picking" ? "packing" : "ready",
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));

  // The feed: the last 12.
  const feed = ((logs.data ?? []) as LogRow[])
    .map((r) => feedLine(r, nameOf(r.actor), (code) => companyByCode.get(code) ?? null))
    .filter((f): f is CorpBoardFeed => !!f)
    .slice(0, 12);

  return { orders: boardOrders, pickers: boardPickers, feed, zones, floor: day.floor };
}

