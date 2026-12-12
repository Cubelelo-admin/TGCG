/**
 * Decline and over-60 s alerts (0053, choices F-I), as `kit_alerts_open` lists them. Client-safe: the desk, the
 * floor board and the corporate board show them. No runner names.
 */
export interface KitAlert {
  id: string;
  /** unanswered (0060): an offer that rang alert_after_s with no answer. */
  kind: "declined" | "overdue" | "unanswered";
  /** A declined alert: the task had been accepted (the picker gave it back). */
  givenBack: boolean;
  orderId: string;
  orderCode: string;
  orderKind: "expo" | "corporate";
  company: string | null;
  station: string;
  hole: string | null;
  taskKind: string;
  /** The picker who declined or is slow. */
  picker: string | null;
  raisedAt: string;
  /** Over-60 s: when the task was accepted. Not answered: when the offer was made. */
  startedAt: string | null;
  rings: number;
  seenLabel: string | null;
  seenAt: string | null;
  ended: boolean;
  /** Still ringing (not seen, not ended). */
  ringing: boolean;
  /** The push's words. */
  title: string;
  body: string;
}

export interface KitAlerts {
  /** The over-60 s setting, in seconds. */
  afterS: number;
  alerts: KitAlert[];
}

export const NO_ALERTS: KitAlerts = { afterS: 60, alerts: [] };

/** The picker siren delay (0061): an open offer sirens once it is this many seconds old. 0 = at once. */
export const DEFAULT_SIREN_AFTER_S = 10;
export const SIREN_AFTER_MAX_S = 60;
