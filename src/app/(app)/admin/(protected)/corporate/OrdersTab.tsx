"use client";

import { useRef, useState } from "react";
import { Card, EmptyState, StatusPill } from "@/components/ds";
import type { CorpOrder } from "@/lib/corporate-shared";
import { PlainTable, TD } from "../inventory/ui";
import { postCorp } from "../kit/corporate-client";
import { chime, useLatestReply, usePoll } from "../kit/expo-client";
import { ORDER_PILL, ORDER_STATUSES, corporateHref, type OrderStatusKey } from "./tabs";
import { Bar, OpenLink, SearchForm, SegmentLinks, ShortsBanner, boxesText, orderStatusText, plural } from "./ui";
import OrderPanel, { shortWhat, type Answer } from "./OrderPanel";

type Filters = { status: OrderStatusKey; q: string; order: string | null };

/** Choice D: Pack first in their order, then packing and ready oldest first, then handed over, then cancelled. */
const RANK: Record<CorpOrder["status"], number> = { picking: 1, ready: 1, fulfilled: 2, cancelled: 3 };
function sortOrders(list: CorpOrder[]): CorpOrder[] {
  return [...list].sort(
    (a, b) => (a.packFirst ?? 1e9) - (b.packFirst ?? 1e9) || RANK[a.status] - RANK[b.status] || a.createdAt.localeCompare(b.createdAt)
  );
}

/** Choice C, on the client: Σ packed ÷ Σ due, rounded down, at most 100. */
function sums(o: CorpOrder) {
  const due = o.lines.reduce((s, l) => s + l.due, 0);
  const packed = o.lines.reduce((s, l) => s + Math.min(l.packed, l.due), 0);
  const dropped = o.lines.reduce((s, l) => s + Math.min(l.dropped, l.due), 0);
  return { due, packed, dropped, pct: due > 0 ? Math.min(100, Math.floor((packed / due) * 100)) : 0 };
}

/**
 * Orders (spec 4.3): every corporate order, polled every 5 s as the old Kit page's card was (a chime when a new short
 * appears after load), filtered here by status and search; the order open on the right. No runner names.
 */
export default function OrdersTab({
  eventId,
  initial,
  filters,
  readOnly = false,
}: {
  eventId: string;
  initial: CorpOrder[];
  filters: Filters;
  /** View on Corporate (0058): the order panel without its writes. */
  readOnly?: boolean;
}) {
  const [orders, setOrders] = useState<CorpOrder[]>(initial);
  const [error, setError] = useState<string | null>(null);
  const reply = useLatestReply();
  // Open shorts seen at the last answer: those open at load don't chime (0048, choice O).
  const shortsSeen = useRef(new Set(initial.flatMap((o) => o.shorts.filter((s) => s.status === "open").map((s) => s.id))));

  function show(next: CorpOrder[]) {
    const open = next.flatMap((o) => o.shorts.filter((s) => s.status === "open").map((s) => s.id));
    if (open.some((id) => !shortsSeen.current.has(id))) chime();
    shortsSeen.current = new Set(open);
    setOrders(next);
  }

  async function load() {
    const ticket = reply.begin();
    const res = await postCorp<{ orders?: CorpOrder[] }>({ action: "orders", eventId });
    if (reply.isStale(ticket)) return;
    if (!res.ok || !res.orders) {
      setError(res.message ?? "Can't load the orders: retrying");
      return;
    }
    setError(null);
    show(res.orders);
  }
  usePoll(load, 5000);

  /** A short, top-up, close or Pack first: the answer carries the fresh orders. */
  async function run(body: Record<string, unknown>): Promise<Answer> {
    const ticket = reply.begin();
    const res = await postCorp<{ orders?: CorpOrder[] }>({ ...body, eventId });
    if (res.orders && !reply.isStale(ticket)) show(res.orders);
    return res;
  }

  const { status, q } = filters;
  const needle = q.toLowerCase();
  const searched = orders.filter((o) => !needle || o.company.toLowerCase().includes(needle) || o.code.toLowerCase().includes(needle));
  const count = (k: OrderStatusKey) => (k === "all" ? searched.length : searched.filter((o) => o.status === k).length);
  const shown = sortOrders(searched.filter((o) => status === "all" || o.status === status));
  const open = filters.order ? orders.find((o) => o.code.toUpperCase() === filters.order) : undefined;
  const openShorts = orders.flatMap((o) => o.shorts.filter((s) => s.status === "open").map((s) => ({ company: o.company, what: shortWhat(s) })));

  return (
    <div className="flex flex-col gap-4">
      <ShortsBanner shorts={openShorts} />
      {error && (
        <p>
          <StatusPill tone="expired">{error}</StatusPill>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <SegmentLinks
          label="Order status"
          items={ORDER_STATUSES.map((s) => ({
            key: s.key,
            label: s.label,
            count: count(s.key),
            href: corporateHref("orders", { status: s.key, q, order: filters.order }),
            on: s.key === status,
          }))}
        />
        <SearchForm q={q} placeholder="Company or order code" keep={{ tab: "orders", status: status === "all" ? null : status }} />
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        <Card className={open ? "lg:col-span-7" : "lg:col-span-12"}>
          {orders.length === 0 ? (
            <EmptyState title="No corporate order yet." />
          ) : shown.length === 0 ? (
            <EmptyState title="No orders match." />
          ) : (
            <>
              <PlainTable head={["Order", "Company", "Status", "Packed", "Boxes"]} min={640}>
                {shown.map((o) => {
                  const s = sums(o);
                  const openShort = o.shorts.filter((x) => x.status === "open").length;
                  const selected = o.id === open?.id;
                  return (
                    <tr key={o.id} className={selected ? "bg-surface-secondary" : undefined}>
                      <td className={TD}>
                        <OpenLink href={corporateHref("orders", { status, q, order: o.code })} selected={selected}>
                          {o.code}
                        </OpenLink>
                      </td>
                      <td className={TD}>
                        <span className="block">{o.company}</span>
                        {openShort > 0 && <span className="text-12 text-[#B42318]">{plural(openShort, "open short")}</span>}
                      </td>
                      <td className={TD}>
                        <span className="flex flex-wrap gap-1">
                          <StatusPill tone={ORDER_PILL[o.status]}>{orderStatusText(o)}</StatusPill>
                          {o.packFirst !== null && <StatusPill tone="info">Pack first · {o.packFirst}</StatusPill>}
                        </span>
                      </td>
                      <td className={`${TD} w-[20%]`}>
                        <div className="flex items-center gap-2">
                          <Bar due={s.due} packed={s.packed} dropped={s.dropped} />
                          <span className="w-9 shrink-0 text-right text-12 tabular-nums text-ink-tertiary">{s.pct}%</span>
                        </div>
                      </td>
                      <td className={TD}>{boxesText(o.boxes)}</td>
                    </tr>
                  );
                })}
              </PlainTable>
              <p className="mt-3 border-t border-line-secondary pt-3 text-12 text-ink-tertiary">
                {shown.length} of {orders.length} shown · Pack first, then oldest; handed over and cancelled last · refreshes every 5 s
              </p>
            </>
          )}
        </Card>

        {open && (
          <div className="lg:sticky lg:top-[69px] lg:col-span-5">
            <OrderPanel
              key={open.id}
              eventId={eventId}
              order={open}
              run={run}
              reload={load}
              closeHref={corporateHref("orders", { status, q })}
              readOnly={readOnly}
            />
          </div>
        )}
      </div>
    </div>
  );
}
