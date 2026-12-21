import { z } from "zod";
import { phoneRegex } from "@/lib/registration-schema";

// Race feedback (0087): the public form (src/site/components/FeedbackForm.tsx), /api/feedback and the admin page.
// Import-free of server code, so the form can use the same lists and limits.

export const FEEDBACK_RACES = [
  { value: "42K", en: "42 KM", hi: "42 किमी" },
  { value: "21K", en: "21 KM", hi: "21 किमी" },
  { value: "10K", en: "10 KM", hi: "10 किमी" },
  { value: "6K", en: "6 KM", hi: "6 किमी" },
  { value: "did_not_run", en: "I couldn't run", hi: "मैं दौड़ नहीं पाया/पाई" },
] as const;
export type FeedbackRace = (typeof FEEDBACK_RACES)[number]["value"];

/** The 1–5 ratings, in form order. `key` is the race_feedback column. */
export const FEEDBACK_RATINGS = [
  { key: "rate_overall", en: "The run overall", hi: "पूरी दौड़" },
  { key: "rate_venue", en: "General arrangements at the venue", hi: "वेन्यू की व्यवस्था" },
  { key: "rate_breakfast", en: "Breakfast", hi: "नाश्ता" },
  { key: "rate_route", en: "Route planning", hi: "रूट प्लानिंग" },
  { key: "rate_bib_collection", en: "BIB collection (expo)", hi: "BIB कलेक्शन (एक्सपो)" },
  { key: "rate_water", en: "Water & aid stations", hi: "पानी और सहायता केंद्र" },
  { key: "rate_timing", en: "Timing & results", hi: "टाइमिंग और परिणाम" },
] as const;
export type FeedbackRatingKey = (typeof FEEDBACK_RATINGS)[number]["key"];

export const FEEDBACK_TEXT_MAX = 2000;

const rating = z.number().int().min(1).max(5).nullable().optional();
const text = z.string().trim().max(FEEDBACK_TEXT_MAX).optional();

export const feedbackSchema = z
  .object({
    event: z.string(),
    name: z.string().trim().min(1, "Enter your name").max(100),
    phone: z.string().trim().regex(phoneRegex, "Enter a valid 10-digit mobile number"),
    race: z.enum(FEEDBACK_RACES.map((r) => r.value) as [FeedbackRace, ...FeedbackRace[]]),
    bib: z.string().trim().max(12).optional(),
    ratings: z.object(Object.fromEntries(FEEDBACK_RATINGS.map((r) => [r.key, rating])) as Record<FeedbackRatingKey, typeof rating>),
    nextTime: text,
    bestThing: text,
    couldNotAttend: text,
    /** Honeypot: hidden from people, so anything in it is a bot. */
    website: z.string().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.race === "did_not_run") {
      if (!v.couldNotAttend) ctx.addIssue({ code: "custom", path: ["couldNotAttend"], message: "Tell us why you couldn't run" });
    } else if (!v.ratings.rate_overall) {
      ctx.addIssue({ code: "custom", path: ["ratings", "rate_overall"], message: "Rate the run overall" });
    }
  });
export type FeedbackInput = z.infer<typeof feedbackSchema>;
