import { NextResponse, after } from "next/server";
import { getAdminSession, isDashboardUser } from "@/lib/admin-auth";
import { practiceRing, practiceRingLive, practiceRingStart, practiceRingStop } from "@/lib/push";

export const runtime = "nodejs";
/** The ring loop runs in after(): 10 s, then up to 13 rings 5 s apart (0060, choice J). */
export const maxDuration = 90;

const NO_STORE = { "Cache-Control": "no-store" };
/** The server rings this long after the ask (spec 2.2: "A task will ring in about 10 s"). */
const RING_DELAY_MS = 10_000;
/** Then again this often, as a real offer does with the phone locked (0060). */
const RING_GAP_MS = 5_000;
/** At most this many rings: 60 s of ringing. */
const MAX_RINGS = 13;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The page's own address, kept only inside the volunteer app (spec 6.1; choice D). Anything else rings with /v. */
function appUrl(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > 300 || raw.includes("\\")) return "/v";
  return /^\/v(?:$|[/?])/.test(raw) ? raw : "/v";
}

/**
 * The picker practice's alarm (docs/v-practice-run-part2-design.md 6.1; 0060: docs/continuous-ring-plan.md). Body
 * { url } starts a ring; { stop: true } stops it (Accept, Leave). The session gives the email and the role; the
 * request never names them. Answers at once: push true with the number of phones, or push false when none can ring
 * (push off on the server, or no volunteer-app subscription). The rings go in after(): 10 s later, then every 5 s
 * while the run is live (kit_practice_ring_live), at most 13. Before 0060 is applied: one ring, as before. Writes no
 * kit data (kit_push_result keeps the push bookkeeping, as the test ring; kit_practice_rings only the run's times).
 */
export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session?.role) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // An admin's preview rings in the app and never asks; this answer is the safety net.
  if (isDashboardUser(session.role)) return NextResponse.json({ ok: true, push: false }, { headers: NO_STORE });
  if (session.role !== "picker") return NextResponse.json({ error: "Only the picker practice rings" }, { status: 400 });

  const body = (await request.json().catch(() => null)) as { url?: unknown; stop?: unknown } | null;
  if (body?.stop === true) {
    await practiceRingStop(session.email);
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }

  const ring = await practiceRing(session.email, appUrl(body?.url));
  if (ring.phones === 0) return NextResponse.json({ ok: true, push: false }, { headers: NO_STORE });
  const started = await practiceRingStart(session.email);
  const email = session.email;
  after(async () => {
    await wait(RING_DELAY_MS);
    if (!started) {
      await ring.send(1);
      return;
    }
    for (let n = 1; n <= MAX_RINGS; n++) {
      if (!(await practiceRingLive(email, started))) return;
      await ring.send(n);
      if (n < MAX_RINGS) await wait(RING_GAP_MS);
    }
  });
  return NextResponse.json({ ok: true, push: true, phones: ring.phones }, { headers: NO_STORE });
}
