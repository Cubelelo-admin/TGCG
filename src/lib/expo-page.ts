import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { allRows, loadRetailBoard } from "@/lib/inventory";
import { ITEM_NAME, SIZES, type InvItem } from "@/lib/inventory-shared";
import { todayIst } from "@/lib/floor-board";
import { deskStack } from "@/lib/codes";
import { listStations, loadHoleCounts, loadSpecialTasks, loadStock, loadStockSettings } from "@/lib/expo";
import { loadSupportRemarks } from "@/lib/support";

/*
 * The Expo page's reads (/admin/expo, docs/expo-page-design.md sections 3-4, docs/expo-page-plan.md Task 5).
 * Overview and Orders: order codes, desks, pigeonholes, BIBs, categories and counts. No runner names or mobiles.
 * Times are India time. A runner is collected when they are a key of a fulfilled expo order's bags_by_runner (choice G).
 */

const IST_MS = 330 * 60_000;
const PAGE_SIZE = 50;
/** Collections per hour: 08:00 to the 20:00 bar, India time. */
const FIRST_HOUR = 8;
const LAST_HOUR = 20;

export type ExpoOrderStatus = "picking" | "ready" | "fulfilled" | "cancelled";

interface OrderRow {
  id: string;
  code: string;
  station: string;
  status: ExpoOrderStatus;
  pigeonhole_id: string | null;
  created_at: string;
  created_by: string | null;
  ready_at: string | null;
  fulfilled_at: string | null;
  fulfilled_by: string | null;
  note: string | null;
  bags_by_runner: Record<string, number> | null;
  heroes_by_runner: Record<string, number> | null;
  kit_pigeonholes: { label: string } | null;
}

const ORDER_COLS =
  "id, code, station, status, pigeonhole_id, created_at, created_by, ready_at, fulfilled_at, fulfilled_by, note, bags_by_runner, heroes_by_runner, kit_pigeonholes!kit_orders_pigeonhole_id_fkey(label)";

/** Every expo order of the event, newest first (one read serves Overview and Orders, choice H). */
async function expoOrders(eventId: string): Promise<OrderRow[]> {
  const supabase = createServiceClient();
  return allRows<OrderRow>("expo orders", (from, to) =>
    supabase
      .from("kit_orders")
      .select(ORDER_COLS)
      .eq("event_id", eventId)
      .eq("kind", "expo")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to)
  );
}

/** Every runner of an order: the keys of bags_by_runner (all of them since 0038) and heroes_by_runner. */
const runnerIds = (o: Pick<OrderRow, "bags_by_runner" | "heroes_by_runner">) => [
  ...new Set([...Object.keys(o.bags_by_runner ?? {}), ...Object.keys(o.heroes_by_runner ?? {})]),
];

const sum = (r: Record<string, number> | null) => Object.values(r ?? {}).reduce((a, n) => a + Number(n || 0), 0);

const isOpen = (o: Pick<OrderRow, "status">) => o.status === "picking" || o.status === "ready";

/** "13:37", India time. */
function hhmm(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

/** "13:37" today, "17 Dec 13:37" another day (India time). */
function madeAt(iso: string, todayStart: string): string {
  if (iso >= todayStart) return hhmm(iso);
  const day = new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
  return `${day} ${hhmm(iso)}`;
}

/** The IST hour (0-23) of a time. */
const istHour = (iso: string) => new Date(new Date(iso).getTime() + IST_MS).getUTCHours();

const minutesBetween = (from: string, to: string) => (new Date(to).getTime() - new Date(from).getTime()) / 60_000;

/** "6.5 min" under 10 minutes, "14 min" from there. */
function minText(m: number): string {
  if (m < 10) {
    const r = Math.round(m * 10) / 10;
    return `${Number.isInteger(r) ? r.toFixed(0) : r.toFixed(1)} min`;
  }
  return `${Math.round(m)} min`;
}

/** The average of the minutes, rounded to 0.1; null when there are none. */
function avg(ms: number[]): number | null {
  if (ms.length === 0) return null;
  return Math.round((ms.reduce((a, m) => a + m, 0) / ms.length) * 10) / 10;
}

/** "asha" from "asha@…" (a PIN volunteer's stored email gives their user id). */
const who = (email: string | null) => (email ? email.split("@")[0] : "someone");

/** Lists over 100 ids are read in parts (the ids go in the URL). */
async function inParts<T>(ids: string[], read: (part: string[]) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await read(ids.slice(i, i + 100));
    if (error) console.error("expo page read failed", error);
    out.push(...((data ?? []) as T[]));
  }
  return out;
}

/* ------------------------------------------------------------------ header */

/** The tab badges: every expo order (Orders), open desk remarks + open special tasks (Support). */
export async function loadExpoHeader(eventId: string): Promise<{ orders: number; support: number }> {
  const [orders, remarks, special] = await Promise.all([
    createServiceClient()
      .from("kit_orders")
      .select("id", { head: true, count: "exact" })
      .eq("event_id", eventId)
      .eq("kind", "expo"),
    loadSupportRemarks(eventId, "open"),
    loadSpecialTasks(eventId),
  ]);
  if (orders.error) console.error("expo order count failed", orders.error);
  return { orders: orders.count ?? 0, support: remarks.open + special.length };
}

/* ------------------------------------------------------------------ overview */

export interface ReadyCheck {
  key: string;
  title: string;
  text: string;
  href: string;
}

export interface ExpoDeskRow {
  station: string;
  /** Desk volunteers of this desk with the app open in the last 10 minutes (their battery report, 0056). */
  volunteersOn: number;
  holesUsed: number;
  holesTotal: number;
  /** Orders being picked / ready at this desk now. */
  picking: number;
  ready: number;
  /** Orders handed over at this desk today. */
  handedToday: number;
  avgToHandoverMin: number | null;
  bagBox: { code: string; count: number; cap: number; low: boolean } | null;
}

export interface ExpoOverview {
  /** Paid expo runners. */
  runners: number;
  /** Of them, child runners (BIB SUPERHERO). */
  heroes: number;
  collected: number;
  collectedLastHour: number;
  /** Open orders being picked / ready. */
  picking: number;
  ready: number;
  /** Runners handed a kit per IST hour today, 08-20 (by the order's fulfilled_at). */
  perHour: { hour: number; runners: number }[];
  /** The current IST hour when it is one of the bars. */
  nowHour: number | null;
  /** Orders fulfilled today: made to handed over. */
  avgToHandoverMin: number | null;
  /** Open items only. */
  checks: ReadyCheck[];
  desks: ExpoDeskRow[];
  /** Pigeonholes per desk (0055: one count per desk); null when the desks differ or none is set up. */
  holesPerDesk: number | null;
  categories: { name: string; runners: number; collected: number }[];
}

export async function loadExpoOverview(eventId: string): Promise<ExpoOverview> {
  const supabase = createServiceClient();
  const now = new Date();
  const todayStart = todayIst(now);
  const hourAgo = new Date(now.getTime() - 60 * 60_000).toISOString();
  const tenMinAgo = new Date(now.getTime() - 10 * 60_000).toISOString();

  const [orders, regs, cats, stations, holes, settings, retail, remarks, special, staff, battery] = await Promise.all([
    expoOrders(eventId),
    allRows<{ id: string; bib_number: string | null; ticket_category_id: string | null }>("expo runners", (from, to) =>
      supabase
        .from("registrations")
        .select("id, bib_number, ticket_category_id")
        .eq("event_id", eventId)
        .eq("payment_status", "paid")
        .eq("kit_channel", "expo")
        .order("id")
        .range(from, to)
    ),
    supabase.from("ticket_categories").select("id, name, sort_order").eq("event_id", eventId).order("sort_order"),
    listStations(eventId),
    loadHoleCounts(eventId),
    loadStockSettings(eventId),
    loadRetailBoard(eventId),
    loadSupportRemarks(eventId, "open"),
    loadSpecialTasks(eventId),
    supabase.from("admin_allowlist").select("email, role, desk").in("role", ["desk", "picker"]),
    supabase.from("kit_battery").select("email, reported_at").eq("event_id", eventId).gte("reported_at", tenMinAgo),
  ]);
  for (const r of [cats, staff, battery]) if (r.error) console.error("expo overview read failed", r.error);
  const stock = await loadStock(eventId, settings);

  // Collected: every runner of a fulfilled order (choice G).
  const fulfilled = orders.filter((o) => o.status === "fulfilled" && o.fulfilled_at);
  const collectedIds = new Set<string>();
  for (const o of fulfilled) for (const id of Object.keys(o.bags_by_runner ?? {})) collectedIds.add(id);
  const expoIds = new Set(regs.map((r) => r.id));
  const collected = [...collectedIds].filter((id) => expoIds.has(id)).length;
  const runnersOf = (o: OrderRow) => Object.keys(o.bags_by_runner ?? {}).length;
  const today = fulfilled.filter((o) => o.fulfilled_at! >= todayStart);
  const collectedLastHour = today.filter((o) => o.fulfilled_at! >= hourAgo).reduce((a, o) => a + runnersOf(o), 0);

  const perHour: { hour: number; runners: number }[] = [];
  for (let h = FIRST_HOUR; h <= LAST_HOUR; h++) perHour.push({ hour: h, runners: 0 });
  for (const o of today) {
    const bar = perHour.find((p) => p.hour === istHour(o.fulfilled_at!));
    if (bar) bar.runners += runnersOf(o);
  }
  const hourNow = istHour(now.toISOString());
  const open = orders.filter(isOpen);

  // Ready for the expo: open items only, in the spec's order.
  const checks: ReadyCheck[] = [];
  const short = (retail?.rows ?? []).filter((r) => r.item !== "kit" && r.have < r.need);
  if (short.length > 0) {
    let shirtSeen = false;
    const parts = short.map((r) => {
      const by = `by ${(r.need - r.have).toLocaleString("en-IN")}`;
      if (r.item === "tshirt") {
        const name = shirtSeen ? r.size ?? "" : `T-shirt ${r.size ?? ""}`.trim();
        shirtSeen = true;
        return `${name} ${by}`;
      }
      return `${ITEM_NAME[r.item as InvItem] ?? r.item}${r.size ? ` ${r.size}` : ""} ${by}`;
    });
    checks.push({ key: "retail", title: "Retail stock", text: `Short: ${parts.join(", ")}`, href: "/admin/inventory" });
  }
  const kitRow = (retail?.rows ?? []).find((r) => r.item === "kit");
  if (kitRow && kitRow.have < kitRow.need) {
    checks.push({
      key: "kits",
      title: "Kits made for Retail",
      text: `${kitRow.have.toLocaleString("en-IN")} of ${kitRow.need.toLocaleString("en-IN")} made`,
      href: "/admin/inventory?tab=inbound",
    });
  }
  if (stations.length === 0) {
    checks.push({ key: "desks", title: "Desks", text: "No desks set up", href: "/admin/inventory?tab=desks" });
  }
  type Staff = { email: string; role: string; desk: string | null };
  const staffRows = (staff.data ?? []) as Staff[];
  const noDeskVolunteer = stations.filter((s) => !staffRows.some((a) => a.role === "desk" && a.desk === s));
  const noPicker = !staffRows.some((a) => a.role === "picker");
  if (stations.length > 0 && (noDeskVolunteer.length > 0 || noPicker)) {
    const parts: string[] = [];
    if (noDeskVolunteer.length === 1) parts.push(`Desk ${noDeskVolunteer[0]} has no desk volunteer`);
    if (noDeskVolunteer.length > 1) parts.push(`Desks ${noDeskVolunteer.join(", ")} have no desk volunteer`);
    if (noPicker) parts.push("No picker");
    checks.push({ key: "volunteers", title: "Volunteers", text: parts.join(" · "), href: "/admin/assets?tab=volunteers" });
  }
  const low = stock.filter((b) => b.count < b.threshold);
  if (low.length > 0) {
    checks.push({
      key: "floor",
      title: "Floor stock",
      text: `${low.length} of ${stock.length} boxes low: ${low.map((b) => b.code).join(", ")}`,
      href: "/admin/kit/floor",
    });
  }
  if (remarks.open > 0) {
    checks.push({
      key: "remarks",
      title: "Desk remarks open",
      text: `${remarks.open} to resolve before the runner reaches a desk`,
      href: "/admin/expo?tab=support&view=remarks",
    });
  }
  if (special.length > 0) {
    checks.push({
      key: "special",
      title: "Special tasks open",
      text: `${special.length} ${special.length === 1 ? "order" : "orders"} waiting on their special task`,
      href: "/admin/expo?tab=support&view=special",
    });
  }

  // Desks.
  const onEmails = new Set(((battery.data ?? []) as { email: string }[]).map((b) => b.email.toLowerCase()));
  const desks: ExpoDeskRow[] = stations.map((station) => {
    const h = holes.find((x) => x.station === station);
    const handed = today.filter((o) => o.station === station);
    const bag = stock.find((b) => b.code === deskStack(station));
    return {
      station,
      volunteersOn: staffRows.filter((a) => a.role === "desk" && a.desk === station && onEmails.has(a.email.toLowerCase())).length,
      holesUsed: h ? h.total - h.free : 0,
      holesTotal: h?.total ?? 0,
      picking: open.filter((o) => o.station === station && o.status === "picking").length,
      ready: open.filter((o) => o.station === station && o.status === "ready").length,
      handedToday: handed.length,
      avgToHandoverMin: avg(handed.map((o) => minutesBetween(o.created_at, o.fulfilled_at!))),
      bagBox: bag ? { code: bag.code, count: bag.count, cap: bag.cap, low: bag.count < bag.threshold } : null,
    };
  });
  const holeTotals = [...new Set(holes.map((h) => h.total))];

  // By race category: categories with any expo runner, in sort order.
  const catRows = (cats.data ?? []) as { id: string; name: string }[];
  const categories = catRows
    .map((c) => {
      const mine = regs.filter((r) => r.ticket_category_id === c.id);
      return { name: c.name, runners: mine.length, collected: mine.filter((r) => collectedIds.has(r.id)).length };
    })
    .filter((c) => c.runners > 0);

  return {
    runners: regs.length,
    heroes: regs.filter((r) => r.bib_number === "SUPERHERO").length,
    collected,
    collectedLastHour,
    picking: open.filter((o) => o.status === "picking").length,
    ready: open.filter((o) => o.status === "ready").length,
    perHour,
    nowHour: hourNow >= FIRST_HOUR && hourNow <= LAST_HOUR ? hourNow : null,
    avgToHandoverMin: avg(today.map((o) => minutesBetween(o.created_at, o.fulfilled_at!))),
    checks,
    desks,
    holesPerDesk: holeTotals.length === 1 ? holeTotals[0] : null,
    categories,
  };
}

/* ------------------------------------------------------------------ orders */

export interface ExpoOrderRow {
  id: string;
  code: string;
  station: string;
  hole: string | null;
  status: ExpoOrderStatus;
  /** The runners' BIBs (a child's SUPERHERO left out), no names. */
  bibs: string[];
  runners: number;
  /** "3 BIB · T-shirt M ×2, L · 2 kits · 1 SUPERHERO" */
  kit: string;
  /** "13:37" (today) or "17 Dec 13:37" */
  madeAt: string;
  /** "6.5 min" | "3 min so far" | "—" */
  toHandover: string;
}

export type ExpoStatusFilter = "all" | ExpoOrderStatus;

export interface ExpoOrdersPage {
  rows: ExpoOrderRow[];
  total: number;
  page: number;
  pages: number;
  /** After the search and the desk (choice H). */
  counts: Record<ExpoStatusFilter, number>;
  desks: string[];
}

type LineRow = { order_id: string; registration_id: string; kind: string; size: string | null; status: string };
type RegRow = { id: string; bib_number: string | null; ticket_categories: { name: string } | null };

/** "3 BIB · T-shirt M ×2, L · 2 kits · 1 SUPERHERO". A cancelled order shows what it held (its lines are all cancelled). */
function kitOf(o: OrderRow, lines: LineRow[]): string {
  const live = lines.filter((l) => l.order_id === o.id && (o.status === "cancelled" || l.status !== "cancelled"));
  const parts: string[] = [];
  const bibs = live.filter((l) => l.kind === "bib").length;
  if (bibs > 0) parts.push(`${bibs} BIB`);
  const bySize = new Map<string, number>();
  for (const l of live) if (l.kind === "tshirt" && l.size) bySize.set(l.size, (bySize.get(l.size) ?? 0) + 1);
  const sizes = [...bySize.entries()]
    .sort((a, b) => SIZES.indexOf(a[0] as (typeof SIZES)[number]) - SIZES.indexOf(b[0] as (typeof SIZES)[number]))
    .map(([size, n]) => (n > 1 ? `${size} ×${n}` : size));
  if (sizes.length > 0) parts.push(`T-shirt ${sizes.join(", ")}`);
  const kits = sum(o.bags_by_runner);
  if (kits > 0) parts.push(`${kits} ${kits === 1 ? "kit" : "kits"}`);
  // A child's SUPERHERO BIB is an order line since 0065; orders before it kept them on heroes_by_runner.
  const heroes = live.filter((l) => l.kind === "superhero").length + sum(o.heroes_by_runner);
  if (heroes > 0) parts.push(`${heroes} SUPERHERO`);
  return parts.join(" · ") || "—";
}

function toHandover(o: OrderRow, now: Date): string {
  if (o.status === "fulfilled" && o.fulfilled_at) return minText(minutesBetween(o.created_at, o.fulfilled_at));
  if (isOpen(o)) return `${Math.max(0, Math.floor(minutesBetween(o.created_at, now.toISOString())))} min so far`;
  return "—";
}

/** BIBs in number order, other text after. */
function byBib(a: string | null, b: string | null): number {
  const na = Number(a);
  const nb = Number(b);
  const aNum = a !== null && Number.isFinite(na);
  const bNum = b !== null && Number.isFinite(nb);
  if (aNum && bNum) return na - nb;
  if (aNum !== bNum) return aNum ? -1 : 1;
  return (a ?? "￿").localeCompare(b ?? "￿");
}

/**
 * The page's rows: their lines and their runners' BIBs, read once for all of them. An order's runners are the keys of
 * bags_by_runner and heroes_by_runner plus its lines' runners: orders made before 0038 have only lines (seen 10 Dec).
 */
async function toRows(
  orders: OrderRow[],
  todayStart: string,
  now: Date
): Promise<{ rows: ExpoOrderRow[]; regs: Map<string, RegRow>; runnersOf: Map<string, string[]> }> {
  const supabase = createServiceClient();
  const orderIds = orders.map((o) => o.id);
  const lines = await inParts<LineRow>(orderIds, (part) =>
    supabase.from("kit_order_lines").select("order_id, registration_id, kind, size, status").in("order_id", part)
  );
  const runnersOf = new Map(
    orders.map((o) => [
      o.id,
      [...new Set([...runnerIds(o), ...lines.filter((l) => l.order_id === o.id && l.registration_id).map((l) => l.registration_id)])],
    ])
  );
  const ids = [...new Set([...runnersOf.values()].flat())];
  const regs = await inParts<RegRow>(ids, (part) =>
    supabase.from("registrations").select("id, bib_number, ticket_categories(name)").in("id", part)
  );
  const regById = new Map(regs.map((r) => [r.id, r]));
  const rows = orders.map((o) => {
    const runners = runnersOf.get(o.id) ?? [];
    const bibs = runners
      .map((id) => regById.get(id)?.bib_number ?? null)
      .filter((b): b is string => !!b && b !== "SUPERHERO")
      .sort(byBib);
    return {
      id: o.id,
      code: o.code,
      station: o.station,
      hole: o.kit_pigeonholes?.label ?? null,
      status: o.status,
      bibs,
      runners: runners.length,
      kit: kitOf(o, lines),
      madeAt: madeAt(o.created_at, todayStart),
      toHandover: toHandover(o, now),
    };
  });
  return { rows, regs: regById, runnersOf };
}

/** The search's order number: "O-0663", "o0663" or "663" → 663. */
function orderNumber(q: string): number | null {
  const m = /^(?:o-?)?(\d+)$/i.exec(q.trim());
  return m ? Number(m[1]) : null;
}

export async function loadExpoOrders(
  eventId: string,
  f: { status: ExpoStatusFilter; q: string; desk: string | null; page: number }
): Promise<ExpoOrdersPage> {
  const now = new Date();
  const [orders, stations] = await Promise.all([expoOrders(eventId), listStations(eventId)]);
  const desks = [...new Set([...stations, ...orders.map((o) => o.station)])].sort();

  let found = orders;
  const q = f.q.trim();
  if (q) {
    // The order code, or a runner by BIB or pass code (then the orders holding them).
    const n = orderNumber(q);
    const runnerIdsFound = new Set<string>();
    if (/^[A-Za-z0-9-]{1,40}$/.test(q)) {
      const { data, error } = await createServiceClient()
        .from("registrations")
        .select("id")
        .eq("event_id", eventId)
        .or(`bib_number.eq.${q},registration_code.ilike.${q}`)
        .limit(20);
      if (error) console.error("expo orders search failed", error);
      for (const r of (data ?? []) as { id: string }[]) runnerIdsFound.add(r.id);
    }
    // Orders made before 0038 hold their runners only in their lines.
    const orderIdsFound = new Set<string>();
    if (runnerIdsFound.size > 0) {
      const { data, error } = await createServiceClient()
        .from("kit_order_lines")
        .select("order_id")
        .in("registration_id", [...runnerIdsFound]);
      if (error) console.error("expo orders search failed", error);
      for (const l of (data ?? []) as { order_id: string }[]) orderIdsFound.add(l.order_id);
    }
    found = orders.filter(
      (o) =>
        o.code.toLowerCase() === q.toLowerCase() ||
        (n !== null && orderNumber(o.code) === n) ||
        orderIdsFound.has(o.id) ||
        runnerIds(o).some((id) => runnerIdsFound.has(id))
    );
  }
  if (f.desk) found = found.filter((o) => o.station === f.desk);

  const counts: Record<ExpoStatusFilter, number> = { all: found.length, picking: 0, ready: 0, fulfilled: 0, cancelled: 0 };
  for (const o of found) counts[o.status] += 1;

  const filtered = f.status === "all" ? found : found.filter((o) => o.status === f.status);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(f.page) || 1), pages);
  const slice = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const { rows } = await toRows(slice, todayIst(now), now);
  return { rows, total: filtered.length, page, pages, counts, desks };
}

/* ------------------------------------------------------------------ one order */

export interface ExpoOrderDetail extends ExpoOrderRow {
  /** By BIB, no names. */
  runnersList: { bib: string | null; category: string | null }[];
  /** Oldest first. */
  timeline: { at: string; text: string }[];
}

const TASK_WORD: Record<string, string> = {
  bib: "BIB",
  tshirt: "T-shirt",
  pack: "Pack",
  special: "Special",
  bag: "Bag",
  bottle: "Bottle",
  napkin: "Napkin",
  clip: "Bib clip",
  superhero: "SUPERHERO BIB",
};

export async function loadExpoOrder(eventId: string, id: string): Promise<ExpoOrderDetail | null> {
  const supabase = createServiceClient();
  const now = new Date();
  const { data, error } = await supabase
    .from("kit_orders")
    .select(ORDER_COLS)
    .eq("id", id)
    .eq("event_id", eventId)
    .eq("kind", "expo")
    .maybeSingle();
  if (error) console.error("expo order read failed", error);
  const o = data as unknown as OrderRow | null;
  if (!o) return null;

  const [{ rows, regs, runnersOf }, tasks, cancelLog] = await Promise.all([
    toRows([o], todayIst(now), now),
    supabase
      .from("kit_tasks")
      .select("kind, status, picker_id, accepted_at, done_at, taken_by, taken_at, kit_pickers(name, email)")
      .eq("order_id", o.id)
      .order("queued_at"),
    o.status === "cancelled"
      ? supabase
          .from("kit_log")
          .select("actor, detail, created_at")
          .eq("event_id", eventId)
          .eq("action", "exception")
          .like("detail", `cancel ${o.code} (%`)
          .order("id", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  for (const r of [tasks, cancelLog]) if (r.error) console.error("expo order read failed", r.error);

  const runnersList = (runnersOf.get(o.id) ?? [])
    .map((rid) => {
      const r = regs.get(rid);
      return { bib: r?.bib_number ?? null, category: r?.ticket_categories?.name ?? null };
    })
    .sort((a, b) => byBib(a.bib, b.bib));

  const timeline: { at: string; text: string }[] = [];
  timeline.push({
    at: o.created_at,
    text: `Made at desk ${o.station}${o.kit_pigeonholes ? ` · pigeonhole ${o.kit_pigeonholes.label}` : ""} · by ${who(o.created_by)}`,
  });
  type Task = {
    kind: string;
    status: string;
    accepted_at: string | null;
    done_at: string | null;
    taken_by: string | null;
    taken_at: string | null;
    kit_pickers: { name: string | null; email: string } | null;
  };
  for (const t of (tasks.data ?? []) as unknown as Task[]) {
    const word = TASK_WORD[t.kind] ?? t.kind;
    const acceptedAt = t.accepted_at ?? t.taken_at;
    const by = t.kit_pickers?.name?.trim() || who(t.kit_pickers?.email ?? t.taken_by);
    if (acceptedAt) timeline.push({ at: acceptedAt, text: `${word} task accepted by ${by}` });
    if (t.done_at) timeline.push({ at: t.done_at, text: `${word} task done` });
  }
  if (o.ready_at) timeline.push({ at: o.ready_at, text: "Ready" });
  if (o.status === "fulfilled" && o.fulfilled_at) {
    timeline.push({ at: o.fulfilled_at, text: `Handed over by ${who(o.fulfilled_by)}` });
  }
  if (o.status === "cancelled") {
    const log = cancelLog.data as { actor: string | null; detail: string; created_at: string } | null;
    const reason = o.note?.trim() || (log ? log.detail.slice(`cancel ${o.code} (`.length, -1) : "");
    if (log) timeline.push({ at: log.created_at, text: `Cancelled by ${who(log.actor)}${reason ? `: ${reason}` : ""}` });
  }
  timeline.sort((a, b) => a.at.localeCompare(b.at));

  return { ...rows[0], runnersList, timeline: timeline.map((e) => ({ at: hhmm(e.at), text: e.text })) };
}
