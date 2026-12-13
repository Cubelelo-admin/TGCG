"use client";

import { Button, Card, EmptyState, Icon, StatusPill, TextField } from "@/components/ds";
import type { BinAlert, RefillRow, RefillSource, RestockBoard, StockBox } from "@/lib/expo";
import { ITEM_NAME, type InvItem } from "@/lib/inventory-shared";
import type { Pretend } from "../../../../v/practice/practice-codes";
import ScanInput, { ResultBanner, type Alert } from "../ScanInput";
import type { ScanVerdict } from "../sound";
import { elapsed } from "../time";

/**
 * The restock screen's view (docs/v-practice-run-part2-design.md 7.1): props in, callbacks out, no request.
 * RestockStation (the loader) draws it with the real board and calls; the practice run with pretend ones.
 */

/** Waiting longer than this turns the timer red. */
const URGENT_SECONDS = 120;

/** A scanned stock box (refill-box-info). */
export interface BoxInfo {
  code: string;
  item: InvItem;
  size: string | null;
  qtyLeft: number;
  status: string;
  retail: boolean;
  location: string | null;
}

/** The desk stack a kit or SUPERHERO box needs: its floor kind and the words. */
export function stackFor(box: BoxInfo): { kind: StockBox["kind"]; ask: string } | null {
  if (box.item === "kit") return { kind: "bag", ask: "Scan the desk's kit stack (BAG-A)" };
  if (box.item === "superhero") return { kind: "superhero", ask: "Scan the desk's SUPERHERO stack (KID-A)" };
  return null;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

export function RestockView({
  board,
  serverNow,
  banner,
  busy,
  connError,
  box,
  to,
  qty,
  onQty,
  onScan,
  onRefill,
  onClearBox,
  confirmUndo,
  onConfirmUndo,
  onUndo,
  onRefilled,
  practice = false,
  pretend = null,
}: {
  board: RestockBoard;
  /** The server's clock now, for the waiting timers. */
  serverNow: number;
  banner: Alert | null;
  busy: boolean;
  connError: boolean;
  /** The box being emptied, the desk stack it goes to (kit and SUPERHERO boxes) and how many. */
  box: BoxInfo | null;
  to: string | null;
  qty: string;
  onQty: (qty: string) => void;
  /** True = taken (beep), false = refused (low tone): see ScanVerdict. */
  onScan: (code: string) => ScanVerdict | Promise<ScanVerdict>;
  onRefill: (n: number) => void;
  onClearBox: () => void;
  confirmUndo: boolean;
  onConfirmUndo: (asking: boolean) => void;
  onUndo: () => void;
  onRefilled: (bin: string) => void;
  /** Practice runs: practice codes become what they stand for; the Pretend scan for the code expected now. */
  practice?: boolean;
  pretend?: Pretend | null;
}) {
  const stock = board.stock;
  const stockByCode = new Map(stock.map((b) => [b.code, b]));
  const stack = box ? stackFor(box) : null;
  const label = box && stack && !to ? stack.ask : "Scan a stock box (SB-…), or a refilled BIB folder's label";
  const dest = box ? (box.item === "tshirt" ? `TS-${box.size ?? "?"}` : to) : null;
  const n = Number(qty);
  const mine = board.myLastRefill;
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-18 font-semibold text-ink">
              {board.open.length === 0 ? "All bins stocked" : `${board.open.length} to refill`}
            </p>
            <p className="text-14 text-ink-tertiary">
              T-shirts, kits, SUPERHERO BIBs: scan the stock box, then how many. BIB folders: scan the label after refilling.
            </p>
          </div>
          {connError && <StatusPill tone="expired">Retrying</StatusPill>}
        </div>
        <div className="mt-4">
          <ScanInput label={label} onScan={onScan} disabled={busy} practice={practice} pretend={pretend} />
        </div>
        {box && (
          <div className="mt-3 rounded-12 border-2 border-dark p-3.5">
            <p className="text-16 text-ink">
              <span className="font-mono font-semibold">{box.code}</span> · {ITEM_NAME[box.item] ?? box.item}
              {box.size ? ` ${box.size}` : ""} · {box.qtyLeft} left · {box.retail || box.item === "kit" ? "Retail" : "Corporate"}
            </p>
            <p className="mt-1 text-14 text-ink-secondary">
              {dest ? (
                <>
                  → <span className="font-mono text-18 font-bold text-ink">{dest}</span>
                </>
              ) : (
                stack?.ask
              )}
            </p>
            {(!stack || to) && (
              <form
                className="mt-3 flex items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  onRefill(n);
                }}
              >
                <TextField
                  label="How many"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={box.qtyLeft}
                  value={qty}
                  onChange={(e) => onQty(e.target.value)}
                  className="w-28"
                />
                <Button type="submit" variant="dark" disabled={busy || !qty}>
                  Refill
                </Button>
                <Button type="button" onClick={() => onRefill(box.qtyLeft)} disabled={busy}>
                  Whole box ({box.qtyLeft})
                </Button>
              </form>
            )}
            <Button size="sm" className="mt-3" onClick={onClearBox} disabled={busy}>
              <Icon name="undo" size={14} />
              Clear {box.code}
            </Button>
          </div>
        )}
      </Card>

      <ResultBanner banner={banner} />

      {mine && (
        <Card>
          {confirmUndo ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-auto text-14 text-ink">
                Take {mine.qty} back out of {mine.floor} and into {mine.box}?
              </p>
              <Button variant="dark" size="sm" onClick={onUndo} disabled={busy}>
                Yes, undo
              </Button>
              <Button size="sm" onClick={() => onConfirmUndo(false)} disabled={busy}>
                Keep it
              </Button>
            </div>
          ) : (
            <Button size="sm" onClick={() => onConfirmUndo(true)} disabled={busy}>
              <Icon name="undo" size={14} />
              Undo: {mine.floor} +{mine.qty} from {mine.box}
            </Button>
          )}
        </Card>
      )}

      {board.open.length === 0 ? (
        <Card>
          <EmptyState title="Nothing to refill. You'll hear a chime when a box runs low or a picker flags a bin." />
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {board.open.map((a) => (
            <AlertRow
              key={a.id}
              alert={a}
              box={stockByCode.get(a.bin) ?? null}
              sources={a.sources}
              serverNow={serverNow}
              busy={busy}
              onRefilled={() => onRefilled(a.bin)}
            />
          ))}
        </ul>
      )}

      {stock.length > 0 && <StockCard stock={stock} />}

      <RecentCard refills={board.recentRefills} cleared={board.recent.filter((a) => !stockByCode.has(a.bin))} />
    </div>
  );
}

// ↓ RecentCard, AlertRow, StockCard, levels: moved unchanged from RestockStation.tsx

/** Refills from stock boxes and BIB folders marked refilled, newest first. */
function RecentCard({ refills, cleared }: { refills: RefillRow[]; cleared: BinAlert[] }) {
  const rows = [
    ...refills.map((r) => ({ key: r.id, at: r.at, code: r.floor, text: `+${r.qty} from ${r.box}`, undone: r.undone })),
    ...cleared
      .filter((a) => a.resolvedAt)
      .map((a) => ({ key: a.id, at: a.resolvedAt as string, code: a.bin, text: "refilled", undone: false })),
  ]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 10);
  if (rows.length === 0) return null;
  return (
    <Card title="Recently refilled">
      <ul className="divide-y divide-line-secondary">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center justify-between gap-3 py-2.5">
            <span className="min-w-0 text-14 text-ink-secondary">
              <span className={r.undone ? "text-ink-muted line-through" : ""}>
                <span className="font-mono text-16 font-semibold">{r.code}</span> {r.text}
              </span>
              {r.undone && <span className="ml-1.5 text-ink-muted">(undone)</span>}
            </span>
            <span className="shrink-0 text-12 text-ink-tertiary">{time(r.at)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function AlertRow({
  alert,
  box,
  sources,
  serverNow,
  busy,
  onRefilled,
}: {
  alert: BinAlert;
  /** Set when the bin is a floor count: it is refilled from a stock box, not with the button. */
  box: StockBox | null;
  /** Where to take from (a floor count), or null (a BIB folder). */
  sources: RefillSource[] | null;
  serverNow: number;
  busy: boolean;
  onRefilled: () => void;
}) {
  const waited = Math.max(0, Math.floor((serverNow - Date.parse(alert.raisedAt)) / 1000));
  const urgent = waited >= URGENT_SECONDS || (box !== null && box.count === 0);
  return (
    <li className={`rounded-12 border-2 p-4 ${urgent ? "border-[#FDA29B] bg-tint-red" : "border-[#F7B27A] bg-tint-orange"}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="break-all font-mono text-24 font-semibold text-ink">{alert.bin}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-14 text-ink-secondary">
            {box && (
              <span className="font-semibold text-ink">
                {box.count} left{alert.system ? "" : " · a picker found it empty"} ·
              </span>
            )}
            <Icon name="clock" size={16} className="shrink-0" />
            Waiting{" "}
            <span className={`font-mono font-semibold tabular-nums ${urgent ? "text-[#B42318]" : "text-ink"}`}>
              {elapsed(alert.raisedAt, serverNow)}
            </span>
            {alert.reports > 1 && <span className="text-ink-tertiary">· flagged {alert.reports}×</span>}
          </p>
        </div>
        {!box && (
          <Button variant="dark" onClick={onRefilled} disabled={busy} className="h-12! shrink-0 px-5!">
            <Icon name="check" size={18} />
            Refilled
          </Button>
        )}
      </div>
      {box &&
        (sources && sources.length > 0 ? (
          <div className="mt-2.5">
            <p className="text-12 font-semibold uppercase tracking-wide text-ink-tertiary">Take from:</p>
            <ul className="mt-1 flex flex-col gap-0.5">
              {sources.map((s) => (
                <li key={s.code} className="text-14 text-ink">
                  <span className="font-mono font-semibold">{s.code}</span>
                  {s.open ? " · open" : ""} · {s.qty} left{s.location ? ` · ${s.location}` : ""}
                  {s.retail ? "" : " · Corporate"}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="mt-2.5 text-14 font-semibold text-[#B42318]">No box to refill from: tell the supervisor</p>
        ))}
    </li>
  );
}

/** Every counted box with its fill: red below the refill level. Shared with the floor board. */
export function StockCard({ stock, title = "Stock" }: { stock: StockBox[]; title?: string }) {
  return (
    <Card title={title}>
      <ul className="divide-y divide-line-secondary">
        {stock.map((b) => {
          const low = b.count < b.threshold;
          const pct = Math.min(100, Math.round((b.count / Math.max(b.cap, 1)) * 100));
          return (
            <li key={b.code} className="flex items-center gap-3 py-2.5">
              <span className="w-20 shrink-0 font-mono text-16 font-semibold text-ink">{b.code}</span>
              <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-tertiary" aria-hidden="true">
                <span className={`block h-full ${low ? "bg-[#D92D20]" : "bg-[#079455]"}`} style={{ width: `${pct}%` }} />
              </span>
              <span className={`w-24 shrink-0 text-right text-14 tabular-nums ${low ? "font-semibold text-[#B42318]" : "text-ink-secondary"}`}>
                {b.count} / {b.cap}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-12 text-ink-muted">Red = below the refill level{levels(stock)}.</p>
    </Card>
  );
}

function levels(stock: StockBox[]) {
  const t = stock.find((b) => b.kind === "tshirt")?.threshold;
  const g = stock.find((b) => b.kind === "bag")?.threshold;
  const h = stock.find((b) => b.kind === "superhero")?.threshold;
  const parts = [
    t !== undefined ? `${t} T-shirts` : null,
    g !== undefined ? `${g} bags` : null,
    h !== undefined ? `${h} SUPERHERO BIB${h === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  return parts.length ? ` (${parts.join(", ")})` : "";
}
