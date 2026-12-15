"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button, EmptyState, KpiCard, StatusPill, buttonClass, type StatusTone } from "@/components/ds";
import type { CorpBoard as Board, CorpBoardOrder, CorpBoardPicker, CorpBoardZone } from "@/lib/corp-board";
import { CORP_ITEMS, PICKER_ITEM_LABEL, fmt, type CorpItem } from "@/lib/corporate-shared";
import { NO_ALERTS, type KitAlert, type KitAlerts } from "@/lib/alerts-shared";
import { closeNotifications } from "@/lib/push-client";
import { ResultBanner, type Banner } from "../ScanInput";
import { buzz, chime, elapsed, postExpo, useLatestReply, usePoll, useRinging } from "../expo-client";
import { postCorp } from "../corporate-client";
import AlertCards from "../AlertCards";
import BoardShell, { boardDate, updatedAgo, type BoardTab } from "./BoardShell";

/*
 * The Corporate floor board (0053, choices R and T), as the mockup draws it: six figures and six pages. Needs
 * attention: declined alerts (Seen; they ring until Seen), tasks no active picker can take, shorts with no top-up.
 * Orders × items: packed of due per item with who is on it. Companies, codes and counts only, never runner names.
 * Pack first order and Make top-up open Corporate → Orders; Volunteers opens Configuration → Volunteers.
 * readOnly (View on the Floor board, 0058): no Seen or Release. corporateLink: the level opens Corporate (else no Pack
 * first order or Make top-up link).
 */

const ORDERS_PAGE = 8;
const COLUMN: Record<CorpItem, string> = { ...PICKER_ITEM_LABEL, superhero: "SUPERHERO" };
const PACKING_ORDERS = "/admin/corporate?tab=orders&status=picking";
const VOLUNTEERS = "/admin/assets?tab=volunteers";

type PageKey = "attention" | "orders" | "pickers" | "done" | "zones" | "floor";

const clock = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "–";

export default function CorpBoard({
  eventId,
  readOnly = false,
  corporateLink = true,
}: {
  eventId: string;
  readOnly?: boolean;
  corporateLink?: boolean;
}) {
  const [board, setBoard] = useState<Board | null>(null);
  const [kitAlerts, setKitAlerts] = useState<KitAlerts>(NO_ALERTS);
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [connError, setConnError] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState<PageKey>("orders");
  const [ordersPage, setOrdersPage] = useState(0);
  const seenKeys = useRef<Set<string> | null>(null);
  const latest = useLatestReply();

  async function refresh() {
    const ticket = latest.begin();
    const sent = Date.now();
    const res = await postCorp<{ board?: Board; alerts?: KitAlerts; now?: string }>({ action: "corp-board", eventId });
    const received = Date.now();
    if (latest.isStale(ticket)) return;
    setNow(received);
    if (!res.ok || !res.board) {
      setConnError(true);
      return;
    }
    setConnError(false);
    if (res.now) setOffset(Date.parse(res.now) - (sent + received) / 2);
    setBoard(res.board);
    setKitAlerts(res.alerts ?? NO_ALERTS);
    setUpdatedAt(received);
  }
  usePoll(refresh, 3000);
  usePoll(async () => setNow(Date.now()), 1000);

  const serverNow = now + offset;
  // The corporate board's pushed alerts: the expo ones are on the Expo board.
  const alerts = kitAlerts.alerts.filter((a) => a.orderKind === "corporate");
  useRinging(alerts.some((a) => a.ringing));
  const orders = board?.orders ?? [];
  const noPicker = orders.flatMap((o) => o.noPicker.map((t) => ({ order: o, ...t })));
  const shorts = orders.flatMap((o) => o.openShorts.map((s) => ({ order: o, ...s })));

  // Chime when a new alert rings or a new short or stuck task appears (not on the first load).
  const sig = board
    ? [
        ...alerts.filter((a) => a.ringing).map((a) => `alert:${a.id}`),
        ...shorts.map((s) => `short:${s.id}`),
        ...noPicker.map((t) => `stuck:${t.taskId}`),
      ].join("\n")
    : null;
  useEffect(() => {
    if (sig === null) return;
    const keys = new Set(sig ? sig.split("\n") : []);
    if (seenKeys.current && [...keys].some((k) => !seenKeys.current!.has(k))) {
      chime();
      buzz(300);
    }
    seenKeys.current = keys;
  }, [sig]);

  async function alertAction(a: KitAlert, action: "alert-seen" | "alert-release") {
    setBusy(true);
    const res = await postExpo({ action, eventId, alertId: a.id });
    setBusy(false);
    setBanner({ ok: res.ok, text: res.message ?? (res.ok ? "Done" : "Try again") });
    // Seen and Release close that alert's notification on this device (the boards are admin-only).
    if (res.ok) void closeNotifications("/admin", `alert-${a.id}`);
    await refresh();
  }

  const live = orders.filter((o) => o.status !== "cancelled");
  const subtitle = `Corporate · ${boardDate(serverNow)} · ${live.length} order${live.length === 1 ? "" : "s"} · ${updatedAgo(updatedAt, now)}`;
  const actions = corporateLink ? (
    <Link href={PACKING_ORDERS} className={buttonClass({ variant: "outline" })}>
      Pack first order
    </Link>
  ) : undefined;

  if (!board) {
    return (
      <BoardShell
        board="corporate"
        subtitle={subtitle}
        actions={actions}
        figures={null}
        tabs={[]}
        tab={page}
        onTab={() => undefined}
        connError={connError}
        readOnly={readOnly}
      >
        <p className="text-14 text-ink-muted">{connError ? "Can't reach the server: retrying…" : "Loading…"}</p>
      </BoardShell>
    );
  }

  // Figures.
  let due = 0;
  let packed = 0;
  for (const o of live) {
    for (const c of Object.values(o.cells)) {
      due += c.due;
      packed += Math.min(c.packed, c.due);
    }
  }
  const pct = due ? Math.floor((packed / due) * 100) : 0;
  const done = live.filter((o) => o.status === "ready" || o.status === "fulfilled").length;
  const boxesTotal = live.reduce((n, o) => n + o.boxes.total, 0);
  const boxesDropped = live.reduce((n, o) => n + o.boxes.dropped, 0);
  const onDuty = board.pickers.filter((p) => p.now !== "paused");
  const packing = board.pickers.filter((p) => p.now === "packing").length;
  const zonesUsed = board.zones.filter((z) => z.state !== "free").length;
  const attention = alerts.length + noPicker.length + shorts.length;
  const stuckCells = live.reduce((n, o) => n + Object.values(o.cells).filter((c) => c.stuck).length, 0);
  const pausedDeclined = board.pickers.filter((p) => p.now === "paused" && p.declinedToday > 0).length;

  const tabs: BoardTab[] = [
    { key: "attention", label: "Needs attention", badge: attention, red: alerts.length > 0 },
    { key: "orders", label: "Orders × items", badge: stuckCells },
    { key: "pickers", label: "Who is doing what", badge: pausedDeclined },
    { key: "done", label: "Just done" },
    { key: "zones", label: "Zones" },
    { key: "floor", label: "Kits, inbound, print" },
  ];

  const figures = (
    <>
      <KpiCard label={`Items packed (${fmt(packed)} of ${fmt(due)})`} value={`${pct}%`} />
      <KpiCard label="Orders ready" value={`${done} of ${live.length}`} tone="green" />
      <KpiCard label="Boxes in zones" value={`${fmt(boxesDropped)} / ${fmt(boxesTotal)}`} tone="bordered" />
      <KpiCard label="Pickers busy" value={`${packing}/${onDuty.length}`} tone="bordered" />
      <KpiCard label="Zones in use" value={`${zonesUsed}/${board.zones.length}`} tone="bordered" />
      <KpiCard label="Open alerts" value={attention} tone={alerts.length ? "pink" : attention ? "orange" : "bordered"} />
    </>
  );

  return (
    <BoardShell
      board="corporate"
      subtitle={subtitle}
      actions={actions}
      figures={figures}
      tabs={tabs}
      tab={page}
      onTab={(k) => setPage(k as PageKey)}
      connError={connError}
      readOnly={readOnly}
    >
      <ResultBanner banner={banner} />

      {page === "attention" && (
        <>
          {attention === 0 ? (
            <EmptyState title="Nothing to act on. Every task has a picker and no short is waiting." />
          ) : (
            <>
              <p className="text-14 text-ink-tertiary">
                Things to act on now, red first. Each one leaves this list when it is dealt with or marked Seen.
              </p>
              <AlertCards
                alerts={alerts}
                now={serverNow}
                busy={busy}
                readOnly={readOnly}
                onSeen={(a) => void alertAction(a, "alert-seen")}
                onRelease={(a) => void alertAction(a, "alert-release")}
              />
              <ul className="flex flex-col gap-2">
                {noPicker.map((t) => (
                  <li key={t.taskId} className="flex flex-wrap items-center gap-3 rounded-8 bg-tint-orange px-4 py-3">
                    <StatusPill tone="warning">No picker</StatusPill>
                    <div className="min-w-0 flex-1">
                      <p className="text-14 font-semibold text-ink">
                        {t.order.code} {t.order.company} · {COLUMN[t.item]} task waiting
                      </p>
                      <p className="text-12 text-ink-secondary">
                        No active picker has {PICKER_ITEM_LABEL[t.item === "superhero" ? "bib" : t.item]}: give someone the item in
                        Volunteers
                      </p>
                    </div>
                    <Link href={VOLUNTEERS} className={buttonClass({ variant: "dark", size: "sm" })}>
                      Volunteers
                    </Link>
                  </li>
                ))}
                {shorts.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-8 bg-tint-orange px-4 py-3">
                    <StatusPill tone="warning">Short</StatusPill>
                    <div className="min-w-0 flex-1">
                      <p className="text-14 font-semibold text-ink">
                        {s.order.code} {s.order.company} · {s.text}
                      </p>
                      <p className="text-12 text-ink-secondary">
                        No top-up yet ·{" "}
                        <span className="font-mono font-semibold tabular-nums text-ink">{elapsed(s.at, serverNow)}</span>
                      </p>
                    </div>
                    {corporateLink && (
                      <Link
                        href={`/admin/corporate?tab=orders&order=${encodeURIComponent(s.order.code)}`}
                        className={buttonClass({ variant: "dark", size: "sm" })}
                      >
                        Make top-up
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {page === "orders" && <Orders orders={live} page={ordersPage} onPage={setOrdersPage} />}
      {page === "pickers" && <Pickers pickers={board.pickers} now={serverNow} />}

      {page === "done" &&
        (board.feed.length === 0 ? (
          <EmptyState title="Nothing finished yet today." />
        ) : (
          <>
            <p className="text-14 text-ink-tertiary">The last 12 things finished on the floor, newest first.</p>
            <ul className="grid gap-x-8 md:grid-cols-2">
              {board.feed.map((f, i) => (
                <li key={`${f.at}-${i}`} className="flex gap-3 border-b border-line-secondary py-2.5">
                  <span className="shrink-0 pt-px font-mono text-12 text-ink-tertiary">{clock(f.at)}</span>
                  <span className="min-w-0 text-14">
                    <span className="font-medium">{f.who}</span> {f.what}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ))}

      {page === "zones" && <Zones zones={board.zones} />}

      {page === "floor" && <Floor board={board} />}
    </BoardShell>
  );
}

function boxesText(o: CorpBoardOrder) {
  const b = o.boxes;
  if (b.total === 0) return "–";
  if (b.handedOver === b.total) return `${b.total} · handed over`;
  if (b.dropped === b.total) return `${b.total} · all in zones`;
  return `${b.total} · ${b.dropped} in zones`;
}

function statusOf(o: CorpBoardOrder): { text: string; tone: StatusTone } {
  if (o.status === "ready") return { text: "Ready", tone: "active" };
  if (o.status === "fulfilled") {
    const n = o.openShorts.length;
    return { text: n ? `Handed over · ${n} short` : "Handed over", tone: "info" };
  }
  return { text: "Packing", tone: "warning" };
}

function Orders({ orders, page, onPage }: { orders: CorpBoardOrder[]; page: number; onPage: (p: number) => void }) {
  if (orders.length === 0) return <EmptyState title="No corporate order yet." />;
  const pages = Math.ceil(orders.length / ORDERS_PAGE);
  const p = Math.min(page, pages - 1);
  const shown = orders.slice(p * ORDERS_PAGE, (p + 1) * ORDERS_PAGE);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-14 text-ink-tertiary">
          Packed of due for each item, and who is on it. Pack first orders first, then oldest.
        </p>
        <div className="flex items-center gap-2">
          <p className="text-12 text-ink-tertiary">
            Orders {p * ORDERS_PAGE + 1}–{p * ORDERS_PAGE + shown.length} of {orders.length}
          </p>
          {pages > 1 && (
            <>
              <Button size="sm" variant="outline" disabled={p === 0} onClick={() => onPage(p - 1)}>
                Previous page
              </Button>
              <Button size="sm" variant="outline" disabled={p >= pages - 1} onClick={() => onPage(p + 1)}>
                Next page
              </Button>
            </>
          )}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-14">
          <thead className="text-12 text-ink-tertiary">
            <tr>
              <th className="px-2.5 py-2 text-left font-medium">Order</th>
              {CORP_ITEMS.map((i) => (
                <th key={i} className="whitespace-nowrap px-2.5 py-2 text-left font-medium">
                  {COLUMN[i]}
                </th>
              ))}
              <th className="px-2.5 py-2 text-left font-medium">Boxes</th>
              <th className="px-2.5 py-2 text-left font-medium">Zones</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((o) => {
              const s = statusOf(o);
              return (
                <tr key={o.id} className="border-t border-line-secondary align-top">
                  <td className="min-w-[200px] px-2.5 py-2">
                    <p className="font-semibold">{o.company}</p>
                    <p className="mb-1 mt-0.5 text-12 text-ink-tertiary">
                      <span className="font-mono">{o.code}</span> · {fmt(o.runners)} runners
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <StatusPill tone={s.tone}>{s.text}</StatusPill>
                      {o.packFirst !== null && <StatusPill tone="info">Pack first {o.packFirst}</StatusPill>}
                    </div>
                  </td>
                  {CORP_ITEMS.map((i) => {
                    const c = o.cells[i];
                    if (!c || c.due === 0) {
                      return (
                        <td key={i} className="min-w-[112px] px-2.5 py-2 text-ink-muted">
                          –
                        </td>
                      );
                    }
                    const full = c.packed >= c.due && !c.stuck;
                    const bar = full ? "#17b26a" : c.stuck ? "#f79009" : "#2e90fa";
                    return (
                      <td key={i} className="min-w-[112px] px-2.5 py-2">
                        <p className={`tabular-nums ${full ? "text-ink-secondary" : "font-semibold"}`}>
                          {fmt(c.packed)} / {fmt(c.due)}
                        </p>
                        <div className="my-1.5 h-1 overflow-hidden rounded-full bg-surface-tertiary">
                          <div
                            className="h-1 rounded-full"
                            style={{ width: `${Math.min(100, Math.round((c.packed / c.due) * 100))}%`, background: bar }}
                          />
                        </div>
                        <p
                          className={`text-12 ${
                            full ? "text-on-tint-green" : c.stuck ? "font-medium text-on-tint-orange" : "text-ink-tertiary"
                          }`}
                        >
                          {full ? "Done" : c.who}
                        </p>
                      </td>
                    );
                  })}
                  <td className="whitespace-nowrap px-2.5 py-2 tabular-nums">{boxesText(o)}</td>
                  <td className="px-2.5 py-2 font-mono text-12">{o.zones.length ? o.zones.join(" ") : "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

const PICKER_TONE: Record<CorpBoardPicker["now"], StatusTone> = {
  packing: "warning",
  ringing: "info",
  expo: "pending",
  free: "active",
  paused: "expired",
};

function Pickers({ pickers, now }: { pickers: CorpBoardPicker[]; now: number }) {
  if (pickers.length === 0) return <EmptyState title="No picker is on yet." />;
  const num = "px-2.5 py-2 text-right tabular-nums";
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-14">
        <thead className="text-12 text-ink-tertiary">
          <tr>
            <th className="px-2.5 py-2 text-left font-medium">Picker</th>
            <th className="px-2.5 py-2 text-left font-medium">Now</th>
            <th className="px-2.5 py-2 text-left font-medium">Step on the packing screen</th>
            <th className="px-2.5 py-2 text-right font-medium">Boxes today</th>
            <th className="px-2.5 py-2 text-right font-medium">Items today</th>
            <th className="px-2.5 py-2 text-right font-medium">Declined</th>
          </tr>
        </thead>
        <tbody>
          {pickers.map((p) => (
            <tr key={p.id} className="border-t border-line-secondary align-top">
              <td className="px-2.5 py-2">
                <p className="font-medium">{p.name}</p>
                <p className="text-12 text-ink-tertiary">{p.items.join(" · ") || "–"}</p>
              </td>
              <td className="px-2.5 py-2">
                <StatusPill tone={PICKER_TONE[p.now]}>
                  {p.nowText}
                  {p.since ? ` · ${elapsed(p.since, now)}` : ""}
                </StatusPill>
                {p.order && <p className="mt-1 text-12 text-ink-tertiary">{p.order}</p>}
              </td>
              <td className="px-2.5 py-2 text-12 text-ink-secondary">{p.step}</td>
              <td className={num}>{fmt(p.boxesToday)}</td>
              <td className={num}>{fmt(p.itemsToday)}</td>
              <td className={num}>{p.declinedToday}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const ZONE_CLASS: Record<CorpBoardZone["state"], string> = {
  free: "bg-surface-tertiary text-ink-tertiary",
  packing: "bg-tint-blue text-on-tint-blue",
  ready: "bg-tint-green text-on-tint-green",
};

function Zones({ zones }: { zones: CorpBoardZone[] }) {
  if (zones.length === 0) return <EmptyState title="No zones set up yet: add them on Inventory → Storage." />;
  return (
    <>
      <p className="text-14 text-ink-tertiary">
        Blue: an order still packing. Green: ready for handover. Grey: free (the next order takes the first free zone).
      </p>
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4 xl:grid-cols-5">
        {zones.map((z) => (
          <div key={z.code} className={`h-[92px] rounded-8 px-3.5 py-3 ${ZONE_CLASS[z.state]}`}>
            <p className="font-mono text-16 font-semibold">{z.code}</p>
            <p className="truncate text-14">{z.state === "free" ? "Free" : `${z.orderCode ?? ""} · ${z.company ?? ""}`}</p>
            {z.state !== "free" && <p className="text-12">{z.boxes === 1 ? "1 box" : `${z.boxes} boxes`}</p>}
          </div>
        ))}
      </div>
    </>
  );
}

function Floor({ board }: { board: Board }) {
  const { kits, inbound, print } = board.floor;
  const sections: { title: string; rows: [string, string][] }[] = [
    {
      title: "Kit making (Retail)",
      rows: [
        ["Kits made", `${fmt(kits.made)} of ${fmt(kits.need)}`],
        // 0064: one row per open build (several Kits volunteers can each have one).
        ...(kits.openBuilds.length
          ? kits.openBuilds.map((b): [string, string] => [`Open ${b.code}`, b.by])
          : ([["Open build", "None"]] as [string, string][])),
        ["Kit boxes put away", fmt(kits.boxesAtKits)],
        ["Last kit box", clock(kits.lastKitBox)],
      ],
    },
    {
      title: "Inbound",
      rows: [
        ["Stock boxes put away", fmt(inbound.putAway)],
        ["Waiting to be put away", fmt(inbound.waiting)],
        ["Retail need met", `${inbound.retailMet} of ${inbound.retailItems} items`],
        ["Last put away", clock(inbound.lastPutAway)],
      ],
    },
    {
      title: "Print station",
      rows: [
        ...(print.stations.length
          ? print.stations.map((s): [string, string] => [s.name, s.online ? "Answering" : `Not answering · last ${clock(s.lastSeenAt)}`])
          : ([["Stations", "None set up"]] as [string, string][])),
        ["Jobs waiting", fmt(print.waiting)],
        ["Printed today", fmt(print.printedToday)],
        ["Last print", clock(print.lastPrint)],
      ],
    },
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {sections.map((s) => (
        <section key={s.title} className="rounded-12 border border-line-secondary p-4">
          <h2 className="mb-2.5 text-16 font-semibold">{s.title}</h2>
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 text-14">
            {s.rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-ink-secondary">{k}</dt>
                <dd className="text-right font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
