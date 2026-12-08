import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { buildRegistrationSearchFilter } from "@/lib/registration-search";
import { corporateStatusFor } from "@/lib/corporate-handover";
import type { CorpRunnerStatus } from "@/lib/corporate-shared";

/**
 * Flow B kit distribution (supabase/migrations/0025_kit_flow_b.sql). Corporate kits go through orders now: packing
 * in lib/corporate.ts (0047), the handover in lib/corporate-handover.ts (0048). The old group-box reads are gone.
 */

export type KitBoxStatus = "open" | "closed" | "ready" | "staged" | "handed_over" | "collected";
export type KitChannel = "expo" | "corporate";

/** Private bucket for the handover photo of the receiver with the boxes (0042). */
export const HANDOVER_PHOTO_BUCKET = "kit-handovers";

export interface KitRunnerLookup {
  registrationId: string;
  name: string;
  registrationCode: string | null;
  bib: string | null;
  category: string | null;
  tshirt: string | null;
  idLast4: string | null;
  channel: KitChannel;
  kitGroup: string | null;
  bagCode: string | null;
  bagStatus: KitBoxStatus | null;
  shelfAddress: string | null;
  /** 0048 (choice R): where a corporate runner's kit is; null for expo runners. */
  corporate: CorpRunnerStatus | null;
}

/** Runner by pass (registration code) or BIB number, within an event. */
export async function lookupRunner(eventId: string, scan: string): Promise<KitRunnerLookup | null> {
  const supabase = createServiceClient();
  const term = scan.trim();
  if (!term) return null;

  const cols =
    "id, full_name, registration_code, bib_number, tshirt_size, aadhar_number, kit_channel, kit_group, ticket_categories(name), kit_boxes(code, status, shelf_address, kind)";
  const byCode = await supabase
    .from("registrations")
    .select(cols)
    .eq("event_id", eventId)
    .eq("payment_status", "paid")
    .ilike("registration_code", term)
    .maybeSingle();
  const row =
    byCode.data ??
    (
      await supabase
        .from("registrations")
        .select(cols)
        .eq("event_id", eventId)
        .eq("payment_status", "paid")
        .eq("bib_number", term)
        .neq("bib_number", "SUPERHERO")
        .maybeSingle()
    ).data;
  if (!row) return null;

  const boxes = (row.kit_boxes ?? []) as unknown as { code: string; status: KitBoxStatus; shelf_address: string | null; kind: string }[];
  const bag = boxes.find((b) => b.kind === "expo_bag") ?? null;
  const cat = row.ticket_categories as unknown as { name: string } | null;
  const aadhar = (row.aadhar_number as string | null)?.replace(/\D/g, "") ?? "";
  const corporate = (await corporateStatusFor([row.id as string])).get(row.id as string) ?? null;

  return {
    registrationId: row.id,
    name: row.full_name,
    registrationCode: row.registration_code,
    bib: row.bib_number,
    category: cat?.name ?? null,
    tshirt: row.tshirt_size,
    idLast4: aadhar.length >= 4 ? aadhar.slice(-4) : null,
    channel: row.kit_channel,
    kitGroup: row.kit_group,
    bagCode: bag?.code ?? null,
    bagStatus: bag?.status ?? null,
    shelfAddress: bag?.shelf_address ?? null,
    corporate,
  };
}

export interface DeskRunner extends KitRunnerLookup {
  paymentStatus: string;
  phone: string | null;
  boxScanned: number | null;
  boxTotal: number | null;
  /** 0049 (choice N): a child runner (the SUPERHERO category, or BIB SUPERHERO). Their kit is one SUPERHERO BIB. */
  child: boolean;
  /** The BIB tick (0038): for a child, whether they get a SUPERHERO BIB. */
  kitBib: boolean;
  /** An expo runner whose kit order was handed over (kit_reg_collected). Corporate runners use `corporate.collected`. */
  collected: boolean;
}

/**
 * Exceptions desk search: any runner of the event, paid or not, found the same
 * way as the registrations page (name, phone, BIB, pass code, POC ... any field).
 */
export async function searchDeskRunners(eventId: string, term: string): Promise<DeskRunner[]> {
  const supabase = createServiceClient();
  const filter = await buildRegistrationSearchFilter(supabase, eventId, term, "all");
  if (!filter) return [];

  const { data, error } = await supabase
    .from("registrations")
    .select(DESK_RUNNER_COLS)
    .eq("event_id", eventId)
    .or(filter)
    .order("full_name")
    .limit(10);
  if (error) {
    console.error("desk search failed", error);
    return [];
  }
  return toDeskRunners((data ?? []) as unknown[]);
}

/** The same cards for runners of the event by id (the support desk's remarks list, 0051). At most 10. */
export async function loadDeskRunners(eventId: string, ids: string[]): Promise<DeskRunner[]> {
  if (ids.length === 0) return [];
  const { data, error } = await createServiceClient()
    .from("registrations")
    .select(DESK_RUNNER_COLS)
    .eq("event_id", eventId)
    .in("id", ids.slice(0, 10))
    .order("full_name");
  if (error) {
    console.error("desk runners failed", error);
    return [];
  }
  return toDeskRunners((data ?? []) as unknown[]);
}

const DESK_RUNNER_COLS =
  "id, full_name, phone, payment_status, registration_code, bib_number, tshirt_size, aadhar_number, kit_channel, kit_group, kit_bib, ticket_categories(name, bib_fixed_label), kit_boxes(code, status, shelf_address, kind, kit_items(scanned_at))";

type DeskRow = {
  id: string;
  full_name: string;
  phone: string | null;
  payment_status: string;
  registration_code: string | null;
  bib_number: string | null;
  tshirt_size: string | null;
  aadhar_number: string | null;
  kit_channel: KitChannel;
  kit_group: string | null;
  kit_bib: boolean | null;
  ticket_categories: unknown;
  kit_boxes: unknown;
};

async function toDeskRunners(data: unknown[]): Promise<DeskRunner[]> {
  const rows = data as DeskRow[];
  const supabase = createServiceClient();
  // Expo runners handed over at a desk (0037+ orders) have no collected bag box: ask kit_reg_collected,
  // as corporateStatusFor does for corporate runners. At most 10 rows (the limit above).
  const [corporate, expoCollected] = await Promise.all([
    corporateStatusFor(rows.map((r) => r.id as string)),
    Promise.all(
      rows
        .filter((r) => r.kit_channel !== "corporate" && r.payment_status === "paid")
        .map(async (r) => {
          const { data: done, error: rpcError } = await supabase.rpc("kit_reg_collected", { p_reg: r.id });
          if (rpcError) console.error("desk search: kit_reg_collected failed", r.id, rpcError);
          return [r.id as string, done === true] as const;
        })
    ).then((pairs) => new Map(pairs)),
  ]);

  return rows.map((row) => {
    const boxes = (row.kit_boxes ?? []) as unknown as {
      code: string;
      status: KitBoxStatus;
      shelf_address: string | null;
      kind: string;
      kit_items: { scanned_at: string | null }[];
    }[];
    const bag = boxes.find((b) => b.kind === "expo_bag") ?? null;
    const cat = row.ticket_categories as unknown as { name: string; bib_fixed_label: string | null } | null;
    const aadhar = (row.aadhar_number as string | null)?.replace(/\D/g, "") ?? "";
    // An Other child with BIB unticked has no BIB number, so the category's label decides too.
    const child = row.bib_number === "SUPERHERO" || cat?.bib_fixed_label === "SUPERHERO";
    return {
      registrationId: row.id,
      name: row.full_name,
      registrationCode: row.registration_code,
      bib: row.bib_number,
      category: cat?.name ?? null,
      tshirt: row.tshirt_size,
      idLast4: aadhar.length >= 4 ? aadhar.slice(-4) : null,
      channel: row.kit_channel,
      kitGroup: row.kit_group,
      bagCode: bag?.code ?? null,
      bagStatus: bag?.status ?? null,
      shelfAddress: bag?.shelf_address ?? null,
      corporate: corporate.get(row.id as string) ?? null,
      paymentStatus: row.payment_status,
      phone: row.phone,
      boxScanned: bag ? bag.kit_items.filter((i) => i.scanned_at).length : null,
      boxTotal: bag ? bag.kit_items.length : null,
      child,
      kitBib: row.kit_bib !== false,
      collected: expoCollected.get(row.id as string) ?? false,
    };
  });
}

export interface KitLogEntry {
  id: number;
  action: string;
  ok: boolean;
  detail: string | null;
  actor: string | null;
  createdAt: string;
}

/** Latest desk exceptions + rejected scans, newest first. */
export async function getRecentExceptions(eventId: string): Promise<KitLogEntry[]> {
  const supabase = createServiceClient();
  const { data } = await supabase
    .from("kit_log")
    .select("id, action, ok, detail, actor, created_at")
    .eq("event_id", eventId)
    .or("action.eq.exception,ok.eq.false")
    .order("id", { ascending: false })
    .limit(20);
  return (data ?? []).map((r) => ({
    id: r.id,
    action: r.action,
    ok: r.ok,
    detail: r.detail,
    actor: r.actor,
    createdAt: r.created_at,
  }));
}

export async function getKitOverview(eventId: string) {
  const supabase = createServiceClient();
  const [status, pocs, channels] = await Promise.all([
    supabase.rpc("kit_status_counts", { p_event_id: eventId }),
    supabase.rpc("kit_poc_summary", { p_event_id: eventId }),
    supabase.rpc("kit_channel_counts", { p_event_id: eventId }),
  ]);
  for (const r of [status, pocs, channels]) if (r.error) console.error("kit overview rpc failed", r.error);

  return {
    status: (status.data ?? []) as { kind: string; status: string; box_count: number }[],
    pocs: (pocs.data ?? []) as { poc_name: string; paid_count: number; corporate_count: number; boxed_count: number }[],
    channels: (channels.data ?? []) as { kit_channel: KitChannel; paid_count: number; boxed_count: number }[],
  };
}

/** Size bins printed for the pick floor. */
export const KIT_BIN_CODES = ["TS-XS", "TS-S", "TS-M", "TS-L", "TS-XL", "TS-XXL", "TS-XXXL", "PACK"] as const;
