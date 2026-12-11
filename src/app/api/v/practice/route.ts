import { NextResponse } from "next/server";
import { getAdminSession, isDashboardUser } from "@/lib/admin-auth";
import { hasPracticeScript } from "@/lib/practice-shared";
import { createServiceClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * A volunteer finished their role's practice run (0059, docs/v-practice-run-design.md section 6.1). No body: the
 * session gives the email and the role. Admins and staff: nothing saved. Writes kit_practice alone, nothing else.
 */
export async function POST() {
  const session = await getAdminSession();
  if (!session?.role) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (isDashboardUser(session.role)) return NextResponse.json({ ok: true, saved: false }, { headers: NO_STORE });
  if (!hasPracticeScript(session.role)) {
    return NextResponse.json({ error: "No practice run for this role yet" }, { status: 400 });
  }

  const { data, error } = await createServiceClient().rpc("kit_practice_finish", {
    p_email: session.email.toLowerCase(),
    p_role: session.role,
  });
  if (error) {
    // PGRST202: 0059 not applied yet. Quiet: the run still ends, and the card comes back on the next load.
    if (error.code !== "PGRST202") console.error("kit_practice_finish failed", error);
    return NextResponse.json({ ok: false }, { headers: NO_STORE });
  }
  const res = data as { ok: boolean; finishedAt?: string };
  return NextResponse.json({ ok: res.ok, saved: res.ok, finishedAt: res.finishedAt ?? null }, { headers: NO_STORE });
}
