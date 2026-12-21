/**
 * Registration halt: registration stops while entries are counted, and a
 * "Join the waitlist" WhatsApp button takes its place. A closed halt
 * (closed: true, e.g. RAIPUR_FULL) says "full and closed" with no waitlist:
 * the site shows its "closed" state, its buttons going to the race-day guide. Read by the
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
  /** WhatsApp chat with the organiser, the waitlist request already typed in. Not on a closed halt. */
  waitlistHref?: string;
  /** Full and closed for good: no waitlist button; the site shows its "closed" state with this notice. */
  closed?: boolean;
  /** The closed notice's button on /register (which has no event basePath): Results & photos. */
  readyHref?: string;
};

const WAITLIST_TEXT = [
  "Hi, please add me to the waitlist for TGCG Raipur 2026.",
  "नमस्ते, कृपया मुझे TGCG रायपुर 2026 की वेटलिस्ट में जोड़ें।",
  "",
  "Name / नाम:",
  "Race / दौड़ (42K / 21K / 10K / 6K):",
  "Number of runners / धावकों की संख्या:",
].join("\n");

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

export const RAIPUR_FULL: RegistrationHalt = {
  closed: true,
  title: "Registration is full and closed",
  titleHi: "पंजीकरण पूर्ण हो गया है और बंद है",
  message:
    "Every race of TGCG Raipur 2026 is full, and registration is now closed. Thank you for running with us on Sunday, 20 December, Raipur! Provisional results are out; the official photos come tonight, and final results and certificates by 15 January.",
  messageHi:
    "TGCG रायपुर 2026 की सभी दौड़ें भर चुकी हैं, और पंजीकरण अब बंद है। रविवार, 20 दिसम्बर को हमारे साथ दौड़ने के लिए धन्यवाद रायपुर! अस्थायी परिणाम आ गए हैं; आधिकारिक फ़ोटो आज रात, और अंतिम परिणाम व सर्टिफिकेट 15 जनवरी तक।",
  short: "All races are full. Thank you, Raipur!",
  shortHi: "सभी दौड़ें भर चुकी हैं। धन्यवाद रायपुर!",
  readyHref: "/raipur/results",
};

// After the race (21 Dec 2026): the next run is announced, registration opens in August 2027. Shown on /register, the
// Raipur home page (hero line and notice) and wherever the closed halt shows; the buttons go to Results & photos.
export const RAIPUR_NEXT_2027: RegistrationHalt = {
  closed: true,
  title: "Registration for TGCG Raipur 2027 opens in August 2027",
  titleHi: "TGCG रायपुर 2027 का पंजीकरण अगस्त 2027 में खुलेगा",
  message:
    "Thank you for running TGCG Raipur 2026! The next run is on Sunday, 19 December 2027, and registration opens in August 2027.",
  messageHi:
    "TGCG रायपुर 2026 में दौड़ने के लिए धन्यवाद! अगली दौड़ रविवार, 19 दिसम्बर 2027 को है, और पंजीकरण अगस्त 2027 में खुलेगा।",
  short: "Next run: Sunday, 19 December 2027.",
  shortHi: "अगली दौड़: रविवार, 19 दिसम्बर 2027।",
  readyHref: "/raipur/results",
};

// Closed 13 Dec 2026 (the user's request): every race full, registration closed, no waitlist.
// Before: paused 11 Dec (RAIPUR_PAUSED); reopened 12 Dec for 21K and 42K only (RAIPUR_21K_42K_ONLY below).
// To pause with a waitlist instead, set this to RAIPUR_PAUSED; to reopen, set it to null.
export const RAIPUR_REGISTRATION_HALT: RegistrationHalt | null = RAIPUR_NEXT_2027; // RAIPUR_FULL until 21 Dec 2026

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

// Closed 13 Dec 2026 (RAIPUR_FULL above), so no limit. To reopen 21K and 42K only, set this to RAIPUR_21K_42K_ONLY
// and RAIPUR_REGISTRATION_HALT to null.
export const RAIPUR_REGISTRATION_LIMIT: RegistrationLimit | null = null;

// 12 to 13 Dec 2026: 21 KM and 42 KM, Competitive and Non Competitive; 10 KM, 6 KM and Child Runner full.
// Category names: "42 KM Marathon Competitive", "21 KM Half Marathon Non Competitive", ...
export const RAIPUR_21K_42K_ONLY: RegistrationLimit = {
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
