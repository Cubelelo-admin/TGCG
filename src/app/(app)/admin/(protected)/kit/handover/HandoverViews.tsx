"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Button, Card, EmptyState, Icon, StatusPill, buttonClass } from "@/components/ds";
import {
  CORP_ITEM_LABEL,
  corpItemText,
  fmt,
  type CorpShort,
  type HandoverOrderRow,
  type HandoverOrderView,
} from "@/lib/corporate-shared";
import type { Pretend } from "../../../../v/practice/practice-codes";
import ScanInput, { ResultBanner, type Banner } from "../ScanInput";
import NowCard, { StickyActions } from "../NowCard";
import type { ScanVerdict } from "../sound";
import ShortForm, { type ShortInput } from "./ShortForm";

/**
 * The corporate handover desk's views (docs/v-practice-run-part2-design.md 7.1): props in, callbacks out, no request.
 * HandoverStation (the loader) draws them with the real orders and calls; the practice run with pretend ones. The
 * import rule in eslint.config.mjs keeps every kit API client out of this file. No runner details.
 */

// ↓ boxes, shortsText, shortText, OrderPills: moved unchanged from HandoverStation.tsx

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

/** The boxes of the part, those scanned out, and whether every one is (choice B of 0048). The loader shares it. */
export function partProgress(order: HandoverOrderView | null, scanned: string[]) {
  const partCodes = order?.part.map((b) => b.code) ?? [];
  const scannedNow = scanned.filter((c) => partCodes.includes(c));
  const allScanned = partCodes.length > 0 && scannedNow.length === partCodes.length;
  const pct = partCodes.length ? Math.round((scannedNow.length / partCodes.length) * 100) : 0;
  return { partCodes, scannedNow, allScanned, pct };
}

/** 18 Dec: what a scan at step 1 stands for: a box label, or the box's newest manifest (as at the drop, 0074). */
export function boxOfScan(order: HandoverOrderView, code: string): { code: string; manifest?: string } | { refuse: string } {
  if (!/^MF-[1-9]\d*$/.test(code)) return { code };
  const box = order.part.find((b) => b.manifest === code);
  if (box) return { code: box.code, manifest: code };
  const old = order.part.find((b) => b.oldManifests?.includes(code));
  if (old) {
    return {
      refuse: `${code} is an old manifest of ${old.code}: scan ${old.manifest ? `${old.manifest} or ` : ""}the box label ${old.code}`,
    };
  }
  return { refuse: `${code} isn't the manifest of a box waiting for this handover` };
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

/**
 * The handover summary (17 Dec): the QR of its link for the receiver to scan (no sign-in: the link is signed), and
 * Download PDF for the desk. The PDF lists every box of the order handed over so far.
 */
export function SummaryQr({ url, final }: { url: string; final: boolean }) {
  const [qr, setQr] = useState<{ url: string; src: string } | null>(null);
  useEffect(() => {
    let live = true;
    void import("qrcode").then(({ default: QRCode }) =>
      QRCode.toDataURL(url, { margin: 1, width: 560, errorCorrectionLevel: "M" }).then((src) => {
        if (live) setQr({ url, src });
      })
    );
    return () => {
      live = false;
    };
  }, [url]);
  return (
    <div className="flex flex-col items-center gap-3 rounded-8 border border-line bg-white p-4 text-center">
      <p className="text-16 font-semibold text-ink">{final ? "Handover summary (PDF)" : "Handed over so far (PDF)"}</p>
      <p className="text-14 text-ink-secondary">Receiver: scan this with your phone camera to download every box handed over.</p>
      {qr?.url === url ? (
        // eslint-disable-next-line @next/next/no-img-element -- a data: URL made here
        <img src={qr.src} alt="QR code: the handover summary PDF" width={240} height={240} className="h-60 w-60" />
      ) : (
        <div className="flex h-60 w-60 items-center justify-center rounded-8 bg-surface-tertiary text-14 text-ink-tertiary">Making the QR...</div>
      )}
      <a href={`${url}?download=1`} className={buttonClass({ className: "h-12! w-full max-w-xs" })}>
        <Icon name="download" size={18} />
        Download PDF
      </a>
    </div>
  );
}

/** A sign-off just went through: what was handed over, and the summary to scan. */
export function HandoverDone({
  company,
  code,
  message,
  final,
  summaryUrl,
  onClose,
}: {
  company: string;
  code: string;
  message: string;
  /** The order is complete (fulfilled). */
  final: boolean;
  summaryUrl: string | null;
  onClose: () => void;
}) {
  return (
    <div className="space-y-3">
      <div className="min-w-0">
        <p className="truncate text-20 font-semibold text-ink">{company}</p>
        <p className="font-mono text-14 text-ink-tertiary">{code}</p>
      </div>
      <NowCard tone="done" label={final ? "Handover complete" : "Part handed over"} title={message} />
      {summaryUrl && <SummaryQr url={summaryUrl} final={final} />}
      <StickyActions>
        <Button variant="dark" onClick={onClose} className="h-12! w-full text-16!">
          <Icon name="list" size={16} />
          All orders
        </Button>
      </StickyActions>
    </div>
  );
}

/** The handover's steps, in order (15 Dec): one screen each, the timeline on top. */
const STEPS = ["Boxes", "Receiver", "Count & sign"] as const;
type StepNo = 0 | 1 | 2;

/** The timeline: done steps ticked, this one dark, a warning sign where a step needs attention; reached steps tap. */
function Timeline({
  at,
  reach,
  warn,
  onGo,
  busy,
}: {
  at: StepNo;
  reach: StepNo;
  warn: (string | null)[];
  onGo: (i: StepNo) => void;
  busy: boolean;
}) {
  return (
    <ol className="flex items-start" aria-label="Handover steps">
      {STEPS.map((label, i) => {
        const done = i < reach && i !== at;
        const here = i === at;
        const w = warn[i];
        return (
          <li key={label} className="relative flex flex-1 flex-col items-center">
            {i > 0 && (
              <span
                aria-hidden="true"
                className={`absolute right-1/2 top-4 h-0.5 w-full -translate-y-1/2 ${i <= reach ? "bg-dark" : "bg-line"}`}
              />
            )}
            <button
              type="button"
              disabled={busy || i > reach || here}
              onClick={() => onGo(i as StepNo)}
              aria-current={here ? "step" : undefined}
              className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 text-14 font-semibold ${
                here
                  ? "border-dark bg-dark text-white"
                  : done
                    ? "border-[#079455] bg-[#079455] text-white"
                    : "border-line bg-white text-ink-tertiary"
              }`}
            >
              {done ? <Icon name="check" size={16} /> : i + 1}
              {w && (
                <span className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-[#F79009] text-white">
                  <Icon name="warning" size={12} />
                </span>
              )}
            </button>
            <span className={`mt-1 text-center text-12 ${here ? "font-semibold text-ink" : "text-ink-tertiary"}`}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** A step's warning line (the timeline's sign, in words). */
function StepWarning({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="status" className="flex items-start gap-2 rounded-8 bg-tint-orange px-3 py-2 text-14 font-medium text-on-tint-orange">
      <Icon name="warning" size={18} className="mt-px shrink-0" />
      <span className="min-w-0">{text}</span>
    </p>
  );
}

/**
 * One open order (docs/volunteer-now-card-design.md 3, Handover; 15 Dec: one step per screen). The timeline on top:
 * Boxes (scan every box of the part out), Receiver (pick, code, photo), Count & sign (what to count, report short,
 * sign off). A step moves on by itself once it is done; Back (or a tap on the timeline) returns to an earlier one. A
 * step that needs attention (boxes still being packed, no receiver listed, open shorts) carries a warning sign.
 * The ReceiverCheck stays mounted (hidden off its step), so its pick, code and photo survive Back and Next.
 */
export function HandoverOrderCard({
  order,
  banner,
  busy,
  scanned,
  onScan,
  onSkipScan,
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
  /** Admins only (17 Dec): the boxes have already gone to the company: count them all as scanned out. */
  onSkipScan?: () => void;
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
  // The furthest step open: boxes, then the receiver, then count & sign.
  const reach: StepNo = !allScanned ? 0 : !checked ? 1 : 2;
  const [at, setAt] = useState<StepNo>(reach);
  // A step just done moves the screen on; a step undone (a box no longer in the part) moves it back.
  const [seen, setSeen] = useState<StepNo>(reach);
  if (seen !== reach) {
    setSeen(reach);
    setAt(reach > seen ? reach : (Math.min(at, reach) as StepNo));
  }
  const zones = row?.zones.join(", ") ?? "";
  const openShorts = order?.shorts.filter((s) => s.status === "open").length ?? 0;
  const toCome = order?.totals.some((t) => t.toCome > 0) || (order?.itemsToCome.length ?? 0) > 0;
  const warn: (string | null)[] = order
    ? [
        partCodes.length === 0
          ? "No box of this order is in a zone yet"
          : order.itemsToCome.length > 0
            ? `Not every box is ready: ${order.itemsToCome.map((i) => CORP_ITEM_LABEL[i]).join(", ")} still being packed`
            : null,
        order.receivers.length === 0 ? "No receiver is listed for this company yet" : null,
        openShorts > 0 ? `${shortsText(openShorts)} on this order` : toCome ? "A part handover: some items are still to come" : null,
      ]
    : [null, null, null];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-20 font-semibold text-ink">{row?.company ?? "Loading..."}</p>
          {row && <p className="font-mono text-14 text-ink-tertiary">{row.code}</p>}
        </div>
        <Button onClick={onBack} disabled={busy} className="shrink-0">
          <Icon name="list" size={16} />
          All orders
        </Button>
      </div>

      {order && row && (
        <Timeline at={at} reach={reach} warn={warn} onGo={setAt} busy={busy} />
      )}

      <ResultBanner banner={banner} />

      {order && row && (
        <>
          {partCodes.length === 0 ? (
            <NowCard
              label="Nothing to hand over now"
              title={row.status === "fulfilled" ? `Every box of ${row.company} is handed over.` : `No box of ${row.company} is in a zone yet.`}
            >
              {row.status !== "fulfilled" && <p className="text-16 text-ink-secondary">This screen updates by itself.</p>}
              {order.summaryUrl && <SummaryQr url={order.summaryUrl} final={row.status === "fulfilled"} />}
            </NowCard>
          ) : (
            at === 0 && (
              <>
                <NowCard label="Step 1 of 3 · Boxes" title={`Scan box ${Math.min(scannedNow.length + 1, partCodes.length)} of ${partCodes.length}`}>
                  <StepWarning text={warn[0]} />
                  <p className="text-16 text-ink-secondary">
                    {zones ? `Fetch them from ${zones}. ` : ""}Every box is scanned out before anyone signs.
                  </p>
                  <ScanInput
                    big
                    label="Scan each box label or manifest (CB-… or MF-…)"
                    onScan={onScan}
                    disabled={busy}
                    practice={practice}
                    pretend={pretend}
                    cameraRun
                    answer={banner}
                    cameraInfo={`${row.company} · ${scannedNow.length} of ${partCodes.length} scanned out`}
                  />
                  <div>
                    <p className="text-18 font-semibold tabular-nums text-ink">
                      {scannedNow.length} of {partCodes.length} scanned out
                    </p>
                    <div
                      className="mt-2 h-3 overflow-hidden rounded-full bg-surface-tertiary"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={partCodes.length}
                      aria-valuenow={scannedNow.length}
                      aria-label="Boxes scanned out"
                    >
                      <div className="h-full rounded-full bg-dark transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <ul className="flex flex-wrap gap-2">
                    {order.part.map((b) => {
                      const isOut = scannedNow.includes(b.code);
                      return (
                        <li
                          key={b.code}
                          className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-14 ${
                            isOut ? "border-[#079455] bg-tint-green text-on-tint-green" : "border-line bg-white text-ink-secondary"
                          }`}
                        >
                          {isOut && <Icon name="check" size={14} />}
                          <span className="font-mono font-semibold">{b.code}</span>
                          {b.zone && <span className="text-ink-tertiary">{b.zone}</span>}
                        </li>
                      );
                    })}
                  </ul>
                  {onSkipScan && !allScanned && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-secondary pt-3">
                      <p className="text-14 text-ink-tertiary">Admin: have the boxes already gone to the company?</p>
                      <Button onClick={onSkipScan} disabled={busy} className="h-11! shrink-0">
                        Skip scanning: go to the receiver
                      </Button>
                    </div>
                  )}
                </NowCard>
              </>
            )
          )}

          {partCodes.length > 0 && (
            <div className={at === 1 ? "space-y-3" : "hidden"}>
              <StepWarning text={warn[1]} />
              {receiverCheck}
            </div>
          )}

          {partCodes.length > 0 && at === 2 && (
            <>
              <NowCard tone="done" label="Step 3 of 3 · Count & sign" title="Count with the receiver, then sign off">
                <StepWarning text={warn[2]} />
                <ul className="divide-y divide-line-secondary">
                  {order.totals.map((t) => (
                    <li key={`${t.item}-${t.size ?? ""}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2 text-16">
                      <span className="font-semibold text-ink">{corpItemText(t.item, t.size)}</span>
                      {t.separately ? (
                        <span className="text-ink-secondary">{fmt(t.due)} handed over separately</span>
                      ) : (
                        <span className="tabular-nums text-ink-secondary">
                          <span className="font-semibold text-ink">{fmt(t.inPart)} now</span>
                          {t.handedBefore > 0 && <> · {fmt(t.handedBefore)} before</>} · {fmt(t.due)} due
                          {t.toCome > 0 && <span className="font-medium text-on-tint-orange"> · {fmt(t.toCome)} to come</span>}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                {order.parts.length > 0 && (
                  <ul className="space-y-1 text-14 text-ink-secondary">
                    {order.parts.map((p, i) => (
                      <li key={i}>
                        Handed over {p.at}: {boxes(p.boxes)} to {p.receiverName}
                      </li>
                    ))}
                  </ul>
                )}
              </NowCard>
              {(shortOpen || order.shorts.length > 0) && (
                <Card title="Report short">
                  {shortOpen && <ShortForm onSubmit={onShortSubmit} onCancel={onShortCancel} busy={busy} error={shortError} />}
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
              )}
            </>
          )}

          {partCodes.length > 0 && (
            <StickyActions>
              {at === 2 && part ? (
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
                <>
                  {at === 2 && !shortOpen && (
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-14 text-ink-tertiary">Something missing? Report it first</p>
                      <Button onClick={onShortOpen} disabled={busy} className="h-11! shrink-0">
                        Report short
                      </Button>
                    </div>
                  )}
                  <div className="flex gap-2">
                    {at > 0 && (
                      <Button onClick={() => setAt((at - 1) as StepNo)} disabled={busy} className="h-12! shrink-0 px-4!">
                        <Icon name="arrowLeft" size={16} />
                        Back
                      </Button>
                    )}
                    {at < 2 ? (
                      <Button
                        variant="dark"
                        disabled={busy || at >= reach}
                        onClick={() => setAt((at + 1) as StepNo)}
                        className="h-12! min-w-0 flex-1 text-16!"
                      >
                        {at >= reach ? (at === 0 ? "Scan every box first" : "Receiver, code and photo first") : "Next"}
                        {at < reach && <Icon name="arrowRight" size={16} />}
                      </Button>
                    ) : (
                      <Button variant="dark" disabled={busy || !allScanned || !checked} onClick={onSignOff} className="h-12! min-w-0 flex-1 text-16!">
                        <Icon name="handover" size={20} />
                        Sign off handover
                      </Button>
                    )}
                  </div>
                </>
              )}
            </StickyActions>
          )}
        </>
      )}
    </div>
  );
}
