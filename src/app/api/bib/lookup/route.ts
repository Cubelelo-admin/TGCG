import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { OTP_MAX_ATTEMPTS, PHONE_REGEX, hashOtpCode } from "@/lib/otp";

export const runtime = "nodejs";

// Public site slug (src/site/content/*) → events.slug in the database.
const EVENT_SLUGS: Record<string, string> = {
  raipur: "tgcg-2026",
  raigarh: "raigarh-2027",
};

type Row = {
  id: string;
  full_name: string;
  bib_number: string | null;
  group_id: string | null;
  ticket_categories: { name: string } | { name: string }[] | null;
};

const SELECT = "id, full_name, bib_number, group_id, ticket_categories(name), events!inner(slug)";

/**
 * "Find your BIB number" on the public Race Info page.
 *
 * The runner first gets a WhatsApp code from /api/otp/send (same OTP flow as registration), then
 * posts { phone, code, event } here. The code itself is checked on every lookup, so a number that was
 * verified earlier by someone else (e.g. at registration) can't be looked up without the code.
 *
 * Returns the paid registrations on that number for the event, plus everyone in the same group
 * booking (the group's ticket link already shows them to the booker).
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const eventSlug = EVENT_SLUGS[typeof body.event === "string" ? body.event : ""];

  if (!PHONE_REGEX.test(phone)) {
    return NextResponse.json({ error: "Enter a valid 10-digit mobile number." }, { status: 400 });
  }
  if (!/^\d{6}$/.test(code)) {
    return NextResponse.json({ error: "Enter the 6-digit code from WhatsApp." }, { status: 400 });
  }
  if (!eventSlug) {
    return NextResponse.json({ error: "Unknown event." }, { status: 400 });
  }

  const supabase = createServiceClient();

  // ---- Check the code (most recent OTP for this phone) ----
  const { data: otp } = await supabase
    .from("phone_otp_verifications")
    .select("id, code_hash, expires_at, attempt_count")
    .eq("phone", phone)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!otp) {
    return NextResponse.json({ error: "Request a code first." }, { status: 404 });
  }
  if (new Date(otp.expires_at).getTime() < Date.now()) {
    return NextResponse.json({ error: "This code has expired. Tap Resend code to get a new one.", expired: true }, { status: 410 });
  }
  if (otp.attempt_count >= OTP_MAX_ATTEMPTS) {
    return NextResponse.json(
      { error: "Too many incorrect attempts. Tap Resend code to get a new code.", expired: true },
      { status: 429 },
    );
  }
  if (hashOtpCode(code) !== otp.code_hash) {
    const attemptCount = otp.attempt_count + 1;
    await supabase.from("phone_otp_verifications").update({ attempt_count: attemptCount }).eq("id", otp.id);
    const attemptsLeft = Math.max(0, OTP_MAX_ATTEMPTS - attemptCount);
    return NextResponse.json(
      {
        error:
          attemptsLeft > 0
            ? `That code doesn't match. ${attemptsLeft} ${attemptsLeft === 1 ? "try" : "tries"} left.`
            : "That code doesn't match, and there are no tries left. Tap Resend code to get a new code.",
        expired: attemptsLeft === 0,
      },
      { status: 400 },
    );
  }

  // ---- Registrations on this number, then their group mates ----
  const { data: own, error } = await supabase
    .from("registrations")
    .select(SELECT)
    .eq("phone", phone)
    .eq("payment_status", "paid")
    .eq("events.slug", eventSlug);

  if (error) {
    console.error("bib lookup failed", error);
    return NextResponse.json({ error: "Could not look up your BIB right now. Please try again." }, { status: 500 });
  }

  let rows = (own ?? []) as unknown as Row[];
  const groupIds = [...new Set(rows.map((r) => r.group_id).filter((g): g is string => !!g))];
  if (groupIds.length) {
    const { data: mates } = await supabase
      .from("registrations")
      .select(SELECT)
      .in("group_id", groupIds)
      .eq("payment_status", "paid")
      .eq("events.slug", eventSlug);
    const seen = new Set(rows.map((r) => r.id));
    rows = rows.concat(((mates ?? []) as unknown as Row[]).filter((m) => !seen.has(m.id)));
  }

  const runners = rows
    .map((r) => {
      const cat = Array.isArray(r.ticket_categories) ? r.ticket_categories[0] : r.ticket_categories;
      return { name: r.full_name, race: cat?.name ?? "", bib: r.bib_number };
    })
    .sort((a, b) => (a.bib ?? "").localeCompare(b.bib ?? ""));

  return NextResponse.json({ ok: true, runners });
}
