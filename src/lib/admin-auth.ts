import "server-only";
import { unstable_cache } from "next/cache";
import { redirect } from "next/navigation";
import { createServerAuthClient } from "@/lib/supabase/server-auth";
import { createServiceClient } from "@/lib/supabase/server";
import type { ExpoKind } from "@/lib/expo";
import { PICKER_ITEMS as ALL_PICKER_ITEMS } from "@/lib/corporate-shared";

/**
 * admin_allowlist.role (0030, widened in 0031). 'admin' is the full dashboard. Every other
 * role is a volunteer: they only use the volunteer app (/v), which shows the screen for their
 * role, and only that screen's API actions. Never runner contact details or the registrations list.
 */
export type AdminRole = "admin" | "desk" | "picker" | "handover" | "restock" | "inbound" | "print" | "tv";
export type VolunteerRole = Exclude<AdminRole, "admin">;
/** inbound and print: the inventory (0046). tv: the TV screen alone (0053). */
export const VOLUNTEER_ROLES: readonly VolunteerRole[] = ["desk", "picker", "handover", "restock", "inbound", "print", "tv"];
const ROLES: readonly AdminRole[] = ["admin", ...VOLUNTEER_ROLES];
/** Picker items an admin can assign (0033; 0047: pack became bag, bottle, napkin, clip), in the order screens list them. */
const PICKER_ITEMS: readonly ExpoKind[] = ALL_PICKER_ITEMS;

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
  /**
   * PIN accounts (src/lib/volunteer-account.ts): still on the PIN an admin set (new account or a reset),
   * so the volunteer app sends them to /v/set-pin before anything else.
   */
  mustChangePin: boolean;
  /**
   * Full admin (role 'admin'). Every pre-role check in the app reads this, so volunteers
   * are kept out of everything that existed before roles.
   */
  authorized: boolean;
}

interface AllowlistEntry {
  role: AdminRole | null;
  desk: string | null;
  items: ExpoKind[];
  superUser: boolean;
}
const NOT_LISTED: AllowlistEntry = { role: null, desk: null, items: [], superUser: false };

// admin_allowlist changes rarely — every admin navigation was paying for a fresh
// Postgres round trip just to re-check the same email. The short revalidate window
// trades up to a minute of staleness for cutting this off every page load; the
// Volunteers screen clears the tag on every change, so its edits apply at once.
// The key changes whenever a field is added (0033 desk and items, 0038 super_user): this cache
// outlives deployments, and an entry under an old key lacks the new field.
const allowlistEntry = unstable_cache(
  async (email: string): Promise<AllowlistEntry> => {
    const service = createServiceClient();
    const { data, error } = await service
      .from("admin_allowlist")
      .select("role, desk, picker_items, super_user")
      .eq("email", email)
      .maybeSingle();
    if (error) {
      console.error("admin_allowlist lookup failed", error);
      return NOT_LISTED;
    }
    if (!data) return NOT_LISTED;
    // Unknown value (should be impossible: check constraint) = least privilege.
    if (!ROLES.includes(data.role as AdminRole)) return NOT_LISTED;
    const role = data.role as AdminRole;
    const stored = (data.picker_items ?? []) as string[];
    return {
      role,
      desk: role === "desk" ? ((data.desk as string | null) ?? null) : null,
      items: role === "picker" ? PICKER_ITEMS.filter((k) => stored.includes(k)) : [],
      superUser: role !== "admin" && data.super_user === true,
    };
  },
  ["admin-allowlist-entry-v2"],
  { revalidate: 60, tags: ["admin-allowlist"] }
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
  return {
    email,
    name,
    role: entry.role,
    desk: entry.desk,
    items: entry.items,
    superUser: entry.superUser,
    mustChangePin,
    authorized: entry.role === "admin",
  };
}

export function isVolunteer(role: AdminRole | null): role is VolunteerRole {
  return role !== null && role !== "admin";
}

/**
 * Page guard for full-admin screens. Call it at the top of every page under (protected):
 * the layout's check alone does not stop a page from rendering into the RSC payload
 * (Next 16 docs, "Layouts and auth checks"). Volunteers are sent to the volunteer app.
 */
export async function requireAdmin(): Promise<AdminSession> {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (isVolunteer(session.role)) redirect(VOLUNTEER_HOME);
  if (session.role !== "admin") redirect("/admin/denied");
  return session;
}

/** Page guard for the volunteer app: any volunteer role, or an admin (supervising / testing). */
export async function requireVolunteerApp(): Promise<AdminSession & { role: AdminRole }> {
  const session = await getAdminSession();
  if (!session) redirect("/v/login");
  if (!session.role) redirect("/v/denied");
  if (session.mustChangePin) redirect("/v/set-pin");
  return session as AdminSession & { role: AdminRole };
}
