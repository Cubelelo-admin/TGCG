import { NextResponse, after } from "next/server";
import { getAdminSession, isDashboardUser } from "@/lib/admin-auth";
import { practiceRing } from "@/lib/push";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };
/** The server rings this long after the ask (spec 2.2: "A task will ring in about 10 s"). */
const RING_DELAY_MS = 10_000;

/** The page's own address, kept only inside the volunteer app (spec 6.1; choice D). Anything else rings with /v. */
function appUrl(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > 300 || raw.includes("\\")) return "/v";
  return /^\/v(?:$|[/?])/.test(raw) ? raw : "/v";
}

/**
 * The picker practice's alarm (docs/v-practice-run-part2-design.md 6.1). Body { url }. The session gives the email and
 * the role; the request never names them. Answers at once: push true with the number of phones, or push false when
 * none can ring (push off on the server, or no volunteer-app subscription). The ring goes 10 s later, in after(): one
 * push to the caller's own phones. Writes no kit data (kit_push_result keeps the push bookkeeping, as the test ring).
 */
export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session?.role) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // An admin's preview rings in the app and never asks; this answer is the safety net.
  if (isDashboardUser(session.role)) return NextResponse.json({ ok: true, push: false }, { headers: NO_STORE });
  if (session.role !== "picker") return NextResponse.json({ error: "Only the picker practice rings" }, { status: 400 });

  const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
  const ring = await practiceRing(session.email, appUrl(body?.url));
  if (ring.phones === 0) return NextResponse.json({ ok: true, push: false }, { headers: NO_STORE });
  after(async () => {
    await new Promise((resolve) => setTimeout(resolve, RING_DELAY_MS));
    await ring.send();
  });
  return NextResponse.json({ ok: true, push: true, phones: ring.phones }, { headers: NO_STORE });
}
