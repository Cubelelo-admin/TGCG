"use client";

import { useContext, useEffect, useRef, useState } from "react";
import { Card } from "@/components/ds";
import type { RestockBoard } from "@/lib/expo";
import { ITEM_NAME } from "@/lib/inventory-shared";
import { alertFrom, type Alert } from "../ScanInput";
import { buzz, chime, postExpo, useLatestReply, usePoll, type ScanVerdict } from "../expo-client";
import { codeKind, isOldCode, OLD_LABEL } from "@/lib/codes";
import { NoticeContext } from "../print/notice-context";
import { RestockView, destFor, fitsTask, floorWhat, suggestQty, taskOf, type BoxInfo } from "./RestockView";

const CARTON = /^CT-\d+$/i;

/** Only these boxes refill the floor (kit_refill_box). */
const FLOOR_ITEMS = new Set<string>(["tshirt", "kit"]);

/**
 * Phone screen for a restock volunteer.
 * - Floor counts (0037): every T-shirt floor box (T-M) and desk kit stack (A-0) keeps a count; below the refill level
 *   it raises a call with the stock boxes to take from (0051, choice E). SUPERHERO BIBs are in BIB files since 0065.
 * - 0066: one task at a time (board.mine, claimed by the server). Scan the stock box it names, check how many, scan
 *   the floor box (T-XS, A-0): that makes the refill. With no task, any stock box can still be refilled the same way.
 *   The other open calls go to the bell and stay there until refilled.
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
  // The box being taken from, how many, and whether the count is set (then the floor box is scanned).
  const [box, setBox] = useState<BoxInfo | null>(null);
  const [qty, setQty] = useState("");
  const [placing, setPlacing] = useState(false);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const myTask = useRef<string | null | undefined>(undefined);
  const latest = useLatestReply();
  const notices = useContext(NoticeContext);
  const setCalls = notices?.setCalls;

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
    // A new task for this volunteer (not on the first load).
    if (myTask.current !== undefined && res.board.mine && res.board.mine !== myTask.current) {
      chime();
      buzz(400);
    }
    myTask.current = res.board.mine;
    setBoard(res.board);
  }

  usePoll(refresh, 3000);
  usePoll(async () => setNow(Date.now()), 1000, (board?.open.length ?? 0) > 0);

  const task = board ? taskOf(board) : null;
  const waiting = task !== null;
  useEffect(() => {
    onAttention?.(waiting);
  }, [waiting, onAttention]);

  // The other open calls, in the bell until refilled (0066).
  useEffect(() => {
    if (!setCalls || !board) return;
    setCalls(
      board.open
        .filter((c) => c.id !== board.mine)
        .map((c) => {
          const floor = board.stock.find((b) => b.code === c.bin) ?? null;
          return {
            id: c.id,
            title: `${c.bin} · ${floorWhat(c.bin, floor)}`,
            text: c.taken
              ? "Another volunteer is on it"
              : c.sources && c.sources.length === 0
                ? "No stock box put away: tell the supervisor"
                : "Waiting for a free volunteer",
            since: c.raisedAt,
            urgent: !c.taken && c.sources !== null && c.sources.length === 0,
          };
        })
    );
  }, [board, setCalls]);
  useEffect(() => () => setCalls?.([]), [setCalls]);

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
    setQty("");
    setPlacing(false);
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
      return refuse(`${b.code} holds ${name}: only T-shirt and kit boxes refill the floor`);
    }
    if (!b.location) return refuse(`${b.code} isn't put away yet: put it away first`);
    if (b.status !== "stock" || b.qtyLeft <= 0) return refuse(`${b.code} is empty`);
    // One task at a time: a box for another floor box waits until this task is done.
    if (task?.floor && !fitsTask(task, b)) {
      return refuse(`${b.code} doesn't fit your task: ${task.what}${task.src ? `, from ${task.src.code}` : ""}`);
    }
    if (task && !task.floor) return refuse(`Your task is BIB file ${task.call.bin}: refill it and scan its label first`);
    const n = suggestQty(b, destFor(b, task), stock);
    setBox(b);
    setQty(n === null ? "" : String(n));
    setPlacing(false);
    setBanner(null);
    return true;
  }

  async function refill(to: string) {
    if (!box) return false;
    const n = Number(qty);
    if (!Number.isInteger(n) || n < 1) return refuse("Type how many");
    setBusy(true);
    latest.drop();
    const res = await postExpo<{ alertOpen?: boolean; floor?: string }>({
      action: "refill-box",
      eventId,
      box: box.code,
      to: box.item === "kit" ? to : null,
      qty: n,
    });
    setBusy(false);
    if (!res.ok) {
      refuse(res.message ?? "Try again");
    } else {
      setBanner({
        tone: res.alertOpen ? "warn" : "done",
        title: res.message ?? "Refilled",
        text: res.alertOpen ? `Still below the refill level: it stays your task, take more for ${res.floor ?? "it"}.` : undefined,
      });
      clearBox();
      setConfirmUndo(false);
    }
    await refresh();
    return res.ok;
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
    const floor = stockByCode.get(v);
    if (box) {
      // Step 3 (or step 2 with the count already right): the floor box the shirts or kits went into.
      if (!floor) {
        if (codeKind(v) === "stock_box") return refuse(`${box.code} is open: finish it, or tap Clear ${box.code}`);
        return refuse(`Scan ${destFor(box, task) ?? "the desk's kit stack (A-0…)"}`);
      }
      const dest = destFor(box, task);
      if (dest ? v !== dest : floor.kind !== "bag") return refuse(`That's ${v}: put them into ${dest ?? "a desk's kit stack (A-0…)"}`);
      const n = Number(qty);
      if (!Number.isInteger(n) || n < 1 || n > box.qtyLeft) return refuse(`Type how many, 1 to ${box.qtyLeft}`);
      return refill(v);
    }
    if (codeKind(v) === "stock_box") return openBox(v);
    if (floor) return refuse(`Scan the stock box first: ${v} is refilled from it`);
    // An old label (KID- stacks included, gone with 0065) is refused.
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
      qty={qty}
      placing={placing}
      onQty={setQty}
      onScan={onScan}
      onNext={() => {
        setPlacing(true);
        setBanner(null);
      }}
      onBack={() => setPlacing(false)}
      onClearBox={clearBox}
      confirmUndo={confirmUndo}
      onConfirmUndo={setConfirmUndo}
      onUndo={() => void undo()}
      onRefilled={(bin) => void refilled(bin)}
    />
  );
}
