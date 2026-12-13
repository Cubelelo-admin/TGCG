"use client";

import type { ReactNode } from "react";
import { Button, Card, DataTable, EmptyState, Icon, StatusPill, type ColumnDef } from "@/components/ds";
import {
  CORP_ITEM_LABEL,
  boxLineText,
  corpItemText,
  fmt,
  type CorpShort,
  type HandoverOrderRow,
  type HandoverOrderView,
} from "@/lib/corporate-shared";
import type { Pretend } from "../../../../v/practice/practice-codes";
import ScanInput, { ResultBanner, type Banner } from "../ScanInput";
import type { ScanVerdict } from "../sound";
import ShortForm, { type ShortInput } from "./ShortForm";

/**
 * The corporate handover desk's views (docs/v-practice-run-part2-design.md 7.1): props in, callbacks out, no request.
 * HandoverStation (the loader) draws them with the real orders and calls; the practice run with pretend ones. The
 * import rule in eslint.config.mjs keeps every kit API client out of this file. No runner details.
 */

// ↓ boxes, shortsText, shortText, OrderPills, Total, totalColumns: moved unchanged from HandoverStation.tsx

const boxes = (n: number) => `${fmt(n)} ${n === 1 ? "box" : "boxes"}`;
const shortsText = (n: number) => `${n} open ${n === 1 ? "short" : "shorts"}`;

function shortText(s: CorpShort) {
  const state =
    s.status === "open"
      ? "open"
      : s.status === "closed"
        ? `closed${s.closedReason ? `: ${s.closedReason}` : ""}`
        : s.taskStatus === "done"
          ? "topped up"
          : "top-up being packed";
  return `Short: ${fmt(s.qty)} × ${corpItemText(s.item, s.size)} · ${state}`;
}

/** The order's state pills (choice D). */
function OrderPills({ row }: { row: HandoverOrderRow }) {
  const zones = row.zones.join(", ");
  return (
    <span className="flex flex-wrap items-center gap-2">
      {row.status === "fulfilled" ? (
        <StatusPill tone="pending">Handed over</StatusPill>
      ) : row.status === "ready" ? (
        <StatusPill tone="active">{zones ? `Ready in ${zones}` : "Ready"}</StatusPill>
      ) : (
        <>
          <StatusPill tone="warning">
            In progress: {row.tasks.done} of {row.tasks.total} items ready
          </StatusPill>
          {row.boxes.staged > 0 && (
            <StatusPill tone="info">
              {boxes(row.boxes.staged)}
              {zones ? ` in ${zones}` : " in a zone"}
            </StatusPill>
          )}
        </>
      )}
      {row.openShorts > 0 && (
        <span className="inline-flex items-center gap-1 text-14 font-medium text-on-tint-orange">
          <Icon name="warning" size={16} />
          {shortsText(row.openShorts)}
        </span>
      )}
    </span>
  );
}

type Total = HandoverOrderView["totals"][number];

const totalColumns: ColumnDef<Total>[] = [
  { key: "item", header: "Item", render: (t) => <span className="text-14 font-medium">{corpItemText(t.item, t.size)}</span> },
  { key: "due", header: "Due", align: "right", width: 72, render: (t) => <span className="text-14">{fmt(t.due)}</span> },
  {
    key: "before",
    header: "Handed over before",
    align: "right",
    width: 112,
    render: (t) => <span className="text-14 text-ink-secondary">{fmt(t.handedBefore)}</span>,
  },
  {
    key: "part",
    header: "In this part",
    align: "right",
    width: 96,
    render: (t) => <span className="text-16 font-semibold">{fmt(t.inPart)}</span>,
  },
  {
    key: "toCome",
    header: "Still to come",
    align: "right",
    width: 96,
    render: (t) =>
      t.toCome > 0 ? (
        <span className="text-14 font-medium text-on-tint-orange">{fmt(t.toCome)}</span>
      ) : (
        <span className="text-14 text-ink-tertiary">0</span>
      ),
  },
];

/** The boxes of the part, those scanned out, and whether every one is (choice B of 0048). The loader shares it. */
export function partProgress(order: HandoverOrderView | null, scanned: string[]) {
  const partCodes = order?.part.map((b) => b.code) ?? [];
  const scannedNow = scanned.filter((c) => partCodes.includes(c));
  const allScanned = partCodes.length > 0 && scannedNow.length === partCodes.length;
  const pct = partCodes.length ? Math.round((scannedNow.length / partCodes.length) * 100) : 0;
  return { partCodes, scannedNow, allScanned, pct };
}

/** The server's part question: items are still to come; hand over the boxes in the zones now? */
export type PartAsk = { staged: number; text: string };

/** The list of orders, ready first. */
export function HandoverList({
  orders,
  flash,
  banner,
  onOpen,
}: {
  /** null while loading. */
  orders: HandoverOrderRow[] | null;
  /** Orders that just became ready: they pulse. */
  flash: string[];
  banner: Banner;
  onOpen: (id: string) => void;
}) {
  return (
    <div className="space-y-4">
      <ResultBanner banner={banner} />
      {orders === null ? (
        <Card>
          <p className="text-14 text-ink-tertiary">Loading orders...</p>
        </Card>
      ) : orders.length === 0 ? (
        <Card>
          <EmptyState title="No corporate order yet." />
        </Card>
      ) : (
        <ul className="space-y-3">
          {orders.map((o) => {
            const lit = flash.includes(o.id);
            const done = o.status === "fulfilled";
            return (
              <li key={o.id}>
                <button
                  type="button"
                  onClick={() => onOpen(o.id)}
                  className={`flex w-full items-center justify-between gap-3 rounded-8 bg-white p-4 text-left shadow-card transition-shadow ${
                    lit ? "animate-pulse ring-4 ring-[#47CD89]" : ""
                  } ${done ? "opacity-60" : ""}`}
                >
                  <span className="min-w-0 space-y-1.5">
                    <span className="block text-20 font-semibold text-ink">{o.company}</span>
                    <span className="block font-mono text-14 text-ink-tertiary">{o.code}</span>
                    <OrderPills row={o} />
                  </span>
                  <Icon name="chevronRight" size={20} className="shrink-0 text-ink-tertiary" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** One open order: what to count, scan every box out, report short, the receiver check, the part confirm, sign off. */
export function HandoverOrderCard({
  order,
  banner,
  busy,
  scanned,
  onScan,
  onBack,
  shortOpen,
  shortError,
  onShortOpen,
  onShortCancel,
  onShortSubmit,
  receiverCheck,
  part,
  onPartCancel,
  onPartConfirm,
  checked,
  onSignOff,
  practice = false,
  pretend = null,
}: {
  /** null while loading. */
  order: HandoverOrderView | null;
  banner: Banner;
  busy: boolean;
  /** Box codes scanned out so far (of any part; partProgress keeps this part's). */
  scanned: string[];
  /** True = counted (beep), false = refused (low tone): see ScanVerdict. */
  onScan: (code: string) => ScanVerdict | Promise<ScanVerdict>;
  onBack: () => void;
  shortOpen: boolean;
  shortError: string | null;
  onShortOpen: () => void;
  onShortCancel: () => void;
  onShortSubmit: (s: ShortInput) => void;
  /** The ReceiverCheck, drawn by the caller with its api. */
  receiverCheck: ReactNode;
  part: PartAsk | null;
  onPartCancel: () => void;
  onPartConfirm: () => void;
  /** The receiver check is complete: picked, code verified, photo. */
  checked: boolean;
  onSignOff: () => void;
  /** Practice runs: practice codes become what they stand for; the Pretend scan for the box expected now. */
  practice?: boolean;
  pretend?: Pretend | null;
}) {
  const row = order?.row;
  const { partCodes, scannedNow, allScanned, pct } = partProgress(order, scanned);
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <p className="text-24 font-semibold text-ink">{row?.company ?? "Loading..."}</p>
          {row && (
            <>
              <p className="font-mono text-14 text-ink-tertiary">{row.code}</p>
              <OrderPills row={row} />
            </>
          )}
        </div>
        <Button onClick={onBack} disabled={busy} className="shrink-0">
          <Icon name="arrowLeft" size={16} />
          All orders
        </Button>
      </div>

      <ResultBanner banner={banner} />

      {order && row && (
        <>
          <Card title="What to count">
            <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
              The rep counts what is in this part against the list before signing.
            </p>
            <DataTable
              columns={totalColumns}
              rows={order.totals}
              rowKey={(t) => `${t.item}-${t.size ?? ""}`}
              minWidth={0}
              empty={<EmptyState title="Nothing due" />}
            />
            {order.itemsToCome.length > 0 && (
              <p className="mt-3 text-14 font-medium text-on-tint-orange">
                Still being packed: {order.itemsToCome.map((i) => CORP_ITEM_LABEL[i]).join(", ")}
              </p>
            )}
            {order.parts.length > 0 && (
              <ul className="mt-3 space-y-1 text-14 text-ink-secondary">
                {order.parts.map((p, i) => (
                  <li key={i}>
                    Handed over {p.at}: {boxes(p.boxes)} to {p.receiverName}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Scan every box out">
            {partCodes.length === 0 ? (
              <p className="text-14 text-ink-tertiary">
                {row.status === "fulfilled"
                  ? `Every box of ${row.company} is handed over.`
                  : `No box of ${row.company} is in a zone yet. This screen updates by itself.`}
              </p>
            ) : (
              <>
                <ScanInput label="Scan each box label" onScan={onScan} disabled={busy} practice={practice} pretend={pretend} />
                <div className="mt-5 flex items-baseline justify-between gap-3">
                  <p className="text-32 font-semibold text-ink">
                    {scannedNow.length} of {partCodes.length}
                  </p>
                  {allScanned && <StatusPill tone="active">All boxes scanned</StatusPill>}
                </div>
                <div
                  className="mt-2 h-3 overflow-hidden rounded-full bg-surface-tertiary"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={partCodes.length}
                  aria-valuenow={scannedNow.length}
                  aria-label="Boxes scanned out"
                >
                  <div
                    className={`h-full rounded-full transition-all ${allScanned ? "bg-[#079455]" : "bg-dark"}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <ul className="mt-4 divide-y divide-line-secondary rounded-8 border border-line">
                  {order.part.map((b) => {
                    const isOut = scannedNow.includes(b.code);
                    return (
                      <li key={b.code} className="flex items-start justify-between gap-3 px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="text-14 font-semibold text-ink">
                            Box #{b.no} <span className="font-mono font-medium text-ink-secondary">{b.code}</span>
                            {b.zone && <span className="ml-2 font-medium text-ink-tertiary">{b.zone}</span>}
                          </p>
                          <ul className="mt-0.5 text-14 text-ink-secondary">
                            {b.lines.map((l, i) => (
                              <li key={i}>{boxLineText(l)}</li>
                            ))}
                          </ul>
                        </div>
                        {isOut ? <StatusPill tone="active">Scanned</StatusPill> : <StatusPill tone="pending">To scan</StatusPill>}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </Card>

          <Card title="Report short">
            {shortOpen ? (
              <ShortForm onSubmit={onShortSubmit} onCancel={onShortCancel} busy={busy} error={shortError} />
            ) : (
              <>
                <p className="-mt-2 mb-3 text-14 text-ink-tertiary">The rep counted fewer than the list? Record it here.</p>
                <Button onClick={onShortOpen} disabled={busy}>
                  <Icon name="alert" size={16} />
                  Report short
                </Button>
              </>
            )}
            {order.shorts.length > 0 && (
              <ul className="mt-3 space-y-1 text-14">
                {order.shorts.map((s) => (
                  <li key={s.id} className={s.status === "open" ? "font-medium text-on-tint-orange" : "text-ink-secondary"}>
                    {shortText(s)}
                    {s.note && <span className="text-ink-tertiary"> · {s.note}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {partCodes.length > 0 && (
            <>
              {receiverCheck}

              {part ? (
                <div role="alert" className="space-y-3 rounded-8 bg-tint-orange px-4 py-3 text-14 font-medium text-on-tint-orange">
                  <p className="flex items-start gap-3">
                    <Icon name="warning" size={20} className="mt-px shrink-0" />
                    <span className="min-w-0">{part.text}</span>
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button onClick={onPartCancel} disabled={busy} className="h-12! w-full">
                      Cancel
                    </Button>
                    <Button variant="dark" onClick={onPartConfirm} disabled={busy} className="h-12! w-full">
                      <Icon name="handover" size={18} />
                      {part.staged === 1 ? "Hand over this box" : `Hand over these ${part.staged}`}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="dark"
                  disabled={busy || !allScanned || !checked}
                  onClick={onSignOff}
                  className="h-14! w-full text-16!"
                >
                  <Icon name="handover" size={20} />
                  Sign off handover
                </Button>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
