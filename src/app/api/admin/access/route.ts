import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { ALLOWLIST_TAG, getAdminSession, LEVELS_TAG } from "@/lib/admin-auth";
import { createServiceClient } from "@/lib/supabase/server";
import { accessSig, PAGE_KEYS } from "@/lib/access";

export const runtime = "nodejs";

/*
 * Configuration → Access (0058; docs/access-management-design.md sections 4–5). Admins only, whatever a level says;
 * each 0058 function checks the actor again against the table, under a lock on the admin rows. The actor is always
 * the session's email, never the body. Answers are the function's {ok, message} (200), refusals in its words. A
 * change clears the allowlist and level caches at once, so it applies on the person's next request.
 */

const email = z.string().trim().toLowerCase().max(200);
/** null = Admin. */
const level = z.uuid().nullable();
const levelBody = z.object({
  id: z.uuid().nullable(),
  name: z.string().trim().min(1, "A level name is 1 to 30 characters").max(30, "A level name is 1 to 30 characters"),
  contact: z.boolean(),
  pages: z.partialRecord(z.enum(PAGE_KEYS), z.enum(["view", "edit"])),
});
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("user-add"), email: email.pipe(z.email("Type the email they sign in with (Google)")), level }),
  z.object({ action: z.literal("user-set"), email, level }),
  z.object({ action: z.literal("user-remove"), email }),
  z.object({ action: z.literal("levels-save"), levels: z.array(levelBody).min(1).max(30) }),
  z.object({ action: z.literal("level-delete"), levelId: z.uuid() }),
]);

/**
 * The signed-in user's access fingerprint (`accessSig`), for the admin shell to tell after a click whether its level
 * changed (then it refreshes the layout). Any signed-in user: it says nothing they can't already see. 401 when the
 * session is gone, which the shell also answers with a refresh (the layout then sends them to sign in).
 */
export async function GET() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ sig: null }, { status: 401, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ sig: accessSig(session) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized", message: "Unauthorized" }, { status: 401 });
  if (!session.authorized) {
    const message = "Only admins can change access";
    return NextResponse.json({ ok: false, error: message, message }, { status: 403 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Invalid input";
    return NextResponse.json({ ok: false, error: message, message }, { status: 400 });
  }
  const body = parsed.data;
  const actor = session.email.toLowerCase();

  const [fn, args]: [string, Record<string, unknown>] = (() => {
    switch (body.action) {
      case "user-add":
        return ["access_user_add", { p_actor: actor, p_email: body.email, p_level: body.level }];
      case "user-set":
        return ["access_user_set", { p_actor: actor, p_email: body.email, p_level: body.level }];
      case "user-remove":
        return ["access_user_remove", { p_actor: actor, p_email: body.email }];
      case "levels-save":
        return ["access_levels_save", { p_actor: actor, p_levels: body.levels }];
      case "level-delete":
        return ["access_level_delete", { p_actor: actor, p_level: body.levelId }];
    }
  })();

  const { data, error } = await createServiceClient().rpc(fn, args);
  if (error) {
    console.error(`${fn} failed`, error);
    return NextResponse.json({ ok: false, error: "Server error: try again", message: "Server error: try again" }, { status: 500 });
  }
  const result = data as { ok: boolean; message: string };
  if (result.ok) {
    revalidateTag(ALLOWLIST_TAG, { expire: 0 });
    revalidateTag(LEVELS_TAG, { expire: 0 });
  }
  return NextResponse.json(result);
}
