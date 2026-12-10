import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { sendWhatsAppTemplate } from "@/lib/aisensy";
import { sendEmail } from "@/lib/email";
import { getEventProfile, type EventProfile } from "@/lib/event-profiles";

type RegistrationForNotify = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  phone_country_code: string;
  amount_inr: number;
  registration_code: string | null;
  bib_number: string | null;
  ticket_categories?: { name?: string } | null;
};

/** The AiSensy campaign for this event, or null if its env var isn't set. */
function campaignFor(envName: string): string | null {
  return process.env[envName] || null;
}

/**
 * Absolute link to the shared booking ticket page (every attendee's QR from
 * one checkout, not just one person's) — see 0011_booking_code.sql. Falls
 * back to null (callers omit the link/button entirely) for pre-migration
 * rows that never got a booking_code assigned.
 */
function ticketUrl(bookingCode: string | null | undefined): string | null {
  if (!bookingCode) return null;
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "https://tgcg.run";
  return `${base.replace(/\/$/, "")}/register/success?group=${bookingCode}`;
}

/**
 * A dynamic-URL button's fill value is a separate top-level `buttons` field
 * in AiSensy's actual API, not an extra templateParams slot (confirmed
 * against the approved templates' reference curls) — this builds that one
 * index-0 URL button shape shared by every template that has one.
 */
function buildUrlButton(text: string): Record<string, unknown>[] {
  return [
    {
      type: "button",
      sub_type: "URL",
      index: 0,
      parameters: [{ type: "text", text }],
    },
  ];
}

/**
 * Fires the registration-confirmation WhatsApp message (AiSensy) and email
 * (Gmail SMTP), logging each attempt to wa_message_log. Each channel is
 * independent and never throws — a send failure on either channel must not
 * block/roll back a successful payment, and one channel failing shouldn't
 * skip the other.
 */
export async function notifyRegistrationPaid(registrationId: string) {
  const supabase = createServiceClient();

  const { data } = await supabase
    .from("registrations")
    .select(
      "id, full_name, email, phone, phone_country_code, amount_inr, registration_code, bib_number, ticket_categories(name), registration_groups(booking_code), events(slug)"
    )
    .eq("id", registrationId)
    .maybeSingle();

  const registration = data as unknown as
    | (RegistrationForNotify & {
        registration_groups?: { booking_code: string | null } | null;
        events?: { slug: string } | null;
      })
    | null;
  if (!registration) return;

  const bookingCode = registration.registration_groups?.booking_code ?? null;
  const profile = getEventProfile(registration.events?.slug);

  await Promise.all([
    sendWhatsAppConfirmation(supabase, registration, bookingCode, profile),
    sendEmailConfirmation(supabase, registration, bookingCode, profile),
  ]);
}

/**
 * WhatsApp-only resend of the registration confirmation, to the runner's own phone on file
 * (same template, BIB and QR-ticket button as notifyRegistrationPaid). Used by the public
 * "Find your BIB" card after the searcher has proved the number with a WhatsApp code.
 * Returns false when there's no phone, no campaign, or the send failed (logged either way).
 */
export async function resendWhatsAppConfirmation(registrationId: string): Promise<boolean> {
  const supabase = createServiceClient();

  const { data } = await supabase
    .from("registrations")
    .select(
      "id, full_name, email, phone, phone_country_code, amount_inr, registration_code, bib_number, ticket_categories(name), registration_groups(booking_code), events(slug)"
    )
    .eq("id", registrationId)
    .maybeSingle();

  const registration = data as unknown as
    | (RegistrationForNotify & {
        registration_groups?: { booking_code: string | null } | null;
        events?: { slug: string } | null;
      })
    | null;
  if (!registration) return false;

  return sendWhatsAppConfirmation(
    supabase,
    registration,
    registration.registration_groups?.booking_code ?? null,
    getEventProfile(registration.events?.slug)
  );
}

type GroupForNotify = {
  id: string;
  organizer_full_name: string | null;
  organizer_email: string | null;
  booking_code: string | null;
};

/**
 * Group-booking equivalent of notifyRegistrationPaid. For 2+ attendees, the
 * first-registered attendee's phone gets one "booking summary" WhatsApp
 * first (there's no verified organizer phone yet — phone-OTP verification
 * isn't built, so the first attendee's number is the closest thing to a
 * "primary" contact); then every attendee gets their own confirmation
 * WhatsApp to their own phone (falling back to emailing the organizer if
 * that send fails), plus one summary email to the organizer listing every
 * attendee. Solo (1-attendee) bookings skip the summary message — it would
 * just duplicate the confirmation that follows it. Never throws — same
 * best-effort contract as the single-registration path.
 */
export async function notifyGroupPaid(groupId: string) {
  const supabase = createServiceClient();

  const { data: group } = await supabase
    .from("registration_groups")
    .select("id, organizer_full_name, organizer_email, booking_code, events(slug)")
    .eq("id", groupId)
    .maybeSingle();
  if (!group) return;
  const profile = getEventProfile((group.events as unknown as { slug: string } | null)?.slug);

  const { data: rows } = await supabase
    .from("registrations")
    .select(
      "id, full_name, email, phone, phone_country_code, amount_inr, registration_code, bib_number, ticket_categories(name)"
    )
    .eq("group_id", groupId)
    .order("created_at", { ascending: true });

  const attendees = (rows ?? []) as unknown as RegistrationForNotify[];
  if (attendees.length === 0) return;

  if (attendees.length > 1) {
    await sendBookingSummaryWhatsApp(supabase, group, attendees, profile);
  }

  await Promise.all(
    attendees.map(async (attendee) => {
      const sent = await sendWhatsAppConfirmation(supabase, attendee, group.booking_code, profile);
      if (!sent) {
        await sendAttendeeFallbackEmail(supabase, group, attendee, profile);
      }
    })
  );

  await sendGroupSummaryEmail(supabase, group, attendees, profile);
}

/**
 * Sends the group-wide "booking confirmed" WhatsApp to the first attendee's
 * phone, ahead of everyone's individual confirmations. Best-effort like
 * every other channel here — a failure just gets logged; the group summary
 * email sent later in notifyGroupPaid is the real safety net.
 */
async function sendBookingSummaryWhatsApp(
  supabase: ReturnType<typeof createServiceClient>,
  group: GroupForNotify,
  attendees: RegistrationForNotify[],
  profile: EventProfile
) {
  const campaignName = campaignFor(profile.aisensyBookingSummaryCampaignEnv);
  if (!campaignName) {
    console.warn(`${profile.aisensyBookingSummaryCampaignEnv} not set — skipping booking summary WhatsApp`);
    return;
  }

  const primary = attendees[0];
  const total = attendees.reduce((sum, a) => sum + Number(a.amount_inr), 0);
  const destination = `${primary.phone_country_code}${primary.phone}`;

  try {
    const result = await sendWhatsAppTemplate({
      campaignName,
      destinationPhoneE164: destination,
      userName: primary.full_name,
      templateParams: [primary.full_name, String(attendees.length), String(total), group.booking_code ?? "—"],
      // "View & Save QR Tickets" is this template's dynamic-URL button —
      // see buildUrlButton's comment.
      buttons: buildUrlButton(group.booking_code ?? "—"),
    });

    await supabase.from("wa_message_log").insert({
      registration_id: primary.id,
      group_id: group.id,
      channel: "whatsapp",
      template_name: campaignName,
      status: "sent",
      provider_message_id: (result.submitted_message_id as string) ?? null,
    });
  } catch (err) {
    console.error("AiSensy booking-summary send failed", err);
    await supabase.from("wa_message_log").insert({
      registration_id: primary.id,
      group_id: group.id,
      channel: "whatsapp",
      template_name: campaignName,
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

async function sendAttendeeFallbackEmail(
  supabase: ReturnType<typeof createServiceClient>,
  group: GroupForNotify,
  attendee: RegistrationForNotify,
  profile: EventProfile
) {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) return;
  if (!group.organizer_email) return;

  const ticketName = attendee.ticket_categories?.name ?? profile.shortName;
  const amount = Number(attendee.amount_inr).toLocaleString("en-IN");
  const link = ticketUrl(group.booking_code);

  try {
    const result = await sendEmail({
      to: group.organizer_email,
      fromName: profile.fullName,
      subject: `${profile.shortName}: registration details for ${attendee.full_name} (WhatsApp delivery failed)`,
      html: `<div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
        <p>We couldn't reach ${attendee.full_name} on WhatsApp (${attendee.phone_country_code}${attendee.phone}), so here are their registration details:</p>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
          <tr><td style="padding: 6px 0; color: #555;">Registration ID</td><td style="padding: 6px 0; text-align: right;"><strong>${attendee.registration_code ?? "—"}</strong></td></tr>
          <tr><td style="padding: 6px 0; color: #555;">Category</td><td style="padding: 6px 0; text-align: right;"><strong>${ticketName}</strong></td></tr>
          <tr><td style="padding: 6px 0; color: #555;">Amount Paid</td><td style="padding: 6px 0; text-align: right;"><strong>₹${amount}</strong></td></tr>
        </table>
        <p style="color: #888; font-size: 12px;">Please share these details with ${attendee.full_name} directly.</p>
        ${link ? `<p><a href="${link}">View &amp; save everyone's QR tickets from this booking</a></p>` : ""}
      </div>`,
      text: `Couldn't reach ${attendee.full_name} on WhatsApp (${attendee.phone_country_code}${attendee.phone}). Registration ID: ${attendee.registration_code ?? "—"}, Category: ${ticketName}, Amount Paid: Rs ${amount}. Please share these details with them directly.${link ? ` Tickets: ${link}` : ""}`,
    });

    await supabase.from("wa_message_log").insert({
      registration_id: attendee.id,
      group_id: group.id,
      channel: "email",
      template_name: "wa_fallback",
      status: "sent",
      provider_message_id: result.messageId ?? null,
    });
  } catch (err) {
    console.error("WA-fallback email send failed", err);
    await supabase.from("wa_message_log").insert({
      registration_id: attendee.id,
      group_id: group.id,
      channel: "email",
      template_name: "wa_fallback",
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

async function sendGroupSummaryEmail(
  supabase: ReturnType<typeof createServiceClient>,
  group: GroupForNotify,
  attendees: RegistrationForNotify[],
  profile: EventProfile
) {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    console.warn("GMAIL_USER/GMAIL_APP_PASSWORD not set — skipping group summary email");
    return;
  }
  if (!group.organizer_email) return;

  const total = attendees.reduce((sum, a) => sum + Number(a.amount_inr), 0);
  const link = ticketUrl(group.booking_code);
  const rowsHtml = attendees
    .map(
      (a) => `<tr>
        <td style="padding: 6px 0; color: #555;">${a.full_name}</td>
        <td style="padding: 6px 0;">${a.ticket_categories?.name ?? profile.shortName}</td>
        <td style="padding: 6px 0;">${a.registration_code ?? "—"}</td>
        <td style="padding: 6px 0; text-align: right;">₹${Number(a.amount_inr).toLocaleString("en-IN")}</td>
      </tr>`
    )
    .join("");

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto;">
      <h2 style="color: #059669;">You're registered for ${profile.fullName}!</h2>
      <p>Hi ${group.organizer_full_name ?? "there"},</p>
      <p>Your group registration is confirmed for ${attendees.length} attendee${attendees.length === 1 ? "" : "s"}.</p>
      ${group.booking_code ? `<p style="color: #555;">Booking ID: <strong>${group.booking_code}</strong></p>` : ""}
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
        <tr style="color: #555; text-align: left;"><th>Name</th><th>Category</th><th>Reg. ID</th><th style="text-align: right;">Amount</th></tr>
        ${rowsHtml}
      </table>
      <p><strong>Total Paid: ₹${total.toLocaleString("en-IN")}</strong></p>
      ${link ? `<p><a href="${link}" style="display: inline-block; padding: 10px 18px; background: #059669; color: #fff; text-decoration: none; border-radius: 6px; font-weight: 600;">View &amp; save everyone's QR tickets</a></p>` : ""}
      <p>Each attendee's own WhatsApp number was also sent their ticket where possible — this link always shows every attendee's ticket regardless, so keep it handy. See you at the start line!</p>
      <p style="color: #888; font-size: 12px;">LetsRun Team &middot; letsrunteam@gmail.com &middot; WhatsApp: 830-5387786</p>
    </div>
  `;
  const text = `Hi ${group.organizer_full_name ?? "there"}, your group registration for ${profile.fullName} is confirmed (${attendees.length} attendees, total Rs ${total.toLocaleString("en-IN")}).${group.booking_code ? ` Booking ID: ${group.booking_code}.` : ""}${link ? ` View everyone's tickets: ${link}` : ""} See you at the start line! - LetsRun Team`;

  try {
    const result = await sendEmail({
      to: group.organizer_email,
      fromName: profile.fullName,
      subject: `Your ${profile.shortName} group registration (${attendees.length} attendees) is confirmed!`,
      html,
      text,
    });

    await supabase.from("wa_message_log").insert({
      group_id: group.id,
      channel: "email",
      template_name: "group_summary",
      status: "sent",
      provider_message_id: result.messageId ?? null,
    });
  } catch (err) {
    console.error("Group summary email send failed", err);
    await supabase.from("wa_message_log").insert({
      group_id: group.id,
      channel: "email",
      template_name: "group_summary",
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/** Returns true if the WhatsApp send succeeded, false if skipped/failed. */
async function sendWhatsAppConfirmation(
  supabase: ReturnType<typeof createServiceClient>,
  registration: RegistrationForNotify,
  bookingCode: string | null,
  profile: EventProfile
): Promise<boolean> {
  const campaignName = campaignFor(profile.aisensyRegistrationCampaignEnv);
  if (!campaignName) {
    console.warn(`${profile.aisensyRegistrationCampaignEnv} not set — skipping WhatsApp confirmation`);
    return false;
  }
  // No phone on file — e.g. a child runner registration, which has no
  // phone of its own. Nothing to send to; the fallback email path (which
  // needs an organizer email) is equally unreachable, so this is a no-op.
  if (!registration.phone) return false;

  const ticketName = registration.ticket_categories?.name ?? profile.shortName;
  const destination = `${registration.phone_country_code}${registration.phone}`;

  try {
    const result = await sendWhatsAppTemplate({
      campaignName,
      destinationPhoneE164: destination,
      userName: registration.full_name,
      templateParams: [
        registration.full_name,
        ticketName,
        registration.bib_number ?? "—",
        String(registration.amount_inr),
        registration.registration_code ?? "—",
      ],
      // "View QR Ticket" is this template's dynamic-URL button — see
      // buildUrlButton's comment. The link always points at the whole
      // booking's ticket page (every attendee's QR), not just this one, so
      // it still resolves even if this attendee's own number is
      // wrong/unreachable and someone else opens it. The second button
      // ("Race Booklet & FAQ") is a fully static URL and needs no entry here.
      buttons: buildUrlButton(bookingCode ?? "—"),
    });

    await supabase.from("wa_message_log").insert({
      registration_id: registration.id,
      channel: "whatsapp",
      template_name: campaignName,
      status: "sent",
      provider_message_id: (result.submitted_message_id as string) ?? null,
    });
    return true;
  } catch (err) {
    console.error("AiSensy send failed", err);
    await supabase.from("wa_message_log").insert({
      registration_id: registration.id,
      channel: "whatsapp",
      template_name: campaignName,
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

async function sendEmailConfirmation(
  supabase: ReturnType<typeof createServiceClient>,
  registration: RegistrationForNotify,
  bookingCode: string | null,
  profile: EventProfile
) {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    console.warn("GMAIL_USER/GMAIL_APP_PASSWORD not set — skipping confirmation email");
    return;
  }
  if (!registration.email) return;

  const ticketName = registration.ticket_categories?.name ?? profile.shortName;
  const amount = Number(registration.amount_inr).toLocaleString("en-IN");
  const link = ticketUrl(bookingCode);

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
      <h2 style="color: #059669;">You're registered for ${profile.fullName}!</h2>
      <p>Hi ${registration.full_name},</p>
      <p>Your registration is confirmed.</p>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
        <tr><td style="padding: 6px 0; color: #555;">Category</td><td style="padding: 6px 0; text-align: right;"><strong>${ticketName}</strong></td></tr>
        <tr><td style="padding: 6px 0; color: #555;">Amount Paid</td><td style="padding: 6px 0; text-align: right;"><strong>₹${amount}</strong></td></tr>
        <tr><td style="padding: 6px 0; color: #555;">Event Date</td><td style="padding: 6px 0; text-align: right;"><strong>${profile.dateTimeLine}</strong></td></tr>
        <tr><td style="padding: 6px 0; color: #555;">Venue</td><td style="padding: 6px 0; text-align: right;"><strong>${profile.venueShort}</strong></td></tr>
      </table>
      ${link ? `<p><a href="${link}">View &amp; save your QR ticket</a></p>` : ""}
      <p>See you at the start line!</p>
      <p style="color: #888; font-size: 12px;">LetsRun Team &middot; letsrunteam@gmail.com &middot; WhatsApp: 830-5387786</p>
    </div>
  `;
  const text = `Hi ${registration.full_name}, your registration for ${profile.fullName} is confirmed. Category: ${ticketName}. Amount paid: Rs ${amount}. Event: ${profile.dateTimeLine} at ${profile.venueShort}.${link ? ` Ticket: ${link}` : ""} See you at the start line! - LetsRun Team`;

  try {
    const result = await sendEmail({
      to: registration.email,
      fromName: profile.fullName,
      subject: `You're registered for ${profile.fullName}!`,
      html,
      text,
    });

    await supabase.from("wa_message_log").insert({
      registration_id: registration.id,
      channel: "email",
      template_name: "registration_confirmation",
      status: "sent",
      provider_message_id: result.messageId ?? null,
    });
  } catch (err) {
    console.error("Confirmation email send failed", err);
    await supabase.from("wa_message_log").insert({
      registration_id: registration.id,
      channel: "email",
      template_name: "registration_confirmation",
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * "Kit collected" WhatsApp (kit flow v2, 0037): after the desk's third scan, each runner in the
 * order with a phone gets one message. Child runners have no phone and are skipped. Template
 * params, in order: name, BIB, T-shirt size, time collected (IST). Unset campaign env var = skipped.
 * Never throws: the kit is already handed over, a failed message only goes to wa_message_log.
 */
export async function notifyKitCollected(registrationIds: string[]) {
  if (registrationIds.length === 0) return;
  const supabase = createServiceClient();
  const { data } = await supabase
    .from("registrations")
    .select("id, full_name, phone, phone_country_code, bib_number, tshirt_size, events(slug)")
    .in("id", registrationIds);
  type Row = {
    id: string;
    full_name: string;
    phone: string | null;
    phone_country_code: string;
    bib_number: string | null;
    tshirt_size: string | null;
    events: { slug: string } | null;
  };
  const at = new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

  await Promise.all(
    ((data ?? []) as unknown as Row[]).map(async (r) => {
      if (!r.phone) return;
      const profile = getEventProfile(r.events?.slug);
      const campaignName = campaignFor(profile.aisensyKitCollectedCampaignEnv);
      if (!campaignName) {
        console.warn(`${profile.aisensyKitCollectedCampaignEnv} not set — skipping kit-collected WhatsApp`);
        return;
      }
      try {
        const result = await sendWhatsAppTemplate({
          campaignName,
          destinationPhoneE164: `${r.phone_country_code}${r.phone}`,
          userName: r.full_name,
          templateParams: [r.full_name, r.bib_number ?? "—", r.tshirt_size ?? "—", at],
        });
        await supabase.from("wa_message_log").insert({
          registration_id: r.id,
          channel: "whatsapp",
          template_name: campaignName,
          status: "sent",
          provider_message_id: (result.submitted_message_id as string) ?? null,
        });
      } catch (err) {
        console.error("AiSensy kit-collected send failed", err);
        await supabase.from("wa_message_log").insert({
          registration_id: r.id,
          channel: "whatsapp",
          template_name: campaignName,
          status: "failed",
          error: err instanceof Error ? err.message : String(err),
        });
      }
    })
  );
}
