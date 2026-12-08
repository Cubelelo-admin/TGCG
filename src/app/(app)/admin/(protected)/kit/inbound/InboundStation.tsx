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
import { postInventory, usePrintJobs, usePrintStation } from "../inventory-client";
import { buzz, usePoll } from "../expo-client";
import PackingList, { MadeList, SidePill, madeAlert, splitText } from "./PackingList";
import MakeKits from "./MakeKits";

type Tab = "create" | "place" | "correct" | "kits" | "stock";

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
 * move it (choice B). Correct: scan a box, type the counted number and a reason; an admin moves an unopened box
 * between Retail and Corporate (0050, choice E). Make kits (0050): MakeKits.tsx. Stock: what is in store and what
 * waits to be put away. No runner data: codes, items, sizes, BIB ranges and location names only.
 */
export default function InboundStation({ eventId, isAdmin = false }: { eventId: string; isAdmin?: boolean }) {
  const [tab, setTab] = useState<Tab>("create");
  const [board, setBoard] = useState<InboundBoard | null>(null);
  const [loadError, setLoadError] = useState(false);
  const print = usePrintJobs(eventId);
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

  async function reprint(code: string): Promise<Alert> {
    if (!station) return { tone: "warn", title: "Pick a print station first" };
    const res = await postInventory<{ jobs?: { id: string; ref: string }[] }>({
      action: "print-send",
      eventId,
      station,
      kind: "stock_box",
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
      <PrintPicker eventId={eventId} jobs={print.jobs} now={print.now} />
      <SegmentedControl
        size="md"
        ariaLabel="Inbound"
        className="self-start"
        value={tab}
        onChange={(t) => {
          setTab(t);
          if (t === "stock") void refresh();
        }}
        options={[
          { value: "create", label: "Create" },
          { value: "place", label: "Put away" },
          { value: "correct", label: "Correct" },
          { value: "kits", label: "Make kits" },
          { value: "stock", label: "Stock" },
        ]}
      />
      {tab === "create" && (
        <CreateTab
          key="create"
          eventId={eventId}
          items={board.items}
          retail={board.retail}
          station={station}
          onMade={(jobs) => {
            print.add(jobs);
            void refresh();
          }}
        />
      )}
      {tab === "place" && <PlaceTab key="place" eventId={eventId} onPlaced={() => void refresh()} />}
      {tab === "correct" && (
        <CorrectTab key="correct" eventId={eventId} isAdmin={isAdmin} station={station} onReprint={reprint} onSaved={() => void refresh()} />
      )}
      {tab === "kits" && (
        <MakeKits
          key="kits"
          eventId={eventId}
          isAdmin={isAdmin}
          items={board.items}
          retail={board.retail}
          station={station}
          onChanged={refresh}
          onPrinted={(jobs) => print.add(jobs)}
        />
      )}
      {tab === "stock" && (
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
  onMade,
}: {
  eventId: string;
  items: InvItemSetup[];
  retail: RetailBoard | null;
  station: string | null;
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

  return (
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
      {mode === "list" ? (
        <Card>
          <PackingList eventId={eventId} station={station} onMade={onMade} />
        </Card>
      ) : (
        <>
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
                <TextField
                  label="Supplier box no. (optional)"
                  value={ref}
                  onChange={(e) => setRef(e.target.value)}
                  maxLength={40}
                  className="w-56"
                />
              </div>
              <Button variant="dark" onClick={make} disabled={busy || !valid || !station} className="h-12! self-stretch text-16!">
                <Icon name="box" size={18} />
                {!station ? "Pick a print station first" : busy ? "Making…" : `Make ${c ?? "?"} ${c === 1 ? "box" : "boxes"} of ${l ?? "?"}`}
              </Button>
              {item === "tshirt" && size === null && <p className="-mt-2 text-12 text-ink-muted">Pick the T-shirt size.</p>}
              {valid && retail && (
                <p className="-mt-2 text-12 text-ink-muted">Expected: {expectedSplit(retail, item, size, l!, c!)}. The labels say which.</p>
              )}
            </div>
          </Card>
          <ResultBanner banner={banner} />
          <MadeList codes={made} />
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------ Put away or move */

type Held = { code: string; text: string };

function PlaceTab({ eventId, onPlaced }: { eventId: string; onPlaced: () => void }) {
  const [held, setHeld] = useState<Held | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Alert | null>(null);
  const [done, setDone] = useState<{ key: number; text: string }[]>([]);

  async function hold(code: string) {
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
      return;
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
  }

  async function place(box: string, location: string) {
    setBusy(true);
    const res = await postInventory<{ result?: string }>({ action: "stock-place", eventId, box, location });
    setBusy(false);
    buzzFor(res.ok);
    setBanner(alertFrom(res.ok, res.message ?? (res.ok ? "Done" : "Try again")));
    const msg = res.message ?? "";
    // A wrong location keeps the box in hand: scan the right one. Anything else starts over.
    if (!res.ok && /^(Scan a location|Unknown location)/.test(msg)) return;
    setHeld(null);
    if (res.ok) {
      setDone((d) => [{ key: Date.now(), text: msg }, ...d].slice(0, 8));
      if (res.result !== "same") onPlaced();
    }
  }

  async function onScan(raw: string) {
    const v = raw.trim().toUpperCase();
    if (/^(SB|BF)-/.test(v)) return hold(v);
    if (!held) {
      buzzFor(false);
      setBanner(
        /^LOC-/.test(v)
          ? { tone: "error", title: "Scan the box first, then the location" }
          : { tone: "error", title: "Scan a stock box (SB-…) or BIB folder (BF-…) label" }
      );
      return;
    }
    await place(held.code, v);
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <ScanInput label={held ? `Now scan the location for ${held.code}` : "Scan the box or BIB folder"} onScan={onScan} disabled={busy} />
        {held && (
          <Button size="sm" className="mt-3" onClick={() => setHeld(null)}>
            <Icon name="undo" size={14} />
            Clear {held.code}
          </Button>
        )}
        <p className="mt-3 text-12 text-ink-muted">The same two scans move a box that is already put away.</p>
      </Card>
      <ResultBanner banner={banner} />
      {done.length > 0 && (
        <Card title="Done here">
          <ul className="divide-y divide-line-secondary">
            {done.map((d) => (
              <li key={d.key} className="py-2 text-14 text-ink">
                {d.text}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- Correct */

function CorrectTab({
  eventId,
  isAdmin,
  station,
  onReprint,
  onSaved,
}: {
  eventId: string;
  isAdmin: boolean;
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

  async function look(code: string) {
    const v = code.trim().toUpperCase();
    if (v.startsWith("BF-")) {
      setBanner({ tone: "error", title: "BIB folders have no count", text: "Scan a stock box (SB-…)." });
      return;
    }
    setBusy(true);
    const res = await postInventory<{ box?: StockBoxDetail }>({ action: "stock-lookup", eventId, code: v });
    setBusy(false);
    if (!res.ok || !res.box) {
      buzzFor(false);
      setBox(null);
      setBanner(alertFrom(false, res.message ?? "Try again"));
      return;
    }
    setBox(res.box);
    setCounted("");
    setReason("");
    setBanner(null);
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
        <ScanInput label="Scan the stock box to count" onScan={look} disabled={busy} />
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
          {box.status === "whole" ? (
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
          {isAdmin && box.item !== "kit" && box.status === "stock" && !box.opened && (
            <Button className="mt-4 mr-2" disabled={busy} onClick={() => void move(!box.retail)}>
              <Icon name="swap" size={16} />
              {box.retail ? "Move to Corporate" : "Move to Retail"}
            </Button>
          )}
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
        </Card>
      )}
      {isAdmin && box && box.item !== "kit" && box.status === "stock" && box.opened && (
        <p className="-mt-2 text-12 text-ink-muted">This box is open: only an unopened box moves between Retail and Corporate.</p>
      )}
      <ResultBanner banner={banner} />
    </div>
  );
}

/* ------------------------------------------------------------------ Stock */

/** Per item and size: items and boxes in store, and boxes not put away yet (orange). Shared with Stock & desks. */
export function StockSummaryList({ stock }: { stock: StockLine[] }) {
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
