import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { ALLOWLIST_TAG, isVolunteer, requireApiPage, VOLUNTEER_ROLES, type AdminRole } from "@/lib/admin-auth";
import { getAdminEvent } from "@/lib/admin-event";
import { listStations, type ExpoKind } from "@/lib/expo";
import { PICKER_ITEMS } from "@/lib/corporate-shared";
import { hasPracticeScript } from "@/lib/practice-shared";
import { createServiceClient } from "@/lib/supabase/server";
import { PIN_PATTERN, USER_ID_PATTERN, USER_ID_RULE, volunteerEmail, volunteerUserId } from "@/lib/volunteer-account";
import { deleteAccount, setAdminPin } from "@/lib/volunteer-auth-admin";

export const runtime = "nodejs";

/*
 * Volunteers on admin_allowlist (desk | picker | handover | restock, 0031; inbound | print, 0046) and what the admin assigns
 * them (0033): a desk volunteer's desk, a picker's items. Configuration Edit (admins, and staff whose level has Edit on
 * Configuration; 0058). Dashboard users (admin, staff) are never created, changed or removed here: they are on
 * Configuration → Access, so nobody can lock an organiser out from this screen.
 *
 * Volunteers sign in with a user ID + PIN (src/lib/volunteer-account.ts). `create` makes the account
 * with the admin's first PIN and adds it to the allowlist; `reset_pin` gives it a new admin PIN. Both
 * make the volunteer choose their own PIN at the next sign-in. Rows are keyed by the account's
 * internal email, which the admin screen never shows.
 *
 * `set` keeps a desk only on a desk row and items only on a picker row: a role change clears the
 * other. A desk or items left out of the request keep their value while the role stays the same.
 * superUser (0038): any volunteer can also be a super user (special tasks). Left out = unchanged.
 *
 * `create` with `replaces` re-adds an old Google volunteer under a user ID: once the new account is
 * saved, the old Google row is removed (it can't sign in any more). Only a volunteer row that isn't a
 * user-ID account can be replaced; one already gone is fine.
 *
 * `practice_reset` (0059) clears the volunteer's finished practice for their current role: the practice comes back on
 * their phone. `remove` also clears their practice records.
 */

// Picker items (0047, choice E): BIB, T-shirt, Bag, Bottle, Napkin, Bib clips. "pack" from an old screen is dropped.
const ITEMS: readonly ExpoKind[] = PICKER_ITEMS;
const role = z.enum(["desk", "picker", "handover", "restock", "inbound", "kits", "print", "tv"]);
const desk = z.string().trim().min(1).max(10).nullable().optional();
const items = z.array(z.enum(["bib", "tshirt", "pack", "bag", "bottle", "napkin", "clip"])).max(7).optional();
const superUser = z.boolean().optional();
const pin = z.string().regex(PIN_PATTERN, "The PIN must be exactly 6 digits");
// Rows are addressed by their stored email: an internal PIN-account email, or an old Google one.
const email = z.string().trim().toLowerCase().email().max(200);
const bodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    userId: z.string().trim().toLowerCase().regex(USER_ID_PATTERN, `User ID: ${USER_ID_RULE}`),
    pin,
    role,
    desk,
    items,
    superUser,
    replaces: email.optional(),
  }),
  z.object({ action: z.literal("set"), email, role, desk, items, superUser }),
  z.object({ action: z.literal("reset_pin"), email, pin }),
  z.object({ action: z.literal("remove"), email }),
  z.object({ action: z.literal("practice_reset"), email }),
]);

type Existing = { role: string; desk: string | null; picker_items: string[] | null };
type Service = ReturnType<typeof createServiceClient>;

/** Brings a picker's kit_pickers rows in line with their items (0033). No items = paused. */
async function syncPicker(supabase: Service, address: string, items: ExpoKind[]): Promise<boolean> {
  const { error } = await supabase.rpc("kit_picker_items_changed", { p_email: address, p_items: items });
  if (error) console.error("kit_picker_items_changed failed", error);
  return !error;
}

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

export async function POST(request: Request) {
  const gate = await requireApiPage("configuration", "edit");
  if (gate.refusal) return gate.refusal;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid input", 400);
  const body = parsed.data;
  const supabase = createServiceClient();
  const address = body.action === "create" ? volunteerEmail(body.userId) : body.email;

  const { data, error: readError } = await supabase
    .from("admin_allowlist")
    .select("role, desk, picker_items")
    .eq("email", address)
    .maybeSingle();
  if (readError) {
    console.error("volunteers read failed", readError);
    return fail("Could not read the allowlist", 500);
  }
  const existing = data as Existing | null;
  if (existing && !isVolunteer(existing.role as AdminRole)) return fail("That email is a dashboard user: change it on Configuration → Access", 409);
  const wasPicker = existing?.role === "picker";

  if (body.action === "create" && existing) return fail(`User ID ${body.userId} is already taken`, 409);

  // Re-add: the row being replaced must be an old Google volunteer (checked before anything is created).
  let replaced: Existing | null = null;
  if (body.action === "create" && body.replaces) {
    if (volunteerUserId(body.replaces)) return fail("Only an old Google sign-in can be replaced", 400);
    const { data: old, error: oldError } = await supabase
      .from("admin_allowlist")
      .select("role, desk, picker_items")
      .eq("email", body.replaces)
      .maybeSingle();
    if (oldError) {
      console.error("volunteers read (replaces) failed", oldError);
      return fail("Could not read the allowlist", 500);
    }
    replaced = old as Existing | null;
    if (replaced && !isVolunteer(replaced.role as AdminRole)) return fail("That email is a dashboard user: change it on Configuration → Access", 409);
  }
  if ((body.action === "set" || body.action === "reset_pin") && !existing) return fail("That volunteer no longer exists", 404);

  if (body.action === "practice_reset") {
    if (!existing) return fail("That volunteer no longer exists", 404);
    if (!hasPracticeScript(existing.role)) return fail("Their role has no practice run yet", 400);
    const { data: cleared, error } = await supabase.rpc("kit_practice_reset", { p_email: address, p_role: existing.role });
    if (error || !(cleared as { ok?: boolean } | null)?.ok) {
      console.error("kit_practice_reset failed", error ?? cleared);
      return fail("Couldn't clear the practice: try again", 500);
    }
    return NextResponse.json({ ok: true });
  }

  if (body.action === "reset_pin") {
    if (!volunteerUserId(address)) return fail("This volunteer used Google sign-in: remove them and add them again with a user ID", 400);
    try {
      await setAdminPin(supabase, address, body.pin);
    } catch (err) {
      console.error("volunteer PIN reset failed", err);
      return fail("Couldn't reset the PIN: try again", 500);
    }
    return NextResponse.json({ ok: true });
  }

  if (body.action === "create" || body.action === "set") {
    const sameRole = existing?.role === body.role;
    const deskValue =
      body.role !== "desk" ? null : body.desk !== undefined ? body.desk : sameRole ? (existing?.desk ?? null) : null;
    const wanted: readonly string[] =
      body.role !== "picker" ? [] : body.items !== undefined ? body.items : sameRole ? (existing?.picker_items ?? []) : [];
    const pickerItems = ITEMS.filter((k) => wanted.includes(k));

    // A newly chosen desk must be one of the current event's desks (kit_pigeonholes stations).
    if (body.role === "desk" && body.desk) {
      const { event } = await getAdminEvent();
      const stations = event ? await listStations(event.id) : [];
      if (!stations.includes(body.desk)) return fail(`Desk ${body.desk} isn't set up for this event`, 400);
    }

    // The sign-in account first: an allowlist row with no way to sign in would be useless.
    if (body.action === "create") {
      try {
        await setAdminPin(supabase, address, body.pin);
      } catch (err) {
        console.error("volunteer account create failed", err);
        return fail("Couldn't create the sign-in account: try again", 500);
      }
    }

    const { error } = await supabase
      .from("admin_allowlist")
      .upsert({
        email: address,
        role: body.role,
        desk: deskValue,
        picker_items: pickerItems,
        // Left out of a `set` = unchanged (an upsert only writes the columns it is given).
        ...(body.superUser !== undefined ? { super_user: body.superUser } : body.action === "create" ? { super_user: false } : {}),
      });
    if (error) {
      console.error("volunteers upsert failed", error);
      return fail("Save failed", 500);
    }

    // Their phone follows at once: the next offer uses the new items; none left = paused.
    if ((wasPicker || body.role === "picker") && !(await syncPicker(supabase, address, pickerItems))) {
      revalidateTag(ALLOWLIST_TAG, { expire: 0 });
      return fail("Saved, but the picker's screen wasn't updated: save it again", 500);
    }

    // Re-add done: the old Google row goes. The new account already works, so a failure here is a warning.
    if (body.action === "create" && body.replaces && replaced) {
      const { error: oldDelete } = await supabase
        .from("admin_allowlist")
        .delete()
        .eq("email", body.replaces)
        .in("role", [...VOLUNTEER_ROLES]);
      if (oldDelete) console.error("volunteers delete (replaces) failed", oldDelete);
      else if (replaced.role === "picker") await syncPicker(supabase, body.replaces, []);
      revalidateTag(ALLOWLIST_TAG, { expire: 0 });
      return NextResponse.json({
        ok: true,
        ...(oldDelete ? { warning: "Added, but the old Google entry couldn't be removed: remove it on Old Google sign-ins" } : {}),
      });
    }
  } else {
    if (!existing) return NextResponse.json({ ok: true });
    const { error } = await supabase.from("admin_allowlist").delete().eq("email", address).in("role", [...VOLUNTEER_ROLES]);
    if (error) {
      console.error("volunteers delete failed", error);
      return fail("Remove failed", 500);
    }
    // A removed picker is paused; an offer on their screen goes to someone else.
    if (wasPicker) await syncPicker(supabase, address, []);
    // Their practice records go too (0059), so a reused user ID starts fresh. Not fatal.
    const { error: practiceError } = await supabase.from("kit_practice").delete().eq("email", address);
    if (practiceError && practiceError.code !== "42P01" && practiceError.code !== "PGRST205") {
      console.error("kit_practice delete failed", practiceError);
    }
    // Their PIN stops working too. Not fatal: off the allowlist they're already locked out.
    if (volunteerUserId(address)) {
      await deleteAccount(supabase, address).catch((err) => console.error("volunteer account delete failed", err));
    }
  }

  // Drop the cached role and assignment now (not after up to 60 s), so a change reaches the
  // volunteer on their next request and a removal locks them out.
  revalidateTag(ALLOWLIST_TAG, { expire: 0 });
  return NextResponse.json({ ok: true });
}
