"use client";

import { useState } from "react";
import { Button, Card, EmptyState, Icon, SegmentedControl, StatusPill, TextField } from "@/components/ds";
import type { InvItemSetup, InvLocation, StockBoxDetail, StockLine } from "@/lib/inventory";
import {
  CREATE_ITEMS,
  ITEM_NAME,
  SIZES,
  boxWhat,
  fmt,
  folderRange,
  retailRow,
  type CreateItem,
  type InboundAnswer,
  type RetailBoard,
  type Size,
} from "@/lib/inventory-shared";
import ScanInput, { ResultBanner, alertFrom, type Alert } from "../ScanInput";
import PrintPicker from "../print/PrintPicker";
import { postInventory, usePrintJobs, usePrintStation, type PrintJobs } from "../inventory-client";
import { buzz, usePoll, type ScanVerdict } from "../expo-client";
import PackingList, { MadeList, SidePill, WIDE_GRID, madeAlert, splitText } from "./PackingList";
import MakeKits from "./MakeKits";

type Tab = "create" | "place" | "correct" | "kits" | "stock";
type Surface = "volunteer" | "admin";

/** The steps per surface (spec 4.2 and 5): Correct is on the Inventory page only, Stock on /v only. */
const STEPS: Record<Surface, { value: Tab; label: string }[]> = {
  volunteer: [
    { value: "create", label: "Create" },
    { value: "place", label: "Put away" },
    { value: "kits", label: "Make kits" },
    { value: "stock", label: "Stock" },
  ],
  admin: [
    { value: "create", label: "Create" },
    { value: "place", label: "Put away" },
    { value: "correct", label: "Correct" },
    { value: "kits", label: "Make kits" },
  ],
};
/** View on Inventory (0058, choice U): the read steps only. Look up is Correct without its writes. */
const READ_STEPS: { value: Tab; label: string }[] = [
  { value: "correct", label: "Look up" },
  { value: "stock", label: "Stock" },
];

interface InboundBoard {
  ready: boolean;
  items: InvItemSetup[];
  locations: InvLocation[];
  stock: StockLine[];
  /** 0050: the Retail board; null before 0050 (or on a server error). */
  retail: RetailBoard | null;
}

/** Short names for the item picker. */
const PICK_NAME: Record<CreateItem, string> = {
  tshirt: "T-shirt",
  superhero: "SUPERHERO BIB",
  bag: "Bag",
  bottle: "Bottle",
  napkin: "Napkin",
  clip: "Bib clips",
};

/** A whole number from a text field, or null when it isn't one. */
const int = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One buzz on a done pair, two on a refusal. */
const buzzFor = (ok: boolean) => (ok ? buzz(150) : navigator.vibrate?.([200, 120, 200]));

/** "not put away", "at Rack A · Shelf 2" (with the status when it isn't plain stock). */
function boxWhere(b: StockBoxDetail) {
  if (b.status === "whole") return "went out whole in an order";
  if (b.status === "empty") return "empty";
  return b.location ? `at ${b.location}` : "not put away";
}

const MIGRATION_NOTE = "Run migration 0046 first: the inventory tables aren't in the database yet.";
const RETAIL_NOTE = "Run migration 0050 first: Retail and Make kits aren't in the database yet.";

/**
 * Inbound (role inbound, or an admin), 0046. Create: make stock boxes, typed or from the supplier's packing list
 * (0050); each box is marked Retail while Retail holds less than the expo need, Corporate after; their labels print at
 * the chosen print station. Put away: the box (SB-) or BIB folder (BF-), then the location (LOC-); the same two scans
 * move it (choice B). On /v Put away also reprints a box's or folder's label. Correct (the Inventory page only, admins,
 * from 9 Dec): scan a box, type the counted number and a reason; move an unopened box between Retail and Corporate
 * (0050, choice E). Make kits (0050): MakeKits.tsx. Stock (/v only): what is in store and what waits to be put away.
 * surface "admin" is the Inventory page's Inbound tab: no print picker of its own (the page header has it), and two
 * columns from lg. No runner data: codes, items, sizes, BIB ranges and location names only.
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
  const [board, setBoard] = useState<InboundBoard | null>(null);
  const [loadError, setLoadError] = useState(false);
  const ownJobs = usePrintJobs(eventId);
  const print = printJobs ?? ownJobs;
  const [station] = usePrintStation();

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

  /** Prints a label again: BF- is a BIB folder, anything else a stock box. Changes no stock. */
  async function reprint(code: string): Promise<Alert> {
    if (!station) return { tone: "warn", title: "Pick a print station first" };
    const kind = code.trim().toUpperCase().startsWith("BF-") ? "bib_folder" : "stock_box";
    const res = await postInventory<{ jobs?: { id: string; ref: string }[] }>({
      action: "print-send",
      eventId,
      station,
      kind,
      refs: [code],
    });
    if (res.ok && res.jobs) print.add(res.jobs);
    return alertFrom(res.ok, res.message ?? (res.ok ? "Sent" : "Try again"));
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
      {!admin && <PrintPicker eventId={eventId} jobs={print.jobs} now={print.now} />}
      <SegmentedControl
        size="md"
        ariaLabel="Inbound"
        className="self-start"
        value={tab}
        onChange={(t) => {
          setTab(t);
          if (t === "stock") void refresh();
        }}
        options={readOnly ? READ_STEPS : STEPS[surface]}
      />
      {!readOnly && tab === "create" && (
        <CreateTab
          key="create"
          eventId={eventId}
          items={board.items}
          retail={board.retail}
          station={station}
          wide={admin}
          onReprint={reprint}
          onMade={(jobs) => {
            print.add(jobs);
            void refresh();
          }}
        />
      )}
      {!readOnly && tab === "place" && (
        <PlaceTab
          key="place"
          eventId={eventId}
          wide={admin}
          station={station}
          onReprint={admin ? undefined : reprint}
          onPlaced={() => void refresh()}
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

/* ----------------------------------------------------------------- Create */

/**
 * The Retail line for the item and size being made (0050, choice D): what Retail holds against the need, and where
 * new boxes go. Orange while short.
 */
function RetailLine({ retail, item, size }: { retail: RetailBoard | null; item: CreateItem; size: Size | null }) {
  if (!retail) return <p className="text-12 text-ink-muted">{RETAIL_NOTE}</p>;
  if (item === "tshirt" && !size) return null;
  const r = retailRow(retail, item, item === "tshirt" ? size : null);
  const name = `${ITEM_NAME[item]}${item === "tshirt" && size ? ` ${size}` : ""}`;
  const need = r?.need ?? 0;
  const have = r?.have ?? 0;
  if (need === 0) return <p className="text-14 text-ink-secondary">No expo runner needs {name}: new boxes go to Corporate.</p>;
  if (have < need) {
    return (
      <p className="text-14 font-semibold text-[#B54708]">
        Retail {name}: {fmt(have)} of {fmt(need)} needed. New boxes go to Retail until {fmt(need - have)} more are in.
      </p>
    );
  }
  return (
    <p className="text-14 text-ink-secondary">
      Retail met ({fmt(have)} of {fmt(need)}): new boxes go to Corporate.
    </p>
  );
}

/** How kit_inbound_list will split boxes of qty (each Retail while what Retail holds is below the need). */
function expectedSplit(retail: RetailBoard | null, item: CreateItem, size: Size | null, qty: number, boxes: number) {
  const r = retailRow(retail, item, item === "tshirt" ? size : null);
  let have = r?.have ?? 0;
  let toRetail = 0;
  for (let i = 0; i < boxes; i++) {
    if (have < (r?.need ?? 0)) {
      toRetail += 1;
      have += qty;
    }
  }
  return splitText(toRetail, boxes - toRetail);
}

function CreateTab({
  eventId,
  items,
  retail,
  station,
  wide,
  onReprint,
  onMade,
}: {
  eventId: string;
  items: InvItemSetup[];
  retail: RetailBoard | null;
  station: string | null;
  /** The Inventory page: the form on the left, Made just now (with Reprint) on the right from lg. */
  wide: boolean;
  onReprint: (code: string) => Promise<Alert>;
  onMade: (jobs: { id: string; ref: string }[]) => void;
}) {
  const [mode, setMode] = useState<"type" | "list">("type");
  const [item, setItem] = useState<CreateItem>("tshirt");
  const [size, setSize] = useState<Size | null>(null);
  const [lot, setLot] = useState("");
  const [count, setCount] = useState("1");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Alert | null>(null);
  // Typed or from the packing list: the boxes just made, with their side.
  const [made, setMade] = useState<{ code: string; retail: boolean }[]>([]);
  const presets = items.find((i) => i.item === item)?.lotSizes ?? [];
  const l = int(lot);
  const c = int(count);
  const valid = (item !== "tshirt" || size !== null) && l !== null && l >= 1 && l <= 10000 && c !== null && c >= 1 && c <= 200;

  async function make() {
    if (!valid || !station) return;
    setBusy(true);
    const res = await postInventory<InboundAnswer & { print?: { ok: boolean; message?: string; jobs: { id: string; ref: string }[] } }>({
      action: "inbound-list",
      eventId,
      rows: [{ item, size: item === "tshirt" ? size : null, qty: l, boxes: c, ref: ref.trim() || null }],
      dry: false,
      station,
    });
    setBusy(false);
    if (!res.ok) {
      buzzFor(false);
      setBanner(alertFrom(false, res.message ?? "Try again"));
      return;
    }
    buzzFor(true);
    onMade(res.print?.ok ? res.print.jobs : []);
    setBanner(madeAlert(res, station));
    setMade(res.codes ?? []);
    setRef("");
  }

  async function again(code: string) {
    setBusy(true);
    setBanner(await onReprint(code));
    setBusy(false);
  }

  const form =
    mode === "list" ? (
      <Card>
        <PackingList eventId={eventId} station={station} onMade={onMade} onCodes={setMade} />
      </Card>
    ) : (
      <Card>
        <div className="flex flex-col gap-4">
          <div>
            <p className="mb-1.5 text-14 font-medium text-ink-secondary">Item</p>
            <div className="overflow-x-auto">
              <SegmentedControl
                size="md"
                ariaLabel="Item"
                value={item}
                onChange={(v) => {
                  setItem(v);
                  setLot("");
                }}
                options={CREATE_ITEMS.map((i) => ({ value: i, label: PICK_NAME[i] }))}
              />
            </div>
          </div>
          {item === "tshirt" && (
            <div>
              <p className="mb-1.5 text-14 font-medium text-ink-secondary">Size</p>
              <div className="overflow-x-auto">
                <SegmentedControl
                  size="md"
                  ariaLabel="T-shirt size"
                  value={size ?? ("" as Size)}
                  onChange={(v) => setSize(v)}
                  options={SIZES.map((s) => ({ value: s, label: s }))}
                />
              </div>
            </div>
          )}
          <RetailLine retail={retail} item={item} size={size} />
          <div>
            <p className="mb-1.5 text-14 font-medium text-ink-secondary">Each box holds</p>
            <div className="flex flex-wrap items-center gap-2">
              {presets.map((p) => (
                <Button key={p} variant={l === p ? "dark" : "outline"} onClick={() => setLot(String(p))} className="min-w-14">
                  {p}
                </Button>
              ))}
              <input
                aria-label="Each box holds (type a number)"
                inputMode="numeric"
                placeholder={presets.length ? "Other" : "How many"}
                value={presets.includes(l ?? -1) ? "" : lot}
                onChange={(e) => setLot(e.target.value)}
                className="h-9 w-28 rounded-6 border border-line bg-white px-3 text-14 tabular-nums text-ink"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <TextField label="How many boxes" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} className="w-40" />
            <TextField label="Supplier box no. (optional)" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={40} className="w-56" />
          </div>
          <Button variant="dark" onClick={make} disabled={busy || !valid || !station} className="h-12! self-stretch text-16!">
            <Icon name="box" size={18} />
            {!station ? "Pick a print station first" : busy ? "Making…" : `Make ${c ?? "?"} ${c === 1 ? "box" : "boxes"} of ${l ?? "?"}`}
          </Button>
          {item === "tshirt" && size === null && <p className="-mt-2 text-12 text-ink-muted">Pick the T-shirt size.</p>}
          {valid && retail && <p className="-mt-2 text-12 text-ink-muted">Expected: {expectedSplit(retail, item, size, l!, c!)}. The labels say which.</p>}
        </div>
      </Card>
    );

  const main = (
    <div className="flex flex-col gap-4">
      <SegmentedControl
        size="md"
        ariaLabel="How to create"
        className="self-start"
        value={mode}
        onChange={(m) => {
          setMode(m);
          setBanner(null);
          setMade([]);
        }}
        options={[
          { value: "type", label: "Type" },
          { value: "list", label: "Packing list" },
        ]}
      />
      {form}
      <ResultBanner banner={banner} />
    </div>
  );
  const madeCard = <MadeList codes={made} wide={wide} busy={busy} onReprint={wide ? (code) => void again(code) : undefined} />;

  if (!wide) {
    return (
      <div className="flex flex-col gap-4">
        {main}
        {madeCard}
      </div>
    );
  }
  return (
    <div className={WIDE_GRID}>
      {main}
      {madeCard}
    </div>
  );
}

/* ------------------------------------------------------ Put away or move */

type Held = { code: string; text: string };

function PlaceTab({
  eventId,
  wide,
  station,
  onReprint,
  onPlaced,
}: {
  eventId: string;
  /** The Inventory page: the scan on the left, Done here on the right from lg. */
  wide: boolean;
  station: string | null;
  /** /v only (spec 5.3): Reprint a label under the scan. The Inventory page reprints from Correct. */
  onReprint?: (code: string) => Promise<Alert>;
  onPlaced: () => void;
}) {
  const [held, setHeld] = useState<Held | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Alert | null>(null);
  const [done, setDone] = useState<{ key: number; text: string }[]>([]);
  // Reprint a label: the scan reprints instead of putting away, until Back.
  const [reprinting, setReprinting] = useState(false);

  /** The first scan of a put-away: true = the box or folder is in hand (beep). */
  async function hold(code: string): Promise<boolean> {
    setBusy(true);
    const res = await postInventory<{ box?: StockBoxDetail; folder?: { code: string; range: string; category: string | null; location: string | null } }>({
      action: "stock-lookup",
      eventId,
      code,
    });
    setBusy(false);
    if (!res.ok) {
      buzzFor(false);
      setHeld(null);
      setBanner(alertFrom(false, res.message ?? "Try again"));
      return false;
    }
    let text: string;
    if (res.box) {
      const b = res.box;
      text = `${b.code} · ${boxWhat(b.item, b.size, b.qtyLeft)} · ${boxWhere(b)}`;
    } else {
      const f = res.folder!;
      text = `${f.code} · ${folderRange(f.code)} · ${f.location ? `at ${f.location}` : "not put away"}`;
    }
    setHeld({ code, text });
    setBanner({ tone: "note", title: text, text: "Now scan the location." });
    return true;
  }

  async function place(box: string, location: string): Promise<boolean> {
    setBusy(true);
    const res = await postInventory<{ result?: string }>({ action: "stock-place", eventId, box, location });
    setBusy(false);
    buzzFor(res.ok);
    setBanner(alertFrom(res.ok, res.message ?? (res.ok ? "Done" : "Try again")));
    const msg = res.message ?? "";
    // A wrong location keeps the box in hand: scan the right one. Anything else starts over.
    if (!res.ok && /^(Scan a location|Unknown location)/.test(msg)) return false;
    setHeld(null);
    if (res.ok) {
      setDone((d) => [{ key: Date.now(), text: msg }, ...d].slice(0, 8));
      if (res.result !== "same") onPlaced();
    }
    return res.ok;
  }

  /** One put-away scan: true = taken (beep), false = refused (low tone). */
  async function onScan(raw: string): Promise<ScanVerdict> {
    const v = raw.trim().toUpperCase();
    if (/^(SB|BF)-/.test(v)) return hold(v);
    if (!held) {
      buzzFor(false);
      setBanner(
        /^LOC-/.test(v)
          ? { tone: "error", title: "Scan the box first, then the location" }
          : { tone: "error", title: "Scan a stock box (SB-…) or BIB folder (BF-…) label" }
      );
      return false;
    }
    return place(held.code, v);
  }

  /** Reprint a label: the box or folder must exist (stock-lookup), then its label prints again. */
  async function reprintScan(raw: string): Promise<ScanVerdict> {
    const v = raw.trim().toUpperCase();
    if (!/^(SB|BF)-/.test(v)) {
      buzzFor(false);
      setBanner({ tone: "error", title: "Scan a stock box (SB-…) or BIB folder (BF-…) label" });
      return false;
    }
    setBusy(true);
    const found = await postInventory({ action: "stock-lookup", eventId, code: v });
    const sent = found.ok && onReprint ? await onReprint(v) : alertFrom(false, found.message ?? "Try again");
    setBusy(false);
    buzzFor(sent.tone === "done");
    setBanner(sent);
    return sent.tone === "done";
  }

  const scan = (
    <Card>
      {reprinting ? (
        <>
          <ScanInput
            key="reprint"
            label={station ? "Scan the box or BIB folder to reprint its label" : "Pick a print station first"}
            onScan={reprintScan}
            disabled={busy || !station}
          />
          <p className="mt-3 text-12 text-ink-muted">Prints its label again{station ? ` on ${station}` : ""}. Nothing else changes.</p>
          <Button
            size="sm"
            className="mt-3"
            onClick={() => {
              setReprinting(false);
              setBanner(null);
            }}
          >
            <Icon name="undo" size={14} />
            Back to put away
          </Button>
        </>
      ) : (
        <>
          <ScanInput key="place" label={held ? `Now scan the location for ${held.code}` : "Scan the box or BIB folder"} onScan={onScan} disabled={busy} />
          {held && (
            <Button size="sm" className="mt-3" onClick={() => setHeld(null)}>
              <Icon name="undo" size={14} />
              Clear {held.code}
            </Button>
          )}
          <p className="mt-3 text-12 text-ink-muted">The same two scans move a box that is already put away.</p>
          {onReprint && (
            <Button
              size="sm"
              className="mt-3"
              onClick={() => {
                setHeld(null);
                setBanner(null);
                setReprinting(true);
              }}
            >
              <Icon name="print" size={14} />
              Reprint a label
            </Button>
          )}
        </>
      )}
    </Card>
  );

  const doneCard = (done.length > 0 || wide) && (
    <Card title="Done here">
      {done.length === 0 ? (
        <p className="text-14 text-ink-muted">Boxes and folders put away from here show up here.</p>
      ) : (
        <ul className="divide-y divide-line-secondary">
          {done.map((d) => (
            <li key={d.key} className="py-2 text-14 text-ink">
              {d.text}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );

  const main = (
    <div className="flex flex-col gap-4">
      {scan}
      <ResultBanner banner={banner} />
    </div>
  );
  if (!wide) {
    return (
      <div className="flex flex-col gap-4">
        {main}
        {doneCard}
      </div>
    );
  }
  return (
    <div className={WIDE_GRID}>
      {main}
      {doneCard}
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
    if (v.startsWith("BF-")) {
      setBanner({ tone: "error", title: "BIB folders have no count", text: "Scan a stock box (SB-…)." });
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

/** Per item and size: items and boxes in store, and boxes not put away yet (orange). The Stock step on /v. */
function StockSummaryList({ stock }: { stock: StockLine[] }) {
  if (stock.length === 0) return <EmptyState title="No stock boxes yet." />;
  return (
    <ul className="divide-y divide-line-secondary">
      {stock.map((s) => (
        <li key={`${s.item}|${s.size ?? ""}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
          <span className="w-32 shrink-0 text-16 font-semibold text-ink">
            {s.name}
            {s.size ? ` ${s.size}` : ""}
          </span>
          <span className="min-w-0 flex-1 text-14 text-ink-secondary">
            <span className="font-semibold tabular-nums text-ink">{s.storeQty.toLocaleString("en-IN")}</span> in store ·{" "}
            {plural(s.storeBoxes, "box", "boxes")}
            {s.retailQty > 0 && (
              <span className="text-ink">
                {" "}
                · of which <span className="font-semibold tabular-nums">{s.retailQty.toLocaleString("en-IN")}</span> Retail
              </span>
            )}
            {s.emptyBoxes + s.wholeBoxes > 0 && (
              <span className="text-ink-tertiary">
                {s.emptyBoxes > 0 ? ` · ${s.emptyBoxes} empty` : ""}
                {s.wholeBoxes > 0 ? ` · ${s.wholeBoxes} out whole` : ""}
              </span>
            )}
          </span>
          {s.waitingBoxes > 0 && (
            <StatusPill tone="warning">
              {plural(s.waitingBoxes, "box", "boxes")} not put away
            </StatusPill>
          )}
        </li>
      ))}
    </ul>
  );
}
