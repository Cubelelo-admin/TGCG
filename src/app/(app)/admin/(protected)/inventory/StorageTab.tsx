"use client";

import { useState, type ReactNode } from "react";
import { Button, Card, Icon, SegmentedControl, StatusPill, TextArea, TextField } from "@/components/ds";
import type { BibFolder, InvLocation, InvZone, ZoneSize } from "@/lib/inventory";
import type { PrintKind } from "@/lib/inventory-shared";
import { ResultBanner } from "../kit/ScanInput";
import { inventoryHref, type ListKey } from "./tabs";
import { int, useAction, type Action } from "./useAction";
import { PrintActions, RowPrint, useInventoryPrint } from "./print";
import { PlainTable, TD } from "./ui";

/**
 * Storage (spec 4.4): Locations, Zones and BIB folders, one card at a time (the list is in the URL; the switch
 * swaps at once, all three are loaded). Each card prints its labels to the station or as A4 / A6, and adds behind a
 * button. Codes, ranges and counts only.
 */
export default function StorageTab({
  eventId,
  list,
  locations,
  zones,
  folders,
  folderSize,
  spareFolders,
}: {
  eventId: string;
  list: ListKey;
  locations: InvLocation[];
  zones: InvZone[];
  folders: BibFolder[];
  folderSize: number;
  spareFolders: number;
}) {
  const [shown, setShown] = useState<ListKey>(list);
  const options: { value: ListKey; label: string }[] = [
    { value: "locations", label: `Locations ${locations.length}` },
    { value: "zones", label: `Zones ${zones.length}` },
    { value: "folders", label: `BIB folders ${folders.length}` },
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
      {shown === "locations" && <LocationsCard eventId={eventId} locations={locations} />}
      {shown === "zones" && <ZonesCard eventId={eventId} zones={zones} />}
      {shown === "folders" && <FoldersCard eventId={eventId} folders={folders} folderSize={folderSize} spareFolders={spareFolders} />}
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
    l.folders > 0 ? (l.folders === 1 ? "1 folder" : `${l.folders} folders`) : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Empty";
};

function LocationsCard({ eventId, locations }: { eventId: string; locations: InvLocation[] }) {
  const action = useAction("inventory");
  return (
    <ListCard
      title="Locations"
      help={
        <>
          Where stock is kept, e.g. &ldquo;Rack A · Shelf 2&rdquo;. Each gets a code (LOC-0001) and a QR label. Inbound scans the box,
          then the location. A location can&apos;t be renamed: a wrong one is simply not used.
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
      {locations.length === 0 ? (
        <p className="text-14 text-ink-muted">No locations yet.</p>
      ) : (
        <PlainTable head={["Code", "Name", "Holds", ""]} right={[3]}>
          {locations.map((l) => (
            <tr key={l.code}>
              <td className={`${TD} font-mono text-ink-secondary`}>{l.code}</td>
              <td className={`${TD} font-medium text-ink`}>{l.name}</td>
              <td className={`${TD} text-ink-secondary`}>{holds(l)}</td>
              <td className={`${TD} text-right`}>
                <RowPrint kind="location" code={l.code} setAlert={action.setAlert} />
              </td>
            </tr>
          ))}
        </PlainTable>
      )}
    </ListCard>
  );
}

function AddLocations({ eventId, action, close }: { eventId: string; action: Action; close: () => void }) {
  const [names, setNames] = useState("");
  const list = names
    .split("\n")
    .map((n) => n.trim())
    .filter(Boolean);
  return (
    <div className="flex flex-col gap-3">
      <TextArea
        label="New locations, one per line"
        rows={3}
        value={names}
        onChange={(e) => setNames(e.target.value)}
        placeholder={"Rack A · Shelf 1\nRack A · Shelf 2"}
        className="max-w-md"
      />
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
      help="Where finished order boxes wait for handover. Numbered on from the highest (Z-01, Z-02…)."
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
  const n = int(count);
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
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
            const res = await action.run({ action: "zones-add", eventId, count: n, sizeTag: tag });
            if (res.ok) close();
          }}
        >
          <Icon name="plus" size={16} />
          {action.busy ? "Adding…" : `Add ${n ?? ""} ${n === 1 ? "zone" : "zones"}`}
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ BIB folders */

function FoldersCard({
  eventId,
  folders,
  folderSize,
  spareFolders,
}: {
  eventId: string;
  folders: BibFolder[];
  folderSize: number;
  spareFolders: number;
}) {
  const action = useAction("inventory");
  const away = folders.filter((f) => f.location).length;
  return (
    <ListCard
      title="BIB folders"
      help={
        <>
          <p>
            BIBs stay in folders of a number range. Each folder gets a QR label and a location, put away like a stock box. A folder
            appears once a paid runner&apos;s BIB is in it
            {spareFolders > 0
              ? `; the first ${spareFolders} Other ${spareFolders === 1 ? "folder (BF-30001 on) is" : "folders (BF-30001 on) are"} always here, for Other Registrations at the expo`
              : ""}
            . Reprint after registrations close.
          </p>
          <p className="mt-1 text-ink-secondary">
            {folders.length === 1 ? "1 folder" : `${folders.length} folders`} · {away} put away
          </p>
        </>
      }
      kind="bib_folder"
      type="folders"
      refs={folders.map((f) => f.code)}
      action={action}
      addDark={false}
      addLabel={`Numbers per folder: ${folderSize} · Spare Other folders: ${spareFolders}`}
      renderAdd={(close) => (
        <FolderSettings eventId={eventId} folderSize={folderSize} spareFolders={spareFolders} action={action} close={close} />
      )}
    >
      {folders.length === 0 ? (
        <p className="text-14 text-ink-muted">No folders yet: none of the paid runners has a BIB.</p>
      ) : (
        <PlainTable head={["Folder", "Numbers", "Runners", "Location", ""]} right={[4]} scroll min={640}>
          {folders.map((f) => (
            <tr key={f.code}>
              <td className={`${TD} font-mono text-ink-secondary`}>{f.code}</td>
              <td className={TD}>
                <span className="font-semibold text-ink">{f.range}</span>
                {f.category && <span className="block text-12 text-ink-tertiary">{f.category}</span>}
              </td>
              <td className={`${TD} text-ink-secondary`}>
                {f.bibs === 0 ? <StatusPill tone="pending">Spare</StatusPill> : `${f.expo} expo · ${f.corporate} corporate`}
              </td>
              <td className={TD}>{f.location ? <span className="text-ink-secondary">{f.location}</span> : <StatusPill tone="warning">Not put away</StatusPill>}</td>
              <td className={`${TD} text-right`}>
                <RowPrint kind="bib_folder" code={f.code} setAlert={action.setAlert} />
              </td>
            </tr>
          ))}
        </PlainTable>
      )}
    </ListCard>
  );
}

function FolderSettings({
  eventId,
  folderSize,
  spareFolders,
  action,
  close,
}: {
  eventId: string;
  folderSize: number;
  spareFolders: number;
  action: Action;
  close: () => void;
}) {
  const [size, setSize] = useState(String(folderSize));
  const [spares, setSpares] = useState(String(spareFolders));
  const n = int(size);
  const s = int(spares);
  const changed = (n !== null && n !== folderSize) || (s !== null && s !== spareFolders);
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <TextField label="Numbers per folder" inputMode="numeric" value={size} onChange={(e) => setSize(e.target.value)} className="sm:w-40" />
      <TextField label="Spare Other folders" inputMode="numeric" value={spares} onChange={(e) => setSpares(e.target.value)} className="sm:w-40" />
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
            if (s !== null && s !== spareFolders) {
              const res = await action.run({ action: "other-folders", eventId, count: s });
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
