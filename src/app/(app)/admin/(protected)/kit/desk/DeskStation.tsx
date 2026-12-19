"use client";

import { Fragment, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Banner, Button, Card, Checkbox, EmptyState, Icon, Modal, SegmentedControl, StatusPill, TextField } from "@/components/ds";
import type { DeskBoard, DeskLookup, DeskOrder, DeskRunner } from "@/lib/expo";
import { kitText } from "@/lib/support-shared";
import ScanInput, { ResultBanner, alertFrom, type Alert } from "../ScanInput";
import { KIND_LABEL, buzz, chime, elapsed, postExpo, scanRefused, useLatestReply, usePoll, useRinging, type ScanVerdict } from "../expo-client";
import AlertCards from "../AlertCards";
import NowCard, { NOW_BUTTON } from "../NowCard";
import type { KitAlert, KitAlerts } from "@/lib/alerts-shared";
import { closeNotifications } from "@/lib/push-client";
import { pretendFor } from "../../../../v/practice/practice-codes";
import { DESK_KIT, codeKind, normCode } from "@/lib/codes";
import DeskTag from "../DeskTag";
import {
  EMPTY_VISIT, MAX_RUNNERS, addBooking, addScan, afterCreate, bookingGroups, bookingsTicked, createLabel, groupWord, held,
  leftToOrder, pocTicked, removeSection, sectionTitle, selectAll, toggle, withCode, type Visit,
} from "./visit";

const STATION_KEY = "tgcg.desk.station";
/**
 * Pigeonhole label (A-1, 0063) or order code (O-0012): the handover path. Anything else is a runner pass / BIB or a
 * booking code (TGCG-G-0001: the whole booking, nobody ticked).
 * Registration and booking codes (TGCG-0001, TGCG-G-0001) and numeric BIBs never match.
 */
const isHandoverCode = (v: string) => codeKind(v) === "pigeonhole" || /^O-\d+$/i.test(v.trim());
/** The kit QR (DESK-KIT, 0079), an old desk kit stack (A-0) or a carton (CT-000123): never the first scan. */
const isStockCode = (v: string) => normCode(v) === DESK_KIT || codeKind(v) === "desk_stack" || /^CT-\d+$/i.test(v.trim());

/**
 * The desk is full: kit_create_order says "No free pigeonhole at A: wait for one to be handed over" (0055; before it
 * "No free large pigeonhole" for a group, and "crate" before 0037). The desk recognises any of them and words it
 * itself (spec §4.4). One pigeonhole size since 0055.
 */
function noFreePigeonhole(message: string): Alert | null {
  const m = /^No free (?:large )?(?:crate|pigeonhole) at ([^\s:]+)/.exec(message);
  return m ? { tone: "warn", title: `No free pigeonhole at ${m[1]}`, text: "Wait for one to be handed over." } : null;
}

// Station choice in localStorage, read through useSyncExternalStore (null on the server).
const STATION_EVENT = "tgcg-desk-station";
function subscribeStation(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(STATION_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(STATION_EVENT, onChange);
  };
}
const readStation = () => window.localStorage.getItem(STATION_KEY);

export default function DeskStation({
  eventId,
  stations: initialStations,
  canCancel,
  assignedDesk,
  onDeskChange,
  onAttention,
}: {
  eventId: string;
  stations: string[];
  canCancel: boolean;
  /**
   * Desk volunteers (0033): the desk the admin assigned, null = none yet. The server decides it;
   * this screen only shows it. Left out for admins, who choose the desk here.
   */
  assignedDesk?: string | null;
  /** Called when the admin moves this desk volunteer, or takes them off their desk. */
  onDeskChange?: (desk: string | null) => void;
  /** Practice run (v/practice): true while this desk has an alert or an order Ready, so the run says a real task waits. */
  onAttention?: (waiting: boolean) => void;
}) {
  const fixed = assignedDesk !== undefined;
  const [assigned, setAssigned] = useState<string | null>(assignedDesk ?? null);
  // What the last poll said, to spot the admin's changes. undefined = no poll back yet.
  const assignedSeen = useRef<string | null | undefined>(undefined);
  const [note, setNote] = useState<Alert | null>(null);
  // An admin's choice of desk sticks to this browser (one laptop per desk).
  const saved = useSyncExternalStore(subscribeStation, readStation, () => null);
  const chosen =
    saved && initialStations.includes(saved) ? saved : initialStations.length === 1 ? initialStations[0] : null;
  const station = fixed ? assigned : chosen;
  const [board, setBoard] = useState<DeskBoard | null>(null);
  // This desk's declined and over-60 s alerts (0053).
  const [alerts, setAlerts] = useState<KitAlert[]>([]);
  const [boardError, setBoardError] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [banner, setBanner] = useState<Alert | null>(null);
  const [busy, setBusy] = useState(false);
  // The New order card for the visit at the desk (docs/desk-multi-booking-order-design.md): empty = no card.
  const [visit, setVisit] = useState<Visit>(EMPTY_VISIT);
  // The order in the handover pop-up; holeScanned = opened by scanning its pigeonhole (1st of the 3 scans done).
  const [preview, setPreview] = useState<{ order: DeskOrder; holeScanned: boolean } | null>(null);
  const [cancelling, setCancelling] = useState<DeskOrder | null>(null);
  const readySeen = useRef<Set<string> | null>(null);
  const latest = useLatestReply();

  const stations = board?.stations.length ? board.stations : initialStations;

  function chooseStation(s: string) {
    // A poll for the old desk may still be on its way: don't let it fill the new desk's board.
    latest.drop();
    readySeen.current = null;
    setBoard(null);
    setAlerts([]);
    window.localStorage.setItem(STATION_KEY, s);
    window.dispatchEvent(new Event(STATION_EVENT));
  }

  async function refreshBoard() {
    const ticket = latest.begin();
    const res = await postExpo<{ board?: DeskBoard; assignedDesk?: string | null; alerts?: KitAlerts | null }>({
      action: "desk-board",
      eventId,
      station,
    });
    // Left before the last create / hand-over (or a station switch) and came back after it.
    if (latest.isStale(ticket)) return;
    setNow(Date.now());
    if (!res.ok || !res.board) {
      setBoardError(true);
      return;
    }
    setBoardError(false);
    if (fixed) {
      const next = res.assignedDesk ?? null;
      const before = assignedSeen.current;
      assignedSeen.current = next;
      if (before !== next) {
        // The admin moved them or took them off (not the first poll): what was on screen belonged to the old desk.
        if (before !== undefined) {
          setNote(
            next
              ? { tone: "note", title: `You're now at desk ${next}`, text: "Set by the supervisor." }
              : { tone: "warn", title: "You were taken off your desk", text: "Ask the supervisor. This screen updates by itself." }
          );
          readySeen.current = null;
          setVisit(EMPTY_VISIT);
          setPreview(null);
          setBanner(null);
        }
        setAssigned(next);
        onDeskChange?.(next);
      }
    }
    // Chime once for each order that turns Ready while the desk is watching.
    const ready = res.board.open.filter((o) => o.status === "ready").map((o) => o.id);
    if (readySeen.current && ready.some((id) => !readySeen.current!.has(id))) chime();
    readySeen.current = new Set(ready);
    setBoard(res.board);
    setAlerts(res.alerts?.alerts ?? []);
  }
  // A desk volunteer keeps polling with no desk, to notice when the admin assigns one.
  usePoll(refreshBoard, 3000, fixed || station !== null);
  // 0053 (choice D, H): the desk rings while any of its alerts rings; "accepted it 1:24 ago" counts every second.
  useRinging(alerts.some((a) => a.ringing));
  usePoll(async () => setNow(Date.now()), 1000, alerts.some((a) => (a.kind === "overdue" || a.kind === "unanswered") && !a.ended));

  /** 0082: the missing BIB turned up. Its BIB task goes back in the queue; the order turns Ready when it's picked. */
  async function pickAgain(o: DeskOrder) {
    setBusy(true);
    const res = await postExpo({ action: "bib-retry", orderId: o.id });
    setBusy(false);
    if (!res.ok) buzz();
    setBanner(alertFrom(res.ok, res.message ?? (res.ok ? "Back in the queue" : "Try again")));
    void refreshBoard();
  }

  async function alertAction(a: KitAlert, action: "alert-seen" | "alert-release") {
    setBusy(true);
    const res = await postExpo({ action, eventId, alertId: a.id });
    setBusy(false);
    if (!res.ok) buzz();
    setBanner(alertFrom(res.ok, res.message ?? (res.ok ? "Done" : "Try again")));
    if (res.ok) void closeNotifications(window.location.pathname.startsWith("/admin") ? "/admin" : "/v", `alert-${a.id}`);
    void refreshBoard();
  }

  /** One scan at the desk. Accepted (beep) = a runner or a pigeonhole found, even with an amber note (plan choice I). */
  async function onScan(raw: string): Promise<ScanVerdict> {
    if (!station) return;
    const value = raw.trim();
    if (isStockCode(value)) {
      setBanner({
        tone: "warn",
        title: `${value.toUpperCase()} isn't a runner or a pigeonhole`,
        text: "No kit scan: scan the pigeonhole, give the kits by hand, then scan the runner's QR.",
      });
      buzz();
      return false;
    }
    setBusy(true);
    if (isHandoverCode(value)) {
      const res = await postExpo<{ order?: DeskOrder }>({ action: "order-preview", eventId, code: value });
      setBusy(false);
      if (!res.ok || !res.order) {
        setBanner(alertFrom(false, res.message ?? "No open order"));
        buzz();
        return false;
      }
      setBanner(null);
      // Scanning the pigeonhole label is the handover's 1st scan; the order code is not.
      setPreview({ order: res.order, holeScanned: value.toUpperCase() === res.order.crate?.toUpperCase() });
      return true;
    }

    const res = await postExpo<{ lookup?: DeskLookup }>({ action: "desk-lookup", eventId, code: value });
    setBusy(false);
    if (!res.ok || !res.lookup) {
      // The card stays as it is (plan choice D): one bad scan doesn't lose the visit.
      setBanner(alertFrom(false, res.message ?? "Runner not found"));
      buzz();
      return false;
    }
    // A booking code: the whole booking below, nobody ticked (2026-12-19).
    // A POC group (lookup.poc) opens as "POC <name>" instead (2026-12-19).
    const n = 1 + res.lookup.group.length;
    const runnersText = `${n} runner${n === 1 ? "" : "s"}`;
    if (res.lookup.viaBooking) {
      const what = res.lookup.poc ? `POC ${res.lookup.poc}` : `Booking ${res.lookup.bookingCode ?? value.toUpperCase()}`;
      const { visit: next, wasOnCard } = addBooking(visit, res.lookup);
      setVisit(withCode(next, value));
      setBanner(
        wasOnCard
          ? { tone: "note", title: `${what} is already on the card` }
          : { tone: "done", title: `${what} · ${runnersText}`, text: "Tick who is collecting now." }
      );
      return true;
    }
    // Another pass while the card is open adds its booking below (or ticks a runner already listed).
    const { visit: next, wasOnCard, ticked, full } = addScan(visit, res.lookup);
    setVisit(withCode(next, value));
    // A runner who can't be collected now (already collected, in another order, corporate): a warning.
    // An open desk remark (0051, choice H): the runner goes to the support desk first.
    const { name, blocker, deskRemarkOpen } = res.lookup.scanned;
    const booking = res.lookup.bookingCode;
    const poc = res.lookup.poc;
    setBanner(
      blocker
        ? { tone: "warn", title: name, text: blocker }
        : deskRemarkOpen
          ? { tone: "warn", title: name, text: "Has a desk remark: send them to the support desk." }
          : full
            ? { tone: "warn", title: `${name} not ticked`, text: `At most ${MAX_RUNNERS} runners per order. Create this one, then the next.` }
            : wasOnCard
              ? { tone: "note", title: `${name} is already on the card`, text: ticked ? "Ticked." : undefined }
              : poc
                ? { tone: "done", title: `${visit.sections.length > 0 ? "Added " : ""}POC ${poc} · ${runnersText}`, text: `${name} ticked. Tick who else is collecting now.` }
                : visit.sections.length > 0
                  ? { tone: "done", title: `Added ${name}`, text: booking ? `Booking ${booking}` : "No booking: a section of their own" }
                  : null
    );
    return true;
  }

  /** The desk takes no item changes since 0051 (choice H): the support desk sets a runner's kit. */
  async function createOrder() {
    if (!station || visit.selected.length === 0) return false;
    const ids = visit.selected;
    const bookings = bookingsTicked(visit);
    const word = groupWord(bookings, pocTicked(visit));
    setBusy(true);
    const res = await postExpo<{ code?: string; crate?: string; special?: boolean }>({
      action: "create-order",
      eventId,
      station,
      registrationIds: ids,
      scanned: visit.codes,
    });
    setBusy(false);
    if (!res.ok) {
      // A refusal here is a warning (desk full, runner already in an order), not a wrong scan.
      const message = res.message ?? "Could not create the order";
      setBanner(noFreePigeonhole(message) ?? { ...alertFrom(false, message), tone: "warn" });
      buzz();
      return false;
    }
    setBanner({
      tone: "done",
      title: `Order ${res.code} → pigeonhole ${res.crate}`,
      text:
        (bookings > 1 ? `${ids.length} runners · ${bookings} ${word}. ` : "") +
        (res.special
          ? "Ask the runner to wait. A super user does the special task first, then it turns Ready at the top."
          : "Ask the runner to wait; it turns Ready at the top."),
    });
    // A full order with runners left: the card stays for the visit's next order (plan choice C).
    setVisit(afterCreate(visit, res.code ?? "", ids) ?? EMPTY_VISIT);
    void refreshBoard();
    return true;
  }

  async function handOver(order: DeskOrder, bags: number, runnerCode: string) {
    // Instant at the desk: on the runner's QR (the last scan) the pop-up closes, the order moves to
    // "handed over" and the scanner is free for the next runner. The pop-up has already checked the
    // pigeonhole, the kit QR count and the runner's QR against the order, so the server almost always
    // agrees; if it doesn't, the error replaces the banner and the refresh below puts the order back.
    latest.drop(); // a board poll already on its way would still list it as Ready
    setPreview(null);
    const handed: DeskOrder = { ...order, status: "fulfilled", fulfilledAt: new Date().toISOString() };
    setBoard((b) =>
      b && {
        ...b,
        open: b.open.filter((o) => o.id !== order.id),
        recent: [handed, ...b.recent.filter((o) => o.id !== order.id)].slice(0, Math.max(b.recent.length, 1)),
      }
    );
    setBanner({
      tone: "done",
      title: `Handed over ${order.code}`,
      text: [
        order.crate ? `Pigeonhole ${order.crate} is free` : null,
        bags ? `${bags} kit${bags === 1 ? "" : "s"}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    });

    const res = await postExpo({
      action: "fulfil",
      eventId,
      code: order.code,
      bagCode: bags > 0 ? DESK_KIT : null,
      bags,
      // 0065: a child's SUPERHERO BIB is in the pigeonhole; kit_expo_handover ignores these two.
      heroCode: null,
      heroes: 0,
      runnerCode,
    });
    latest.drop(); // a poll sent while this was on its way may predate the hand-over
    if (!res.ok) {
      setBanner(alertFrom(false, res.message ?? "Could not hand over"));
      buzz();
      scanRefused(); // the runner QR beeped when the pop-up took it (plan choice J)
    }
    void refreshBoard();
  }

  const waiting = alerts.length > 0 || (board?.open.some((o) => o.status === "ready") ?? false);
  useEffect(() => {
    onAttention?.(waiting);
  }, [waiting, onAttention]);

  if (initialStations.length === 0) {
    return (
      <Banner tone="danger" title="No pigeonholes set up for this event">
        An admin sets up the desks on the Inventory page (Desks tab), then reload this page.
      </Banner>
    );
  }

  const ready = board?.open.filter((o) => o.status === "ready") ?? [];
  const picking = board?.open.filter((o) => o.status === "picking") ?? [];

  const openPreview = (o: DeskOrder) => setPreview({ order: o, holeScanned: false });
  const cardOpen = visit.sections.length > 0;
  const scanLabel = cardOpen
    ? "Scan another pass or booking code to add it, or a pigeonhole label to hand over"
    : "Scan runner pass / BIB / booking code, or a pigeonhole label to hand over";
  // The status line (docs/volunteer-now-card-design.md 3, Desk): under the Now card once a desk is chosen.
  const statusLine = (
    <div className="flex flex-wrap items-center gap-3">
      {fixed ? (
        station && (
          <>
            <span className="text-14 font-medium text-ink-secondary">This desk</span>
            <DeskTag station={station} />
            <span className="text-14 text-ink-muted">Set by the supervisor</span>
          </>
        )
      ) : (
        <>
          <span className="text-14 font-medium text-ink-secondary">This desk</span>
          <SegmentedControl
            size="md"
            ariaLabel="Desk station"
            options={stations.map((s) => ({ value: s, label: s }))}
            value={station ?? ""}
            onChange={chooseStation}
          />
          {station && <DeskTag station={station} />}
        </>
      )}
      {board && station && (
        <span className="text-14 text-ink-tertiary">
          Free pigeonholes: {board.crates.free}/{board.crates.total}
        </span>
      )}
      {boardError && <StatusPill tone="expired">Connection problem: retrying</StatusPill>}
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <ResultBanner banner={note} onDismiss={() => setNote(null)} />
      {!station ? (
        <>
          {statusLine}
          <Card>
            {fixed ? (
              <EmptyState title="No desk assigned yet">
                <p className="text-14 text-ink-tertiary">Ask the supervisor to assign you a desk. This screen updates by itself.</p>
              </EmptyState>
            ) : (
              <EmptyState title="Choose which desk this is to start." />
            )}
          </Card>
        </>
      ) : (
        <>
          {/* The Now card: a New order (the scan field under it), else the ready kits or the next pass. */}
          {cardOpen ? (
            <>
              <NewOrderCard
                visit={visit}
                onChange={setVisit}
                busy={busy}
                onCreate={createOrder}
                onClear={() => setVisit(EMPTY_VISIT)}
              />
              <Card>
                <ScanInput label={scanLabel} onScan={onScan} disabled={busy || preview !== null} />
              </Card>
              <ResultBanner banner={banner} />
              <DeskNow ready={ready} now={now} onOpen={openPreview} scan={null} />
            </>
          ) : (
            <>
              <DeskNow
                ready={ready}
                now={now}
                onOpen={openPreview}
                scan={<ScanInput big label={scanLabel} onScan={onScan} disabled={busy || preview !== null} />}
              />
              <ResultBanner banner={banner} />
            </>
          )}
          <AlertCards
            alerts={alerts}
            now={now}
            busy={busy}
            onSeen={(a) => void alertAction(a, "alert-seen")}
            onRelease={(a) => void alertAction(a, "alert-release")}
          />
          {statusLine}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <Card title={`Being picked (${picking.length})`}>
              {picking.length === 0 ? (
                <p className="text-14 text-ink-muted">No orders being picked.</p>
              ) : (
                <ul className="divide-y divide-line-secondary">
                  {picking.map((o) => (
                    <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
                      <span className="w-16 font-mono text-16 font-semibold text-ink">{o.crate}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-14 text-ink">{runnerSummary(o)}</span>
                        <span className="block text-14 text-ink-tertiary">
                          {o.code} · {elapsed(o.createdAt, now)}
                        </span>
                        {o.special && <span className="block text-14 text-on-tint-orange">{specialNote(o.special)}</span>}
                        {o.bibMissing.length > 0 && (
                          <span className="block text-14 font-semibold text-[#B42318]">{bibMissingNote(o)}</span>
                        )}
                      </span>
                      <span className="flex gap-1">
                        {o.tasks.map((t) => {
                          // 0082: a BIB task that ended with a BIB not found.
                          const lost = t.status === "done" && o.bibMissing.length > 0 && (t.kind === "bib" || t.kind === "superhero");
                          return (
                            <StatusPill
                              key={t.kind}
                              tone={
                                lost
                                  ? "expired"
                                  : t.status === "done"
                                    ? "active"
                                    : t.kind === "special"
                                      ? "warning"
                                      : t.status === "accepted"
                                        ? "info"
                                        : "pending"
                              }
                            >
                              {KIND_LABEL[t.kind]}
                              {lost ? " ✗" : t.status === "done" ? " ✓" : t.status === "accepted" ? " …" : ""}
                            </StatusPill>
                          );
                        })}
                      </span>
                      {canCancel && o.bibMissing.length > 0 && (
                        <Button className="h-11!" disabled={busy} onClick={() => void pickAgain(o)}>
                          Pick again
                        </Button>
                      )}
                      {canCancel && (
                        <Button className="h-11!" variant="red" onClick={() => setCancelling(o)}>
                          Cancel
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {board && board.recent.length > 0 && (
              <Card title="Recently handed over">
                <ul className="divide-y divide-line-secondary text-14">
                  {board.recent.map((o) => (
                    <li key={o.id} className="flex items-center gap-3 py-2 text-ink-tertiary">
                      <span className="w-16 font-mono">{o.code}</span>
                      <span className="min-w-0 flex-1 truncate">{runnerSummary(o)}</span>
                      <span>{o.fulfilledAt ? `${elapsed(o.fulfilledAt, now)} ago` : ""}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        </>
      )}

      {preview && (
        <HandoverModal
          key={`${preview.order.id}:${preview.holeScanned}`}
          order={preview.order}
          holeScanned={preview.holeScanned}
          canCancel={canCancel}
          onClose={() => setPreview(null)}
          onConfirm={handOver}
          onCancelOrder={(o) => {
            setPreview(null);
            setCancelling(o);
          }}
          onPickAgain={(o) => {
            setPreview(null);
            void pickAgain(o);
          }}
        />
      )}
      <CancelModal
        order={cancelling}
        onClose={() => setCancelling(null)}
        onDone={(text, ok) => {
          setCancelling(null);
          setBanner(alertFrom(ok, text));
          void refreshBoard();
        }}
      />
    </div>
  );
}

/** "Waiting: special task with ravi.s" / "… (not taken yet)". */
function specialNote(s: NonNullable<DeskOrder["special"]>) {
  return s.status === "accepted" && s.takenBy ? `Waiting: special task with ${s.takenBy}` : "Waiting: special task (not taken yet)";
}

/** 0082: "BIB 10455 (Jishu Harijan) not found: send the runner to the support desk". */
function bibMissingNote(o: DeskOrder) {
  return `${o.bibMissing.join(", ")} not found: send the runner${o.runners.length > 1 ? "s" : ""} to the support desk`;
}

function runnerSummary(o: DeskOrder) {
  if (o.runners.length === 0) return "—";
  const first = o.runners[0].name;
  return o.runners.length === 1 ? first : `${first} +${o.runners.length - 1}`;
}


function RunnerRow({ r, checked, onToggle, disabled }: { r: DeskRunner; checked: boolean; onToggle: (v: boolean) => void; disabled: boolean }) {
  return (
    <li className="flex flex-wrap items-center gap-3 py-2.5">
      <Checkbox checked={checked} onChange={onToggle} disabled={disabled || held(r)} ariaLabel={`Collect for ${r.name}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-14 font-medium text-ink">{r.name}</span>
        <span className="block text-14 text-ink-tertiary">
          {/* A child runner (0049) collects a SUPERHERO BIB only. */}
          {[r.category, r.defaultItems.superhero ? "SUPERHERO BIB" : r.tshirt ? `T-shirt ${r.tshirt}` : "No T-shirt"].filter(Boolean).join(" · ")}
        </span>
      </span>
      <span className="font-mono text-16 font-semibold text-ink">{r.bib ?? "—"}</span>
      {r.blocker && <StatusPill tone="warning">{r.blocker}</StatusPill>}
      {!r.blocker && r.deskRemarkOpen && <StatusPill tone="warning">Send to support desk</StatusPill>}
      {(r.deskRemark || r.hasSpecialRemark || r.savedKit) && (
        <span className="basis-full pl-9">
          {r.deskRemark &&
            (r.deskRemarkOpen ? (
              <span className="block rounded-6 border border-[#FEDF89] bg-tint-orange px-3 py-2 text-14 text-on-tint-orange">
                <span className="font-semibold">Desk remark: </span>
                {r.deskRemark}
              </span>
            ) : (
              <span className="block text-14 text-ink-tertiary">Desk remark (closed by the support desk): {r.deskRemark}</span>
            ))}
          {r.savedKit && (
            <span className="mt-1 block text-14 text-ink-secondary">Kit set by the support desk: {kitText(r.defaultItems)}</span>
          )}
          {r.hasSpecialRemark && (
            <span className="mt-1 block text-14 text-ink-tertiary">Has a special remark: a super user does it before the order is ready.</span>
          )}
        </span>
      )}
    </li>
  );
}

export function NewOrderCard({
  visit,
  onChange,
  busy,
  onCreate,
  onClear,
}: {
  visit: Visit;
  onChange: (v: Visit) => void;
  busy: boolean;
  onCreate: () => Promise<boolean>;
  onClear: () => void;
}) {
  const count = visit.selected.length;
  const full = count >= MAX_RUNNERS;
  const last = visit.orders[visit.orders.length - 1];
  const left = leftToOrder(visit);
  const remove = (key: string) => (visit.sections.length === 1 ? onClear() : onChange(removeSection(visit, key)));

  return (
    <NowCard
      label={last ? "New order · same visit" : "New order"}
      title={last ? `${left} runner${left === 1 ? "" : "s"} still to order` : "Check the runners"}
      aside={
        <Button onClick={onClear} className="h-11!">
          Clear
        </Button>
      }
    >
      {last && (
        <p className="text-14 text-ink-secondary">
          {last} took {MAX_RUNNERS} runners. These stay on the card for the next order.
        </p>
      )}

      {visit.sections.map((s) => {
        const ticked = s.runners.filter((r) => visit.selected.includes(r.registrationId)).length;
        const open = s.runners.filter((r) => !held(r) && !visit.selected.includes(r.registrationId)).length;
        const title = sectionTitle(s);
        return (
          <div key={s.key} className="rounded-8 border border-line-secondary px-3 pb-1 pt-2">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-14 font-semibold text-ink">
                  {/* Breaks only between words, never inside a booking code. */}
                  {title.split(" ").map((w, i) => (
                    <Fragment key={i}>
                      {i > 0 && " "}
                      <span className="inline-block">{w}</span>
                    </Fragment>
                  ))}
                </p>
                <p className="text-14 text-ink-tertiary">
                  {ticked} of {s.runners.length} ticked
                </p>
              </div>
              {open > 0 && s.runners.length > 1 && (
                <Button className="h-11!" onClick={() => onChange(selectAll(visit, s.key))} disabled={busy || full}>
                  Select all
                </Button>
              )}
              <Button className="h-11! w-11! px-0!" aria-label={`Remove ${title}`} onClick={() => remove(s.key)} disabled={busy}>
                <Icon name="close" size={18} />
              </Button>
            </div>
            <ul className="relative mt-1 max-h-[320px] divide-y divide-line-secondary overflow-y-auto border-t border-line-secondary">
              {s.runners.map((r) => {
                const checked = visit.selected.includes(r.registrationId);
                return (
                  <RunnerRow
                    key={r.registrationId}
                    r={r}
                    checked={checked}
                    onToggle={(on) => onChange(toggle(visit, r.registrationId, on))}
                    disabled={busy || (full && !checked)}
                  />
                );
              })}
            </ul>
          </div>
        );
      })}

      {full && (
        <p className="text-14 text-on-tint-orange">At most {MAX_RUNNERS} runners per order. The rest stay here for a second order.</p>
      )}
      {visit.sections.length > 1 && (
        <p className="text-14 text-ink-secondary">
          {count} of {MAX_RUNNERS} ticked · one pigeonhole for all of them
        </p>
      )}

      <Button
        variant="dark"
        className={`${NOW_BUTTON} h-auto! min-h-14 whitespace-normal! py-3! leading-tight`}
        disabled={busy || count === 0}
        onClick={() => void onCreate()}
      >
        {busy ? "Creating…" : createLabel(visit)}
      </Button>
    </NowCard>
  );
}

/** "ready just now" under a minute, else "ready 2:10 ago". */
function readyAgo(o: DeskOrder, now: number) {
  if (!o.readyAt) return "";
  return now - Date.parse(o.readyAt) < 60_000 ? "ready just now" : `ready ${elapsed(o.readyAt, now)} ago`;
}

/**
 * The desk's Now card (docs/volunteer-now-card-design.md 3, Desk): the oldest ready order big, with the scan field
 * (its pigeonhole label opens the handover); other ready orders as buttons. Nothing ready: the next runner's pass.
 * scan null: under a New order, which has the scan field under it.
 */
export function DeskNow({
  ready,
  now,
  onOpen,
  scan,
}: {
  ready: DeskOrder[];
  now: number;
  onOpen: (o: DeskOrder) => void;
  scan: ReactNode;
}) {
  // Oldest ready first: the runner who has waited longest is served first.
  const sorted = [...ready].sort((a, b) => Date.parse(a.readyAt ?? a.createdAt) - Date.parse(b.readyAt ?? b.createdAt));
  const first = sorted[0];
  if (!first) {
    return scan ? (
      <NowCard label="Now" title="Scan the next runner's pass or BIB">
        {scan}
      </NowCard>
    ) : null;
  }
  const rest = sorted.slice(1);
  return (
    <NowCard tone="done" label={`Ready to hand over · ${sorted.length}`}>
      <button type="button" onClick={() => onOpen(first)} className="flex w-full items-center gap-4 text-left">
        <span className="font-mono text-[56px] font-bold leading-[60px] text-on-tint-green">{first.crate}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-20 font-semibold text-ink">{runnerSummary(first)}</span>
          <span className="block text-14 text-ink-secondary">
            {first.code} · {readyAgo(first, now)}
          </span>
        </span>
        <Icon name="chevronRight" size={22} className="shrink-0 text-on-tint-green" />
      </button>
      {scan && (
        <>
          <p className="text-18 font-semibold text-ink">Take the kit, then scan pigeonhole {first.crate}</p>
          {scan}
        </>
      )}
      {rest.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-14 text-ink-secondary">Also ready:</span>
          {rest.map((o) => (
            <Button key={o.id} onClick={() => onOpen(o)} className="h-11!">
              <span className="font-mono font-semibold">{o.crate}</span>
              {runnerSummary(o)}
            </Button>
          ))}
        </div>
      )}
    </NowCard>
  );
}

const STEP_ORDER = ["hole", "runner"] as const;
type HandoverStep = (typeof STEP_ORDER)[number];

/**
 * The handover (kit flow v2, 0037): 1) the pigeonhole (done already when the pop-up was opened by scanning it), 2) the
 * runner's QR, or their booking's: that scan hands over. The kits are counted out by hand (0081): no kit scan, the
 * pop-up says how many to give (the desk's A-0 stack before 0079, the kit QR DESK-KIT until 0081).
 * The QR is needed for every order (a child alone included, 0049 choice D). A child's SUPERHERO BIB is picked into the
 * pigeonhole since 0065 (choice K): no SUPERHERO step here. Each scan is checked here first; kit_expo_handover checks
 * them all again.
 */
export function HandoverModal({
  order,
  holeScanned,
  canCancel,
  onClose,
  onConfirm,
  onCancelOrder,
  onPickAgain,
  practice = false,
}: {
  order: DeskOrder;
  holeScanned: boolean;
  canCancel: boolean;
  onClose: () => void;
  onConfirm: (o: DeskOrder, bags: number, runnerCode: string) => void;
  onCancelOrder: (o: DeskOrder) => void;
  /** 0082: a missing BIB turned up: its BIB task goes back in the queue. Without it, no Pick again (practice). */
  onPickAgain?: (o: DeskOrder) => void;
  /** Inside a practice run: its scan field translates practice codes, and the Pretend scan is the code this scan wants. */
  practice?: boolean;
}) {
  const need = order.bagsNeeded;
  const afterHole: HandoverStep = "runner";
  const first: HandoverStep = holeScanned ? afterHole : "hole";
  const [step, setStep] = useState<HandoverStep>(first);
  const [alert, setAlert] = useState<Alert | null>(null);
  const isReady = order.status === "ready";
  const box = DESK_KIT;
  const hole = (order.crate ?? order.code).toUpperCase();
  const past = (s: HandoverStep) => STEP_ORDER.indexOf(step) > STEP_ORDER.indexOf(s);
  /** The kits are counted out by hand (0081): "Give 2 kits by hand. " before the runner's QR. */
  const giveKits = need > 0 ? `Give ${need} kit${need === 1 ? "" : "s"} by hand, then scan` : "Scan";
  const thenText = `Then ${giveKits.charAt(0).toLowerCase()}${giveKits.slice(1)} the runner's QR.`;
  // The real code this scan wants: the practice run's Pretend scan scans the practice code that stands for it.
  const expected = step === "hole" ? hole : (order.runners[0]?.registrationCode ?? "");

  /** A refused scan: the red line and a buzz; answers false for the low tone. */
  function wrong(title: string, text: string): false {
    setAlert({ tone: "error", title, text });
    buzz();
    return false;
  }

  /** One scan in the hand-over: true = it moved the hand-over on (beep), false = refused (low tone). */
  function onScan(raw: string): ScanVerdict {
    const v = raw.trim().toUpperCase();
    if (step === "hole") {
      if (v === hole || v === order.code.toUpperCase()) {
        setStep(afterHole);
        setAlert({ tone: "done", title: `Pigeonhole ${hole} ✓` });
        return true;
      }
      if (isHandoverCode(v)) return wrong(`Wrong pigeonhole: ${v}`, `This order is in ${hole}.`);
      return wrong(`Scan pigeonhole ${hole} first`, thenText);
    }
    // step === "runner"
    if (v === box || codeKind(v) === "desk_stack") {
      // 0081: no kit scan. Not a wrong scan: a note, and the runner's QR is still to come.
      setAlert({ tone: "note", title: "No kit scan needed", text: need > 0 ? `${giveKits} the runner's QR.` : "Scan the runner's QR." });
      return false;
    }
    const match = order.runners.some((r) => r.registrationCode?.toUpperCase() === v || r.bookingCode?.toUpperCase() === v);
    if (!match) return wrong(`Not a runner of ${order.code}: ${v}`, "Scan the QR on the runner's ticket (or their booking).");
    // The server call runs after the pop-up closes; a refusal there plays the low tone in handOver (plan choice J).
    onConfirm(order, need, v);
    return true;
  }

  const steps: { key: HandoverStep; label: string; done: boolean }[] = [
    { key: "hole", label: `Scan pigeonhole ${hole}`, done: past("hole") },
    { key: "runner", label: need > 0 ? `${giveKits} the runner's QR to hand over` : "Scan the runner's QR to hand over", done: false },
  ];
  const prompt = steps.find((s) => s.key === step)?.label ?? "";
  const takeFrom = need > 0 ? `Give ${need} kit${need === 1 ? "" : "s"} by hand` : "No kit";
  // A mixed order (several bookings, one pigeonhole): the runners under their booking (plan choice G).
  const groups = bookingGroups(order.runners);
  const runnerRow = (r: DeskOrder["runners"][number]) => (
    <li key={`${r.name}-${r.bib}`} className="flex items-center gap-4 py-3">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-20 font-semibold text-ink">{r.name}</span>
        <span className="block text-14 text-ink-tertiary">
          {[r.category, r.tshirt ? `T-shirt ${r.tshirt}` : null].filter(Boolean).join(" · ")}
        </span>
      </span>
      <span className="font-mono text-24 font-semibold text-ink">{r.bib ?? "—"}</span>
    </li>
  );

  return (
    <Modal
      open
      title={`Pigeonhole ${order.crate ?? "—"} · ${order.code}`}
      subtitle={
        isReady
          ? `${groups.length > 1 ? `${order.runners.length} runners from ${groups.length} ${groupWord(groups.length, groups.some((g) => g.poc))}. ` : ""}Check the name and BIB with the runner. ${takeFrom}.`
          : order.bibMissing.length > 0
            ? `Not ready. ${bibMissingNote(order)}.`
            : order.special
              ? `Not ready yet. ${specialNote(order.special)}.`
              : "Still being picked: not ready yet."
      }
      icon="handover"
      width={560}
      onClose={onClose}
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          {canCancel && (
            <Button variant="red" onClick={() => onCancelOrder(order)} className="mr-auto">
              Cancel order
            </Button>
          )}
          {canCancel && onPickAgain && !isReady && order.bibMissing.length > 0 && (
            <Button onClick={() => onPickAgain(order)}>Pick again</Button>
          )}
          {isReady && step !== first && (
            <Button
              onClick={() => {
                setStep(first);
                setAlert(null);
              }}
            >
              Start again
            </Button>
          )}
          <Button onClick={onClose}>Close</Button>
        </div>
      }
    >
      {groups.length > 1 ? (
        groups.map((g) => (
          <div key={g.key}>
            <p className="mt-3 text-14 font-semibold uppercase tracking-wide text-ink-tertiary">
              {g.title} · {g.runners.length}
            </p>
            <ul className="divide-y divide-line-secondary">{g.runners.map(runnerRow)}</ul>
          </div>
        ))
      ) : (
        <ul className="divide-y divide-line-secondary">{order.runners.map(runnerRow)}</ul>
      )}
      {!isReady && (
        <div className="mt-3 flex flex-wrap gap-1">
          {order.tasks.map((t) => (
            <StatusPill key={t.kind} tone={t.status === "done" ? "active" : "pending"}>
              {KIND_LABEL[t.kind]} {t.kind === "special" ? (t.status === "done" ? "done" : "open") : t.status === "done" ? "in pigeonhole" : "being picked"}
            </StatusPill>
          ))}
        </div>
      )}
      {isReady && (
        <div className="mt-4 flex flex-col gap-3 border-t border-line-secondary pt-4">
          <ol className="flex flex-col gap-1.5">
            {steps.map((s, i) => (
              <li
                key={s.key}
                className={`flex items-center gap-2 text-14 ${
                  s.key === step ? "font-semibold text-ink" : s.done ? "text-on-tint-green" : "text-ink-muted"
                }`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-12 font-semibold ${
                    s.done ? "bg-tint-green text-on-tint-green" : s.key === step ? "bg-dark text-white" : "bg-surface-tertiary text-ink-muted"
                  }`}
                >
                  {s.done ? <Icon name="check" size={14} /> : i + 1}
                </span>
                {s.label}
              </li>
            ))}
          </ol>
          <ScanInput label={prompt} onScan={onScan} practice={practice} pretend={practice ? pretendFor(expected) : null} />
          <ResultBanner banner={alert} />
        </div>
      )}
    </Modal>
  );
}

export function CancelModal({
  order,
  onClose,
  onDone,
}: {
  order: Pick<DeskOrder, "id" | "code"> | null;
  onClose: () => void;
  onDone: (text: string, ok: boolean) => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!order) return null;

  async function submit() {
    if (!order) return;
    setBusy(true);
    setError(null);
    const res = await postExpo({ action: "cancel-order", orderId: order.id, reason });
    setBusy(false);
    if (!res.ok) {
      setError(res.message ?? "Could not cancel");
      return;
    }
    setReason("");
    onDone(res.message ?? `Cancelled ${order.code}`, true);
  }

  return (
    <Modal
      open
      title={`Cancel ${order.code}?`}
      subtitle="Frees the pigeonhole and stops any picking. Items already in the pigeonhole go back to their bins."
      icon="warning"
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} disabled={busy}>
            Keep order
          </Button>
          <Button variant="red" onClick={submit} disabled={busy || reason.trim().length < 3}>
            {busy ? "Cancelling…" : "Cancel order"}
          </Button>
        </div>
      }
    >
      <TextField label="Reason" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. wrong runner ticked" />
      {error && (
        <div className="mt-3">
          <Banner tone="danger">{error}</Banner>
        </div>
      )}
    </Modal>
  );
}
