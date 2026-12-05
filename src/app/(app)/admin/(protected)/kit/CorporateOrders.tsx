"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { Banner, Button, Card, EmptyState, Icon, StatusPill } from "@/components/ds";
import {
  CORP_ITEM_NAME,
  PICKER_ITEM_LABEL,
  fmt,
  type CorpOrder,
  type CorpOrderLine,
  type CorpPreview,
} from "@/lib/corporate-shared";
import { SIZES } from "@/lib/inventory-shared";
import { postCorp } from "./corporate-client";
import { usePoll } from "./expo-client";

const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;

/** XS before S before M…; an unknown size last. */
const sizeRank = (s: string) => {
  const i = (SIZES as readonly string[]).indexOf(s);
  return i < 0 ? SIZES.length : i;
};

/** "Packing", "Ready in Z-03, Z-04". */
function statusText(o: CorpOrder) {
  if (o.status === "ready") return o.zones.length ? `Ready in ${o.zones.join(", ")}` : "Ready";
  if (o.status === "picking") return "Packing";
  return o.status === "fulfilled" ? "Handed over" : "Cancelled";
}

/** Why Create order is off, in the words of the plan ("3 runners have no T-shirt size: fix them first"). */
function blockedReason(p: CorpPreview): string | null {
  if (p.canCreate) return null;
  if (p.noBib) return `${plural(p.noBib, "runner")} ${p.noBib === 1 ? "has" : "have"} no BIB number: fix them first`;
  if (p.noSize) return `${plural(p.noSize, "runner")} ${p.noSize === 1 ? "has" : "have"} no T-shirt size: fix them first`;
  return "Nothing to pack for this company";
}

/**
 * Create order for one company (Kit page, PocTable): the preview first (runners, left out, BIB runs, T-shirts per
 * size, PACK items, tasks), then Create order. No runner names: counts and BIB numbers only.
 */
export function CreateOrderButton({ eventId, company }: { eventId: string; company: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<CorpPreview | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function load() {
    setOpen(true);
    setBusy(true);
    setResult(null);
    setPreview(await postCorp<CorpPreview>({ action: "preview", eventId, company }));
    setBusy(false);
  }

  async function create() {
    setBusy(true);
    const res = await postCorp<{ code?: string }>({ action: "create", eventId, company });
    setBusy(false);
    setResult({ ok: res.ok, text: res.message ?? (res.ok ? "Created" : "Try again") });
    if (res.ok) {
      setOpen(false);
      router.refresh();
    } else {
      // The preview may have changed (a runner moved, an order made elsewhere): show it as it is now.
      setPreview(await postCorp<CorpPreview>({ action: "preview", eventId, company }));
    }
  }

  const reason = preview?.ok ? blockedReason(preview) : null;
  return (
    <div className="basis-full">
      {!open ? (
        <Button size="sm" variant="dark" onClick={load}>
          <Icon name="package" size={14} />
          Create order
        </Button>
      ) : (
        <div className="mt-1 rounded-8 border border-line bg-surface-secondary p-4">
          <div className="flex items-start justify-between gap-3">
            <p className="text-16 font-semibold text-ink">New order for {company}</p>
            <Button size="sm" onClick={() => setOpen(false)} disabled={busy}>
              Close
            </Button>
          </div>
          {!preview ? (
            <p className="mt-2 text-14 text-ink-muted">Loading…</p>
          ) : !preview.ok ? (
            <div className="mt-3">
              <Banner tone="danger">{preview.message ?? "Try again"}</Banner>
            </div>
          ) : (
            <>
              <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-14">
                <dt className="text-ink-tertiary">Runners</dt>
                <dd className="text-ink">
                  {fmt(preview.runners ?? 0)}
                  {preview.leftOut ? (
                    <span className="text-ink-tertiary"> · {fmt(preview.leftOut)} already collected: left out</span>
                  ) : null}
                </dd>
                <dt className="text-ink-tertiary">BIBs</dt>
                <dd className="text-ink">
                  {preview.bibs ? (
                    <>
                      {fmt(preview.bibs)} in {plural(preview.bibRuns?.length ?? 0, "run")}:{" "}
                      <span className="font-mono">
                        {(preview.bibRuns ?? []).map((r) => (r.count === 1 ? `${r.from}` : `${r.from}–${r.to}`)).join(", ")}
                      </span>
                    </>
                  ) : (
                    "None"
                  )}
                </dd>
                <dt className="text-ink-tertiary">T-shirts</dt>
                <dd className="text-ink">
                  {Object.keys(preview.tshirts ?? {}).length
                    ? Object.entries(preview.tshirts ?? {})
                        .sort(([a], [b]) => sizeRank(a) - sizeRank(b))
                        .map(([s, n]) => `${s} ${fmt(n)}`)
                        .join(" · ")
                    : "None"}
                </dd>
                <dt className="text-ink-tertiary">PACK</dt>
                <dd className="text-ink">
                  {preview.pack ? `${fmt(preview.pack)} each of bag, bottle, napkin and bib clip set` : "None"}
                </dd>
                <dt className="text-ink-tertiary">Tasks</dt>
                <dd className="text-ink">{fmt(preview.tasks ?? 0)}: one per item, each to a picker with that item</dd>
              </dl>
              {(preview.noBib || preview.noSize) && reason ? (
                <div className="mt-3">
                  <Banner tone="danger">{reason}</Banner>
                </div>
              ) : null}
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Button variant="dark" onClick={create} disabled={busy || !preview.canCreate}>
                  <Icon name="check" size={16} />
                  {busy ? "Creating…" : "Create order"}
                </Button>
                {reason && <span className="text-14 text-ink-tertiary">{reason}</span>}
              </div>
              <p className="mt-2 text-12 text-ink-tertiary">
                Once made, the order&apos;s runners are locked: their BIB, category, T-shirt size, kit items and channel can&apos;t
                change, and they can&apos;t be deleted.
              </p>
            </>
          )}
        </div>
      )}
      {result && !open && (
        <p className={`mt-1 w-fit rounded-4 px-1.5 py-1 text-12 font-medium ${result.ok ? "bg-tint-green text-on-tint-green" : "bg-tint-orange text-on-tint-orange"}`}>
          {result.text}
        </p>
      )}
    </div>
  );
}

function lineName(l: CorpOrderLine) {
  return l.size ? `${CORP_ITEM_NAME[l.item]} ${l.size}` : CORP_ITEM_NAME[l.item];
}

/** Packed (dark) with dropped (green) inside it, out of due. */
function Bar({ due, packed, dropped }: { due: number; packed: number; dropped: number }) {
  const pct = (n: number) => `${due > 0 ? Math.min(100, Math.round((n / due) * 100)) : 0}%`;
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={due}
      aria-valuenow={packed}
      className="relative h-2 w-full overflow-hidden rounded-full bg-surface-tertiary"
    >
      <div className="absolute inset-y-0 left-0 rounded-full bg-[#98A2B3]" style={{ width: pct(packed) }} />
      <div className="absolute inset-y-0 left-0 rounded-full bg-[#079455]" style={{ width: pct(dropped) }} />
    </div>
  );
}

/**
 * The Kit page's Corporate orders card (polls every 5 s): one block per order with its status and zones, and per item
 * and size how many are due, packed and dropped, with the task's state ("Packing: Ravi", "Waiting: no active picker
 * has Bottle"). No runner names.
 */
export default function CorporateOrders({ eventId }: { eventId: string }) {
  const [orders, setOrders] = useState<CorpOrder[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  usePoll(async () => {
    const res = await postCorp<{ orders?: CorpOrder[] }>({ action: "orders", eventId });
    if (!res.ok || !res.orders) {
      setError(res.message ?? "Can't load the orders: retrying");
      return;
    }
    setError(null);
    setOrders(res.orders);
  }, 5000);

  return (
    <Card title="Corporate orders" className="mb-6">
      <p className="-mt-2 mb-4 text-14 text-ink-tertiary">
        One order per company, made with Create order in the groups table below. Each item is a task for a picker with that
        item; the boxes go to the company&apos;s zone. Grey = packed, green = dropped in the zone.
      </p>
      {error && (
        <p className="mb-3">
          <StatusPill tone="expired">{error}</StatusPill>
        </p>
      )}
      {orders === null ? (
        <p className="text-14 text-ink-muted">Loading…</p>
      ) : orders.length === 0 ? (
        <EmptyState title="No corporate order yet." />
      ) : (
        <ul className="flex flex-col gap-4">
          {orders.map((o) => (
            <li key={o.id} className="rounded-8 border border-line p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="text-16 font-semibold text-ink">
                  {o.company} <span className="ml-1 font-mono text-14 font-normal text-ink-tertiary">{o.code}</span>
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill tone={o.status === "ready" ? "active" : o.status === "picking" ? "warning" : "pending"}>
                    {statusText(o)}
                  </StatusPill>
                  <span className="text-14 text-ink-tertiary">
                    {o.boxes.total === 0
                      ? "No box yet"
                      : `${fmt(o.boxes.dropped)} of ${plural(o.boxes.total, "box", "boxes")} dropped`}
                    {o.status === "picking" && o.zones.length > 0 ? ` · ${o.zones.join(", ")}` : ""}
                  </span>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-[minmax(110px,max-content)_1fr_auto] items-center gap-x-4 gap-y-2 text-14">
                {o.tasks.map((t) => {
                  const lines = o.lines.filter((l) => l.item === t.item);
                  return (
                    <Fragment key={t.item}>
                      <p className="col-span-3 mt-1 flex flex-wrap items-center gap-2 border-t border-line-secondary pt-2 font-medium text-ink first:mt-0 first:border-0 first:pt-0">
                        {PICKER_ITEM_LABEL[t.item]}
                        <StatusPill tone={t.status === "done" ? "active" : t.stuck ? "expired" : t.status === "queued" ? "pending" : "info"}>
                          {t.state}
                        </StatusPill>
                      </p>
                      {lines.map((l) => (
                        <Fragment key={`${l.item}|${l.size ?? ""}`}>
                          <span className="text-ink-secondary">{lineName(l)}</span>
                          <Bar due={l.due} packed={l.packed} dropped={l.dropped} />
                          <span className="whitespace-nowrap text-right tabular-nums text-ink-tertiary">
                            <span className="text-ink">{fmt(l.packed)}</span> of {fmt(l.due)} packed · {fmt(l.dropped)} dropped
                          </span>
                        </Fragment>
                      ))}
                    </Fragment>
                  );
                })}
              </div>
              {o.late > 0 && (
                <p className="mt-3 text-14 text-ink-tertiary">
                  {plural(o.late, "runner")} of {o.company} {o.late === 1 ? "isn't" : "aren't"} in this order (registered or paid
                  after it): they collect at the expo.
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
