/**
 * Access levels (0058; docs/access-management-design.md). Every dashboard user has one level: Admin (the role
 * 'admin': Edit everywhere, contact details on, the only one with Configuration → Access) or a stored level (the role
 * 'staff' with level_id), which has a mode per page and a runner contact-details switch. Volunteers (PIN accounts on
 * /v) have no level. Pure and import-free: the server, the shell and the Access tab share it.
 */

/** The grid's rows, in sidebar order. Pages with no sidebar item follow their parent (`covers`). */
export const PAGE_KEYS = [
  "dashboard",
  "registrations",
  "inventory",
  "corporate",
  "expo",
  "support",
  "floor",
  "labels",
  "configuration",
] as const;
export type PageKey = (typeof PAGE_KEYS)[number];
export type LevelMode = "view" | "edit";
export type PageMode = "none" | LevelMode;

export const PAGES: Record<PageKey, { label: string; href: string; covers: string }> = {
  dashboard: { label: "Dashboard", href: "/admin", covers: "" },
  registrations: { label: "Registrations", href: "/admin/registrations", covers: "Also Deleted registrations and Collections" },
  inventory: { label: "Inventory", href: "/admin/inventory", covers: "" },
  corporate: { label: "Corporate", href: "/admin/corporate", covers: "Also the Handover desk" },
  expo: { label: "Expo", href: "/admin/expo", covers: "Also the Desk station and Expo TV" },
  support: { label: "Support desk", href: "/admin/expo?tab=support", covers: "Also Special tasks and Remarks" },
  floor: { label: "Floor board", href: "/admin/kit/floor", covers: "" },
  labels: { label: "Labels", href: "/admin/labels", covers: "" },
  configuration: {
    label: "Configuration",
    href: "/admin/assets",
    covers: "Every tab except Access",
  },
};

export const ADMIN_LEVEL = "Admin";

export interface AccessLevel {
  id: string;
  name: string;
  /** Runner contact details (always on where Registrations is Edit). */
  contact: boolean;
  /** No key = No access. */
  pages: Partial<Record<PageKey, LevelMode>>;
}

/** What the checks need from a session (AdminSession has both). */
export interface AccessHolder {
  role: string | null;
  level: AccessLevel | null;
}

export function parsePageKey(v: unknown): PageKey | null {
  return typeof v === "string" && (PAGE_KEYS as readonly string[]).includes(v) ? (v as PageKey) : null;
}

/** Admin: Edit everywhere. Staff: their level's mode. Everyone else (volunteers, not listed): none. */
export function pageMode(s: AccessHolder, page: PageKey): PageMode {
  if (s.role === "admin") return "edit";
  if (s.role !== "staff" || !s.level) return "none";
  return s.level.pages[page] ?? "none";
}
export const canOpen = (s: AccessHolder, page: PageKey) => pageMode(s, page) !== "none";
export const canEdit = (s: AccessHolder, page: PageKey) => pageMode(s, page) === "edit";

export function seesContact(s: AccessHolder): boolean {
  return s.role === "admin" || (s.role === "staff" && !!s.level?.contact);
}

/**
 * A short fingerprint of what the session may do: role, and for staff the level's id, name, contact switch and every
 * page's mode. The admin shell keeps the one it was drawn with and compares it after each in-app click: a layout
 * doesn't re-render on navigation, so a level changed meanwhile would leave the sidebar and the level pill stale.
 */
export function accessSig(s: AccessHolder): string {
  if (s.role !== "staff") return s.role ?? "";
  const l = s.level;
  if (!l) return "staff";
  return ["staff", l.id, l.name, l.contact ? "c" : "-", ...PAGE_KEYS.map((p) => l.pages[p] ?? "-")].join("|");
}

/** The pages the level can open, in sidebar order. */
export const openPages = (s: AccessHolder): PageKey[] => PAGE_KEYS.filter((p) => canOpen(s, p));
export const firstPage = (s: AccessHolder): PageKey | null => openPages(s)[0] ?? null;

export function levelName(s: AccessHolder): string | null {
  if (s.role === "admin") return ADMIN_LEVEL;
  return s.role === "staff" ? (s.level?.name ?? null) : null;
}

/** What an API action needs. null = admins and volunteers only (station actions, or nothing on the dashboard sends it). */
export type ActionRule = { page: PageKey; mode: LevelMode } | null;
export const needView = (page: PageKey): ActionRule => ({ page, mode: "view" });
export const needEdit = (page: PageKey): ActionRule => ({ page, mode: "edit" });

export function allows(s: AccessHolder, rule: ActionRule): boolean {
  if (!rule) return false;
  const mode = pageMode(s, rule.page);
  return rule.mode === "edit" ? mode === "edit" : mode !== "none";
}

export const WRITE_REFUSED = "Your level can't change this page any more. Reload to see what you can do now.";
export const READ_REFUSED = "Your level can't open this page.";
export const CONTACT_REFUSED = "Your level can't see runner contact details.";

/**
 * One line for a level on the Users view's Levels card (polish, 11 Dec): "Edits Support desk · views 7 pages ·
 * contact off". Up to 2 pages are named, more are counted.
 */
export function levelLine(level: Pick<AccessLevel, "contact" | "pages">): string {
  const by = (m: PageMode) => PAGE_KEYS.filter((p) => (level.pages[p] ?? "none") === m);
  const [edits, views] = [by("edit"), by("view")];
  const list = (keys: PageKey[]) =>
    keys.length <= 2 ? keys.map((k) => PAGES[k].label).join(" and ") : `${keys.length} pages`;
  const contact = `contact ${level.contact || level.pages.registrations === "edit" ? "on" : "off"}`;
  const parts =
    edits.length > 0
      ? [`Edits ${list(edits)}`, ...(views.length > 0 ? [`views ${list(views)}`] : [])]
      : views.length > 0
        ? [`Views ${list(views)}`, "edits nothing"]
        : ["No access anywhere"];
  return [...parts, contact].join(" · ");
}
