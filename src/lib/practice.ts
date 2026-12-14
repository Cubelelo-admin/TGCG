import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import type { VolunteerRole } from "@/lib/admin-auth";
import type { PracticeRecord } from "@/lib/practice-shared";

/** kit_practice not there yet (0059 not applied): quiet, nothing to log. */
const MISSING_TABLE = new Set(["42P01", "PGRST205"]);

/**
 * Has this volunteer finished this role's practice (0059)? Before 0059 is applied: no (saving it fails quietly until
 * then). null = the read failed: unknown.
 */
export async function loadPractised(email: string, role: VolunteerRole): Promise<boolean | null> {
  const { data, error } = await createServiceClient()
    .from("kit_practice")
    .select("role")
    .eq("email", email.toLowerCase())
    .eq("role", role)
    .maybeSingle();
  if (error) {
    // Before 0059: nobody has practised. Any other error: unknown (null), so a passing glitch doesn't bring the
    // Practise card back (review 14 Dec, finding 4).
    if (MISSING_TABLE.has(error.code)) return false;
    console.error("kit_practice read failed", error);
    return null;
  }
  return data !== null;
}

/** Every finished practice, by lower-case email, for Configuration → Volunteers. null = couldn't be read. */
export async function loadPracticeRecords(): Promise<Map<string, PracticeRecord[]> | null> {
  const { data, error } = await createServiceClient().from("kit_practice").select("email, role, finished_at");
  if (error) {
    if (!MISSING_TABLE.has(error.code)) console.error("kit_practice list failed", error);
    return null;
  }
  const byEmail = new Map<string, PracticeRecord[]>();
  for (const r of (data ?? []) as { email: string; role: VolunteerRole; finished_at: string }[]) {
    byEmail.set(r.email, [...(byEmail.get(r.email) ?? []), { role: r.role, finishedAt: r.finished_at }]);
  }
  return byEmail;
}
