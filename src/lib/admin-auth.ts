import "server-only";
import { unstable_cache } from "next/cache";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { createServerAuthClient } from "@/lib/supabase/server-auth";
import { createServiceClient } from "@/lib/supabase/server";
import type { ExpoKind } from "@/lib/expo";
import { PICKER_ITEMS as ALL_PICKER_ITEMS } from "@/lib/corporate-shared";
import {
  allows,
  firstPage,
  pageMode,
  PAGES,
  parsePageKey,
  READ_REFUSED,
  seesContact,
  WRITE_REFUSED,
  type AccessLevel,
  type ActionRule,
  type LevelMode,
  type PageKey,
} from "@/lib/access";

/**
 * admin_allowlist.role (0030, widened in 0031, 0046, 0053, 0058). 'admin' is the full dashboard. 'staff' (0058) is a
 * dashboard user with an access level (level_id): which pages they open, View or Edit, and whether they see runner
 * contact details (src/lib/access.ts). Every other role is a volunteer: they only use the volunteer app (/v), which
 * shows the screen for their role, and only that screen's API actions. inbound and print: the inventory (0046).
 * tv: the TV screen alone (0053).
 */
export type VolunteerRole = "desk" | "picker" | "handover" | "restock" | "inbound" | "kits" | "print" | "tv";
export type AdminRole = "admin" | "staff" | VolunteerRole;
export const VOLUNTEER_ROLES: readonly VolunteerRole[] = ["desk", "picker", "handover", "restock", "inbound", "kits", "print", "tv"];
const ROLES: readonly AdminRole[] = ["admin", "staff", ...VOLUNTEER_ROLES];
/** Picker items an admin can assign (0033; 0047: pack became bag, bottle, napkin, clip), in the order screens list them. */
const PICKER_ITEMS: readonly ExpoKind[] = ALL_PICKER_ITEMS;

/** Cache tags: the Volunteers API clears the first, the Access API both. */
export const ALLOWLIST_TAG = "admin-allowlist";
export const LEVELS_TAG = "access-levels";

/** The volunteer app: one URL, the role decides the screen. */
export const VOLUNTEER_HOME = "/v";

export interface AdminSession {
  email: string;
  /** Name from the Google profile, when the token carries one. */
  name: string | null;
  /** null = signed in but not on the allowlist. */
  role: AdminRole | null;
  /** Desk volunteers: the desk the admin assigned (0033), e.g. "D1". null = none yet, or not a desk volunteer. */
  desk: string | null;
  /** Pickers: the items the admin assigned (0033). Empty = none yet, or not a picker. */
  items: ExpoKind[];
  /** Volunteers the admin switched to Super user (0038): they also see and do special tasks. Admins always can. */
  superUser: boolean;
  /** Staff (0058): their level, read fresh within a minute (cleared at once by every Access change). null otherwise. */
  level: AccessLevel | null;
  /**
   * PIN accounts (src/lib/volunteer-account.ts): still on the PIN an admin set (new account or a reset),
   * so the volunteer app sends them to /v/set-pin before anything else.
   */
  mustChangePin: boolean;
  /**
   * Full admin (role 'admin'). Every pre-role check in the app reads this, so volunteers
   * are kept out of everything that existed before roles. Staff are not authorized: every check not converted to
   * levels keeps them out.
   */
  authorized: boolean;
}

interface AllowlistEntry {
  role: AdminRole | null;
  desk: string | null;
  items: ExpoKind[];
  superUser: boolean;
  /** Staff only (0058). */
  levelId: string | null;
}
const NOT_LISTED: AllowlistEntry = { role: null, desk: null, items: [], superUser: false, levelId: null };

type AllowlistRow = {
  role: string;
  desk: string | null;
  picker_items: string[] | null;
  super_user: boolean | null;
  level_id?: string | null;
};

/** One allowlist row by email, with the given columns. */
async function readRow(email: string, columns: string): Promise<{ data: AllowlistRow | null; code: string | null; error: unknown }> {
  const { data, error } = await createServiceClient().from("admin_allowlist").select(columns).eq("email", email).maybeSingle();
  return { data: (data as unknown as AllowlistRow | null) ?? null, code: error?.code ?? null, error };
}

// admin_allowlist changes rarely — every admin navigation was paying for a fresh
// Postgres round trip just to re-check the same email. The short revalidate window
// trades up to a minute of staleness for cutting this off every page load; the
// Volunteers screen and the Access tab clear the tag on every change, so their edits apply at once.
// The key changes whenever a field is added (0033 desk and items, 0038 super_user, 0058 level_id): this cache
// outlives deployments, and an entry under an old key lacks the new field.
const allowlistEntry = unstable_cache(
  async (email: string): Promise<AllowlistEntry> => {
    let res = await readRow(email, "role, desk, picker_items, super_user, level_id");
    // Before 0058 is applied there is no level_id (42703): read today's columns, so nobody is locked out (choice N).
    if (res.code === "42703") res = await readRow(email, "role, desk, picker_items, super_user");
    if (res.error) {
      console.error("admin_allowlist lookup failed", res.error);
      return NOT_LISTED;
    }
    const row = res.data;
    if (!row) return NOT_LISTED;
    // Unknown value (should be impossible: check constraint) = least privilege.
    if (!ROLES.includes(row.role as AdminRole)) return NOT_LISTED;
    const role = row.role as AdminRole;
    const stored = row.picker_items ?? [];
    return {
      role,
      desk: role === "desk" ? (row.desk ?? null) : null,
      items: role === "picker" ? PICKER_ITEMS.filter((k) => stored.includes(k)) : [],
      superUser: isVolunteer(role) && row.super_user === true,
      levelId: role === "staff" ? (row.level_id ?? null) : null,
    };
  },
  ["admin-allowlist-entry-v3"],
  { revalidate: 60, tags: [ALLOWLIST_TAG] }
);

/** A level and its grid (0058). Thrown on a read error, so a failure is not cached as "no pages" (choice N). */
const accessLevel = unstable_cache(
  async (id: string): Promise<AccessLevel | null> => {
    const { data, error } = await createServiceClient()
      .from("access_levels")
      .select("id, name, contact_details, access_level_pages(page, mode)")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(`access level lookup failed: ${error.message}`);
    if (!data) return null;
    const pages: AccessLevel["pages"] = {};
    for (const p of (data.access_level_pages ?? []) as { page: string; mode: string }[]) {
      const key = parsePageKey(p.page);
      if (key && (p.mode === "view" || p.mode === "edit")) pages[key] = p.mode;
    }
    return {
      id: data.id as string,
      name: data.name as string,
      contact: data.contact_details === true || pages.registrations === "edit",
      pages,
    };
  },
  ["access-level-v1"],
  { revalidate: 60, tags: [LEVELS_TAG] }
);

/**
 * Returns the current Supabase Auth session (if any) plus the email's allowlist role and
 * assignment. Check `authorized` (full admin) or use the require* helpers below before touching
 * any PII in admin route handlers / server components.
 */
export async function getAdminSession(): Promise<AdminSession | null> {
  const authClient = await createServerAuthClient();
  // Local JWT verification: no Auth-server round trip per request (see middleware-client.ts).
  const { data } = await authClient.auth.getClaims();
  const claims = data?.claims;
  const email = typeof claims?.email === "string" ? claims.email : null;
  if (!email) return null;

  const meta = (claims?.user_metadata ?? {}) as Record<string, unknown>;
  const rawName = meta.full_name ?? meta.name;
  const name = typeof rawName === "string" && rawName.trim() ? rawName.trim() : null;

  const appMeta = (claims?.app_metadata ?? {}) as Record<string, unknown>;
  const mustChangePin = appMeta.pin_must_change === true;

  const entry = await allowlistEntry(email.toLowerCase());
  const level = entry.role === "staff" && entry.levelId ? await accessLevel(entry.levelId) : null;
  return {
    email,
    name,
    role: entry.role,
    desk: entry.desk,
    items: entry.items,
    superUser: entry.superUser,
    level,
    mustChangePin,
    authorized: entry.role === "admin",
  };
}

export function isVolunteer(role: AdminRole | null): role is VolunteerRole {
  return role !== null && (VOLUNTEER_ROLES as readonly string[]).includes(role);
}

/** Admins and staff: the dashboard's users. */
export const isDashboardUser = (role: AdminRole | null): role is "admin" | "staff" => role === "admin" || role === "staff";

/**
 * Page guard for full-admin screens. Call it at the top of every page under (protected):
 * the layout's check alone does not stop a page from rendering into the RSC payload
 * (Next 16 docs, "Layouts and auth checks"). Volunteers are sent to the volunteer app, staff to their pages.
 */
export async function requireAdmin(): Promise<AdminSession> {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (isVolunteer(session.role)) redirect(VOLUNTEER_HOME);
  if (session.role === "staff") redirect(firstPage(session) ? "/admin" : "/admin/denied");
  if (session.role !== "admin") redirect("/admin/denied");
  return session;
}

/** Signed in as an admin or staff; everyone else goes where they belong. */
export async function requireDashboard(): Promise<AdminSession> {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (isVolunteer(session.role)) redirect(VOLUNTEER_HOME);
  if (!isDashboardUser(session.role)) redirect("/admin/denied");
  return session;
}

export interface PageAccess {
  session: AdminSession;
  mode: LevelMode;
  /** View: render no write control (spec 3.2). */
  readOnly: boolean;
  /** Runner contact details (spec 3.4). */
  contact: boolean;
}

/**
 * Page guard: call it at the top of every page under (protected), before anything is loaded (the layout's check
 * does not stop a page from rendering; Next 16 docs, "Layouts and auth checks"). No access → the No access screen
 * (a level with no page at all → /admin/denied); `landing` (the Dashboard) → the level's first page instead.
 * need "edit" (the stations, choice B): a View level opens `atView` (default the page's own href).
 */
export async function requirePage(
  page: PageKey,
  opts: { need?: LevelMode; atView?: string; landing?: boolean } = {}
): Promise<PageAccess> {
  const session = await requireDashboard();
  const mode = pageMode(session, page);
  if (mode === "none") {
    const first = firstPage(session);
    if (!first) redirect("/admin/denied");
    redirect(opts.landing ? PAGES[first].href : `/admin/no-access?page=${page}`);
  }
  if (opts.need === "edit" && mode !== "edit") redirect(opts.atView ?? PAGES[page].href);
  return { session, mode, readOnly: mode === "view", contact: seesContact(session) };
}

const refuse = (message: string) => NextResponse.json({ ok: false, error: message, message }, { status: 403 });

/**
 * Staff: null when the level allows the action, else the 403 (choice F: a null rule refuses). Anyone else: null, and
 * the route's own role checks follow (admins pass, volunteers by their role).
 */
export function levelRefusal(session: AdminSession, rule: ActionRule): NextResponse | null {
  if (session.role !== "staff") return null;
  if (allows(session, rule)) return null;
  return refuse(rule?.mode === "edit" ? WRITE_REFUSED : READ_REFUSED);
}

/** Inside a handler that passed its gate: staff act as admins (choice G). Runner mobiles follow seesContact. */
export const asAdmin = (session: AdminSession) => isDashboardUser(session.role);

/** Single-page routes: admins, or staff whose level allows `need` on `page`. */
export async function requireApiPage(
  page: PageKey,
  need: LevelMode
): Promise<{ session: AdminSession; refusal: null } | { session: null; refusal: NextResponse }> {
  const session = await getAdminSession();
  if (!session || !isDashboardUser(session.role)) {
    return { session: null, refusal: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  const refusal = levelRefusal(session, { page, mode: need });
  return refusal ? { session: null, refusal } : { session, refusal: null };
}

/** Page guard for the volunteer app: any volunteer role, or an admin (supervising / testing). Staff go to /admin. */
export async function requireVolunteerApp(): Promise<AdminSession & { role: "admin" | VolunteerRole }> {
  const session = await getAdminSession();
  if (!session) redirect("/v/login");
  if (!session.role) redirect("/v/denied");
  if (session.role === "staff") redirect("/admin");
  if (session.mustChangePin) redirect("/v/set-pin");
  return session as AdminSession & { role: "admin" | VolunteerRole };
}
