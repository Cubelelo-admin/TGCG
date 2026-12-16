import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiPage } from "@/lib/admin-auth";
import { getAdminEvent } from "@/lib/admin-event";
import { reminderStatus, sendReminderBatch, sendReminderTest } from "@/lib/bib-reminder";

export const runtime = "nodejs";
// One "send" call sends up to 40 WhatsApps: 10 runners at a time, English then Hindi to each.
export const maxDuration = 60;

/*
 * BIB collection reminder (Configuration -> WA Group). GET: the counts (View on Configuration). POST: a test send, or
 * the next batch of the send to all (admins only: it messages every expo runner). The page drives the batches.
 */

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("test"),
    eventId: z.string().uuid(),
    phone: z.string().trim().min(1),
    bib: z.string().trim().max(20).optional(),
  }),
  z.object({ action: z.literal("send"), eventId: z.string().uuid(), mode: z.enum(["new", "retry"]) }),
]);

async function findEvent(eventId: string | null) {
  const { events } = await getAdminEvent();
  return events.find((e) => e.id === eventId) ?? null;
}

/** "98765 43210" -> "+919876543210"; "+447700900123" stays. null if it isn't a phone number. */
function e164(raw: string): string | null {
  const plus = raw.startsWith("+");
  const digits = raw.replace(/\D/g, "");
  if (plus) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  return null;
}

export async function GET(request: Request) {
  const gate = await requireApiPage("configuration", "view");
  if (gate.refusal) return gate.refusal;
  const event = await findEvent(new URL(request.url).searchParams.get("eventId"));
  if (!event) return NextResponse.json({ error: "Unknown event" }, { status: 400 });
  const status = await reminderStatus({ id: event.id, slug: event.slug });
  if ("error" in status) return NextResponse.json(status, { status: 500 });
  return NextResponse.json(status);
}

export async function POST(request: Request) {
  const gate = await requireApiPage("configuration", "edit");
  if (gate.refusal) return gate.refusal;
  if (!gate.session.authorized) {
    return NextResponse.json({ error: "Only admins can send the reminder" }, { status: 403 });
  }
  const parsed = postSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  const body = parsed.data;
  const event = await findEvent(body.eventId);
  if (!event) return NextResponse.json({ error: "Unknown event" }, { status: 400 });
  const ev = { id: event.id, slug: event.slug };

  if (body.action === "test") {
    const to = e164(body.phone);
    if (!to) return NextResponse.json({ error: "Enter a 10-digit mobile, or +country code and number" }, { status: 400 });
    const result = await sendReminderTest(ev, to, body.bib || null);
    return NextResponse.json(result, { status: "error" in result ? 502 : 200 });
  }

  const result = await sendReminderBatch(ev, body.mode);
  if ("error" in result) return NextResponse.json(result, { status: 500 });
  const status = await reminderStatus(ev);
  return NextResponse.json({ ...result, status: "error" in status ? null : status });
}
