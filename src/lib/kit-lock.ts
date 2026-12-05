/*
 * The corporate lock (0047, choice C). A trigger on registrations refuses a change to a runner in a corporate order
 * with an error that starts "KIT LOCK: ". The routes answer 409 with the rest of it as the message.
 */

const PREFIX = "KIT LOCK: ";

/** The text after "KIT LOCK: " in a PostgREST error message, or null when it isn't the lock. */
export function lockMessage(error: { message?: string } | null | undefined): string | null {
  const message = error?.message ?? "";
  const at = message.indexOf(PREFIX);
  if (at < 0) return null;
  return message.slice(at + PREFIX.length).trim() || null;
}
