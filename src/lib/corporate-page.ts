import "server-only";
import { summaryUrl } from "@/lib/handover-summary-link";
import { createServiceClient } from "@/lib/supabase/server";
import { allRows, quiet } from "@/lib/inventory";
import { loadCorpOrders, loadCorpShorts } from "@/lib/corporate";
import { boxLines, loadHandoverOrders } from "@/lib/corporate-handover";
import { corpWhatsAppText } from "@/lib/corp-collected";
import { volunteerUserId } from "@/lib/volunteer-account";
import {
  CORP_ITEM_ORDER,
  CORP_ITEM_LABEL,
  boxLineText,
  fmt,
  type CorpItem,
  type CorpOrder,
  type CorpPreview,
  type CorpShort,
} from "@/lib/corporate-shared";

/*
 * The Corporate page's loaders (docs/corporate-page-design.md, section 5; docs/corporate-page-plan.md). Reads only:
 * every write goes through the existing kit, corporate and expo API actions. No runner names or mobiles: companies,
 * order and box codes, items, sizes, counts, BIB runs, zones; receivers (company reps) by name and last 4 digits.
 */

const IST_TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
const IST_DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
/** "13:40", the time a tab was read (choice K). */
export const updatedNow = () => IST_TIME.format(new Date());
/** "17 Dec 18:20" (India). */
const at = (iso: string) => `${IST_DAY.format(new Date(iso))} ${IST_TIME.format(new Date(iso))}`;

const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
const last4 = (mobile: string | null) => (mobile ?? "").replace(/\D/g, "").slice(-4);

type PocRow = { poc_name: string; paid_count: number; corporate_count: number; boxed_count: number };
type ReceiverRow = { id: string; kit_group: string; name: string; mobile: string };
type Group = { name: string; paid: number; corporate: number };

/** Choice A: a company's order is its newest corporate order that is not cancelled. */
function liveOrderOf(orders: CorpOrder[]): Map<string, CorpOrder> {
  const out = new Map<string, CorpOrder>();
  for (const o of orders) if (o.status !== "cancelled") out.set(o.company, o); // loadCorpOrders is oldest first
  return out;
}

/** Choice C: Σ packed ÷ Σ due over the lines, rounded down, at most 100. */
export function packedPct(o: Pick<CorpOrder, "lines">): number {
  const due = o.lines.reduce((s, l) => s + l.due, 0);
  const packed = o.lines.reduce((s, l) => s + Math.min(l.packed, l.due), 0);
  return due > 0 ? Math.min(100, Math.floor((packed / due) * 100)) : 0;
}

/** Choice B: lower = less ready. blocked only where the previews are loaded (Overview). */
function readiness(corporate: boolean, order: CorpOrder | undefined, blocked: boolean): number {
  if (!corporate) return 6;
  if (!order) return blocked ? 0 : 1;
  if (order.status === "picking") return 2 + packedPct(order) / 100;
  return order.status === "ready" ? 4 : 5;
}

/** Everything Overview and Companies share: groups, channel counts, every corporate order, receivers. */
async function loadBase(eventId: string) {
  const supabase = createServiceClient();
  const [pocs, channels, orders, receivers] = await Promise.all([
    supabase.rpc("kit_poc_summary", { p_event_id: eventId }),
    supabase.rpc("kit_channel_counts", { p_event_id: eventId }),
    loadCorpOrders(eventId),
    allRows<ReceiverRow>("corporate page receivers", (from, to) =>
      supabase.from("kit_group_receivers").select("id, kit_group, name, mobile").eq("event_id", eventId).order("created_at").range(from, to)
    ),
  ]);
  quiet(pocs.error, "kit_poc_summary");
  quiet(channels.error, "kit_channel_counts");
  const groups: Group[] = ((pocs.data ?? []) as PocRow[]).map((p) => ({
    name: p.poc_name,
    paid: Number(p.paid_count),
    corporate: Number(p.corporate_count),
  }));
  const corporatePaid = Number(
    ((channels.data ?? []) as { kit_channel: string; paid_count: number }[]).find((c) => c.kit_channel === "corporate")?.paid_count ?? 0
  );
  const receiversOf = new Map<string, ReceiverRow[]>();
  for (const r of receivers) receiversOf.set(r.kit_group, [...(receiversOf.get(r.kit_group) ?? []), r]);
  return { groups, corporatePaid, orders, live: liveOrderOf(orders), receiversOf };
}

/* ------------------------------------------------------------------ header */

/** The tab badges: groups, orders, handover parts (0048 and later). Counts only. */
export async function loadCorporateHeader(eventId: string): Promise<{ companies: number; orders: number; parts: number }> {
  const supabase = createServiceClient();
  const [pocs, orders, parts] = await Promise.all([
    supabase.rpc("kit_poc_summary", { p_event_id: eventId }),
    supabase.from("kit_orders").select("id", { count: "exact", head: true }).eq("event_id", eventId).eq("kind", "corporate"),
    supabase.from("kit_handovers").select("id", { count: "exact", head: true }).eq("event_id", eventId).not("order_id", "is", null),
  ]);
  quiet(pocs.error, "header kit_poc_summary");
  quiet(orders.error, "header orders");
  quiet(parts.error, "header parts");
  return { companies: ((pocs.data ?? []) as unknown[]).length, orders: orders.count ?? 0, parts: parts.count ?? 0 };
}

/* ------------------------------------------------------------------ Overview */

export type OpenShort = { company: string; what: string };

/** "Pinecrest Steel" / "5 × T-shirt M" for every open short, oldest order first. */
export function openShortsOf(orders: CorpOrder[]): OpenShort[] {
  return orders.flatMap((o) =>
    o.shorts
      .filter((s) => s.status === "open")
      .map((s) => ({ company: o.company, what: `${fmt(s.qty)} × ${CORP_ITEM_LABEL[s.item]}${s.size ? ` ${s.size}` : ""}` }))
  );
}

export interface OverviewCheck {
  key: string;
  title: string;
  text: string;
  href: string;
  go: string;
}
export interface OverviewCompany {
  name: string;
  runners: number;
  order: { code: string; status: CorpOrder["status"]; zones: string[]; packFirst: number | null } | null;
  /** null = no order; else 0–100. */
  packed: number | null;
  /** "3 runners have no T-shirt size" for a company with no order that can't have one yet. */
  blocked: string | null;
  boxes: { handedOver: number; total: number } | null;
  late: number | null;
  receivers: number;
}
export interface CorpOverview {
  runners: number;
  companies: number;
  heroes: number;
  withOrder: number;
  ready: number;
  packing: number;
  packedPct: number;
  handedCompanies: number;
  boxesHanded: number;
  boxesTotal: number;
  runnersCollected: number;
  items: { item: CorpItem; due: number; packed: number; dropped: number }[];
  checks: OverviewCheck[];
  byCompany: OverviewCompany[];
  shorts: OpenShort[];
  updatedAt: string;
}

/** Why Create order is off (the old Kit page's blockedReason, without "fix them first"). null = it can be made. */
export function blockedText(p: CorpPreview): string | null {
  if (!p.ok || p.canCreate) return null;
  if (p.noBib) return `${plural(p.noBib, "runner")} ${p.noBib === 1 ? "has" : "have"} no BIB number`;
  if (p.noSize) return `${plural(p.noSize, "runner")} ${p.noSize === 1 ? "has" : "have"} no T-shirt size`;
  return null;
}

/** "Orchid Pharma, Riverline Cement and 2 more". */
const names = (list: string[], shown = 2) =>
  list.length <= shown ? list.join(", ") : `${list.slice(0, shown).join(", ")} and ${list.length - shown} more`;

/** Overview (spec 4.1). One preview per corporate company with no order (choice B; about 20 at most), run together. */
export async function loadCorpOverview(eventId: string): Promise<CorpOverview> {
  const supabase = createServiceClient();
  const base = await loadBase(eventId);
  const corporate = base.groups.filter((g) => g.corporate > 0);
  const noOrder = corporate.filter((g) => !base.live.has(g.name));

  const [heroes, previews] = await Promise.all([
    supabase
      .from("registrations")
      .select("id", { count: "exact", head: true })
      .eq("event_id", eventId)
      .eq("payment_status", "paid")
      .eq("kit_channel", "corporate")
      .eq("bib_number", "SUPERHERO"),
    Promise.all(
      noOrder.map(async (g) => {
        const { data, error } = await supabase.rpc("kit_corp_order_preview", { p_event_id: eventId, p_group: g.name });
        quiet(error, "overview preview");
        return [g.name, (data ?? { ok: false }) as CorpPreview] as const;
      })
    ),
  ]);
  quiet(heroes.error, "overview heroes");
  const blockedOf = new Map(previews.map(([name, p]) => [name, blockedText(p)]));

  const live = [...base.live.values()];
  const open = live.filter((o) => o.status === "picking" || o.status === "ready");
  const fulfilled = live.filter((o) => o.status === "fulfilled");

  // Packing by item: every order not handed over and not cancelled.
  const items = CORP_ITEM_ORDER.map((item) => {
    const lines = open.flatMap((o) => o.lines.filter((l) => l.item === item));
    return {
      item,
      due: lines.reduce((s, l) => s + l.due, 0),
      packed: lines.reduce((s, l) => s + Math.min(l.packed, l.due), 0),
      dropped: lines.reduce((s, l) => s + Math.min(l.dropped, l.due), 0),
    };
  }).filter((i) => i.due > 0);
  const due = items.reduce((s, i) => s + i.due, 0);
  const packed = items.reduce((s, i) => s + i.packed, 0);

  // Ready for day 0 (spec 4.1.3): only what is open.
  const checks: OverviewCheck[] = [];
  if (noOrder.length > 0) {
    checks.push({
      key: "no-order",
      title: "Companies with no order",
      text: `${fmt(noOrder.length)}: ${names(noOrder.map((g) => g.name))}`,
      href: "/admin/corporate?tab=companies&show=none",
      go: "Companies",
    });
  }
  const blocked = noOrder.filter((g) => blockedOf.get(g.name));
  if (blocked.length > 0) {
    const firstName = blocked[0].name;
    checks.push({
      key: "blocked",
      title: "Runners blocking an order",
      text: `${firstName}: ${blockedOf.get(firstName)}${blocked.length > 1 ? ` · and ${blocked.length - 1} more` : ""}`,
      href: `/admin/registrations?${new URLSearchParams({ q: firstName, field: "poc" })}`,
      go: "Registrations",
    });
  }
  const noReceiver = corporate.filter((g) => base.live.get(g.name)?.status !== "fulfilled" && !base.receiversOf.get(g.name)?.length);
  if (noReceiver.length > 0) {
    checks.push({
      key: "receivers",
      title: "No receiver set",
      text: `${names(
        noReceiver.map((g) => g.name),
        1
      )}: nobody can collect`,
      href: `/admin/corporate?${new URLSearchParams({ tab: "companies", company: noReceiver[0].name })}`,
      go: "Companies",
    });
  }
  const shorts = openShortsOf(live);
  if (shorts.length > 0) {
    checks.push({
      key: "shorts",
      title: "Open shorts",
      text: `${fmt(shorts.length)} without a top-up: ${names([...new Set(shorts.map((s) => s.company))])}`,
      href: "/admin/corporate?tab=orders",
      go: "Orders",
    });
  }
  const stuck = open.flatMap((o) => o.tasks.filter((t) => t.stuck));
  if (stuck.length > 0) {
    const kinds = [...new Set(stuck.map((t) => t.state.replace("Waiting: no active picker has ", "")))];
    checks.push({
      key: "stuck",
      title: "Tasks with no picker",
      text: `${plural(stuck.length, "task")}: no active picker has ${kinds.join(", ")}`,
      href: "/admin/kit/floor?board=corporate",
      go: "Corporate board",
    });
  }

  const byCompany = corporate
    .map((g) => {
      const o = base.live.get(g.name);
      const row: OverviewCompany = {
        name: g.name,
        runners: g.paid,
        order: o ? { code: o.code, status: o.status, zones: o.zones, packFirst: o.packFirst } : null,
        packed: o ? packedPct(o) : null,
        blocked: o ? null : (blockedOf.get(g.name) ?? null),
        boxes: o ? { handedOver: o.boxes.handedOver, total: o.boxes.total } : null,
        late: o ? o.late : null,
        receivers: base.receiversOf.get(g.name)?.length ?? 0,
      };
      return { rank: readiness(true, o, !!blockedOf.get(g.name)), row };
    })
    .sort((a, b) => a.rank - b.rank || a.row.name.localeCompare(b.row.name))
    .map((x) => x.row);

  return {
    runners: base.corporatePaid,
    companies: corporate.length,
    heroes: heroes.count ?? 0,
    withOrder: corporate.filter((g) => base.live.has(g.name)).length,
    ready: live.filter((o) => o.status === "ready").length,
    packing: live.filter((o) => o.status === "picking").length,
    packedPct: due > 0 ? Math.floor((packed / due) * 100) : 0,
    handedCompanies: fulfilled.length,
    boxesHanded: live.reduce((s, o) => s + o.boxes.handedOver, 0),
    boxesTotal: live.reduce((s, o) => s + o.boxes.total, 0),
    runnersCollected: fulfilled.reduce((s, o) => s + o.runners, 0),
    items,
    checks,
    byCompany,
    shorts,
    updatedAt: updatedNow(),
  };
}

/* ------------------------------------------------------------------ Companies */

export interface CompanyPart {
  id: string;
  no: number;
  at: string;
  receiver: string;
  check: "otp" | "override" | null;
  boxes: number;
  hasPhoto: boolean;
}
export interface CompanyRow {
  name: string;
  paid: number;
  corporate: number;
  order: {
    id: string;
    code: string;
    status: CorpOrder["status"];
    zones: string[];
    boxes: CorpOrder["boxes"];
    packed: number;
  } | null;
  receivers: { id: string; name: string; mobileLast4: string }[];
}
export interface CompanyDetail extends CompanyRow {
  parts: CompanyPart[];
  /** kit_corp_override_code's rule (choice P of 0048): an order with a box still to go out, or one not fulfilled. */
  canOverride: boolean;
  /** Corporate with no order: kit_corp_order_preview. */
  preview: CorpPreview | null;
}
export interface CompaniesPage {
  rows: CompanyRow[];
  counts: Record<"all" | "corporate" | "expo" | "none", number>;
  total: number;
  page: number;
  pages: number;
  open: CompanyDetail | null;
  updatedAt: string;
}

export const COMPANIES_PAGE = 50;

/** Companies (spec 4.2; choices A, B, L, M). The open company's parts and preview are read only for it. */
export async function loadCompanies(
  eventId: string,
  f: { show: "all" | "corporate" | "expo" | "none"; q: string; page: number; company: string | null }
): Promise<CompaniesPage> {
  const supabase = createServiceClient();
  const base = await loadBase(eventId);
  const toRow = (g: Group): CompanyRow => {
    const o = base.live.get(g.name);
    return {
      ...g,
      order: o ? { id: o.id, code: o.code, status: o.status, zones: o.zones, boxes: o.boxes, packed: packedPct(o) } : null,
      receivers: (base.receiversOf.get(g.name) ?? []).map((r) => ({ id: r.id, name: r.name, mobileLast4: last4(r.mobile) })),
    };
  };
  const q = f.q.toLowerCase();
  const searched = base.groups.filter((g) => !q || g.name.toLowerCase().includes(q));
  const isNone = (g: Group) => g.corporate > 0 && !base.live.has(g.name);
  const counts = {
    all: searched.length,
    corporate: searched.filter((g) => g.corporate > 0).length,
    expo: searched.filter((g) => g.corporate === 0).length,
    none: searched.filter(isNone).length,
  };
  const shown = searched
    .filter((g) => f.show === "all" || (f.show === "corporate" ? g.corporate > 0 : f.show === "expo" ? g.corporate === 0 : isNone(g)))
    .map((g) => ({ g, rank: readiness(g.corporate > 0, base.live.get(g.name), false) }))
    .sort((a, b) => a.rank - b.rank || a.g.name.localeCompare(b.g.name))
    .map((x) => toRow(x.g));
  const pages = Math.max(1, Math.ceil(shown.length / COMPANIES_PAGE));
  const page = Math.min(f.page, pages);

  let open: CompanyDetail | null = null;
  const g = f.company ? base.groups.find((x) => x.name === f.company) : undefined;
  if (g) {
    const row = toRow(g);
    type PartRow = {
      id: string;
      order_id: string;
      handed_at: string;
      receiver_name: string;
      verified_by: CompanyPart["check"];
      box_count: number;
      photo_path: string | null;
    };
    const [parts, preview] = await Promise.all([
      allRows<PartRow>("company parts", (from, to) =>
        supabase
          .from("kit_handovers")
          .select("id, order_id, handed_at, receiver_name, verified_by, box_count, photo_path")
          .eq("event_id", eventId)
          .eq("kit_group", g.name)
          .not("order_id", "is", null)
          .order("handed_at")
          .range(from, to)
      ),
      g.corporate > 0 && !row.order
        ? supabase.rpc("kit_corp_order_preview", { p_event_id: eventId, p_group: g.name }).then(({ data, error }) => {
            quiet(error, "company preview");
            return (data ?? { ok: false, message: "Can't load the preview: try again" }) as CorpPreview;
          })
        : Promise.resolve(null),
    ]);
    // Part numbers per order (choice F); only the company's live order's parts are listed.
    const mine = parts.filter((p) => p.order_id === row.order?.id);
    open = {
      ...row,
      parts: mine.map((p, i) => ({
        id: p.id,
        no: i + 1,
        at: at(p.handed_at),
        receiver: p.receiver_name,
        check: p.verified_by ?? null,
        boxes: Number(p.box_count),
        hasPhoto: !!p.photo_path,
      })),
      canOverride: !!row.order && (row.order.status !== "fulfilled" || row.order.boxes.handedOver < row.order.boxes.total),
      preview,
    };
  }

  return {
    rows: shown.slice((page - 1) * COMPANIES_PAGE, page * COMPANIES_PAGE),
    counts,
    total: shown.length,
    page,
    pages,
    open,
    updatedAt: updatedNow(),
  };
}

/* ------------------------------------------------------------------ Handovers */

export interface HandoverRow {
  id: string;
  at: string;
  company: string;
  code: string;
  orderId: string;
  /** "Part 1", "Part 2 · last" (choice F). */
  part: string;
  boxes: number;
  receiver: string;
  check: "otp" | "override" | null;
}
export interface HandoverDetail extends HandoverRow {
  mobileLast4: string;
  checkText: string;
  handedBy: string;
  after: string;
  /** Gap 6: "WhatsApp to runners" on the part that completed the order; null on other parts. */
  whatsapp: string | null;
  hasPhoto: boolean;
  list: { code: string; what: string; zone: string | null }[];
  shorts: CorpShort[];
  /** The order's handover summary PDF (every box handed over so far). */
  summaryUrl: string;
}
export interface HandoversPage {
  rows: HandoverRow[];
  counts: Record<"all" | "otp" | "override", number>;
  totals: { parts: number; companies: number; boxes: number };
  /** Orders with boxes waiting in a zone now: "Coral Textiles (4 boxes)", "Bluewater Logistics (8 boxes, no receiver)". */
  waiting: string[];
  open: HandoverDetail | null;
  updatedAt: string;
}

type PartRow = {
  id: string;
  order_id: string;
  kit_group: string;
  handed_at: string;
  handed_by: string | null;
  receiver_name: string;
  receiver_mobile: string | null;
  verified_by: "otp" | "override" | null;
  code_id: string | null;
  box_count: number;
  photo_path: string | null;
};

/** Handovers (spec 4.4; choices E–J). Newest first; the search on company, order code or receiver. */
export async function loadHandovers(
  eventId: string,
  f: { check: "all" | "otp" | "override"; q: string; part: string | null }
): Promise<HandoversPage> {
  const supabase = createServiceClient();
  const [parts, orders, deskRows, receivers] = await Promise.all([
    allRows<PartRow>("handovers parts", (from, to) =>
      supabase
        .from("kit_handovers")
        .select("id, order_id, kit_group, handed_at, handed_by, receiver_name, receiver_mobile, verified_by, code_id, box_count, photo_path")
        .eq("event_id", eventId)
        .not("order_id", "is", null)
        .order("handed_at")
        .range(from, to)
    ),
    allRows<{ id: string; code: string; status: CorpOrder["status"] }>("handovers orders", (from, to) =>
      supabase.from("kit_orders").select("id, code, status").eq("event_id", eventId).eq("kind", "corporate").order("id").range(from, to)
    ),
    loadHandoverOrders(eventId),
    allRows<{ kit_group: string }>("handovers receivers", (from, to) =>
      supabase.from("kit_group_receivers").select("kit_group").eq("event_id", eventId).order("id").range(from, to)
    ),
  ]);
  const orderById = new Map(orders.map((o) => [o.id, o]));

  // Choice F: numbered per order, oldest first; last = the newest part of a fulfilled order.
  const byOrder = new Map<string, PartRow[]>();
  for (const p of parts) byOrder.set(p.order_id, [...(byOrder.get(p.order_id) ?? []), p]);
  const rowOf = (p: PartRow): HandoverRow => {
    const list = byOrder.get(p.order_id) ?? [];
    const no = list.indexOf(p) + 1;
    const o = orderById.get(p.order_id);
    const isLast = o?.status === "fulfilled" && no === list.length;
    return {
      id: p.id,
      at: at(p.handed_at),
      company: p.kit_group,
      code: o?.code ?? "",
      orderId: p.order_id,
      part: `Part ${no}${isLast ? " · last" : ""}`,
      boxes: Number(p.box_count),
      receiver: p.receiver_name,
      check: p.verified_by ?? null,
    };
  };

  const q = f.q.toLowerCase();
  const searched = parts
    .map(rowOf)
    .filter((r) => !q || [r.company, r.code, r.receiver].some((s) => s.toLowerCase().includes(q)))
    .reverse(); // newest first
  const counts = {
    all: searched.length,
    otp: searched.filter((r) => r.check === "otp").length,
    override: searched.filter((r) => r.check === "override").length,
  };
  const rows = searched.filter((r) => f.check === "all" || r.check === f.check);

  const withReceiver = new Set(receivers.map((r) => r.kit_group));
  const waiting = deskRows
    .filter((o) => o.boxes.staged > 0)
    .map((o) => `${o.company} (${plural(o.boxes.staged, "box", "boxes")}${withReceiver.has(o.company) ? "" : ", no receiver"})`);

  const openPart = f.part ? parts.find((p) => p.id === f.part) : undefined;
  return {
    rows,
    counts,
    totals: {
      parts: parts.length,
      companies: new Set(parts.map((p) => p.kit_group)).size,
      boxes: parts.reduce((s, p) => s + Number(p.box_count), 0),
    },
    waiting,
    open: openPart
      ? await loadHandoverDetail(eventId, openPart, rowOf(openPart), byOrder.get(openPart.order_id) ?? [], orderById.get(openPart.order_id)?.status)
      : null,
    updatedAt: updatedNow(),
  };
}

/** Choice E: a picker's name, else the volunteer user ID, else the part before the @. Never the full email. */
async function personName(eventId: string, emails: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(emails.filter((e): e is string => !!e).map((e) => e.toLowerCase()))];
  const out = new Map<string, string>();
  if (wanted.length === 0) return out;
  const { data, error } = await createServiceClient().from("kit_pickers").select("email, name").eq("event_id", eventId).in("email", wanted);
  quiet(error, "handover person names");
  const picker = new Map(((data ?? []) as { email: string; name: string | null }[]).map((p) => [p.email.toLowerCase(), p.name?.trim()]));
  for (const e of wanted) out.set(e, picker.get(e) || volunteerUserId(e) || e.split("@")[0]);
  return out;
}

type BoxRow = { id: string; code: string; status: string; zone_id: string | null; handover_id: string | null };
type LineRow = { box_id: string; item: CorpItem; size: string | null; qty: number; bib_from: number | null; bib_to: number | null };

async function loadHandoverDetail(
  eventId: string,
  p: PartRow,
  row: HandoverRow,
  orderParts: PartRow[],
  orderStatus: CorpOrder["status"] | undefined
): Promise<HandoverDetail> {
  const supabase = createServiceClient();
  const [boxes, zones, code, runners, shorts, whatsapp] = await Promise.all([
    allRows<BoxRow>("handover boxes", (from, to) =>
      supabase.from("kit_boxes").select("id, code, status, zone_id, handover_id").eq("order_id", p.order_id).order("box_no").range(from, to)
    ),
    allRows<{ id: string; code: string }>("handover zones", (from, to) =>
      supabase.from("kit_zones").select("id, code").eq("event_id", eventId).order("code").range(from, to)
    ),
    p.code_id
      ? supabase.from("kit_handover_codes").select("kind, reason, created_by").eq("id", p.code_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from("kit_order_runners").select("registration_id", { count: "exact", head: true }).eq("order_id", p.order_id),
    loadCorpShorts([p.order_id]),
    row.part.endsWith("last") ? corpWhatsAppText(p.order_id) : Promise.resolve(null),
  ]);
  quiet(code.error, "handover code");
  quiet(runners.error, "handover runners");
  const zoneCode = new Map(zones.map((z) => [z.id, z.code]));

  const watch = boxes.filter((b) => b.handover_id === p.id || b.status === "staged").map((b) => b.id);
  const lines =
    watch.length === 0
      ? []
      : await allRows<LineRow>("handover box lines", (from, to) =>
          supabase.from("kit_box_lines").select("box_id, item, size, qty, bib_from, bib_to").in("box_id", watch).order("id").range(from, to)
        );
  const linesOf = (id: string) => lines.filter((l) => l.box_id === id);

  const c = code.data as { kind: string; reason: string | null; created_by: string | null } | null;
  const who = await personName(eventId, [p.handed_by, c?.created_by ?? null]);
  const nameOf = (e: string | null) => (e ? (who.get(e.toLowerCase()) ?? "Someone") : "Someone");

  // Choice G.
  const upTo = new Set(orderParts.slice(0, orderParts.indexOf(p) + 1).map((x) => x.id));
  const handedSoFar = boxes.filter((b) => b.handover_id && upTo.has(b.handover_id)).length;
  const isLast = row.part.endsWith("last");
  const isNewest = orderParts.at(-1)?.id === p.id;
  let after = isLast
    ? `Handed over: ${plural(runners.count ?? 0, "runner")} marked collected`
    : `${fmt(handedSoFar)} of ${plural(boxes.length, "box", "boxes")} handed over by this part`;
  const staged = boxes.filter((b) => b.status === "staged");
  if (!isLast && isNewest && orderStatus !== "fulfilled" && staged.length > 0) {
    const stagedZones = [
      ...new Set(staged.map((b) => (b.zone_id ? zoneCode.get(b.zone_id) : undefined)).filter((z): z is string => !!z)),
    ];
    const items = new Map<CorpItem, number>();
    for (const b of staged) {
      const item = linesOf(b.id)[0]?.item;
      if (item) items.set(item, (items.get(item) ?? 0) + 1);
    }
    const itemText = [...items].map(([i, n]) => `${CORP_ITEM_LABEL[i]}${n > 1 ? ` ×${n}` : ""}`).join(", ");
    after += ` · ${plural(staged.length, "box", "boxes")} still in ${stagedZones.join(", ") || "a zone"}${itemText ? `: ${itemText}` : ""}`;
  }

  return {
    ...row,
    mobileLast4: last4(p.receiver_mobile),
    checkText:
      p.verified_by === "otp"
        ? "WhatsApp code to the receiver's mobile, typed in at the desk"
        : p.verified_by === "override"
          ? `Admin code made by ${nameOf(c?.created_by ?? null)}${c?.reason ? ` (reason: ${c.reason})` : ""}, typed in at the desk`
          : "Not checked",
    handedBy: nameOf(p.handed_by),
    after,
    whatsapp,
    hasPhoto: !!p.photo_path,
    list: boxes
      .filter((b) => b.handover_id === p.id)
      .map((b) => ({
        code: b.code,
        what: boxLines(linesOf(b.id)).map(boxLineText).join(", ") || "Empty",
        zone: b.zone_id ? (zoneCode.get(b.zone_id) ?? null) : null,
      })),
    shorts: shorts.get(p.order_id) ?? [],
    summaryUrl: summaryUrl(p.order_id),
  };
}
