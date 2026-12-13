/*
 * Gap 6 (docs/corporate-collected-whatsapp-design.md): the pure parts of the "collected by HR" WhatsApp. No import,
 * so a scratch check runs them with plain node; client-safe too.
 */

/** A runner of a corporate order, as the sender and the Handovers line need them. */
export interface CorpRunner {
  id: string;
  name: string;
  phone: string | null;
  countryCode: string;
  bib: string | null;
}

/** One wa_message_log row of the campaign. */
export interface CorpLog {
  registrationId: string;
  status: string;
}

/** Who gets the message now: a phone, and no "sent" row of this campaign yet (design 2: never twice). */
export function pickRecipients(runners: CorpRunner[], logs: CorpLog[]): CorpRunner[] {
  const sent = new Set(logs.filter((l) => l.status === "sent").map((l) => l.registrationId));
  return runners.filter((r) => !!r.phone && !sent.has(r.id));
}

/** The Handovers counts over the order's runners (choice G: failed only if no send to them succeeded). */
export function whatsAppCounts(runners: CorpRunner[], logs: CorpLog[]): { sent: number; failed: number; noPhone: number } {
  const ids = new Set(runners.map((r) => r.id));
  const sent = new Set<string>();
  const failed = new Set<string>();
  for (const l of logs) {
    if (!ids.has(l.registrationId)) continue;
    if (l.status === "sent") sent.add(l.registrationId);
    else if (l.status === "failed") failed.add(l.registrationId);
  }
  for (const id of sent) failed.delete(id);
  return { sent: sent.size, failed: failed.size, noPhone: runners.filter((r) => !r.phone).length };
}

/** The value of "WhatsApp to runners" on the completing part (design 4, choice F). */
export function whatsAppText(envName: string, campaignSet: boolean, c: { sent: number; failed: number; noPhone: number }): string {
  if (!campaignSet) return `not set up (${envName})`;
  if (c.sent === 0 && c.failed === 0) return `none sent${c.noPhone > 0 ? ` · ${c.noPhone} no phone` : ""}`;
  return `${c.sent} sent · ${c.failed} failed · ${c.noPhone} no phone`;
}

/** "17 Dec, 6:20 pm" in IST: the Expo's "kit collected" format (choice D). */
export function istTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}
