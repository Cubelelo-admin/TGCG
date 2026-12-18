"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Card, EmptyState, Icon, TextField, buttonClass } from "@/components/ds";
import type { StockBox, StockKind, StockSettings } from "@/lib/expo";
import InlineConfirm from "@/components/InlineConfirm";
import { ResultBanner, type Alert } from "../kit/ScanInput";
import { int, useAction, type Action } from "./useAction";
import { PlainTable, TD } from "./ui";
import { DESK_KIT, deskColour, deskNameBad } from "@/lib/codes";
import { useInventoryPrint } from "./print";

const GROUPS: { kind: StockKind; title: string; note: string }[] = [
  { kind: "tshirt", title: "T-shirt size boxes", note: "On the floor, one per size, shared by every desk." },
];

/**
 * Desks (spec 4.3, kit flow v2 0037): the size boxes and bag boxes with their counts (Recount only after a recount:
 * stock-set), the desks (setup-desks) and the box sizes and alert level (stock-settings). All on the expo API. The
 * SUPERHERO stacks (0049) went with 0065: SUPERHERO BIBs are in BIB files. The desk kit stacks (A-0) went with 0079: every
 * desk scans one common kit QR (DESK-KIT) per kit, and nobody restocks the desks.
 */
export default function DesksTab({
  eventId,
  settings,
  stock,
  stations,
  holes,
  readOnly = false,
}: {
  eventId: string;
  /** View on Inventory (0058): the boxes, desks and sizes, with no Recount, Change desks or Edit. */
  readOnly?: boolean;
  settings: StockSettings;
  stock: StockBox[];
  stations: string[];
  /** Current pigeonholes per desk (0055: one size, any order). */
  holes: HoleCount[];
}) {
  const groups = GROUPS.map((g) => ({ ...g, boxes: stock.filter((s) => s.kind === g.kind) })).filter((g) => g.boxes.length > 0);
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 xl:items-start">
      <div className="flex flex-col gap-4 xl:col-span-8">
        {groups.length === 0 ? (
          <Card>
            <EmptyState title="No boxes yet: set up the desks first." />
          </Card>
        ) : (
          <>
            <p className="text-14 text-ink-tertiary">
              Picks and handovers count down; restock refills from stock boxes. Recount a box only after counting it.
            </p>
            {groups.map((g) => (
              <TileGroup key={g.kind} eventId={eventId} title={g.title} note={g.note} boxes={g.boxes} readOnly={readOnly} />
            ))}
          </>
        )}
      </div>
      <div className="flex flex-col gap-4 xl:col-span-4">
        <DesksCard eventId={eventId} stations={stations} holes={holes} readOnly={readOnly} />
        <BoxSizesCard eventId={eventId} settings={settings} readOnly={readOnly} />
      </div>
    </div>
  );
}

function TileGroup({
  eventId,
  title,
  note,
  boxes,
  readOnly,
}: {
  eventId: string;
  title: string;
  note: string;
  boxes: StockBox[];
  readOnly: boolean;
}) {
  const action = useAction("expo");
  return (
    <Card title={title}>
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">{note}</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {boxes.map((b) => (
          <Tile key={b.code} eventId={eventId} box={b} action={action} readOnly={readOnly} />
        ))}
      </div>
      <ResultBanner banner={action.alert} className="mt-3" />
    </Card>
  );
}

/** One box: its count of its size, a fill bar, low (orange) or OK, and Recount → the counted number and Set. */
function Tile({ eventId, box, action, readOnly }: { eventId: string; box: StockBox; action: Action; readOnly: boolean }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const low = box.count < box.threshold;
  const fill = box.cap > 0 ? Math.min(100, Math.round((box.count / box.cap) * 100)) : 0;
  const n = int(value);
  // PACK (0044) is the bag box for corporate packing: it belongs to no desk.
  const where = box.kind === "tshirt" ? `Size ${box.size ?? "?"}` : box.station ? `Desk ${box.station}` : "Corporate packing";

  return (
    <div className={`flex flex-col rounded-8 border p-3 ${low ? "border-[#FEC84B] bg-tint-orange" : "border-line-secondary bg-white"}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-mono text-14 font-semibold text-ink">{box.code}</span>
        <span className="text-12 text-ink-tertiary">{where}</span>
      </div>
      {editing ? (
        <form
          className="mt-2 flex flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (n === null) return;
            const res = await action.run({ action: "stock-set", eventId, code: box.code, count: n });
            if (res.ok) setEditing(false);
          }}
        >
          <TextField id={`recount-${box.code}`} label="Counted after a recount" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} />
          <div className="flex gap-2">
            <Button size="sm" type="button" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button size="sm" type="submit" variant="dark" disabled={action.busy || n === null || n === box.count}>
              Set
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p className="mt-2 text-24 font-semibold tabular-nums text-ink">
            {box.count}
            <span className="ml-1 text-14 font-normal text-ink-tertiary">of {box.cap}</span>
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line-secondary" aria-hidden="true">
            <div className={`h-full ${low ? "bg-[#F79009]" : "bg-ink"}`} style={{ width: `${fill}%` }} />
          </div>
          <p className={`mt-2 text-12 ${low ? "font-semibold text-[#B54708]" : "text-ink-tertiary"}`}>
            {low ? "Low: restock called" : `OK, low below ${box.threshold}`}
          </p>
          {!readOnly && (
            <Button
              size="sm"
              className="mt-2 self-start"
              onClick={() => {
                setValue(String(box.count));
                action.setAlert(null);
                setEditing(true);
              }}
            >
              Recount
            </Button>
          )}
        </>
      )}
    </div>
  );
}

type HoleCount = { station: string; total: number; free: number };

const MAX_HOLES = 30;

/**
 * The desks as letters with their pigeonholes (free of all), and Change desks: the desks and the pigeonholes per desk
 * (one size since 0055, any order; − and + or typed, 1 to 30), then Set up desks, which asks first (InlineConfirm): it
 * adds or retires pigeonholes to match and retires every other desk's. Then the label buttons.
 */
function DesksCard({
  eventId,
  stations,
  holes,
  readOnly,
}: {
  eventId: string;
  stations: string[];
  holes: HoleCount[];
  readOnly: boolean;
}) {
  const { busy, alert, setAlert, run } = useAction("expo");
  const [editing, setEditing] = useState(false);
  const [desks, setDesks] = useState(stations.length ? stations.join(", ") : "A, B, C");
  const now = holes.length ? Math.max(...holes.map((h) => h.total)) : 4;
  const [count, setCount] = useState(String(now));
  const [confirming, setConfirming] = useState(false);
  const list = desks
    .split(/[\s,]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  const n = int(count);
  const valid = list.length > 0 && list.every((s) => !deskNameBad(s)) && n !== null && n >= 1 && n <= MAX_HOLES;
  const example = list[0] ? `${list[0]}-1 to ${list[0]}-${n ?? "?"}` : "";
  const byDesk = new Map(holes.map((h) => [h.station, h]));

  function step(by: number) {
    setCount(String(Math.min(MAX_HOLES, Math.max(1, (n ?? now) + by))));
  }

  function ask() {
    if (!valid) {
      setAlert({ tone: "error", title: `Desks are 1 to 3 letters that look like no other label (not BG, CB, ZA, FA, KIT…), pigeonholes 1 to ${MAX_HOLES} per desk` });
      return;
    }
    setAlert(null);
    setConfirming(true);
  }

  async function setup() {
    setConfirming(false);
    if (!valid || n === null) return;
    const res = await run({ action: "setup-desks", eventId, stations: list, holes: n });
    if (res.ok) setEditing(false);
  }

  function cancel() {
    setEditing(false);
    setConfirming(false);
    setAlert(null);
  }

  return (
    <Card
      title="Desks"
      actions={
        !readOnly &&
        !editing && (
          <Button
            size="sm"
            onClick={() => {
              setAlert(null);
              setEditing(true);
            }}
          >
            <Icon name="pencil" size={14} />
            Change desks
          </Button>
        )
      }
    >
      {stations.length ? (
        <div className="flex flex-wrap gap-2">
          {stations.map((s) => {
            const h = byDesk.get(s);
            return (
              <span key={s} className="flex h-10 items-center gap-2 rounded-8 bg-surface-secondary px-3 text-ink">
                <span aria-hidden className={`size-2.5 rounded-full ${deskColour(s).dot}`} />
                <span className="text-18 font-semibold">{s}</span>
                <span className="text-12 tabular-nums text-ink-tertiary">{h ? `${h.free}/${h.total} free` : "no pigeonholes"}</span>
              </span>
            );
          })}
        </div>
      ) : (
        <p className="text-14 text-ink-muted">No desks yet.</p>
      )}
      <p className="mt-3 text-14 text-ink-tertiary">
        Each desk (A, B, C… in red, blue, green): its pigeonholes A-1, A-2… (one size, for a single runner or a group), and
        a copy of the kit QR {DESK_KIT}, scanned once for each kit handed over.
      </p>
      {editing && (
        <div className="mt-4 flex flex-col gap-3 border-t border-line-secondary pt-4">
          <TextField label="Desks" value={desks} onChange={(e) => setDesks(e.target.value)} />
          <div className="flex items-end gap-2">
            <Button aria-label="One pigeonhole fewer" onClick={() => step(-1)} disabled={busy || (n ?? now) <= 1}>
              <Icon name="minus" size={16} />
            </Button>
            <div className="w-44">
              <TextField label="Pigeonholes per desk" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
            </div>
            <Button aria-label="One pigeonhole more" onClick={() => step(1)} disabled={busy || (n ?? now) >= MAX_HOLES}>
              <Icon name="plus" size={16} />
            </Button>
          </div>
          {valid && (
            <p className="text-12 text-ink-muted">
              Per desk: {example}. Now {now} per desk.
              {n !== null && n < now && " Lowering retires the highest numbers; one that holds an order keeps it until handover."}
            </p>
          )}
          {confirming && valid ? (
            <InlineConfirm danger size="md" confirmLabel="Set up desks" busy={busy} onConfirm={() => void setup()} onCancel={() => setConfirming(false)}>
              <p className="font-medium">
                Set up desks {list.join(", ")} with {n} pigeonholes each ({example})?
              </p>
              <p className="mt-1 text-ink-secondary">
                Every other pigeonhole is retired (one that holds an order keeps it until handover). Then assign each desk volunteer to
                a new desk in Configuration → Volunteers, and print the new pigeonhole labels (and a kit QR per new desk).
              </p>
            </InlineConfirm>
          ) : (
            <div className="flex gap-2">
              <Button onClick={cancel}>Cancel</Button>
              <Button variant="dark" onClick={ask} disabled={busy || !valid}>
                <Icon name="configuration" size={16} />
                {busy ? "Setting up…" : "Set up desks"}
              </Button>
            </div>
          )}
        </div>
      )}
      <ResultBanner banner={alert} className="mt-3" />
      <div className="mt-4 border-t border-line-secondary pt-4">
        <p className="mb-2 text-12 font-medium text-ink-tertiary">Print labels</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/labels?type=crates" className={buttonClass({ variant: "outline", size: "sm" })}>
            <Icon name="print" size={14} />
            Pigeonholes
          </Link>
          <Link href="/admin/labels?type=kitqr" className={buttonClass({ variant: "outline", size: "sm" })}>
            <Icon name="print" size={14} />
            Kit QR ({DESK_KIT})
          </Link>
          <KitQrPrint copies={Math.max(1, stations.length)} />
        </div>
      </div>
    </Card>
  );
}

/** The kit QR to this browser's print station (0079): one copy per desk, and the answer under it. Nothing on View. */
function KitQrPrint({ copies }: { copies: number }) {
  const { send, readOnly } = useInventoryPrint();
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<Alert | null>(null);
  if (readOnly) return null;
  return (
    <>
      <Button
        size="sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setAlert(await send("kit_qr", Array.from({ length: copies }, () => DESK_KIT)));
          setBusy(false);
        }}
      >
        <Icon name="print" size={14} />
        Print {copies} kit QR{copies === 1 ? "" : "s"}
      </Button>
      <ResultBanner banner={alert} className="mt-2 w-full" />
    </>
  );
}

type SizeKey = "tshirt" | "bag";

/** Box sizes and the alert level. Edit turns the numbers into fields; Save sends stock-settings. */
function BoxSizesCard({ eventId, settings, readOnly }: { eventId: string; settings: StockSettings; readOnly: boolean }) {
  const action = useAction("expo");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<SizeKey | "pct", string>>({ tshirt: "", bag: "", pct: "" });
  const t = int(draft.tshirt);
  const b = int(draft.bag);
  const p = int(draft.pct);
  const valid = t !== null && t >= 1 && b !== null && b >= 1 && p !== null && p >= 1 && p <= 100;
  const rows: { key: SizeKey; name: string; cap: number }[] = [
    { key: "tshirt", name: "T-shirt size box", cap: settings.tshirtCap },
  ];
  const pctNow = editing ? p : settings.thresholdPct;
  const lowBelow = (cap: number | null) =>
    cap !== null && cap >= 1 && pctNow !== null && pctNow >= 1 && pctNow <= 100 ? String(Math.ceil((cap * pctNow) / 100)) : "—";

  function open() {
    setDraft({
      tshirt: String(settings.tshirtCap),
      bag: String(settings.bagCap),
      pct: String(settings.thresholdPct),
    });
    action.setAlert(null);
    setEditing(true);
  }

  async function save() {
    if (!valid || t === null || b === null || p === null) return;
    const res = await action.run({ action: "stock-settings", eventId, tshirtCap: t, bagCap: b, thresholdPct: p });
    if (!res.ok) return;
    setEditing(false);
  }

  return (
    <Card
      title="Box sizes and alert"
      actions={
        !readOnly &&
        !editing && (
          <Button size="sm" onClick={open}>
            <Icon name="pencil" size={14} />
            Edit
          </Button>
        )
      }
    >
      <PlainTable head={["Box", "Holds", "Low below"]} right={[1, 2]} min={0}>
        {rows.map((r) => (
          <tr key={r.key}>
            <td className={`${TD} text-ink`}>{r.name}</td>
            <td className={`${TD} text-right`}>
              {editing ? (
                <input
                  aria-label={`${r.name} holds`}
                  inputMode="numeric"
                  value={draft[r.key]}
                  onChange={(e) => setDraft((d) => ({ ...d, [r.key]: e.target.value }))}
                  className="h-9 w-20 rounded-6 border border-line bg-white px-2 text-right text-14 tabular-nums text-ink"
                />
              ) : (
                <span className="tabular-nums text-ink">{r.cap}</span>
              )}
            </td>
            <td className={`${TD} text-right tabular-nums text-ink-secondary`}>{lowBelow(editing ? int(draft[r.key]) : r.cap)}</td>
          </tr>
        ))}
      </PlainTable>
      {editing ? (
        <div className="mt-3 flex flex-col gap-3">
          <TextField
            label="Alert when a box is below (%)"
            inputMode="numeric"
            value={draft.pct}
            onChange={(e) => setDraft((d) => ({ ...d, pct: e.target.value }))}
            className="w-56"
          />
          <div className="flex gap-2">
            <Button onClick={() => setEditing(false)}>Cancel</Button>
            <Button variant="dark" disabled={action.busy || !valid} onClick={() => void save()}>
              {action.busy ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-14 text-ink-secondary">Alert when a box is below {settings.thresholdPct}%.</p>
      )}
      <ResultBanner banner={action.alert} className="mt-3" />
    </Card>
  );
}
