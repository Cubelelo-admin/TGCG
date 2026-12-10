"use client";

import { Button, Icon, Modal } from "@/components/ds";
import type { QrSheet as QrSheetData } from "@/lib/support-shared";

// A6 (105 × 148 mm): only the sheet prints, centred on the page; the modal around it is hidden.
const PRINT_CSS = `
@page { size: A6; margin: 8mm }
@media print {
  body * { visibility: hidden !important }
  .qr-sheet, .qr-sheet * { visibility: visible !important }
  .qr-sheet { position: fixed; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; border: 0 !important; width: auto !important; aspect-ratio: auto !important }
  .qr-sheet img { width: 70mm !important; height: 70mm !important }
}`;

/**
 * Print QR's sheet (docs/expo-page-design.md sections 6.3 and 8): the pass code's QR, the pass code, BIB and category,
 * the event, and when it was printed. No name, no mobile. The server logged the print before it sent this.
 */
export default function QrSheet({ sheet, onClose }: { sheet: QrSheetData; onClose: () => void }) {
  return (
    <Modal
      open
      title="Print QR"
      subtitle="The sheet as it prints (A6). No name or mobile on it."
      icon="print"
      width={420}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>
            Close
          </Button>
          <Button size="sm" variant="dark" onClick={() => window.print()}>
            <Icon name="print" size={16} />
            Print
          </Button>
        </>
      }
    >
      <style>{PRINT_CSS}</style>
      <div className="flex justify-center pt-4">
        <div className="qr-sheet flex aspect-[105/148] w-[280px] flex-col items-center justify-center gap-2 rounded-8 border border-line-secondary bg-white p-5 text-center text-ink">
          {/* eslint-disable-next-line @next/next/no-img-element -- a data URL made by the server */}
          <img src={sheet.qr} alt={`QR of pass ${sheet.passCode}`} className="h-[190px] w-[190px]" />
          <p className="text-18 font-semibold">{sheet.passCode}</p>
          <p className="text-14">
            {sheet.bib ? `BIB ${sheet.bib}` : "No BIB yet"}
            {sheet.category ? ` · ${sheet.category}` : ""}
          </p>
          <p className="text-12 text-ink-tertiary">
            {sheet.event} · {sheet.eventDate}
          </p>
          <p className="text-12 text-ink-tertiary">Printed at the support desk · {sheet.printedAt}</p>
        </div>
      </div>
    </Modal>
  );
}
