/**
 * Registration halt: registration stops while entries are counted, and a
 * "Join the waitlist" WhatsApp button takes its place. Read by the
 * registration form (/register), POST /api/register (which refuses new
 * bookings) and the public Raipur site. No imports, so both sides can use it.
 *
 * To reopen: set RAIPUR_REGISTRATION_HALT to null and move the Raipur
 * registrationDeadlineDate (src/site/content/raipur/index.ts) to the new last day.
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

export const RAIPUR_REGISTRATION_HALT: RegistrationHalt | null = {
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
