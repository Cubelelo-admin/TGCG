import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { volunteerUserId } from "@/lib/volunteer-account";
import type { FloorBoard, RefillSource } from "@/lib/expo";

/*
 * What the Expo floor board shows beyond loadFloorBoard (0053, choice Q): per desk, per picker, the floor stock's
 * refill boxes, the recent refills and the last hour. No runner names or mobiles: desk volunteers and pickers by
 * their user ID or picker name. Today = since midnight in India. The day's figures are read at most every 20 s per
 * server instance (the board polls every 3 s).
 */

export interface FloorDeskStats {
  station: string;
  /** Desk volunteers assigned there (user IDs). */
  people: string[];
  handedToday: number;
  /** Mean minutes from order to handover, today. */
  avgToHandoverMin: number | null;
  /** Runners this desk sent to the support desk today (sent-to-support). */
  supportToday: number;
}

export interface FloorPickerStats {
  id: string;
  doneToday: number;
  /** Mean seconds from accept to done, today's expo tasks. */
  avgPickS: number | null;
  declinedToday: number;
}

export interface FloorRefill {
  at: string;
  floor: string;
  box: string;
  qty: number;
  undone: boolean;
}

export interface FloorLastHour {
  handed: number;
  handedToday: number;
  toHandoverMin: number | null;
  toReadyMin: number | null;
  offerToAcceptS: number | null;
  /** Percent of the hour's accepted tasks that nobody declined first. null = none accepted. */
  acceptedFirstPct: number | null;
  declined: number;
  givenBack: number;
  overdue: number;
  overdueReleased: number;
  support: number;
  /** Of those sent to the support desk, how many have an order made since. */
  supportBack: number;
  refills: number;
  refillsUndone: number;
}

/** A volunteer phone's battery (0056), reported in the last 2 hours. No full email: the user ID or the name before @. */
export interface FloorBattery {
  who: string;
  role: string | null;
  desk: string | null;
  /** Their picker row, when they pick. */
  pickerId: string | null;
  device: "android" | "iphone" | "other";
  level: number | null;
  charging: boolean | null;
  reportedAt: string;
  /** Under 20%, not charging, reported in the last 10 minutes. */
  low: boolean;
  /** Under 10% as well: no new tasks. */
  blocked: boolean;
}

export interface FloorExtra {
  desks: FloorDeskStats[];
  batteries: FloorBattery[];
  pickers: FloorPickerStats[];
  /** For each floor count below its refill level: the stock box to take (kit_refill_sources' first), or null. */
  refillFrom: Record<string, RefillSource | null>;
  refills: FloorRefill[];
  lastHour: FloorLastHour;
}

/** Start of today in India, as ISO. */
export function todayIst(now = new Date()): string {
  const IST_MS = 330 * 60_000;
  const local = new Date(now.getTime() + IST_MS);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - IST_MS).toISOString();
}

type Supabase = ReturnType<typeof createServiceClient>;

/** Every row of a query, 1000 at a time (at most 10 000). */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < 10; i++) {
    const { data, error } = await page(i * 1000, i * 1000 + 999);
    if (error) {
      console.error("floor board load failed", error);
      break;
    }
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

type DayOrder = { station: string; created_at: string; ready_at: string | null; fulfilled_at: string | null };
type DayTask = {
  id: string;
  picker_id: string | null;
  status: string;
  offered_at: string | null;
  accepted_at: string | null;
  done_at: string | null;
  kit_orders: { kind: string } | null;
};
type DayAlert = { task_id: string; kind: string; picker_id: string | null; given_back: boolean; ended_how: string | null; raised_at: string };
type DayLog = { box_code: string | null; detail: string | null; created_at: string };

const dayCache = new Map<string, { at: number; orders: DayOrder[]; tasks: DayTask[]; alerts: DayAlert[]; support: DayLog[] }>();

async function loadDay(supabase: Supabase, eventId: string, since: string) {
  const hit = dayCache.get(eventId);
  if (hit && Date.now() - hit.at < 20_000) return hit;
  const [orders, tasks, alerts, support] = await Promise.all([
    all<DayOrder>((a, b) =>
      supabase
        .from("kit_orders")
        .select("station, created_at, ready_at, fulfilled_at")
        .eq("event_id", eventId)
        .eq("kind", "expo")
        .eq("status", "fulfilled")
        .gte("fulfilled_at", since)
        .order("fulfilled_at")
        .range(a, b)
    ),
    all<DayTask>((a, b) =>
      supabase
        .from("kit_tasks")
        .select("id, picker_id, status, offered_at, accepted_at, done_at, kit_orders!kit_tasks_order_id_fkey!inner(kind, event_id)")
        .eq("kit_orders.event_id", eventId)
        .gte("accepted_at", since)
        .order("accepted_at")
        .range(a, b)
    ),
    all<DayAlert>((a, b) =>
      supabase
        .from("kit_alerts")
        .select("task_id, kind, picker_id, given_back, ended_how, raised_at")
        .eq("event_id", eventId)
        .gte("raised_at", since)
        .order("raised_at")
        .range(a, b)
    ),
    all<DayLog>((a, b) =>
      supabase
        .from("kit_log")
        .select("box_code, detail, created_at")
        .eq("event_id", eventId)
        .eq("action", "sent-to-support")
        .gte("created_at", since)
        .order("created_at")
        .range(a, b)
    ),
  ]);
  const day = { at: Date.now(), orders, tasks, alerts, support };
  dayCache.set(eventId, day);
  return day;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const secs = (from: string | null, to: string | null) =>
  from && to ? Math.max(0, (Date.parse(to) - Date.parse(from)) / 1000) : null;
const round1 = (x: number | null) => (x === null ? null : Math.round(x * 10) / 10);

export async function loadFloorExtra(eventId: string, board: FloorBoard): Promise<FloorExtra> {
  const supabase = createServiceClient();
  const now = Date.now();
  const since = todayIst(new Date(now));
  const hourAgo = now - 3_600_000;
  const inHour = (iso: string | null) => !!iso && Date.parse(iso) >= hourAgo;

  const low = board.stock.filter((b) => b.count < b.threshold);
  const [day, people, refillRows, sources] = await Promise.all([
    loadDay(supabase, eventId, since),
    supabase.from("admin_allowlist").select("email, desk").eq("role", "desk"),
    supabase
      .from("kit_refills")
      .select("floor_code, qty, refilled_at, undone_at, kit_stock_boxes(code)")
      .eq("event_id", eventId)
      .gte("refilled_at", since)
      .order("refilled_at", { ascending: false })
      .limit(200),
    Promise.all(
      low.map(async (b) => {
        const { data, error } = await supabase.rpc("kit_refill_sources", { p_event_id: eventId, p_floor: b.code });
        if (error) console.error("kit_refill_sources failed", error);
        return [b.code, ((data ?? []) as RefillSource[])[0] ?? null] as const;
      })
    ),
  ]);
  if (people.error) console.error("floor board desk people failed", people.error);
  if (refillRows.error) console.error("floor board refills failed", refillRows.error);

  // Per desk.
  const stations = board.crates.map((c) => c.station);
  const who = new Map<string, string[]>();
  for (const p of (people.data ?? []) as { email: string; desk: string | null }[]) {
    if (!p.desk) continue;
    const k = p.desk.toUpperCase();
    // A PIN account by its user ID, a Google one by the name before the @ (no full email on the board).
    who.set(k, [...(who.get(k) ?? []), volunteerUserId(p.email) ?? p.email.split("@")[0]]);
  }
  const desks: FloorDeskStats[] = stations.map((station) => {
    const mine = day.orders.filter((o) => o.station === station);
    return {
      station,
      people: (who.get(station.toUpperCase()) ?? []).sort(),
      handedToday: mine.length,
      avgToHandoverMin: round1(mean(mine.map((o) => (secs(o.created_at, o.fulfilled_at) ?? 0) / 60))),
      supportToday: day.support.filter((l) => l.box_code === station).length,
    };
  });

  // Per picker.
  const expoDone = day.tasks.filter((t) => t.status === "done" && t.done_at);
  const pickers: FloorPickerStats[] = board.pickers.map((p) => {
    const done = expoDone.filter((t) => t.picker_id === p.id);
    const picks = done
      .filter((t) => t.kit_orders?.kind === "expo")
      .map((t) => secs(t.accepted_at, t.done_at))
      .filter((x): x is number => x !== null);
    return {
      id: p.id,
      doneToday: done.length,
      avgPickS: picks.length ? Math.round(mean(picks)!) : null,
      declinedToday: day.alerts.filter((a) => a.kind === "declined" && a.picker_id === p.id).length,
    };
  });

  // The last hour.
  const hourOrders = day.orders.filter((o) => inHour(o.fulfilled_at));
  const hourAccepted = day.tasks.filter((t) => inHour(t.accepted_at) && t.kit_orders?.kind === "expo");
  const declinedTasks = new Set(day.alerts.filter((a) => a.kind === "declined").map((a) => a.task_id));
  const hourAlerts = day.alerts.filter((a) => inHour(a.raised_at));
  const hourSupport = day.support.filter((l) => inHour(l.created_at));
  type RefillDb = { floor_code: string; qty: number; refilled_at: string; undone_at: string | null; kit_stock_boxes: { code: string } | null };
  const refills = ((refillRows.data ?? []) as unknown as RefillDb[]).map((r) => ({
    at: r.refilled_at,
    floor: r.floor_code,
    box: r.kit_stock_boxes?.code ?? "?",
    qty: r.qty,
    undone: r.undone_at !== null,
  }));
  const hourRefills = refills.filter((r) => inHour(r.at));

  // Sent to the support desk, then back through a desk: an expo order made for that runner since.
  let supportBack = 0;
  const codes = [...new Set(hourSupport.map((l) => l.detail).filter((d): d is string => !!d))];
  if (codes.length > 0) {
    const { data: regs } = await supabase.from("registrations").select("id, registration_code").in("registration_code", codes);
    const idByCode = new Map(((regs ?? []) as { id: string; registration_code: string }[]).map((r) => [r.registration_code, r.id]));
    const ids = [...idByCode.values()];
    if (ids.length > 0) {
      const { data: lines } = await supabase
        .from("kit_order_lines")
        .select("registration_id, kit_orders!kit_order_lines_order_id_fkey!inner(created_at, event_id)")
        .in("registration_id", ids)
        .eq("kit_orders.event_id", eventId);
      const made = new Map<string, number>();
      for (const l of (lines ?? []) as unknown as { registration_id: string; kit_orders: { created_at: string } }[]) {
        made.set(l.registration_id, Math.max(made.get(l.registration_id) ?? 0, Date.parse(l.kit_orders.created_at)));
      }
      for (const l of hourSupport) {
        const id = l.detail ? idByCode.get(l.detail) : undefined;
        if (id && (made.get(id) ?? 0) > Date.parse(l.created_at)) supportBack += 1;
      }
    }
  }

  const lastHour: FloorLastHour = {
    handed: hourOrders.length,
    handedToday: day.orders.length,
    toHandoverMin: round1(mean(hourOrders.map((o) => (secs(o.created_at, o.fulfilled_at) ?? 0) / 60))),
    toReadyMin: round1(
      mean(hourOrders.map((o) => secs(o.created_at, o.ready_at)).filter((x): x is number => x !== null).map((x) => x / 60))
    ),
    offerToAcceptS: (() => {
      const xs = hourAccepted.map((t) => secs(t.offered_at, t.accepted_at)).filter((x): x is number => x !== null);
      return xs.length ? Math.round(mean(xs)!) : null;
    })(),
    acceptedFirstPct: hourAccepted.length
      ? Math.round((100 * hourAccepted.filter((t) => !declinedTasks.has(t.id)).length) / hourAccepted.length)
      : null,
    declined: hourAlerts.filter((a) => a.kind === "declined").length,
    givenBack: hourAlerts.filter((a) => a.kind === "declined" && a.given_back).length,
    overdue: hourAlerts.filter((a) => a.kind === "overdue").length,
    overdueReleased: hourAlerts.filter((a) => a.kind === "overdue" && a.ended_how === "released").length,
    support: hourSupport.length,
    supportBack,
    refills: hourRefills.length,
    refillsUndone: hourRefills.filter((r) => r.undone).length,
  };

  const batteries = await loadBatteries(supabase, eventId, now);
  return { desks, pickers, batteries, refillFrom: Object.fromEntries(sources), refills: refills.slice(0, 8), lastHour };
}

/** Every phone that reported in the last 2 hours (0056). Before 0056 is applied the table is missing: none. */
async function loadBatteries(supabase: Supabase, eventId: string, now: number): Promise<FloorBattery[]> {
  const since = new Date(now - 2 * 3_600_000).toISOString();
  const [rows, pickers, roles] = await Promise.all([
    supabase
      .from("kit_battery")
      .select("email, device, level, charging, reported_at")
      .eq("event_id", eventId)
      .gte("reported_at", since)
      .limit(500),
    supabase.from("kit_pickers").select("id, email").eq("event_id", eventId),
    supabase.from("admin_allowlist").select("email, role, desk"),
  ]);
  if (rows.error) {
    if (rows.error.code !== "42P01" && rows.error.code !== "PGRST205") console.error("floor board batteries failed", rows.error);
    return [];
  }
  const pickerId = new Map(((pickers.data ?? []) as { id: string; email: string }[]).map((p) => [p.email.toLowerCase(), p.id]));
  const role = new Map(
    ((roles.data ?? []) as { email: string; role: string | null; desk: string | null }[]).map((r) => [r.email.toLowerCase(), r])
  );
  const fresh = now - 10 * 60_000;
  type Row = { email: string; device: FloorBattery["device"]; level: number | null; charging: boolean | null; reported_at: string };
  return ((rows.data ?? []) as Row[])
    .map((r) => {
      const email = r.email.toLowerCase();
      const low = r.level !== null && r.level < 20 && !r.charging && Date.parse(r.reported_at) > fresh;
      return {
        who: volunteerUserId(email) ?? email.split("@")[0],
        role: role.get(email)?.role ?? null,
        desk: role.get(email)?.desk ?? null,
        pickerId: pickerId.get(email) ?? null,
        device: r.device,
        level: r.level,
        charging: r.charging,
        reportedAt: r.reported_at,
        low,
        blocked: low && r.level !== null && r.level < 10,
      };
    })
    .sort((a, b) => (a.level ?? 101) - (b.level ?? 101) || a.who.localeCompare(b.who));
}
