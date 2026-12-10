import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { loadDeskRunners, searchDeskRunners, type DeskRunner } from "@/lib/kit";
import { defaultItems, savedKitItems } from "@/lib/expo";
import {
  maskPhone,
  type RemarkList,
  type RemarkState,
  type SupportOrder,
  type SupportRunner,
  type SupportStock,
} from "@/lib/support-shared";

/*
 * Read side of the support desk (0051, docs/expo-for-18-dec-plan.md choices I, K, M, P). Admins and super users. A
 * super user (isAdmin false) sees mobiles as the last 4 digits. Writes go through the 0051 functions.
 */

type ExtraRow = {
  id: string;
  bib_number: string | null;
  tshirt_size: string | null;
  kit_bib: boolean;
  kit_tshirt: boolean;
  kit_bag: boolean;
  kit_channel: string | null;
  kit_items: unknown;
  desk_remark: string | null;
  desk_remark_set_by: string | null;
  desk_remark_set_at: string | null;
  desk_remark_done_by: string | null;
  desk_remark_done_at: string | null;
  desk_remark_done_note: string | null;
  special_remark: string | null;
  special_remark_done_at: string | null;
};

const hasText = (s: string | null | undefined) => Boolean(s && s.trim());

/** The desk runners plus the remark, the kit and an open order: one query each for all of them. */
async function toSupportRunners(eventId: string, runners: DeskRunner[], isAdmin: boolean): Promise<SupportRunner[]> {
  if (runners.length === 0) return [];
  const supabase = createServiceClient();
  const ids = runners.map((r) => r.registrationId);
  const [extra, orders, corp] = await Promise.all([
    supabase
      .from("registrations")
      .select(
        "id, bib_number, tshirt_size, kit_bib, kit_tshirt, kit_bag, kit_channel, kit_items, desk_remark, desk_remark_set_by, desk_remark_set_at, desk_remark_done_by, desk_remark_done_at, desk_remark_done_note, special_remark, special_remark_done_at"
      )
      .in("id", ids),
    // Open expo orders: every runner of one is a key of bags_by_runner (0049).
    supabase
      .from("kit_orders")
      .select("id, code, status, station, bags_by_runner")
      .eq("event_id", eventId)
      .eq("kind", "expo")
      .in("status", ["picking", "ready"])
      .limit(1000),
    supabase
      .from("kit_order_runners")
      .select("registration_id, kit_orders!inner(id, code, status, station)")
      .in("registration_id", ids)
      .in("kit_orders.status", ["picking", "ready"]),
  ]);
  for (const r of [extra, orders, corp]) if (r.error) console.error("support runners failed", r.error);
  const byId = new Map(((extra.data ?? []) as ExtraRow[]).map((r) => [r.id, r]));
  type OrderRow = SupportOrder & { bags_by_runner: Record<string, number> | null };
  const openOrders = (orders.data ?? []) as OrderRow[];
  const corpOrder = new Map(
    ((corp.data ?? []) as unknown as { registration_id: string; kit_orders: SupportOrder }[]).map((r) => [r.registration_id, r.kit_orders])
  );

  return runners.map((r) => {
    const x = byId.get(r.registrationId);
    const order = openOrders.find((o) => o.bags_by_runner && r.registrationId in o.bags_by_runner) ?? null;
    return {
      ...r,
      phone: isAdmin ? r.phone : maskPhone(r.phone),
      deskRemark:
        x && hasText(x.desk_remark)
          ? {
              text: x.desk_remark!.trim(),
              setBy: x.desk_remark_set_by,
              setAt: x.desk_remark_set_at,
              open: !x.desk_remark_done_at,
              doneBy: x.desk_remark_done_by,
              doneAt: x.desk_remark_done_at,
              note: x.desk_remark_done_note,
            }
          : null,
      specialRemark: x && hasText(x.special_remark) ? { text: x.special_remark!.trim(), done: !!x.special_remark_done_at } : null,
      kit: x ? defaultItems(x) : { bib: 0, tshirt: {}, bags: 0, superhero: 0 },
      savedKit: x?.kit_channel === "expo" && savedKitItems(x.kit_items) !== null,
      openOrder: order
        ? { id: order.id, code: order.code, status: order.status, station: order.station }
        : (corpOrder.get(r.registrationId) ?? null),
      usualBib: x && x.kit_bib && x.bib_number && x.bib_number !== "SUPERHERO" ? 1 : 0,
    };
  });
}

/** The support desk's search: any runner of the event, paid or not, by name, mobile, BIB, pass code (as Registrations). */
export async function searchSupport(eventId: string, term: string, isAdmin: boolean): Promise<SupportRunner[]> {
  return toSupportRunners(eventId, await searchDeskRunners(eventId, term), isAdmin);
}

/** One runner's card, for a row of the remarks list. */
export async function loadSupportRunner(eventId: string, id: string, isAdmin: boolean): Promise<SupportRunner | null> {
  return (await toSupportRunners(eventId, await loadDeskRunners(eventId, [id]), isAdmin))[0] ?? null;
}

/** The remarks list (kit_support_remarks): open, closed or all. */
export async function loadSupportRemarks(eventId: string, state: RemarkState): Promise<RemarkList> {
  const { data, error } = await createServiceClient().rpc("kit_support_remarks", { p_event_id: eventId, p_state: state });
  if (error) {
    console.error("kit_support_remarks failed", error);
    return { open: 0, closed: 0, rows: [] };
  }
  const list = data as RemarkList;
  return { ...list, rows: list.rows.map((r) => ({ ...r, kit: savedKitItems(r.kit) ?? r.kit })) };
}

/** The kit editor's free counts (kit_support_stock). */
export async function loadSupportStock(eventId: string): Promise<SupportStock | null> {
  const { data, error } = await createServiceClient().rpc("kit_support_stock", { p_event_id: eventId });
  if (error) {
    console.error("kit_support_stock failed", error);
    return null;
  }
  return data as SupportStock;
}
