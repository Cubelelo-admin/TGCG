import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { EVENT_SLUGS } from "@/lib/bib-lookup";
import { FEEDBACK_RATINGS, feedbackSchema } from "@/lib/feedback-shared";

export const runtime = "nodejs";

/**
 * The race feedback form on the public Results and Gallery pages (0087). No login or OTP: one response per event and
 * mobile number, and sending again from the same number replaces the earlier answers.
 */
export async function POST(request: Request) {
  const parsed = feedbackSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Please check the form." }, { status: 400 });
  }
  const v = parsed.data;
  // A bot filled the hidden field: say thanks and drop it.
  if (v.website) return NextResponse.json({ ok: true });

  const dbSlug = EVENT_SLUGS[v.event];
  if (!dbSlug) return NextResponse.json({ error: "Unknown event." }, { status: 400 });

  const supabase = createServiceClient();
  const { data: ev } = await supabase.from("events").select("id").eq("slug", dbSlug).maybeSingle();
  if (!ev) return NextResponse.json({ error: "Unknown event." }, { status: 400 });

  const ran = v.race !== "did_not_run";
  const row = {
    event_id: ev.id,
    name: v.name,
    phone: v.phone,
    race: v.race,
    bib: v.bib || null,
    ...Object.fromEntries(FEEDBACK_RATINGS.map((r) => [r.key, ran ? (v.ratings[r.key] ?? null) : null])),
    next_time: v.nextTime || null,
    best_thing: ran ? v.bestThing || null : null,
    could_not_attend: ran ? null : v.couldNotAttend || null,
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase.from("race_feedback").upsert(row, { onConflict: "event_id,phone" });
  if (error) {
    console.error("feedback save failed", error.message);
    return NextResponse.json({ error: "Couldn't save your feedback right now. Please try again." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
