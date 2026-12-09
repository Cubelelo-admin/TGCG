"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Banner, Button, Card, EmptyState, Icon, StatusPill, TextField } from "@/components/ds";
import {
  CORP_ITEM_LABEL,
  CORP_ITEM_NAME,
  fmt,
  type CorpOrder,
  type CorpOrderLine,
  type CorpPreview,
  type CorpShort,
} from "@/lib/corporate-shared";
import { SIZES } from "@/lib/inventory-shared";
import { postCorp } from "./corporate-client";
import { chime, useLatestReply, usePoll } from "./expo-client";
import ShortForm, { type ShortInput } from "./handover/ShortForm";
import { HeroesControl } from "./exceptions/CorpHeroes";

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
                {preview.superhero ? (
                  <>
                    <dt className="text-ink-tertiary">SUPERHERO BIBs</dt>
                    <dd className="text-ink">{fmt(preview.superhero)} (children)</dd>
                  </>
                ) : null}
                <dt className="text-ink-tertiary">PACK</dt>
                <dd className="text-ink">
                  {preview.pack ? `${fmt(preview.pack)} each of bag, bottle, napkin and bib clip set` : "None"}
                </dd>
                <dt className="text-ink-tertiary">Tasks</dt>
                <dd className="text-ink">
                  {fmt(preview.tasks ?? 0)}: one per item, each to a picker with that item
                  {preview.superhero ? " (SUPERHERO BIB: a BIB picker)" : ""}
                </dd>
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

/** "3 of 5 boxes dropped", "3 of 5 boxes handed over" once a part is out, "5 boxes handed over" when fulfilled. */
function boxesText(o: CorpOrder) {
  const { total, dropped, handedOver } = o.boxes;
  if (total === 0) return "No box yet";
  if (handedOver >= total) return `${plural(total, "box", "boxes")} handed over`;
  const out = `${fmt(dropped)} of ${plural(total, "box", "boxes")} dropped`;
  return handedOver > 0 ? `${out} · ${fmt(handedOver)} of ${fmt(total)} handed over` : out;
}

const IST = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

/** "5 × T-shirt M", "2 × Bib clips", "1 × SUPERHERO BIB". */
const shortWhat = (s: CorpShort) => `${fmt(s.qty)} × ${CORP_ITEM_LABEL[s.item]}${s.size ? ` ${s.size}` : ""}`;

type Answer = { ok: boolean; message?: string };

/**
 * An order's shorts (0048, choices K, L, M): each with where it came from and when, and for an open one Make top-up
 * and Close (a reason in place, then Close short). Report short opens ShortForm, as at the desk.
 */
function OrderShorts({
  order,
  run,
}: {
  order: CorpOrder;
  run: (body: Record<string, unknown>) => Promise<Answer>;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [reporting, setReporting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [closing, setClosing] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  async function act(body: Record<string, unknown>) {
    setBusy(true);
    const res = await run(body);
    setBusy(false);
    setNote({ ok: res.ok, text: res.message ?? (res.ok ? "Done" : "Try again") });
    return res;
  }

  async function report(s: ShortInput) {
    setFormError(null);
    setBusy(true);
    const res = await run({ action: "short", orderId: order.id, ...s });
    setBusy(false);
    if (!res.ok) return setFormError(res.message ?? "Could not record the short");
    setReporting(false);
    setNote({ ok: true, text: res.message ?? "Short recorded" });
  }

  async function close(shortId: string) {
    const res = await act({ action: "short-close", shortId, reason });
    if (res.ok) {
      setClosing(null);
      setReason("");
    }
  }

  return (
    <div className="mt-3 border-t border-line-secondary pt-3">
      {order.shorts.length > 0 && (
        <ul className="mb-3 space-y-2">
          {order.shorts.map((s) => (
            <li key={s.id} className="text-14">
              <div className="flex flex-wrap items-center gap-2">
                <span className={s.status === "open" ? "font-semibold text-on-tint-orange" : "text-ink-secondary"}>
                  Short: {shortWhat(s)}
                </span>
                <span className="text-ink-tertiary">
                  · {s.source === "desk" ? "Desk" : "Kit page"} · {IST.format(new Date(s.reportedAt))}
                  {s.note ? ` · ${s.note}` : ""}
                </span>
                {s.status === "topped_up" ? (
                  <StatusPill tone={s.taskStatus === "done" ? "active" : "info"}>
                    {s.taskStatus === "done" ? "Topped up" : "Top-up packing"}
                  </StatusPill>
                ) : s.status === "closed" ? (
                  <StatusPill tone="pending">Closed: {s.closedReason ?? ""}</StatusPill>
                ) : closing !== s.id ? (
                  <>
                    <Button size="sm" variant="dark" disabled={busy} onClick={() => void act({ action: "topup", shortId: s.id })}>
                      <Icon name="package" size={14} />
                      Make top-up
                    </Button>
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        setClosing(s.id);
                        setReason("");
                      }}
                    >
                      Close
                    </Button>
                  </>
                ) : null}
              </div>
              {s.status === "open" && closing === s.id && (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <div className="min-w-[240px] flex-1">
                    <TextField
                      id={`close-${s.id}`}
                      label="Why close it without a top-up?"
                      value={reason}
                      onChange={(e) => setReason(e.target.value.slice(0, 200))}
                      maxLength={200}
                      disabled={busy}
                    />
                  </div>
                  <Button disabled={busy} onClick={() => setClosing(null)}>
                    Cancel
                  </Button>
                  <Button variant="dark" disabled={busy || reason.trim().length < 3} onClick={() => void close(s.id)}>
                    <Icon name="check" size={16} />
                    Close short
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {reporting ? (
        <ShortForm
          onSubmit={(s) => void report(s)}
          onCancel={() => {
            setReporting(false);
            setFormError(null);
          }}
          busy={busy}
          error={formError}
        />
      ) : (
        <Button
          size="sm"
          disabled={busy}
          onClick={() => {
            setReporting(true);
            setNote(null);
          }}
        >
          <Icon name="alert" size={14} />
          Report short
        </Button>
      )}
      {note && (
        <p
          role={note.ok ? "status" : "alert"}
          className={`mt-2 w-fit rounded-4 px-1.5 py-1 text-12 font-medium ${
            note.ok ? "bg-tint-green text-on-tint-green" : "bg-tint-orange text-on-tint-orange"
          }`}
        >
          {note.text}
        </p>
      )}
    </div>
  );
}

/**
 * Pack first (0050, choice I) for an order not handed over: Pack first (outline), or, once marked, the pill
 * "Pack first · 1" (its place among the marked orders) and Unmark. A refusal shows under the order's header.
 */
function PackFirst({ order, run }: { order: CorpOrder; run: (body: Record<string, unknown>) => Promise<Answer> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function set(on: boolean) {
    setBusy(true);
    setError(null);
    const res = await run({ action: "pack-first", orderId: order.id, on });
    setBusy(false);
    if (!res.ok) setError(res.message ?? "Try again");
  }

  return (
    <>
      {order.packFirst !== null ? (
        <>
          <StatusPill tone="info">Pack first · {order.packFirst}</StatusPill>
          <Button size="sm" disabled={busy} onClick={() => void set(false)}>
            Unmark
          </Button>
        </>
      ) : (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void set(true)}>
          Pack first
        </Button>
      )}
      {error && (
        <p role="alert" className="basis-full text-right">
          <StatusPill tone="warning">{error}</StatusPill>
        </p>
      )}
    </>
  );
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
 * has Bottle"). 0048: an orange banner lists the open shorts (a chime when a new one appears after load), and each
 * order lists its shorts with Make top-up / Close, and Report short. 0050: Pack first / Unmark on each order not
 * handed over. 0051: SUPERHERO BIBs on each open order (choice L). No runner names.
 */
export default function CorporateOrders({ eventId }: { eventId: string }) {
  const [orders, setOrders] = useState<CorpOrder[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reply = useLatestReply();
  // Open shorts seen at the last answer; null until the first, so shorts open at load don't chime (choice O).
  const shortsSeen = useRef<Set<string> | null>(null);
  // The answer to the last SUPERHERO BIB save (0051, choice L), shown under its order.
  const [heroMsg, setHeroMsg] = useState<{ id: string; ok: boolean; text: string } | null>(null);

  function show(next: CorpOrder[]) {
    const open = next.flatMap((o) => o.shorts.filter((s) => s.status === "open").map((s) => s.id));
    if (shortsSeen.current && open.some((id) => !shortsSeen.current!.has(id))) chime();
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

  // The Corporate board's Make top-up links here as #order-O-0011 (0053): scroll to it once the orders are in.
  const scrolled = useRef(false);
  useEffect(() => {
    if (!orders || scrolled.current) return;
    scrolled.current = true;
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (hash.startsWith("order-")) document.getElementById(hash)?.scrollIntoView({ block: "start" });
  }, [orders]);

  /** A short, top-up, close or Pack first: the answer carries the fresh orders. */
  async function run(body: Record<string, unknown>): Promise<Answer> {
    const ticket = reply.begin();
    const res = await postCorp<{ orders?: CorpOrder[] }>({ ...body, eventId });
    if (res.orders && !reply.isStale(ticket)) show(res.orders);
    return res;
  }

  const openShorts = (orders ?? []).flatMap((o) =>
    o.shorts.filter((s) => s.status === "open").map((s) => ({ company: o.company, short: s })),
  );

  return (
    <Card title="Corporate orders" className="mb-6">
      <p className="-mt-2 mb-4 text-14 text-ink-tertiary">
        One order per company, made with Create order in the groups table below. Each item is a task for a picker with that
        item; the boxes go to the company&apos;s zone. Grey = packed, green = dropped in the zone. Pack first orders are offered to
        pickers before the rest, in the order marked.
      </p>
      {openShorts.length > 0 && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-3 rounded-8 bg-tint-orange px-4 py-3 text-14 font-medium text-on-tint-orange"
        >
          <Icon name="warning" size={20} className="mt-px shrink-0" />
          <p className="min-w-0">
            {plural(openShorts.length, "open short")}:{" "}
            {openShorts.map(({ company, short }) => `${company} ${shortWhat(short)}`).join(" · ")}
          </p>
        </div>
      )}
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
            <li key={o.id} id={`order-${o.code}`} className="scroll-mt-4 rounded-8 border border-line p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="text-16 font-semibold text-ink">
                  {o.company} <span className="ml-1 font-mono text-14 font-normal text-ink-tertiary">{o.code}</span>
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill tone={o.status === "ready" ? "active" : o.status === "picking" ? "warning" : "pending"}>
                    {statusText(o)}
                  </StatusPill>
                  <span className="text-14 text-ink-tertiary">
                    {boxesText(o)}
                    {o.status === "picking" && o.zones.length > 0 ? ` · ${o.zones.join(", ")}` : ""}
                  </span>
                  {(o.status === "picking" || o.status === "ready") && <PackFirst order={o} run={run} />}
                </div>
              </div>
              <div className="mt-3 grid grid-cols-[minmax(110px,max-content)_1fr_auto] items-center gap-x-4 gap-y-2 text-14">
                {/* One row per item. After a top-up an item has a done task and the top-up's task: a pill each. */}
                {[...new Set(o.tasks.map((t) => t.item))].map((item) => {
                  const lines = o.lines.filter((l) => l.item === item);
                  return (
                    <Fragment key={item}>
                      <p className="col-span-3 mt-1 flex flex-wrap items-center gap-2 border-t border-line-secondary pt-2 font-medium text-ink first:mt-0 first:border-0 first:pt-0">
                        {CORP_ITEM_LABEL[item]}
                        {o.tasks
                          .filter((t) => t.item === item)
                          .map((t) => (
                            <StatusPill
                              key={t.id}
                              tone={t.status === "done" ? "active" : t.stuck ? "expired" : t.status === "queued" ? "pending" : "info"}
                            >
                              {t.topup ? `Top-up: ${t.state}` : t.state}
                            </StatusPill>
                          ))}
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
              {(o.status === "picking" || o.status === "ready") && (
                <div className="mt-3 border-t border-line-secondary pt-3">
                  <HeroesControl
                    key={`${o.id}:${o.heroes.due}`}
                    eventId={eventId}
                    order={o}
                    onSaved={(ok, text) => {
                      setHeroMsg({ id: o.id, ok, text });
                      if (ok) void load();
                    }}
                  />
                  {heroMsg?.id === o.id && (
                    <p className={`mt-1.5 text-14 ${heroMsg.ok ? "text-on-tint-green" : "text-[#B42318]"}`}>{heroMsg.text}</p>
                  )}
                </div>
              )}
              {o.status !== "cancelled" && <OrderShorts order={o} run={run} />}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
