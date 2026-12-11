/** Configuration → Access: one POST helper for the Users and Levels views. The answer is the 0058 function's words. */
export async function postAccess(body: Record<string, unknown>): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch("/api/admin/access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
    return { ok: res.ok && json.ok === true, message: json.message ?? json.error ?? "Server error: try again" };
  } catch {
    return { ok: false, message: "No connection: try again" };
  }
}

/** "10 Dec" (and "10 Dec 18:20" with time), in India. */
export function shortWhen(iso: string, withTime = false): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const date = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  if (!withTime) return date;
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
  return `${date} ${time}`;
}
