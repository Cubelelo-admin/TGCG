import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSession } from "@/lib/admin-auth";
import { createServiceClient } from "@/lib/supabase/server";
import {
  aadharRegex,
  bankAccountRegex,
  GENDERS,
  ifscRegex,
  panRegex,
  phoneRegex,
  TSHIRT_SIZES,
  validateKycRequired,
} from "@/lib/registration-schema";
import { MANUAL_PAYMENT_MODES } from "@/lib/manual-payment";
import { lockMessage } from "@/lib/kit-lock";

export const runtime = "nodejs";

// email is optional for everyone now (the organizer-email step was removed
// from registration entirely — see RegisterFlow.tsx), not just Child Runner.
const baseUpdateSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").optional().or(z.literal("")),
  bibNumber: z
    .string()
    .trim()
    .max(20)
    .optional()
    .or(z.literal(""))
    .refine(
      (v) => !v || v === "SUPERHERO" || /^\d{5}$/.test(v),
      "BIB number must be 5 digits (or SUPERHERO for a child runner)"
    ),
  checkedIn: z.boolean(),
  ticketCategoryId: z.string().uuid().optional(),
  // Group POC (0021) — empty string clears it.
  pocName: z.string().trim().max(120).optional().or(z.literal("")),
  // Offline settlement of the price difference when a PAID registration
  // changes category (0024). amount is signed: + collected, - refunded.
  categoryAdjustment: z
    .object({
      amount: z.number().min(-1_000_000).max(1_000_000),
      mode: z.enum(MANUAL_PAYMENT_MODES),
      reference: z.string().trim().max(120).optional().or(z.literal("")),
      note: z.string().trim().max(500).optional().or(z.literal("")),
      pocName: z.string().trim().max(120).optional().or(z.literal("")),
    })
    .optional(),
  // Remarks and ticks (0038). Left out = unchanged; an empty remark clears it.
  specialRemark: z.string().trim().max(500, "A remark is at most 500 characters").optional(),
  deskRemark: z.string().trim().max(500, "A remark is at most 500 characters").optional(),
  kitBib: z.boolean().optional(),
  kitTshirt: z.boolean().optional(),
  kitBag: z.boolean().optional(),
});

// Empty string clears the field. These are optional here so an admin can
// save a half-complete pending registration while still collecting details
// on a call — completeness is enforced at manual-payment time instead (see
// missingRegistrationFields in lib/manual-payment.ts).
const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal(""));
const optionalMatch = (regex: RegExp, message: string) =>
  z.string().trim().toUpperCase().regex(regex, message).optional().or(z.literal(""));

// Child Runner never collects these (see 0014_child_runner.sql) — only
// accepted when editing a non-child registration.
const nonChildFieldsSchema = z.object({
  phone: z.string().regex(phoneRegex, "Enter a valid 10-digit mobile number"),
  gender: z.enum(GENDERS),
  city: z.string().trim().min(2, "City is required").max(80),
  tshirtSize: z.enum(TSHIRT_SIZES),
  dateOfBirth: z
    .string()
    .optional()
    .or(z.literal(""))
    .refine((v) => !v || !Number.isNaN(Date.parse(v)), "Enter a valid date of birth"),
  emergencyPhone: z
    .string()
    .regex(phoneRegex, "Enter a valid 10-digit emergency contact number")
    .optional()
    .or(z.literal("")),
  organization: optionalText(120),
  runningCommunity: optionalText(120),
  aadharNumber: optionalMatch(aadharRegex, "Enter a valid 12-digit Aadhar number"),
  bankNameLocation: optionalText(160),
  bankAccountNumber: optionalMatch(bankAccountRegex, "Enter a valid bank account number"),
  bankIfsc: optionalMatch(ifscRegex, "Enter a valid IFSC code"),
  panNumber: optionalMatch(panRegex, "Enter a valid PAN number"),
  acceptedTerms: z.boolean().optional(),
});

// Other Registrations (0038): every field optional, so the non-child fields may be left empty.
const otherFieldsSchema = nonChildFieldsSchema.extend({
  phone: z.string().regex(phoneRegex, "Enter a valid 10-digit mobile number").optional().or(z.literal("")),
  gender: z.enum(GENDERS).optional().or(z.literal("")),
  city: optionalText(80),
  tshirtSize: z.enum(TSHIRT_SIZES).optional().or(z.literal("")),
});

const EDITABLE_REGISTRATION_COLUMNS =
  "id, full_name, email, phone, gender, city, date_of_birth, tshirt_size, emergency_phone, organization, running_community, aadhar_number, bank_name_location, bank_account_number, bank_ifsc, pan_number, accepted_waiver, accepted_rules, bib_number, checked_in, poc_name, ticket_category_id, payment_status, payment_method, special_remark, special_remark_done_by, special_remark_done_at, desk_remark, kit_bib, kit_tshirt, kit_bag";

/** Full record for the edit dialog — fetched on open rather than shipping KYC fields for every listed row. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session?.authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("registrations")
    .select(EDITABLE_REGISTRATION_COLUMNS)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    console.error("admin registration fetch failed", error);
    return NextResponse.json({ error: "Could not load registration" }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Registration not found" }, { status: 404 });
  }
  return NextResponse.json({ registration: data });
}

type CurrentCategory = {
  group: string;
  hidden_from_picker: boolean;
  bib_prefix: string | null;
  bib_fixed_label: string | null;
  price_inr: number;
} | null;

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session?.authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const supabase = createServiceClient();

  const { data: current } = await supabase
    .from("registrations")
    .select(
      "id, event_id, ticket_category_id, payment_status, payment_method, special_remark, desk_remark, aadhar_number, bank_name_location, bank_account_number, bank_ifsc, ticket_categories(group, hidden_from_picker, bib_prefix, bib_fixed_label, price_inr)"
    )
    .eq("id", id)
    .maybeSingle();

  if (!current) {
    return NextResponse.json({ error: "Registration not found" }, { status: 404 });
  }

  const currentCategory = current.ticket_categories as unknown as CurrentCategory;
  // An Other Registration (0038) in the hidden "Other" category is not a child runner. 0049: a row in the child
  // category (fixed BIB label SUPERHERO) is one whatever its payment method: an Other Registration made there gets the
  // child's short form, and its category stays fixed.
  const isOther = current.payment_method === "other";
  const isChildRunner =
    currentCategory?.bib_fixed_label === "SUPERHERO" || ((currentCategory?.hidden_from_picker ?? false) && !isOther);

  const schema = isChildRunner
    ? baseUpdateSchema
    : baseUpdateSchema.extend((isOther ? otherFieldsSchema : nonChildFieldsSchema).shape);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  const data = parsed.data as z.infer<typeof baseUpdateSchema> & {
    phone?: string;
    gender?: (typeof GENDERS)[number] | "";
    city?: string;
    tshirtSize?: (typeof TSHIRT_SIZES)[number] | "";
  } & Partial<Omit<z.infer<typeof nonChildFieldsSchema>, "phone" | "gender" | "city" | "tshirtSize">>;

  const update: Record<string, unknown> = {
    full_name: data.fullName,
    email: data.email || null,
    checked_in: data.checkedIn,
  };
  if (data.pocName !== undefined) update.poc_name = data.pocName || null;

  if (data.kitBib !== undefined) update.kit_bib = data.kitBib;
  if (data.kitTshirt !== undefined) update.kit_tshirt = data.kitTshirt;
  if (data.kitBag !== undefined) update.kit_bag = data.kitBag;

  if (isOther) {
    if (data.phone !== undefined) update.phone = data.phone || null;
    if (data.gender !== undefined) update.gender = data.gender || null;
    if (data.city !== undefined) update.city = data.city || null;
    if (data.tshirtSize !== undefined) update.tshirt_size = data.tshirtSize || null;
  } else if (!isChildRunner) {
    update.phone = data.phone;
    update.gender = data.gender;
    update.city = data.city;
    update.tshirt_size = data.tshirtSize;
  }
  if (!isChildRunner) {
    // Only touch the extended fields when the client sent them, so an older
    // client (or any caller that only edits the basics) can't wipe them.
    if (data.dateOfBirth !== undefined) update.date_of_birth = data.dateOfBirth || null;
    if (data.emergencyPhone !== undefined) update.emergency_phone = data.emergencyPhone || null;
    if (data.organization !== undefined) update.organization = data.organization || null;
    if (data.runningCommunity !== undefined) update.running_community = data.runningCommunity || null;
    if (data.aadharNumber !== undefined) update.aadhar_number = data.aadharNumber || null;
    if (data.bankNameLocation !== undefined) update.bank_name_location = data.bankNameLocation || null;
    if (data.bankAccountNumber !== undefined) update.bank_account_number = data.bankAccountNumber || null;
    if (data.bankIfsc !== undefined) update.bank_ifsc = data.bankIfsc || null;
    if (data.panNumber !== undefined) update.pan_number = data.panNumber || null;
  }
  if (data.acceptedTerms !== undefined) {
    update.accepted_waiver = data.acceptedTerms;
    update.accepted_rules = data.acceptedTerms;
  }

  type Adjustment = {
    amount: number;
    mode: string | null;
    reference: string | null;
    note: string | null;
    poc: string | null;
  };
  let categoryChange: { newCategoryId: string; resetBib: boolean; toChild: boolean; adjustment: Adjustment } | null = null;

  if (data.ticketCategoryId && data.ticketCategoryId !== current.ticket_category_id) {
    if (isChildRunner) {
      return NextResponse.json({ error: "Child Runner's category can't be changed" }, { status: 400 });
    }

    const { data: newCategory } = await supabase
      .from("ticket_categories")
      .select(
        "id, event_id, name, group, hidden_from_picker, bib_prefix, bib_fixed_label, is_active, requires_kyc, price_inr"
      )
      .eq("id", data.ticketCategoryId)
      .maybeSingle();

    if (!newCategory || !newCategory.is_active || newCategory.event_id !== current.event_id) {
      return NextResponse.json({ error: "Selected category is not available" }, { status: 400 });
    }
    // 9 Dec 2026: a runner may move INTO the child category (fixed BIB label SUPERHERO, 0049), e.g. a child booked
    // as an adult. The BIB resets to SUPERHERO and the kit becomes the SUPERHERO BIB only (kit_default_items goes by
    // the BIB); the T-shirt and bag ticks are cleared once the change is in. Other hidden categories stay out; out of
    // the child category stays refused above (an adult needs the fields a child never gave).
    const toChild = newCategory.bib_fixed_label === "SUPERHERO";
    if (newCategory.hidden_from_picker && !toChild) {
      return NextResponse.json({ error: "Selected category is not available" }, { status: 400 });
    }
    if (toChild && isOther) {
      // An Other Registration keeps its 3xxxx BIB whatever the category (0054), so it would never get SUPERHERO.
      return NextResponse.json(
        { error: "An Other Registration can't move into Child Runner: add the child on the Other form instead" },
        { status: 400 }
      );
    }
    // Competitive <-> non-competitive is allowed (0024); for a paid
    // registration the price difference is settled offline and recorded.

    const isPaid = current.payment_status === "paid";

    // Moving a paid runner into a prize-money category skips the checkout
    // that normally enforces KYC, so enforce it here. (Unpaid rows get the
    // same check at mark-paid time — see missingRegistrationFields.)
    if (isPaid && newCategory.requires_kyc && !isOther) {
      const pick = (sent: string | undefined, stored: string | null) => (sent !== undefined ? sent : (stored ?? ""));
      const kycError = validateKycRequired(
        {
          aadharNumber: pick(data.aadharNumber, current.aadhar_number),
          bankNameLocation: pick(data.bankNameLocation, current.bank_name_location),
          bankAccountNumber: pick(data.bankAccountNumber, current.bank_account_number),
          bankIfsc: pick(data.bankIfsc, current.bank_ifsc),
        },
        true
      );
      if (kycError) {
        return NextResponse.json({ error: `${newCategory.name}: ${kycError}` }, { status: 400 });
      }
    }

    // The price difference always comes from the catalog, never the client.
    const priceDiff = Number(newCategory.price_inr) - Number(currentCategory?.price_inr ?? 0);
    let adjustment: Adjustment = { amount: 0, mode: null, reference: null, note: null, poc: null };

    // Other Registrations are ₹0 and never settle a price difference.
    if (isPaid && !isOther) {
      const adj = data.categoryAdjustment;
      if (priceDiff !== 0) {
        if (!adj) {
          return NextResponse.json(
            { error: "Record how the price difference was settled (amount, mode and POC)" },
            { status: 400 }
          );
        }
        if (!adj.pocName) {
          return NextResponse.json({ error: "POC name is required for the price difference" }, { status: 400 });
        }
        if ((adj.mode === "upi" || adj.mode === "bank_transfer") && !adj.reference) {
          return NextResponse.json(
            { error: "Transaction / UTR reference is required for UPI and bank transfers" },
            { status: 400 }
          );
        }
        // Collected for an upgrade, refunded for a downgrade — never the wrong way round.
        if ((priceDiff > 0 && adj.amount < 0) || (priceDiff < 0 && adj.amount > 0)) {
          return NextResponse.json(
            { error: priceDiff > 0 ? "Upgrade: enter the amount collected" : "Downgrade: enter the amount refunded" },
            { status: 400 }
          );
        }
      }
      if (adj) {
        adjustment = {
          amount: priceDiff === 0 ? 0 : adj.amount,
          mode: priceDiff === 0 ? null : adj.mode,
          reference: adj.reference || null,
          note: adj.note || null,
          poc: adj.pocName || null,
        };
      }
    }

    // Different distance/pool — the old BIB no longer matches. The RPC
    // clears it so the set_bib_number trigger reassigns one from the new
    // category's pool on the same UPDATE, instead of leaving a BIB drawn from
    // the wrong distance's pool on the ticket. The old number goes back into
    // bib_released and is reissued to the next runner of that distance
    // (0020_reuse_retired_bibs.sql).
    // Other Registrations keep their 3xxxx BIB (0054; 7xxxx before) whatever the category (0038).
    const resetBib =
      !isOther &&
      (newCategory.bib_prefix !== currentCategory?.bib_prefix ||
        newCategory.bib_fixed_label !== currentCategory?.bib_fixed_label);

    categoryChange = { newCategoryId: newCategory.id, resetBib, toChild, adjustment };
  }

  // When the category change re-issues the BIB, leave bib_number to the RPC. Left out = unchanged (like the
  // fields above): writing null would clear an unpaid runner's BIB, or release and redraw a paid runner's.
  if (data.bibNumber !== undefined && !categoryChange?.resetBib) update.bib_number = data.bibNumber || null;

  const { error } = await supabase.from("registrations").update(update).eq("id", id);

  if (error) {
    // A runner in a corporate order (0047): the lock's words, as a 409.
    const lock = lockMessage(error);
    if (lock) return NextResponse.json({ ok: false, error: lock, message: lock }, { status: 409 });
    // 23505 = unique_violation — the partial unique index on bib_number
    // (see 0016_bib_number.sql) rejects a duplicate here, so a re-alloted or
    // manually-typed BIB can never collide with one already assigned.
    if (error.code === "23505") {
      return NextResponse.json(
        { error: "That BIB number is already assigned to another registration." },
        { status: 409 }
      );
    }
    console.error("admin registration update failed", error);
    return NextResponse.json({ error: "Update failed" }, { status: 500 });
  }

  if (categoryChange) {
    // Category + BIB re-issue + money trail, in one transaction (0024).
    const { error: changeError } = await supabase.rpc("admin_change_category", {
      p_id: id,
      p_expected_category: current.ticket_category_id,
      p_new_category: categoryChange.newCategoryId,
      p_reset_bib: categoryChange.resetBib,
      p_amount: categoryChange.adjustment.amount,
      p_mode: categoryChange.adjustment.mode,
      p_ref: categoryChange.adjustment.reference,
      p_note: categoryChange.adjustment.note,
      p_poc: categoryChange.adjustment.poc,
      p_admin: session.email,
    });
    if (changeError) {
      const lock = lockMessage(changeError);
      if (lock) return NextResponse.json({ ok: false, error: lock, message: lock }, { status: 409 });
      console.error("admin_change_category failed", id, changeError);
      const concurrent = changeError.message?.includes("category_changed_concurrently");
      return NextResponse.json(
        {
          error: concurrent
            ? "Someone else changed this registration's category just now — refresh and try again."
            : "Other details were saved, but the category change failed. Try again.",
        },
        { status: concurrent ? 409 : 500 }
      );
    }
    // Into the child category: no T-shirt and no bag, as a child made on the Other form (0049).
    if (categoryChange.toChild) {
      const { error: kitError } = await supabase
        .from("registrations")
        .update({ kit_tshirt: false, kit_bag: false })
        .eq("id", id);
      if (kitError) console.error("child kit ticks failed", id, kitError);
    }
  }

  // Remarks (0038): through admin_set_remarks, which records who/when and puts a changed special
  // remark on the runner's open order. Its message tells the admin what happened to the order.
  let message: string | null = null;
  if (data.specialRemark !== undefined || data.deskRemark !== undefined) {
    const { data: res, error: remarkError } = await supabase.rpc("admin_set_remarks", {
      p_reg: id,
      p_special: data.specialRemark !== undefined ? data.specialRemark : current.special_remark,
      p_desk: data.deskRemark !== undefined ? data.deskRemark : current.desk_remark,
      p_admin: session.email,
    });
    const result = res as { ok: boolean; message?: string } | null;
    if (remarkError || !result?.ok) {
      if (remarkError) console.error("admin_set_remarks failed", id, remarkError);
      return NextResponse.json(
        { error: `Other details were saved, but the remarks weren't: ${result?.message ?? "try again"}` },
        { status: remarkError ? 500 : 400 }
      );
    }
    if (result.message && result.message !== "Remarks saved" && result.message !== "No change") message = result.message;
  }

  return NextResponse.json({ ok: true, message });
}

const deleteSchema = z.object({ reason: z.string().trim().min(3, "Give a reason (at least 3 characters)").max(300) });

/**
 * Delete a registration (0036): it moves to registrations_deleted, its BIB goes back into the pool for
 * the next registration in that distance, and its amount drops out of every channel total. No refund
 * is sent. Refused when the kit was collected or the runner is in an active kit order.
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session?.authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = deleteSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }

  const { id } = await params;
  const supabase = createServiceClient();
  const { data, error } = await supabase.rpc("delete_registration", {
    p_id: id,
    p_reason: parsed.data.reason,
    p_admin: session.email,
  });
  if (error) {
    const lock = lockMessage(error);
    if (lock) return NextResponse.json({ ok: false, error: lock, message: lock }, { status: 409 });
    console.error("delete_registration failed", id, error);
    return NextResponse.json({ error: "Delete failed. Try again." }, { status: 500 });
  }
  const result = data as { ok: boolean; message: string; bib?: string | null };
  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: 409 });
  }
  return NextResponse.json({ ok: true, message: result.message, bib: result.bib ?? null });
}
