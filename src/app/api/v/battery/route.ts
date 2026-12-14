import { NextResponse, after } from "next/server";
import { z } from "zod";
import { getAdminSession } from "@/lib/admin-auth";
import { createServiceClient } from "@/lib/supabase/server";
import { pushSweep } from "@/lib/push";

export const runtime = "nodejs";

/**
 * A volunteer phone's battery (0056): the app sends it about once a minute and when it changes. Any signed-in role.
 * An iPhone can't read its battery: it says device "iphone" with no level. Answers low (under 20%, not charging) and
 * blocked (under 10%, not charging: no new tasks). Then the push sweep, so a low battery alerts at once.
 */
const bodySchema = z.object({
  eventId: z.string().uuid(),
  device: z.enum(["android", "iphone", "other"]),
  level: z.number().int().min(0).max(100).nullable(),
  charging: z.boolean().nullable(),
});

export async function POST(request: Request) {
  const session = await getAdminSession();
  // Staff (0058) don't use the volunteer app (choice W).
  if (!session?.role || session.role === "staff") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // An admin previewing /v (a laptop, say) is not a volunteer phone: nothing stored, no pushes, no floor-board row.
  if (session.role === "admin") return NextResponse.json({ ok: false });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  const body = parsed.data;
  const { data, error } = await createServiceClient().rpc("kit_battery_report", {
    p_event_id: body.eventId,
    p_email: session.email.toLowerCase(),
    p_device: body.device,
    p_level: body.level,
    p_charging: body.charging,
  });
  if (error) {
    // PGRST202: 0056 not applied yet. Quiet: the app just shows nothing.
    if (error.code !== "PGRST202") console.error("kit_battery_report failed", error);
    return NextResponse.json({ ok: false });
  }
  after(() => pushSweep(body.eventId));
  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
}
