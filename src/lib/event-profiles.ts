/**
 * Per-event display copy that isn't in the `events` table: what the ticket
 * page, confirmation emails and WhatsApp messages say about each event.
 * Keyed by events.slug. Safe to import from client components (no secrets —
 * only env var NAMES for the AiSensy campaigns, resolved server-side).
 */

import { RAIPUR_REGISTRATION_HALT, RAIPUR_REGISTRATION_LIMIT, type RegistrationHalt, type RegistrationLimit } from "./registration-halt";

export const DEFAULT_EVENT_SLUG = "tgcg-2026";

export type BibCollectionInfo = {
  schedule: { date: string; time: string }[];
  venue: string;
  /** Second line under the venue name. */
  address?: string;
  /** Small photo of the venue (path under /public) so runners recognise it. */
  image?: string;
  parking?: string;
  mapsUrl: string | null;
};

export type EventProfile = {
  slug: string;
  /** Used in email subjects and the Razorpay checkout description, e.g. "TGCG 2026". */
  shortName: string;
  /** Used as the email sender name and in headings, e.g. "LetsRun TGCG 2026". */
  fullName: string;
  /** Short venue shown on the ticket header and in emails. */
  venueShort: string;
  /** One-line date/time for emails, e.g. "20 Dec 2026, 4:00 AM IST". */
  dateTimeLine: string;
  /** Event logo in the ticket header (a path under /public, with its pixel size for the aspect ratio). */
  ticketLogo: { src: string; alt: string; width: number; height: number };
  /** Split date for the ticket card's date badge. */
  ticketDate: { day: string; month: string; year: string; weekday: string };
  /** null hides the "View BIB Collection Details" button. */
  bibCollection: BibCollectionInfo | null;
  /**
   * The ticket page's "Race Booklet & FAQ" link (a stable /api/assets/<id> link whose PDF is uploaded under
   * Admin → Configuration → Race Assets), or null to hide the button.
   */
  raceBookletHref: string | null;
  /** The ticket page's "Get Race Ready" button (public race-ready page: BIB number, BIB collection, pacers, timings). null keeps the BIB collection popup. */
  raceReadyHref: string | null;
  /** Whether the ticket page shows the WhatsApp group picker (configured under Admin → Configuration, TGCG 2026 only for now). */
  showWaGroups: boolean;
  /**
   * Names of the env vars holding this event's approved AiSensy campaign
   * names. A template's static text names the event, so a new event needs
   * its own approved templates — an unset var just skips WhatsApp (email
   * still goes out).
   */
  aisensyRegistrationCampaignEnv: string;
  aisensyBookingSummaryCampaignEnv: string;
  /** Kit collected at the expo desk (kit flow v2, 0037): sent to each runner after the handover scan. */
  aisensyKitCollectedCampaignEnv: string;
  /** Corporate order fully handed over (gap 6): "collected by HR", to each runner of the order. */
  aisensyCorpCollectedCampaignEnv: string;
  /**
   * BIB collection reminder (Configuration -> WA Group), one template per language, sent in this order: each expo runner
   * with a phone gets each once, when an admin sends it. An unset var leaves that language out.
   */
  aisensyBibReminderCampaignEnvs: { label: string; env: string }[];
  /**
   * GST added on top of ticket + add-on prices at checkout (0 = the category prices are charged as-is).
   * Applied server-side in /api/register; the stored amount_inr is the GST-inclusive amount actually charged.
   */
  gstPercent: number;
  /** Small print under the checkout total when no GST is added; null shows nothing. */
  priceNote: string | null;
  /** The registration form's heading over the non_competitive tickets. */
  nonCompetitiveLabel: string;
  /** Registration paused (src/lib/registration-halt.ts): the form shows this notice and /api/register refuses bookings. null = open. */
  registrationHalt: RegistrationHalt | null;
  /** Open for some races only (src/lib/registration-halt.ts): the rest show "Not available" and /api/register refuses them. null = all races. */
  registrationLimit: RegistrationLimit | null;
};

/** Amount including GST, rounded to the paisa. Shared by the checkout summary and /api/register so both agree. */
export function addGst(amountInr: number, gstPercent: number): number {
  return Math.round(amountInr * (100 + gstPercent)) / 100;
}

const PROFILES: Record<string, EventProfile> = {
  "tgcg-2026": {
    slug: "tgcg-2026",
    shortName: "TGCG 2026",
    fullName: "LetsRun TGCG 2026",
    venueShort: "CBD Square, Naya Raipur",
    dateTimeLine: "20 Dec 2026, 4:00 AM IST",
    ticketLogo: { src: "/events/raipur/logo-tgcg-raipur.png", alt: "HIRA The Great Chhattisgarh Run", width: 2067, height: 862 },
    ticketDate: { day: "20", month: "DEC", year: "2026", weekday: "SUNDAY" },
    bibCollection: {
      schedule: [
        { date: "18 Dec 2026", time: "12 PM – 7 PM" },
        { date: "19 Dec 2026", time: "11 AM – 3 PM" },
      ],
      venue: "Town Hall",
      address: "Collectorate Garden, Kachari Chowk, Raipur, Chhattisgarh 492001",
      image: "/events/raipur/bib-venue-townhall.jpg",
      parking: "Multi level parking",
      mapsUrl: "https://maps.app.goo.gl/yWgNTQfqKScXoh917",
    },
    raceBookletHref: "/api/assets/race-information",
    raceReadyHref: "/raipur/race-ready",
    showWaGroups: true,
    aisensyRegistrationCampaignEnv: "AISENSY_REGISTRATION_CAMPAIGN",
    aisensyBookingSummaryCampaignEnv: "AISENSY_BOOKING_SUMMARY_CAMPAIGN",
    aisensyKitCollectedCampaignEnv: "AISENSY_KIT_COLLECTED_CAMPAIGN",
    aisensyCorpCollectedCampaignEnv: "AISENSY_CORP_COLLECTED_CAMPAIGN",
    aisensyBibReminderCampaignEnvs: [
      { label: "English", env: "AISENSY_BIB_REMINDER_CAMPAIGN" },
      { label: "Hindi", env: "AISENSY_BIB_REMINDER_CAMPAIGN_HI" },
    ],
    gstPercent: 0, // live pricing (₹1,750 / ₹1,450) is charged as-is — don't change without the organiser's say-so
    priceNote: "Prices are excluding GST and Booking Fees",
    nonCompetitiveLabel: "All Non Competitive Tickets",
    registrationHalt: RAIPUR_REGISTRATION_HALT,
    registrationLimit: RAIPUR_REGISTRATION_LIMIT,
  },

  // Keep in sync with the events row (supabase/migrations/0034_raigarh_2027_details.sql) and the public
  // site's src/site/content/raigarh/index.ts.
  "raigarh-2027": {
    slug: "raigarh-2027",
    shortName: "TGCG Raigarh 2027",
    fullName: "LetsRun TGCG Raigarh 2027",
    venueShort: "Mini Stadium, Raigarh",
    dateTimeLine: "7 Feb 2027, 6:00 AM IST",
    ticketLogo: { src: "/events/raigarh/logo-tgcg-raigarh-purple.png", alt: "Singhal The Great Run Chhattisgarh, Raigarh", width: 2000, height: 1066 },
    ticketDate: { day: "07", month: "FEB", year: "2027", weekday: "SUNDAY" },
    bibCollection: {
      schedule: [
        { date: "5 Feb 2027", time: "3 PM – 7 PM" },
        { date: "6 Feb 2027", time: "11 AM – 5 PM" },
      ],
      venue: "Srijan Sabhakaksh (Srijan Kaksh)",
      address: "District Collectorate campus, Raigarh, Chhattisgarh",
      mapsUrl: null, // TODO: Google Maps link once the organiser confirms it
    },
    raceBookletHref: "/api/assets/raigarh-race-information", // the race-info page until its PDF is uploaded
    raceReadyHref: null, // no race-ready page for Raigarh yet: the ticket page shows the BIB collection popup
    showWaGroups: false,
    aisensyRegistrationCampaignEnv: "AISENSY_REGISTRATION_CAMPAIGN_RAIGARH",
    aisensyBookingSummaryCampaignEnv: "AISENSY_BOOKING_SUMMARY_CAMPAIGN_RAIGARH",
    aisensyKitCollectedCampaignEnv: "AISENSY_KIT_COLLECTED_CAMPAIGN_RAIGARH",
    aisensyCorpCollectedCampaignEnv: "AISENSY_CORP_COLLECTED_CAMPAIGN_RAIGARH",
    aisensyBibReminderCampaignEnvs: [
      { label: "English", env: "AISENSY_BIB_REMINDER_CAMPAIGN_RAIGARH" },
      { label: "Hindi", env: "AISENSY_BIB_REMINDER_CAMPAIGN_HI_RAIGARH" },
    ],
    gstPercent: 0, // flat ₹500 per race, no tax line (organiser, 2 Dec 2026)
    priceNote: null,
    nonCompetitiveLabel: "Non Competitive & 6 KM Dream Run", // every 6 KM runner can win a cash prize (0088)
    registrationHalt: null,
    registrationLimit: null,
  },
};

/** Falls back to TGCG 2026's profile for an unknown slug (e.g. a row with no event join). */
export function getEventProfile(slug: string | null | undefined): EventProfile {
  return (slug && PROFILES[slug]) || PROFILES[DEFAULT_EVENT_SLUG];
}

export function isKnownEventSlug(slug: string): boolean {
  return slug in PROFILES;
}
