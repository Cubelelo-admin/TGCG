import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import type { FeedbackRatingKey } from "@/lib/feedback-shared";

// Race feedback (0087) for Admin → Registrations → Feedback and its CSV.

export type FeedbackRow = {
  id: string;
  race: string;
  bib: string | null;
  next_time: string | null;
  best_thing: string | null;
  could_not_attend: string | null;
  created_at: string;
  updated_at: string;
  /** Only read with runner contact details on. */
  name?: string;
  phone?: string;
} & Record<FeedbackRatingKey, number | null>;

const BASE =
  "id, race, bib, rate_overall, rate_venue, rate_breakfast, rate_route, rate_bib_collection, rate_water, rate_timing, next_time, best_thing, could_not_attend, created_at, updated_at";
const PAGE_SIZE = 1000; // PostgREST's row cap per response

/** Every response for the event, newest first (paged past the 1000-row cap). */
export async function loadFeedback(eventId: string, contact: boolean): Promise<{ rows: FeedbackRow[]; error: boolean }> {
  const supabase = createServiceClient();
  // A plain string, so the client doesn't parse two select literals into one huge union type.
  const columns: string = contact ? `${BASE}, name, phone` : BASE;
  const rows: FeedbackRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("race_feedback")
      .select(columns)
      .eq("event_id", eventId)
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (error) return { rows, error: true };
    rows.push(...((data ?? []) as unknown as FeedbackRow[]));
    if (!data || data.length < PAGE_SIZE) return { rows, error: false };
  }
}
