import { NextResponse, after } from "next/server";
import { z } from "zod";
import { getAdminSession } from "@/lib/admin-auth";
import { createServiceClient } from "@/lib/supabase/server";
import { GENDERS, TSHIRT_SIZES, phoneRegex } from "@/lib/registration-schema";
import { notifyGroupPaid } from "@/lib/notify";

export const runtime = "nodejs";

/*
 * Other Registrations (0038, docs/remarks-and-other-registrations-design.md): an admin registers one or
 * more people straight from the backend — guests, crew, pacers. Every field is optional. They are one
 * group with a booking code, saved already paid at ₹0 with payment_method 'other':
 *  - inserting as paid fires the registration-code and BIB triggers but not the sold-count trigger
 *    (UPDATE only), so no race seat is used and nothing counts as a sale;
 *  - set_bib_number gives them the 30000 series (30001+; 0054, was 70001+) whatever the category, and no BIB when BIB is unticked;
 *    a category with a fixed label comes first: the child category's SUPERHERO;
 *  - the three ticks (kit_bib / kit_tshirt / kit_bag) decide what goes into their kit order;
 *  - 0049 (choice M): the event's child category (bib_fixed_label SUPERHERO, hidden from the picker) can be chosen.
 *    A child gets no T-shirt and no bag: size null, kit_tshirt and kit_bag false, and a phone or gender sent is
 *    ignored. BIB ticked = a SUPERHERO BIB in their kit; unticked = nothing to collect;
 *  - remarks go through admin_set_remarks, like the edit dialog.
 * The WhatsApp confirmation (the same as bulk import's) is optional and goes after the response.
 */

const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal(""));

const personSchema = z.object({
  fullName: optionalText(120),
  phone: z.string().trim().regex(phoneRegex, "Enter a valid 10-digit mobile number").optional().or(z.literal("")),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").optional().or(z.literal("")),
  gender: z.enum(GENDERS).optional().or(z.literal("")),
  tshirtSize: z.enum(TSHIRT_SIZES).optional().or(z.literal("")),
  ticketCategoryId: z.string().uuid().nullable().optional(),
  kitBib: z.boolean(),
  kitTshirt: z.boolean(),
  kitBag: z.boolean(),
  specialRemark: z.string().trim().max(500, "A remark is at most 500 characters").optional(),
  deskRemark: z.string().trim().max(500, "A remark is at most 500 characters").optional(),
});

const bodySchema = z.object({
  eventId: z.string().uuid(),
  people: z.array(personSchema).min(1, "Add at least one person").max(20, "At most 20 people per form"),
  sendWhatsApp: z.boolean(),
});

export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session?.authorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const who = typeof issue?.path[1] === "number" ? `Person ${issue.path[1] + 1}: ` : "";
    return NextResponse.json({ error: `${who}${issue?.message ?? "Invalid input"}` }, { status: 400 });
  }
  const { eventId, people, sendWhatsApp } = parsed.data;
  const supabase = createServiceClient();

  // The event comes from the browser (the one selected when the form was opened), like bulk import.
  const { data: event } = await supabase.from("events").select("id").eq("id", eventId).maybeSingle();
  if (!event) return NextResponse.json({ error: "Event not found" }, { status: 400 });

  // A chosen category must be one of this event's race categories, or its child category (0049: the one whose fixed
  // BIB label is SUPERHERO; other hidden categories stay out).
  const chosen = [...new Set(people.map((p) => p.ticketCategoryId).filter((id): id is string => Boolean(id)))];
  const childCategories = new Set<string>();
  if (chosen.length) {
    const { data: cats, error: catError } = await supabase
      .from("ticket_categories")
      .select("id, hidden_from_picker, bib_fixed_label")
      .eq("event_id", event.id)
      .in("id", chosen);
    if (catError) console.error("other registration: categories read failed", catError);
    const usable = ((cats ?? []) as { id: string; hidden_from_picker: boolean; bib_fixed_label: string | null }[]).filter(
      (c) => !c.hidden_from_picker || c.bib_fixed_label === "SUPERHERO"
    );
    if (usable.length !== chosen.length) {
      return NextResponse.json({ error: "A chosen category isn't one of this event's races" }, { status: 400 });
    }
    for (const c of usable) if (c.bib_fixed_label === "SUPERHERO") childCategories.add(c.id);
  }
  /** A child runner (0049, choice M): only the name, email, remarks and the BIB tick count. */
  const isChild = (p: (typeof people)[number]) => Boolean(p.ticketCategoryId && childCategories.has(p.ticketCategoryId));
  let otherCategory: string | null = null;
  if (people.some((p) => !p.ticketCategoryId)) {
    const { data, error } = await supabase.rpc("admin_other_category", { p_event_id: event.id });
    if (error || !data) {
      console.error("admin_other_category failed", error);
      return NextResponse.json({ error: "Could not set up the Other category: is migration 0038 applied?" }, { status: 500 });
    }
    otherCategory = data as string;
  }

  const firstName = people.find((p) => p.fullName)?.fullName ?? null;
  const { data: group, error: groupError } = await supabase
    .from("registration_groups")
    .insert({
      event_id: event.id,
      organizer_full_name: firstName ?? "Other registration",
      organizer_email: people.find((p) => p.email)?.email || null,
      attendee_count: people.length,
      amount_total_inr: 0,
    })
    .select("id")
    .single();
  if (groupError || !group) {
    console.error("other registration: group insert failed", groupError);
    return NextResponse.json({ error: "Could not create the group" }, { status: 500 });
  }

  const rows = people.map((p, i) => ({
    event_id: event.id,
    ticket_category_id: p.ticketCategoryId || otherCategory,
    group_id: group.id,
    amount_inr: 0,
    payment_status: "paid",
    payment_method: "other",
    full_name: p.fullName || `Guest ${i + 1}`,
    email: p.email || null,
    phone: isChild(p) ? null : p.phone || null,
    gender: isChild(p) ? null : p.gender || null,
    tshirt_size: isChild(p) ? null : p.tshirtSize || null,
    kit_bib: p.kitBib,
    kit_tshirt: isChild(p) ? false : p.kitTshirt,
    kit_bag: isChild(p) ? false : p.kitBag,
    kit_channel: "expo",
    // No POC: poc_name is the company / group a runner belongs to (Corporate page rows, corporate orders, POC reports),
    // so the admin's name here made every Other batch look like a company.
    poc_name: null,
    accepted_waiver: true,
    accepted_rules: true,
  }));
  const { data: inserted, error: insertError } = await supabase
    .from("registrations")
    .insert(rows)
    .select("id, full_name, bib_number, registration_code, created_at");
  if (insertError || !inserted) {
    console.error("other registration: insert failed", insertError);
    // Nothing usable was saved: drop the empty group.
    await supabase.from("registration_groups").delete().eq("id", group.id);
    return NextResponse.json({ error: "Could not save the registrations" }, { status: 500 });
  }

  const { error: codeError } = await supabase.rpc("assign_booking_code", { p_group_id: group.id });
  if (codeError) console.error("other registration: assign_booking_code failed", group.id, codeError);

  // Remarks: same function as the edit dialog (who / when recorded). Rows come back in insert order.
  const warnings: string[] = [];
  await Promise.all(
    people.map(async (p, i) => {
      if (!p.specialRemark && !p.deskRemark) return;
      const { data, error } = await supabase.rpc("admin_set_remarks", {
        p_reg: inserted[i].id,
        p_special: p.specialRemark ?? "",
        p_desk: p.deskRemark ?? "",
        p_admin: session.email,
      });
      if (error || !(data as { ok?: boolean } | null)?.ok) {
        console.error("other registration: admin_set_remarks failed", inserted[i].id, error ?? data);
        warnings.push(`${inserted[i].full_name}: remarks not saved, add them in Edit`);
      }
    })
  );

  const { data: groupRow } = await supabase.from("registration_groups").select("booking_code").eq("id", group.id).maybeSingle();

  if (sendWhatsApp && rows.some((r) => r.phone)) {
    after(() => notifyGroupPaid(group.id));
  }

  return NextResponse.json({
    ok: true,
    bookingCode: groupRow?.booking_code ?? null,
    people: inserted.map((r) => ({ name: r.full_name, bib: r.bib_number, registrationCode: r.registration_code })),
    warnings,
  });
}
