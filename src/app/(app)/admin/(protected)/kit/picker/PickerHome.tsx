"use client";

import type { ReactNode } from "react";
import { Button, Card, StatusPill } from "@/components/ds";
import NowCard, { NOW_BUTTON } from "../NowCard";

/**
 * The picker's screen between tasks (docs/volunteer-now-card-design.md 3, Picker): the Now card first (paused: Start;
 * active: waiting; a ringing offer: the offer card itself), then the status card with Pause and the items. Shared by
 * PickerStation and the picker practice. No request: the caller passes the calls in.
 */
export default function PickerHome({
  active,
  queued,
  offer,
  busy,
  canStart,
  itemsLine,
  items,
  connError = false,
  onStart,
  onPause,
}: {
  active: boolean;
  /** Tasks waiting in the queue. */
  queued: number;
  /** The ringing offer (OfferCard), drawn by the caller: the Now card while it rings. */
  offer: ReactNode;
  busy: boolean;
  /** Start needs at least one item. */
  canStart: boolean;
  /** One line under the title: "Your items: T-shirt, BIB", or what to do without items. */
  itemsLine: string;
  /** The items section: a volunteer's pills and note, an admin's I pick boxes. */
  items: ReactNode;
  connError?: boolean;
  onStart: () => void;
  onPause: () => void;
}) {
  const now = offer ? (
    offer
  ) : active ? (
    <NowCard label="You're active" title="Waiting for a task">
      <p className="text-16 text-ink-secondary">
        {queued} in the queue · {itemsLine}
      </p>
    </NowCard>
  ) : (
    <NowCard label="You're paused" title="Tap Start to get tasks">
      <p className="text-16 text-ink-secondary">{itemsLine}</p>
      <Button variant="green" onClick={onStart} disabled={busy || !canStart} className={NOW_BUTTON}>
        Start
      </Button>
    </NowCard>
  );
  return (
    <>
      {now}
      <Card>
        {active && (
          <div className="mb-4 flex flex-col gap-2">
            {offer && <p className="text-16 text-ink-secondary">You&apos;re active · finish this task to get the next one</p>}
            {/* With an offer on screen, Pause hands it back (0032). */}
            <Button onClick={onPause} disabled={busy} className="h-12! w-full text-16!">
              Pause
            </Button>
          </div>
        )}
        {items}
        {connError && (
          <p className="mt-3">
            <StatusPill tone="expired">Connection problem: retrying</StatusPill>
          </p>
        )}
      </Card>
    </>
  );
}
