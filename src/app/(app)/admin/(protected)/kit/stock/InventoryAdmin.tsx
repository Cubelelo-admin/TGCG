"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Card, Checkbox, EmptyState, Icon, SegmentedControl, StatusPill, TextArea, TextField, buttonClass, type StatusTone } from "@/components/ds";
import type { BibFolder, InvItemSetup, InvLocation, InvZone, StockLine, TshirtCode, ZoneSize } from "@/lib/inventory";
import { ITEM_NAME, SIZES, fmt, retailState, type PrintKind, type RetailBoard, type RetailStateKind, type Size } from "@/lib/inventory-shared";
import ScanInput, { ResultBanner, alertFrom, type Alert } from "../ScanInput";
import PrintPicker from "../print/PrintPicker";
import { StockSummaryList } from "../inbound/InboundStation";
import { postInventory, usePrintJobs, usePrintStation } from "../inventory-client";

export interface InventorySetup {
  /** false until migration 0046 is applied. */
  ready: boolean;
  items: InvItemSetup[];
  codes: TshirtCode[];
  /** 0049: the learned SUPERHERO BIB code, null = not learned yet. */
  heroCode: string | null;
  locations: InvLocation[];
  zones: InvZone[];
  folders: BibFolder[];
  folderSize: number;
  stock: StockLine[];
}

/** A whole number from a text field, or null when it isn't one. */
const int = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);
/** A number (decimals allowed) from a text field, or null. */
const num = (v: string) => (/^\d+(\.\d+)?$/.test(v.trim()) ? Number(v.trim()) : null);
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

type Send = (kind: PrintKind, refs: string[]) => Promise<Alert>;

/**
 * Stock & desks, inventory part (0046): items and lot sizes, T-shirt codes, locations, zones, BIB folders and the
 * stock box summary. Labels go to the admin's own print station (remembered in this browser) or print on A4 / A6
 * from the Labels page. Every card refreshes the whole setup after a change (inv-setup). The Retail card (0050) keeps
 * its own board (retail-board); null = migration 0050 not applied.
 */
export default function InventoryAdmin({ eventId, initial, retail }: { eventId: string; initial: InventorySetup; retail: RetailBoard | null }) {
  const [setup, setSetup] = useState(initial);
  const print = usePrintJobs(eventId);
  const [station] = usePrintStation();

  async function reload() {
    const res = await postInventory<{ setup?: InventorySetup }>({ action: "inv-setup", eventId });
    if (res.ok && res.setup) setSetup(res.setup);
  }

  /** Runs one action, shows its answer, and reloads the setup on ok. */
  async function run(body: Record<string, unknown>): Promise<{ alert: Alert; ok: boolean; codes: string[] }> {
    const res = await postInventory<{ codes?: string[] }>({ eventId, ...body });
    if (res.ok) await reload();
    return { alert: alertFrom(res.ok, res.message ?? (res.ok ? "Done" : "Failed")), ok: res.ok, codes: res.codes ?? [] };
  }

  const send: Send = async (kind, refs) => {
    if (!station) return { tone: "warn", title: "Pick a print station first", text: "Or print an A4 sheet from the Labels page." };
    if (refs.length === 0) return { tone: "warn", title: "Nothing to print" };
    const res = await postInventory<{ jobs?: { id: string; ref: string }[] }>({ action: "print-send", eventId, station, kind, refs });
    if (res.ok && res.jobs) print.add(res.jobs);
    return alertFrom(res.ok, res.message ?? (res.ok ? "Sent" : "Try again"));
  };

  if (!setup.ready) {
    return (
      <Card title="Inventory" className="mb-4">
        <EmptyState title="Run migration 0046 first: the inventory tables aren't in the database yet." />
      </Card>
    );
  }

  return (
    <div className="mb-6 flex flex-col gap-4">
      <PrintPicker eventId={eventId} jobs={print.jobs} now={print.now} className="max-w-xl" />
      <ItemsCard items={setup.items} run={run} />
      <RetailCard eventId={eventId} initial={retail} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <CodesCard codes={setup.codes} heroCode={setup.heroCode} run={run} />
        <StockCard stock={setup.stock} />
      </div>
      <LocationsCard locations={setup.locations} run={run} send={send} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <ZonesCard zones={setup.zones} run={run} send={send} />
        <FoldersCard folders={setup.folders} folderSize={setup.folderSize} run={run} send={send} />
      </div>
    </div>
  );
}

type Run = (body: Record<string, unknown>) => Promise<{ alert: Alert; ok: boolean; codes: string[] }>;

/** Print all / A4 sheet / A6 labels, for one label kind. */
function PrintActions({ kind, type, refs, send, setAlert }: { kind: PrintKind; type: string; refs: string[]; send: Send; setAlert: (a: Alert) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size="sm"
        disabled={busy || refs.length === 0}
        onClick={async () => {
          setBusy(true);
          setAlert(await send(kind, refs));
          setBusy(false);
        }}
      >
        <Icon name="print" size={14} />
        Print {refs.length === 1 ? "1 label" : `${refs.length} labels`}
      </Button>
      <Link href={`/admin/kit/labels?type=${type}&format=a4`} className={buttonClass({ variant: "outline", size: "sm" })}>
        A4 sheet
      </Link>
      <Link href={`/admin/kit/labels?type=${type}&format=a6`} className={buttonClass({ variant: "outline", size: "sm" })}>
        A6 labels
      </Link>
    </div>
  );
}

/** A small print button on one row. */
function RowPrint({ kind, code, send, setAlert }: { kind: PrintKind; code: string; send: Send; setAlert: (a: Alert) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      aria-label={`Print ${code}`}
      title={`Print ${code}`}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        setAlert(await send(kind, [code]));
        setBusy(false);
      }}
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-4 border border-line text-ink-secondary hover:bg-surface-secondary disabled:opacity-50"
    >
      <Icon name="print" size={14} />
    </button>
  );
}

/* ------------------------------------------------------------------ Items */

function ItemsCard({ items, run }: { items: InvItemSetup[]; run: Run }) {
  return (
    <Card title="Items">
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
        Lot sizes are the box sizes inbound is offered (any other number can still be typed). Weighing lets a picker count an item by
        weight (Part 2): unit weight is one item in grams; the tolerance is how far the weighed count may be off. T-shirts and BIBs are
        scanned and SUPERHERO BIBs counted: none of them is weighed.
      </p>
      <ul className="divide-y divide-line-secondary">
        {items.map((it) => (
          <ItemRow key={it.item} item={it} run={run} />
        ))}
      </ul>
    </Card>
  );
}

function ItemRow({ item, run }: { item: InvItemSetup; run: Run }) {
  const [lots, setLots] = useState(item.lotSizes.join(", "));
  const [weigh, setWeigh] = useState(item.weigh);
  const [unit, setUnit] = useState(item.unitG === null ? "" : String(item.unitG));
  const [tol, setTol] = useState(String(item.tolerancePct));
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<Alert | null>(null);
  // Never weighed: T-shirts and BIBs are scanned, SUPERHERO BIBs counted (0049; kit_inv_item_save refuses it too).
  const coded = item.item === "tshirt" || item.item === "bib" || item.item === "superhero";
  const parts = lots.split(/[\s,]+/).filter(Boolean);
  const lotNums = parts.map(int);
  const lotsOk = lotNums.every((n) => n !== null);
  const t = num(tol);
  const u = num(unit);

  async function save() {
    if (!lotsOk) {
      setAlert({ tone: "error", title: "Lot sizes are whole numbers, separated by commas" });
      return;
    }
    if (t === null) {
      setAlert({ tone: "error", title: "Type the tolerance in %" });
      return;
    }
    setBusy(true);
    const res = await run({ action: "item-save", item: item.item, lotSizes: lotNums, weigh, unitG: u, tolerancePct: t });
    setBusy(false);
    setAlert(res.alert);
  }

  return (
    <li className="py-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
        <p className="w-32 shrink-0 text-16 font-semibold text-ink lg:pb-2">{item.name}</p>
        <TextField label="Lot sizes" placeholder="e.g. 50, 100" value={lots} onChange={(e) => setLots(e.target.value)} className="lg:w-48" />
        <div className="lg:pb-2">
          <Checkbox
            label="Weigh"
            checked={weigh && !coded}
            disabled={coded}
            onChange={(v) => setWeigh(v)}
            ariaLabel={`Weigh ${item.name}`}
          />
        </div>
        <TextField
          label="Unit weight (g)"
          inputMode="decimal"
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
          disabled={coded}
          className="lg:w-32"
        />
        <TextField label="Tolerance (%)" inputMode="decimal" value={tol} onChange={(e) => setTol(e.target.value)} disabled={coded} className="lg:w-28" />
        <Button variant="dark" onClick={save} disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
      </div>
      <ResultBanner banner={alert} className="mt-2" />
    </li>
  );
}

/* ----------------------------------------------------------------- Retail */

/** Short orange, Met green, over grey; no need is plain text. */
const STATE_TONE: Record<Exclude<RetailStateKind, "none">, StatusTone> = { short: "warning", met: "active", over: "pending" };

/**
 * The expo's need against Retail stock (0050, choices B and C): one row per item and T-shirt size. The kit row's
 * Retail is the kits made. Spare % (0 to 50) saves on its own (retail-spare); moving a box is on the inbound screen.
 */
function RetailCard({ eventId, initial }: { eventId: string; initial: RetailBoard | null }) {
  const [board, setBoard] = useState(initial);
  const [spare, setSpare] = useState(initial ? String(initial.sparePct) : "5");
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<Alert | null>(null);
  const pct = int(spare);

  if (!board) {
    return (
      <Card title="Retail">
        <EmptyState title="Run migration 0050 first: the Retail need isn't in the database yet." />
      </Card>
    );
  }

  async function save() {
    setBusy(true);
    const res = await postInventory({ action: "retail-spare", eventId, pct });
    if (res.ok) {
      const fresh = await postInventory<{ retail?: RetailBoard | null }>({ action: "retail-board", eventId });
      if (fresh.ok && fresh.retail) setBoard(fresh.retail);
    }
    setBusy(false);
    setAlert(alertFrom(res.ok, res.message ?? (res.ok ? "Saved" : "Try again")));
  }

  return (
    <Card title="Retail">
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
        Retail for the expo: the expo runners&apos; kits plus {board.sparePct}% spare. Inbound marks new boxes Retail until the need is
        met.
      </p>
      {board.rows.length === 0 ? (
        <p className="text-14 text-ink-muted">No expo runners and no stock boxes yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-14">
            <thead>
              <tr className="border-b border-line text-12 font-medium text-ink-tertiary">
                <th className="py-2 pr-3 font-medium">Item</th>
                <th className="py-2 pr-3 text-right font-medium">Expo runners</th>
                <th className="py-2 pr-3 text-right font-medium">Need</th>
                <th className="py-2 pr-3 text-right font-medium">Retail</th>
                <th className="py-2 pr-3 text-right font-medium">Corporate</th>
                <th className="py-2 font-medium">State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-secondary">
              {board.rows.map((r) => {
                const st = retailState(r);
                const kit = r.item === "kit";
                return (
                  <tr key={`${r.item}-${r.size ?? ""}`}>
                    <td className="py-2 pr-3 font-medium text-ink">
                      {ITEM_NAME[r.item] ?? r.item}
                      {r.size ? ` ${r.size}` : ""}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums text-ink-secondary">{fmt(r.runners)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-ink">{fmt(r.need)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-ink">{kit ? `${fmt(r.have)} made` : fmt(r.have)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-ink-secondary">{kit ? "" : fmt(r.corporateLeft)}</td>
                    <td className="py-2">
                      {st.kind === "none" ? <span className="text-ink-muted">{st.text}</span> : <StatusPill tone={STATE_TONE[st.kind]}>{st.text}</StatusPill>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {board.noSize > 0 && (
        <p className="mt-3 text-14 font-semibold text-[#B54708]">
          {board.noSize === 1 ? "1 expo runner has" : `${fmt(board.noSize)} expo runners have`} no T-shirt size yet
        </p>
      )}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <TextField label="Spare %" inputMode="numeric" value={spare} onChange={(e) => setSpare(e.target.value)} className="sm:w-28" />
        <Button variant="dark" onClick={save} disabled={busy || pct === null || pct === board.sparePct}>
          {busy ? "Saving…" : "Save"}
        </Button>
      </div>
      <ResultBanner banner={alert} className="mt-3" />
      <p className="mt-3 text-14 text-ink-tertiary">Move a box between Retail and Corporate on the inbound screen, Correct tab.</p>
    </Card>
  );
}

/* ---------------------------------------------------------- T-shirt codes */

function CodesCard({ codes, heroCode, run }: { codes: TshirtCode[]; heroCode: string | null; run: Run }) {
  const [size, setSize] = useState<Size>("M");
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<Alert | null>(null);
  const [heroAlert, setHeroAlert] = useState<Alert | null>(null);

  async function learn(code: string) {
    setBusy(true);
    const res = await run({ action: "tshirt-learn", size, code });
    setBusy(false);
    setAlert(res.alert);
  }

  async function learnHero(code: string) {
    setBusy(true);
    const res = await run({ action: "hero-learn", code });
    setBusy(false);
    setHeroAlert(res.alert);
  }

  return (
    <Card title="Item codes">
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
        Every shirt of a size carries the same QR. Pick the size, then scan one sample shirt of it (a USB scanner, the camera, or type it).
      </p>
      <div className="overflow-x-auto">
        <SegmentedControl size="md" ariaLabel="Size to learn" value={size} onChange={setSize} options={SIZES.map((s) => ({ value: s, label: s }))} />
      </div>
      <div className="mt-3">
        <ScanInput label={`Scan a size ${size} shirt`} onScan={learn} disabled={busy} />
      </div>
      <ResultBanner banner={alert} className="mt-3" />
      <ul className="mt-3 divide-y divide-line-secondary">
        {codes.map((c) => (
          <li key={c.size} className="flex items-center gap-3 py-2 text-14">
            <span className="w-12 shrink-0 font-semibold text-ink">{c.size}</span>
            {c.code ? (
              <>
                <span className="min-w-0 flex-1 truncate font-mono text-ink" title={c.code}>
                  {c.code}
                </span>
                <span className="shrink-0 text-12 text-ink-tertiary">{c.learnedAt ? when(c.learnedAt) : ""}</span>
              </>
            ) : (
              <span className="flex-1 text-ink-muted">not learned</span>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-5 border-t border-line-secondary pt-4">
        <p className="text-16 font-semibold text-ink">SUPERHERO BIB code</p>
        <p className="mt-1 mb-3 text-14 text-ink-tertiary">
          Every child runner&apos;s SUPERHERO BIB carries the same barcode. Scan one; the desk then scans it once for each child.
        </p>
        <p className="mb-3 text-14">
          {heroCode ? (
            <span className="font-mono text-ink" title={heroCode}>
              {heroCode}
            </span>
          ) : (
            <span className="text-ink-muted">Not learned yet</span>
          )}
        </p>
        <ScanInput label={heroCode ? "Scan a SUPERHERO BIB to replace the code" : "Scan a SUPERHERO BIB"} onScan={learnHero} disabled={busy} />
        <ResultBanner banner={heroAlert} className="mt-3" />
      </div>
    </Card>
  );
}

/* -------------------------------------------------------------- Locations */

function LocationsCard({ locations, run, send }: { locations: InvLocation[]; run: Run; send: Send }) {
  const [names, setNames] = useState("");
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<Alert | null>(null);
  const list = names.split("\n").map((n) => n.trim()).filter(Boolean);

  async function add() {
    setBusy(true);
    const res = await run({ action: "locations-add", names: list });
    setBusy(false);
    setAlert(res.alert);
    if (res.ok) setNames("");
  }

  return (
    <Card title="Locations" actions={<PrintActions kind="location" type="locations" refs={locations.map((l) => l.code)} send={send} setAlert={setAlert} />}>
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
        Where stock is kept, e.g. &ldquo;Rack A · Shelf 2&rdquo;. Each gets a code (LOC-0001) and a QR label. Inbound scans the box, then the
        location. A location can&apos;t be renamed: a wrong one is simply not used.
      </p>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
        <TextArea
          label="New locations, one per line"
          rows={3}
          value={names}
          onChange={(e) => setNames(e.target.value)}
          placeholder={"Rack A · Shelf 1\nRack A · Shelf 2"}
          className="lg:w-96"
        />
        <Button variant="dark" onClick={add} disabled={busy || list.length === 0}>
          <Icon name="plus" size={16} />
          {busy ? "Adding…" : list.length > 1 ? `Add ${list.length} locations` : "Add location"}
        </Button>
      </div>
      <ResultBanner banner={alert} className="mt-3" />
      {locations.length === 0 ? (
        <p className="mt-4 text-14 text-ink-muted">No locations yet.</p>
      ) : (
        <ul className="mt-4 grid grid-cols-1 gap-x-6 divide-y divide-line-secondary md:grid-cols-2 md:divide-y-0">
          {locations.map((l) => (
            <li key={l.code} className="flex items-center gap-3 border-line-secondary py-2 text-14 md:border-b">
              <span className="w-20 shrink-0 font-mono text-ink-secondary">{l.code}</span>
              <span className="min-w-0 flex-1 truncate font-medium text-ink">{l.name}</span>
              <span className="shrink-0 text-12 text-ink-tertiary">
                {l.boxes === 1 ? "1 box" : `${l.boxes} boxes`}
                {l.folders > 0 ? ` · ${l.folders === 1 ? "1 folder" : `${l.folders} folders`}` : ""}
              </span>
              <RowPrint kind="location" code={l.code} send={send} setAlert={setAlert} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ Zones */

const ZONE_SIZES: { value: ZoneSize; label: string }[] = [
  { value: "large", label: "Large" },
  { value: "medium", label: "Medium" },
  { value: "small", label: "Small" },
];

function ZonesCard({ zones, run, send }: { zones: InvZone[]; run: Run; send: Send }) {
  const [count, setCount] = useState("4");
  const [tag, setTag] = useState<ZoneSize>("large");
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<Alert | null>(null);
  const n = int(count);

  async function add() {
    setBusy(true);
    const res = await run({ action: "zones-add", count: n, sizeTag: tag });
    setBusy(false);
    setAlert(res.alert);
  }

  return (
    <Card title="Zones">
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
        Where finished order boxes wait for handover (Part 2). Numbered on from the highest (Z-01, Z-02…).
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
        <TextField label="How many" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} className="sm:w-28" />
        <div>
          <p className="mb-1.5 text-14 font-medium text-ink-secondary">Size</p>
          <SegmentedControl size="md" ariaLabel="Zone size" value={tag} onChange={setTag} options={ZONE_SIZES} />
        </div>
        <Button variant="dark" onClick={add} disabled={busy || n === null || n < 1 || n > 50}>
          <Icon name="plus" size={16} />
          {busy ? "Adding…" : `Add ${n ?? ""} ${n === 1 ? "zone" : "zones"}`}
        </Button>
      </div>
      <ResultBanner banner={alert} className="mt-3" />
      <div className="mt-4">
        <PrintActions kind="zone" type="zones" refs={zones.map((z) => z.code)} send={send} setAlert={setAlert} />
      </div>
      {zones.length === 0 ? (
        <p className="mt-4 text-14 text-ink-muted">No zones yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line-secondary">
          {zones.map((z) => (
            <li key={z.code} className="flex items-center gap-3 py-2 text-14">
              <span className="w-16 shrink-0 font-mono font-semibold text-ink">{z.code}</span>
              <span className="min-w-0 flex-1 capitalize text-ink-secondary">{z.sizeTag}</span>
              {z.orderCode && <StatusPill tone="info">{z.orderCode}</StatusPill>}
              <RowPrint kind="zone" code={z.code} send={send} setAlert={setAlert} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------ BIB folders */

function FoldersCard({ folders, folderSize, run, send }: { folders: BibFolder[]; folderSize: number; run: Run; send: Send }) {
  const [size, setSize] = useState(String(folderSize));
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<Alert | null>(null);
  const n = int(size);
  const away = folders.filter((f) => f.location).length;

  async function save() {
    setBusy(true);
    const res = await run({ action: "folder-size", size: n });
    setBusy(false);
    setAlert(res.alert);
  }

  return (
    <Card title="BIB folders">
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
        BIBs stay in folders of a number range. Each folder gets a QR label and a location, put away like a stock box. Reprint after
        registrations close: a folder appears once a paid runner&apos;s BIB is in it.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <TextField label="Numbers per folder" inputMode="numeric" value={size} onChange={(e) => setSize(e.target.value)} className="sm:w-40" />
        <Button variant="dark" onClick={save} disabled={busy || n === null || n === folderSize}>
          {busy ? "Saving…" : "Save"}
        </Button>
      </div>
      <ResultBanner banner={alert} className="mt-3" />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-14 text-ink-secondary">
          {folders.length === 1 ? "1 folder" : `${folders.length} folders`} · {away} put away
        </p>
        <PrintActions kind="bib_folder" type="folders" refs={folders.map((f) => f.code)} send={send} setAlert={setAlert} />
      </div>
      {folders.length === 0 ? (
        <p className="mt-4 text-14 text-ink-muted">No folders yet: none of the paid runners has a BIB.</p>
      ) : (
        <ul className="mt-3 max-h-[480px] divide-y divide-line-secondary overflow-y-auto">
          {folders.map((f) => (
            <li key={f.code} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-14">
              <span className="w-36 shrink-0 font-semibold text-ink">{f.range}</span>
              <span className="min-w-0 flex-1 truncate text-ink-tertiary" title={f.category ?? undefined}>
                {f.expo} expo · {f.corporate} corporate
                {f.category ? ` · ${f.category}` : ""}
              </span>
              {f.location ? (
                <span className="shrink-0 text-ink-secondary">{f.location}</span>
              ) : (
                <StatusPill tone="warning">not put away</StatusPill>
              )}
              <RowPrint kind="bib_folder" code={f.code} send={send} setAlert={setAlert} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------ Stock boxes */

function StockCard({ stock }: { stock: StockLine[] }) {
  return (
    <Card
      title="Stock boxes"
      actions={
        <Link href="/v?as=inbound" className={buttonClass({ variant: "outline", size: "sm" })}>
          <Icon name="external" size={14} />
          Inbound screen
        </Link>
      }
    >
      <StockSummaryList stock={stock} />
      <div className="mt-3">
        <Link href="/admin/kit/labels?type=stockboxes&format=a6" className="text-14 text-link underline decoration-dashed underline-offset-4">
          Labels of the boxes not put away
        </Link>
      </div>
    </Card>
  );
}
