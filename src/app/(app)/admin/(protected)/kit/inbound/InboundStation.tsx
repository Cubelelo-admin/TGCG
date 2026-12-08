"use client";

import { useState } from "react";
import { Button, Card, Checkbox, EmptyState, Icon, SegmentedControl, StatusPill, TextField } from "@/components/ds";
import type { InvItemSetup, InvLocation, StockBoxDetail, StockLine } from "@/lib/inventory";
import { CREATE_ITEMS, ITEM_NAME, SIZES, boxWhat, folderRange, type CreateItem, type Size } from "@/lib/inventory-shared";
import ScanInput, { ResultBanner, alertFrom, type Alert } from "../ScanInput";
import PrintPicker from "../print/PrintPicker";
import { postInventory, usePrintJobs, usePrintStation } from "../inventory-client";
import { buzz, usePoll } from "../expo-client";

type Tab = "create" | "place" | "correct" | "stock";

interface InboundBoard {
  ready: boolean;
  items: InvItemSetup[];
  locations: InvLocation[];
  stock: StockLine[];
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

/**
 * Inbound (role inbound, or an admin), 0046. Create: make stock boxes; their labels print at the chosen print station.
 * Put away: the box (SB-) or BIB folder (BF-), then the location (LOC-); the same two scans move it (choice B).
 * Correct: scan a box, type the counted number and a reason. Stock: what is in store and what waits to be put away.
 * No runner data: codes, items, sizes, BIB ranges and location names only.
 */
export default function InboundStation({ eventId }: { eventId: string }) {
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
          { value: "stock", label: "Stock" },
        ]}
      />
      {tab === "create" && (
        <CreateTab
          key="create"
          eventId={eventId}
          items={board.items}
          station={station}
          onMade={(jobs) => {
            print.add(jobs);
            void refresh();
          }}
        />
      )}
      {tab === "place" && <PlaceTab key="place" eventId={eventId} onPlaced={() => void refresh()} />}
      {tab === "correct" && <CorrectTab key="correct" eventId={eventId} station={station} onReprint={reprint} onSaved={() => void refresh()} />}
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

function CreateTab({
  eventId,
  items,
  station,
  onMade,
}: {
  eventId: string;
  items: InvItemSetup[];
  station: string | null;
  onMade: (jobs: { id: string; ref: string }[]) => void;
}) {
  const [item, setItem] = useState<CreateItem>("tshirt");
  const [size, setSize] = useState<Size | null>(null);
  const [lot, setLot] = useState("");
  const [count, setCount] = useState("1");
  // 0047 (choice M): T-shirt boxes set aside for the expo; corporate packing never takes from them.
  const [forExpo, setForExpo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Alert | null>(null);
  const presets = items.find((i) => i.item === item)?.lotSizes ?? [];
  const l = int(lot);
  const c = int(count);
  const valid = (item !== "tshirt" || size !== null) && l !== null && l >= 1 && l <= 10000 && c !== null && c >= 1 && c <= 200;

  async function make() {
    if (!valid || !station) return;
    setBusy(true);
    const res = await postInventory<{ codes?: string[]; print?: { ok: boolean; message?: string; jobs: { id: string; ref: string }[] } }>({
      action: "stock-create",
      eventId,
      item,
      size: item === "tshirt" ? size : null,
      lot: l,
      count: c,
      forExpo: item === "tshirt" && forExpo,
      station,
    });
    setBusy(false);
    if (!res.ok) {
      buzzFor(false);
      setBanner(alertFrom(false, res.message ?? "Try again"));
      return;
    }
    const sent = res.print;
    onMade(sent?.ok ? sent.jobs : []);
    if (sent && !sent.ok) {
      // The boxes are made; only the labels didn't go. Reprint each from Correct.
      setBanner({ tone: "warn", title: res.message ?? "Boxes made", text: `Labels not sent: ${sent.message ?? "try again"}. Reprint from Correct.` });
    } else {
      setBanner({ tone: "done", title: res.message ?? "Boxes made", text: `Printing on ${station}` });
    }
  }

  return (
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
            <div className="mt-3">
              <Checkbox label="For expo" checked={forExpo} disabled={busy} onChange={setForExpo} />
              <p className="mt-1 text-12 text-ink-muted">Set aside for the expo: corporate packing won&apos;t take from these boxes.</p>
            </div>
          </div>
        )}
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
        <TextField label="How many boxes" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} className="w-40" />
        <Button variant="dark" onClick={make} disabled={busy || !valid || !station} className="h-12! self-stretch text-16!">
          <Icon name="box" size={18} />
          {!station
            ? "Pick a print station first"
            : busy
              ? "Making…"
              : `Make ${c ?? "?"} ${c === 1 ? "box" : "boxes"} of ${l ?? "?"}${item === "tshirt" && forExpo ? " for the expo" : ""}`}
        </Button>
        {item === "tshirt" && size === null && <p className="-mt-2 text-12 text-ink-muted">Pick the T-shirt size.</p>}
        <ResultBanner banner={banner} />
      </div>
    </Card>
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
  station,
  onReprint,
  onSaved,
}: {
  eventId: string;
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

  /** 0047 (choice M): set a T-shirt box aside for the expo, or let corporate packing use it too. */
  async function setExpo(on: boolean) {
    if (!box) return;
    setBusy(true);
    const res = await postInventory({ action: "stock-expo", eventId, box: box.code, forExpo: on });
    if (res.ok) {
      onSaved();
      const again = await postInventory<{ box?: StockBoxDetail }>({ action: "stock-lookup", eventId, code: box.code });
      if (again.ok && again.box) setBox(again.box);
    }
    setBusy(false);
    buzzFor(res.ok);
    setBanner(alertFrom(res.ok, res.message ?? (res.ok ? "Saved" : "Try again")));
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
              {box.item === "tshirt" && box.status === "stock" && (
                <p className="mt-2">
                  <StatusPill tone={box.forExpo ? "warning" : "pending"}>{box.forExpo ? "For expo" : "Corporate too"}</StatusPill>
                </p>
              )}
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
          {box.item === "tshirt" && box.status === "stock" && (
            <Button className="mt-4 mr-2" disabled={busy} onClick={() => void setExpo(!box.forExpo)}>
              <Icon name="package" size={16} />
              {box.forExpo ? "Use for corporate too" : "Set aside for expo"}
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
            {s.expoQty > 0 && (
              <span className="text-ink">
                {" "}
                · of which <span className="font-semibold tabular-nums">{s.expoQty.toLocaleString("en-IN")}</span> for expo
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
