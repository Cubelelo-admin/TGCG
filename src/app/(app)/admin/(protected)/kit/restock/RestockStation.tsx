"use client";

import { useRef, useState } from "react";
import { Button, Card, EmptyState, Icon, StatusPill, TextField } from "@/components/ds";
import type { BinAlert, RefillRow, RefillSource, RestockBoard, StockBox } from "@/lib/expo";
import { ITEM_NAME, type InvItem } from "@/lib/inventory-shared";
import ScanInput, { ResultBanner, alertFrom, type Alert } from "../ScanInput";
import { buzz, chime, elapsed, postExpo, useLatestReply, usePoll, type ScanVerdict } from "../expo-client";

/** Waiting longer than this turns the timer red. */
const URGENT_SECONDS = 120;
const CARTON = /^CT-\d+$/i;
const STOCK_BOX = /^SB-\d+$/i;

/** A scanned stock box (refill-box-info). */
interface BoxInfo {
  code: string;
  item: InvItem;
  size: string | null;
  qtyLeft: number;
  status: string;
  retail: boolean;
  location: string | null;
}

/** Only these boxes refill the floor (kit_refill_box). */
const FLOOR_ITEMS = new Set<string>(["tshirt", "kit", "superhero"]);

/** The desk stack a kit or SUPERHERO box needs: its floor kind and the words. */
function stackFor(box: BoxInfo): { kind: StockBox["kind"]; ask: string } | null {
  if (box.item === "kit") return { kind: "bag", ask: "Scan the desk's kit stack (BAG-A)" };
  if (box.item === "superhero") return { kind: "superhero", ask: "Scan the desk's SUPERHERO stack (KID-A)" };
  return null;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

/**
 * Phone screen for a restock volunteer.
 * - Floor counts (0037, 0049): every T-shirt size bin (TS-M), desk kit stack (BAG-A) and desk SUPERHERO stack (KID-A)
 *   keeps a count; below the refill level it shows up here with the stock boxes to take from (0051, choice E).
 *   Refill from a stock box: scan it (SB-…), for a kit or SUPERHERO box also the desk's stack, then how many.
 *   The person's last refill can be undone for 15 minutes. Cartons are retired (choice G).
 * - BIB folders and anything else a picker flags empty: refill it, then scan its label (or tap Refilled).
 * No runner data: bin codes and counts only.
 */
export default function RestockStation({ eventId }: { eventId: string }) {
  const [board, setBoard] = useState<RestockBoard | null>(null);
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [banner, setBanner] = useState<Alert | null>(null);
  const [busy, setBusy] = useState(false);
  const [connError, setConnError] = useState(false);
  // The box being emptied, the desk stack it goes to (kit and SUPERHERO boxes) and how many.
  const [box, setBox] = useState<BoxInfo | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [qty, setQty] = useState("");
  const [confirmUndo, setConfirmUndo] = useState(false);
  const known = useRef<Set<string> | null>(null);
  const latest = useLatestReply();

  async function refresh() {
    const ticket = latest.begin();
    const sent = Date.now();
    const res = await postExpo<{ board?: RestockBoard; now?: string }>({ action: "restock-board", eventId });
    const received = Date.now();
    // A poll that left before the last refill and came back after it would re-show the bin.
    if (latest.isStale(ticket)) return;
    setNow(received);
    if (!res.ok || !res.board) {
      setConnError(true);
      return;
    }
    setConnError(false);
    if (res.now) setOffset(Date.parse(res.now) - (sent + received) / 2);
    const ids = new Set(res.board.open.map((a) => a.id));
    // A new alert since the last poll (not on the first load).
    if (known.current && [...ids].some((id) => !known.current!.has(id))) {
      chime();
      buzz(400);
    }
    known.current = ids;
    setBoard(res.board);
  }
  usePoll(refresh, 3000);
  usePoll(async () => setNow(Date.now()), 1000, (board?.open.length ?? 0) > 0);

  const stock = board?.stock ?? [];
  const stockByCode = new Map(stock.map((b) => [b.code, b]));

  /** A refusal: the buzz and the red line; answers false, so a scan path can return it (low tone). */
  function refuse(message: string): false {
    buzz();
    setBanner(alertFrom(false, message));
    return false;
  }

  function clearBox() {
    setBox(null);
    setTo(null);
    setQty("");
  }

  async function refilled(bin: string): Promise<boolean> {
    setBusy(true);
    const res = await postExpo({ action: "bin-refilled", eventId, bin: bin.trim().toUpperCase() });
    setBusy(false);
    if (!res.ok) buzz();
    setBanner(alertFrom(res.ok, res.message ?? (res.ok ? "Refilled" : "Try again")));
    await refresh();
    return res.ok;
  }

  async function openBox(code: string): Promise<boolean> {
    setBusy(true);
    const res = await postExpo<{ box?: BoxInfo }>({ action: "refill-box-info", eventId, box: code });
    setBusy(false);
    if (!res.ok || !res.box) return refuse(res.message ?? "Try again");
    const b = res.box;
    if (!FLOOR_ITEMS.has(b.item)) {
      const name = b.item === "clip" ? "Bib clip sets" : `${ITEM_NAME[b.item] ?? b.item}s`;
      return refuse(`${b.code} holds ${name}: only T-shirt, kit and SUPERHERO BIB boxes refill the floor`);
    }
    if (!b.location) return refuse(`${b.code} isn't put away yet: put it away first`);
    if (b.status !== "stock" || b.qtyLeft <= 0) return refuse(`${b.code} is empty`);
    setBox(b);
    setTo(null);
    setQty("");
    setBanner(null);
    return true;
  }

  async function refill(n: number) {
    if (!box) return;
    const stack = stackFor(box);
    if (stack && !to) return refuse(stack.ask);
    if (!Number.isInteger(n) || n < 1) return refuse("Type how many");
    setBusy(true);
    latest.drop();
    const res = await postExpo<{ alertOpen?: boolean; floor?: string }>({
      action: "refill-box",
      eventId,
      box: box.code,
      to: stack ? to : null,
      qty: n,
    });
    setBusy(false);
    if (!res.ok) {
      refuse(res.message ?? "Try again");
    } else {
      setBanner({
        tone: res.alertOpen ? "warn" : "done",
        title: res.message ?? "Refilled",
        text: res.alertOpen ? `Still below the refill level: refill ${res.floor ?? "it"} again.` : undefined,
      });
      clearBox();
      setConfirmUndo(false);
    }
    await refresh();
  }

  async function undo() {
    setBusy(true);
    setConfirmUndo(false);
    latest.drop();
    const res = await postExpo({ action: "refill-undo", eventId });
    setBusy(false);
    if (!res.ok) buzz();
    setBanner(alertFrom(res.ok, res.message ?? (res.ok ? "Undone" : "Try again")));
    await refresh();
  }

  /** One scan: true = taken (beep), false = refused (low tone). */
  async function onScan(raw: string): Promise<ScanVerdict> {
    const v = raw.trim().toUpperCase();
    if (CARTON.test(v)) return refuse("Cartons are retired: scan a stock box (SB-…)");
    if (STOCK_BOX.test(v)) return openBox(v);
    const floor = stockByCode.get(v);
    if (floor) {
      const stack = box ? stackFor(box) : null;
      if (box && stack) {
        if (floor.kind !== stack.kind) return refuse(`${v} isn't a desk's ${box.item === "kit" ? "kit" : "SUPERHERO"} stack`);
        setTo(v);
        setBanner(null);
        return true;
      }
      if (box) return refuse(`${box.code} goes into ${box.item === "tshirt" ? `TS-${box.size ?? "?"}` : "a desk stack"}, not ${v}`);
      return refuse(`Scan a stock box (SB-…) first: ${v} is refilled from it`);
    }
    // A BIB folder or another flagged bin: its label marks it refilled.
    return refilled(v);
  }

  if (!board) {
    return (
      <Card>
        <p className="text-14 text-ink-muted">{connError ? "Can't reach the server: retrying…" : "Loading…"}</p>
      </Card>
    );
  }

  const serverNow = now + offset;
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
          <ScanInput label={label} onScan={onScan} disabled={busy} />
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
                  void refill(n);
                }}
              >
                <TextField
                  label="How many"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={box.qtyLeft}
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className="w-28"
                />
                <Button type="submit" variant="dark" disabled={busy || !qty}>
                  Refill
                </Button>
                <Button type="button" onClick={() => void refill(box.qtyLeft)} disabled={busy}>
                  Whole box ({box.qtyLeft})
                </Button>
              </form>
            )}
            <Button size="sm" className="mt-3" onClick={clearBox} disabled={busy}>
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
              <Button variant="dark" size="sm" onClick={() => void undo()} disabled={busy}>
                Yes, undo
              </Button>
              <Button size="sm" onClick={() => setConfirmUndo(false)} disabled={busy}>
                Keep it
              </Button>
            </div>
          ) : (
            <Button size="sm" onClick={() => setConfirmUndo(true)} disabled={busy}>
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
              onRefilled={() => refilled(a.bin)}
            />
          ))}
        </ul>
      )}

      {stock.length > 0 && <StockCard stock={stock} />}

      <RecentCard refills={board.recentRefills} cleared={board.recent.filter((a) => !stockByCode.has(a.bin))} />
    </div>
  );
}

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
