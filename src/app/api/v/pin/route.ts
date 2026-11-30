import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSession } from "@/lib/admin-auth";
import { createServerAuthClient } from "@/lib/supabase/server-auth";
import { createServiceClient } from "@/lib/supabase/server";
import { volunteerUserId, weakPinReason } from "@/lib/volunteer-account";

export const runtime = "nodejs";

/*
 * A volunteer sets their own PIN: required on first sign-in and after an admin reset (the account's
 * app_metadata.pin_must_change, which only the service role can write). Signed-in PIN accounts only.
 * Afterwards the session is refreshed so the new token no longer carries the flag.
 */

const bodySchema = z.object({ pin: z.string() });

export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session || !volunteerUserId(session.email)) {
    return NextResponse.json({ error: "Sign in with your user ID first" }, { status: 401 });
  }
  if (!session.role) return NextResponse.json({ error: "You're not on the volunteer list" }, { status: 403 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const weak = weakPinReason(parsed.data.pin);
  if (weak) return NextResponse.json({ error: weak }, { status: 400 });

  const authClient = await createServerAuthClient();
  const { data } = await authClient.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return NextResponse.json({ error: "Sign in again" }, { status: 401 });

  const { error } = await createServiceClient().auth.admin.updateUserById(userId, {
    password: parsed.data.pin,
    app_metadata: { pin_must_change: false },
  });
  if (error) {
    console.error("volunteer PIN change failed", error);
    return NextResponse.json({ error: "Couldn't save your PIN: try again" }, { status: 500 });
  }

  // Changing the password revokes the account's sessions, so sign in again with the new PIN: a fresh
  // session, without the flag, written to the response cookies. If that fails, the PIN is saved
  // anyway: the volunteer just signs in with it.
  const { error: signInError } = await authClient.auth.signInWithPassword({ email: session.email, password: parsed.data.pin });
  if (signInError) {
    console.error("sign-in after PIN change failed", signInError);
    await authClient.auth.signOut({ scope: "local" });
    return NextResponse.json({ ok: true, signInAgain: true });
  }
  return NextResponse.json({ ok: true });
}
