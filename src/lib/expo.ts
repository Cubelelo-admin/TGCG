import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { SIZES as TSHIRT_SIZES_ORDER } from "@/lib/inventory-shared";
import { DEFAULT_SIREN_AFTER_S } from "@/lib/alerts-shared";
import type { PickerItem } from "@/lib/corporate-shared";
import { NO_FILE, codeSort } from "@/lib/codes";

/*
 * Read side of the expo on-demand flow (0030, docs/expo-on-demand-design.md). Writes go
 * through the 0030 RPCs. What each role may see is decided HERE, not in the UI:
 *  - desk:   runner name, BIB, category, T-shirt size, booking group. No phone/email/ID.
 *  - picker: item kinds, sizes, BIB numbers, bin and crate labels. No names at all, and a
 *            line's size only once its source bin has been scanned (opened_at set). A T-shirt
 *            bin's size shows from the start: its code (T-M) says it anyway. A BIB number shows once the
 *            task is accepted (0067: the picker scans the BIB itself, no file scan first).
 */

/**
 * A task's item, and a picker's items (kit_pickers.specialties). Expo tasks are bib and tshirt (pack before 0037);
 * corporate tasks (0047, choice D) are any picker item: bib, tshirt, bag, bottle, napkin, clip.
 */
export type ExpoKind = PickerItem | "pack";
/**
 * The kind of a task a picker is offered: a picker item, pack, or (0049) a corporate SUPERHERO BIB task. superhero is
 * not a picker's item (kit_dispatch offers it to BIB pickers, choice I), so it isn't in ExpoKind.
 */
export type PickerTaskKind = ExpoKind | "superhero";
export const KIND_LABEL: Record<PickerTaskKind, string> = {
  bib: "BIB",
  tshirt: "T-shirt",
  pack: "Accessory pack",
  bag: "Bag",
  bottle: "Bottle",
  napkin: "Napkin",
  clip: "Bib clips",
  superhero: "SUPERHERO BIB",
};
/**
 * What pickers fetch since kit flow v2 (0037): the BIB and the T-shirt. The kit bag comes from the
 * desk's bag box at handover; "pack" stays in ExpoKind for orders created before 0037.
 */
export const PICK_KINDS: ExpoKind[] = ["bib", "tshirt"];


/** A task's kind: a picker task's kind, or a super user's special task (0038). */
export type TaskKind = PickerTaskKind | "special";

/** T-shirt sizes in size order: one list, in lib/inventory-shared (client-safe). */
export { TSHIRT_SIZES_ORDER };

/**
 * One runner's items (0038, kit_check_items): BIB 0/1, T-shirts per size, kit bags, and SUPERHERO BIBs: a child
 * runner's 0/1 (0049), 0-5 on any expo runner's kit saved by the support desk (0051, registrations.kit_items). A super
 * user edits an open order's items (0038); the support desk saves a runner's kit (0051).
 */
export interface RunnerItems {
  bib: 0 | 1;
  tshirt: Record<string, number>;
  bags: number;
  superhero: number;
}

/** A kit saved by the support desk (registrations.kit_items, 0051) as RunnerItems: missing keys 0, sizes upper case. */
export function savedKitItems(raw: unknown): RunnerItems | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const k = raw as { bib?: unknown; tshirt?: unknown; bags?: unknown; superhero?: unknown };
  const tshirt: Record<string, number> = {};
  if (k.tshirt && typeof k.tshirt === "object") {
    for (const [size, n] of Object.entries(k.tshirt as Record<string, unknown>)) {
      const q = Number(n) || 0;
      if (q > 0) tshirt[size.toUpperCase()] = (tshirt[size.toUpperCase()] ?? 0) + q;
    }
  }
  return { bib: Number(k.bib) === 1 ? 1 : 0, tshirt, bags: Number(k.bags) || 0, superhero: Number(k.superhero) || 0 };
}

/** Calls the dispatcher (expired offers → queue, queued tasks → free pickers). Every poll does this. */
export async function dispatch(eventId: string) {
  const { error } = await createServiceClient().rpc("kit_dispatch", { p_event_id: eventId });
  if (error) console.error("kit_dispatch failed", error);
}

/* ------------------------------------------------------------------ desk */

export interface DeskRunner {
  registrationId: string;
  name: string;
  registrationCode: string | null;
  bib: string | null;
  category: string | null;
  tshirt: string | null;
  /** Why this runner can't go into a new order (null = can). Mirrors kit_order_blocker. */
  blocker: string | null;
  /** The admin's note for the desk (0038). */
  deskRemark: string | null;
  /**
   * The desk remark is open (0051, choice H): the desk can't order for this runner; they go to the support desk, which
   * changes their kit or closes the remark.
   */
  deskRemarkOpen: boolean;
  /** The support desk saved this runner's kit (0051, choice I): defaultItems is that kit. */
  savedKit: boolean;
  /** An open special remark (0038): the order gets a special task for a super user. */
  hasSpecialRemark: boolean;
  /** What this runner collects by default. Mirrors kit_default_items (0038). */
  defaultItems: RunnerItems;
}

export interface DeskLookup {
  /** The runner whose pass/BIB was scanned; for a booking code, the booking's first paid runner by name. */
  scanned: DeskRunner;
  /** Other paid runners in the same booking, scanned runner excluded. */
  group: DeskRunner[];
  bookingCode: string | null;
  /** The booking code was scanned, not a runner: the whole booking opens with nobody ticked. */
  viaBooking?: true;
  /**
   * The scanned runner's POC name (registrations.poc_name) when other expo runners share it: `group` then lists every
   * paid non-corporate runner with that POC (each POC runner is usually a booking of one), and the card shows one
   * "POC <name>" section (2026-12-19).
   */
  poc?: string;
}

type RunnerRow = {
  id: string;
  full_name: string;
  registration_code: string | null;
  bib_number: string | null;
  tshirt_size: string | null;
  kit_channel: string | null;
  group_id: string | null;
  kit_bib: boolean;
  kit_tshirt: boolean;
  kit_bag: boolean;
  desk_remark: string | null;
  desk_remark_done_at: string | null;
  kit_items: unknown;
  special_remark: string | null;
  special_remark_done_at: string | null;
  poc_name: string | null;
  ticket_categories: { name: string } | null;
  registration_groups: { booking_code: string | null } | null;
};
const RUNNER_COLS =
  "id, full_name, registration_code, bib_number, tshirt_size, kit_channel, group_id, kit_bib, kit_tshirt, kit_bag, desk_remark, desk_remark_done_at, kit_items, special_remark, special_remark_done_at, poc_name, ticket_categories(name), registration_groups(booking_code)";

/**
 * Same rule as kit_default_items (0049, choice C; 0051): an expo runner's kit saved by the support desk; otherwise the
 * ticks, where a child runner (BIB SUPERHERO) gets a SUPERHERO BIB when BIB is ticked, and nothing else (no T-shirt even
 * with a size set, no bag).
 */
export function defaultItems(r: {
  bib_number: string | null;
  tshirt_size: string | null;
  kit_bib: boolean;
  kit_tshirt: boolean;
  kit_bag: boolean;
  kit_channel?: string | null;
  kit_items?: unknown;
}): RunnerItems {
  const saved = r.kit_channel === "expo" ? savedKitItems(r.kit_items) : null;
  if (saved) return saved;
  const child = r.bib_number === "SUPERHERO";
  return {
    bib: r.kit_bib && r.bib_number && !child ? 1 : 0,
    tshirt: r.kit_tshirt && r.tshirt_size && !child ? { [r.tshirt_size.toUpperCase()]: 1 } : {},
    bags: r.kit_bag && !child ? 1 : 0,
    superhero: r.kit_bib && child ? 1 : 0,
  };
}

const hasText = (s: string | null | undefined) => Boolean(s && s.trim());

/**
 * Pass (registration code) or BIB → that runner plus the rest of their paid booking. A booking code (TGCG-G-0099) →
 * the booking's paid runners, by name, marked viaBooking (the desk ticks nobody).
 */
export async function deskLookup(eventId: string, scan: string): Promise<DeskLookup | null> {
  const supabase = createServiceClient();
  const term = scan.trim();
  if (!term) return null;

  const base = () => supabase.from("registrations").select(RUNNER_COLS).eq("event_id", eventId).eq("payment_status", "paid");
  const byCode = await base().ilike("registration_code", term).maybeSingle();
  let row = (byCode.data ??
    (await base().eq("bib_number", term).neq("bib_number", "SUPERHERO").maybeSingle()).data) as RunnerRow | null;

  let members: RunnerRow[] = [];
  let viaBooking = false;
  if (row?.group_id) {
    const { data } = await base().eq("group_id", row.group_id).neq("id", row.id).order("full_name").limit(60);
    members = (data ?? []) as unknown as RunnerRow[];
  } else if (!row) {
    // Not a runner: a booking code? Exact match (ilike with no wildcard: _ and % can't appear in a booking code).
    if (/[%_]/.test(term)) return null;
    const { data: group } = await supabase
      .from("registration_groups")
      .select("id")
      .eq("event_id", eventId)
      .ilike("booking_code", term)
      .maybeSingle();
    if (!group) return null;
    const { data } = await base().eq("group_id", group.id).order("full_name").limit(60);
    const all = (data ?? []) as unknown as RunnerRow[];
    if (all.length === 0) return null;
    [row, ...members] = all;
    viaBooking = true;
  }
  if (!row) return null;

  // A POC group (2026-12-19): other paid expo runners with the same POC name, whatever their booking. Corporate POCs
  // (their kits go via the company rep) never open here. poc_name is normalised (0027), so an exact match is enough.
  let poc: string | undefined;
  const pocName = row.poc_name?.trim();
  if (pocName && row.kit_channel !== "corporate") {
    const { data } = await base()
      .eq("poc_name", row.poc_name!)
      .or("kit_channel.is.null,kit_channel.neq.corporate")
      .order("full_name")
      .limit(100);
    const listed = new Set([row.id, ...members.map((m) => m.id)]);
    const more = ((data ?? []) as unknown as RunnerRow[]).filter((r) => !listed.has(r.id));
    if (more.length > 0) {
      members = [...members, ...more];
      poc = pocName;
    }
  }

  const blockers = await orderBlockers([row, ...members]);
  const toRunner = (r: RunnerRow): DeskRunner => ({
    registrationId: r.id,
    name: r.full_name,
    registrationCode: r.registration_code,
    bib: r.bib_number,
    category: r.ticket_categories?.name ?? null,
    // T-shirt unticked (0038), or a child runner (0049): they get none, whatever size is on file.
    tshirt: r.kit_tshirt && r.bib_number !== "SUPERHERO" ? r.tshirt_size : null,
    blocker: blockers.get(r.id) ?? null,
    deskRemark: hasText(r.desk_remark) ? r.desk_remark!.trim() : null,
    deskRemarkOpen: hasText(r.desk_remark) && !r.desk_remark_done_at,
    savedKit: r.kit_channel === "expo" && savedKitItems(r.kit_items) !== null,
    hasSpecialRemark: hasText(r.special_remark) && !r.special_remark_done_at,
    defaultItems: defaultItems(r),
  });
  return {
    scanned: toRunner(row),
    group: members.map(toRunner),
    bookingCode: row.registration_groups?.booking_code ?? null,
    ...(viaBooking ? { viaBooking: true as const } : {}),
    ...(poc ? { poc } : {}),
  };
}

/** Same rules as kit_order_blocker (paid is already filtered), in two queries for a whole booking. */
async function orderBlockers(rows: RunnerRow[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const r of rows) {
    // A kit saved by the support desk counts, not the ticks (0051's kit_order_blocker).
    const saved = r.kit_channel === "expo" ? savedKitItems(r.kit_items) : null;
    const nothing = saved
      ? saved.bib + Object.values(saved.tshirt).reduce((n, q) => n + q, 0) + saved.bags + saved.superhero === 0
      : !r.kit_bib && !r.kit_tshirt && !r.kit_bag;
    if (r.kit_channel === "corporate") out.set(r.id, "Corporate: kit goes via the company rep");
    else if (nothing) out.set(r.id, "Nothing to collect (BIB, T-shirt and kit bag are off)");
  }
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return out;

  const supabase = createServiceClient();
  // A runner who gets only a kit bag (0038) or a SUPERHERO BIB (0049) has no order line until handover, so the line
  // query below can't see their order. Ask kit_order_blocker itself for each.
  const bagOnly = rows.filter((r) => {
    if (out.has(r.id)) return false;
    const d = defaultItems(r);
    return d.bib === 0 && Object.keys(d.tshirt).length === 0;
  });
  await Promise.all(
    bagOnly.map(async (r) => {
      const { data } = await supabase.rpc("kit_order_blocker", { p_reg: r.id });
      if (typeof data === "string" && data) out.set(r.id, data.replace(`${r.full_name}: `, "").replace(/^./, (c) => c.toUpperCase()));
    })
  );
  const [lines, bags] = await Promise.all([
    supabase
      .from("kit_order_lines")
      .select("registration_id, kit_orders!kit_order_lines_order_id_fkey!inner(code, status)")
      .in("registration_id", ids)
      .neq("status", "cancelled"),
    supabase
      .from("kit_boxes")
      .select("registration_id")
      .in("registration_id", ids)
      .eq("kind", "expo_bag")
      .eq("status", "collected"),
  ]);
  for (const b of (bags.data ?? []) as { registration_id: string }[]) {
    if (!out.has(b.registration_id)) out.set(b.registration_id, "Kit already collected");
  }
  for (const l of (lines.data ?? []) as unknown as { registration_id: string; kit_orders: { code: string; status: string } }[]) {
    if (out.has(l.registration_id)) continue;
    if (l.kit_orders.status === "fulfilled") out.set(l.registration_id, "Kit already collected");
    else if (l.kit_orders.status === "picking" || l.kit_orders.status === "ready") {
      out.set(l.registration_id, `Already in order ${l.kit_orders.code}`);
    }
  }
  return out;
}

export type OrderStatus = "picking" | "ready" | "fulfilled" | "cancelled";
export type TaskStatus = "queued" | "offered" | "accepted" | "done" | "cancelled";

export interface DeskOrder {
  id: string;
  code: string;
  /** The desk (pigeonhole station) the order belongs to, e.g. D1. */
  station: string;
  status: OrderStatus;
  crate: string | null;
  createdAt: string;
  readyAt: string | null;
  fulfilledAt: string | null;
  runners: {
    name: string;
    bib: string | null;
    /** The T-shirts in this order for the runner ("M", "M, L ×2"), from its lines: not the registration's size. null = none. */
    tshirt: string | null;
    category: string | null;
    /** The runner's QR (registration code) and their booking's code: either one completes the handover. */
    registrationCode: string | null;
    bookingCode: string | null;
    /** The runner's POC name (registrations.poc_name): the handover groups by it before the booking. */
    pocName: string | null;
  }[];
  tasks: { kind: TaskKind; status: TaskStatus }[];
  /** Kit bags handed over from the desk's bag box: the order's bag count (kit_orders.bags_by_runner, 0038). */
  bagsNeeded: number;
  /** The order's open special task (0038): the order isn't ready until a super user marks it done. */
  special: { status: "queued" | "accepted"; takenBy: string | null } | null;
  /**
   * BIBs a picker couldn't find (0082), "BIB 10455 (Jishu Harijan)": the order is held (not Ready) until the desk
   * cancels it (the runner goes to the support desk) or taps Pick again.
   */
  bibMissing: string[];
}

/** One stock box (0037): a T-shirt floor box (T-M) or a desk's kit stack (A-0). The KID- stacks went with 0065. */
export interface StockBox {
  code: string;
  kind: StockKind;
  size: string | null;
  station: string | null;
  count: number;
  /** Below this the box has a refill alert. */
  threshold: number;
  /** The box size (settings), for a fill bar. */
  cap: number;
}

export interface DeskBoard {
  stations: string[];
  /** Picking + ready at this station, oldest first. */
  open: DeskOrder[];
  /** Last few handed over at this station, newest first. */
  recent: DeskOrder[];
  /** This desk's pigeonholes: free now, and all of them. One size since 0055: any one takes any order. */
  crates: { free: number; total: number };
}

type OrderRow = {
  id: string;
  code: string;
  station: string;
  status: OrderStatus;
  created_at: string;
  ready_at: string | null;
  fulfilled_at: string | null;
  kit_pigeonholes: { label: string } | null;
  /** {registration id: kit bags} (0038). Every runner of the order is a key. */
  bags_by_runner: Record<string, number> | null;
  /** {registration id: SUPERHERO BIBs 0|1} (0049). 0065 writes 0: a child's SUPERHERO BIB is an order line. */
  heroes_by_runner: Record<string, number> | null;
  kit_tasks: { kind: TaskKind; status: TaskStatus; taken_by: string | null }[];
  kit_order_lines: {
    registration_id: string;
    status: string;
    kind: PickerTaskKind;
    size: string | null;
    /** 0082: a BIB the picker couldn't find (the line is cancelled). */
    missing_at: string | null;
    registrations: OrderRunnerRow | null;
  }[];
};
type OrderRunnerRow = {
  full_name: string;
  bib_number: string | null;
  tshirt_size: string | null;
  registration_code: string | null;
  poc_name: string | null;
  ticket_categories: { name: string } | null;
  registration_groups: { booking_code: string | null } | null;
};
const ORDER_RUNNER_COLS =
  "full_name, bib_number, tshirt_size, registration_code, poc_name, ticket_categories(name), registration_groups(booking_code)";
const ORDER_COLS = `id, code, station, status, created_at, ready_at, fulfilled_at, bags_by_runner, heroes_by_runner, kit_pigeonholes!kit_orders_pigeonhole_id_fkey(label), kit_tasks!kit_tasks_order_id_fkey(kind, status, taken_by), kit_order_lines!kit_order_lines_order_id_fkey(registration_id, status, kind, size, missing_at, registrations(${ORDER_RUNNER_COLS}))`;

/** A line still in the order: live, or a BIB that wasn't found (0082; its runner is still a runner of the order). */
const inOrder = (l: { status: string; missing_at: string | null }) => l.status !== "cancelled" || l.missing_at !== null;

/** A volunteer's sign-in name from their stored email (PIN accounts: <user id>@volunteer.tgcg.invalid). */
export const whoFrom = (email: string | null) => (email ? email.split("@")[0] : null);

/**
 * Runners of these orders who have no line (a runner who gets only a kit bag, 0038, or a child runner before handover,
 * 0049): they are only keys of bags_by_runner. One query for all of them.
 */
async function bagOnlyRunners(orders: OrderRow[]): Promise<Map<string, OrderRunnerRow>> {
  const missing = new Set<string>();
  for (const o of orders) {
    const withLines = new Set(o.kit_order_lines.filter(inOrder).map((l) => l.registration_id));
    for (const id of Object.keys(o.bags_by_runner ?? {})) if (!withLines.has(id)) missing.add(id);
  }
  if (missing.size === 0) return new Map();
  const { data, error } = await createServiceClient()
    .from("registrations")
    .select(`id, ${ORDER_RUNNER_COLS}`)
    .in("id", [...missing]);
  if (error) console.error("bagOnlyRunners failed", error);
  return new Map(((data ?? []) as unknown as (OrderRunnerRow & { id: string })[]).map((r) => [r.id, r]));
}

/** "M", "M ×2, L": T-shirt sizes and counts in size order. null = none. */
function shirtSummary(sizes: string[]): string | null {
  if (sizes.length === 0) return null;
  const counts = new Map<string, number>();
  for (const s of sizes) counts.set(s.toUpperCase(), (counts.get(s.toUpperCase()) ?? 0) + 1);
  const rank = (s: string) => {
    const i = (TSHIRT_SIZES_ORDER as readonly string[]).indexOf(s);
    return i < 0 ? 99 : i;
  };
  return [...counts]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([s, n]) => (n > 1 ? `${s} ×${n}` : s))
    .join(", ");
}

function toDeskOrder(o: OrderRow, extra: Map<string, OrderRunnerRow>): DeskOrder {
  const seen = new Set<string>();
  const runners: DeskOrder["runners"] = [];
  const live = o.kit_order_lines.filter((l) => l.status !== "cancelled");
  // What is in the pigeonhole for each runner (0038 edits can add, remove or change sizes).
  const shirts = new Map<string, string[]>();
  for (const l of live) {
    if (l.kind === "tshirt" && l.size) shirts.set(l.registration_id, [...(shirts.get(l.registration_id) ?? []), l.size]);
  }
  const add = (id: string, r: OrderRunnerRow | null | undefined) => {
    if (seen.has(id) || !r) return;
    seen.add(id);
    runners.push({
      name: r.full_name,
      bib: r.bib_number,
      tshirt: shirtSummary(shirts.get(id) ?? []),
      category: r.ticket_categories?.name ?? null,
      registrationCode: r.registration_code,
      bookingCode: r.registration_groups?.booking_code ?? null,
      pocName: r.poc_name?.trim() || null,
    });
  };
  for (const l of o.kit_order_lines) if (inOrder(l)) add(l.registration_id, l.registrations);
  const bibMissing = o.kit_order_lines
    .filter((l) => l.missing_at !== null && l.status === "cancelled")
    .map((l) => {
      const who = l.registrations?.full_name;
      const what = l.kind === "superhero" ? "SUPERHERO BIB" : `BIB ${l.registrations?.bib_number ?? "?"}`;
      return who ? `${what} (${who})` : what;
    });
  const bags = o.bags_by_runner ?? {};
  // A bag-only runner is a runner of the order too (their QR completes the handover). A child's SUPERHERO BIB is an
  // order line since 0065 (picked into the pigeonhole), so the child is a runner through the lines.
  for (const [id, n] of Object.entries(bags)) if (Number(n) > 0) add(id, extra.get(id));
  const bagsNeeded = Object.values(bags).reduce((s, n) => s + Number(n || 0), 0);
  const live_special = o.kit_tasks.find((t) => t.kind === "special" && (t.status === "queued" || t.status === "accepted"));
  const kindOrder: TaskKind[] = ["bib", "superhero", "tshirt", "pack", "special"];
  return {
    id: o.id,
    code: o.code,
    station: o.station,
    status: o.status,
    crate: o.kit_pigeonholes?.label ?? null,
    createdAt: o.created_at,
    readyAt: o.ready_at,
    fulfilledAt: o.fulfilled_at,
    runners: runners.sort((a, b) => a.name.localeCompare(b.name)),
    // One pill per kind. Pick again (0082) adds a second BIB task: the open one wins over the done one.
    tasks: [...o.kit_tasks]
      .filter((t) => t.status !== "cancelled")
      .sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) || Number(a.status === "done") - Number(b.status === "done"))
      .filter((t, i, all) => all.findIndex((u) => u.kind === t.kind) === i)
      .map((t) => ({ kind: t.kind, status: t.status })),
    bagsNeeded,
    special: live_special
      ? { status: live_special.status as "queued" | "accepted", takenBy: whoFrom(live_special.taken_by) }
      : null,
    bibMissing,
  };
}

/** Orders → DeskOrders, with the names of bag-only runners filled in. */
async function toDeskOrders(rows: OrderRow[]): Promise<DeskOrder[]> {
  const extra = await bagOnlyRunners(rows);
  return rows.map((o) => toDeskOrder(o, extra));
}

/**
 * Pigeonholes still in use: retired ones (0037, kit_setup_desks) are left out. Before 0037 there is
 * no retired_at column, so a failed filter falls back to every pigeonhole.
 */
async function currentHoles<T>(eventId: string, cols: string, station?: string): Promise<T[]> {
  const supabase = createServiceClient();
  const base = () => {
    const q = supabase.from("kit_pigeonholes").select(cols).eq("event_id", eventId);
    return station ? q.eq("station", station) : q;
  };
  const first = await base().is("retired_at", null);
  if (!first.error) return (first.data ?? []) as T[];
  const all = await base();
  if (all.error) console.error("kit_pigeonholes read failed", all.error);
  return (all.data ?? []) as T[];
}

/** Current pigeonholes per desk (0055: one size), for Inventory → Desks: desk, all of them, free now. By desk. */
export async function loadHoleCounts(eventId: string): Promise<{ station: string; total: number; free: number }[]> {
  const holes = await currentHoles<{ station: string; status: string }>(eventId, "station, status");
  const map = new Map<string, { station: string; total: number; free: number }>();
  for (const h of holes) {
    const c = map.get(h.station) ?? { station: h.station, total: 0, free: 0 };
    c.total += 1;
    if (h.status === "free") c.free += 1;
    map.set(h.station, c);
  }
  return [...map.values()].sort((x, y) => x.station.localeCompare(y.station));
}

/** The desks: stations with a current pigeonhole, plus a retired desk that still has an open order to finish. */
export async function listStations(eventId: string): Promise<string[]> {
  const [holes, open] = await Promise.all([
    currentHoles<{ station: string }>(eventId, "station"),
    createServiceClient()
      .from("kit_orders")
      .select("station, pigeonhole_id")
      .eq("event_id", eventId)
      .eq("kind", "expo")
      .in("status", ["picking", "ready"])
      .limit(500),
  ]);
  const set = new Set(holes.map((r) => r.station));
  // Desk-collect orders (station "S") have no pigeonhole and are never open; skip anything without one.
  for (const r of (open.data ?? []) as { station: string; pigeonhole_id: string | null }[]) if (r.pigeonhole_id) set.add(r.station);
  return [...set].sort();
}

/* ------------------------------------------------------------------ stock */

/** kit_stock.kind: T-shirt size boxes and desk bag boxes (0037). The desk SUPERHERO stacks (0049) went with 0065. */
export type StockKind = "tshirt" | "bag";

/** Stock settings (0037), or the defaults when the event has none yet. */
export interface StockSettings {
  tshirtCap: number;
  bagCap: number;
  thresholdPct: number;
}
export const DEFAULT_STOCK_SETTINGS: StockSettings = { tshirtCap: 40, bagCap: 30, thresholdPct: 30 };

/** The box size of a kind of stock box (settings). */
export function stockCap(s: StockSettings, kind: StockKind) {
  return kind === "tshirt" ? s.tshirtCap : s.bagCap;
}

/** Same rule as kit_stock_threshold (0037, 0049): below ceil(box size × % / 100) the box has an alert. */
export function stockThreshold(s: StockSettings, kind: StockKind) {
  return Math.ceil((stockCap(s, kind) * s.thresholdPct) / 100);
}

export async function loadStockSettings(eventId: string): Promise<StockSettings> {
  const { data } = await createServiceClient().from("kit_stock_settings").select("*").eq("event_id", eventId).maybeSingle();
  const row = data as { tshirt_cap: number; bag_cap: number; threshold_pct: number } | null;
  return row ? { tshirtCap: row.tshirt_cap, bagCap: row.bag_cap, thresholdPct: row.threshold_pct } : { ...DEFAULT_STOCK_SETTINGS };
}

/**
 * The picker siren delay (0061, kit_stock_settings.siren_after_s). DEFAULT_SIREN_AFTER_S when the event has no
 * settings row, before 0061 (the column is missing: 42703, not logged) or on a failure.
 */
export async function loadSirenAfterS(eventId: string): Promise<number> {
  const { data, error } = await createServiceClient()
    .from("kit_stock_settings")
    .select("siren_after_s")
    .eq("event_id", eventId)
    .maybeSingle();
  if (error && error.code !== "42703") console.error("loadSirenAfterS failed", error);
  return (data as { siren_after_s?: number } | null)?.siren_after_s ?? DEFAULT_SIREN_AFTER_S;
}

const SIZE_ORDER = ["XS", "S", "M", "L", "XL", "XXL", "XXXL"];

/**
 * Every stock box: T-shirt sizes in size order, then the bag boxes by desk.
 * Empty until the desks are set up.
 */
export async function loadStock(eventId: string, settings?: StockSettings): Promise<StockBox[]> {
  const [rows, s] = await Promise.all([
    createServiceClient().from("kit_stock").select("code, kind, size, station, count").eq("event_id", eventId),
    settings ?? loadStockSettings(eventId),
  ]);
  if (rows.error) return []; // before 0037
  type Row = { code: string; kind: StockKind; size: string | null; station: string | null; count: number };
  const rank = (b: Row) => (b.kind === "tshirt" ? SIZE_ORDER.indexOf(b.size ?? "") : 100);
  return ((rows.data ?? []) as Row[])
    .sort((a, b) => rank(a) - rank(b) || a.code.localeCompare(b.code))
    .map((b) => ({ ...b, threshold: stockThreshold(s, b.kind), cap: stockCap(s, b.kind) }));
}

export async function loadDeskBoard(eventId: string, station: string | null): Promise<DeskBoard> {
  const supabase = createServiceClient();
  const stations = await listStations(eventId);
  if (!station || !stations.includes(station)) {
    return { stations, open: [], recent: [], crates: { free: 0, total: 0 } };
  }

  const [open, recent, holes] = await Promise.all([
    supabase
      .from("kit_orders")
      .select(ORDER_COLS)
      .eq("event_id", eventId)
      .eq("kind", "expo")
      .eq("station", station)
      .in("status", ["picking", "ready"])
      .order("created_at", { ascending: true })
      .limit(100),
    supabase
      .from("kit_orders")
      .select(ORDER_COLS)
      .eq("event_id", eventId)
      .eq("kind", "expo")
      .eq("station", station)
      .eq("status", "fulfilled")
      .order("fulfilled_at", { ascending: false })
      .limit(5),
    currentHoles<{ status: string }>(eventId, "status", station),
  ]);
  for (const r of [open, recent]) if (r.error) console.error("loadDeskBoard failed", r.error);

  const crates = { free: holes.filter((h) => h.status === "free").length, total: holes.length };
  const [openOrders, recentOrders] = await Promise.all([
    toDeskOrders((open.data ?? []) as unknown as OrderRow[]),
    toDeskOrders((recent.data ?? []) as unknown as OrderRow[]),
  ]);
  return {
    stations,
    open: openOrders,
    recent: recentOrders,
    crates,
  };
}

/** Open order by code (O-0001) or crate label (D1-S1), for the handover confirmation. */
export async function findOpenOrder(eventId: string, code: string): Promise<DeskOrder | null> {
  const supabase = createServiceClient();
  const term = code.trim().toUpperCase();
  if (!term) return null;

  const { data: hole } = await supabase
    .from("kit_pigeonholes")
    .select("order_id")
    .eq("event_id", eventId)
    .eq("label", term)
    .maybeSingle();
  // Expo orders only: a corporate order (0047) is never handed over at a desk.
  let query = supabase.from("kit_orders").select(ORDER_COLS).eq("event_id", eventId).eq("kind", "expo").in("status", ["picking", "ready"]);
  query = hole?.order_id ? query.eq("id", hole.order_id) : query.eq("code", term);
  const { data, error } = await query.limit(1).maybeSingle();
  if (error) console.error("findOpenOrder failed", error);
  return data ? (await toDeskOrders([data as unknown as OrderRow]))[0] : null;
}

/* --------------------------------------------------------------- special */

export interface SpecialTask {
  id: string;
  status: "queued" | "accepted";
  /** Volunteer user ID (or email) holding it; null = not taken. */
  takenBy: string | null;
  /** The raw stored email of the holder, to tell "mine" from someone else's. */
  takenByEmail: string | null;
  queuedAt: string;
  takenAt: string | null;
  order: { id: string; code: string; station: string; crate: string | null };
  runners: {
    registrationId: string;
    name: string;
    bib: string | null;
    category: string | null;
    tshirt: string | null;
    specialRemark: string | null;
    /** What the order holds for this runner now (live lines, bag count and SUPERHERO BIB). */
    items: RunnerItems;
  }[];
}

/**
 * Open special tasks of this event (0038): one per order whose runners have a special remark.
 * Super users and admins only. Runner name, BIB, sizes and the remark; no contact details.
 */
export async function loadSpecialTasks(eventId: string): Promise<SpecialTask[]> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("kit_tasks")
    .select(
      "id, status, taken_by, taken_at, queued_at, kit_orders!kit_tasks_order_id_fkey!inner(id, code, station, status, event_id, bags_by_runner, heroes_by_runner, kit_pigeonholes!kit_orders_pigeonhole_id_fkey(label), kit_order_lines!kit_order_lines_order_id_fkey(registration_id, kind, size, status))"
    )
    .eq("kind", "special")
    .in("status", ["queued", "accepted"])
    .eq("kit_orders.event_id", eventId)
    .eq("kit_orders.kind", "expo")
    .eq("kit_orders.status", "picking")
    .order("queued_at")
    .limit(100);
  if (error) {
    console.error("loadSpecialTasks failed", error);
    return [];
  }
  type Row = {
    id: string;
    status: "queued" | "accepted";
    taken_by: string | null;
    taken_at: string | null;
    queued_at: string;
    kit_orders: {
      id: string;
      code: string;
      station: string;
      bags_by_runner: Record<string, number> | null;
      heroes_by_runner: Record<string, number> | null;
      kit_pigeonholes: { label: string } | null;
      kit_order_lines: { registration_id: string; kind: PickerTaskKind; size: string | null; status: string }[];
    };
  };
  const rows = (data ?? []) as unknown as Row[];
  const ids = new Set<string>();
  for (const r of rows) {
    for (const id of Object.keys(r.kit_orders.bags_by_runner ?? {})) ids.add(id);
    for (const id of Object.keys(r.kit_orders.heroes_by_runner ?? {})) ids.add(id);
    for (const l of r.kit_orders.kit_order_lines) if (l.status !== "cancelled") ids.add(l.registration_id);
  }
  const { data: regs } = ids.size
    ? await supabase
        .from("registrations")
        .select("id, full_name, bib_number, tshirt_size, special_remark, special_remark_done_at, ticket_categories(name)")
        .in("id", [...ids])
    : { data: [] };
  type Reg = {
    id: string;
    full_name: string;
    bib_number: string | null;
    tshirt_size: string | null;
    special_remark: string | null;
    special_remark_done_at: string | null;
    ticket_categories: { name: string } | null;
  };
  const regById = new Map(((regs ?? []) as unknown as Reg[]).map((r) => [r.id, r]));

  return rows.map((r) => {
    const o = r.kit_orders;
    const live = o.kit_order_lines.filter((l) => l.status !== "cancelled");
    const runnerIds = [
      ...new Set([...Object.keys(o.bags_by_runner ?? {}), ...Object.keys(o.heroes_by_runner ?? {}), ...live.map((l) => l.registration_id)]),
    ];
    return {
      id: r.id,
      status: r.status,
      takenBy: whoFrom(r.taken_by),
      takenByEmail: r.taken_by,
      queuedAt: r.queued_at,
      takenAt: r.taken_at,
      order: { id: o.id, code: o.code, station: o.station, crate: o.kit_pigeonholes?.label ?? null },
      runners: runnerIds
        .map((id) => {
          const reg = regById.get(id);
          const mine = live.filter((l) => l.registration_id === id);
          const tshirt: Record<string, number> = {};
          for (const l of mine) if (l.kind === "tshirt" && l.size) tshirt[l.size] = (tshirt[l.size] ?? 0) + 1;
          return {
            registrationId: id,
            name: reg?.full_name ?? "—",
            bib: reg?.bib_number ?? null,
            category: reg?.ticket_categories?.name ?? null,
            tshirt: reg?.tshirt_size ?? null,
            specialRemark: reg && hasText(reg.special_remark) ? reg.special_remark!.trim() : null,
            items: {
              bib: mine.some((l) => l.kind === "bib") ? 1 : 0,
              tshirt,
              bags: Number(o.bags_by_runner?.[id] ?? 0),
              superhero: Number(o.heroes_by_runner?.[id] ?? 0) > 0 ? 1 : 0,
            } as RunnerItems,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  });
}

/* ---------------------------------------------------------------- picker */

export interface PickerLine {
  lineId: string;
  /** Only once the bin has been scanned. */
  size: string | null;
  bib: string | null;
  picked: boolean;
}

export interface PickerBin {
  code: string;
  /** T-shirt bins: the size, from the start (the code T-M already says it). null otherwise. */
  size: string | null;
  count: number;
  picked: number;
  /** Bin scanned: its lines show size/BIB. */
  opened: boolean;
  /** A picker flagged this bin empty (0031) and the alert is open: restock is on the way. A low-stock alert alone doesn't count. */
  empty: boolean;
  /** BIB files (0063): where the file is, location → BIB box → file. null for other bins and NO-FILE (0065). */
  path: { location: string | null; box: string | null } | null;
  lines: PickerLine[];
}

/** For each BIB file code: its BIB box and that box's location (0063), or the file's own location before 0063. */
async function bibPaths(eventId: string, codes: string[]): Promise<Map<string, { location: string | null; box: string | null }>> {
  const out = new Map<string, { location: string | null; box: string | null }>();
  if (codes.length === 0) return out;
  const supabase = createServiceClient();
  const { data: files } = await supabase
    .from("kit_bib_folders")
    .select("code, bib_box, location_id")
    .eq("event_id", eventId)
    .in("code", codes);
  const rows = (files ?? []) as { code: string; bib_box: string | null; location_id: string | null }[];
  const boxCodes = [...new Set(rows.map((r) => r.bib_box).filter((b): b is string => !!b))];
  const { data: boxes } = boxCodes.length
    ? await supabase.from("kit_bib_boxes").select("code, location_id").eq("event_id", eventId).in("code", boxCodes)
    : { data: [] };
  const boxAt = new Map(((boxes ?? []) as { code: string; location_id: string | null }[]).map((b) => [b.code, b.location_id]));
  const locIds = [...new Set(rows.map((r) => (r.bib_box ? boxAt.get(r.bib_box) : r.location_id)).filter((x): x is string => !!x))];
  const { data: locs } = locIds.length
    ? await supabase.from("kit_locations").select("id, code").in("id", locIds)
    : { data: [] };
  const locCode = new Map(((locs ?? []) as { id: string; code: string }[]).map((l) => [l.id, l.code]));
  for (const code of codes) {
    const r = rows.find((x) => x.code === code);
    const locId = r ? (r.bib_box ? boxAt.get(r.bib_box) : r.location_id) : null;
    out.set(code, { box: r?.bib_box ?? null, location: locId ? (locCode.get(locId) ?? null) : null });
  }
  return out;
}

export interface PickerTask {
  id: string;
  /** superhero (0049): a corporate SUPERHERO BIB task, offered to BIB pickers. */
  kind: PickerTaskKind;
  status: "offered" | "accepted";
  /** When the offer was made: the offer card's Ringing timer (0060). */
  offeredAt: string | null;
  /** Null since 0060: an offer stands until it is accepted, declined or released. */
  offerExpiresAt: string | null;
  orderCode: string;
  /** expo: bins and a pigeonhole. corporate (0047): the packing screen loads the task from the corporate API. */
  orderKind: "expo" | "corporate";
  crate: string | null;
  bins: PickerBin[];
  allPicked: boolean;
  /** Corporate tasks: the company, and how many are left to pack, order-wide (T-shirts: in how many sizes). No runner data.
   *  topup (0048, choice N): a short's top-up went into this task. */
  corp: { company: string; due: number; sizes: number; topup: boolean } | null;
}

export interface PickerState {
  /** null = never toggled Active (no kit_pickers row yet). */
  picker: { active: boolean; specialties: ExpoKind[] } | null;
  task: PickerTask | null;
  /** Tasks waiting for any picker (shown so an idle picker knows the floor is quiet). */
  queued: number;
}

/**
 * What one scan during a task did (kit_task_scan, 0035; a T-shirt task through kit_expo_scan, 0051). picked / opened /
 * bib / shirt / done moved the task on (ok); already / bin-first / not-all-picked are warnings; wrong-*, bin-label,
 * not-needed and unknown-shirt are wrong scans. A refusal (task not found, not accepted) has no result.
 */
export type TaskScanResult =
  | "picked"
  | "opened"
  | "bib"
  | "shirt"
  | "hero"
  | "done"
  | "already"
  | "bin-first"
  | "not-all-picked"
  | "wrong-pigeonhole"
  | "wrong-bib"
  | "wrong-bin"
  | "bin-label"
  | "not-needed"
  | "unknown-shirt"
  | "wrong-file"
  | "wrong-hero"
  | "no-hero-code";

export async function loadPickerState(eventId: string, email: string): Promise<PickerState> {
  const supabase = createServiceClient();
  const [{ data: picker, error }, queued] = await Promise.all([
    supabase
      .from("kit_pickers")
      .select("active, specialties, current_task_id")
      .eq("event_id", eventId)
      .eq("email", email.toLowerCase())
      .maybeSingle(),
    supabase
      .from("kit_tasks")
      .select("id, kit_orders!kit_tasks_order_id_fkey!inner(event_id, status)", { count: "exact", head: true })
      .eq("status", "queued")
      .neq("kind", "special")
      .eq("kit_orders.event_id", eventId)
      .eq("kit_orders.status", "picking"),
  ]);
  if (error) console.error("loadPickerState failed", error);
  if (!picker) return { picker: null, task: null, queued: queued.count ?? 0 };

  const state: PickerState = {
    picker: { active: picker.active, specialties: picker.specialties as ExpoKind[] },
    task: null,
    queued: queued.count ?? 0,
  };
  if (!picker.current_task_id) return state;

  const { data: task } = await supabase
    .from("kit_tasks")
    .select(
      "id, kind, status, offered_at, offer_expires_at, order_id, kit_orders!kit_tasks_order_id_fkey!inner(code, kind, kit_group, kit_pigeonholes!kit_orders_pigeonhole_id_fkey(label)), kit_order_lines!kit_order_lines_task_id_fkey(id, bin_code, size, status, opened_at, picked_at, registrations(bib_number))"
    )
    .eq("id", picker.current_task_id)
    .maybeSingle();
  if (!task || (task.status !== "offered" && task.status !== "accepted")) return state;

  type LineRow = {
    id: string;
    bin_code: string;
    size: string | null;
    status: string;
    opened_at: string | null;
    picked_at: string | null;
    registrations: { bib_number: string | null } | null;
  };
  const order = task.kit_orders as unknown as {
    code: string;
    kind: "expo" | "corporate";
    kit_group: string | null;
    kit_pigeonholes: { label: string } | null;
  };

  // A corporate task (0047) has no lines or bins: the offer card shows the company and what is due.
  if (order.kind === "corporate") {
    const [{ data: needs }, topup, { data: orderBoxes }] = await Promise.all([
      supabase.from("kit_order_needs").select("size, qty").eq("order_id", task.order_id).eq("item", task.kind),
      // Before 0048 the table is missing: the count is null and the pill stays off.
      supabase.from("kit_order_shorts").select("id", { count: "exact", head: true }).eq("task_id", task.id),
      supabase.from("kit_boxes").select("id").eq("order_id", task.order_id),
    ]);
    // What is left to pack per size, order-wide (kit_corp_due − kit_corp_packed). A new task has nothing packed, so
    // this is what is due; a top-up task (0048) shows only the top-up, not the whole order's count again.
    const boxIds = ((orderBoxes ?? []) as { id: string }[]).map((b) => b.id);
    const { data: packedLines } = boxIds.length
      ? await supabase.from("kit_box_lines").select("size, qty").in("box_id", boxIds).eq("item", task.kind)
      : { data: [] };
    const left = new Map<string, number>();
    for (const n of (needs ?? []) as { size: string | null; qty: number }[]) left.set(n.size ?? "", (left.get(n.size ?? "") ?? 0) + n.qty);
    for (const l of (packedLines ?? []) as { size: string | null; qty: number }[]) left.set(l.size ?? "", (left.get(l.size ?? "") ?? 0) - l.qty);
    const rows = [...left].map(([size, qty]) => ({ size: size || null, qty: Math.max(qty, 0) })).filter((r) => r.qty > 0);
    state.task = {
      id: task.id,
      kind: task.kind as PickerTaskKind,
      status: task.status,
      offeredAt: task.offered_at,
      offerExpiresAt: task.offer_expires_at,
      orderCode: order.code,
      orderKind: "corporate",
      crate: null,
      bins: [],
      allPicked: false,
      corp: {
        company: order.kit_group ?? "",
        due: rows.reduce((n, r) => n + r.qty, 0),
        sizes: new Set(rows.map((r) => r.size).filter(Boolean)).size,
        topup: (topup.count ?? 0) > 0,
      },
    };
    return state;
  }

  const bins = new Map<string, PickerBin>();
  for (const l of (task.kit_order_lines ?? []) as unknown as LineRow[]) {
    if (l.status !== "pending") continue;
    const bin = bins.get(l.bin_code) ?? {
      code: l.bin_code,
      size: task.kind === "tshirt" ? l.size : null,
      count: 0,
      picked: 0,
      opened: false,
      empty: false,
      path: null,
      lines: [],
    };
    const opened = l.opened_at !== null;
    bin.count += 1;
    if (l.picked_at) bin.picked += 1;
    bin.opened ||= opened;
    bin.lines.push({
      lineId: l.id,
      size: opened ? l.size : null,
      // 0067: the picker scans the BIB straight away (no file scan first), so its number shows from the start.
      // Lines only reach the phone once the task is accepted.
      bib: task.kind === "bib" ? (l.registrations?.bib_number ?? null) : null,
      picked: l.picked_at !== null,
    });
    bins.set(l.bin_code, bin);
  }
  const binList = [...bins.values()].sort((a, b) => codeSort(a.code, b.code));
  for (const b of binList) b.lines.sort((x, y) => (x.bib ?? "").localeCompare(y.bib ?? ""));

  if (task.status === "accepted" && binList.length > 0) {
    // Only a picker's flag means empty. A floor count below its refill level has a 'system' alert open
    // (0037) and still has stock; a picker who flags it then only adds a report (0031), so reports > 1.
    const { data: alerts } = await supabase
      .from("kit_bin_alerts")
      .select("bin_code, raised_by, reports")
      .eq("event_id", eventId)
      .eq("status", "open")
      .in("bin_code", binList.map((b) => b.code));
    const open = new Set(
      (alerts ?? []).filter((a) => a.raised_by !== "system" || a.reports > 1).map((a) => a.bin_code as string),
    );
    for (const b of binList) b.empty = open.has(b.code);
  }
  // BIB files, and SUPERHERO files (0065): location → BIB box → file. NO-FILE has none.
  if (task.status === "accepted" && (task.kind === "bib" || task.kind === "superhero")) {
    const paths = await bibPaths(eventId, binList.map((b) => b.code).filter((c) => c !== NO_FILE));
    for (const b of binList) b.path = paths.get(b.code) ?? null;
  }

  state.task = {
    id: task.id,
    kind: task.kind as PickerTaskKind,
    status: task.status,
    offeredAt: task.offered_at,
    offerExpiresAt: task.offer_expires_at,
    orderCode: order.code,
    orderKind: "expo",
    corp: null,
    // The crate is only needed once the task is accepted.
    crate: task.status === "accepted" ? (order.kit_pigeonholes?.label ?? null) : null,
    bins: task.status === "accepted" ? binList : binList.map((b) => ({ ...b, lines: [] })),
    allPicked: binList.every((b) => b.picked === b.count),
  };
  return state;
}

/* ---------------------------------------------------------------- restock */

export interface BinAlert {
  id: string;
  bin: string;
  raisedAt: string;
  /** How many times pickers flagged it while open. */
  reports: number;
  resolvedAt: string | null;
  /** Raised by the stock count (0037: below the refill level), not by a picker. */
  system: boolean;
}

/** A stock box that may refill a floor count (kit_refill_sources, 0051 choice E): an open one first, then the newest. */
export interface RefillSource {
  code: string;
  qty: number;
  location: string | null;
  open: boolean;
  retail: boolean;
}

/** One refill from a stock box to a floor count (kit_refills, 0051). No names. */
export interface RefillRow {
  id: string;
  floor: string;
  box: string;
  qty: number;
  at: string;
  undone: boolean;
}

export interface RestockBoard {
  /**
   * Oldest first: the bin that has waited longest is refilled first. sources: for a floor count (0051), where to take
   * from. taken: another volunteer has it as their task (0066).
   */
  open: (BinAlert & { sources: RefillSource[] | null; taken: boolean })[];
  /**
   * 0066: this volunteer's one task, an open call's id (null = nothing for them). An admin preview is given the first
   * free call to look at, without claiming it.
   */
  mine: string | null;
  /** The last few resolved alerts, newest first. */
  recent: BinAlert[];
  /** Counted floor stock (0037): T-shirt sizes and desk kit stacks. Refilled from stock boxes (0051). */
  stock: StockBox[];
  /** The signed-in person's last refill, while it can still be undone (15 minutes, kit_refill_undo). */
  myLastRefill: RefillRow | null;
  /** The event's last 10 refills, newest first. */
  recentRefills: RefillRow[];
}

const UNDO_MS = 15 * 60_000;
/** 0066: a claim not seen on a poll for this long is freed (the phone is locked or gone). */
const CLAIM_STALE_MS = 3 * 60_000;

type OpenCall = BinAlert & { sources: RefillSource[] | null; taken: boolean };

/**
 * 0066: one task per restock volunteer. Frees stale claims, keeps (and touches) the caller's own, else claims the
 * oldest free call that can be done: a BIB file, or a floor box with a stock box to take from. A call with no stock box
 * stays free (the bell shows it). `claim` false (admins previewing): nothing is written, the first doable free call is
 * shown. Before 0066 (no claim columns) everyone sees the first doable call, as before. Answers the task's id.
 */
async function restockClaim(eventId: string, me: string, calls: OpenCall[], claim: boolean): Promise<string | null> {
  const supabase = createServiceClient();
  const doable = (c: OpenCall) => c.sources === null || c.sources.length > 0;
  const read = await supabase
    .from("kit_bin_alerts")
    .select("id, claimed_by, claim_seen_at")
    .eq("event_id", eventId)
    .eq("status", "open");
  if (read.error) {
    // 42703 / PGRST204: 0066 not applied yet.
    if (!["42703", "PGRST204"].includes(read.error.code ?? "")) console.error("restockClaim read failed", read.error);
    return calls.find(doable)?.id ?? null;
  }
  const now = Date.now();
  const holder = new Map<string, string | null>();
  const stale: string[] = [];
  for (const r of (read.data ?? []) as { id: string; claimed_by: string | null; claim_seen_at: string | null }[]) {
    const old = r.claimed_by !== null && (!r.claim_seen_at || now - Date.parse(r.claim_seen_at) > CLAIM_STALE_MS);
    if (old) stale.push(r.id);
    holder.set(r.id, old ? null : r.claimed_by);
  }
  for (const c of calls) c.taken = Boolean(holder.get(c.id)) && holder.get(c.id) !== me;
  if (!claim) return calls.find((c) => doable(c) && !holder.get(c.id))?.id ?? null;
  const at = new Date(now).toISOString();
  if (stale.length) {
    const { error } = await supabase
      .from("kit_bin_alerts")
      .update({ claimed_by: null, claimed_at: null, claim_seen_at: null })
      .in("id", stale)
      .lt("claim_seen_at", new Date(now - CLAIM_STALE_MS).toISOString());
    if (error) console.error("restockClaim free failed", error);
  }
  const own = calls.find((c) => holder.get(c.id) === me);
  if (own) {
    const { error } = await supabase.from("kit_bin_alerts").update({ claim_seen_at: at }).eq("id", own.id).eq("claimed_by", me);
    if (error) console.error("restockClaim touch failed", error);
    return own.id;
  }
  for (const c of calls) {
    if (!doable(c) || holder.get(c.id)) continue;
    const { data, error } = await supabase
      .from("kit_bin_alerts")
      .update({ claimed_by: me, claimed_at: at, claim_seen_at: at })
      .eq("id", c.id)
      .eq("status", "open")
      .is("claimed_by", null)
      .select("id");
    if (error) {
      console.error("restockClaim claim failed", error);
      return null;
    }
    if ((data ?? []).length > 0) return c.id;
    c.taken = true; // someone else got there first
  }
  return null;
}

/**
 * Bins pickers flagged empty (0031), low floor counts (0037), where to refill them from and the refills (0051), and the
 * caller's one task (0066; `claim` false for an admin's preview: nothing is claimed). No runner data.
 */
export async function loadRestockBoard(eventId: string, email: string, claim = true): Promise<RestockBoard> {
  const supabase = createServiceClient();
  const cols = "id, bin_code, raised_at, raised_by, reports, resolved_at";
  const [open, recent, stock, refills] = await Promise.all([
    supabase.from("kit_bin_alerts").select(cols).eq("event_id", eventId).eq("status", "open").order("raised_at").limit(100),
    supabase
      .from("kit_bin_alerts")
      .select(cols)
      .eq("event_id", eventId)
      .eq("status", "resolved")
      .order("resolved_at", { ascending: false })
      .limit(8),
    loadStock(eventId),
    supabase
      .from("kit_refills")
      .select("id, floor_code, qty, refilled_by, refilled_at, undone_at, kit_stock_boxes(code)")
      .eq("event_id", eventId)
      .order("refilled_at", { ascending: false })
      .limit(40),
  ]);
  if (open.error) console.error("loadRestockBoard failed", open.error);
  if (refills.error) console.error("loadRestockBoard: refills failed", refills.error);
  type Row = { id: string; bin_code: string; raised_at: string; raised_by: string; reports: number; resolved_at: string | null };
  type RefillDb = {
    id: string;
    floor_code: string;
    qty: number;
    refilled_by: string;
    refilled_at: string;
    undone_at: string | null;
    kit_stock_boxes: { code: string } | null;
  };
  const floor = new Set(stock.map((b) => b.code));
  const alerts = await Promise.all(
    ((open.data ?? []) as Row[]).map(async (r) => {
      if (!floor.has(r.bin_code)) return { ...toBinAlert(r), sources: null, taken: false };
      const { data, error } = await supabase.rpc("kit_refill_sources", { p_event_id: eventId, p_floor: r.bin_code });
      if (error) console.error("kit_refill_sources failed", error);
      return { ...toBinAlert(r), sources: (data ?? []) as RefillSource[], taken: false };
    })
  );
  const rows = (refills.data ?? []) as unknown as RefillDb[];
  const toRefill = (f: RefillDb): RefillRow => ({
    id: f.id,
    floor: f.floor_code,
    box: f.kit_stock_boxes?.code ?? "?",
    qty: f.qty,
    at: f.refilled_at,
    undone: f.undone_at !== null,
  });
  const me = email.toLowerCase();
  const mine = rows.find((f) => f.refilled_by === me && !f.undone_at);
  const task = open.error ? null : await restockClaim(eventId, me, alerts, claim);
  return {
    open: alerts,
    mine: task,
    recent: ((recent.data ?? []) as Row[]).map(toBinAlert),
    stock,
    myLastRefill: mine && Date.now() - Date.parse(mine.refilled_at) < UNDO_MS ? toRefill(mine) : null,
    recentRefills: rows.slice(0, 10).map(toRefill),
  };
}

function toBinAlert(r: { id: string; bin_code: string; raised_at: string; raised_by: string; reports: number; resolved_at: string | null }): BinAlert {
  return {
    id: r.id,
    bin: r.bin_code,
    raisedAt: r.raised_at,
    reports: r.reports,
    resolvedAt: r.resolved_at,
    system: r.raised_by === "system",
  };
}

/* ------------------------------------------------------------------ floor */

export interface FloorTask {
  id: string;
  kind: TaskKind;
  status: TaskStatus;
  queuedAt: string;
  offeredAt: string | null;
  offerExpiresAt: string | null;
  acceptedAt: string | null;
  pickerId: string | null;
  /** Special tasks (0038): the super user holding it. */
  takenBy: string | null;
  /** A corporate order's task (0047): on the board only as a picker's current task. */
  corporate?: boolean;
}

export interface FloorOrder {
  id: string;
  code: string;
  station: string;
  status: "picking" | "ready";
  crate: string | null;
  createdAt: string;
  readyAt: string | null;
  runners: number;
  /** The runners' BIB numbers (0053, the In progress page): no names. A child's SUPERHERO BIB is left out. */
  bibs: string[];
  tasks: FloorTask[];
}

export interface FloorPicker {
  id: string;
  name: string;
  active: boolean;
  specialties: ExpoKind[];
  freeSince: string;
  /** The task they hold (offered or accepted), with its order code. */
  task: (FloorTask & { orderCode: string }) | null;
}

export interface FloorAlert extends BinAlert {
  /** Picker name (or email) who first flagged it. */
  raisedBy: string;
  orderCode: string | null;
}

export interface FloorBoard {
  /** Picking + ready, all desks, oldest first. */
  orders: FloorOrder[];
  pickers: FloorPicker[];
  /** Pigeonholes per desk: free now, and all of them (one size since 0055). */
  crates: { station: string; free: number; total: number }[];
  alerts: FloorAlert[];
  /** Counted boxes (0037): T-shirt sizes and desk bag boxes. */
  stock: StockBox[];
  handedOver: { total: number; lastHour: number };
  /** Average minutes over the last 20 handovers (null when there are none). */
  avgMinutes: { toReady: number | null; toHandover: number | null };
}

/** Supervisor view (admins only): every open order, picker, crate and empty bin. */
export async function loadFloorBoard(eventId: string): Promise<FloorBoard> {
  const supabase = createServiceClient();
  const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
  const fulfilled = () =>
    supabase.from("kit_orders").select("id", { count: "exact", head: true }).eq("event_id", eventId).eq("kind", "expo").eq("status", "fulfilled");

  const [orders, pickers, holes, total, lastHour, recent, alerts, stock] = await Promise.all([
    supabase
      .from("kit_orders")
      .select(
        "id, code, kind, station, status, created_at, ready_at, kit_pigeonholes!kit_orders_pigeonhole_id_fkey(label), bags_by_runner, kit_tasks!kit_tasks_order_id_fkey(id, kind, status, queued_at, offered_at, offer_expires_at, accepted_at, picker_id, taken_by), kit_order_lines!kit_order_lines_order_id_fkey(registration_id, status, registrations(bib_number))"
      )
      .eq("event_id", eventId)
      .in("status", ["picking", "ready"])
      .order("created_at", { ascending: true })
      .limit(300),
    supabase
      .from("kit_pickers")
      .select("id, email, name, active, specialties, current_task_id, free_since")
      .eq("event_id", eventId)
      .order("email"),
    currentHoles<{ station: string; status: string }>(eventId, "station, status"),
    fulfilled(),
    fulfilled().gte("fulfilled_at", hourAgo),
    supabase
      .from("kit_orders")
      .select("created_at, ready_at, fulfilled_at")
      .eq("event_id", eventId)
      .eq("kind", "expo")
      .eq("status", "fulfilled")
      .order("fulfilled_at", { ascending: false })
      .limit(20),
    supabase
      .from("kit_bin_alerts")
      .select("id, bin_code, raised_at, raised_by, reports, resolved_at, task_id")
      .eq("event_id", eventId)
      .eq("status", "open")
      .order("raised_at")
      .limit(100),
    loadStock(eventId),
  ]);
  for (const r of [orders, pickers, total, lastHour, recent, alerts]) {
    if (r.error) console.error("loadFloorBoard failed", r.error);
  }

  type Row = {
    id: string;
    code: string;
    kind: "expo" | "corporate";
    station: string;
    status: "picking" | "ready";
    created_at: string;
    ready_at: string | null;
    kit_pigeonholes: { label: string } | null;
    bags_by_runner: Record<string, number> | null;
    kit_tasks: {
      id: string;
      kind: TaskKind;
      status: TaskStatus;
      queued_at: string;
      offered_at: string | null;
      offer_expires_at: string | null;
      accepted_at: string | null;
      picker_id: string | null;
      taken_by: string | null;
    }[];
    kit_order_lines: { registration_id: string; status: string; registrations: { bib_number: string | null } | null }[];
  };
  const kindOrder: TaskKind[] = ["bib", "tshirt", "pack", "special"];
  const toFloorTasks = (o: Row): FloorTask[] =>
    o.kit_tasks
      .filter((t) => t.status !== "cancelled")
      .sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind))
      .map((t) => ({
        id: t.id,
        kind: t.kind,
        status: t.status,
        queuedAt: t.queued_at,
        offeredAt: t.offered_at,
        offerExpiresAt: t.offer_expires_at,
        acceptedAt: t.accepted_at,
        pickerId: t.picker_id,
        takenBy: whoFrom(t.taken_by),
        ...(o.kind === "corporate" ? { corporate: true } : {}),
      }));
  const allOrders = (orders.data ?? []) as unknown as Row[];
  // The board lists expo orders (corporate packing has its own tab on the Corporate page, 0047); a picker busy with a
  // corporate task still shows it.
  const orderList: FloorOrder[] = allOrders.filter((o) => o.kind !== "corporate").map((o) => ({
    id: o.id,
    code: o.code,
    station: o.station,
    status: o.status,
    crate: o.kit_pigeonholes?.label ?? null,
    createdAt: o.created_at,
    readyAt: o.ready_at,
    runners: new Set([
      ...o.kit_order_lines.filter((l) => l.status !== "cancelled").map((l) => l.registration_id),
      ...Object.keys(o.bags_by_runner ?? {}),
    ]).size,
    bibs: [
      ...new Set(
        o.kit_order_lines
          .filter((l) => l.status !== "cancelled")
          .map((l) => l.registrations?.bib_number?.trim() ?? "")
          .filter((b) => b !== "" && b !== "SUPERHERO")
      ),
    ],
    tasks: toFloorTasks(o),
  }));

  const taskById = new Map<string, FloorTask & { orderCode: string }>();
  for (const o of allOrders) for (const t of toFloorTasks(o)) taskById.set(t.id, { ...t, orderCode: o.code });

  type PickerRow = {
    id: string;
    email: string;
    name: string | null;
    active: boolean;
    specialties: ExpoKind[];
    current_task_id: string | null;
    free_since: string;
  };
  const pickerRows = (pickers.data ?? []) as PickerRow[];
  const nameByEmail = new Map(pickerRows.map((p) => [p.email, p.name?.trim() || p.email]));
  const pickerList: FloorPicker[] = pickerRows.map((p) => {
    const task = p.current_task_id ? (taskById.get(p.current_task_id) ?? null) : null;
    return {
      id: p.id,
      name: nameByEmail.get(p.email) ?? p.email,
      active: p.active,
      specialties: p.specialties,
      freeSince: p.free_since,
      task: task && (task.status === "offered" || task.status === "accepted") ? task : null,
    };
  });
  // Busy first, then free, then inactive.
  const rank = (p: FloorPicker) => (p.task ? 0 : p.active ? 1 : 2);
  pickerList.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));

  const crateMap = new Map<string, FloorBoard["crates"][number]>();
  for (const h of holes) {
    const c = crateMap.get(h.station) ?? { station: h.station, free: 0, total: 0 };
    c.total += 1;
    if (h.status === "free") c.free += 1;
    crateMap.set(h.station, c);
  }

  const mins = (from: string, to: string | null) => (to ? (Date.parse(to) - Date.parse(from)) / 60_000 : null);
  const avg = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x !== null && x >= 0);
    return v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 10) / 10 : null;
  };
  const recentRows = (recent.data ?? []) as { created_at: string; ready_at: string | null; fulfilled_at: string | null }[];

  type AlertRow = {
    id: string;
    bin_code: string;
    raised_at: string;
    raised_by: string;
    reports: number;
    resolved_at: string | null;
    task_id: string | null;
  };
  return {
    orders: orderList,
    pickers: pickerList,
    crates: [...crateMap.values()].sort((a, b) => a.station.localeCompare(b.station)),
    // Before 0031 the alerts table doesn't exist: the rest of the board still works.
    alerts: ((alerts.error ? [] : (alerts.data ?? [])) as AlertRow[]).map((a) => ({
      id: a.id,
      bin: a.bin_code,
      raisedAt: a.raised_at,
      raisedBy: nameByEmail.get(a.raised_by) ?? a.raised_by,
      reports: a.reports,
      resolvedAt: a.resolved_at,
      system: a.raised_by === "system",
      orderCode: a.task_id ? (taskById.get(a.task_id)?.orderCode ?? null) : null,
    })),
    stock,
    handedOver: { total: total.count ?? 0, lastHour: lastHour.count ?? 0 },
    avgMinutes: {
      toReady: avg(recentRows.map((r) => mins(r.created_at, r.ready_at))),
      toHandover: avg(recentRows.map((r) => mins(r.created_at, r.fulfilled_at))),
    },
  };
}

/* ---------------------------------------------------------------- labels */

export interface CrateLabel {
  label: string;
  station: string;
}

export async function loadCrateLabels(eventId: string): Promise<CrateLabel[]> {
  const holes = await currentHoles<CrateLabel>(eventId, "label, station");
  return holes.sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }));
}
