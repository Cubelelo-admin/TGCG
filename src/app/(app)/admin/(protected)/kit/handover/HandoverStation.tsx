"use client";

import { useMemo, useRef, useState } from "react";
import { postKit, type Banner } from "../ScanInput";
import { chime, useLatestReply, usePoll, type ScanVerdict } from "../expo-client";
import type { HandoverOrderRow, HandoverOrderView } from "@/lib/corporate-shared";
import { handoverApi } from "./handover-api";
import { HandoverList, HandoverOrderCard, partProgress, type PartAsk } from "./HandoverViews";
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

type HandoverAnswer = {
  result?: "part" | "part_done" | "done" | "fulfilled";
  staged?: number;
  receiverName?: string;
  order?: HandoverOrderView | null;
};

export default function HandoverStation({ eventId }: { eventId: string }) {
  const [orders, setOrders] = useState<HandoverOrderRow[] | null>(null);
  const [flash, setFlash] = useState<string[]>([]);
  const [banner, setBanner] = useState<Banner>(null);
  const [busy, setBusy] = useState(false);

  const [openId, setOpenId] = useState<string | null>(null);
  const [order, setOrder] = useState<HandoverOrderView | null>(null);
  const [scanned, setScanned] = useState<string[]>([]);
  // 0042: receiver picked, code verified, photo uploaded (null until all three are done).
  const [check, setCheck] = useState<ReceiverCheckState | null>(null);
  const [codeRejected, setCodeRejected] = useState(0);
  const [photoRejected, setPhotoRejected] = useState(0);
  // Choice B: the server's part question (items still to come).
  const [part, setPart] = useState<PartAsk | null>(null);
  const [shortOpen, setShortOpen] = useState(false);
  const [shortError, setShortError] = useState<string | null>(null);

  const listReply = useLatestReply();
  const orderReply = useLatestReply();
  const openRef = useRef<string | null>(null);
  // Ready orders seen at the last poll; null until the first answer, so orders ready at load don't flash.
  const readySeen = useRef<Set<string> | null>(null);
  const api = useMemo(() => handoverApi(eventId), [eventId]);

  async function refreshList() {
    const ticket = listReply.begin();
    const res = await postKit<{ orders?: HandoverOrderRow[] }>({ action: "handover-orders", eventId });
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
    const res = await postKit<{ order?: HandoverOrderView }>({ action: "handover-order", eventId, orderId: id });
    showOrder(id, ticket, res.ok ? res.order : res.message === "Order not found" ? null : undefined);
  }

  usePoll(refreshList, POLL_MS);
  usePoll(refreshOrder, POLL_MS, openId !== null);

  function resetOrderSteps() {
    setScanned([]);
    setCheck(null);
    setPart(null);
    setShortOpen(false);
    setShortError(null);
  }

  function open(id: string) {
    orderReply.drop();
    openRef.current = id;
    setOpenId(id);
    setOrder(null);
    setBanner(null);
    resetOrderSteps();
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
    const code = raw.trim().toUpperCase();
    if (!code || !order) return;
    if (!partCodes.includes(code)) {
      setBanner({ ok: false, text: `${code} isn't waiting for this handover` });
      return false;
    }
    if (scannedNow.includes(code)) {
      setBanner({ ok: false, text: `${code} already scanned` });
      return false;
    }
    const next = [...scannedNow, code];
    setScanned(next);
    setBanner({ ok: true, text: `${next.length} of ${partCodes.length} boxes scanned out` });
    return true;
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
    const company = order.row.company;
    backToList();
    setBanner({ ok: true, text: `${res.message ?? "Handed over"} (${company} to ${res.receiverName ?? check.receiverName})` });
  }

  if (!openId) return <HandoverList orders={orders} flash={flash} banner={banner} onOpen={open} />;

  return (
    <HandoverOrderCard
      order={order}
      banner={banner}
      busy={busy}
      scanned={scanned}
      onScan={scanOut}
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
