import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSession } from "@/lib/admin-auth";
import { READ_REFUSED } from "@/lib/access";
import { createServiceClient } from "@/lib/supabase/server";
import { alertRefusal, pushReady, seenLabel, sendTestRing } from "@/lib/push";

/**
 * Web push subscriptions and the notification's Seen button (0053, choices B and I). Any signed-in role but staff
 * (0058, choice L: alerts stay with Admin).
 *   subscribe    save this browser's subscription with the signed-in email
 *   unsubscribe  forget it
 *   test         one "Test ring" to this browser (or every phone of the email)
 *   seen         an alert's Seen, from the service worker (Android's notification button); the same rule as the
 *                floor board and the desk: admins any, desk volunteers their own desk's
 */

export const runtime = "nodejs";

const endpoint = z.string().trim().url().max(1000).startsWith("https://");

const bodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("subscribe"),
    endpoint,
    keys: z.object({ p256dh: z.string().trim().min(1).max(200), auth: z.string().trim().min(1).max(100) }),
    app: z.enum(["v", "admin"]),
    device: z.string().trim().max(40).optional(),
  }),
  z.object({ action: z.literal("unsubscribe"), endpoint }),
  z.object({ action: z.literal("test"), endpoint: endpoint.optional() }),
  z.object({ action: z.literal("seen"), alertId: z.string().uuid() }),
]);

type RpcResult = { ok: boolean; message?: string };

export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session?.role) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role === "staff") return NextResponse.json({ ok: false, error: READ_REFUSED, message: READ_REFUSED }, { status: 403 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  const body = parsed.data;
  const email = session.email.toLowerCase();
  const supabase = createServiceClient();

  async function rpc(fn: string, args: Record<string, unknown>) {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) {
      if (error.code === "PGRST202") return NextResponse.json({ ok: false, message: "Run migration 0053 first" });
      console.error(`${fn} failed`, error);
      return NextResponse.json({ ok: false, message: "Server error: try again" }, { status: 500 });
    }
    return NextResponse.json(data as RpcResult);
  }

  switch (body.action) {
    case "subscribe":
      if (!pushReady) return NextResponse.json({ ok: false, message: "Alerts aren't set up yet: tell the supervisor" });
      return rpc("kit_push_subscribe", {
        p_email: email,
        p_endpoint: body.endpoint,
        p_p256dh: body.keys.p256dh,
        p_auth: body.keys.auth,
        p_app: body.app,
        p_device: body.device ?? null,
      });

    case "unsubscribe":
      return rpc("kit_push_unsubscribe", { p_endpoint: body.endpoint });

    case "test": {
      if (!pushReady) return NextResponse.json({ ok: false, message: "Alerts aren't set up yet: tell the supervisor" });
      const { sent, total } = await sendTestRing(email, body.endpoint);
      if (total === 0) return NextResponse.json({ ok: false, message: "Turn alerts on first" });
      if (sent === 0) return NextResponse.json({ ok: false, message: "The ring didn't go through: turn alerts off and on again" });
      return NextResponse.json({ ok: true, message: "Sent: it rings in a moment", sent });
    }

    case "seen": {
      const refusal = await alertRefusal(body.alertId, session.role, session.desk);
      if (refusal) return NextResponse.json({ ok: false, message: refusal });
      return rpc("kit_alert_seen", { p_alert: body.alertId, p_actor: email, p_label: seenLabel(session) });
    }
  }
}
