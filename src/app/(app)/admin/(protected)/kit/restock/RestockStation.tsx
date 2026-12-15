"use client";

import { useEffect, useRef, useState } from "react";
import { Card } from "@/components/ds";
import type { RestockBoard } from "@/lib/expo";
import { ITEM_NAME } from "@/lib/inventory-shared";
import { alertFrom, type Alert } from "../ScanInput";
import { buzz, chime, postExpo, useLatestReply, usePoll, type ScanVerdict } from "../expo-client";
import { codeKind, floorTee, isOldCode, OLD_LABEL } from "@/lib/codes";
import { RestockView, stackFor, type BoxInfo } from "./RestockView";

const CARTON = /^CT-\d+$/i;

/** Only these boxes refill the floor (kit_refill_box). */
const FLOOR_ITEMS = new Set<string>(["tshirt", "kit", "superhero"]);

/**
 * Phone screen for a restock volunteer.
 * - Floor counts (0037, 0049): every T-shirt floor box (T-M), desk kit stack (A-0) and desk SUPERHERO stack (KID-A)
 *   keeps a count; below the refill level it shows up here with the stock boxes to take from (0051, choice E).
 *   Refill from a stock box: scan it (T-M-1, KIT-1…), for a kit or SUPERHERO box also the desk's stack, then how many.
 *   The person's last refill can be undone for 15 minutes. Cartons are retired (choice G).
 * - BIB files and anything else a picker flags empty: refill it, then scan its label (or tap Refilled).
 * No runner data: bin codes and counts only.
 * The loader (docs/v-practice-run-part2-design.md 7.1): RestockView.tsx draws.
 */
export default function RestockStation({
  eventId,
  onAttention,
}: {
  eventId: string;
  /** Practice run (v/practice): true while a bin alert is open on this screen (Part 2 spec 6.3). */
  onAttention?: (waiting: boolean) => void;
}) {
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
  const waiting = (board?.open.length ?? 0) > 0;
  useEffect(() => {
    onAttention?.(waiting);
  }, [waiting, onAttention]);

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
    if (CARTON.test(v)) return refuse("Cartons are retired: scan a stock box (T-M-1, KIT-1…)");
    if (codeKind(v) === "stock_box") return openBox(v);
    const floor = stockByCode.get(v);
    if (floor) {
      const stack = box ? stackFor(box) : null;
      if (box && stack) {
        if (floor.kind !== stack.kind) return refuse(`${v} isn't a desk's ${box.item === "kit" ? "kit" : "SUPERHERO"} stack`);
        setTo(v);
        setBanner(null);
        return true;
      }
      if (box) return refuse(`${box.code} goes into ${box.item === "tshirt" ? floorTee(box.size ?? "?") : "a desk stack"}, not ${v}`);
      return refuse(`Scan a stock box (T-M-1, KIT-1…) first: ${v} is refilled from it`);
    }
    // KID- desk stacks are floor stock (above) until 0065; any other old label is refused.
    if (isOldCode(v)) return refuse(OLD_LABEL);
    // A BIB file or another flagged bin: its label marks it refilled.
    return refilled(v);
  }

  if (!board) {
    return (
      <Card>
        <p className="text-14 text-ink-muted">{connError ? "Can't reach the server: retrying…" : "Loading…"}</p>
      </Card>
    );
  }

  return (
    <RestockView
      board={board}
      serverNow={now + offset}
      banner={banner}
      busy={busy}
      connError={connError}
      box={box}
      to={to}
      qty={qty}
      onQty={setQty}
      onScan={onScan}
      onRefill={(n) => void refill(n)}
      onClearBox={clearBox}
      confirmUndo={confirmUndo}
      onConfirmUndo={setConfirmUndo}
      onUndo={() => void undo()}
      onRefilled={(bin) => void refilled(bin)}
    />
  );
}
