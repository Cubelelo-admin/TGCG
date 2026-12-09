import "server-only";
import { createServiceClient } from "@/lib/supabase/server";

/*
 * The TV by the expo desks (0053, choice P). BIB numbers and desks only: no names, mobiles, codes or
 * order numbers. Expo orders only (corporate boxes never pass the desks). A child runner's SUPERHERO
 * BIB has no number, so it shows nothing.
 */

export interface TvBoard {
  /** Server time (ISO), for "now". */
  now: string;
  /** Mean seconds from order created to handed over, for today's expo orders (IST). null = none yet. */
  avgTodayS: number | null;
  /** BIBs of orders still being picked, oldest order first. */
  picking: string[];
  /** BIBs of ready orders with their desk, longest ready first. */
  ready: { bib: string; desk: string }[];
  /** BIBs handed over in the last 10 minutes, newest first, with seconds from order to handover. */
  done: { bib: string; tookS: number }[];
}

export const EMPTY_TV_BOARD: TvBoard = { now: new Date(0).toISOString(), avgTodayS: null, picking: [], ready: [], done: [] };

type Line = { registration_id: string; status: string; registrations: { bib_number: string | null } | null };
type OrderRow = {
  id: string;
  station: string;
  status: "picking" | "ready" | "fulfilled";
  created_at: string;
  ready_at: string | null;
  fulfilled_at: string | null;
  bags_by_runner: Record<string, number> | null;
  heroes_by_runner: Record<string, number> | null;
  kit_order_lines: Line[];
};
const COLS =
  "id, station, status, created_at, ready_at, fulfilled_at, bags_by_runner, heroes_by_runner, kit_order_lines!kit_order_lines_order_id_fkey(registration_id, status, registrations(bib_number))";

/** A real BIB number: not empty, not a child's SUPERHERO BIB. */
const shown = (bib: string | null | undefined): bib is string => !!bib && bib.trim() !== "" && bib !== "SUPERHERO";

/** Start of today in India (the event's time zone), as ISO. */
function todayIst(now: Date): string {
  const IST_MS = 330 * 60_000;
  const local = new Date(now.getTime() + IST_MS);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - IST_MS).toISOString();
}

// Today's average needs every order handed over today; read at most once a minute per server instance.
let avgCache: { eventId: string; at: number; value: number | null } | null = null;

async function averageToday(eventId: string, now: Date): Promise<number | null> {
  if (avgCache && avgCache.eventId === eventId && now.getTime() - avgCache.at < 60_000) return avgCache.value;
  const supabase = createServiceClient();
  const since = todayIst(now);
  let total = 0;
  let count = 0;
  for (let page = 0; page < 10; page++) {
    const { data, error } = await supabase
      .from("kit_orders")
      .select("created_at, fulfilled_at")
      .eq("event_id", eventId)
      .eq("kind", "expo")
      .eq("status", "fulfilled")
      .gte("fulfilled_at", since)
      .order("fulfilled_at", { ascending: true })
      .range(page * 1000, page * 1000 + 999);
    if (error) {
      console.error("tv averageToday failed", error);
      return avgCache?.eventId === eventId ? avgCache.value : null;
    }
    const rows = (data ?? []) as { created_at: string; fulfilled_at: string | null }[];
    for (const r of rows) {
      if (!r.fulfilled_at) continue;
      const s = (Date.parse(r.fulfilled_at) - Date.parse(r.created_at)) / 1000;
      if (s >= 0) {
        total += s;
        count += 1;
      }
    }
    if (rows.length < 1000) break;
  }
  const value = count > 0 ? Math.round(total / count) : null;
  avgCache = { eventId, at: now.getTime(), value };
  return value;
}

export async function loadTvBoard(eventId: string): Promise<TvBoard> {
  const supabase = createServiceClient();
  const now = new Date();
  const tenMinAgo = new Date(now.getTime() - 10 * 60_000).toISOString();

  const [open, done, avgTodayS] = await Promise.all([
    supabase
      .from("kit_orders")
      .select(COLS)
      .eq("event_id", eventId)
      .eq("kind", "expo")
      .in("status", ["picking", "ready"])
      .order("created_at", { ascending: true })
      .limit(400),
    supabase
      .from("kit_orders")
      .select(COLS)
      .eq("event_id", eventId)
      .eq("kind", "expo")
      .eq("status", "fulfilled")
      .gte("fulfilled_at", tenMinAgo)
      .order("fulfilled_at", { ascending: false })
      .limit(100),
    averageToday(eventId, now),
  ]);
  if (open.error) console.error("loadTvBoard open failed", open.error);
  if (done.error) console.error("loadTvBoard done failed", done.error);
  const openRows = (open.data ?? []) as unknown as OrderRow[];
  const doneRows = (done.data ?? []) as unknown as OrderRow[];

  // Runners with no line (a kit bag only, 0038; a child runner, 0049) are only keys of the order's maps.
  const missing = new Set<string>();
  for (const o of [...openRows, ...doneRows]) {
    const withLines = new Set(o.kit_order_lines.filter((l) => l.status !== "cancelled").map((l) => l.registration_id));
    for (const id of [...Object.keys(o.bags_by_runner ?? {}), ...Object.keys(o.heroes_by_runner ?? {})]) {
      if (!withLines.has(id)) missing.add(id);
    }
  }
  const extra = new Map<string, string | null>();
  if (missing.size > 0) {
    const { data, error } = await supabase.from("registrations").select("id, bib_number").in("id", [...missing]);
    if (error) console.error("loadTvBoard runners failed", error);
    for (const r of (data ?? []) as { id: string; bib_number: string | null }[]) extra.set(r.id, r.bib_number);
  }

  /** The order's BIB numbers, one per runner, in line order. */
  const bibs = (o: OrderRow): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (id: string, bib: string | null | undefined) => {
      if (seen.has(id)) return;
      seen.add(id);
      if (shown(bib)) out.push(bib.trim());
    };
    for (const l of o.kit_order_lines) if (l.status !== "cancelled") add(l.registration_id, l.registrations?.bib_number);
    for (const id of [...Object.keys(o.bags_by_runner ?? {}), ...Object.keys(o.heroes_by_runner ?? {})]) add(id, extra.get(id));
    return out;
  };

  const picking = openRows.filter((o) => o.status === "picking").flatMap(bibs);
  const ready = openRows
    .filter((o) => o.status === "ready")
    .sort((a, b) => Date.parse(a.ready_at ?? a.created_at) - Date.parse(b.ready_at ?? b.created_at))
    .flatMap((o) => bibs(o).map((bib) => ({ bib, desk: o.station })));
  const doneList = doneRows.flatMap((o) => {
    const tookS = o.fulfilled_at ? Math.max(0, Math.round((Date.parse(o.fulfilled_at) - Date.parse(o.created_at)) / 1000)) : 0;
    return bibs(o).map((bib) => ({ bib, tookS }));
  });

  return { now: now.toISOString(), avgTodayS, picking, ready, done: doneList };
}
