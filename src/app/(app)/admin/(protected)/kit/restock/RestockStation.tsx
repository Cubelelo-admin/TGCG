"use client";

import { useRef, useState } from "react";
import { Button, Card, EmptyState, Icon, StatusPill } from "@/components/ds";
import type { BinAlert, RestockBoard, StockBox } from "@/lib/expo";
import ScanInput, { ResultBanner, alertFrom, type Alert } from "../ScanInput";
import { buzz, chime, elapsed, postExpo, useLatestReply, usePoll } from "../expo-client";

/** Waiting longer than this turns the timer red. */
const URGENT_SECONDS = 120;
const CARTON = /^CT-\d+$/i;

/**
 * Phone screen for a restock volunteer.
 * - Counted boxes (kit flow v2, 0037): every T-shirt size box (TS-M) and desk bag box (BAG-A) keeps a
 *   count; below the refill level it shows up here. Refill it from a carton: scan the carton and the
 *   box, in either order, and the box goes up by the carton's quantity.
 * - BIB files and anything else a picker flags empty: refill it, then scan its label (or tap Refilled).
 * No runner data: bin codes and counts only.
 */
export default function RestockStation({ eventId }: { eventId: string }) {
  const [board, setBoard] = useState<RestockBoard | null>(null);
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [banner, setBanner] = useState<Alert | null>(null);
  const [busy, setBusy] = useState(false);
  const [connError, setConnError] = useState(false);
  // The first half of a carton refill: a carton waiting for its box, or a box waiting for its carton.
  const [pending, setPending] = useState<{ carton: string | null; box: string | null }>({ carton: null, box: null });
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

  const stockCodes = new Set(board?.stock.map((b) => b.code) ?? []);

  async function refilled(bin: string) {
    setBusy(true);
    const res = await postExpo({ action: "bin-refilled", eventId, bin: bin.trim().toUpperCase() });
    setBusy(false);
    if (!res.ok) buzz();
    setBanner(alertFrom(res.ok, res.message ?? (res.ok ? "Refilled" : "Try again")));
    await refresh();
  }

  async function refill(carton: string, box: string) {
    setBusy(true);
    setPending({ carton: null, box: null });
    latest.drop();
    const res = await postExpo<{ count?: number; alertOpen?: boolean }>({ action: "refill", eventId, carton, box });
    setBusy(false);
    if (!res.ok) {
      buzz();
      setBanner(alertFrom(false, res.message ?? "Try again"));
    } else {
      setBanner({
        tone: res.alertOpen ? "warn" : "done",
        title: res.message ?? `${box} refilled`,
        text: res.alertOpen ? "Still below the refill level: add another carton." : undefined,
      });
    }
    await refresh();
  }

  async function onScan(raw: string) {
    const v = raw.trim().toUpperCase();
    if (CARTON.test(v)) {
      if (pending.box) return refill(v, pending.box);
      setPending({ carton: v, box: null });
      setBanner({ tone: "note", title: `Carton ${v}`, text: "Now scan the box it goes into." });
      return;
    }
    if (stockCodes.has(v)) {
      if (pending.carton) return refill(pending.carton, v);
      setPending({ carton: null, box: v });
      setBanner({ tone: "note", title: `Box ${v}`, text: "Now scan the carton you're emptying into it." });
      return;
    }
    // A BIB file or another flagged bin: its label marks it refilled.
    if (pending.carton || pending.box) setPending({ carton: null, box: null });
    await refilled(v);
  }

  if (!board) {
    return (
      <Card>
        <p className="text-14 text-ink-muted">{connError ? "Can't reach the server: retrying…" : "Loading…"}</p>
      </Card>
    );
  }

  const serverNow = now + offset;
  const label = pending.carton
    ? `Scan the box for carton ${pending.carton}`
    : pending.box
      ? `Scan a carton for ${pending.box}`
      : "Scan a carton and its box, or a refilled bin's label";
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-18 font-semibold text-ink">
              {board.open.length === 0 ? "All bins stocked" : `${board.open.length} to refill`}
            </p>
            <p className="text-14 text-ink-tertiary">Boxes: scan the carton and the box. BIB files: scan the label after refilling.</p>
          </div>
          {connError && <StatusPill tone="expired">Retrying</StatusPill>}
        </div>
        <div className="mt-4">
          <ScanInput label={label} onScan={onScan} disabled={busy} />
        </div>
        {(pending.carton || pending.box) && (
          <Button size="sm" className="mt-3" onClick={() => setPending({ carton: null, box: null })}>
            <Icon name="undo" size={14} />
            Clear {pending.carton ?? pending.box}
          </Button>
        )}
      </Card>

      <ResultBanner banner={banner} />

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
              box={board.stock.find((b) => b.code === a.bin) ?? null}
              serverNow={serverNow}
              busy={busy}
              onRefilled={() => refilled(a.bin)}
            />
          ))}
        </ul>
      )}

      {board.stock.length > 0 && <StockCard stock={board.stock} />}

      {board.recent.length > 0 && (
        <Card title="Recently refilled">
          <ul className="divide-y divide-line-secondary">
            {board.recent.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-2.5">
                <span className="font-mono text-16 font-semibold text-ink">{a.bin}</span>
                <span className="text-12 text-ink-tertiary">
                  {a.resolvedAt ? new Date(a.resolvedAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : ""}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function AlertRow({
  alert,
  box,
  serverNow,
  busy,
  onRefilled,
}: {
  alert: BinAlert;
  /** Set when the bin is a counted box: it is refilled from a carton, not with the button. */
  box: StockBox | null;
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
        {box?.kind === "superhero" ? (
          // A desk's SUPERHERO stack (0049): no carton refills it yet (Part 4 refills it from stock boxes).
          <span className="max-w-40 shrink-0 text-right text-12 text-ink-secondary">
            Add SUPERHERO BIBs, then an admin sets its count in Stock &amp; desks
          </span>
        ) : box ? (
          <span className="shrink-0 text-right text-12 text-ink-secondary">
            Scan a carton
            <br />+ this box
          </span>
        ) : (
          <Button variant="dark" onClick={onRefilled} disabled={busy} className="h-12! shrink-0 px-5!">
            <Icon name="check" size={18} />
            Refilled
          </Button>
        )}
      </div>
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
