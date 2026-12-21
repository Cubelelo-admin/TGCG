import "server-only";
import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { OTP_MAX_ATTEMPTS, PHONE_REGEX, hashOtpCode } from "@/lib/otp";

// Shared by /api/bib/lookup and /api/bib/resend (the public "Find your BIB" card).

type Supabase = ReturnType<typeof createServiceClient>;

// Public site slug (src/site/content/*) → events.slug in the database. Also used by /api/feedback.
export const EVENT_SLUGS: Record<string, string> = {
  raipur: "tgcg-2026",
  raigarh: "raigarh-2027",
};

export type BibRequest = { phone: string; code: string; eventSlug: string };

/** Validates { phone, code, event } from the request body. Returns the parsed values or an error response. */
export function parseBibRequest(body: Record<string, unknown>): BibRequest | NextResponse {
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
  return { phone, code, eventSlug };
}

/**
 * Checks the code against the most recent OTP for this phone (sent by /api/otp/send). The code
 * itself is checked on every call, so a number verified earlier by someone else can't be used.
 * Returns null when the code is good, otherwise the error response to send back.
 */
export async function checkOtp(supabase: Supabase, phone: string, code: string): Promise<NextResponse | null> {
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
  return null;
}

export type BibRunner = {
  id: string;
  name: string;
  race: string;
  bib: string | null;
  phoneMasked: string | null; // where a resent confirmation goes, e.g. "••••••3210"
  corporate: boolean; // company / HR registration: BIB and kit come from their HR, not the BIB collection venue
};

type Row = {
  id: string;
  full_name: string;
  bib_number: string | null;
  group_id: string | null;
  phone: string | null;
  kit_channel: string | null;
  ticket_categories: { name: string } | { name: string }[] | null;
};

const SELECT = "id, full_name, bib_number, group_id, phone, kit_channel, ticket_categories(name), events!inner(slug)";

/** Paid registrations on this phone for the event, plus everyone in the same group booking. Null on a DB error. */
export async function findRunners(supabase: Supabase, phone: string, eventSlug: string): Promise<BibRunner[] | null> {
  const { data: own, error } = await supabase
    .from("registrations")
    .select(SELECT)
    .eq("phone", phone)
    .eq("payment_status", "paid")
    .eq("events.slug", eventSlug);

  if (error) {
    console.error("bib lookup failed", error);
    return null;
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

  return rows
    .map((r) => {
      const cat = Array.isArray(r.ticket_categories) ? r.ticket_categories[0] : r.ticket_categories;
      return {
        id: r.id,
        name: r.full_name,
        race: cat?.name ?? "",
        bib: r.bib_number,
        phoneMasked: r.phone ? `••••••${r.phone.slice(-4)}` : null,
        corporate: r.kit_channel === "corporate",
      };
    })
    .sort((a, b) => (a.bib ?? "").localeCompare(b.bib ?? ""));
}
