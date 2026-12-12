"use client";

import { useEffect, useState } from "react";
import { Button, Card, Icon, TextField } from "@/components/ds";
import type { InvItemSetup } from "@/lib/inventory";
import { ITEM_NAME, KIT_PARTS, fmt, retailRow, type KitBuild, type KitPart, type RetailBoard } from "@/lib/inventory-shared";
import ScanInput, { ResultBanner, alertFrom, type Alert } from "../ScanInput";
import { postInventory } from "../inventory-client";
import { buzz } from "../expo-client";
import { MadeList, REPRINT_WHERE, WIDE_GRID } from "./PackingList";

type Jobs = { id: string; ref: string }[];
type Answer = { build?: KitBuild | null; codes?: string[]; print?: { ok: boolean; message?: string; jobs: Jobs } };

const int = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);
const buzzFor = (ok: boolean) => (ok ? buzz(150) : navigator.vibrate?.([200, 120, 200]));

/**
 * Make kits (0050, choice J; spec section 10). Start a build of N kits, scan a Retail box of bags, bottles, napkins
 * or bib clip sets and take from it (typed, or weighed where the item is), until each of the four reaches N. Then
 * pick the kit box size: the kit boxes are made (Retail), their labels print at the phone's station, and they are
 * put away at the Kits location with the Put away tab. Undo last puts the last lot back; Cancel puts everything back.
 * Codes, items and counts only.
 */
export default function MakeKits({
  eventId,
  isAdmin,
  items,
  retail,
  station,
  onChanged,
  onPrinted,
  wide = false,
}: {
  eventId: string;
  isAdmin: boolean;
  items: InvItemSetup[];
  retail: RetailBoard | null;
  station: string | null;
  /** The board changed (stock taken, kits made): reload it. Awaited when a build ends (see act). */
  onChanged: () => Promise<void>;
  onPrinted: (jobs: Jobs) => void;
  /** The Inventory page: the build on the left, Open kit builds (always) on the right from lg up. */
  wide?: boolean;
}) {
  // undefined = loading.
  const [build, setBuild] = useState<KitBuild | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Alert | null>(null);
  const [made, setMade] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    void postInventory<{ build?: KitBuild | null }>({ action: "kit-build", eventId }).then((res) => {
      if (!live) return;
      if (res.ok) setBuild(res.build ?? null);
      else setBanner(alertFrom(false, res.message ?? "Can't reach the server"));
    });
    return () => {
      live = false;
    };
  }, [eventId]);

  /**
   * One step: the answer's banner, and the build as it is now. When the build ends (finished or cancelled) the board
   * is reloaded before the Start screen shows, so its kit count and open builds are never the old ones.
   */
  async function act(body: Record<string, unknown>, changed = true): Promise<(Answer & { ok: boolean; message?: string }) | null> {
    setBusy(true);
    const res = await postInventory<Answer>({ ...body, eventId });
    // A build ended: this volunteer's own (the answer has no build any more), or one an admin cancelled.
    const ended = res.ok && (body.action === "kit-build-cancel" || ("build" in res && !res.build && build !== null));
    if (res.ok && changed && ended) await onChanged();
    setBusy(false);
    buzzFor(res.ok);
    setBanner(alertFrom(res.ok, res.message ?? (res.ok ? "Done" : "Try again")));
    if ("build" in res) setBuild(res.build ?? null);
    if (res.ok && changed && !ended) void onChanged();
    return res;
  }

  if (!retail) {
    return (
      <Card>
        <p className="text-14 text-ink-muted">Run migration 0050 first: Make kits isn&apos;t in the database yet.</p>
      </Card>
    );
  }
  if (build === undefined) {
    return (
      <Card>
        <p className="text-14 text-ink-muted">Loading…</p>
        <ResultBanner banner={banner} />
      </Card>
    );
  }

  const builds = isAdmin && (wide || retail.openBuilds.length > 0) ? <OpenBuilds retail={retail} busy={busy} act={act} /> : null;
  const main = (
    <div className="flex flex-col gap-4">
      {build ? (
        <OpenBuild
          build={build}
          items={items}
          station={station}
          busy={busy}
          act={act}
          onFinished={(res) => {
            onPrinted(res.print?.ok ? res.print.jobs : []);
            setMade(res.codes ?? []);
            if (res.print && !res.print.ok) {
              setBanner({ tone: "warn", title: res.message ?? "Kits made", text: `Labels not sent: ${res.print.message ?? "try again"}. ${REPRINT_WHERE}` });
            } else if (station) {
              setBanner({ tone: "done", title: res.message ?? "Kits made", text: `Printing on ${station}` });
            }
          }}
        />
      ) : (
        <StartBuild retail={retail} busy={busy} act={act} onStart={() => setMade([])} />
      )}
      {/* On the phone the open builds show only while starting one, as before. */}
      {!wide && !build && builds}
      <ResultBanner banner={banner} />
      <MadeList codes={made.map((code) => ({ code, retail: true }))} />
    </div>
  );
  if (!wide) return main;
  return (
    <div className={WIDE_GRID}>
      {main}
      {builds}
    </div>
  );
}

type Act = (body: Record<string, unknown>, changed?: boolean) => Promise<(Answer & { ok: boolean; message?: string }) | null>;

/** No open build: the kits made against the need, and how many to make. */
function StartBuild({ retail, busy, act, onStart }: { retail: RetailBoard; busy: boolean; act: Act; onStart: () => void }) {
  const [qty, setQty] = useState("");
  const kit = retailRow(retail, "kit", null);
  const n = int(qty);
  const valid = n !== null && n >= 1 && n <= 5000;

  return (
    <Card>
      <p className="text-16 text-ink">
        Kits: <span className="font-semibold tabular-nums">{fmt(kit?.have ?? 0)}</span> made of{" "}
        <span className="font-semibold tabular-nums">{fmt(kit?.need ?? 0)}</span> needed
      </p>
      <form
        className="mt-4 flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid) return;
          onStart();
          const res = await act({ action: "kit-build-start", qty: n }, false);
          if (res?.ok) setQty("");
        }}
      >
        <TextField label="How many kits?" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} className="w-36" />
        <Button type="submit" variant="dark" className="h-10!" disabled={busy || !valid}>
          <Icon name="kit" size={16} />
          Start
        </Button>
      </form>
      <p className="mt-2 text-12 text-ink-muted">
        Each kit takes a bag, a bottle, a napkin and a bib clip set, from Retail boxes that are put away.
      </p>
    </Card>
  );
}

/** Admins: every open kit build, theirs too, each with Cancel (everything taken goes back). */
function OpenBuilds({ retail, busy, act }: { retail: RetailBoard; busy: boolean; act: Act }) {
  const [asking, setAsking] = useState<string | null>(null);
  return (
    <Card title="Open kit builds">
      {retail.openBuilds.length === 0 ? (
        <p className="text-14 text-ink-muted">No open kit builds.</p>
      ) : (
        <ul className="divide-y divide-line-secondary">
          {retail.openBuilds.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
              <span className="font-mono text-14 font-semibold text-ink">{b.code}</span>
              <span className="text-14 text-ink-secondary">
                {fmt(b.qty)} {b.qty === 1 ? "kit" : "kits"} · {b.by}
              </span>
              {asking === b.id ? (
                <span className="ml-auto flex flex-wrap items-center gap-2">
                  <span className="text-14 text-ink">Put everything from {b.code} back?</span>
                  <Button
                    size="sm"
                    variant="red"
                    disabled={busy}
                    onClick={async () => {
                      await act({ action: "kit-build-cancel", buildId: b.id });
                      setAsking(null);
                    }}
                  >
                    Yes, cancel
                  </Button>
                  <Button size="sm" disabled={busy} onClick={() => setAsking(null)}>
                    Keep it
                  </Button>
                </span>
              ) : (
                <Button size="sm" className="ml-auto" disabled={busy} onClick={() => setAsking(b.id)}>
                  Cancel
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** An open build: the four counts, the box being taken from, Undo last, Cancel, and Finish once all are in. */
function OpenBuild({
  build,
  items,
  station,
  busy,
  act,
  onFinished,
}: {
  build: KitBuild;
  items: InvItemSetup[];
  station: string | null;
  busy: boolean;
  act: Act;
  onFinished: (res: Answer & { message?: string }) => void;
}) {
  const [qty, setQty] = useState("");
  const [grams, setGrams] = useState("");
  const [lot, setLot] = useState("");
  const [asking, setAsking] = useState(false);
  const src = build.source;
  const allIn = KIT_PARTS.every((p) => build.counts[p] >= build.qty);
  const needed = src ? build.qty - build.counts[src.item] : 0;
  const take = src ? Math.min(src.qtyLeft, needed) : 0;
  const weigh = src ? items.find((i) => i.item === src.item) : undefined;
  const weighs = Boolean(weigh?.weigh && weigh.unitG);
  const presets = items.find((i) => i.item === "kit")?.lotSizes ?? [];
  const l = int(lot);
  const boxes = l && l >= 1 ? Math.ceil(build.qty / l) : null;

  async function add(n: number | null) {
    if (n === null) return;
    const g = grams.trim() === "" ? null : Number(grams.trim());
    if (g !== null && !Number.isFinite(g)) return;
    const res = await act({ action: "kit-build-add", buildId: build.id, qty: n, grams: g });
    if (res?.ok) {
      setQty("");
      setGrams("");
    }
  }

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <p className="text-18 font-semibold text-ink">
          <span className="font-mono">{build.code}</span> · {fmt(build.qty)} {build.qty === 1 ? "kit" : "kits"}
        </p>
      </div>
      <ul className="mt-3 divide-y divide-line-secondary">
        {KIT_PARTS.map((p: KitPart) => {
          const done = build.counts[p] >= build.qty;
          return (
            <li key={p} className="flex items-center gap-3 py-2">
              <span className="w-32 shrink-0 text-16 text-ink">{ITEM_NAME[p]}</span>
              <span className={`flex-1 text-16 tabular-nums ${done ? "font-semibold text-ink" : "text-ink-secondary"}`}>
                {fmt(build.counts[p])} of {fmt(build.qty)}
              </span>
              {done && <Icon name="check" size={18} />}
            </li>
          );
        })}
      </ul>

      {!allIn && (
        <div className="mt-4">
          <ScanInput
            label="Scan a Retail box (SB-…)"
            disabled={busy}
            onScan={async (code) => {
              setQty("");
              setGrams("");
              const res = await act({ action: "kit-build-source", buildId: build.id, box: code }, false);
              return res?.ok ?? false;
            }}
          />
          {src && (
            <div className="mt-3">
              <p className="text-16 text-ink">
                Taking from <span className="font-mono font-semibold">{src.code}</span> · {ITEM_NAME[src.item]} · {fmt(src.qtyLeft)} left
              </p>
              <form
                className="mt-3 flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void add(int(qty));
                }}
              >
                <TextField label="How many" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} className="w-28" />
                {weighs && (
                  <TextField
                    label={`Weight (g) · 1 = ${weigh!.unitG} g`}
                    inputMode="decimal"
                    value={grams}
                    onChange={(e) => setGrams(e.target.value)}
                    className="w-40"
                  />
                )}
                <Button type="submit" variant="dark" className="h-10!" disabled={busy || int(qty) === null}>
                  Add
                </Button>
                {take > 0 && (
                  <Button type="button" className="h-10!" disabled={busy} onClick={() => void add(take)}>
                    {take === src.qtyLeft ? `Take all ${fmt(take)}` : `Take ${fmt(take)}`}
                  </Button>
                )}
              </form>
              {weighs && <p className="mt-1 text-12 text-ink-muted">Weigh them too: the scale checks your count.</p>}
            </div>
          )}
        </div>
      )}

      {allIn && (
        <div className="mt-4">
          <p className="mb-1.5 text-14 font-medium text-ink-secondary">Kit box size</p>
          <div className="flex flex-wrap items-center gap-2">
            {presets.map((p) => (
              <Button key={p} variant={l === p ? "dark" : "outline"} onClick={() => setLot(String(p))} className="min-w-14">
                {p}
              </Button>
            ))}
            <input
              aria-label="Kit box size (type a number)"
              inputMode="numeric"
              placeholder={presets.length ? "Other" : "Kits per box"}
              value={presets.includes(l ?? -1) ? "" : lot}
              onChange={(e) => setLot(e.target.value)}
              className="h-9 w-28 rounded-6 border border-line bg-white px-3 text-14 tabular-nums text-ink"
            />
          </div>
          <Button
            variant="dark"
            className="mt-3 h-12! w-full text-16!"
            disabled={busy || !station || boxes === null}
            onClick={async () => {
              const res = await act({ action: "kit-build-finish", buildId: build.id, lot: l, station });
              if (res?.ok) {
                setLot("");
                onFinished(res);
              }
            }}
          >
            <Icon name="box" size={18} />
            {!station
              ? "Pick a print station first"
              : busy
                ? "Making…"
                : boxes === null
                  ? "Pick the kit box size"
                  : `Make ${boxes} kit ${boxes === 1 ? "box" : "boxes"}`}
          </Button>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line-secondary pt-3">
        <Button size="sm" disabled={busy || build.lines.length === 0} onClick={() => void act({ action: "kit-build-undo", buildId: build.id })}>
          <Icon name="undo" size={14} />
          Undo last
        </Button>
        {asking ? (
          <>
            <span className="text-14 text-ink">Put everything from {build.code} back?</span>
            <Button
              size="sm"
              variant="red"
              disabled={busy}
              onClick={async () => {
                await act({ action: "kit-build-cancel", buildId: build.id });
                setAsking(false);
              }}
            >
              Yes, cancel
            </Button>
            <Button size="sm" disabled={busy} onClick={() => setAsking(false)}>
              Keep it
            </Button>
          </>
        ) : (
          <Button size="sm" disabled={busy} onClick={() => setAsking(true)}>
            Cancel build
          </Button>
        )}
      </div>
      {build.lines.length > 0 && (
        <ul className="mt-3 text-12 text-ink-tertiary">
          {build.lines.slice(0, 5).map((ln, i) => (
            <li key={i}>
              +{fmt(ln.qty)} × {ITEM_NAME[ln.item]} from <span className="font-mono">{ln.stock}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
