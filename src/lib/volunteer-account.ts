/**
 * Volunteer sign-in is a user ID + 6-digit PIN (no Google, no email). Under the hood each volunteer
 * is still a Supabase Auth user, so sessions, middleware, roles and every email-keyed kit record work
 * unchanged: the user ID maps to an internal email on a reserved domain, and the PIN is its password.
 *
 * - An admin creates the user ID and first PIN (Configuration → Volunteers); the account is flagged
 *   `app_metadata.pin_must_change`, so the volunteer sets their own PIN on first sign-in.
 * - An admin can reset a PIN at any time, which sets the flag again.
 * - `.invalid` is reserved (RFC 2606): no mail can ever go there, and Supabase rejects it on public
 *   sign-up, so nobody can register a volunteer ID themselves. Only the service role creates these.
 *
 * Safe to import from client components (no secrets).
 */

export const VOLUNTEER_EMAIL_DOMAIN = "volunteer.tgcg.invalid";

/** 3–30 chars: lowercase letters, digits, dot, dash, underscore; starts with a letter or digit. */
export const USER_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,29}$/;
export const USER_ID_RULE = "3–30 characters: letters, digits, dot, dash or underscore";

export const PIN_LENGTH = 6;
export const PIN_PATTERN = /^\d{6}$/;

export function normalizeUserId(raw: string): string {
  return raw.trim().toLowerCase();
}

export function volunteerEmail(userId: string): string {
  return `${normalizeUserId(userId)}@${VOLUNTEER_EMAIL_DOMAIN}`;
}

/** The user ID behind a volunteer account's internal email; null for any other email (admins, old Google volunteers). */
export function volunteerUserId(email: string | null | undefined): string | null {
  if (!email) return null;
  const suffix = `@${VOLUNTEER_EMAIL_DOMAIN}`;
  const lower = email.toLowerCase();
  return lower.endsWith(suffix) ? lower.slice(0, -suffix.length) : null;
}

/** What to show for an account: the user ID for a PIN account, otherwise the email itself. */
export function accountLabel(email: string | null | undefined): string {
  return volunteerUserId(email) ?? email ?? "";
}

/**
 * Why a PIN a volunteer chooses isn't acceptable, or null if it is. Admin-set PINs only need the
 * format: they're temporary by design.
 */
export function weakPinReason(pin: string): string | null {
  if (!PIN_PATTERN.test(pin)) return `Enter exactly ${PIN_LENGTH} digits`;
  if (/^(\d)\1+$/.test(pin)) return "Don't use the same digit six times";
  const digits = pin.split("").map(Number);
  const step = digits[1] - digits[0];
  if (Math.abs(step) === 1 && digits.every((d, i) => i === 0 || d - digits[i - 1] === step)) {
    return "Don't use a straight run like 123456";
  }
  return null;
}
