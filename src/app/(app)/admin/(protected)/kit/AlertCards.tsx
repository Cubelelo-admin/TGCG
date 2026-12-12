"use client";

import { useState } from "react";
import { Button, StatusPill } from "@/components/ds";
import type { KitAlert } from "@/lib/alerts-shared";
import type { TaskKind } from "@/lib/expo";
import { KIND_LABEL, elapsed } from "./expo-client";

/*
 * Declined, over-60 s and (0060) not answered alerts (0053, choices F-I) as red cards: the push's title, what happened
 * (live), Seen and, on an over-60 s or not answered alert, Release with an inline confirm. The desk screen shows its
 * own desk's; the floor board all.
 */

const taskLabel = (k: string) => KIND_LABEL[k as TaskKind] ?? k;

export function alertLine(a: KitAlert, now: number): string {
  const who = a.picker ?? "A picker";
  if (a.kind === "declined") {
    return `${who} ${a.givenBack ? "gave it back" : "declined it"}: ${a.ended ? "taken again" : "back in the queue"}`;
  }
  if (a.kind === "unanswered") {
    return a.startedAt ? `${who} hasn't answered: ringing ${elapsed(a.startedAt, now)}` : `${who} hasn't answered`;
  }
  return a.startedAt ? `${who} accepted it ${elapsed(a.startedAt, now)} ago` : `${who} accepted it`;
}

export default function AlertCards({
  alerts,
  now,
  busy,
  onSeen,
  onRelease,
  readOnly = false,
}: {
  alerts: KitAlert[];
  now: number;
  busy: boolean;
  /** View on the Floor board (0058): the alerts without Seen or Release. */
  readOnly?: boolean;
  onSeen: (a: KitAlert) => void;
  onRelease: (a: KitAlert) => void;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  if (alerts.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" role="alert">
      {alerts.map((a) => {
        const canRelease = (a.kind === "overdue" || a.kind === "unanswered") && !a.ended && !readOnly;
        return (
          <div key={a.id} className="rounded-12 border border-[#FDA29B] bg-tint-red px-4 py-3">
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-16 font-semibold text-on-tint-red">{a.title}</p>
                <p className="text-14 text-ink">
                  {alertLine(a, now)}
                  <span className="text-ink-tertiary">
                    {" "}
                    · {a.orderKind === "corporate" ? (a.company ?? a.orderCode) : `Desk ${a.station}`}
                    {a.hole ? ` · ${a.hole}` : ""}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {a.seenAt ? (
                  <StatusPill tone="pending">Seen by {a.seenLabel ?? "someone"}</StatusPill>
                ) : readOnly ? (
                  <StatusPill tone="pending">Not seen</StatusPill>
                ) : (
                  <Button onClick={() => onSeen(a)} disabled={busy}>
                    Seen
                  </Button>
                )}
                {canRelease && confirming !== a.id && (
                  <Button variant="dark" onClick={() => setConfirming(a.id)} disabled={busy}>
                    Release
                  </Button>
                )}
              </div>
            </div>
            {canRelease && confirming === a.id && (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#FDA29B] pt-3">
                <p className="min-w-0 flex-1 text-14 text-ink">
                  Release the {taskLabel(a.taskKind)} task of {a.orderCode}? {a.picker ?? "The picker"} is paused and the
                  next picker gets it.
                </p>
                <Button
                  variant="dark"
                  disabled={busy}
                  onClick={() => {
                    setConfirming(null);
                    onRelease(a);
                  }}
                >
                  Yes, release
                </Button>
                <Button onClick={() => setConfirming(null)} disabled={busy}>
                  Keep waiting
                </Button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
