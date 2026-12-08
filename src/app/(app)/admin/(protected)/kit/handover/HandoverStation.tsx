"use client";

import { useRef, useState } from "react";
import { Button, Card, DataTable, EmptyState, Icon, StatusPill, type ColumnDef } from "@/components/ds";
import ScanInput, { ResultBanner, postKit, type Banner } from "../ScanInput";
import { chime, useLatestReply, usePoll } from "../expo-client";
import {
  CORP_ITEM_LABEL,
  fmt,
  type CorpShort,
  type HandoverLine,
  type HandoverOrderRow,
  type CorpItem,
  type HandoverOrderView,
} from "@/lib/corporate-shared";
import ReceiverCheck, { type ReceiverCheckState } from "./ReceiverCheck";
import ShortForm, { type ShortInput } from "./ShortForm";

/**
 * The corporate handover desk (0048, docs/inventory-and-corporate-orders-plan-part3.md Task 5). The list of orders,
 * ready first; one order: what to count, scan every box of the part out, report a short, the receiver check (0042)
 * and the sign-off, with 0045's orange part confirm. Companies, codes, items, sizes and zones only: no runner details.
 */

const POLL_MS = 5000;
const FLASH_MS = 10_000;

const boxes = (n: number) => `${fmt(n)} ${n === 1 ? "box" : "boxes"}`;
const shortsText = (n: number) => `${n} open ${n === 1 ? "short" : "shorts"}`;
/** "T-shirt M", "Bottle", "SUPERHERO BIB". */
const itemText = (item: CorpItem, size: string | null) => `${CORP_ITEM_LABEL[item]}${size ? ` ${size}` : ""}`;

function lineText(l: HandoverLine) {
  if (l.item === "bib" && l.bibFrom !== null) {
    return l.bibTo !== null && l.bibTo !== l.bibFrom
      ? `BIB ${l.bibFrom}–${l.bibTo} (${fmt(l.qty)})`
      : `BIB ${l.bibFrom}`;
  }
  return `${fmt(l.qty)} × ${itemText(l.item, l.size)}`;
}

function shortText(s: CorpShort) {
  const state =
    s.status === "open"
      ? "open"
      : s.status === "closed"
        ? `closed${s.closedReason ? `: ${s.closedReason}` : ""}`
        : s.taskStatus === "done"
          ? "topped up"
          : "top-up being packed";
  return `Short: ${fmt(s.qty)} × ${itemText(s.item, s.size)} · ${state}`;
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
  { key: "item", header: "Item", render: (t) => <span className="text-14 font-medium">{itemText(t.item, t.size)}</span> },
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
  const [part, setPart] = useState<{ staged: number; text: string } | null>(null);
  const [shortOpen, setShortOpen] = useState(false);
  const [shortError, setShortError] = useState<string | null>(null);

  const listReply = useLatestReply();
  const orderReply = useLatestReply();
  const openRef = useRef<string | null>(null);
  // Ready orders seen at the last poll; null until the first answer, so orders ready at load don't flash.
  const readySeen = useRef<Set<string> | null>(null);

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
  const partCodes = order?.part.map((b) => b.code) ?? [];
  const scannedNow = scanned.filter((c) => partCodes.includes(c));
  const allScanned = partCodes.length > 0 && scannedNow.length === partCodes.length;
  const pct = partCodes.length ? Math.round((scannedNow.length / partCodes.length) * 100) : 0;

  function scanOut(raw: string) {
    const code = raw.trim().toUpperCase();
    if (!code || !order) return;
    if (!partCodes.includes(code)) return setBanner({ ok: false, text: `${code} isn't waiting for this handover` });
    if (scannedNow.includes(code)) return setBanner({ ok: false, text: `${code} already scanned` });
    const next = [...scannedNow, code];
    setScanned(next);
    setBanner({ ok: true, text: `${next.length} of ${partCodes.length} boxes scanned out` });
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

  /* ---------------------------------------------------------------- the list */

  if (!openId) {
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
                    onClick={() => open(o.id)}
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

  /* ---------------------------------------------------------------- one order */

  const row = order?.row;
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
        <Button onClick={backToList} disabled={busy} className="shrink-0">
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
                <ScanInput label="Scan each box label" onScan={scanOut} disabled={busy} />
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
                              <li key={i}>{lineText(l)}</li>
                            ))}
                          </ul>
                        </div>
                        {isOut ? (
                          <StatusPill tone="active">Scanned</StatusPill>
                        ) : (
                          <StatusPill tone="pending">To scan</StatusPill>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </Card>

          <Card title="Report short">
            {shortOpen ? (
              <ShortForm
                onSubmit={(s) => void recordShort(s)}
                onCancel={() => {
                  setShortOpen(false);
                  setShortError(null);
                }}
                busy={busy}
                error={shortError}
              />
            ) : (
              <>
                <p className="-mt-2 mb-3 text-14 text-ink-tertiary">The rep counted fewer than the list? Record it here.</p>
                <Button onClick={() => setShortOpen(true)} disabled={busy}>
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
              <ReceiverCheck
                key={row.id}
                eventId={eventId}
                group={row.company}
                receivers={order.receivers}
                ready={allScanned}
                codeRejected={codeRejected}
                photoRejected={photoRejected}
                onRefresh={() => void refreshOrder()}
                onChange={setCheck}
              />

              {part ? (
                <div
                  role="alert"
                  className="space-y-3 rounded-8 bg-tint-orange px-4 py-3 text-14 font-medium text-on-tint-orange"
                >
                  <p className="flex items-start gap-3">
                    <Icon name="warning" size={20} className="mt-px shrink-0" />
                    <span className="min-w-0">{part.text}</span>
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button onClick={() => setPart(null)} disabled={busy} className="h-12! w-full">
                      Cancel
                    </Button>
                    <Button variant="dark" onClick={() => signOff(true)} disabled={busy} className="h-12! w-full">
                      <Icon name="handover" size={18} />
                      {part.staged === 1 ? "Hand over this box" : `Hand over these ${part.staged}`}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="dark"
                  disabled={busy || !allScanned || !check}
                  onClick={() => signOff()}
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
