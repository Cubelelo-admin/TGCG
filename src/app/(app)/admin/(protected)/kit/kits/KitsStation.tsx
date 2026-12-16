"use client";

import { useState } from "react";
import { Button, Card, EmptyState, Icon, SegmentedControl } from "@/components/ds";
import type { InvItemSetup, NotPutAway } from "@/lib/inventory";
import type { RetailBoard } from "@/lib/inventory-shared";
import { alertFrom, type Alert } from "../ScanInput";
import PrintPicker from "../print/PrintPicker";
import { usePrinter } from "../print/PrintNotices";
import { postInventory, usePrintJobs } from "../inventory-client";
import { usePoll } from "../expo-client";
import MakeKits from "../inbound/MakeKits";
import { PlaceView, type LookupAnswer } from "../inbound/InboundViews";

/** What the Kits screen reads from inbound-board: the items (lot sizes, scales) and the Retail board. */
interface KitsBoard {
  ready: boolean;
  items: InvItemSetup[];
  retail: RetailBoard | null;
  /** Stock boxes not put away yet (Put away lists the kit boxes among them). */
  waiting?: NotPutAway[];
}

type Step = "kits" | "place";

/** The steps (docs/kits-role-plan.md choice A). */
export const KITS_STEPS: { value: Step; label: string }[] = [
  { value: "kits", label: "Make kits" },
  { value: "place", label: "Put away" },
];

const MIGRATION_NOTE = "Run migration 0046 first: the inventory tables aren't in the database yet.";

/**
 * The Kits screen on /v (role kits, or an admin's preview), 0064; docs/short-codes-design.md section 7. Make kits left
 * the Inbound phone and lives here, the same MakeKits as the Inventory page: Start, the open build, Print labels at the
 * phone's printer (the pop-up asks when none is saved; the result goes to the bell). Put away takes kit boxes only
 * (choice A): KIT-n, then a location. Reprint: on each kit box just made, and Put away's Reprint a label (choice D).
 * The server allows kits volunteers nothing else (api/admin/kit/inventory kitsRefusal). No runner data.
 */
export default function KitsStation({ eventId, isAdmin = false }: { eventId: string; isAdmin?: boolean }) {
  const [step, setStep] = useState<Step>("kits");
  const [board, setBoard] = useState<KitsBoard | null>(null);
  const [loadError, setLoadError] = useState(false);
  const print = usePrintJobs(eventId);
  const printer = usePrinter();
  const station = printer.station;
  const ensure = printer.managed ? printer.ensure : undefined;

  async function refresh() {
    const res = await postInventory<{ board?: KitsBoard }>({ action: "inbound-board", eventId });
    if (!res.ok || !res.board) {
      setLoadError(true);
      return;
    }
    setLoadError(false);
    setBoard(res.board);
  }
  // Loads now, then every 30 s while the screen is in front (other phones make kits too).
  usePoll(refresh, 30_000);

  /** Prints a kit box's label again. Changes no stock. */
  async function reprint(code: string): Promise<Alert> {
    const at = ensure ? await ensure() : station;
    if (!at) return { tone: "warn", title: "Pick a print station first" };
    const res = await postInventory<{ jobs?: { id: string; ref: string }[] }>({
      action: "print-send",
      eventId,
      station: at,
      kind: "stock_box",
      refs: [code],
    });
    if (res.ok && res.jobs) print.add(res.jobs);
    return alertFrom(res.ok, res.message ?? (res.ok ? "Sent" : "Try again"));
  }

  if (!board) {
    return (
      <Card>
        <p className="text-14 text-ink-muted">{loadError ? "Can't reach the server." : "Loading…"}</p>
        {loadError && (
          <Button size="sm" className="mt-3" onClick={() => void refresh()}>
            <Icon name="refresh" size={14} />
            Try again
          </Button>
        )}
      </Card>
    );
  }
  if (!board.ready) {
    return (
      <Card>
        <EmptyState title={MIGRATION_NOTE} />
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {!printer.managed && <PrintPicker eventId={eventId} jobs={print.jobs} now={print.now} />}
      <SegmentedControl size="md" ariaLabel="Kits" className="self-start" value={step} onChange={setStep} options={KITS_STEPS} />
      {step === "kits" && (
        <MakeKits
          key="kits"
          eventId={eventId}
          isAdmin={isAdmin}
          items={board.items}
          retail={board.retail}
          station={station}
          ensureStation={ensure}
          onChanged={refresh}
          onPrinted={(jobs) => print.add(jobs)}
          onReprint={reprint}
        />
      )}
      {step === "place" && (
        <PlaceView
          key="place"
          kitsOnly
          wide={false}
          waiting={board.waiting ?? []}
          station={station}
          ensureStation={ensure}
          onReprint={reprint}
          onPlaced={() => void refresh()}
          lookup={(code) => postInventory<Omit<LookupAnswer, "ok" | "message">>({ action: "stock-lookup", eventId, code })}
          place={(box, location) => postInventory<{ result?: string }>({ action: "stock-place", eventId, box, location })}
        />
      )}
    </div>
  );
}
