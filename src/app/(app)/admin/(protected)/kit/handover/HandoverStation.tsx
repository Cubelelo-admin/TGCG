"use client";

import { useMemo, useRef, useState } from "react";
import { postKit, type Banner } from "../ScanInput";
import { chime, useLatestReply, usePoll, type ScanVerdict } from "../expo-client";
import type { HandoverOrderRow, HandoverOrderView } from "@/lib/corporate-shared";
import { handoverApi } from "./handover-api";
import { boxOfScan, HandoverDone, HandoverList, HandoverOrderCard, partProgress, type PartAsk } from "./HandoverViews";
import ReceiverCheck, { type ReceiverCheckState } from "./ReceiverCheck";
import type { ShortInput } from "./ShortForm";

/**
 * The corporate handover desk (0048, docs/inventory-and-corporate-orders-plan-part3.md Task 5). The list of orders,
 * ready first; one order: what to count, scan every box of the part out, report a short, the receiver check (0042)
 * and the sign-off, with 0045's orange part confirm. Companies, codes, items, sizes and zones only: no runner details.
 * The loader (docs/v-practice-run-part2-design.md 7.1): it polls and calls; HandoverViews.tsx draws.
 */

const POLL_MS = 5000;
const FLASH_MS = 10_000;

/** 17 Dec: the boxes scanned out, kept on this phone per order, so leaving the order or a reload doesn't lose them. */
const scansKey = (orderId: string) => `tgcg-handover-scans:${orderId}`;
function readScans(orderId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(scansKey(orderId)) ?? "[]");
    return Array.isArray(v) ? v.filter((c): c is string => typeof c === "string") : [];
  } catch {
    return [];
  }
}
function writeScans(orderId: string, codes: string[] | null) {
  try {
    if (codes && codes.length > 0) localStorage.setItem(scansKey(orderId), JSON.stringify(codes));
    else localStorage.removeItem(scansKey(orderId));
  } catch {
    // Private mode or full storage: the scans live in memory only, as before.
  }
}

type HandoverAnswer = {
  result?: "part" | "part_done" | "done" | "fulfilled";
  staged?: number;
  receiverName?: string;
  order?: HandoverOrderView | null;
};

export default function HandoverStation({ eventId, canSkipScan = false }: { eventId: string; canSkipScan?: boolean }) {
  const [orders, setOrders] = useState<HandoverOrderRow[] | null>(null);
  const [flash, setFlash] = useState<string[]>([]);
  const [banner, setBanner] = useState<Banner>(null);
  const [busy, setBusy] = useState(false);

  const [openId, setOpenId] = useState<string | null>(null);
  const [order, setOrder] = useState<HandoverOrderView | null>(null);
  const [scanned, setScanned] = useState<string[]>([]);
  // 17 Dec: an admin skipped scanning the boxes out (they had already gone to the company).
  const [scanSkipped, setScanSkipped] = useState(false);
  // 0042: receiver picked, code verified, photo uploaded (null until all three are done).
  const [check, setCheck] = useState<ReceiverCheckState | null>(null);
  const [codeRejected, setCodeRejected] = useState(0);
  const [photoRejected, setPhotoRejected] = useState(0);
  // Choice B: the server's part question (items still to come).
  const [part, setPart] = useState<PartAsk | null>(null);
  const [shortOpen, setShortOpen] = useState(false);
  const [shortError, setShortError] = useState<string | null>(null);
  // 17 Dec: a sign-off just went through: the done screen, with the summary QR for the receiver.
  const [done, setDone] = useState<{
    company: string;
    code: string;
    message: string;
    final: boolean;
    summaryUrl: string | null;
  } | null>(null);

  const listReply = useLatestReply();
  const orderReply = useLatestReply();
  const openRef = useRef<string | null>(null);
  // Ready orders seen at the last poll; null until the first answer, so orders ready at load don't flash.
  const readySeen = useRef<Set<string> | null>(null);
  const api = useMemo(() => handoverApi(eventId), [eventId]);

  async function refreshList() {
    const ticket = listReply.begin();
    const res = await postKit<{ orders?: HandoverOrderRow[] }>({
      action: "handover-orders",
      eventId,
    });
    if (!res.ok || !res.orders || listReply.isStale(ticket)) return;
    const ready = res.orders.filter((o) => o.status === "ready").map((o) => o.id);
    const fresh = readySeen.current ? ready.filter((id) => !readySeen.current!.has(id)) : [];
    readySeen.current = new Set(ready);
    if (fresh.length > 0) {
      chime();
      setFlash((f) => [...f, ...fresh]);
      setTimeout(() => setFlash((f) => f.filter((id) => !fresh.includes(id))), FLASH_MS);
    }
    setOrders(res.orders);
  }

  /** Shows an order answer, unless the volunteer has left that order or a newer answer is already shown. */
  function showOrder(id: string, ticket: number, next: HandoverOrderView | null | undefined) {
    if (openRef.current !== id || orderReply.isStale(ticket) || next === undefined) return;
    if (next === null) {
      openRef.current = null;
      setOpenId(null);
      setOrder(null);
      setBanner({ ok: false, text: "Order not found" });
      return;
    }
    setOrder(next);
  }

  async function refreshOrder() {
    const id = openRef.current;
    if (!id) return;
    const ticket = orderReply.begin();
    const res = await postKit<{ order?: HandoverOrderView }>({
      action: "handover-order",
      eventId,
      orderId: id,
    });
    showOrder(id, ticket, res.ok ? res.order : res.message === "Order not found" ? null : undefined);
  }

  usePoll(refreshList, POLL_MS);
  usePoll(refreshOrder, POLL_MS, openId !== null);

  function resetOrderSteps() {
    setScanned([]);
    setScanSkipped(false);
    setCheck(null);
    setPart(null);
    setShortOpen(false);
    setShortError(null);
  }

  function open(id: string) {
    setDone(null);
    orderReply.drop();
    openRef.current = id;
    setOpenId(id);
    setOrder(null);
    setBanner(null);
    resetOrderSteps();
    setScanned(readScans(id));
  }

  function backToList() {
    orderReply.drop();
    openRef.current = null;
    setOpenId(null);
    setOrder(null);
    resetOrderSteps();
    void refreshList();
  }

  // Choice B: the part is every box of the order waiting in a zone right now.
  const { partCodes, scannedNow, allScanned } = partProgress(order, scanned);

  /** One box scanned out: true = counted (beep), false = refused (low tone). */
  function scanOut(raw: string): ScanVerdict {
    const value = raw.trim().toUpperCase();
    if (!value || !order) return;
    // 18 Dec: the box label or its manifest, whichever is easier to reach.
    const box = boxOfScan(order, value);
    if ("refuse" in box) {
      setBanner({ ok: false, text: box.refuse });
      return false;
    }
    const code = box.code;
    const named = box.manifest ? `${code} (manifest ${box.manifest})` : code;
    if (!partCodes.includes(code)) {
      setBanner({ ok: false, text: `${named} isn't waiting for this handover` });
      return false;
    }
    if (scannedNow.includes(code)) {
      setBanner({ ok: false, text: `${named} already scanned` });
      return false;
    }
    const next = [...scannedNow, code];
    setScanned(next);
    if (openRef.current) writeScans(openRef.current, next);
    setBanner({
      ok: true,
      text: `${box.manifest ? `${named}: ` : ""}${next.length} of ${partCodes.length} boxes scanned out`,
    });
    return true;
  }

  /** Admin only: the boxes had already gone to the company, so every box of the part counts as scanned out. */
  function skipScan() {
    if (!order || partCodes.length === 0) return;
    setScanned(partCodes);
    setScanSkipped(true);
    setBanner({
      ok: true,
      text: `Scan skipped: ${partCodes.length} boxes counted as handed over`,
    });
  }

  async function recordShort(s: ShortInput) {
    const id = openRef.current;
    if (!id) return;
    setBusy(true);
    setShortError(null);
    const ticket = orderReply.begin();
    const res = await postKit<{ order?: HandoverOrderView | null }>({
      action: "short",
      eventId,
      orderId: id,
      ...s,
    });
    setBusy(false);
    showOrder(id, ticket, res.order);
    if (!res.ok) return setShortError(res.message ?? "Could not record the short");
    setShortOpen(false);
    setBanner({ ok: true, text: res.message ?? "Short recorded" });
  }

  async function signOff(confirmPart = false) {
    const id = openRef.current;
    if (!id || !order || !check) return;
    setBusy(true);
    const ticket = orderReply.begin();
    const res = await postKit<HandoverAnswer>({
      action: "handover",
      eventId,
      orderId: id,
      receiverId: check.receiverId,
      codeId: check.codeId,
      photoPath: check.photoPath,
      boxCodes: scannedNow,
      confirmPart,
      scanSkipped: scanSkipped || undefined,
    });
    setBusy(false);
    // Items are still to come: the volunteer confirms handing over the boxes in the zones now.
    if (!res.ok && res.result === "part") {
      setBanner(null);
      showOrder(id, ticket, res.order);
      return setPart({
        staged: res.staged ?? scannedNow.length,
        text: res.message ?? "Some items are still to come. Hand over these boxes now?",
      });
    }
    setPart(null);
    if (!res.ok) {
      showOrder(id, ticket, res.order);
      // A stale or used code, or a photo the server didn't find: the volunteer redoes just that step.
      if (/code/i.test(res.message ?? "")) setCodeRejected((n) => n + 1);
      if (/photo/i.test(res.message ?? "")) setPhotoRejected((n) => n + 1);
      return setBanner({ ok: false, text: res.message ?? "Handover failed" });
    }
    writeScans(id, null);
    const company = order.row.company;
    const code = order.row.code;
    const summaryUrl = res.order?.summaryUrl ?? null;
    const message = `${res.message ?? "Handed over"} (${company} to ${res.receiverName ?? check.receiverName})`;
    backToList();
    setBanner({ ok: true, text: message });
    setDone({
      company,
      code,
      message,
      final: res.result === "fulfilled",
      summaryUrl,
    });
  }

  if (done) {
    return (
      <HandoverDone
        company={done.company}
        code={done.code}
        message={done.message}
        final={done.final}
        summaryUrl={done.summaryUrl}
        onClose={() => {
          setDone(null);
          setBanner(null);
        }}
      />
    );
  }

  if (!openId) return <HandoverList orders={orders} flash={flash} banner={banner} onOpen={open} />;

  return (
    <HandoverOrderCard
      order={order}
      banner={banner}
      busy={busy}
      scanned={scanned}
      onScan={scanOut}
      onSkipScan={canSkipScan ? skipScan : undefined}
      onBack={backToList}
      shortOpen={shortOpen}
      shortError={shortError}
      onShortOpen={() => setShortOpen(true)}
      onShortCancel={() => {
        setShortOpen(false);
        setShortError(null);
      }}
      onShortSubmit={(s) => void recordShort(s)}
      receiverCheck={
        order && (
          <ReceiverCheck
            key={order.row.id}
            group={order.row.company}
            receivers={order.receivers}
            ready={allScanned}
            codeRejected={codeRejected}
            photoRejected={photoRejected}
            api={api}
            onRefresh={() => void refreshOrder()}
            onChange={setCheck}
          />
        )
      }
      part={part}
      onPartCancel={() => setPart(null)}
      onPartConfirm={() => void signOff(true)}
      checked={check !== null}
      onSignOff={() => void signOff()}
    />
  );
}
