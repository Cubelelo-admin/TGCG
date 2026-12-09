import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSession } from "@/lib/admin-auth";
import { createServiceClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/*
 * Switch a race category on or off for the public registration form (0052). Admins only.
 * Off = "Not available / उपलब्ध नहीं" on /register and refused by /api/register. Bulk import, Other registrations,
 * the edit screen and payments for registrations already made ignore it. Records who switched it and when.
 * Hidden categories are never on the form: only the child one has a switch (its Add Child Runner button).
 */

const bodySchema = z.object({
  categoryId: z.string().uuid(),
  open: z.boolean(),
});

export async function POST(req: Request) {
  const session = await getAdminSession();
  if (!session?.authorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { categoryId, open } = parsed.data;

  const supabase = createServiceClient();
  const { data: cat, error: catError } = await supabase
    .from("ticket_categories")
    .select("hidden_from_picker, bib_fixed_label")
    .eq("id", categoryId)
    .maybeSingle();
  if (catError) {
    console.error("category switch: read failed", catError);
    return NextResponse.json({ error: "Couldn't save: try again" }, { status: 500 });
  }
  if (!cat) return NextResponse.json({ error: "Category not found" }, { status: 404 });
  if (cat.hidden_from_picker && cat.bib_fixed_label !== "SUPERHERO") {
    return NextResponse.json({ error: "This category is never on the registration form" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("ticket_categories")
    .update({
      public_open: open,
      public_open_changed_by: session.email,
      public_open_changed_at: new Date().toISOString(),
    })
    .eq("id", categoryId)
    .select("id, name, public_open, public_open_changed_by, public_open_changed_at")
    .maybeSingle();

  if (error) {
    console.error("category switch failed", error);
    const missing = /public_open/.test(error.message ?? "");
    return NextResponse.json(
      { error: missing ? "Run migration 0052 first" : "Couldn't save: try again" },
      { status: 500 }
    );
  }
  if (!data) return NextResponse.json({ error: "Category not found" }, { status: 404 });

  return NextResponse.json({
    ok: true,
    message: `${data.name}: ${data.public_open ? "open on the registration form" : "Not available on the registration form"}`,
    category: data,
  });
}
