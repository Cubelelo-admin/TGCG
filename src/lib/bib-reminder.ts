import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { sendWhatsAppTemplate } from "@/lib/aisensy";
import { getEventProfile } from "@/lib/event-profiles";
import { allRows } from "@/lib/inventory";
import {
  BATCH,
  claimWins,
  pickNext,
  reminderCounts,
  type ReminderLog,
  type ReminderRunner,
  type ReminderStatus,
} from "@/lib/bib-reminder-shared";

/*
 * BIB collection reminder (Configuration -> WA Group). Template values: {{1}} name, {{2}} BIB, {{3}} race; its
 * "View QR ticket" button is dynamic (the booking code, as on the registration WhatsApp) and "Race details" is static.
 * Each send claims the runner first (a "queued" wa_message_log row), then turns that row into "sent" or "failed".
 */

/** At most this many WhatsApps in flight at once (as the "collected by HR" sender). */
const AT_ONCE = 10;

export type ReminderEvent = { id: string; slug: string };

function campaignOf(event: ReminderEvent): { envName: string; campaign: string | null } {
  const envName = getEventProfile(event.slug).aisensyBibReminderCampaignEnv;
  return { envName, campaign: process.env[envName] || null };
}

type RunnerRow = {
  id: string;
  full_name: string;
  phone: string | null;
  phone_country_code: string | null;
  bib_number: string | null;
  ticket_categories: { name: string } | null;
  registration_groups: { booking_code: string | null } | null;
};

/** The event's paid runners who collect at the expo. A failed read is an empty list: nothing is sent. */
async function loadRunners(eventId: string): Promise<ReminderRunner[]> {
  const supabase = createServiceClient();
  const rows = await allRows<RunnerRow>("bib reminder runners", (from, to) =>
    supabase
      .from("registrations")
      .select("id, full_name, phone, phone_country_code, bib_number, ticket_categories(name), registration_groups(booking_code)")
      .eq("event_id", eventId)
      .eq("payment_status", "paid")
      .eq("kit_channel", "expo")
      .order("id")
      .range(from, to)
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.full_name,
    phone: r.phone?.trim() || null,
    countryCode: r.phone_country_code || "+91",
    bib: r.bib_number,
    race: r.ticket_categories?.name ?? null,
    bookingCode: r.registration_groups?.booking_code ?? null,
  }));
}

/** The campaign's rows with a runner; null when the read fails (then nothing is sent). */
async function loadLogs(campaign: string, ids?: string[]): Promise<ReminderLog[] | null> {
  const supabase = createServiceClient();
  const out: ReminderLog[] = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase
      .from("wa_message_log")
      .select("id, registration_id, status, sent_at")
      .eq("template_name", campaign)
      .not("registration_id", "is", null);
    if (ids) q = q.in("registration_id", ids);
    const { data, error } = await q.order("id").range(from, from + 999);
    if (error) {
      console.error("bib reminder: wa_message_log read failed", error);
      return null;
    }
    const got = (data ?? []) as { id: string; registration_id: string; status: string; sent_at: string }[];
    for (const r of got) out.push({ id: r.id, registrationId: r.registration_id, status: r.status, at: r.sent_at });
    if (got.length < 1000) return out;
  }
}

export async function reminderStatus(event: ReminderEvent): Promise<ReminderStatus | { error: string }> {
  const { envName, campaign } = campaignOf(event);
  const runners = await loadRunners(event.id);
  const logs = campaign ? await loadLogs(campaign) : [];
  if (!logs) return { error: "Could not read the message log" };
  return { envName, campaignSet: !!campaign, counts: reminderCounts(runners, logs, Date.now()) };
}

/** One send to one number; throws on an AiSensy refusal. */
async function sendOne(campaign: string, r: ReminderRunner, destination: string) {
  return sendWhatsAppTemplate({
    campaignName: campaign,
    destinationPhoneE164: destination,
    userName: r.name,
    templateParams: [r.name, r.bib ?? "—", r.race ?? "—"],
    buttons: [{ type: "button", sub_type: "URL", index: 0, parameters: [{ type: "text", text: r.bookingCode ?? "—" }] }],
  });
}

/**
 * Sends to the next BATCH runners ("new": never tried; "retry": only failed tries). Claims each runner first; a claim
 * that loses to another sender's is deleted and that runner skipped. Returns what this call did.
 */
export async function sendReminderBatch(
  event: ReminderEvent,
  mode: "new" | "retry"
): Promise<{ sent: number; failed: number; skipped: number } | { error: string }> {
  const { envName, campaign } = campaignOf(event);
  if (!campaign) return { error: `${envName} is not set` };
  const [runners, logs] = await Promise.all([loadRunners(event.id), loadLogs(campaign)]);
  if (!logs) return { error: "Could not read the message log" };
  const next = pickNext(runners, logs, Date.now(), mode, BATCH);
  if (next.length === 0) return { sent: 0, failed: 0, skipped: 0 };

  const supabase = createServiceClient();
  const { data: claimed, error: claimError } = await supabase
    .from("wa_message_log")
    .insert(next.map((r) => ({ registration_id: r.id, channel: "whatsapp", template_name: campaign, status: "queued" })))
    .select("id, registration_id, status, sent_at");
  if (claimError || !claimed) {
    console.error("bib reminder: claim failed", claimError);
    return { error: "Could not claim the runners" };
  }
  const mine = new Map<string, ReminderLog>();
  for (const c of claimed as { id: string; registration_id: string; status: string; sent_at: string }[]) {
    mine.set(c.registration_id, { id: c.id, registrationId: c.registration_id, status: c.status, at: c.sent_at });
  }
  const rows = await loadLogs(campaign, [...mine.keys()]);
  if (!rows) {
    await supabase.from("wa_message_log").delete().in("id", [...mine.values()].map((m) => m.id));
    return { error: "Could not read the message log" };
  }
  const now = Date.now();
  const winners: { runner: ReminderRunner; claim: ReminderLog }[] = [];
  const lost: string[] = [];
  for (const r of next) {
    const claim = mine.get(r.id);
    if (!claim) continue;
    if (claimWins(claim, rows.filter((x) => x.registrationId === r.id), now)) winners.push({ runner: r, claim });
    else lost.push(claim.id);
  }
  if (lost.length > 0) await supabase.from("wa_message_log").delete().in("id", lost);

  let sent = 0;
  let failed = 0;
  for (let i = 0; i < winners.length; i += AT_ONCE) {
    await Promise.all(
      winners.slice(i, i + AT_ONCE).map(async ({ runner, claim }) => {
        try {
          const result = await sendOne(campaign, runner, `${runner.countryCode}${runner.phone}`);
          await supabase
            .from("wa_message_log")
            .update({ status: "sent", provider_message_id: (result.submitted_message_id as string) ?? null })
            .eq("id", claim.id);
          sent++;
        } catch (err) {
          console.error("AiSensy bib reminder send failed", err);
          await supabase
            .from("wa_message_log")
            .update({ status: "failed", error: err instanceof Error ? err.message : String(err) })
            .eq("id", claim.id);
          failed++;
        }
      })
    );
  }
  return { sent, failed, skipped: lost.length };
}

/**
 * A test send to any number: with a BIB, that runner's own values and ticket link; without, sample values. Logged with
 * no runner, so it never counts as a runner's reminder.
 */
export async function sendReminderTest(
  event: ReminderEvent,
  destination: string,
  bib: string | null
): Promise<{ ok: true; who: string } | { error: string }> {
  const { envName, campaign } = campaignOf(event);
  if (!campaign) return { error: `${envName} is not set` };
  let runner: ReminderRunner = {
    id: "",
    name: "Test runner",
    phone: null,
    countryCode: "+91",
    bib: "10234",
    race: "21 KM Half Marathon Non Competitive",
    bookingCode: null,
  };
  if (bib) {
    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("registrations")
      .select("id, full_name, phone, phone_country_code, bib_number, ticket_categories(name), registration_groups(booking_code)")
      .eq("event_id", event.id)
      .eq("bib_number", bib)
      .limit(1)
      .maybeSingle();
    if (error) return { error: "Could not look up that BIB" };
    const r = data as unknown as RunnerRow | null;
    if (!r) return { error: `No runner with BIB ${bib}` };
    runner = {
      id: r.id,
      name: r.full_name,
      phone: null,
      countryCode: "+91",
      bib: r.bib_number,
      race: r.ticket_categories?.name ?? null,
      bookingCode: r.registration_groups?.booking_code ?? null,
    };
  }
  const supabase = createServiceClient();
  try {
    const result = await sendOne(campaign, runner, destination);
    await supabase.from("wa_message_log").insert({
      channel: "whatsapp",
      template_name: campaign,
      status: "sent",
      provider_message_id: (result.submitted_message_id as string) ?? null,
    });
    return { ok: true, who: bib ? `BIB ${runner.bib}` : "sample values" };
  } catch (err) {
    console.error("AiSensy bib reminder test failed", err);
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
