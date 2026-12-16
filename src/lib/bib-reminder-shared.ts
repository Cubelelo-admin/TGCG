/*
 * BIB collection reminder (Configuration -> WA Group): the pure parts. No import, so it is client-safe and a scratch
 * check runs it with plain node. One WhatsApp per expo runner with a phone, never twice: a runner's wa_message_log rows
 * of the campaign decide where they stand.
 */

/** A claim ("queued" row) older than this belongs to a send that died: it counts as failed and can be retried. */
export const STALE_CLAIM_MS = 5 * 60 * 1000;

/** At most this many runners per "send" request (the page calls again until none are left). */
export const BATCH = 40;

export interface ReminderRunner {
  id: string;
  name: string;
  phone: string | null;
  countryCode: string;
  bib: string | null;
  race: string | null;
  bookingCode: string | null;
}

/** One wa_message_log row of the campaign. */
export interface ReminderLog {
  id: string;
  registrationId: string;
  status: string;
  at: string;
}

export type RunnerState = "sent" | "sending" | "failed" | "new";

export interface ReminderCounts {
  runners: number;
  noPhone: number;
  sent: number;
  sending: number;
  failed: number;
  /** Runners with a phone and no send yet. */
  left: number;
}

/** Where the send stands, as the Configuration card shows it. */
export interface ReminderStatus {
  envName: string;
  campaignSet: boolean;
  counts: ReminderCounts;
}

/** "sent" wins; then a fresh claim is "sending"; a failed row or a stale claim is "failed"; no row is "new". */
export function runnerStates(logs: ReminderLog[], now: number): Map<string, RunnerState> {
  const rank: Record<RunnerState, number> = { new: 0, failed: 1, sending: 2, sent: 3 };
  const out = new Map<string, RunnerState>();
  for (const l of logs) {
    const s: RunnerState =
      l.status === "sent"
        ? "sent"
        : l.status === "queued" && now - Date.parse(l.at) < STALE_CLAIM_MS
          ? "sending"
          : "failed";
    const was = out.get(l.registrationId);
    if (!was || rank[s] > rank[was]) out.set(l.registrationId, s);
  }
  return out;
}

export function reminderCounts(runners: ReminderRunner[], logs: ReminderLog[], now: number): ReminderCounts {
  const states = runnerStates(logs, now);
  const c: ReminderCounts = { runners: runners.length, noPhone: 0, sent: 0, sending: 0, failed: 0, left: 0 };
  for (const r of runners) {
    const s = states.get(r.id) ?? "new";
    if (s === "sent") c.sent++;
    else if (!r.phone) c.noPhone++;
    else if (s === "sending") c.sending++;
    else if (s === "failed") c.failed++;
    else c.left++;
  }
  return c;
}

/** The next runners to send to: "new" ones (never tried) or "retry" ones (only failed tries). Phone required. */
export function pickNext(runners: ReminderRunner[], logs: ReminderLog[], now: number, mode: "new" | "retry", max: number): ReminderRunner[] {
  const states = runnerStates(logs, now);
  const want: RunnerState = mode === "new" ? "new" : "failed";
  return runners.filter((r) => !!r.phone && (states.get(r.id) ?? "new") === want).slice(0, max);
}

/**
 * After a sender has written its claim rows, whether its claim for one runner wins: no "sent" row, and its claim is
 * the earliest fresh claim (by time, then id). Two admins sending at once then agree on one sender per runner.
 */
export function claimWins(mine: ReminderLog, rows: ReminderLog[], now: number): boolean {
  if (rows.some((r) => r.status === "sent")) return false;
  const fresh = rows.filter((r) => r.status === "queued" && now - Date.parse(r.at) < STALE_CLAIM_MS);
  const first = fresh.reduce<ReminderLog | null>((best, r) => {
    if (!best) return r;
    const d = Date.parse(r.at) - Date.parse(best.at);
    return d < 0 || (d === 0 && r.id < best.id) ? r : best;
  }, null);
  return first?.id === mine.id;
}
