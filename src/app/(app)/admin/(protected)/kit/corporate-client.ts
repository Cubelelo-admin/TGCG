"use client";

/** POST to the corporate API (0047). Never throws: network / auth problems come back as {ok:false, message}. */
export async function postCorp<T = Record<string, unknown>>(
  body: Record<string, unknown>
): Promise<T & { ok: boolean; message?: string }> {
  try {
    const res = await fetch("/api/admin/kit/corporate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) return { ok: false, message: "Signed out: reload and sign in again" } as never;
    if (res.status === 403) return { ok: false, message: "Your role can't do that" } as never;
    if (!res.ok) return { ok: false, message: json.error ?? json.message ?? "Server error: try again" } as never;
    return json;
  } catch {
    return { ok: false, message: "No connection: try again" } as never;
  }
}
