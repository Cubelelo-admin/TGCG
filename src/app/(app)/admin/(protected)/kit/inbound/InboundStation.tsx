"use client";

import { useState } from "react";
import { Button, Card, EmptyState, Icon, SegmentedControl, StatusPill, TextField } from "@/components/ds";
import type { InvItemSetup, InvLocation, NotPutAway, StockBoxDetail, StockLine, ToMove } from "@/lib/inventory";
import { ITEM_NAME, type InboundAnswer, type RetailBoard } from "@/lib/inventory-shared";
import ScanInput, { ResultBanner, alertFrom, type Alert } from "../ScanInput";
import PrintPicker from "../print/PrintPicker";
import { usePrinter } from "../print/PrintNotices";
import { postInventory, usePrintJobs, type PrintJobs } from "../inventory-client";
import { usePoll, type ScanVerdict } from "../expo-client";
import PackingList from "./PackingList";
import MakeKits from "./MakeKits";
import FillView, { type FillAnswer } from "./FillView";
import {
  CreateView,
  PlaceView,
  READ_STEPS,
  STEPS,
  SidePill,
  boxWhere,
  buzzFor,
  int,
  plural,
  type LookupAnswer,
  type QueuedBox,
  type Sent,
  type Surface,
  type Tab,
} from "./InboundViews";
import { boxHome, codeKind } from "@/lib/codes";

interface InboundBoard {
  ready: boolean;
  items: InvItemSetup[];
  locations: InvLocation[];
  stock: StockLine[];
  /** 0050: the Retail board; null before 0050 (or on a server error). */
  retail: RetailBoard | null;
  /** 0070: put-away boxes at a location that isn't theirs any more (switched Retail ↔ Corporate). */
  toMove?: ToMove[];
  /** Every stock box not put away yet, from any phone (Put away lists them, so none is forgotten). */
  waiting?: NotPutAway[];
}

const MIGRATION_NOTE = "Run migration 0046 first: the inventory tables aren't in the database yet.";

/**
 * Inbound (role inbound, or an admin), 0046. Create: make stock boxes, typed or from the supplier's packing list
 * (0050); each box is marked Retail while Retail holds less than the expo need, Corporate after; their labels print at
 * the chosen print station. Fill a file (0065, FillView.tsx): a BIB file's first and last BIB, or a SUPERHERO count,
 * then its BIB box. Put away (0063): a stock box or BIB box, then the location; a filled BIB file, then its BIB box; the
 * same two scans move it (choice B). On /v Put away also reprints a box's or folder's label. Correct (the Inventory page only, admins,
 * from 9 Dec): scan a box, type the counted number and a reason; move an unopened box between Retail and Corporate
 * (0050, choice E). Make kits (0050): MakeKits.tsx, on the Inventory page only since 0064 (the phone's Make kits is
 * the Kits screen, kit/kits/KitsStation.tsx). Stock (/v only): what is in store and what waits to be put away.
 * surface "admin" is the Inventory page's Inbound tab: no print picker of its own (the page header has it), and two
 * columns from lg. No runner data: codes, items, sizes, BIB ranges and location names only.
 * The loader (docs/v-practice-run-part2-design.md 7.1): InboundViews.tsx draws Create and Put away.
 */
export default function InboundStation({
  eventId,
  isAdmin = false,
  surface = "volunteer",
  printJobs,
  readOnly = false,
}: {
  eventId: string;
  isAdmin?: boolean;
  surface?: Surface;
  /** View on Inventory (0058): Look up and Stock only; nothing is made, put away, corrected or printed. */
  readOnly?: boolean;
  /** The Inventory page's sent labels, so its header shows the labels sent from here too. */
  printJobs?: PrintJobs;
}) {
  const admin = surface === "admin";
  const [tab, setTab] = useState<Tab>(readOnly ? "correct" : "create");
  // 0065: Put away's "Fill it now" opens Fill a file with that file (the key restarts the view).
  const [fillStart, setFillStart] = useState<{ code: string; at: number } | null>(null);
  const [board, setBoard] = useState<InboundBoard | null>(null);
  const [loadError, setLoadError] = useState(false);
  const ownJobs = usePrintJobs(eventId);
  const print = printJobs ?? ownJobs;
  // /v (14 Dec): no "Prints on" card; a print asks for the printer when none is saved, its news goes to the bell.
  const printer = usePrinter();
  const station = printer.station;
  const ensure = admin || !printer.managed ? undefined : printer.ensure;
  // 0069: the boxes just made, put away next, each to its own location (TSHIRT-M, BAG…).
  const [queue, setQueue] = useState<QueuedBox[]>([]);
  const [queueNote, setQueueNote] = useState<Alert | null>(null);

  /** After Make boxes (typed or a packing list): Put away opens with the new boxes, one after another. */
  function putAwayNext(codes: { code: string; retail: boolean }[], note?: Alert) {
    if (codes.length === 0) return;
    setQueue(codes.map((c) => ({ code: c.code, home: boxHome(c.code, c.retail), done: false })));
    setQueueNote(note ?? null);
    setTab("place");
  }

  async function refresh() {
    const res = await postInventory<{ board?: InboundBoard }>({ action: "inbound-board", eventId });
    if (!res.ok || !res.board) {
      setLoadError(true);
      return;
    }
    setLoadError(false);
    setBoard(res.board);
  }
  // Loads now, then every 30 s while the tab is in front (other phones put boxes away too).
  usePoll(refresh, 30_000);

  /** Prints a label again (0063): a BIB file, a BIB box or a stock box, by its code. Changes no stock. */
  async function reprint(code: string): Promise<Alert> {
    const at = ensure ? await ensure() : station;
    if (!at) return { tone: "warn", title: "Pick a print station first" };
    const k = codeKind(code);
    const kind = k === "bib_file" ? "bib_folder" : k === "bib_box" ? "bib_box" : "stock_box";
    const res = await postInventory<{ jobs?: { id: string; ref: string }[] }>({
      action: "print-send",
      eventId,
      station: at,
      kind,
      refs: [code],
    });
    if (res.ok && res.jobs) print.add(res.jobs);
    return alertFrom(res.ok, res.message ?? (res.ok ? "Sent" : "Try again"));
  }

  function onMade(jobs: { id: string; ref: string }[]) {
    print.add(jobs);
    void refresh();
  }

  if (!board) {
    return (
      <Card>
        <p className="text-14 text-ink-muted">{loadError ? "Can't reach the server." : "Loading…"}</p>
        {loadError && (
          <Button size="sm" className="mt-3" onClick={() => void refresh()}>
            <Icon name="refresh" size={14} />
            Try again
          </Button>
        )}
      </Card>
    );
  }
  if (!board.ready) {
    return (
      <Card>
        <EmptyState title={MIGRATION_NOTE} />
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {!admin && !printer.managed && <PrintPicker eventId={eventId} jobs={print.jobs} now={print.now} />}
      <SegmentedControl
        size="md"
        ariaLabel="Inbound"
        className="self-start"
        value={tab}
        onChange={(t) => {
          setTab(t);
          if (t === "fill") setFillStart(null);
          if (t === "stock") void refresh();
        }}
        options={readOnly ? READ_STEPS : STEPS[surface]}
      />
      {!readOnly && tab === "create" && (
        <CreateView
          key="create"
          items={board.items}
          retail={board.retail}
          station={station}
          wide={admin}
          onReprint={reprint}
          onMade={onMade}
          ensureStation={ensure}
          onPutAway={putAwayNext}
          make={(rows, at) => postInventory<InboundAnswer & { print?: Sent }>({ action: "inbound-list", eventId, rows, dry: false, station: at })}
          packingList={(onCodes) => (
            <PackingList
              eventId={eventId}
              station={station}
              onMade={onMade}
              onCodes={(codes, note) => {
                onCodes(codes);
                putAwayNext(codes, note);
              }}
            />
          )}
        />
      )}
      {!readOnly && tab === "fill" && (
        <FillView
          key={fillStart ? `fill-${fillStart.at}` : "fill"}
          wide={admin}
          start={fillStart?.code ?? null}
          onChanged={() => void refresh()}
          lookup={(code) => postInventory<Omit<LookupAnswer, "ok" | "message">>({ action: "stock-lookup", eventId, code })}
          fill={(code, first, last, count) =>
            postInventory<Omit<FillAnswer, "ok" | "message">>({ action: "file-fill", eventId, code, first, last, count })
          }
          place={(file, box) => postInventory<{ result?: string }>({ action: "stock-place", eventId, box: file, location: box })}
        />
      )}
      {!readOnly && tab === "place" && (
        <PlaceView
          key="place"
          wide={admin}
          station={station}
          ensureStation={ensure}
          onReprint={admin ? undefined : reprint}
          onFill={(code) => {
            setFillStart({ code, at: Date.now() });
            setTab("fill");
          }}
          onPlaced={() => void refresh()}
          queue={queue}
          toMove={board.toMove ?? []}
          waiting={board.waiting ?? []}
          startBanner={queueNote}
          onQueued={(code) => {
            setQueueNote(null);
            setQueue((q) => q.map((b) => (b.code === code ? { ...b, done: true } : b)));
          }}
          onClearQueue={() => {
            setQueueNote(null);
            setQueue([]);
          }}
          lookup={(code) => postInventory<Omit<LookupAnswer, "ok" | "message">>({ action: "stock-lookup", eventId, code })}
          place={(box, location) => postInventory<{ result?: string }>({ action: "stock-place", eventId, box, location })}
        />
      )}
      {admin && tab === "correct" && (
        <CorrectTab
          key="correct"
          eventId={eventId}
          isAdmin={isAdmin}
          readOnly={readOnly}
          station={station}
          onReprint={reprint}
          onSaved={() => void refresh()}
        />
      )}
      {!readOnly && tab === "kits" && (
        <MakeKits
          key="kits"
          eventId={eventId}
          isAdmin={isAdmin}
          wide={admin}
          items={board.items}
          retail={board.retail}
          station={station}
          ensureStation={ensure}
          onChanged={refresh}
          onPrinted={(jobs) => print.add(jobs)}
        />
      )}
      {(!admin || readOnly) && tab === "stock" && (
        <Card
          title="Stock"
          actions={
            <Button size="sm" onClick={() => void refresh()}>
              <Icon name="refresh" size={14} />
              Refresh
            </Button>
          }
        >
          <StockSummaryList stock={board.stock} />
        </Card>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- Correct */

function CorrectTab({
  eventId,
  isAdmin,
  readOnly = false,
  station,
  onReprint,
  onSaved,
}: {
  eventId: string;
  isAdmin: boolean;
  /** Look up (View on Inventory): the box and what it holds, no count, move or reprint. */
  readOnly?: boolean;
  station: string | null;
  onReprint: (code: string) => Promise<Alert>;
  onSaved: () => void;
}) {
  const [box, setBox] = useState<StockBoxDetail | null>(null);
  const [counted, setCounted] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Alert | null>(null);
  const n = int(counted);
  const valid = box !== null && n !== null && n <= 100000 && reason.trim().length >= 3;

  /** One count scan: true = the box is shown (beep), false = refused (low tone). */
  async function look(code: string): Promise<ScanVerdict> {
    const v = code.trim().toUpperCase();
    if (codeKind(v) === "bib_file" || codeKind(v) === "bib_box") {
      setBanner({ tone: "error", title: "BIB files and boxes have no count", text: "Scan a stock box (T-XS-1, BG-1…)." });
      return false;
    }
    setBusy(true);
    const res = await postInventory<{ box?: StockBoxDetail }>({ action: "stock-lookup", eventId, code: v });
    setBusy(false);
    if (!res.ok || !res.box) {
      buzzFor(false);
      setBox(null);
      setBanner(alertFrom(false, res.message ?? "Try again"));
      return false;
    }
    setBox(res.box);
    setCounted("");
    setReason("");
    setBanner(null);
    return true;
  }

  /**
   * 0050 (choice E), admins: move an unopened box between Retail and Corporate. The banner asks for a new label, so
   * it is a warning that stays (a "done" banner fades in 3 s) until the next action replaces it.
   */
  async function move(toRetail: boolean) {
    if (!box) return;
    setBusy(true);
    const res = await postInventory({ action: "stock-retail", eventId, box: box.code, retail: toRetail });
    if (res.ok) {
      onSaved();
      const again = await postInventory<{ box?: StockBoxDetail }>({ action: "stock-lookup", eventId, code: box.code });
      if (again.ok && again.box) setBox(again.box);
    }
    setBusy(false);
    buzzFor(res.ok);
    setBanner(res.ok ? { tone: "warn", title: res.message ?? "Moved: reprint its label" } : alertFrom(false, res.message ?? "Try again"));
  }

  async function save() {
    if (!valid || !box) return;
    setBusy(true);
    const res = await postInventory({ action: "stock-correct", eventId, box: box.code, count: n, reason: reason.trim() });
    setBusy(false);
    buzzFor(res.ok);
    setBanner(alertFrom(res.ok, res.message ?? (res.ok ? "Saved" : "Try again")));
    if (res.ok) {
      onSaved();
      const again = await postInventory<{ box?: StockBoxDetail }>({ action: "stock-lookup", eventId, code: box.code });
      if (again.ok && again.box) setBox(again.box);
      setCounted("");
      setReason("");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <ScanInput label={readOnly ? "Scan a stock box to look it up" : "Scan the stock box to count"} onScan={look} disabled={busy} />
      </Card>
      {box && (
        <Card>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono text-24 font-semibold text-ink">{box.code}</p>
              <p className="text-16 text-ink">
                {ITEM_NAME[box.item]}
                {box.size ? ` ${box.size}` : ""}
              </p>
              <p className="mt-1 text-14 text-ink-tertiary">
                Came with {box.qtyIn} · {boxWhere(box)}
              </p>
              <p className="mt-2 flex flex-wrap items-center gap-2">
                <SidePill retail={box.retail} />
                {box.buildCode && <span className="text-14 text-ink-tertiary">Kit box · {box.buildCode}</span>}
                {box.supplierRef && <span className="text-14 text-ink-tertiary">Supplier box {box.supplierRef}</span>}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-12 text-ink-tertiary">Holds</p>
              <p className="text-32 font-semibold leading-none tabular-nums text-ink">{box.qtyLeft}</p>
            </div>
          </div>
          {readOnly ? null : box.status === "whole" ? (
            <p className="mt-4 text-14 text-ink-secondary">This box went out whole in an order: correct the order box instead.</p>
          ) : (
            <div className="mt-4 flex flex-col gap-3">
              <TextField label="Counted" inputMode="numeric" value={counted} onChange={(e) => setCounted(e.target.value)} className="w-40" />
              <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. 2 damaged" maxLength={200} />
              <Button variant="dark" onClick={save} disabled={busy || !valid} className="self-start">
                <Icon name="save" size={16} />
                Save count
              </Button>
            </div>
          )}
          {!readOnly && isAdmin && box.item !== "kit" && box.status === "stock" && !box.opened && (
            <Button className="mt-4 mr-2" disabled={busy} onClick={() => void move(!box.retail)}>
              <Icon name="swap" size={16} />
              {box.retail ? "Move to Corporate" : "Move to Retail"}
            </Button>
          )}
          {!readOnly && (
            <Button
              className="mt-4"
              disabled={busy || !station}
              onClick={async () => {
                setBusy(true);
                setBanner(await onReprint(box.code));
                setBusy(false);
              }}
            >
              <Icon name="print" size={16} />
              {station ? "Reprint label" : "Pick a print station to reprint"}
            </Button>
          )}
        </Card>
      )}
      {!readOnly && isAdmin && box && box.item !== "kit" && box.status === "stock" && box.opened && (
        <p className="-mt-2 text-12 text-ink-muted">This box is open: only an unopened box moves between Retail and Corporate.</p>
      )}
      <ResultBanner banner={banner} />
    </div>
  );
}

/* ------------------------------------------------------------------ Stock */

/**
 * Per item and size: items and boxes in store, and boxes not put away yet (orange). The Stock step on /v. Stacked for
 * a phone: the item and its count in store on one line, the boxes under it, the orange pill last.
 */
function StockSummaryList({ stock }: { stock: StockLine[] }) {
  if (stock.length === 0) return <EmptyState title="No stock boxes yet." />;
  return (
    <ul className="divide-y divide-line-secondary">
      {stock.map((s) => (
        <li key={`${s.item}|${s.size ?? ""}`} className="flex flex-col gap-1 py-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 text-16 font-semibold text-ink">
              {s.name}
              {s.size ? ` ${s.size}` : ""}
            </span>
            <span className="shrink-0 text-14 text-ink-secondary">
              <span className="text-18 font-semibold tabular-nums text-ink">{s.storeQty.toLocaleString("en-IN")}</span> in store
            </span>
          </div>
          <p className="text-14 text-ink-secondary">
            {plural(s.storeBoxes, "box", "boxes")}
            {s.retailQty > 0 && (
              <span className="text-ink">
                {" "}
                · <span className="font-semibold tabular-nums">{s.retailQty.toLocaleString("en-IN")}</span> of them Retail
              </span>
            )}
            {s.emptyBoxes + s.wholeBoxes > 0 && (
              <span className="text-ink-tertiary">
                {s.emptyBoxes > 0 ? ` · ${s.emptyBoxes} empty` : ""}
                {s.wholeBoxes > 0 ? ` · ${s.wholeBoxes} out whole` : ""}
              </span>
            )}
          </p>
          {s.waitingBoxes > 0 && (
            <div>
              <StatusPill tone="warning">
                {plural(s.waitingBoxes, "box", "boxes")} not put away
              </StatusPill>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
