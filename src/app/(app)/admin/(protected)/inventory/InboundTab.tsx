"use client";

import InboundStation from "../kit/inbound/InboundStation";
import { useInventoryPrint } from "./print";

/**
 * Inbound (spec 4.2): the volunteers' inbound screen in its admin form (Create, Put away, Correct, Make kits; two
 * columns from lg). Its labels go to the header's print station and show in the header's list.
 */
export default function InboundTab({ eventId }: { eventId: string }) {
  const { print } = useInventoryPrint();
  return (
    <div>
      <p className="mb-4 text-14 text-ink-tertiary">
        The volunteers&apos; Inbound screen, on the laptop. Labels print at the print station above.
      </p>
      <InboundStation eventId={eventId} isAdmin surface="admin" printJobs={print} />
    </div>
  );
}
