import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { ADMIN_LEVEL, parsePageKey, type AccessLevel } from "@/lib/access";

/** Configuration → Access (admins only). Emails are shown here and nowhere else. */
export interface AccessUser {
  email: string;
  /** null = Admin. */
  levelId: string | null;
  levelName: string;
  addedBy: string | null;
  addedAt: string;
  /** The newest level change (access_log user-level). */
  lastChange: { from: string; to: string; at: string; actor: string } | null;
}
export interface AccessLevelRow extends AccessLevel {
  users: number;
}

export async function loadAccess(): Promise<{ users: AccessUser[]; levels: AccessLevelRow[] }> {
  const supabase = createServiceClient();
  const [usersRes, levelsRes] = await Promise.all([
    supabase.from("admin_allowlist").select("email, role, level_id, added_by, added_at").in("role", ["admin", "staff"]),
    supabase.from("access_levels").select("id, name, contact_details, access_level_pages(page, mode)").order("name"),
  ]);
  if (usersRes.error) throw new Error(`access users load failed: ${usersRes.error.message}`);
  if (levelsRes.error) throw new Error(`access levels load failed: ${levelsRes.error.message}`);
  const rows = usersRes.data as { email: string; role: string; level_id: string | null; added_by: string | null; added_at: string }[];

  const levels: AccessLevelRow[] = (levelsRes.data ?? []).map((l) => {
    const pages: AccessLevel["pages"] = {};
    for (const p of (l.access_level_pages ?? []) as { page: string; mode: string }[]) {
      const key = parsePageKey(p.page);
      if (key && (p.mode === "view" || p.mode === "edit")) pages[key] = p.mode;
    }
    return {
      id: l.id as string,
      name: l.name as string,
      contact: l.contact_details === true || pages.registrations === "edit",
      pages,
      users: rows.filter((r) => r.level_id === l.id).length,
    };
  });
  const nameOf = new Map(levels.map((l) => [l.id, l.name]));

  // Newest user-level row per email (choice Q). Few users: one read, newest first.
  const { data: log, error: logError } = await supabase
    .from("access_log")
    .select("target, at, actor, detail")
    .eq("action", "user-level")
    .in("target", rows.map((r) => r.email))
    .order("at", { ascending: false });
  if (logError) console.error("access log load failed", logError);
  const last = new Map<string, AccessUser["lastChange"]>();
  for (const l of (log ?? []) as { target: string; at: string; actor: string; detail: { from?: string; to?: string } }[]) {
    if (!last.has(l.target)) last.set(l.target, { from: l.detail.from ?? "?", to: l.detail.to ?? "?", at: l.at, actor: l.actor });
  }

  const users = rows
    .map((r) => ({
      email: r.email,
      levelId: r.role === "admin" ? null : r.level_id,
      levelName: r.role === "admin" ? ADMIN_LEVEL : (nameOf.get(r.level_id ?? "") ?? "?"),
      addedBy: r.added_by,
      addedAt: r.added_at,
      lastChange: last.get(r.email) ?? null,
    }))
    .sort((a, b) => Number(b.levelId === null) - Number(a.levelId === null) || a.email.localeCompare(b.email));
  return { users, levels };
}
