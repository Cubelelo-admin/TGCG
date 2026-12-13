import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { sendWhatsAppTemplate } from "@/lib/aisensy";
import { getEventProfile } from "@/lib/event-profiles";
import { allRows } from "@/lib/inventory";
import { istTime, pickRecipients, whatsAppCounts, whatsAppText, type CorpLog, type CorpRunner } from "@/lib/corp-collected-shared";

/*
 * Gap 6 (docs/corporate-collected-whatsapp-design.md): when a corporate order is fully handed over, each of its
 * runners with a phone gets the "collected by HR" WhatsApp once. The kit API calls notifyCorpCollected after its
 * answer; Corporate → Handovers shows corpWhatsAppText on the part that completed the order.
 */

/** At most this many WhatsApps in flight at once (design 3). */
const AT_ONCE = 10;

type OrderInfo = { fulfilledAt: string | null; envName: string; campaign: string | null };

/** The order's completion time and its event's campaign (env var name, and its value when set). */
async function loadOrderInfo(orderId: string): Promise<OrderInfo | null> {
  const supabase = createServiceClient();
  const { data: o } = await supabase.from("kit_orders").select("event_id, fulfilled_at").eq("id", orderId).maybeSingle();
  const order = o as { event_id: string; fulfilled_at: string | null } | null;
  if (!order) return null;
  const { data: ev } = await supabase.from("events").select("slug").eq("id", order.event_id).maybeSingle();
  const envName = getEventProfile((ev as { slug: string } | null)?.slug).aisensyCorpCollectedCampaignEnv;
  return { fulfilledAt: order.fulfilled_at, envName, campaign: process.env[envName] || null };
}

type RunnerRow = {
  registration_id: string;
  registrations: { full_name: string; phone: string | null; phone_country_code: string; bib_number: string | null } | null;
};

/** The order's runners (kit_order_runners, 0047). A failed read is an empty list: nothing is sent. */
async function loadRunners(orderId: string): Promise<CorpRunner[]> {
  const supabase = createServiceClient();
  const rows = await allRows<RunnerRow>("corp collected runners", (from, to) =>
    supabase
      .from("kit_order_runners")
      .select("registration_id, registrations(full_name, phone, phone_country_code, bib_number)")
      .eq("order_id", orderId)
      .order("registration_id")
      .range(from, to)
  );
  return rows.map((r) => ({
    id: r.registration_id,
    name: r.registrations?.full_name ?? "",
    phone: r.registrations?.phone || null,
    countryCode: r.registrations?.phone_country_code ?? "+91",
    bib: r.registrations?.bib_number ?? null,
  }));
}

/** Every wa_message_log row of the campaign; null when the read fails (choice C: then nothing is sent). */
async function loadLogs(campaign: string): Promise<CorpLog[] | null> {
  const supabase = createServiceClient();
  const out: CorpLog[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("wa_message_log")
      .select("registration_id, status")
      .eq("template_name", campaign)
      .order("id")
      .range(from, from + 999);
    if (error) {
      console.error("corp collected: wa_message_log read failed", error);
      return null;
    }
    const got = (data ?? []) as { registration_id: string | null; status: string }[];
    for (const r of got) if (r.registration_id) out.push({ registrationId: r.registration_id, status: r.status });
    if (got.length < 1000) return out;
  }
}

/**
 * Sends the "collected by HR" WhatsApp to each runner of a fully handed over order who has a phone and hasn't had it
 * (values: name, BIB, time). Unset campaign env var = skipped. Never throws: the handover is done either way.
 */
export async function notifyCorpCollected(orderId: string): Promise<void> {
  try {
    const order = await loadOrderInfo(orderId);
    if (!order) return;
    const campaign = order.campaign;
    if (!campaign) {
      console.warn(`${order.envName} not set — skipping corporate collected WhatsApp`);
      return;
    }
    const [runners, logs] = await Promise.all([loadRunners(orderId), loadLogs(campaign)]);
    if (!logs) return;
    const to = pickRecipients(runners, logs);
    const at = istTime(order.fulfilledAt ?? new Date().toISOString());
    const supabase = createServiceClient();
    for (let i = 0; i < to.length; i += AT_ONCE) {
      await Promise.all(
        to.slice(i, i + AT_ONCE).map(async (r) => {
          try {
            const result = await sendWhatsAppTemplate({
              campaignName: campaign,
              destinationPhoneE164: `${r.countryCode}${r.phone}`,
              userName: r.name,
              templateParams: [r.name, r.bib ?? "—", at],
            });
            await supabase.from("wa_message_log").insert({
              registration_id: r.id,
              channel: "whatsapp",
              template_name: campaign,
              status: "sent",
              provider_message_id: (result.submitted_message_id as string) ?? null,
            });
          } catch (err) {
            console.error("AiSensy corporate collected send failed", err);
            await supabase.from("wa_message_log").insert({
              registration_id: r.id,
              channel: "whatsapp",
              template_name: campaign,
              status: "failed",
              error: err instanceof Error ? err.message : String(err),
            });
          }
        })
      );
    }
  } catch (err) {
    console.error("notifyCorpCollected failed", err);
  }
}

/** Design 4: "312 sent · 3 failed · 5 no phone", "none sent" or "not set up (…)"; null for an unknown order. */
export async function corpWhatsAppText(orderId: string): Promise<string | null> {
  const order = await loadOrderInfo(orderId);
  if (!order) return null;
  if (!order.campaign) return whatsAppText(order.envName, false, { sent: 0, failed: 0, noPhone: 0 });
  const [runners, logs] = await Promise.all([loadRunners(orderId), loadLogs(order.campaign)]);
  return whatsAppText(order.envName, true, whatsAppCounts(runners, logs ?? []));
}
