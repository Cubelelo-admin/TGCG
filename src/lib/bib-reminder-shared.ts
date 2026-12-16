/*
 * BIB collection reminder (Configuration -> WA Group): the pure parts. No import, so it is client-safe and a scratch
 * check runs it with plain node. Two templates (English, Hindi), each its own AiSensy campaign: every expo runner with
 * a phone gets each message once, never twice. A runner's wa_message_log rows of a campaign decide where they stand.
 */

/** A claim ("queued" row) older than this belongs to a send that died: it counts as failed and can be retried. */
export const STALE_CLAIM_MS = 5 * 60 * 1000;

/** At most this many messages per "send" request (the page calls again until none are left). */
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

/** One wa_message_log row of a reminder campaign. */
export interface ReminderLog {
  id: string;
  registrationId: string;
  campaign: string;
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

/** One language's template, as the Configuration card shows it. */
export interface ReminderLanguage {
  label: string;
  envName: string;
  campaignSet: boolean;
  counts: ReminderCounts;
}

/** Where the send stands: one entry per language, in sending order (English first). */
export interface ReminderStatus {
  languages: ReminderLanguage[];
}

/** One campaign's states. "sent" wins; then a fresh claim is "sending"; a failed row or a stale claim is "failed"; no row is "new". */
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

/** One campaign's counts over the runners (logs: that campaign's rows). */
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

export interface ReminderJob {
  runner: ReminderRunner;
  campaign: string;
}

/**
 * The next messages to send: for each runner in turn, the campaigns (in the order given) still "new" for them, or
 * "failed" in a retry. Phone required. Stops before going over max messages, but never splits a runner's messages.
 */
export function pickJobs(
  runners: ReminderRunner[],
  logs: ReminderLog[],
  campaigns: string[],
  now: number,
  mode: "new" | "retry",
  max: number
): ReminderJob[] {
  const want: RunnerState = mode === "new" ? "new" : "failed";
  const states = new Map(campaigns.map((c) => [c, runnerStates(logs.filter((l) => l.campaign === c), now)]));
  const jobs: ReminderJob[] = [];
  for (const r of runners) {
    if (!r.phone) continue;
    const mine = campaigns.filter((c) => (states.get(c)?.get(r.id) ?? "new") === want);
    if (mine.length === 0) continue;
    if (jobs.length > 0 && jobs.length + mine.length > max) break;
    for (const c of mine) jobs.push({ runner: r, campaign: c });
  }
  return jobs;
}

/**
 * After a sender has written its claim rows, whether its claim for one runner and campaign wins (rows: that runner's
 * rows of that campaign): no "sent" row, and its claim is the earliest fresh claim (by time, then id). Two admins
 * sending at once then agree on one sender per message.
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
