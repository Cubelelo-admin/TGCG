"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Icon, Modal, SearchInput, SegmentedControl, Select, StatusPill, TextArea, TextField } from "@/components/ds";
import type { BibBox, BibFolder, BoxEvent, InvLocation, InvZone, StoreBox, Unfiled, ZoneSize } from "@/lib/inventory";
import { codeSort, fileSeries, lastSeries, locationFixed } from "@/lib/codes";
import { ITEM_NAME, fmt, type PrintKind } from "@/lib/inventory-shared";
import { postInventory } from "../kit/inventory-client";
import { usePoll } from "../kit/expo-client";
import { ResultBanner } from "../kit/ScanInput";
import { inventoryHref, type ListKey } from "./tabs";
import { int, useAction, type Action } from "./useAction";
import { PrintActions, RowPrint, useInventoryPrint } from "./print";
import { PlainTable, TD } from "./ui";

/**
 * Storage (spec 4.4): Locations, Zones and BIB files, one card at a time (the list is in the URL; the switch
 * swaps at once, all three are loaded). Each card prints its labels to the station or as A4 / A6, and adds behind a
 * button. Codes, ranges and counts only. Since 0063 (docs/short-codes-design.md): a location's code is its name
 * (TSHIRT-M, BIB…; 0069: the item locations are fixed, others renamable), zones are numbered per row (ZA-1), and BIB files go into BIB boxes (BIB-1…), which go
 * to a location: the BIB files view has a BIB boxes card under it. 0065 (docs/superhero-files-plan.md choice G): BIB
 * files are series FA-1…, filled on Inbound → Fill a file; the card lists the filled files, the BIBs not in a file yet,
 * and the files per series beside the folder size.
 */
export default function StorageTab({
  eventId,
  list,
  locations,
  zones,
  folders,
  bibBoxes,
  folderSize,
  perSeries,
  series,
  unfiled,
  boxes,
}: {
  eventId: string;
  list: ListKey;
  locations: InvLocation[];
  zones: InvZone[];
  folders: BibFolder[];
  bibBoxes: BibBox[];
  folderSize: number;
  perSeries: number;
  /** 0069: how many series of files (5 = FA–FE); 26 = any. */
  series: number;
  unfiled: Unfiled[];
  /** Every stock box with something in it: a location opens to its boxes. */
  boxes: StoreBox[];
}) {
  const [shown, setShown] = useState<ListKey>(list);
  // Locations show running stock: reload every 30 s while it is in front (volunteers put boxes away on their phones).
  const router = useRouter();
  usePoll(async () => router.refresh(), 30_000, shown === "locations");
  const options: { value: ListKey; label: string }[] = [
    { value: "locations", label: `Locations ${locations.length}` },
    { value: "zones", label: `Zones ${zones.length}` },
    { value: "folders", label: `BIB files ${series < 26 ? series * perSeries : folders.length}` },
  ];
  return (
    <div className="flex flex-col gap-4">
      <SegmentedControl
        size="md"
        ariaLabel="Storage"
        className="self-start"
        value={shown}
        onChange={(v) => {
          setShown(v);
          window.history.replaceState(null, "", inventoryHref("storage", v));
        }}
        options={options}
      />
      {shown === "locations" && <LocationsCard eventId={eventId} locations={locations} boxes={boxes} bibBoxes={bibBoxes} folders={folders} />}
      {shown === "zones" && <ZonesCard eventId={eventId} zones={zones} />}
      {shown === "folders" && (
        <>
          <FoldersCard
            eventId={eventId}
            folders={folders}
            bibBoxes={bibBoxes}
            folderSize={folderSize}
            perSeries={perSeries}
            series={series}
            unfiled={unfiled}
          />
          <BibBoxesCard boxes={bibBoxes} />
        </>
      )}
    </div>
  );
}

/** A list's card: title, help, print buttons and the add button in the header; the add panel above the table. */
function ListCard({
  title,
  help,
  kind,
  type,
  refs,
  addLabel,
  addDark = true,
  action,
  renderAdd,
  children,
}: {
  title: string;
  help: ReactNode;
  kind: PrintKind;
  type: string;
  refs: string[];
  addLabel: ReactNode;
  addDark?: boolean;
  action: Action;
  renderAdd: (close: () => void) => ReactNode;
  children: ReactNode;
}) {
  const [adding, setAdding] = useState(false);
  // View on Inventory (0058): no add panel (the print buttons hide themselves through the same context).
  const { readOnly } = useInventoryPrint();
  return (
    <Card
      title={title}
      actions={
        <>
          <PrintActions kind={kind} type={type} refs={refs} setAlert={action.setAlert} />
          {!readOnly && !adding && (
            <Button
              size="sm"
              variant={addDark ? "dark" : "outline"}
              onClick={() => {
                action.setAlert(null);
                setAdding(true);
              }}
            >
              {addLabel}
            </Button>
          )}
        </>
      }
    >
      <div className="-mt-2 mb-4 text-14 text-ink-tertiary">{help}</div>
      {adding && !readOnly && <div className="mb-4 rounded-8 border border-line-secondary bg-surface-secondary p-4">{renderAdd(() => setAdding(false))}</div>}
      <ResultBanner banner={action.alert} className="mb-3" />
      {children}
    </Card>
  );
}

/* -------------------------------------------------------------- Locations */

const holds = (l: InvLocation) => {
  const parts = [
    l.boxes > 0 ? (l.boxes === 1 ? "1 box" : `${l.boxes} boxes`) : "",
    l.bibBoxes > 0 ? (l.bibBoxes === 1 ? "1 BIB box" : `${l.bibBoxes} BIB boxes`) : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Empty";
};

function LocationsCard({
  eventId,
  locations,
  boxes,
  bibBoxes,
  folders,
}: {
  eventId: string;
  locations: InvLocation[];
  boxes: StoreBox[];
  bibBoxes: BibBox[];
  folders: BibFolder[];
}) {
  const action = useAction("inventory");
  const { readOnly } = useInventoryPrint();
  const [renaming, setRenaming] = useState<string | null>(null);
  // Open locations (their boxes show under them; "" = Not put away), and the box search.
  const [open, setOpen] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const toggle = (code: string) => setOpen((o) => (o.includes(code) ? o.filter((c) => c !== code) : [...o, code]));
  const at = (code: string | null) => boxes.filter((b) => b.location === code);
  const waiting = at(null);
  const bibWaiting = bibBoxes.filter((b) => !b.location);
  const waitingCount = waiting.length + bibWaiting.length;
  const q = query.trim().toUpperCase();
  const fileHolds = new Map(folders.map((f) => [f.code, f.holds]));
  return (
    <ListCard
      title="Locations"
      help={
        <>
          Where stock is kept, by what it holds: TSHIRT-XS … TSHIRT-XXXL, BOTTLE, BIB, CLIP, NAPKIN, BAG, KIT, KIT-PREP. The
          code is the name and is printed big on the label. Each box goes to its own: a T-shirt box to its size, a Retail
          bag, bottle, napkin or clip box to KIT-PREP (kits are made there), a Corporate one to BAG, BOTTLE, NAPKIN or CLIP,
          a BIB box to BIB (BIB files go into a BIB box first); put away refuses any other. Those keep their names; rename
          another one and reprint its label.
        </>
      }
      kind="location"
      type="locations"
      refs={locations.map((l) => l.code)}
      action={action}
      addLabel={
        <>
          <Icon name="plus" size={14} />
          Add locations
        </>
      }
      renderAdd={(close) => <AddLocations eventId={eventId} action={action} close={close} />}
    >
      <SearchInput
        className="mb-3 max-w-xs"
        placeholder="Find a box (T-L-11, BG-4, BIB-2)"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Find a box"
      />
      {q ? (
        <FoundBoxes eventId={eventId} q={q} boxes={boxes} bibBoxes={bibBoxes} fileHolds={fileHolds} />
      ) : locations.length === 0 ? (
        <p className="text-14 text-ink-muted">No locations yet.</p>
      ) : (
        <PlainTable head={["Location", "Holds", ""]} right={[2]}>
          {locations.map((l) => {
            const here = at(l.code);
            const bibHere = bibBoxes.filter((b) => b.location === l.code);
            const isOpen = open.includes(l.code);
            const canOpen = here.length > 0 || bibHere.length > 0;
            return [
            <tr key={l.code}>
              <td className={`${TD} font-semibold text-ink`}>
                {canOpen ? (
                  <button type="button" className="inline-flex items-center gap-1 text-left" aria-expanded={isOpen} onClick={() => toggle(l.code)}>
                    <Icon name={isOpen ? "chevronDown" : "chevronRight"} size={16} className="text-ink-tertiary" />
                    {l.code}
                  </button>
                ) : (
                  <span className="pl-5">{l.code}</span>
                )}
              </td>
              <td className={`${TD} text-ink-secondary`}>
                {holds(l)}
                {here.length > 0 && <span className="block text-12 text-ink-tertiary">{totals(here)}</span>}
              </td>
              <td className={`${TD} text-right`}>
                <span className="inline-flex items-center gap-2">
                  {!readOnly && !locationFixed(l.code) && (
                    <Button
                      size="sm"
                      onClick={() => {
                        action.setAlert(null);
                        setRenaming(l.code);
                      }}
                    >
                      Rename
                    </Button>
                  )}
                  <RowPrint kind="location" code={l.code} setAlert={action.setAlert} />
                </span>
              </td>
            </tr>,
            isOpen && (
              <tr key={`${l.code}-open`}>
                <td colSpan={3} className="bg-surface-secondary px-3 py-3">
                  {here.length > 0 && <BoxTable eventId={eventId} boxes={here} />}
                  {bibHere.length > 0 && <BibBoxTable eventId={eventId} boxes={bibHere} fileHolds={fileHolds} />}
                </td>
              </tr>
            ),
            ];
          })}
          {waitingCount > 0 && [
            <tr key="waiting">
              <td className={`${TD} font-semibold text-ink`}>
                <button type="button" className="inline-flex items-center gap-1 text-left" aria-expanded={open.includes("")} onClick={() => toggle("")}>
                  <Icon name={open.includes("") ? "chevronDown" : "chevronRight"} size={16} className="text-ink-tertiary" />
                  Not put away
                </button>
              </td>
              <td className={`${TD} text-ink-secondary`}>
                <StatusPill tone="warning">{waitingCount === 1 ? "1 box" : `${waitingCount} boxes`}</StatusPill>
                <span className="block text-12 text-ink-tertiary">
                  {[totals(waiting), bibWaiting.length > 0 ? `${bibWaiting.length} BIB ${bibWaiting.length === 1 ? "box" : "boxes"}` : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </td>
              <td className={TD} />
            </tr>,
            open.includes("") && (
              <tr key="waiting-open">
                <td colSpan={3} className="bg-surface-secondary px-3 py-3">
                  {waiting.length > 0 && <BoxTable eventId={eventId} boxes={waiting} />}
                  {bibWaiting.length > 0 && <BibBoxTable eventId={eventId} boxes={bibWaiting} fileHolds={fileHolds} />}
                </td>
              </tr>
            ),
          ]}
        </PlainTable>
      )}
      {renaming && !readOnly && (
        <RenameLocation eventId={eventId} code={renaming} action={action} close={() => setRenaming(null)} />
      )}
    </ListCard>
  );
}

/* ---------------------------------------------------- What is in a location */

/** "16 Dec, 15:52", India time. */
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

/** "1,716 Bag · 970 T-shirt L": what the boxes hold now, per item and size. */
function totals(boxes: StoreBox[]): string {
  const by = new Map<string, number>();
  for (const b of boxes) {
    const k = `${ITEM_NAME[b.item] ?? b.item}${b.size ? ` ${b.size}` : ""}`;
    by.set(k, (by.get(k) ?? 0) + b.qtyLeft);
  }
  return [...by].map(([k, n]) => `${fmt(n)} ${k}`).join(" · ");
}

const ACTION_WORD: Record<string, string> = {
  "stock-create": "Made",
  "put-away": "Put away",
  move: "Moved",
  "stock-correct": "Count corrected",
  "stock-retail": "Retail / Corporate",
  "file-fill": "Filled",
};

/** A box's history, read when it is opened. */
function BoxHistory({ eventId, code }: { eventId: string; code: string }) {
  const [events, setEvents] = useState<BoxEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void postInventory<{ events?: BoxEvent[] }>({ action: "box-history", eventId, code }).then((res) => {
      if (!live) return;
      if (res.ok && res.events) setEvents(res.events);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [eventId, code]);
  if (failed) return <p className="text-12 text-ink-muted">Couldn&apos;t read its history.</p>;
  if (!events) return <p className="text-12 text-ink-muted">Loading history…</p>;
  if (events.length === 0) return <p className="text-12 text-ink-muted">No history.</p>;
  return (
    <ul className="flex flex-col gap-1">
      {events.map((e, i) => (
        <li key={i} className="text-12 text-ink-secondary">
          <span className="tabular-nums text-ink-tertiary">{when(e.at)}</span> ·{" "}
          <span className="font-medium text-ink">{ACTION_WORD[e.action] ?? e.action}</span>
          {e.detail ? ` · ${e.detail}` : ""}
          {e.by ? <span className="text-ink-tertiary"> · {e.by}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** Stock boxes: what is in each now; a box opens to its history. */
function BoxTable({ eventId, boxes, showWhere = false }: { eventId: string; boxes: StoreBox[]; showWhere?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[480px] text-left text-14">
        <thead>
          <tr className="border-b border-line text-12 text-ink-tertiary">
            <th className="py-1.5 pr-3 font-medium">Box</th>
            <th className="py-1.5 pr-3 font-medium">Holds</th>
            <th className="py-1.5 pr-3 text-right font-medium">Left</th>
            <th className="py-1.5 pr-3 font-medium">{showWhere ? "Where" : "Put away"}</th>
            <th className="py-1.5 font-medium">Type</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-secondary">
          {boxes.map((b) => [
            <tr key={b.code}>
              <td className="py-2 pr-3">
                <button
                  type="button"
                  className="inline-flex items-center gap-1 font-semibold text-ink"
                  aria-expanded={open === b.code}
                  onClick={() => setOpen(open === b.code ? null : b.code)}
                >
                  <Icon name={open === b.code ? "chevronDown" : "chevronRight"} size={14} className="text-ink-tertiary" />
                  {b.code}
                </button>
              </td>
              <td className="py-2 pr-3 text-ink-secondary">
                {ITEM_NAME[b.item] ?? b.item}
                {b.size ? ` ${b.size}` : ""}
              </td>
              <td className="py-2 pr-3 text-right tabular-nums text-ink">
                {fmt(b.qtyLeft)}
                {/* Something taken: "40 of 100". A count corrected up has no "of". */}
                {b.qtyLeft < b.qtyIn && <span className="text-ink-tertiary"> of {fmt(b.qtyIn)}</span>}
              </td>
              <td className="py-2 pr-3 text-ink-secondary">
                {showWhere ? (b.location ?? <StatusPill tone="warning">Not put away</StatusPill>) : b.putAwayAt ? when(b.putAwayAt) : "—"}
              </td>
              <td className="py-2 text-ink-tertiary">{b.item === "kit" ? "Kits" : b.retail ? "Retail" : "Corporate"}</td>
            </tr>,
            open === b.code && (
              <tr key={`${b.code}-history`}>
                <td colSpan={5} className="pb-3 pl-5">
                  <BoxHistory eventId={eventId} code={b.code} />
                </td>
              </tr>
            ),
          ])}
        </tbody>
      </table>
    </div>
  );
}

/** BIB boxes: the files in each, and the BIBs in each file. */
function BibBoxTable({ eventId, boxes, fileHolds }: { eventId: string; boxes: BibBox[]; fileHolds: Map<string, string> }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="divide-y divide-line-secondary">
      {[...boxes]
        .sort((a, b) => codeSort(a.code, b.code))
        .map((b) => (
          <li key={b.code} className="py-2">
            <button
              type="button"
              className="inline-flex flex-wrap items-center gap-1 text-left text-14"
              aria-expanded={open === b.code}
              onClick={() => setOpen(open === b.code ? null : b.code)}
            >
              <Icon name={open === b.code ? "chevronDown" : "chevronRight"} size={14} className="text-ink-tertiary" />
              <span className="font-semibold text-ink">{b.code}</span>
              <span className="text-ink-tertiary">
                · {b.files.length === 1 ? "1 file" : `${b.files.length} files`}
                {b.files.length > 0 ? ` (${b.files[0]} to ${b.files[b.files.length - 1]})` : ""}
                {b.location ? "" : " · not put away"}
              </span>
            </button>
            {open === b.code && (
              <div className="mt-2 flex flex-col gap-2 pl-5">
                {b.files.length > 0 && (
                  <ul className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
                    {b.files.map((f) => (
                      <li key={f} className="text-12 text-ink-secondary">
                        <span className="font-semibold text-ink">{f}</span> · {fileHolds.get(f) ?? "not filled yet"}
                      </li>
                    ))}
                  </ul>
                )}
                <BoxHistory eventId={eventId} code={b.code} />
              </div>
            )}
          </li>
        ))}
    </ul>
  );
}

/** Find a box: the stock and BIB boxes whose code has the text (a BIB box also by a file in it), wherever they are. */
function FoundBoxes({
  eventId,
  q,
  boxes,
  bibBoxes,
  fileHolds,
}: {
  eventId: string;
  q: string;
  boxes: StoreBox[];
  bibBoxes: BibBox[];
  fileHolds: Map<string, string>;
}) {
  const stock = boxes.filter((b) => b.code.includes(q)).slice(0, 100);
  const bib = bibBoxes.filter((b) => b.code.includes(q) || b.files.includes(q)).slice(0, 50);
  if (stock.length === 0 && bib.length === 0) return <p className="text-14 text-ink-muted">No box has {q} in its code.</p>;
  return (
    <div className="flex flex-col gap-4">
      {stock.length > 0 && <BoxTable eventId={eventId} boxes={stock} showWhere />}
      {bib.length > 0 && <BibBoxTable eventId={eventId} boxes={bib} fileHolds={fileHolds} />}
    </div>
  );
}

/** Rename one location (kit_location_rename): its boxes stay with it; the new code needs a new label. */
function RenameLocation({ eventId, code, action, close }: { eventId: string; code: string; action: Action; close: () => void }) {
  const [to, setTo] = useState(code);
  const next = to.trim().toUpperCase();
  return (
    <Modal
      open
      title={`Rename ${code}`}
      onClose={close}
      footer={
        <div className="flex justify-end gap-2">
          <Button onClick={close}>Cancel</Button>
          <Button
            variant="dark"
            disabled={action.busy || !next || next === code}
            onClick={async () => {
              const res = await action.run({ action: "location-rename", eventId, code, to: next });
              close();
              if (res.ok) action.setAlert({ tone: "done", title: `${code} is now ${next}`, text: "Print its new label." });
            }}
          >
            {action.busy ? "Saving…" : "Save"}
          </Button>
        </div>
      }
    >
      <TextField label="New code" value={to} onChange={(e) => setTo(e.target.value.toUpperCase())} />
      <p className="mt-2 text-14 text-ink-tertiary">Letters, numbers and dashes, 2 to 16, e.g. TABLE-2. Boxes there stay there.</p>
    </Modal>
  );
}

function AddLocations({ eventId, action, close }: { eventId: string; action: Action; close: () => void }) {
  const [names, setNames] = useState("");
  const list = names
    .split("\n")
    .map((n) => n.trim().toUpperCase())
    .filter(Boolean);
  return (
    <div className="flex flex-col gap-3">
      <TextArea
        label="New location codes, one per line"
        rows={3}
        value={names}
        onChange={(e) => setNames(e.target.value)}
        placeholder={"TSHIRT\nTABLE-2"}
        className="max-w-md"
      />
      <p className="-mt-1 text-14 text-ink-tertiary">Letters, numbers and dashes, 2 to 16, e.g. TABLE-2. The code is printed on the label.</p>
      <div className="flex gap-2">
        <Button onClick={close}>Cancel</Button>
        <Button
          variant="dark"
          disabled={action.busy || list.length === 0}
          onClick={async () => {
            const res = await action.run({ action: "locations-add", eventId, names: list });
            if (res.ok) close();
          }}
        >
          <Icon name="plus" size={16} />
          {action.busy ? "Adding…" : list.length > 1 ? `Add ${list.length} locations` : "Add location"}
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Zones */

const ZONE_SIZES: { value: ZoneSize; label: string }[] = [
  { value: "large", label: "Large" },
  { value: "medium", label: "Medium" },
  { value: "small", label: "Small" },
];

function ZonesCard({ eventId, zones }: { eventId: string; zones: InvZone[] }) {
  const action = useAction("inventory");
  return (
    <ListCard
      title="Zones"
      help="Where finished corporate boxes wait for handover. Numbered per row: ZA-1, ZA-2, then ZB-1."
      kind="zone"
      type="zones"
      refs={zones.map((z) => z.code)}
      action={action}
      addLabel={
        <>
          <Icon name="plus" size={14} />
          Add zones
        </>
      }
      renderAdd={(close) => <AddZones eventId={eventId} action={action} close={close} />}
    >
      {zones.length === 0 ? (
        <p className="text-14 text-ink-muted">No zones yet.</p>
      ) : (
        <PlainTable head={["Code", "Size", "Order", "State", ""]} right={[4]}>
          {zones.map((z) => (
            <tr key={z.code}>
              <td className={`${TD} font-mono font-semibold text-ink`}>{z.code}</td>
              <td className={`${TD} capitalize text-ink-secondary`}>{z.sizeTag}</td>
              <td className={`${TD} font-mono text-ink-secondary`}>{z.orderCode ?? "—"}</td>
              <td className={TD}>{z.free ? <StatusPill tone="active">Free</StatusPill> : <StatusPill tone="info">In use</StatusPill>}</td>
              <td className={`${TD} text-right`}>
                <RowPrint kind="zone" code={z.code} setAlert={action.setAlert} />
              </td>
            </tr>
          ))}
        </PlainTable>
      )}
    </ListCard>
  );
}

function AddZones({ eventId, action, close }: { eventId: string; action: Action; close: () => void }) {
  const [count, setCount] = useState("4");
  const [tag, setTag] = useState<ZoneSize>("large");
  const [row, setRow] = useState("A");
  const n = int(count);
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
      <Select label="Row" options={ROWS} value={row} onChange={setRow} width={120} />
      <TextField label="How many" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} className="sm:w-28" />
      <div>
        <p className="mb-1.5 text-14 font-medium text-ink-secondary">Size</p>
        <SegmentedControl size="md" ariaLabel="Zone size" value={tag} onChange={setTag} options={ZONE_SIZES} />
      </div>
      <div className="flex gap-2">
        <Button onClick={close}>Cancel</Button>
        <Button
          variant="dark"
          disabled={action.busy || n === null || n < 1 || n > 50}
          onClick={async () => {
            const res = await action.run({ action: "zones-add", eventId, count: n, sizeTag: tag, row });
            if (res.ok) close();
          }}
        >
          <Icon name="plus" size={16} />
          {action.busy ? "Adding…" : `Add ${n ?? ""} ${n === 1 ? "zone" : "zones"} in row ${row}`}
        </Button>
      </div>
    </div>
  );
}

/** Zone rows A–Z (ZA-1, ZB-1…). */
const ROWS = Array.from({ length: 26 }, (_, i) => {
  const r = String.fromCharCode(65 + i);
  return { value: r, label: `Row ${r}` };
});

/* -------------------------------------------------------------- BIB files */

/** "15 Dec, 4:05 pm" for a fill. */
const filledWhen = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })
    : "";

function FoldersCard({
  eventId,
  folders,
  bibBoxes,
  folderSize,
  perSeries,
  series,
  unfiled,
}: {
  eventId: string;
  folders: BibFolder[];
  bibBoxes: BibBox[];
  folderSize: number;
  perSeries: number;
  series: number;
  unfiled: Unfiled[];
}) {
  const action = useAction("inventory");
  const waiting = unfiled.filter((u) => u.n > 0);
  // 0069: every file of the event (FA-1 … FE-12), filled or empty; an empty one shows the box it is kept in.
  const last = series < 26 ? lastSeries(series) : null;
  const filled = new Map(folders.map((f) => [f.code, f]));
  const keptIn = new Map(bibBoxes.flatMap((b) => b.files.map((code) => [code, b] as const)));
  const codes = [...new Set([...(last ? fileSeries("A", last, perSeries) : []), ...folders.map((f) => f.code)])].sort(codeSort);
  return (
    <ListCard
      title="BIB files"
      help={
        <>
          <p>
            Files come in series of {perSeries}: FA-1 to FA-{perSeries}, then FB-1…{last ? ` up to F${last}-${perSeries}.` : ""} Any race
            can go in any series, one race per file. On Inbound → Fill a file a volunteer scans the file, then its first and last BIB
            (SUPERHERO BIBs: the SUPERHERO QR and how many), then the BIB box it is kept in, to confirm it went back there. Print
            blank file labels here or on the Labels page.
          </p>
          <p className="mt-1 text-ink-secondary">
            {folders.length === 1 ? "1 file filled" : `${folders.length} files filled`} · {keptIn.size} in a BIB box
          </p>
          <p className="mt-1 font-medium text-ink">
            {waiting.length === 0
              ? "Every paid BIB is in a file."
              : `Not in a file yet: ${waiting.map((u) => `${u.race} ${u.n.toLocaleString("en-IN")}`).join(" · ")}`}
          </p>
        </>
      }
      kind="bib_folder"
      type="folders"
      refs={fileSeries("A", last ?? "F", perSeries)}
      action={action}
      addDark={false}
      addLabel={`Numbers per file: ${folderSize} · Files per series: ${perSeries} · Series: FA to F${last ?? "Z"}`}
      renderAdd={(close) => (
        <FolderSettings eventId={eventId} folderSize={folderSize} perSeries={perSeries} series={series} action={action} close={close} />
      )}
    >
      {codes.length === 0 ? (
        <p className="text-14 text-ink-muted">No file filled yet: fill them on Inbound → Fill a file.</p>
      ) : (
        <PlainTable head={["File", "Race", "BIBs", "Count", "Box", "Location", "Filled", ""]} right={[3, 7]} scroll min={860}>
          {codes.map((code) => {
            const f = filled.get(code);
            if (!f) {
              const box = keptIn.get(code);
              return (
                <tr key={code}>
                  <td className={`${TD} font-semibold text-ink`}>{code}</td>
                  <td className={`${TD} text-ink-secondary`}>—</td>
                  <td className={TD}>
                    <StatusPill tone="pending">Empty</StatusPill>
                  </td>
                  <td className={`${TD} text-right text-ink-tertiary`}>—</td>
                  <td className={`${TD} text-ink-secondary`}>{box?.code ?? "—"}</td>
                  <td className={`${TD} text-ink-secondary`}>{box?.location ?? "—"}</td>
                  <td className={`${TD} text-ink-tertiary`}>Not yet</td>
                  <td className={`${TD} text-right`}>
                    <RowPrint kind="bib_folder" code={code} setAlert={action.setAlert} />
                  </td>
                </tr>
              );
            }
            return (
            <tr key={f.code}>
              <td className={`${TD} font-semibold text-ink`}>{f.code}</td>
              <td className={`${TD} text-ink-secondary`}>{f.race || "—"}</td>
              <td className={`${TD} font-semibold text-ink`}>{f.hero ? "SUPERHERO" : `${f.first}–${f.last}`}</td>
              <td className={`${TD} text-right tabular-nums text-ink-secondary`}>
                {f.hero ? f.filled : f.bibs}
                {!f.hero && f.bibs > 0 && <span className="block text-12 text-ink-tertiary">{`${f.expo} expo · ${f.corporate} corp.`}</span>}
              </td>
              <td className={TD}>{f.box ? <span className="text-ink-secondary">{f.box}</span> : <StatusPill tone="warning">Not in a box</StatusPill>}</td>
              <td className={`${TD} text-ink-secondary`}>{f.location ?? "—"}</td>
              <td className={`${TD} text-ink-secondary`}>
                {f.filledBy ?? "—"}
                {f.filledAt && <span className="block text-12 text-ink-tertiary">{filledWhen(f.filledAt)}</span>}
              </td>
              <td className={`${TD} text-right`}>
                <RowPrint kind="bib_folder" code={f.code} setAlert={action.setAlert} />
              </td>
            </tr>
            );
          })}
        </PlainTable>
      )}
    </ListCard>
  );
}

function FolderSettings({
  eventId,
  folderSize,
  perSeries,
  series: seriesNow,
  action,
  close,
}: {
  eventId: string;
  folderSize: number;
  perSeries: number;
  series: number;
  action: Action;
  close: () => void;
}) {
  const [size, setSize] = useState(String(folderSize));
  const [series, setSeries] = useState(String(perSeries));
  // 0069: the last series letter (E = FA to FE).
  const [lastLetter, setLastLetter] = useState(lastSeries(seriesNow));
  const n = int(size);
  const s = int(series);
  const k = lastLetter.charCodeAt(0) - 64;
  const changed = (n !== null && n !== folderSize) || (s !== null && s !== perSeries) || k !== seriesNow;
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <TextField label="Numbers per file" inputMode="numeric" value={size} onChange={(e) => setSize(e.target.value)} className="sm:w-40" />
      <TextField label="Files per series" inputMode="numeric" value={series} onChange={(e) => setSeries(e.target.value)} className="sm:w-40" />
      <Select label="Last series" options={SERIES} value={lastLetter} onChange={setLastLetter} width={140} />
      <div className="flex gap-2">
        <Button onClick={close}>Cancel</Button>
        <Button
          variant="dark"
          disabled={action.busy || n === null || s === null || !changed}
          onClick={async () => {
            if (n !== null && n !== folderSize) {
              const res = await action.run({ action: "folder-size", eventId, size: n });
              if (!res.ok) return;
            }
            if (s !== null && s !== perSeries) {
              const res = await action.run({ action: "files-per-series", eventId, count: s });
              if (!res.ok) return;
            }
            if (k !== seriesNow) {
              const res = await action.run({ action: "file-series", eventId, count: k });
              if (!res.ok) return;
            }
            close();
          }}
        >
          {action.busy ? "Saving…" : "Save"}
        </Button>
      </div>
    </div>
  );
}

/** The last series of files: FA only, to FA … FZ. */
const SERIES = Array.from({ length: 26 }, (_, i) => {
  const l = String.fromCharCode(65 + i);
  return { value: l, label: i === 0 ? "FA only" : `FA to F${l}` };
});

/* -------------------------------------------------------------- BIB boxes */

/** BIB boxes (0063): made on the first put-away of a file into one; each goes to a location. Labels print on the Labels page. */
function BibBoxesCard({ boxes }: { boxes: BibBox[] }) {
  const files = (list: string[]) => (list.length > 6 ? `${list.slice(0, 6).join(", ")} + ${list.length - 6} more` : list.join(", "));
  return (
    <Card title="BIB boxes">
      <p className="-mt-2 mb-4 text-14 text-ink-tertiary">
        A BIB box holds BIB files and goes to the BIB location. A file is kept in its box: after Fill a file the volunteer scans
        the box to confirm it went back there. Box labels print on the Labels page (BIB-1 to BIB-20 and on).
      </p>
      {boxes.length === 0 ? (
        <p className="text-14 text-ink-muted">
          No BIB boxes yet: print BIB box labels on the Labels page, then put files in them on Inbound → Put away.
        </p>
      ) : (
        <PlainTable head={["Box", "Location", "Files"]} scroll min={560}>
          {boxes.map((b) => (
            <tr key={b.code}>
              <td className={`${TD} font-semibold text-ink`}>{b.code}</td>
              <td className={TD}>{b.location ? <span className="text-ink-secondary">{b.location}</span> : <StatusPill tone="warning">Not put away</StatusPill>}</td>
              <td className={`${TD} text-ink-secondary`}>{b.files.length ? files(b.files) : "Empty"}</td>
            </tr>
          ))}
        </PlainTable>
      )}
    </Card>
  );
}
