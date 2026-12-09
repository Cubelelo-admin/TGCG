"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { alertFrom, type Alert } from "../kit/ScanInput";
import { postExpo } from "../kit/expo-client";
import { postInventory } from "../kit/inventory-client";

/** A whole number from a text field, or null when it isn't one. */
export const int = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);
/** A number (decimals allowed) from a text field, or null. */
export const num = (v: string) => (/^\d+(\.\d+)?$/.test(v.trim()) ? Number(v.trim()) : null);

export type Action = ReturnType<typeof useAction>;

/**
 * Runs one admin action on the inventory API (0046+) or the expo API (desks, counts, box sizes), shows its answer as
 * a banner, and on ok reloads the tab's server data (router.refresh), so every card shows what the database holds.
 */
export function useAction(api: "inventory" | "expo") {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<Alert | null>(null);

  async function run(body: Record<string, unknown>) {
    setBusy(true);
    const res = api === "expo" ? await postExpo(body) : await postInventory(body);
    setBusy(false);
    setAlert(alertFrom(res.ok, res.message ?? (res.ok ? "Done" : "Failed")));
    if (res.ok) router.refresh();
    return res;
  }

  return { busy, alert, setAlert, run };
}
