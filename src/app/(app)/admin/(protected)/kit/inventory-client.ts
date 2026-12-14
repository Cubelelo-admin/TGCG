"use client";

import { useContext, useRef, useState, useSyncExternalStore } from "react";
import type { PrintJobState } from "@/lib/inventory-shared";
import { usePoll } from "./expo-client";
import { NoticeContext } from "./print/notice-context";

/** POST to the inventory API (0046). Never throws: network / auth problems come back as {ok:false, message}. */
export async function postInventory<T = Record<string, unknown>>(
  body: Record<string, unknown>
): Promise<T & { ok: boolean; message?: string }> {
  try {
    const res = await fetch("/api/admin/kit/inventory", {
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

/* A value kept in this browser's localStorage, read through useSyncExternalStore (null on the server). */
const STORED_EVENT = "tgcg-stored-value";
function subscribeStored(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(STORED_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(STORED_EVENT, onChange);
  };
}

export function useStoredString(key: string): [string | null, (value: string | null) => void] {
  const value = useSyncExternalStore(
    subscribeStored,
    () => window.localStorage.getItem(key),
    () => null
  );
  function set(next: string | null) {
    if (next === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, next);
    window.dispatchEvent(new Event(STORED_EVENT));
  }
  return [value, set];
}

/** The print station this phone (or the admin's laptop) sends labels to. Chosen once, remembered. */
export function usePrintStation() {
  return useStoredString("tgcg-print-station");
}

/** This laptop's own name as a print station. */
export function usePrintName() {
  return useStoredString("tgcg-print-name");
}

/** Still waiting after this long: the station isn't answering. */
const NOT_ANSWERING_MS = 30_000;

export interface SentJob {
  id: string;
  ref: string;
  status: PrintJobState;
  /** When this phone sent it (its own clock). */
  sentAt: number;
}

/** "Printing…" (waiting or printing), "Printed", or after 30 s still waiting, the station isn't answering. */
export function jobLine(job: SentJob, now: number): { text: string; tone: "wait" | "done" | "late" } {
  if (job.status === "printed") return { text: "Printed", tone: "done" };
  if (job.status === "waiting" && now - job.sentAt > NOT_ANSWERING_MS) {
    return { text: "Print station not answering: check the laptop", tone: "late" };
  }
  return { text: "Printing…", tone: "wait" };
}

/**
 * The labels sent from this screen, newest first, with their state. Polls print-status every 2 s while any is not
 * printed yet.
 */
export function usePrintJobs(eventId: string) {
  const [jobs, setJobs] = useState<SentJob[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const pending = jobs.filter((j) => j.status !== "printed");
  // /v (14 Dec): what the printer does goes to the bell and the toast (no-op on the admin pages).
  const notice = useContext(NoticeContext)?.push;
  const [station] = usePrintStation();
  const warned = useRef(new Set<string>());

  usePoll(
    async () => {
      const ids = pending.map((j) => j.id).slice(0, 200);
      if (ids.length === 0) return;
      const res = await postInventory<{ jobs?: { id: string; status: PrintJobState }[] }>({ action: "print-status", eventId, ids });
      const t = Date.now();
      setNow(t);
      if (!res.ok || !res.jobs) return;
      const status = new Map(res.jobs.map((j) => [j.id, j.status]));
      setJobs((list) => list.map((j) => ({ ...j, status: status.get(j.id) ?? j.status })));
      if (!notice) return;
      const on = station ? ` on ${station}` : "";
      const printed = pending.filter((j) => status.get(j.id) === "printed").map((j) => j.ref);
      if (printed.length === 1) notice({ tone: "done", title: `${printed[0]} printed${on}` });
      else if (printed.length > 1) notice({ tone: "done", title: `${printed.length} labels printed${on}`, text: refList(printed) });
      // Still waiting after 30 s: once per label.
      const late = pending.filter(
        (j) => (status.get(j.id) ?? j.status) === "waiting" && t - j.sentAt > NOT_ANSWERING_MS && !warned.current.has(j.id)
      );
      if (late.length > 0) {
        for (const j of late) warned.current.add(j.id);
        notice({
          tone: "warn",
          title: late.length === 1 ? `${late[0].ref} not printed yet` : `${late.length} labels not printed yet`,
          text: `${station ?? "The printer"} isn't answering: check the laptop is on and online.${late.length > 1 ? ` ${refList(late.map((j) => j.ref))}` : ""}`,
        });
      }
    },
    2000,
    pending.length > 0
  );

  function add(sent: { id: string; ref: string }[]) {
    const at = Date.now();
    setNow(at);
    setJobs((list) => [...sent.map((j) => ({ id: j.id, ref: j.ref, status: "waiting" as const, sentAt: at })).reverse(), ...list].slice(0, 100));
  }

  return { jobs, now, add };
}

/** "SB-000178, SB-000179 and 4 more" */
function refList(refs: string[]): string {
  return refs.length <= 4 ? refs.join(", ") : `${refs.slice(0, 3).join(", ")} and ${refs.length - 3} more`;
}

/** What usePrintJobs gives: the sent labels, the clock they are judged by, and add. */
export type PrintJobs = ReturnType<typeof usePrintJobs>;

/** "14:02" */
export const clock = (iso: string | number) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
