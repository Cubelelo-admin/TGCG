import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { checkOtp, findRunners, parseBibRequest } from "@/lib/bib-lookup";
import { resendWhatsAppConfirmation } from "@/lib/notify";

export const runtime = "nodejs";

// Each resend is a paid WhatsApp message: at most this many confirmation messages per runner per day
// (the original confirmation counts if it went out in the last 24 hours).
const MAX_SENDS_PER_DAY = 3;

/**
 * "Resend confirmation" on the public "Find your BIB" card. Body: { phone, code, event, registrationId }.
 * The WhatsApp code is checked again, and the registration must be one that the BIB lookup returns
 * for that number (own registration or same group booking). Sends the confirmation WhatsApp only,
 * to the runner's own phone on file (not to the searcher's number).
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const req = parseBibRequest(body);
  if (req instanceof NextResponse) return req;
  const registrationId = typeof body.registrationId === "string" ? body.registrationId : "";

  const supabase = createServiceClient();
  const otpError = await checkOtp(supabase, req.phone, req.code);
  if (otpError) return otpError;

  const runners = await findRunners(supabase, req.phone, req.eventSlug);
  const runner = runners?.find((r) => r.id === registrationId);
  if (!runner) {
    return NextResponse.json({ error: "This registration isn't linked to your number." }, { status: 404 });
  }
  if (!runner.phoneMasked) {
    return NextResponse.json({ error: "There's no mobile number on this registration to send to." }, { status: 400 });
  }

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await supabase
    .from("wa_message_log")
    .select("id", { count: "exact", head: true })
    .eq("registration_id", registrationId)
    .eq("channel", "whatsapp")
    .eq("status", "sent")
    .gte("sent_at", since);
  if ((count ?? 0) >= MAX_SENDS_PER_DAY) {
    return NextResponse.json(
      { error: "The confirmation was already sent several times today. Please check WhatsApp, or try again tomorrow." },
      { status: 429 },
    );
  }

  const sent = await resendWhatsAppConfirmation(registrationId);
  if (sent !== true) {
    return NextResponse.json(
      { error: "Could not send on WhatsApp right now. Please try again, or message us on WhatsApp." },
      { status: 502 },
    );
  }
  return NextResponse.json({ ok: true, sentTo: runner.phoneMasked });
}
