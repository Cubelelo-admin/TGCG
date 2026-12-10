import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { checkOtp, findRunners, parseBibRequest } from "@/lib/bib-lookup";

export const runtime = "nodejs";

/**
 * "Find your BIB number" on the public Race Info page.
 *
 * The runner first gets a WhatsApp code from /api/otp/send (same OTP flow as registration), then
 * posts { phone, code, event } here. Returns the paid registrations on that number for the event,
 * plus everyone in the same group booking (the group's ticket link already shows them to the booker).
 */
export async function POST(request: Request) {
  const req = parseBibRequest(await request.json().catch(() => ({})));
  if (req instanceof NextResponse) return req;

  const supabase = createServiceClient();
  const otpError = await checkOtp(supabase, req.phone, req.code);
  if (otpError) return otpError;

  const runners = await findRunners(supabase, req.phone, req.eventSlug);
  if (!runners) {
    return NextResponse.json({ error: "Could not look up your BIB right now. Please try again." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, runners });
}
