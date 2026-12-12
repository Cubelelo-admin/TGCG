/**
 * Registration halt: registration stops while entries are counted, and a
 * "Join the waitlist" WhatsApp button takes its place. Read by the
 * registration form (/register), POST /api/register (which refuses new
 * bookings) and the public Raipur site. No imports, so both sides can use it.
 *
 * To reopen: set RAIPUR_REGISTRATION_HALT to null and move the Raipur
 * registrationDeadlineDate (src/site/content/raipur/index.ts) to the new last day.
 * Reopening for some races only: RAIPUR_REGISTRATION_LIMIT at the bottom.
 */

export type RegistrationHalt = {
  title: string;
  titleHi: string;
  message: string;
  messageHi: string;
  /** One line for tight spots (hero, CTA band). */
  short: string;
  shortHi: string;
  /** WhatsApp chat with the organiser, the waitlist request already typed in. */
  waitlistHref: string;
};

const WAITLIST_TEXT = [
  "Hi, please add me to the waitlist for TGCG Raipur 2026.",
  "नमस्ते, कृपया मुझे TGCG रायपुर 2026 की वेटलिस्ट में जोड़ें।",
  "",
  "Name / नाम:",
  "Race / दौड़ (42K / 21K / 10K / 6K):",
  "Number of runners / धावकों की संख्या:",
].join("\n");

// Lifted 12 Dec 2026: registration reopened for 21K and 42K only (RAIPUR_REGISTRATION_LIMIT below).
// The paused text is kept: to pause again, set RAIPUR_REGISTRATION_HALT to RAIPUR_PAUSED.
export const RAIPUR_REGISTRATION_HALT: RegistrationHalt | null = null;

export const RAIPUR_PAUSED: RegistrationHalt = {
  title: "Registration is paused",
  titleHi: "पंजीकरण अभी रुका हुआ है",
  message:
    "We have paused registration for TGCG Raipur 2026 while we consolidate entries. If slots are left, we will reopen registration on Saturday, 12 December, late evening. Join the waitlist on WhatsApp and we will message you when it opens.",
  messageHi:
    "पंजीकरणों का मिलान करने के लिए TGCG रायपुर 2026 का पंजीकरण अभी रोका गया है। अगर स्लॉट बचे, तो शनिवार, 12 दिसम्बर की देर शाम पंजीकरण फिर से खुलेगा। WhatsApp पर वेटलिस्ट से जुड़ें, पंजीकरण खुलते ही हम आपको संदेश भेजेंगे।",
  short: "If slots are left, it reopens Saturday, 12 December, late evening.",
  shortHi: "स्लॉट बचे तो शनिवार, 12 दिसम्बर की देर शाम फिर खुलेगा।",
  waitlistHref: `https://api.whatsapp.com/send?phone=918305387786&text=${encodeURIComponent(WAITLIST_TEXT)}`,
};

/**
 * Registration open for some races only; every other race is full and closed. The public form shows the rest
 * as "Not available" (Child Runner included) and POST /api/register refuses them, whatever the admin switches say.
 * Admin entry and bulk upload are not limited.
 */
export type RegistrationLimit = {
  /** Category names that stay open on the public form, matched against ticket_categories.name. */
  openCategory: RegExp;
  /** Public-site race slugs (src/site/content/<event>/index.ts) still open; other race cards say "Full". */
  openRaceSlugs: string[];
  title: string;
  titleHi: string;
  message: string;
  messageHi: string;
  /** One line for tight spots (hero, CTA band, phone bar). */
  short: string;
  shortHi: string;
};

/** True when the public form may sell this category under the limit (no limit: always true). */
export function isOpenUnderLimit(limit: RegistrationLimit | null | undefined, categoryName: string): boolean {
  return !limit || limit.openCategory.test(categoryName);
}

// Reopened 12 Dec 2026 (the user's request): 21 KM and 42 KM, Competitive and Non Competitive. 10 KM, 6 KM and
// Child Runner are full. Category names: "42 KM Marathon Competitive", "21 KM Half Marathon Non Competitive", ...
// To open every race again, set this to null.
export const RAIPUR_REGISTRATION_LIMIT: RegistrationLimit | null = {
  openCategory: /^(21|42)\s*KM\b/i,
  openRaceSlugs: ["marathon", "half-marathon"],
  title: "Registration reopened for 21 KM and 42 KM only",
  titleHi: "पंजीकरण फिर से खुला, केवल 21 KM और 42 KM के लिए",
  message:
    "Registration for TGCG Raipur 2026 has reopened for the 42 KM Marathon and the 21 KM Half Marathon, in both Competitive and Non Competitive categories. The 10 KM Beginners Delight and 6 KM Dream Run are full and closed. Last day to register: Monday, 14 December, 11:59 PM.",
  messageHi:
    "TGCG रायपुर 2026 का पंजीकरण 42 KM मैराथन और 21 KM हाफ मैराथन के लिए फिर से खुल गया है, कॉम्पिटिटिव और नॉन-कॉम्पिटिटिव दोनों श्रेणियों में। 10 KM बिगिनर्स डिलाइट और 6 KM ड्रीम रन भर चुकी हैं और बंद हैं। अंतिम तिथि: सोमवार, 14 दिसम्बर, रात 11:59 बजे।",
  short: "Open for 21 KM and 42 KM only. 10 KM and 6 KM are full.",
  shortHi: "केवल 21 KM और 42 KM के लिए खुला। 10 KM और 6 KM भर चुकी हैं।",
};
