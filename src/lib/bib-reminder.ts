import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { sendWhatsAppTemplate } from "@/lib/aisensy";
import { getEventProfile } from "@/lib/event-profiles";
import { allRows } from "@/lib/inventory";
import {
  BATCH,
  claimWins,
  pickJobs,
  reminderCounts,
  type ReminderJob,
  type ReminderLog,
  type ReminderRunner,
  type ReminderStatus,
} from "@/lib/bib-reminder-shared";

/*
 * BIB collection reminder (Configuration -> WA Group): two templates, English and Hindi, each its own AiSensy campaign
 * with the same values: {{1}} name, {{2}} BIB, {{3}} race; button 1 "View QR Ticket" is dynamic (the booking code, as on
 * the registration WhatsApp), button 2 "View Race Details" is static. A runner gets English, then Hindi.
 * Each message claims its runner first (a "queued" wa_message_log row), then turns that row into "sent" or "failed".
 */

/** At most this many runners in flight at once (each gets its messages one after the other). */
const AT_ONCE = 10;

export type ReminderEvent = { id: string; slug: string };

type Language = { label: string; envName: string; campaign: string | null };

function languagesOf(event: ReminderEvent): Language[] {
  return getEventProfile(event.slug).aisensyBibReminderCampaignEnvs.map((l) => ({
    label: l.label,
    envName: l.env,
    campaign: process.env[l.env] || null,
  }));
}

function setCampaigns(langs: Language[]): string[] {
  return langs.flatMap((l) => (l.campaign ? [l.campaign] : []));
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

const RUNNER_COLUMNS = "id, full_name, phone, phone_country_code, bib_number, ticket_categories(name), registration_groups(booking_code)";

/** The event's paid runners who collect at the expo. A failed read is an empty list: nothing is sent. */
async function loadRunners(eventId: string): Promise<ReminderRunner[]> {
  const supabase = createServiceClient();
  const rows = await allRows<RunnerRow>("bib reminder runners", (from, to) =>
    supabase
      .from("registrations")
      .select(RUNNER_COLUMNS)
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

/** The campaigns' rows with a runner; null when the read fails (then nothing is sent). */
async function loadLogs(campaigns: string[], ids?: string[]): Promise<ReminderLog[] | null> {
  if (campaigns.length === 0) return [];
  const supabase = createServiceClient();
  const out: ReminderLog[] = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase
      .from("wa_message_log")
      .select("id, registration_id, template_name, status, sent_at")
      .in("template_name", campaigns)
      .not("registration_id", "is", null);
    if (ids) q = q.in("registration_id", ids);
    const { data, error } = await q.order("id").range(from, from + 999);
    if (error) {
      console.error("bib reminder: wa_message_log read failed", error);
      return null;
    }
    const got = (data ?? []) as { id: string; registration_id: string; template_name: string; status: string; sent_at: string }[];
    for (const r of got) {
      out.push({ id: r.id, registrationId: r.registration_id, campaign: r.template_name, status: r.status, at: r.sent_at });
    }
    if (got.length < 1000) return out;
  }
}

export async function reminderStatus(event: ReminderEvent): Promise<ReminderStatus | { error: string }> {
  const langs = languagesOf(event);
  const [runners, logs] = await Promise.all([loadRunners(event.id), loadLogs(setCampaigns(langs))]);
  if (!logs) return { error: "Could not read the message log" };
  const now = Date.now();
  return {
    languages: langs.map((l) => ({
      label: l.label,
      envName: l.envName,
      campaignSet: !!l.campaign,
      counts: reminderCounts(runners, l.campaign ? logs.filter((x) => x.campaign === l.campaign) : [], now),
    })),
  };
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
 * Sends the next messages, up to BATCH ("new": never tried; "retry": only failed tries), in each set language.
 * Claims each message first; a claim that loses to another sender's is deleted and skipped. Returns what this call did.
 */
export async function sendReminderBatch(
  event: ReminderEvent,
  mode: "new" | "retry"
): Promise<{ sent: number; failed: number; skipped: number } | { error: string }> {
  const langs = languagesOf(event);
  const campaigns = setCampaigns(langs);
  if (campaigns.length === 0) return { error: `${langs.map((l) => l.envName).join(" and ")} not set` };
  const [runners, logs] = await Promise.all([loadRunners(event.id), loadLogs(campaigns)]);
  if (!logs) return { error: "Could not read the message log" };
  const jobs = pickJobs(runners, logs, campaigns, Date.now(), mode, BATCH);
  if (jobs.length === 0) return { sent: 0, failed: 0, skipped: 0 };

  const supabase = createServiceClient();
  const { data: claimed, error: claimError } = await supabase
    .from("wa_message_log")
    .insert(jobs.map((j) => ({ registration_id: j.runner.id, channel: "whatsapp", template_name: j.campaign, status: "queued" })))
    .select("id, registration_id, template_name, status, sent_at");
  if (claimError || !claimed) {
    console.error("bib reminder: claim failed", claimError);
    return { error: "Could not claim the runners" };
  }
  const key = (registrationId: string, campaign: string) => `${registrationId}|${campaign}`;
  const mine = new Map<string, ReminderLog>();
  for (const c of claimed as { id: string; registration_id: string; template_name: string; status: string; sent_at: string }[]) {
    mine.set(key(c.registration_id, c.template_name), {
      id: c.id,
      registrationId: c.registration_id,
      campaign: c.template_name,
      status: c.status,
      at: c.sent_at,
    });
  }
  const rows = await loadLogs(campaigns, [...new Set(jobs.map((j) => j.runner.id))]);
  if (!rows) {
    await supabase.from("wa_message_log").delete().in("id", [...mine.values()].map((m) => m.id));
    return { error: "Could not read the message log" };
  }
  const now = Date.now();
  // Each runner's winning messages, in language order.
  const byRunner = new Map<string, { runner: ReminderRunner; sends: { job: ReminderJob; claim: ReminderLog }[] }>();
  const lost: string[] = [];
  for (const job of jobs) {
    const claim = mine.get(key(job.runner.id, job.campaign));
    if (!claim) continue;
    const theirs = rows.filter((x) => x.registrationId === job.runner.id && x.campaign === job.campaign);
    if (!claimWins(claim, theirs, now)) {
      lost.push(claim.id);
      continue;
    }
    const entry = byRunner.get(job.runner.id) ?? { runner: job.runner, sends: [] };
    entry.sends.push({ job, claim });
    byRunner.set(job.runner.id, entry);
  }
  if (lost.length > 0) await supabase.from("wa_message_log").delete().in("id", lost);

  let sent = 0;
  let failed = 0;
  const work = [...byRunner.values()];
  for (let i = 0; i < work.length; i += AT_ONCE) {
    await Promise.all(
      work.slice(i, i + AT_ONCE).map(async ({ runner, sends }) => {
        for (const { job, claim } of sends) {
          try {
            const result = await sendOne(job.campaign, runner, `${runner.countryCode}${runner.phone}`);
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
        }
      })
    );
  }
  return { sent, failed, skipped: lost.length };
}

/**
 * A test send of every set language to any number: with a BIB, that runner's own values and ticket link; without,
 * sample values. Logged with no runner, so it never counts as a runner's reminder.
 */
export async function sendReminderTest(
  event: ReminderEvent,
  destination: string,
  bib: string | null
): Promise<{ who: string; results: { label: string; error: string | null }[] } | { error: string }> {
  const langs = languagesOf(event).filter((l) => l.campaign);
  if (langs.length === 0) return { error: "No reminder template is set up yet" };
  const supabase = createServiceClient();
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
    const { data, error } = await supabase
      .from("registrations")
      .select(RUNNER_COLUMNS)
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
  const results: { label: string; error: string | null }[] = [];
  for (const l of langs) {
    const campaign = l.campaign as string;
    try {
      const result = await sendOne(campaign, runner, destination);
      await supabase.from("wa_message_log").insert({
        channel: "whatsapp",
        template_name: campaign,
        status: "sent",
        provider_message_id: (result.submitted_message_id as string) ?? null,
      });
      results.push({ label: l.label, error: null });
    } catch (err) {
      console.error("AiSensy bib reminder test failed", err);
      results.push({ label: l.label, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return { who: bib ? `BIB ${runner.bib}` : "sample values", results };
}
