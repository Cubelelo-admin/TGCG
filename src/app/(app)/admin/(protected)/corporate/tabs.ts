import type { StatusTone } from "@/components/ds";
import type { CorpOrder } from "@/lib/corporate-shared";

/**
 * The Corporate page's tabs (docs/corporate-page-design.md, section 2.2): the tab and each tab's params live in the
 * URL. No tab or an unknown one is Overview; no show, status or check is All.
 */
export const TABS = [
  { key: "overview", label: "Overview" },
  { key: "companies", label: "Companies" },
  { key: "orders", label: "Orders" },
  { key: "handovers", label: "Handovers" },
] as const;
export type TabKey = (typeof TABS)[number]["key"];

/** Companies' switch. none = corporate with no order. */
export const SHOWS = [
  { key: "all", label: "All" },
  { key: "corporate", label: "Corporate" },
  { key: "expo", label: "Expo" },
  { key: "none", label: "No order" },
] as const;
export type ShowKey = (typeof SHOWS)[number]["key"];

/** Orders' switch. */
export const ORDER_STATUSES = [
  { key: "all", label: "All" },
  { key: "picking", label: "Packing" },
  { key: "ready", label: "Ready" },
  { key: "fulfilled", label: "Handed over" },
  { key: "cancelled", label: "Cancelled" },
] as const;
export type OrderStatusKey = (typeof ORDER_STATUSES)[number]["key"];

/** Handovers' switch. */
export const CHECKS = [
  { key: "all", label: "All" },
  { key: "otp", label: "OTP" },
  { key: "override", label: "Admin override" },
] as const;
export type CheckKey = (typeof CHECKS)[number]["key"];

/** An order's status pill: the old Kit page's tones (picking warning, ready active, handed over pending). */
export const ORDER_PILL: Record<CorpOrder["status"], StatusTone> = {
  picking: "warning",
  ready: "active",
  fulfilled: "pending",
  cancelled: "expired",
};

type Param = string | string[] | undefined;
export const first = (v: Param) => (Array.isArray(v) ? v[0] : v);

export const parseTab = (v: Param): TabKey => TABS.find((t) => t.key === first(v))?.key ?? "overview";
export const parseShow = (v: Param): ShowKey => SHOWS.find((s) => s.key === first(v))?.key ?? "all";
export const parseOrderStatus = (v: Param): OrderStatusKey => ORDER_STATUSES.find((s) => s.key === first(v))?.key ?? "all";
export const parseCheck = (v: Param): CheckKey => CHECKS.find((c) => c.key === first(v))?.key ?? "all";
export const parsePage = (v: Param): number => Math.max(1, Math.min(1000, Number.parseInt(first(v) ?? "1", 10) || 1));
/** A search: trimmed, at most 60 characters. */
export const parseQ = (v: Param): string => (first(v) ?? "").trim().slice(0, 60);

const DEFAULTS: Record<string, string | number> = { page: 1, show: "all", status: "all", check: "all" };

/** "/admin/corporate?tab=orders&status=ready&order=O-0005": empty and default values left out. */
export function corporateHref(tab: TabKey, params: Record<string, string | number | null | undefined> = {}): string {
  const q = new URLSearchParams();
  if (tab !== "overview") q.set("tab", tab);
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === "" || DEFAULTS[k] === v) continue;
    q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `/admin/corporate?${s}` : "/admin/corporate";
}
