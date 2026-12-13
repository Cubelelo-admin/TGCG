/*
 * Time on the volunteer screens, with no API client: the restock view (and the practice run) draw it.
 * expo-client re-exports it, so its callers don't change.
 */

/** "3:07" since an ISO time. */
export function elapsed(fromIso: string, now: number) {
  const s = Math.max(0, Math.floor((now - Date.parse(fromIso)) / 1000));
  const ss = String(s % 60).padStart(2, "0");
  // 0:42, 12:05; past an hour 1:12:40; past a day 6 d 18 h (0053: stock low since setup read 9724:10).
  if (s < 3600) return `${Math.floor(s / 60)}:${ss}`;
  if (s < 86400) return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${ss}`;
  return `${Math.floor(s / 86400)} d ${Math.floor(s / 3600) % 24} h`;
}
