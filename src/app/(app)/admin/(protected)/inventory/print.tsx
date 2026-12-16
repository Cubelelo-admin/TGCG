"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import Link from "next/link";
import { Button, Icon, buttonClass } from "@/components/ds";
import type { PrintKind } from "@/lib/inventory-shared";
import { alertFrom, type Alert } from "../kit/ScanInput";
import PrintPicker from "../kit/print/PrintPicker";
import { postInventory, usePrintJobs, usePrintStation, type PrintJobs } from "../kit/inventory-client";

/** Sends labels of one kind to this browser's print station; the answer as an alert. */
export type Send = (kind: PrintKind, refs: string[]) => Promise<Alert>;

interface InventoryPrint {
  eventId: string;
  print: PrintJobs;
  send: Send;
  /** View on Inventory (0058): every print is a print-send (a write), so every print button renders nothing. */
  readOnly: boolean;
}

const PrintContext = createContext<InventoryPrint | null>(null);

/**
 * One print station for the whole Inventory page (spec section 3). The header's picker, every tab's Print buttons
 * and the Inbound tab share this browser's station (tgcg-print-station) and one list of sent labels.
 */
export function InventoryPrintProvider({
  eventId,
  readOnly = false,
  children,
}: {
  eventId: string;
  readOnly?: boolean;
  children: ReactNode;
}) {
  const print = usePrintJobs(eventId);
  const [station] = usePrintStation();

  const send: Send = async (kind, refs) => {
    if (!station) return { tone: "warn", title: "Pick a print station first", text: "Or print an A4 sheet from the Labels page." };
    if (refs.length === 0) return { tone: "warn", title: "Nothing to print" };
    const res = await postInventory<{ jobs?: { id: string; ref: string }[] }>({ action: "print-send", eventId, station, kind, refs });
    if (res.ok && res.jobs) print.add(res.jobs);
    return alertFrom(res.ok, res.message ?? (res.ok ? "Sent" : "Try again"));
  };

  return <PrintContext.Provider value={{ eventId, print, send, readOnly }}>{children}</PrintContext.Provider>;
}

export function useInventoryPrint(): InventoryPrint {
  const value = useContext(PrintContext);
  if (!value) throw new Error("useInventoryPrint outside InventoryPrintProvider");
  return value;
}

/** The header's print station picker (compact), with the labels sent from every tab. */
export function InventoryPrintPicker() {
  const { eventId, print } = useInventoryPrint();
  return <PrintPicker eventId={eventId} jobs={print.jobs} now={print.now} compact />;
}

/** Print N labels (to the station) / A4 sheet / 4 × 6 labels (BIB files: the spine sheet), for one label kind. type: the Labels page's ?type=. */
export function PrintActions({
  kind,
  type,
  refs,
  setAlert,
}: {
  kind: PrintKind;
  type: string;
  refs: string[];
  setAlert: (a: Alert) => void;
}) {
  const { send, readOnly } = useInventoryPrint();
  const [busy, setBusy] = useState(false);
  if (readOnly) return null;
  return (
    <>
      <Button
        size="sm"
        disabled={busy || refs.length === 0}
        onClick={async () => {
          setBusy(true);
          setAlert(await send(kind, refs));
          setBusy(false);
        }}
      >
        <Icon name="print" size={14} />
        Print {refs.length === 1 ? "1 label" : `${refs.length} labels`}
      </Button>
      <Link href={`/admin/labels?type=${type}&format=a4`} className={buttonClass({ variant: "outline", size: "sm" })}>
        A4 sheet
      </Link>
      {type === "folders" ? (
        <a href="/api/admin/labels/spines" download className={buttonClass({ variant: "outline", size: "sm" })}>
          Spine sheet (PDF)
        </a>
      ) : (
        <Link href={`/admin/labels?type=${type}&format=qr`} className={buttonClass({ variant: "outline", size: "sm" })}>
          4 × 6 labels
        </Link>
      )}
    </>
  );
}

/** One row's Print button. */
export function RowPrint({ kind, code, setAlert }: { kind: PrintKind; code: string; setAlert: (a: Alert) => void }) {
  const { send, readOnly } = useInventoryPrint();
  const [busy, setBusy] = useState(false);
  if (readOnly) return null;
  return (
    <Button
      size="sm"
      aria-label={`Print ${code}`}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        setAlert(await send(kind, [code]));
        setBusy(false);
      }}
    >
      <Icon name="print" size={14} />
      Print
    </Button>
  );
}
