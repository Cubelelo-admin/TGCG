import type { StatusTone } from "@/components/ds";

/**
 * The Expo page's tabs (docs/expo-page-design.md, section 2.3): the tab and each tab's params live in the URL.
 * No tab or an unknown one is Overview; no view is Search; no status is All.
 */
export const TABS = [
  { key: "overview", label: "Overview" },
  { key: "orders", label: "Orders" },
  { key: "support", label: "Support" },
] as const;
export type TabKey = (typeof TABS)[number]["key"];

export const VIEWS = ["search", "remarks", "special", "log"] as const;
export type ViewKey = (typeof VIEWS)[number];

export const STATUSES = [
  { key: "all", label: "All" },
  { key: "picking", label: "Being picked" },
  { key: "ready", label: "Ready" },
  { key: "fulfilled", label: "Handed over" },
  { key: "cancelled", label: "Cancelled" },
] as const;
export type StatusKey = (typeof STATUSES)[number]["key"];

/** An order's status pill (Orders' table and the open order). */
export const STATUS_PILL: Record<Exclude<StatusKey, "all">, { label: string; tone: StatusTone }> = {
  picking: { label: "Being picked", tone: "info" },
  ready: { label: "Ready", tone: "warning" },
  fulfilled: { label: "Handed over", tone: "active" },
  cancelled: { label: "Cancelled", tone: "expired" },
};

type Param = string | string[] | undefined;
const first = (v: Param) => (Array.isArray(v) ? v[0] : v);

export const parseTab = (v: Param): TabKey => TABS.find((t) => t.key === first(v))?.key ?? "overview";
export const parseView = (v: Param): ViewKey => VIEWS.find((x) => x === first(v)) ?? "search";
export const parseStatus = (v: Param): StatusKey => STATUSES.find((s) => s.key === first(v))?.key ?? "all";
export const parsePage = (v: Param): number => Math.max(1, Math.min(1000, Number.parseInt(first(v) ?? "1", 10) || 1));

/** "/admin/expo?tab=orders&status=ready&desk=A": empty and default values left out. */
export function expoHref(tab: TabKey, params: Record<string, string | number | null | undefined> = {}): string {
  const q = new URLSearchParams();
  if (tab !== "overview") q.set("tab", tab);
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === "" || (k === "page" && v === 1) || (k === "status" && v === "all") || (k === "view" && v === "search")) continue;
    q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `/admin/expo?${s}` : "/admin/expo";
}
