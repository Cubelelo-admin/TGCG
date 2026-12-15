"use client";

import { useEffect, useRef, useState } from "react";
import { Button, EmptyState, KpiCard, Modal, StatusPill, buttonClass, type StatusTone } from "@/components/ds";
import type { ExpoKind, FloorBoard as Board, FloorOrder, FloorPicker, FloorTask } from "@/lib/expo";
import type { FloorBattery, FloorExtra } from "@/lib/floor-board";
import { NO_ALERTS, type KitAlert, type KitAlerts } from "@/lib/alerts-shared";
import { closeNotifications } from "@/lib/push-client";
import { ResultBanner, type Banner } from "../ScanInput";
import { CancelModal } from "../desk/DeskStation";
import { deskColour, deskStack } from "@/lib/codes";
import { KIND_LABEL, buzz, chime, elapsed, postExpo, useLatestReply, usePoll, useRinging } from "../expo-client";
import BoardShell, { boardDate, updatedAgo, type BoardTab } from "./BoardShell";
import AlertSettings from "./AlertSettings";

/*
 * The Expo floor board (0053, choice Q), as the mockup draws it: six figures and six pages. Needs attention holds the
 * declined, over-60 s and not answered (0060) alerts (Seen, Release: they ring until Seen) and what the board works out itself (low floor
 * counts with the stock box to take, desks with no free pigeonhole, tasks nobody takes, ready orders not handed
 * over, empty bins): those leave when fixed and have no Seen (choice S). BIB numbers only, never runner names.
 */

/** A task accepted this long with no over-60 s alert (accepted over 2 hours ago, before 0053): still flagged. */
const STUCK_ACCEPTED_S = 5 * 60;
/** A queued task waiting longer than this means no picker can take it. */
const QUEUED_WAIT_S = 90;
/** A ready order not handed over after this long. */
const READY_WAIT_S = 5 * 60;
/** An empty bin waiting longer than this turns red. */
const BIN_URGENT_S = 120;
const ORDERS_PAGE = 8;
/** A volunteer role in words, for the battery alert (0064, choice K). Desk and picker are named by desk / Picker. */
const ROLE_WORD: Record<string, string> = {
  desk: "Desk",
  picker: "Picker",
  handover: "Handover",
  restock: "Restock",
  inbound: "Inbound",
  kits: "Kits",
  print: "Print station",
  tv: "TV screen",
  admin: "Admin",
  staff: "Staff",
};

type PageKey = "attention" | "desks" | "pickers" | "orders" | "stock" | "hour";

/** Something the board works out itself (choice S): no Seen; it leaves when fixed. */
type Issue = {
  key: string;
  red: boolean;
  kind: string;
  title: string;
  detail: string;
  since: string;
  station?: string;
  action?: { kind: "release"; task: FloorTask; orderCode: string } | { kind: "refill"; bin: string };
};

const secondsSince = (iso: string | null, now: number) => (iso ? Math.max(0, (now - Date.parse(iso)) / 1000) : 0);
const taskLabel = (k: string) => KIND_LABEL[k as FloorTask["kind"]] ?? k;
const mmss = (s: number | null) => (s === null ? "–" : `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`);
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

/**
 * readOnly (View on the Floor board, 0058): the board without Seen, Release, Refilled, Cancel or the alert settings.
 * tvLink: the level opens Expo (the TV screen is an Expo read).
 */
export default function FloorBoard({
  eventId,
  readOnly = false,
  tvLink = true,
}: {
  eventId: string;
  readOnly?: boolean;
  tvLink?: boolean;
}) {
  const [board, setBoard] = useState<Board | null>(null);
  const [extra, setExtra] = useState<FloorExtra | null>(null);
  const [kitAlerts, setKitAlerts] = useState<KitAlerts>(NO_ALERTS);
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [connError, setConnError] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);
  const [releasing, setReleasing] = useState<{ task: FloorTask; orderCode: string; picker: string } | null>(null);
  const [cancelling, setCancelling] = useState<FloorOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState<PageKey>("attention");
  const [ordersPage, setOrdersPage] = useState(0);
  const redKeys = useRef<Set<string> | null>(null);
  const latest = useLatestReply();

  async function refresh() {
    const ticket = latest.begin();
    const sent = Date.now();
    const res = await postExpo<{ board?: Board; extra?: FloorExtra; alerts?: KitAlerts; now?: string }>({
      action: "floor-board",
      eventId,
    });
    const received = Date.now();
    // A poll that left before the last Release / Seen and came back after it: its board is old.
    if (latest.isStale(ticket)) return;
    setNow(received);
    if (!res.ok || !res.board) {
      setConnError(true);
      return;
    }
    setConnError(false);
    if (res.now) setOffset(Date.parse(res.now) - (sent + received) / 2);
    setBoard(res.board);
    setExtra(res.extra ?? null);
    setKitAlerts(res.alerts ?? NO_ALERTS);
    setUpdatedAt(received);
  }
  usePoll(refresh, 3000);
  usePoll(async () => setNow(Date.now()), 1000);

  const serverNow = now + offset;
  const pickerName = new Map((board?.pickers ?? []).map((p) => [p.id, p.name]));
  // The expo board's pushed alerts: corporate ones are on the Corporate board.
  const alerts = kitAlerts.alerts.filter((a) => a.orderKind === "expo");
  useRinging(alerts.some((a) => a.ringing));
  const issues = board ? findIssues(board, extra, alerts, serverNow) : [];

  // Chime when something new turns red (not on the first load): a new pushed alert, or a red issue.
  const redSig = board
    ? [...alerts.filter((a) => a.ringing).map((a) => `alert:${a.id}`), ...issues.filter((i) => i.red).map((i) => i.key)].join("\n")
    : null;
  useEffect(() => {
    if (redSig === null) return;
    const reds = new Set(redSig ? redSig.split("\n") : []);
    if (redKeys.current && [...reds].some((k) => !redKeys.current!.has(k))) {
      chime();
      buzz(300);
    }
    redKeys.current = reds;
  }, [redSig]);

  function askRelease(task: FloorTask, orderCode: string) {
    setReleasing({ task, orderCode, picker: (task.pickerId && pickerName.get(task.pickerId)) || "the picker" });
  }

  async function release() {
    if (!releasing) return;
    setBusy(true);
    const res = await postExpo({ action: "release-task", taskId: releasing.task.id });
    setBusy(false);
    setReleasing(null);
    setBanner({
      ok: res.ok,
      text: res.ok
        ? `${KIND_LABEL[releasing.task.kind]} task of ${releasing.orderCode} released: it goes to the next free picker`
        : (res.message ?? "Could not release"),
    });
    await refresh();
  }

  async function refilled(bin: string) {
    setBusy(true);
    const res = await postExpo({ action: "bin-refilled", eventId, bin });
    setBusy(false);
    setBanner({ ok: res.ok, text: res.message ?? (res.ok ? `${bin} refilled` : "Try again") });
    await refresh();
  }

  async function alertAction(a: KitAlert, action: "alert-seen" | "alert-release") {
    setBusy(true);
    const res = await postExpo({ action, eventId, alertId: a.id });
    setBusy(false);
    setBanner({ ok: res.ok, text: res.message ?? (res.ok ? "Done" : "Try again") });
    // Seen and Release close that alert's notification on this device (the boards are admin-only).
    if (res.ok) void closeNotifications("/admin", `alert-${a.id}`);
    await refresh();
  }

  const stations = board?.crates.map((c) => c.station) ?? [];
  const staffed = extra ? extra.desks.filter((d) => d.people.length > 0).length : stations.length;
  const subtitle = `Expo · ${boardDate(serverNow)} · ${staffed} desk${staffed === 1 ? "" : "s"} open · alerts after ${kitAlerts.afterS} s · ${updatedAgo(updatedAt, now)}`;
  const actions = (
    <>
      {!readOnly && (
        <AlertSettings eventId={eventId} afterS={kitAlerts.afterS} onSaved={(text, ok) => (setBanner({ ok, text }), void refresh())} />
      )}
      {tvLink && (
        <a href="/admin/kit/tv" target="_blank" rel="noopener" className={buttonClass({ variant: "dark" })}>
          Open TV screen
        </a>
      )}
    </>
  );

  if (!board) {
    return (
      <BoardShell
        board="expo"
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

  const picking = board.orders.filter((o) => o.status === "picking");
  const ready = board.orders.filter((o) => o.status === "ready");
  const activePickers = board.pickers.filter((p) => p.active || p.task);
  const busyPickers = board.pickers.filter((p) => p.task).length;
  const queued = board.orders.reduce((n, o) => n + o.tasks.filter((t) => t.status === "queued").length, 0);
  const overdueTask = new Map(alerts.filter((a) => a.kind === "overdue" && !a.ended).map((a) => [`${a.orderId}:${a.taskKind}`, a]));
  const attentionCount = alerts.length + issues.length;
  const anyRed = alerts.length > 0 || issues.some((i) => i.red);
  const lowStock = board.stock.filter((b) => b.count < b.threshold);
  const deskTrouble = stations.filter((s) => alerts.some((a) => a.station === s) || issues.some((i) => i.station === s));
  const deskRed = stations.some((s) => alerts.some((a) => a.station === s));
  const slowPickers = board.pickers.filter((p) => p.task && overdueTask.has(`${orderIdOf(board, p.task.orderCode)}:${p.task.kind}`));
  const ordersWaiting = board.orders.filter(
    (o) =>
      o.tasks.some((t) => t.status === "queued" && secondsSince(t.queuedAt, serverNow) >= QUEUED_WAIT_S) ||
      (o.status === "ready" && o.readyAt && secondsSince(o.readyAt, serverNow) >= READY_WAIT_S)
  ).length;

  const tabs: BoardTab[] = [
    { key: "attention", label: "Needs attention", badge: attentionCount, red: anyRed },
    { key: "desks", label: "Desks", badge: deskTrouble.length, red: deskRed },
    { key: "pickers", label: "Who is doing what", badge: slowPickers.length, red: slowPickers.length > 0 },
    { key: "orders", label: "In progress", badge: ordersWaiting },
    { key: "stock", label: "Floor stock", badge: lowStock.length },
    { key: "hour", label: "Last hour" },
  ];

  const hour = extra?.lastHour;
  const figures = (
    <>
      <KpiCard label={`Being picked (${queued} waiting)`} value={picking.length} />
      <KpiCard label="Ready at desks" value={ready.length} tone="green" />
      <KpiCard label={`Handed over (${board.handedOver.lastHour} last hour)`} value={board.handedOver.total} tone="bordered" />
      <KpiCard label="Pickers busy" value={`${busyPickers}/${activePickers.length}`} tone="bordered" />
      <KpiCard
        label="Pass to handover"
        value={
          (hour?.toHandoverMin ?? board.avgMinutes.toHandover) === null
            ? "–"
            : `${hour?.toHandoverMin ?? board.avgMinutes.toHandover} min`
        }
        tone="bordered"
      />
      <KpiCard label="Open alerts" value={attentionCount} tone={anyRed ? "pink" : attentionCount ? "orange" : "bordered"} />
    </>
  );

  return (
    <BoardShell
      board="expo"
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
        <Attention
          alerts={alerts}
          issues={issues}
          now={serverNow}
          busy={busy}
          readOnly={readOnly}
          onSeen={(a) => void alertAction(a, "alert-seen")}
          onAlertRelease={(a) => void alertAction(a, "alert-release")}
          onRelease={askRelease}
          onRefilled={(bin) => void refilled(bin)}
        />
      )}
      {page === "desks" && <Desks board={board} extra={extra} alerts={alerts} issues={issues} now={serverNow} />}
      {page === "pickers" && (
        <Pickers
          board={board}
          extra={extra}
          overdueTask={overdueTask}
          now={serverNow}
          busy={busy}
          readOnly={readOnly}
          onRelease={askRelease}
        />
      )}
      {page === "orders" && (
        <Orders
          orders={board.orders}
          pickerName={pickerName}
          overdueTask={overdueTask}
          now={serverNow}
          page={ordersPage}
          onPage={setOrdersPage}
          readOnly={readOnly}
          onRelease={askRelease}
          onCancel={setCancelling}
        />
      )}
      {page === "stock" && <Stock board={board} extra={extra} />}
      {page === "hour" && <LastHour hour={hour ?? null} />}

      <Modal
        open={releasing !== null}
        title={releasing ? `Release the ${KIND_LABEL[releasing.task.kind]} task of ${releasing.orderCode}?` : ""}
        subtitle={releasing ? `Takes it from ${releasing.picker} and offers it to the next free picker.` : undefined}
        icon="undo"
        onClose={() => setReleasing(null)}
        footer={
          <div className="flex justify-end gap-2">
            <Button onClick={() => setReleasing(null)} disabled={busy}>
              Keep with picker
            </Button>
            <Button variant="dark" onClick={release} disabled={busy}>
              {busy ? "Releasing…" : "Release task"}
            </Button>
          </div>
        }
      >
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-14 text-ink-secondary">
          <li>{releasing?.picker ?? "The picker"} is paused: they tap Start on their phone to get tasks again.</li>
          <li>Anything they already took for this task goes back to its bin. Items already in the pigeonhole stay.</li>
        </ul>
      </Modal>

      <CancelModal
        order={cancelling}
        onClose={() => setCancelling(null)}
        onDone={(text, ok) => {
          setCancelling(null);
          setBanner({ ok, text });
          void refresh();
        }}
      />
    </BoardShell>
  );
}

function orderIdOf(board: Board, code: string) {
  return board.orders.find((o) => o.code === code)?.id ?? null;
}

function findIssues(board: Board, extra: FloorExtra | null, alerts: KitAlert[], now: number): Issue[] {
  const out: Issue[] = [];
  const name = new Map(board.pickers.map((p) => [p.id, p.name]));
  const free = board.pickers.filter((p) => p.active && !p.task);
  const anyActive = board.pickers.some((p) => p.active || p.task);
  const alerted = new Set(alerts.filter((a) => a.kind === "overdue" && !a.ended).map((a) => `${a.orderId}:${a.taskKind}`));

  for (const o of board.orders) {
    for (const t of o.tasks) {
      // Special tasks (0038) belong to super users, not pickers: no release, their own wording.
      if (t.kind === "special") {
        if ((t.status === "queued" || t.status === "accepted") && secondsSince(t.queuedAt, now) >= QUEUED_WAIT_S) {
          out.push({
            key: `special:${t.id}`,
            red: false,
            kind: "Special",
            title: `${o.code} · special task ${t.status === "accepted" ? `with ${t.takenBy ?? "a super user"}` : "not taken"}`,
            detail: `Desk ${o.station}, pigeonhole ${o.crate ?? "–"}. Kit → Special tasks. Waiting`,
            since: t.queuedAt,
            station: o.station,
          });
        }
        continue;
      }
      if (t.status === "accepted" && !alerted.has(`${o.id}:${t.kind}`) && secondsSince(t.acceptedAt, now) >= STUCK_ACCEPTED_S) {
        out.push({
          key: `stuck:${t.id}`,
          red: true,
          kind: "Stuck",
          title: `${o.code} · ${KIND_LABEL[t.kind]} task with ${(t.pickerId && name.get(t.pickerId)) || "a picker"}, not done`,
          detail: `Desk ${o.station}, pigeonhole ${o.crate ?? "–"}. Accepted`,
          since: t.acceptedAt!,
          station: o.station,
          action: { kind: "release", task: t, orderCode: o.code },
        });
      }
      if (t.status === "queued" && secondsSince(t.queuedAt, now) >= QUEUED_WAIT_S) {
        const why = !anyActive
          ? "No picker is active"
          : free.length === 0
            ? "Every active picker is busy"
            : "Free pickers declined it";
        out.push({
          key: `queued:${t.id}`,
          red: false,
          kind: "Waiting",
          title: `${o.code} · ${KIND_LABEL[t.kind]} task waiting for a picker`,
          detail: `${why}. Waiting`,
          since: t.queuedAt,
          station: o.station,
        });
      }
    }
    if (o.status === "ready" && o.readyAt && secondsSince(o.readyAt, now) >= READY_WAIT_S) {
      out.push({
        key: `ready:${o.id}`,
        red: false,
        kind: "Not collected",
        title: `${o.code} ready in pigeonhole ${o.crate ?? "–"}, not handed over`,
        detail: `Desk ${o.station}: is the runner still there? Ready`,
        since: o.readyAt,
        station: o.station,
      });
    }
  }

  const stockByCode = new Map(board.stock.map((b) => [b.code, b]));
  for (const a of board.alerts) {
    const box = stockByCode.get(a.bin);
    if (box) {
      // A floor count (0037, 0049): restock refills it from a stock box (0051); the board names the box to take.
      const from = extra?.refillFrom[box.code];
      out.push({
        key: `bin:${a.id}`,
        red: box.count === 0 || secondsSince(a.raisedAt, now) >= BIN_URGENT_S,
        kind: "Low stock",
        title: a.system ? `${a.bin} low: ${box.count} left` : `${a.bin} flagged empty by ${a.raisedBy} (count says ${box.count})`,
        detail: from
          ? `Restock is told: ${from.code}${from.location ? ` (${from.location})` : ""}. Waiting`
          : box.kind === "superhero"
            ? `Below ${box.threshold}: no stock box with SUPERHERO BIBs found. Waiting`
            : `Below ${box.threshold}: no stock box found to refill from. Waiting`,
        since: a.raisedAt,
        station: box.station ?? undefined,
      });
      continue;
    }
    out.push({
      key: `bin:${a.id}`,
      red: secondsSince(a.raisedAt, now) >= BIN_URGENT_S,
      kind: "Empty bin",
      title: `Bin ${a.bin} is empty${a.reports > 1 ? ` (flagged ${a.reports}×)` : ""}`,
      detail: `Flagged by ${a.raisedBy}${a.orderCode ? ` on ${a.orderCode}` : ""}. Waiting`,
      since: a.raisedAt,
      action: { kind: "refill", bin: a.bin },
    });
  }

  for (const c of board.crates) {
    const oldest = board.orders.find((o) => o.station === c.station);
    const since = oldest?.createdAt ?? new Date(now).toISOString();
    if (c.total > 0 && c.free === 0) {
      out.push({
        key: `crates:${c.station}`,
        red: false,
        kind: "Pigeonholes",
        title: `Desk ${c.station} has no free pigeonhole`,
        detail: "New orders there are refused until one is handed over. Oldest order",
        since,
        station: c.station,
      });
    }
  }

  // Battery (0056): a phone under 20% and not charging; under 10% a picker gets no new task until it charges.
  for (const b of extra?.batteries ?? []) {
    if (!b.low) continue;
    const where = b.desk ? `Desk ${b.desk}` : b.pickerId ? "Picker" : (ROLE_WORD[b.role ?? ""] ?? "Volunteer");
    out.push({
      key: `battery:${b.who}`,
      red: b.blocked,
      kind: "Battery",
      title: `${b.who} battery ${b.level}%`,
      detail: `${where}. ${b.blocked ? "No new tasks until it charges" : "Charge it soon"}. Reported`,
      since: b.reportedAt,
      station: b.desk ?? undefined,
    });
  }

  // Red first, then whatever has waited longest.
  return out.sort((a, b) => Number(b.red) - Number(a.red) || Date.parse(a.since) - Date.parse(b.since));
}

/* ------------------------------------------------------------------------------------------- Needs attention */

function Attention({
  alerts,
  issues,
  now,
  busy,
  readOnly,
  onSeen,
  onAlertRelease,
  onRelease,
  onRefilled,
}: {
  alerts: KitAlert[];
  issues: Issue[];
  now: number;
  busy: boolean;
  readOnly: boolean;
  onSeen: (a: KitAlert) => void;
  onAlertRelease: (a: KitAlert) => void;
  onRelease: (task: FloorTask, orderCode: string) => void;
  onRefilled: (bin: string) => void;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  if (alerts.length === 0 && issues.length === 0) {
    return <EmptyState title="Nothing to act on. Tasks, pigeonholes and stock are all moving." />;
  }
  const red = issues.filter((i) => i.red);
  const amber = issues.filter((i) => !i.red);
  const row = "flex flex-wrap items-center gap-3 rounded-8 px-4 py-3";
  return (
    <>
      <p className="text-14 text-ink-tertiary">
        Things to act on now, red first. Each one leaves this list when it is dealt with or marked Seen.
      </p>
      <ul className="flex flex-col gap-2">
        {alerts.map((a) => {
          const who = a.picker ?? "a picker";
          const overdue = a.kind === "overdue";
          // 0060: an offer ringing alert_after_s with no answer.
          const unanswered = a.kind === "unanswered";
          const canRelease = (overdue || unanswered) && !a.ended && !readOnly;
          return (
            <li key={a.id} className="rounded-8 bg-tint-red">
              <div className={row}>
                <StatusPill tone="expired">{overdue ? `Over ${alertSeconds(a)} s` : unanswered ? "Not answered" : "Declined"}</StatusPill>
                <div className="min-w-0 flex-1">
                  <p className="text-14 font-semibold text-ink">
                    {a.orderCode} · {taskLabel(a.taskKind)} task{" "}
                    {overdue
                      ? `with ${who}, not done`
                      : unanswered
                        ? `offered to ${who}, not answered`
                        : `${a.givenBack ? "given back" : "declined"} by ${who}`}
                  </p>
                  <p className="text-12 text-ink-secondary">
                    Desk {a.station}
                    {a.hole ? `, pigeonhole ${a.hole}` : ""}.{" "}
                    {overdue ? "Accepted" : unanswered ? "Offered" : a.ended ? "Taken again" : "Back in the queue"} ·{" "}
                    <span className="font-mono font-semibold tabular-nums text-ink">
                      {elapsed((overdue || unanswered ? a.startedAt : null) ?? a.raisedAt, now)}
                    </span>
                  </p>
                </div>
                <span className="text-12 text-ink-tertiary">{a.seenAt ? `Seen by ${a.seenLabel ?? "someone"}` : "Not seen"}</span>
                {!a.seenAt && !readOnly && (
                  <Button size="sm" onClick={() => onSeen(a)} disabled={busy}>
                    Seen
                  </Button>
                )}
                {canRelease && confirming !== a.id && (
                  <Button size="sm" variant="dark" onClick={() => setConfirming(a.id)} disabled={busy}>
                    Release
                  </Button>
                )}
              </div>
              {canRelease && confirming === a.id && (
                <div className="flex flex-wrap items-center gap-2 border-t border-[#FDA29B] px-4 py-3">
                  <p className="min-w-0 flex-1 text-14 text-ink">
                    Release the {taskLabel(a.taskKind)} task of {a.orderCode}? {a.picker ?? "The picker"} is paused and the
                    next picker gets it.
                  </p>
                  <Button
                    size="sm"
                    variant="dark"
                    disabled={busy}
                    onClick={() => {
                      setConfirming(null);
                      onAlertRelease(a);
                    }}
                  >
                    Yes, release
                  </Button>
                  <Button size="sm" onClick={() => setConfirming(null)} disabled={busy}>
                    Keep waiting
                  </Button>
                </div>
              )}
            </li>
          );
        })}
        {[...red, ...amber].map((i) => (
          <li key={i.key} className={`${row} ${i.red ? "bg-tint-red" : "bg-tint-orange"}`}>
            <StatusPill tone={i.red ? "expired" : "warning"}>{i.kind}</StatusPill>
            <div className="min-w-0 flex-1">
              <p className="text-14 font-semibold text-ink">{i.title}</p>
              <p className="text-12 text-ink-secondary">
                {i.detail} · <span className="font-mono font-semibold tabular-nums text-ink">{elapsed(i.since, now)}</span>
              </p>
            </div>
            {i.action && !readOnly && (
              <Button
                size="sm"
                variant={i.red ? "dark" : "outline"}
                disabled={busy}
                onClick={() => {
                  const a = i.action!;
                  if (a.kind === "release") onRelease(a.task, a.orderCode);
                  else onRefilled(a.bin);
                }}
              >
                {i.action.kind === "release" ? "Release" : "Refilled"}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/* ------------------------------------------------------------------------------------------- Desks */

function Desks({
  board,
  extra,
  alerts,
  issues,
  now,
}: {
  board: Board;
  extra: FloorExtra | null;
  alerts: KitAlert[];
  issues: Issue[];
  now: number;
}) {
  if (board.crates.length === 0) return <EmptyState title="No desks set up: Inventory → Desks." />;
  const stock = new Map(board.stock.map((b) => [b.code, b]));
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-4">
      {board.crates.map((c) => {
        const d = extra?.desks.find((x) => x.station === c.station);
        const mine = board.orders.filter((o) => o.station === c.station);
        const picking = mine.filter((o) => o.status === "picking").length;
        const readyOrders = mine.filter((o) => o.status === "ready");
        const oldestReady = readyOrders
          .filter((o) => o.readyAt)
          .sort((a, b) => Date.parse(a.readyAt!) - Date.parse(b.readyAt!))[0];
        const bag = stock.get(deskStack(c.station));
        const kid = stock.get(`KID-${c.station.toUpperCase()}`);
        const deskAlerts = alerts.filter((a) => a.station === c.station);
        const overdue = deskAlerts.filter((a) => a.kind === "overdue");
        const declined = deskAlerts.filter((a) => a.kind === "declined");
        const unanswered = deskAlerts.filter((a) => a.kind === "unanswered");
        const deskIssues = issues.filter((i) => i.station === c.station);
        const bagLow = !!bag && bag.count < bag.threshold;
        const noFree = c.total > 0 && c.free === 0;

        let tone: StatusTone = "active";
        let pill = "All clear";
        let note = picking + readyOrders.length === 0 ? "Nothing waiting" : "All moving";
        let noteCls = "bg-tint-green text-on-tint-green";
        if (overdue.length || declined.length || unanswered.length) {
          tone = "expired";
          pill = [
            overdue.length > 0 && `${overdue.length} over ${alertSeconds(overdue[0])} s`,
            unanswered.length > 0 && `${unanswered.length} not answered`,
            declined.length > 0 && `${declined.length} declined`,
          ]
            .filter(Boolean)
            .join(" · ");
          const a = overdue[0] ?? unanswered[0] ?? declined[0];
          note =
            a.kind === "overdue"
              ? `${taskLabel(a.taskKind)} task of ${a.orderCode} with ${a.picker ?? "a picker"} for ${a.startedAt ? elapsed(a.startedAt, now) : "–"}`
              : a.kind === "unanswered"
                ? `${taskLabel(a.taskKind)} task of ${a.orderCode} offered to ${a.picker ?? "a picker"} for ${a.startedAt ? elapsed(a.startedAt, now) : "–"}`
                : `${taskLabel(a.taskKind)} task of ${a.orderCode} ${a.givenBack ? "given back" : "declined"}: ${a.ended ? "taken again" : "back in the queue"}`;
          noteCls = "bg-tint-red text-on-tint-red";
        } else if (bagLow || noFree || deskIssues.length) {
          tone = "warning";
          pill = bagLow ? "Low kit stack" : noFree ? "No free pigeonhole" : deskIssues[0].kind;
          note = [bagLow && "Kit stack low", noFree && "no pigeonhole free", !bagLow && !noFree && deskIssues[0].title]
            .filter(Boolean)
            .join(" and ");
          note = note.charAt(0).toUpperCase() + note.slice(1);
          noteCls = "bg-tint-orange text-on-tint-orange";
        }

        return (
          <section key={c.station} className="flex flex-col gap-3 rounded-12 border border-line-secondary p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-20 font-semibold text-ink">
                  <span aria-hidden className={`size-3 shrink-0 rounded-full ${deskColour(c.station).dot}`} />
                  Desk {c.station}
                  {deskColour(c.station).name && (
                    <span className="text-14 font-medium text-ink-tertiary">{deskColour(c.station).name}</span>
                  )}
                </p>
                <p className="truncate text-12 text-ink-tertiary">{d?.people.length ? d.people.join(" · ") : "No one assigned"}</p>
              </div>
              <StatusPill tone={tone}>{pill}</StatusPill>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Figure label="Picking" value={picking} cls="bg-tint-blue" labelCls="text-on-tint-blue" />
              <Figure label="Ready" value={readyOrders.length} cls="bg-tint-green" labelCls="text-on-tint-green" />
              <Figure label="Handed over" value={d?.handedToday ?? "–"} cls="bg-surface-tertiary" labelCls="text-ink-secondary" />
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-14">
              <dt className="text-ink-tertiary">Pass to handover</dt>
              <dd className="text-right">{d?.avgToHandoverMin == null ? "–" : `${d.avgToHandoverMin} min`}</dd>
              <dt className="text-ink-tertiary">Ready the longest</dt>
              <dd className="text-right tabular-nums">
                {oldestReady ? `${oldestReady.crate ?? "–"} · ${elapsed(oldestReady.readyAt!, now)}` : "–"}
              </dd>
              <dt className="text-ink-tertiary">Pigeonholes free</dt>
              <dd className={`text-right tabular-nums ${noFree ? "font-semibold text-on-tint-orange" : ""}`}>
                {c.free}/{c.total}
              </dd>
              <dt className="text-ink-tertiary">Kit stack</dt>
              <dd className={`text-right ${bagLow ? "font-semibold text-on-tint-orange" : ""}`}>
                {bag ? `${bag.code} ${bag.count}${bagLow ? " (low)" : ""}` : "–"}
              </dd>
              <dt className="text-ink-tertiary">SUPERHERO stack</dt>
              <dd className="text-right">{kid ? `${kid.code} ${kid.count}` : "–"}</dd>
              <dt className="text-ink-tertiary">Sent to support desk</dt>
              <dd className="text-right">{d ? `${d.supportToday} today` : "–"}</dd>
            </dl>
            <p className={`rounded-8 px-2.5 py-2 text-12 ${noteCls}`}>{note}</p>
          </section>
        );
      })}
    </div>
  );
}

function alertSeconds(a: KitAlert) {
  return Number(a.title.match(/Over (\d+) s/)?.[1] ?? 60);
}

function Figure({ label, value, cls, labelCls }: { label: string; value: number | string; cls: string; labelCls: string }) {
  return (
    <div className={`rounded-8 px-2.5 py-2 ${cls}`}>
      <p className={`text-12 ${labelCls}`}>{label}</p>
      <p className="text-28 font-semibold text-ink">{value}</p>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------- Who is doing what */

const SPECIALTY_ORDER: ExpoKind[] = ["bib", "tshirt", "pack", "bag", "bottle", "napkin", "clip"];

function Pickers({
  board,
  extra,
  overdueTask,
  now,
  busy,
  readOnly,
  onRelease,
}: {
  board: Board;
  extra: FloorExtra | null;
  overdueTask: Map<string, KitAlert>;
  now: number;
  busy: boolean;
  readOnly: boolean;
  onRelease: (task: FloorTask, orderCode: string) => void;
}) {
  if (board.pickers.length === 0) return <EmptyState title="No picker has signed in yet." />;
  const stats = new Map((extra?.pickers ?? []).map((p) => [p.id, p]));
  const battery = new Map((extra?.batteries ?? []).filter((b) => b.pickerId).map((b) => [b.pickerId!, b]));
  const orderByCode = new Map(board.orders.map((o) => [o.code, o]));
  return (
    <div className="-mx-5 overflow-x-auto">
      <table className="w-full min-w-[760px] text-left text-14">
        <thead className="text-12 text-ink-tertiary">
          <tr>
            <th className="px-5 py-2 font-medium">Picker</th>
            <th className="px-2 py-2 font-medium">Now</th>
            <th className="px-2 py-2 font-medium">Order</th>
            <th className="px-2 py-2 text-right font-medium">Done today</th>
            <th className="px-2 py-2 text-right font-medium">Avg. pick</th>
            <th className="px-2 py-2 text-right font-medium">Declined</th>
            <th className="px-2 py-2 font-medium">Battery</th>
            <th className="px-5 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-line-secondary">
          {board.pickers.map((p) => {
            const s = stats.get(p.id);
            const order = p.task ? orderByCode.get(p.task.orderCode) : undefined;
            const now_ = pickerNow(p, order, overdueTask, now);
            return (
              <tr key={p.id} className="align-top">
                <td className="px-5 py-2.5">
                  <p className="font-medium text-ink">{p.name}</p>
                  <p className="text-12 text-ink-tertiary">
                    {SPECIALTY_ORDER.filter((k) => p.specialties.includes(k))
                      .map((k) => KIND_LABEL[k])
                      .join(" · ") || "No items"}
                  </p>
                </td>
                <td className="px-2 py-2.5">
                  <StatusPill tone={now_.tone}>{now_.text}</StatusPill>
                </td>
                <td className="px-2 py-2.5 text-ink-secondary">
                  {p.task ? `${p.task.orderCode}${order ? ` · Desk ${order.station}` : p.task.corporate ? " · corporate" : ""}` : "–"}
                </td>
                <td className="px-2 py-2.5 text-right tabular-nums">{s?.doneToday ?? "–"}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{s ? mmss(s.avgPickS) : "–"}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{s?.declinedToday ?? "–"}</td>
                <BatteryCell b={battery.get(p.id)} now={now} />
                <td className="px-5 py-2.5 text-right">
                  {p.task && !readOnly && (
                    <Button size="sm" onClick={() => onRelease(p.task!, p.task!.orderCode)} disabled={busy}>
                      Release
                    </Button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The picker's phone battery (0056): "62%", "8% · no tasks", "40% · charging", "iPhone" (it can't read its level). */
function BatteryCell({ b, now }: { b: FloorBattery | undefined; now: number }) {
  if (!b) return <td className="px-2 py-2.5 text-ink-tertiary">–</td>;
  const stale = now - Date.parse(b.reportedAt) > 10 * 60_000;
  const text =
    b.level === null
      ? b.device === "iphone"
        ? "iPhone"
        : "Unknown"
      : `${b.level}%${b.charging ? " · charging" : b.blocked ? " · no tasks" : ""}`;
  return (
    <td
      className={`px-2 py-2.5 tabular-nums ${
        b.blocked ? "font-semibold text-on-tint-red" : b.low ? "text-on-tint-red" : stale ? "text-ink-tertiary" : "text-ink-secondary"
      }`}
      title={`Reported ${elapsed(b.reportedAt, now)} ago`}
    >
      {text}
    </td>
  );
}

function pickerNow(
  p: FloorPicker,
  order: FloorOrder | undefined,
  overdueTask: Map<string, KitAlert>,
  now: number
): { tone: StatusTone; text: string } {
  const t = p.task;
  if (t) {
    const label = KIND_LABEL[t.kind];
    if (t.status === "offered") return { tone: "info", text: `Ringing · ${label} · ${elapsed(t.offeredAt!, now)}` };
    const slow = order ? overdueTask.get(`${order.id}:${t.kind}`) : undefined;
    if (slow) return { tone: "expired", text: `Over ${alertSeconds(slow)} s · ${label} · ${elapsed(t.acceptedAt!, now)}` };
    return { tone: "warning", text: `Picking ${label} · ${elapsed(t.acceptedAt!, now)}` };
  }
  if (p.active) return { tone: "active", text: `Free · ${elapsed(p.freeSince, now)}` };
  return { tone: "pending", text: "Paused" };
}

/* ------------------------------------------------------------------------------------------- In progress */

const TASK_TONE: Record<FloorTask["status"], StatusTone> = {
  queued: "pending",
  offered: "info",
  accepted: "warning",
  done: "active",
  cancelled: "expired",
};

function taskText(t: FloorTask, pickerName: Map<string, string>, now: number) {
  const who = t.pickerId ? pickerName.get(t.pickerId) : null;
  if (t.kind === "special") return t.status === "accepted" ? `with ${t.takenBy ?? "a super user"}` : t.status === "queued" ? "not taken" : "done";
  if (t.status === "queued") return "waiting";
  if (t.status === "offered") return `ringing on ${who ?? "a picker"}`;
  if (t.status === "accepted") return `${who ?? "picking"} · ${elapsed(t.acceptedAt!, now)}`;
  return "in pigeonhole";
}

function Orders({
  orders,
  pickerName,
  overdueTask,
  now,
  page,
  onPage,
  readOnly,
  onRelease,
  onCancel,
}: {
  orders: FloorOrder[];
  pickerName: Map<string, string>;
  overdueTask: Map<string, KitAlert>;
  now: number;
  page: number;
  onPage: (p: number) => void;
  readOnly: boolean;
  onRelease: (task: FloorTask, orderCode: string) => void;
  onCancel: (o: FloorOrder) => void;
}) {
  if (orders.length === 0) return <EmptyState title="No open orders." />;
  const pages = Math.max(1, Math.ceil(orders.length / ORDERS_PAGE));
  const p = Math.min(page, pages - 1);
  const shown = orders.slice(p * ORDERS_PAGE, p * ORDERS_PAGE + ORDERS_PAGE);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-14 text-ink-tertiary">Oldest first. BIB numbers only.</p>
        <div className="flex items-center gap-2 text-12 text-ink-tertiary">
          Orders {p * ORDERS_PAGE + 1}–{p * ORDERS_PAGE + shown.length} of {orders.length}
          <Button size="sm" onClick={() => onPage(p - 1)} disabled={p === 0}>
            Previous
          </Button>
          <Button size="sm" onClick={() => onPage(p + 1)} disabled={p >= pages - 1}>
            Next page
          </Button>
        </div>
      </div>
      <div className="-mx-5 overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-14">
          <thead className="text-12 text-ink-tertiary">
            <tr>
              <th className="px-5 py-2 font-medium">Order</th>
              <th className="px-2 py-2 font-medium">Desk · pigeonhole</th>
              <th className="px-2 py-2 font-medium">BIBs</th>
              <th className="px-2 py-2 font-medium">Tasks</th>
              <th className="px-2 py-2 text-right font-medium">Age</th>
              <th className="px-5 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line-secondary">
            {shown.map((o) => {
              const live = o.tasks.filter((t) => t.status !== "cancelled");
              return (
                <tr key={o.id} className="align-top">
                  <td className="px-5 py-2.5 font-mono font-semibold text-ink">{o.code}</td>
                  <td className="px-2 py-2.5">
                    Desk {o.station} · {o.crate ?? "–"}
                  </td>
                  <td className="px-2 py-2.5 font-mono">{o.bibs.length ? o.bibs.join(" ") : "–"}</td>
                  <td className="px-2 py-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      {o.status === "ready" ? (
                        <StatusPill tone="active">Ready</StatusPill>
                      ) : (
                        live.map((t) => {
                          const slow = t.status === "accepted" && overdueTask.has(`${o.id}:${t.kind}`);
                          const pill = (
                            <StatusPill tone={slow ? "expired" : TASK_TONE[t.status]}>
                              {KIND_LABEL[t.kind]}: {taskText(t, pickerName, now)}
                            </StatusPill>
                          );
                          return !readOnly && (t.status === "offered" || t.status === "accepted") && t.kind !== "special" ? (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => onRelease(t, o.code)}
                              title="Release this task"
                              className="rounded-4 focus-visible:outline-2"
                            >
                              {pill}
                            </button>
                          ) : (
                            <span key={t.id}>{pill}</span>
                          );
                        })
                      )}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono tabular-nums text-ink-secondary">{elapsed(o.createdAt, now)}</td>
                  <td className="px-5 py-2.5 text-right">
                    {!readOnly && (
                      <Button size="sm" variant="red" onClick={() => onCancel(o)}>
                        Cancel
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------------------------------- Floor stock */

function Stock({ board, extra }: { board: Board; extra: FloorExtra | null }) {
  const shirts = board.stock.filter((b) => b.kind === "tshirt");
  const stations = board.crates.map((c) => c.station);
  const byCode = new Map(board.stock.map((b) => [b.code, b]));
  const plain = "bg-surface-tertiary text-ink";
  const low = "bg-tint-orange text-on-tint-orange";
  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section>
        <h2 className="mb-1 text-16 font-semibold text-ink">T-shirts on the floor</h2>
        <p className="mb-2.5 text-12 text-ink-tertiary">
          {shirts.length
            ? `Low below ${shirts[0].threshold}: restock is told, with the stock box to take from.`
            : "No T-shirt counts set up: Inventory → Desks."}
        </p>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {shirts.map((b) => {
            const isLow = b.count < b.threshold;
            const from = extra?.refillFrom[b.code];
            return (
              <div key={b.code} className={`rounded-8 px-3 py-2.5 ${isLow ? low : plain}`}>
                <p className="text-14">{b.code}</p>
                <p className="text-28 font-semibold">{b.count}</p>
                <p className="text-12">{isLow ? (from ? `Take ${from.code}` : "No stock box found") : " "}</p>
              </div>
            );
          })}
        </div>
        {/* Bags and SUPERHERO BIBs as two rows of tiles, one per desk, each low on its own threshold. */}
        {(
          [
            { prefix: "BAG", title: "Kit bags at desks", missing: "No kit stack" },
            { prefix: "KID", title: "SUPERHERO BIBs at desks", missing: "No SUPERHERO stack" },
          ] as const
        ).map(({ prefix, title, missing }) => {
          const boxes = stations.map((s) => ({ station: s, box: byCode.get(`${prefix}-${s.toUpperCase()}`) }));
          // An event without child runners has no KID stacks: leave that row out.
          if (prefix === "KID" && boxes.every((b) => !b.box)) return null;
          return (
            <div key={prefix}>
              <h2 className="mb-1 mt-4 text-16 font-semibold text-ink">{title}</h2>
              {boxes.find((b) => b.box) && (
                <p className="mb-2.5 text-12 text-ink-tertiary">Low below {boxes.find((b) => b.box)!.box!.threshold}.</p>
              )}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {boxes.map(({ station, box }) => {
                  const isLow = !!box && box.count < box.threshold;
                  return (
                    <div key={station} className={`rounded-8 px-3 py-2.5 ${isLow ? low : plain}`}>
                      <p className="text-14">
                        {box?.code ?? `${prefix}-${station.toUpperCase()}`} · Desk {station}
                      </p>
                      <p className="text-28 font-semibold">{box ? box.count : "–"}</p>
                      <p className="text-12">{box ? (isLow ? "Low" : " ") : missing}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </section>
      <section>
        <h2 className="mb-2.5 text-16 font-semibold text-ink">Recently refilled</h2>
        {!extra || extra.refills.length === 0 ? (
          <p className="text-14 text-ink-tertiary">No refills today yet.</p>
        ) : (
          <ul>
            {extra.refills.map((r, i) => (
              <li key={i} className="flex gap-3 border-b border-line-secondary py-2">
                <span className="flex-none pt-px font-mono text-12 text-ink-tertiary">{clock(r.at)}</span>
                <span className={`text-14 ${r.undone ? "text-ink-tertiary line-through" : ""}`}>
                  {r.floor} +{r.qty} from {r.box}
                  {r.undone ? " (undone)" : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------- Last hour */

function LastHour({ hour }: { hour: FloorExtra["lastHour"] | null }) {
  if (!hour) return <p className="text-14 text-ink-muted">Loading…</p>;
  const min = (x: number | null) => (x === null ? "–" : `${x} min`);
  const tiles: { k: string; v: string; sub: string }[] = [
    { k: "Handed over", v: String(hour.handed), sub: `${hour.handedToday} today` },
    { k: "Pass to handover", v: min(hour.toHandoverMin), sub: `${min(hour.toReadyMin)} to ready` },
    { k: "Offer to accept", v: hour.offerToAcceptS === null ? "–" : `${hour.offerToAcceptS} s`, sub: "average" },
    { k: "Accepted first time", v: hour.acceptedFirstPct === null ? "–" : `${hour.acceptedFirstPct}%`, sub: "of tasks accepted" },
    { k: "Declined", v: String(hour.declined), sub: `${hour.givenBack} given back after accepting` },
    { k: "Over 60 s after accepting", v: String(hour.overdue), sub: `${hour.overdueReleased} released` },
    { k: "Sent to support desk", v: String(hour.support), sub: `${hour.supportBack} back through a desk` },
    { k: "Refills", v: String(hour.refills), sub: `${hour.refillsUndone} undone` },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <div key={t.k} className="rounded-12 bg-surface-tertiary p-4">
          <p className="text-14 text-ink-secondary">{t.k}</p>
          <p className="mt-1 text-28 font-semibold text-ink">{t.v}</p>
          <p className="mt-0.5 text-12 text-ink-tertiary">{t.sub}</p>
        </div>
      ))}
    </div>
  );
}
