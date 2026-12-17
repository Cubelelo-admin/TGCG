"use client";

import { useState, type ReactNode } from "react";
import { Button, Card, Icon, SegmentedControl, StatusPill } from "@/components/ds";
import type { InvItemSetup, StockBoxDetail } from "@/lib/inventory";
import {
  CREATE_ITEMS,
  ITEM_NAME,
  SIZES,
  boxWhat,
  fmt,
  retailRow,
  type CreateItem,
  type InboundAnswer,
  type InboundRowIn,
  type RetailBoard,
  type Size,
} from "@/lib/inventory-shared";
import { KIT_BOXES_ONLY, OLD_LABEL, codeKind, isKitBox, isOldCode, itemHome, normCode } from "@/lib/codes";
import type { Pretend } from "../../../../v/practice/practice-codes";
import ScanInput, { ResultBanner, alertFrom, type Alert } from "../ScanInput";
import NowCard, { ChoiceChips, NOW_BUTTON, NowField, StickyActions } from "../NowCard";
import { buzz, type ScanVerdict } from "../sound";

/**
 * Inbound's views (docs/v-practice-run-part2-design.md 7.1): Create and Put away, and what the inbound screens share.
 * Props in, callbacks out, no request: InboundStation (the loader) passes the real calls, the practice run pretend
 * ones. The import rule in eslint.config.mjs keeps every kit API client out of this file.
 */

export type Tab = "create" | "fill" | "place" | "correct" | "kits" | "stock";
export type Surface = "volunteer" | "admin";

/**
 * The steps per surface (spec 4.2 and 5): Correct is on the Inventory page only, Stock on /v only. Make kits is on the
 * Inventory page and the Kits screen (0064, KitsStation.tsx), no longer on the Inbound phone. Fill a file (0065,
 * FillView.tsx) sits between Create and Put away on both.
 */
export const STEPS: Record<Surface, { value: Tab; label: string }[]> = {
  volunteer: [
    { value: "create", label: "Create" },
    { value: "fill", label: "Fill a file" },
    { value: "place", label: "Put away" },
    { value: "stock", label: "Stock" },
  ],
  admin: [
    { value: "create", label: "Create" },
    { value: "fill", label: "Fill a file" },
    { value: "place", label: "Put away" },
    { value: "correct", label: "Correct" },
    { value: "kits", label: "Make kits" },
  ],
};
/** View on Inventory (0058, choice U): the read steps only. Look up is Correct without its writes. */
export const READ_STEPS: { value: Tab; label: string }[] = [
  { value: "correct", label: "Look up" },
  { value: "stock", label: "Stock" },
];

/** Short names for the item picker. */
const PICK_NAME: Record<CreateItem, string> = {
  tshirt: "T-shirt",
  bag: "Bag",
  bottle: "Bottle",
  napkin: "Napkin",
  clip: "Bib clips",
};

/** A whole number from a text field, or null when it isn't one. */
export const int = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One buzz on a done pair, two on a refusal. */
export const buzzFor = (ok: boolean) => (ok ? buzz(150) : navigator.vibrate?.([200, 120, 200]));

/** "not put away", "at TSHIRT" (with the status when it isn't plain stock). */
export function boxWhere(b: StockBoxDetail) {
  if (b.status === "whole") return "went out whole in an order";
  if (b.status === "empty") return "empty";
  return b.location ? `at ${b.location}` : "not put away";
}

const RETAIL_NOTE = "Run migration 0050 first: Retail and Make kits aren't in the database yet.";

export type Jobs = { id: string; ref: string }[];
export type Sent = { ok: boolean; message?: string; jobs: Jobs };

/** "3 Retail, 1 Corporate"; "all Retail" / "Retail" on one side only (kit_retail_split's words). */
export function splitText(retail: number, corporate: number): string {
  if (corporate === 0) return retail === 1 ? "Retail" : "all Retail";
  if (retail === 0) return corporate === 1 ? "Corporate" : "all Corporate";
  return `${retail} Retail, ${corporate} Corporate`;
}

/** The Retail or Corporate pill: the volunteers shelve by it (and by the label). */
export function SidePill({ retail }: { retail: boolean }) {
  return <StatusPill tone={retail ? "info" : "pending"}>{retail ? "Retail" : "Corporate"}</StatusPill>;
}

/** From lg up: the step on the left, its list (Made just now, Done here, Open kit builds) on the right. */
export const WIDE_GRID = "grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,380px)] lg:items-start";

/**
 * Every box just made, with its side, so each goes to the right shelf. wide (the Inventory page): always shown, as
 * "Made just now", one row per box with Reprint.
 */
export function MadeList({
  codes,
  wide = false,
  busy = false,
  onReprint,
}: {
  codes: { code: string; retail: boolean }[];
  wide?: boolean;
  busy?: boolean;
  onReprint?: (code: string) => void;
}) {
  if (!wide) {
    if (codes.length === 0) return null;
    const title = `Made: ${codes.length} ${codes.length === 1 ? "box" : "boxes"}`;
    // The Kits screen (0064, choice D): one row per box with Reprint.
    if (onReprint) {
      return (
        <Card title={title}>
          <ul className="divide-y divide-line-secondary">
            {codes.map((c) => (
              <li key={c.code} className="flex items-center gap-3 py-2">
                <span className="text-16 font-semibold text-ink">{c.code}</span>
                <SidePill retail={c.retail} />
                <Button className="h-11! ml-auto" disabled={busy} onClick={() => onReprint(c.code)}>
                  <Icon name="print" size={14} />
                  Reprint
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      );
    }
    return (
      <Card title={title}>
        <ul className="flex flex-wrap gap-x-4 gap-y-2">
          {codes.map((c) => (
            <li key={c.code} className="flex items-center gap-2">
              <span className="font-mono text-14 font-semibold text-ink">{c.code}</span>
              <SidePill retail={c.retail} />
            </li>
          ))}
        </ul>
      </Card>
    );
  }
  return (
    <Card title="Made just now">
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">Stick each label on its box, then put it away (Put away).</p>
      {codes.length === 0 ? (
        <p className="text-14 text-ink-muted">Boxes you make show here with their labels.</p>
      ) : (
        <ul className="divide-y divide-line-secondary">
          {codes.map((c) => (
            <li key={c.code} className="flex items-center gap-3 py-2">
              <span className="font-mono text-14 font-semibold text-ink">{c.code}</span>
              <SidePill retail={c.retail} />
              {onReprint && (
                <Button className="h-11! ml-auto" disabled={busy} onClick={() => onReprint(c.code)}>
                  <Icon name="print" size={14} />
                  Reprint
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Where a label that didn't go out is printed again (spec section 5). */
export const REPRINT_WHERE = "Reprint it from Put away (phone) or Correct (Inventory page).";

/** The banner after a real make: the split, and where the labels went. */
export function madeAlert(res: { message?: string; print?: Sent }, station: string): Alert {
  const sent = res.print;
  if (sent && !sent.ok) {
    // The boxes are made; only the labels didn't go.
    return { tone: "warn", title: res.message ?? "Boxes made", text: `Labels not sent: ${sent.message ?? "try again"}. ${REPRINT_WHERE}` };
  }
  return { tone: "done", title: res.message ?? "Boxes made", text: `Printing on ${station}` };
}

/* ----------------------------------------------------------------- Create */

/**
 * The Retail line for the item and size being made (0050, choice D): what Retail holds against the need, and where
 * new boxes go. Orange while short.
 */
function RetailLine({ retail, item, size }: { retail: RetailBoard | null; item: CreateItem; size: Size | null }) {
  if (!retail) return <p className="text-14 text-ink-muted">{RETAIL_NOTE}</p>;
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

export function CreateView({
  items,
  retail,
  station,
  wide,
  onReprint,
  onMade,
  make,
  packingList,
  ensureStation,
  onPutAway,
}: {
  /** 0069: the boxes just made go straight to Put away, each to its own location. */
  onPutAway?: (codes: { code: string; retail: boolean }[], note: Alert) => void;
  items: InvItemSetup[];
  retail: RetailBoard | null;
  station: string | null;
  /** The Inventory page: the form on the left, Made just now (with Reprint) on the right from lg. */
  wide: boolean;
  onReprint: (code: string) => Promise<Alert>;
  onMade: (jobs: { id: string; ref: string }[]) => void;
  /** Makes the boxes: the loader's inbound-list (dry false) at the station; a practice run's pretend answer. */
  make: (rows: InboundRowIn[], station: string) => Promise<InboundAnswer & { print?: Sent }>;
  /** The Packing list mode (the Inventory page only): the loader draws PackingList (it reads the file and calls the API). */
  packingList: (onCodes: (codes: { code: string; retail: boolean }[]) => void) => ReactNode;
  /** /v: the printer, asked for in a pop-up when none is saved (null = not picked). Without it the button needs station. */
  ensureStation?: () => Promise<string | null>;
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

  async function makeBoxes() {
    if (!valid) return;
    const at = station ?? (ensureStation ? await ensureStation() : null);
    if (!at) return;
    setBusy(true);
    // The supplier box no. is on the Inventory page only (14 Dec).
    const res = await make([{ item, size: item === "tshirt" ? size : null, qty: l!, boxes: c!, ref: (wide && ref.trim()) || null }], at);
    setBusy(false);
    if (!res.ok) {
      buzzFor(false);
      setBanner(alertFrom(false, res.message ?? "Try again"));
      return;
    }
    buzzFor(true);
    onMade(res.print?.ok ? res.print.jobs : []);
    setBanner(madeAlert(res, at));
    setMade(res.codes ?? []);
    setRef("");
    if (onPutAway && res.codes?.length) onPutAway(res.codes, madeAlert(res, at));
  }

  async function again(code: string) {
    setBusy(true);
    setBanner(await onReprint(code));
    setBusy(false);
  }

  // /v (14 Dec): one printer, so one button: "Print labels" makes the boxes and prints, asking for the printer the
  // first time. The Inventory page keeps "Make n boxes of m" and its print station in the page header.
  const asks = !wide && ensureStation !== undefined;
  const makeButton = (
    <Button variant="dark" onClick={makeBoxes} disabled={busy || !valid || (!station && !asks)} className={NOW_BUTTON}>
      <Icon name={wide ? "box" : "print"} size={20} />
      {wide
        ? !station
          ? "Pick a print station first"
          : busy
            ? "Making…"
            : `Make ${c ?? "?"} ${c === 1 ? "box" : "boxes"} of ${l ?? "?"}`
        : !station && !asks
          ? "Pick a print station first"
          : busy
            ? "Printing…"
            : "Print labels"}
    </Button>
  );
  // What the button will make (docs/volunteer-now-card-design.md 3, Inbound); the Retail split once it is known.
  const summary = (
    <NowCard
      label={!wide ? "You'll make" : station ? `You'll make · prints on ${station}` : "Pick a print station first"}
      title={valid ? `${c} ${c === 1 ? "box" : "boxes"} of ${l}` : item === "tshirt" && size === null ? "Pick the item and size" : "Pick the box size"}
    >
      <p className="text-16 text-ink-secondary">
        {PICK_NAME[item]}
        {item === "tshirt" && size ? ` · size ${size}` : ""}
        {valid && retail ? ` · expected: ${expectedSplit(retail, item, size, l!, c!)}. The labels say which.` : ""}
      </p>
    </NowCard>
  );

  const presetButtons = presets.map((p) => (
    <Button key={p} variant={l === p ? "dark" : "outline"} onClick={() => setLot(String(p))} className="h-11! min-w-14 text-16!">
      {p}
    </Button>
  ));

  const form =
    mode === "list" ? (
      <Card>
        {packingList(setMade)}
      </Card>
    ) : (
      <Card>
        <div className="flex flex-col gap-4">
          <div>
            <p className="mb-1.5 text-14 font-medium text-ink-secondary">Item</p>
            <ChoiceChips
              label="Item"
              value={item}
              onChange={(v) => {
                setItem(v);
                setLot("");
              }}
              options={CREATE_ITEMS.map((i) => ({ value: i, label: PICK_NAME[i] }))}
            />
          </div>
          {item === "tshirt" && (
            <div>
              <p className="mb-1.5 text-14 font-medium text-ink-secondary">Size</p>
              <ChoiceChips label="T-shirt size" value={size} onChange={(v) => setSize(v)} options={SIZES.map((s) => ({ value: s, label: s }))} />
            </div>
          )}
          <RetailLine retail={retail} item={item} size={size} />
          {wide ? (
            <>
              <div>
                <p className="mb-1.5 text-14 font-medium text-ink-secondary">Each box holds</p>
                <div className="flex flex-wrap items-center gap-2">
                  {presetButtons}
                  <input
                    aria-label="Each box holds (type a number)"
                    inputMode="numeric"
                    placeholder={presets.length ? "Other" : "How many"}
                    value={presets.includes(l ?? -1) ? "" : lot}
                    onChange={(e) => setLot(e.target.value)}
                    className="h-11 w-28 rounded-6 border border-line bg-white px-3 text-16 tabular-nums text-ink"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-3">
                <NowField label="How many boxes" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} className="w-40" />
                <NowField label="Supplier box no. (optional)" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={40} className="w-56" />
              </div>
              {makeButton}
            </>
          ) : (
            // /v (14 Dec): the two counts side by side, so the screen fits without scrolling; presets under them.
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-3">
                <NowField label="Each box holds" inputMode="numeric" placeholder="How many" value={lot} onChange={(e) => setLot(e.target.value)} />
                <NowField label="How many boxes" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
              </div>
              {presets.length > 0 && <div className="flex flex-wrap gap-2">{presetButtons}</div>}
            </div>
          )}
        </div>
      </Card>
    );

  const main = (
    <div className="flex flex-col gap-4">
      {/* Packing lists are the admin's (14 Dec): on /v Create is typed only. */}
      {wide && (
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
      )}
      {mode === "type" && summary}
      {form}
      <ResultBanner banner={banner} />
      {!wide && mode === "type" && <StickyActions>{makeButton}</StickyActions>}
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

type Held = {
  code: string;
  text: string;
  /** Where it goes next (0063): a BIB file into a BIB box, anything else to a location. */
  into: "location" | "bibbox";
  /** 0069: the one location it goes to (TSHIRT-M, BAG, BIB); null = any (SUPERHERO) or a BIB file. */
  home: string | null;
};

/** A box just made at Inbound (0069): put away next, to its own location; done once put away there. */
export type QueuedBox = { code: string; home: string | null; done: boolean };

/** A BIB file as stock-lookup answers it (0065): empty, or what Fill a file put in it. */
export type FileAnswer = {
  code: string;
  filled: boolean;
  /** "BIB 42001–42100" or "SUPERHERO"; "" when empty. */
  holds: string;
  race: string;
  hero: boolean;
  count: number;
  box: string | null;
  location: string | null;
};

/** stock-lookup's answer: the stock box, BIB file or BIB box (0063) a label names. */
export type LookupAnswer = {
  ok: boolean;
  message?: string;
  box?: StockBoxDetail;
  folder?: FileAnswer;
  bibBox?: { code: string; location: string | null; files: string[] };
};

/** What can be put away (0063): a stock box or BIB box goes to a location, a BIB file into a BIB box. */
const PLACEABLE = new Set(["stock_box", "bib_file", "bib_box"]);
const FIRST_SCAN = "Scan a stock box (T-XS-1…), BIB file (FA-1…) or BIB box (BIB-1…) label";

export function PlaceView({
  wide,
  station,
  onReprint,
  onPlaced,
  lookup,
  place,
  practice = false,
  pretend = null,
  ensureStation,
  kitsOnly = false,
  onFill,
  queue = [],
  toMove = [],
  waiting = [],
  onQueued,
  onClearQueue,
  startBanner = null,
}: {
  /** 0070: put-away boxes whose location changed (switched Retail ↔ Corporate): the same two scans move each. */
  toMove?: { code: string; at: string; home: string }[];
  /** Every stock box not put away yet, made on any phone: listed so none is forgotten (a new Make boxes replaces the queue). */
  waiting?: { code: string; home: string | null }[];
  /** 0069: what Make boxes said (made, labels printing or not), shown when Put away opens after it. */
  startBanner?: Alert | null;
  /** 0069: the boxes just made at Create, each with its location, put away one after another. */
  queue?: QueuedBox[];
  /** A queued box was put away (or was already there). */
  onQueued?: (code: string) => void;
  onClearQueue?: () => void;
  /** The Kits screen (0064, choice A): kit boxes only, refused on the phone before the server is asked. */
  kitsOnly?: boolean;
  /** 0065: a BIB file not filled yet offers "Fill it now" (opens Fill a file with it). */
  onFill?: (code: string) => void;
  /** The Inventory page: the scan on the left, Done here on the right from lg. */
  wide: boolean;
  station: string | null;
  /** /v: Reprint a label asks for the printer first when none is saved (null = not picked). */
  ensureStation?: () => Promise<string | null>;
  /** /v only (spec 5.3): Reprint a label under the scan. The Inventory page reprints from Correct. */
  onReprint?: (code: string) => Promise<Alert>;
  onPlaced: () => void;
  /** stock-lookup. */
  lookup: (code: string) => Promise<LookupAnswer>;
  /** stock-place: put the box or folder at the location, or move it there. */
  place: (box: string, location: string) => Promise<{ ok: boolean; message?: string; result?: string }>;
  /** Practice runs: practice codes become what they stand for; the Pretend scan for the code expected now. */
  practice?: boolean;
  pretend?: Pretend | null;
}) {
  const [held, setHeld] = useState<Held | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Alert | null>(startBanner);
  const [done, setDone] = useState<{ key: number; text: string }[]>([]);
  // 0065: the file Put away refused because it isn't filled yet ("Fill it now").
  const [unfilled, setUnfilled] = useState<string | null>(null);
  // Reprint a label: the scan reprints instead of putting away, until Back.
  const [reprinting, setReprinting] = useState(false);
  // Boxes put away from here: off the Not put away list at once (the board catches up on its refresh).
  const [placed, setPlaced] = useState<string[]>([]);

  /** The first scan of a put-away: true = the box or folder is in hand (beep). */
  async function hold(code: string): Promise<boolean> {
    setBusy(true);
    const res = await lookup(code);
    setBusy(false);
    if (!res.ok) {
      buzzFor(false);
      setHeld(null);
      setBanner(alertFrom(false, res.message ?? "Try again"));
      return false;
    }
    let text: string;
    let into: Held["into"] = "location";
    let home: string | null = null;
    if (res.box) {
      const b = res.box;
      home = itemHome(b.item, b.size, b.retail);
      text = `${b.code} · ${boxWhat(b.item, b.size, b.qtyLeft)} · ${boxWhere(b)}`;
    } else if (res.folder) {
      const f = res.folder;
      if (!f.filled && !reprinting) {
        // 0065 (choice D): a file is filled before it goes into a BIB box.
        buzzFor(false);
        setHeld(null);
        setUnfilled(f.code);
        setBanner({ tone: "error", title: `Fill ${f.code} first`, text: "Scan its first and last BIB on Fill a file." });
        return false;
      }
      into = "bibbox";
      home = f.box;
      text = `${f.code} · ${f.filled ? f.holds : "empty"} · ${f.box ? `in ${f.box}${f.location ? ` at ${f.location}` : ""}` : "not in a BIB box"}`;
    } else {
      const b = res.bibBox!;
      home = "BIB";
      const files = b.files.length === 1 ? "1 file" : `${b.files.length} files`;
      text = `${b.code} · ${files} · ${b.location ? `at ${b.location}` : "not put away"}`;
    }
    setHeld({ code, text, into, home });
    setUnfilled(null);
    setBanner({
      tone: "note",
      title: text,
      text:
        into === "bibbox"
          ? home
            ? `It is kept in ${home}: scan ${home}.`
            : "Now scan the BIB box it goes into."
          : home
            ? `Take it to ${home} and scan the ${home} label.`
            : "Now scan the location.",
    });
    return true;
  }

  async function putAway(box: string, location: string): Promise<boolean> {
    setBusy(true);
    const res = await place(box, location);
    setBusy(false);
    buzzFor(res.ok);
    setBanner(alertFrom(res.ok, res.message ?? (res.ok ? "Done" : "Try again")));
    const msg = res.message ?? "";
    const fillFirst = /^Fill (F[A-Z]-\d+) first/.exec(msg);
    if (fillFirst) setUnfilled(fillFirst[1]);
    // A wrong location keeps the box in hand: scan the right one (0069: "goes to TSHIRT-M, not …"). Anything else
    // starts over.
    if (!res.ok && /^Unknown location|goes into a BIB box| goes to | belongs in /.test(msg)) return false;
    setHeld(null);
    if (res.ok && onQueued && queue.some((q) => q.code === box)) onQueued(box);
    if (res.ok) setPlaced((p) => [...p, box]);
    if (res.ok) {
      setDone((d) => [{ key: Date.now(), text: msg }, ...d].slice(0, 8));
      if (res.result !== "same") onPlaced();
    }
    return res.ok;
  }

  /** One put-away scan: true = taken (beep), false = refused (low tone). */
  async function onScan(raw: string): Promise<ScanVerdict> {
    const v = normCode(raw);
    if (isOldCode(v)) {
      buzzFor(false);
      setBanner({ tone: "error", title: OLD_LABEL });
      return false;
    }
    const kind = codeKind(v);
    if (kitsOnly && kind && !isKitBox(v)) {
      buzzFor(false);
      setBanner({ tone: "error", title: KIT_BOXES_ONLY });
      return false;
    }
    // A BIB box is a second scan when a file is in hand, else the first.
    if (kind && PLACEABLE.has(kind) && !(kind === "bib_box" && held?.into === "bibbox")) return hold(v);
    if (!held) {
      buzzFor(false);
      setBanner({ tone: "error", title: kind ? FIRST_SCAN : "Scan the box first, then where it goes" });
      return false;
    }
    return putAway(held.code, v);
  }

  /** Reprint a label: the box or folder must exist (stock-lookup), then its label prints again. */
  async function reprintScan(raw: string): Promise<ScanVerdict> {
    const v = normCode(raw);
    const kind = codeKind(v);
    if (!kind || !PLACEABLE.has(kind) || (kitsOnly && !isKitBox(v))) {
      buzzFor(false);
      setBanner({ tone: "error", title: isOldCode(v) ? OLD_LABEL : kitsOnly ? KIT_BOXES_ONLY : FIRST_SCAN });
      return false;
    }
    setBusy(true);
    const found = await lookup(v);
    const sent = found.ok && onReprint ? await onReprint(v) : alertFrom(false, found.message ?? "Try again");
    setBusy(false);
    buzzFor(sent.tone === "done");
    setBanner(sent);
    return sent.tone === "done";
  }

  // 0069: the next box just made, and how far the list is.
  const queued = queue.find((q) => !q.done) ?? null;
  const queuedDone = queue.filter((q) => q.done).length;
  // Boxes not put away yet that aren't in the list just made (made earlier, or on another phone): the next one when the
  // list is done, so a box made and left is never forgotten.
  const left = waiting.filter((w) => !placed.includes(w.code) && !queue.some((q) => q.code === w.code) && (!kitsOnly || isKitBox(w.code)));
  const next = queued ?? left[0] ?? null;

  // The Now card (docs/volunteer-now-card-design.md 3, Inbound): the scan, and which of the two it is.
  const scan = (
    <NowCard
      label={
        reprinting
          ? "Reprint a label"
          : `Put away · ${held ? 2 : 1} of 2${queued ? ` · box ${queuedDone + 1} of ${queue.length}` : ""}`
      }
      title={
        reprinting ? (
          kitsOnly ? "Scan the kit box to reprint" : "Scan the box, BIB file or BIB box to reprint"
        ) : held ? (
          held.home ? (
            <>
              {held.into === "bibbox" ? "Put" : "Take"} <span className="whitespace-nowrap">{held.code}</span>{" "}
              {held.into === "bibbox" ? "in" : "to"} <span className="whitespace-nowrap">{held.home}</span>, scan{" "}
              <span className="whitespace-nowrap">{held.home}</span>
            </>
          ) : (
            <>
              Now scan {held.into === "bibbox" ? "the BIB box" : "the location"} for <span className="whitespace-nowrap">{held.code}</span>
            </>
          )
        ) : next ? (
          <>
            Scan <span className="whitespace-nowrap">{next.code}</span>
            {next.home ? (
              <>
                , then take it to <span className="whitespace-nowrap">{next.home}</span>
              </>
            ) : null}
          </>
        ) : kitsOnly ? (
          "Scan the kit box"
        ) : (
          "Scan the box, BIB file or BIB box"
        )
      }
    >
      {reprinting ? (
        <>
          <ScanInput
            key="reprint"
            big
            label={station ? (kitsOnly ? "Kit box label (KIT-…)" : "Box, BIB file or BIB box label") : "Pick a print station first"}
            onScan={reprintScan}
            disabled={busy || !station}
          />
          <p className="text-14 text-ink-muted">Prints its label again{station ? ` on ${station}` : ""}. Nothing else changes.</p>
          <Button
            className="h-11! self-start"
            onClick={() => {
              setReprinting(false);
              setBanner(null);
            }}
          >
            <Icon name="undo" size={16} />
            Back to put away
          </Button>
        </>
      ) : (
        <>
          <ScanInput
            key="place"
            big
            cameraRun
            answer={banner}
            label={
              held
                ? held.into === "bibbox"
                  ? `BIB box label (${held.home ?? "BIB-…"})`
                  : held.home
                    ? `Location label (${held.home})`
                    : kitsOnly
                      ? "Location label (KIT)"
                      : "Location label (TSHIRT-M, BIB…)"
                : kitsOnly
                  ? "Kit box label (KIT-…)"
                  : next
                    ? `Box label (${next.code})`
                    : "Box, BIB file or BIB box label"
            }
            onScan={onScan}
            disabled={busy}
            practice={practice}
            pretend={pretend}
          />
          {held && (
            <Button className="h-11! self-start" onClick={() => setHeld(null)}>
              <Icon name="undo" size={16} />
              Clear {held.code}
            </Button>
          )}
          {unfilled && !held && onFill && (
            <Button variant="dark" className="h-11! self-start" onClick={() => onFill(unfilled)}>
              Fill {unfilled} now
            </Button>
          )}
          <p className="text-14 text-ink-muted">
            {kitsOnly
              ? "Kit boxes go to the KIT location. The same two scans move them."
              : "A BIB file goes into a BIB box; each box goes to its own location (TSHIRT-M, BAG, BIB…; Retail kit parts to KIT-PREP). The same two scans move them."}
          </p>
          {onReprint && (
            <Button
              className="h-11! self-start"
              onClick={async () => {
                if (!station && ensureStation && !(await ensureStation())) return;
                setHeld(null);
                setBanner(null);
                setReprinting(true);
              }}
            >
              <Icon name="print" size={16} />
              Reprint a label
            </Button>
          )}
        </>
      )}
    </NowCard>
  );

  const doneCard = (done.length > 0 || wide) && (
    <Card title="Done here">
      {done.length === 0 ? (
        <p className="text-14 text-ink-muted">{kitsOnly ? "Kit boxes" : "Boxes and BIB files"} put away from here show up here.</p>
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

  // 0070: boxes switched between Retail and Corporate after put away: they now belong at another location.
  const moveCard = toMove.length > 0 && (
    <Card title={`To move · ${toMove.length}`}>
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
        Switched between Retail and Corporate after put away. Scan the box, then the location it goes to now.
      </p>
      <ul className="divide-y divide-line-secondary">
        {toMove.map((m) => (
          <li key={m.code} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="text-16 font-semibold text-ink">{m.code}</span>
            <span className="text-14 text-ink-tertiary">
              {m.at} → <span className="font-semibold text-ink">{m.home}</span>
            </span>
            <span className="ml-auto">
              <StatusPill tone="pending">Move</StatusPill>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );

  // Every other box made and not put away yet, from any phone.
  const waitingCard = left.length > 0 && (
    <Card title={`Not put away · ${left.length}`}>
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
        Made{queue.length > 0 ? " earlier" : ""} and not put away yet. Scan each box, then its location.
      </p>
      <ul className="divide-y divide-line-secondary">
        {left.map((w) => (
          <li key={w.code} className="flex items-center gap-3 py-2">
            <span className="text-16 font-semibold text-ink">{w.code}</span>
            <span className="text-14 text-ink-tertiary">→ {w.home ?? "any location"}</span>
            <span className="ml-auto">{w.code === next?.code && <StatusPill tone="pending">Next</StatusPill>}</span>
          </li>
        ))}
      </ul>
    </Card>
  );

  // 0069: the boxes just made, each with its location, ticked as they are put away.
  const queueCard = queue.length > 0 && (
    <Card
      title={`To put away · ${queuedDone} of ${queue.length}`}
      actions={
        onClearQueue && (
          <Button size="sm" onClick={onClearQueue}>
            {queued ? "Clear list" : "Done"}
          </Button>
        )
      }
    >
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
        {queued ? "Stick a label on each box, then put each one away at its location." : "All put away."}
      </p>
      <ul className="divide-y divide-line-secondary">
        {queue.map((q) => (
          <li key={q.code} className="flex items-center gap-3 py-2">
            <span className={`text-16 font-semibold ${q.done ? "text-ink-muted line-through" : "text-ink"}`}>{q.code}</span>
            <span className="text-14 text-ink-tertiary">→ {q.home ?? "any location"}</span>
            <span className="ml-auto">
              {q.done ? (
                <StatusPill tone="active">Put away</StatusPill>
              ) : q.code === queued?.code ? (
                <StatusPill tone="pending">Next</StatusPill>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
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
        {queueCard}
        {waitingCard}
        {moveCard}
        {doneCard}
      </div>
    );
  }
  return (
    <div className={WIDE_GRID}>
      {main}
      <div className="flex flex-col gap-4">
        {queueCard}
        {waitingCard}
        {moveCard}
        {doneCard}
      </div>
    </div>
  );
}
