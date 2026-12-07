import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { sendWhatsAppTemplate } from "@/lib/aisensy";
import { OTP_MAX_ATTEMPTS, OTP_RESEND_COOLDOWN_SECONDS, OTP_TTL_MINUTES, generateOtpCode, hashOtpCode } from "@/lib/otp";

/**
 * Corporate day-0 handover codes (0042, docs/corporate-receiver-check-design.md).
 *
 * A WhatsApp code goes to one of the group's authorised receivers; an admin can instead issue an override code
 * (read out by phone) when no code can arrive. Both live in kit_handover_codes, hashed. They are kept apart
 * from phone_otp_verifications, whose "latest row per phone" drives the registration checkout gate.
 * kit_corp_handover (0048) then accepts only a verified, fresh (15 min), unused code of the company.
 */

type Result = { ok: true; message?: string; [k: string]: unknown } | { ok: false; message: string; [k: string]: unknown };

const masked = (mobile: string) => `••••••${mobile.slice(-4)}`;

export async function sendHandoverCode(eventId: string, group: string, receiverId: string): Promise<Result> {
  const supabase = createServiceClient();
  const { data: rcv } = await supabase
    .from("kit_group_receivers")
    .select("id, name, mobile")
    .eq("id", receiverId)
    .eq("event_id", eventId)
    .eq("kit_group", group)
    .maybeSingle();
  if (!rcv) return { ok: false, message: `Pick an authorised receiver of ${group}` };

  const { data: recent } = await supabase
    .from("kit_handover_codes")
    .select("created_at")
    .eq("receiver_id", rcv.id)
    .eq("kind", "otp")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (recent) {
    const left = OTP_RESEND_COOLDOWN_SECONDS * 1000 - (Date.now() - new Date(recent.created_at).getTime());
    if (left > 0) {
      const retryAfterSeconds = Math.ceil(left / 1000);
      return { ok: false, message: `Wait ${retryAfterSeconds} seconds before sending another code`, retryAfterSeconds };
    }
  }

  // The registration OTP template ("123456 is your verification code."), unless a separate one is set later.
  const campaignName = process.env.AISENSY_HANDOVER_OTP_CAMPAIGN || process.env.AISENSY_OTP_CAMPAIGN;
  if (!campaignName) return { ok: false, message: "WhatsApp codes are not set up: ask an admin for a code" };

  const code = generateOtpCode();
  const { data: row, error } = await supabase
    .from("kit_handover_codes")
    .insert({
      event_id: eventId,
      kit_group: group,
      kind: "otp",
      receiver_id: rcv.id,
      mobile: rcv.mobile,
      code_hash: hashOtpCode(code),
      expires_at: new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000).toISOString(),
    })
    .select("id")
    .single();
  if (error || !row) {
    console.error("kit_handover_codes insert failed", error);
    return { ok: false, message: "Could not start the code: try again" };
  }

  try {
    // Same payload as /api/otp/send: {{1}} is the code, and the Copy Code button carries it too.
    await sendWhatsAppTemplate({
      campaignName,
      destinationPhoneE164: `+91${rcv.mobile}`,
      userName: "there",
      templateParams: [code],
      buttons: [{ type: "button", sub_type: "url", index: 0, parameters: [{ type: "text", text: code }] }],
    });
  } catch (err) {
    console.error("Handover code WhatsApp send failed", err);
    // Nothing arrived: drop the row so it neither trips the cooldown nor looks like a live code.
    await supabase.from("kit_handover_codes").delete().eq("id", row.id);
    return { ok: false, message: "Could not send the code on WhatsApp. Try another receiver, or ask an admin for a code." };
  }

  return {
    ok: true,
    codeId: row.id,
    resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    message: `Code sent on WhatsApp to ${rcv.name} (${masked(rcv.mobile)})`,
  };
}

type CodeRow = {
  id: string;
  code_hash: string;
  expires_at: string;
  attempt_count: number;
  verified_at: string | null;
  handover_id: string | null;
};

/** Compares the typed code with one row: expiry, attempts, hash. Marks it verified on a match. */
async function checkCode(row: CodeRow, code: string, kind: "otp" | "override"): Promise<Result> {
  const supabase = createServiceClient();
  const again = kind === "otp" ? "send a new one" : "ask an admin for a new one";
  if (row.handover_id) return { ok: false, message: "This code was already used for a handover" };
  if (new Date(row.expires_at).getTime() < Date.now()) return { ok: false, message: `This code has expired: ${again}` };
  if (row.attempt_count >= OTP_MAX_ATTEMPTS) return { ok: false, message: `Too many wrong tries: ${again}` };

  if (hashOtpCode(code) !== row.code_hash) {
    const attempts = row.attempt_count + 1;
    await supabase.from("kit_handover_codes").update({ attempt_count: attempts }).eq("id", row.id);
    const left = Math.max(0, OTP_MAX_ATTEMPTS - attempts);
    return {
      ok: false,
      message:
        left > 0
          ? `That code doesn't match: ${left} ${left === 1 ? "try" : "tries"} left`
          : `That code doesn't match, and no tries are left: ${again}`,
    };
  }

  if (!row.verified_at) {
    await supabase.from("kit_handover_codes").update({ verified_at: new Date().toISOString() }).eq("id", row.id);
  }
  return { ok: true, codeId: row.id, verifiedBy: kind, message: kind === "otp" ? "Verified" : "Admin code accepted" };
}

const CODE_COLS = "id, code_hash, expires_at, attempt_count, verified_at, handover_id";

export async function verifyHandoverCode(codeId: string, code: string): Promise<Result> {
  const supabase = createServiceClient();
  const { data: row } = await supabase
    .from("kit_handover_codes")
    .select(CODE_COLS)
    .eq("id", codeId)
    .eq("kind", "otp")
    .maybeSingle();
  if (!row) return { ok: false, message: "Send a code first" };
  return checkCode(row as CodeRow, code, "otp");
}

/** Only the group's latest unused admin code counts. */
export async function verifyAdminCode(eventId: string, group: string, code: string): Promise<Result> {
  const supabase = createServiceClient();
  const { data: row } = await supabase
    .from("kit_handover_codes")
    .select(CODE_COLS)
    .eq("event_id", eventId)
    .eq("kit_group", group)
    .eq("kind", "override")
    .is("handover_id", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!row) return { ok: false, message: `No admin code for ${group}: ask an admin for one` };
  return checkCode(row as CodeRow, code, "override");
}

/**
 * Admin: a one-time override code for a company, shown once. kit_corp_override_code (0048) checks the reason and that
 * the company has an order still to go out, and logs it.
 */
export async function createOverrideCode(eventId: string, group: string, reason: string, admin: string): Promise<Result> {
  const supabase = createServiceClient();
  const code = generateOtpCode();
  const { data, error } = await supabase.rpc("kit_corp_override_code", {
    p_event_id: eventId,
    p_group: group,
    p_code_hash: hashOtpCode(code),
    p_reason: reason,
    p_admin: admin,
  });
  if (error) {
    console.error("kit_corp_override_code failed", error);
    return { ok: false, message: "Could not make the code: try again" };
  }
  const res = data as { ok: boolean; message?: string };
  if (!res.ok) return { ok: false, message: res.message ?? "Could not make the code" };
  return {
    ok: true,
    code,
    message: `Read this code to the volunteer: ${code}. It works once, for ${group}, for 15 minutes.`,
  };
}
