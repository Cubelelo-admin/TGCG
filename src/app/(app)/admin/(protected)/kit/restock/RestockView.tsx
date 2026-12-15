"use client";

import { Button, Card, Icon, StatusPill } from "@/components/ds";
import { floorTee } from "@/lib/codes";
import type { BinAlert, RefillRow, RefillSource, RestockBoard, StockBox } from "@/lib/expo";
import { ITEM_NAME, type InvItem } from "@/lib/inventory-shared";
import type { Pretend } from "../../../../v/practice/practice-codes";
import ScanInput, { ResultBanner, type Alert } from "../ScanInput";
import NowCard, { NOW_BUTTON } from "../NowCard";
import type { ScanVerdict } from "../sound";
import { elapsed } from "../time";

/**
 * The restock screen's view (docs/v-practice-run-part2-design.md 7.1): props in, callbacks out, no request.
 * RestockStation (the loader) draws it with the real board and calls; the practice run with pretend ones.
 * 0066 (15 Dec): one task at a time. The volunteer's task (board.mine) fills the card in three steps: scan the stock
 * box it names, check how many (pre-filled: what tops the floor box up, at most what the box holds), scan the floor
 * box's label (T-XS, or the desk stack A-0), which makes the refill. A BIB file is refilled, then its label scanned.
 * The other open calls are in the bell (RestockStation posts them); the floor stock is on the floor board.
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

/** An open call as the board has it. */
export type OpenCall = RestockBoard["open"][number];

/** The volunteer's task: their call, the floor box it fills (null = a BIB file), how many it needs, the box to use. */
export interface RestockTask {
  call: OpenCall;
  floor: StockBox | null;
  /** "T-shirt XS", "kit stack A-0", "BIB file FC-3". */
  what: string;
  /** What tops the floor box up (0 for a BIB file). */
  need: number;
  /** The box to take from (last in, first out: kit_refill_sources), or null. */
  src: RefillSource | null;
}

/** The floor box's words: "T-shirt XS", "kit stack A-0 (desk A)", else the bin. */
export function floorWhat(bin: string, floor: StockBox | null): string {
  if (!floor) return `BIB file ${bin}`;
  if (floor.kind === "tshirt") return `T-shirt ${floor.size ?? ""}`.trim();
  return `kit stack ${bin}${floor.station ? ` (desk ${floor.station})` : ""}`;
}

/** The volunteer's task on this board, or null. */
export function taskOf(board: RestockBoard): RestockTask | null {
  const call = board.mine ? (board.open.find((a) => a.id === board.mine) ?? null) : null;
  if (!call) return null;
  const floor = board.stock.find((b) => b.code === call.bin) ?? null;
  return {
    call,
    floor,
    what: floorWhat(call.bin, floor),
    need: floor ? Math.max(0, floor.cap - floor.count) : 0,
    src: call.sources?.[0] ?? null,
  };
}

/** Whether a stock box can fill the task's floor box: the same T-shirt size, or a kit box for a desk stack. */
export function fitsTask(task: RestockTask, box: BoxInfo): boolean {
  if (!task.floor) return false;
  if (task.floor.kind === "tshirt") return box.item === "tshirt" && (box.size ?? "") === (task.floor.size ?? "");
  return box.item === "kit";
}

/** Where the scanned box goes: the task's floor box, a T-shirt box's size box, or null (a kit box with no task: any desk stack). */
export function destFor(box: BoxInfo, task: RestockTask | null): string | null {
  if (task && fitsTask(task, box)) return task.call.bin;
  if (box.item === "tshirt") return floorTee(box.size ?? "?");
  return null;
}

/** How many to take from the box: what tops the destination up, at most what the box holds; null = unknown. */
export function suggestQty(box: BoxInfo, dest: string | null, stock: StockBox[]): number | null {
  const floor = dest ? stock.find((b) => b.code === dest) : undefined;
  if (!floor) return null;
  return Math.max(1, Math.min(box.qtyLeft, Math.max(0, floor.cap - floor.count)));
}

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

export function RestockView({
  board,
  serverNow,
  banner,
  busy,
  connError,
  box,
  qty,
  placing,
  onQty,
  onScan,
  onNext,
  onBack,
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
  /** The box being taken from (step 2 and 3), how many, and whether the count is set (step 3: scan the floor box). */
  box: BoxInfo | null;
  qty: string;
  placing: boolean;
  onQty: (qty: string) => void;
  /** True = taken (beep), false = refused (low tone): see ScanVerdict. */
  onScan: (code: string) => ScanVerdict | Promise<ScanVerdict>;
  /** Step 2 → 3: the count is set. */
  onNext: (n: number) => void;
  /** Step 3 → 2: change how many. */
  onBack: () => void;
  onClearBox: () => void;
  confirmUndo: boolean;
  onConfirmUndo: (asking: boolean) => void;
  onUndo: () => void;
  onRefilled: (bin: string) => void;
  /** Practice runs: practice codes become what they stand for; the Pretend scan for the code expected now. */
  practice?: boolean;
  pretend?: Pretend | null;
}) {
  const task = taskOf(board);
  const mine = board.myLastRefill;
  const scan = (label: string) => <ScanInput big label={label} onScan={onScan} disabled={busy} practice={practice} pretend={pretend} />;
  const waitedFor = (c: OpenCall) => Math.max(0, Math.floor((serverNow - Date.parse(c.raisedAt)) / 1000));
  const n = Number(qty);
  const qtyOk = box !== null && qty.trim() !== "" && Number.isInteger(n) && n >= 1 && n <= box.qtyLeft;

  let nowCard;
  if (box) {
    // Steps 2 and 3: the box is in hand.
    const forTask = task !== null && fitsTask(task, box);
    const dest = destFor(box, task);
    const destText = dest ?? "the desk's kit stack (A-0…)";
    const what = `${ITEM_NAME[box.item] ?? box.item}${box.size ? ` ${box.size}` : ""}`;
    const best = forTask ? task.src : null;
    const offBox = best && best.code !== box.code ? best : null;
    nowCard = (
      <NowCard
        label={
          <>
            {forTask ? `Refill ${task.what}` : `Refill from ${box.code}`} · step {placing ? 3 : 2} of 3
          </>
        }
        title={
          placing ? (
            <>
              Put {qty} into <span className="whitespace-nowrap font-mono">{destText}</span>, then scan it
            </>
          ) : (
            <>
              How many from <span className="whitespace-nowrap font-mono">{box.code}</span>?
            </>
          )
        }
      >
        <p className="text-16 text-ink-secondary">
          {what} · {box.qtyLeft} left in {box.code} · {box.retail || box.item === "kit" ? "Retail" : "Corporate"}
        </p>
        {offBox && (
          <p className="text-14 font-medium text-on-tint-orange">
            Not the box to use: take from <span className="font-mono font-semibold">{offBox.code}</span>
            {offBox.location ? ` (${offBox.location})` : ""} first, {offBox.open ? "it's already open" : "the newest in"}.
          </p>
        )}
        {placing ? (
          <>
            {scan(`Scan ${destText}`)}
            <button
              type="button"
              onClick={onBack}
              disabled={busy}
              className="min-h-11 self-start px-1 text-14 text-ink-secondary underline disabled:opacity-50"
            >
              Change how many ({qty})
            </button>
          </>
        ) : (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (qtyOk) onNext(n);
            }}
          >
            <label htmlFor="restock-qty" className="text-16 font-medium text-ink">
              How many?{forTask && task.need > 0 ? ` ${task.call.bin} needs ${task.need} to be full.` : ""}
            </label>
            <input
              id="restock-qty"
              type="number"
              inputMode="numeric"
              min={1}
              max={box.qtyLeft}
              value={qty}
              onChange={(e) => onQty(e.target.value)}
              className="h-16 w-full rounded-8 border-2 border-dark bg-white px-4 text-32 font-semibold tabular-nums text-ink outline-hidden focus:ring-2 focus:ring-accent-soft"
            />
            <Button type="submit" variant="dark" disabled={busy || !qtyOk} className={NOW_BUTTON}>
              {qtyOk ? `Take ${n}: next, scan ${dest ?? "the desk stack"}` : `Type 1 to ${box.qtyLeft}`}
            </Button>
          </form>
        )}
        <button
          type="button"
          onClick={onClearBox}
          disabled={busy}
          className="min-h-11 self-center px-2 text-14 text-ink-tertiary underline disabled:opacity-50"
        >
          Wrong box? Clear {box.code}
        </button>
      </NowCard>
    );
  } else if (task) {
    // Step 1 (a floor box), or a BIB file.
    const waited = waitedFor(task.call);
    const urgent = waited >= URGENT_SECONDS || (task.floor !== null && task.floor.count === 0);
    const take = task.src ? Math.max(1, Math.min(task.src.qty, task.need)) : 0;
    nowCard = (
      <NowCard
        tone={urgent ? "urgent" : "ring"}
        label={
          <>
            Refill {task.what}
            {task.floor ? " · step 1 of 3" : ""}
          </>
        }
        aside={
          <p className="text-14 text-ink-secondary">
            waiting{" "}
            <span className={`font-semibold tabular-nums ${urgent ? "text-[#B42318]" : "text-ink"}`}>
              {elapsed(task.call.raisedAt, serverNow)}
            </span>
          </p>
        }
        title={
          task.floor && task.src ? (
            <>
              Take {take} from <span className="whitespace-nowrap font-mono">{task.src.code}</span>
            </>
          ) : (
            <>Refill BIB file {task.call.bin}</>
          )
        }
      >
        {task.floor && task.src && (
          <p className="text-16 text-ink-secondary">
            {task.src.location ? <>At {task.src.location} · </> : null}
            {task.src.qty} in the box{task.src.open ? " (open)" : ""}
            {task.src.retail ? "" : " · Corporate"} · {task.call.bin} has {task.floor.count} of {task.floor.cap}
            {task.call.system ? "" : " · a picker found it empty"}
          </p>
        )}
        {task.floor ? (
          scan(task.src ? `Scan ${task.src.code}` : "Scan the stock box")
        ) : (
          <>
            <p className="text-16 text-ink-secondary">Take it from the BIB store, refill it, then scan its label.</p>
            {scan(`Scan BIB file ${task.call.bin}`)}
            <Button variant="dark" onClick={() => onRefilled(task.call.bin)} disabled={busy} className={NOW_BUTTON}>
              <Icon name="check" size={20} />
              Refilled
            </Button>
          </>
        )}
      </NowCard>
    );
  } else {
    const waiting = board.open.length;
    nowCard = (
      <NowCard label={waiting ? "Nothing for you right now" : "All bins stocked"} title={waiting ? "Hold on" : "Nothing to refill"}>
        <p className="text-16 text-ink-secondary">
          {waiting
            ? "The open calls are with other volunteers or wait for stock: they're in the bell. A chime tells you when a task is yours."
            : "A chime tells you when a box runs low or a picker flags a bin."}
        </p>
        {scan("Or scan a stock box to refill (T-M-1, KIT-1…)")}
      </NowCard>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {nowCard}
      <ResultBanner banner={banner} />
      {connError && (
        <p>
          <StatusPill tone="expired">Connection problem: retrying</StatusPill>
        </p>
      )}
      {mine && (
        <Card>
          {confirmUndo ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-auto text-14 text-ink">
                Take {mine.qty} back out of {mine.floor} and into {mine.box}?
              </p>
              <Button className="h-11!" variant="dark" onClick={onUndo} disabled={busy}>
                Yes, undo
              </Button>
              <Button className="h-11!" onClick={() => onConfirmUndo(false)} disabled={busy}>
                Keep it
              </Button>
            </div>
          ) : (
            <Button className="h-11!" onClick={() => onConfirmUndo(true)} disabled={busy}>
              <Icon name="undo" size={14} />
              Undo: {mine.floor} +{mine.qty} from {mine.box}
            </Button>
          )}
        </Card>
      )}
      <RecentCard refills={board.recentRefills} cleared={board.recent.filter((a) => !board.stock.some((b) => b.code === a.bin))} />
    </div>
  );
}

// ↓ RecentCard: moved unchanged from RestockStation.tsx

/** Refills from stock boxes and BIB files marked refilled, newest first. */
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
            <span className="shrink-0 text-14 text-ink-tertiary">{time(r.at)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
