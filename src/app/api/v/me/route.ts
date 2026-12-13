import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin-auth";
import { loadPractised } from "@/lib/practice";
import { hasPracticeScript } from "@/lib/practice-shared";

export const runtime = "nodejs";

/**
 * The signed-in volunteer's current role. The volunteer app polls this so that when an admin
 * changes someone's role (Configuration → Volunteers), their phone switches screen by itself;
 * and, for a volunteer whose role has a practice run, whether they finished their role's practice (0059):
 * Practise again on Configuration → Volunteers brings the card back within ~10 s.
 */
export async function GET() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ role: null, signedIn: false }, { status: 401 });
  const practised = hasPracticeScript(session.role) ? await loadPractised(session.email, session.role) : null;
  return NextResponse.json(
    { role: session.role, signedIn: true, practised },
    { headers: { "Cache-Control": "no-store" } }
  );
}
