"use client";

import { useState } from "react";
import { Button, Icon } from "@/components/ds";
import type { InvItemSetup } from "@/lib/inventory";
import { ITEM_NAME, KIT_PARTS, fmt, type KitBuild, type KitPart, type KitPick } from "@/lib/inventory-shared";
import type { Pretend } from "../../../../v/practice/practice-codes";
import ScanInput from "../ScanInput";
import NowCard, { NOW_BUTTON, NowField } from "../NowCard";
import { int, type Jobs } from "./InboundViews";

/**
 * An open kit build (0050, choice J), moved out of MakeKits.tsx (docs/v-practice-run-part2-design.md 7.1): the four
 * counts, the box being taken from, Undo last, Cancel, and the kit boxes once all are in. Every call goes through act:
 * MakeKits passes the API, the practice run its own.
 */

/** A kit build call's answer. */
export type KitAnswer = { build?: KitBuild | null; codes?: string[]; print?: { ok: boolean; message?: string; jobs: Jobs } };
/** One kit build call. */
export type Act = (body: Record<string, unknown>, changed?: boolean) => Promise<(KitAnswer & { ok: boolean; message?: string }) | null>;

/** An open build: the four counts, the box being taken from, Undo last, Cancel, and Finish once all are in. */
export function OpenBuild({
  build,
  items,
  station,
  busy,
  act,
  onFinished,
  practice = false,
  pretend = null,
  ensureStation,
}: {
  build: KitBuild;
  items: InvItemSetup[];
  station: string | null;
  busy: boolean;
  act: Act;
  /** at: the printer the labels went to. */
  onFinished: (res: KitAnswer & { message?: string }, at: string) => void;
  /** /v: the printer, asked for in a pop-up when none is saved (null = not picked). */
  ensureStation?: () => Promise<string | null>;
  /** Practice runs: practice codes become what they stand for; the Pretend scan for the code expected now. */
  practice?: boolean;
  pretend?: Pretend | null;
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
  // Last in, first out (loadKitBuild): the first box to scan, and whether the scanned box is one of the suggested.
  const next = KIT_PARTS.filter((p) => build.counts[p] < build.qty)
    .map((p) => build.picks?.[p]?.[0])
    .find((x): x is KitPick => x !== undefined);
  const srcPicks = src ? build.picks?.[src.item] : undefined;
  const offPick = src && srcPicks && srcPicks.length > 0 && !srcPicks.some((x) => x.code === src.code) ? srcPicks[0] : null;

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
    // The Now card (docs/volunteer-now-card-design.md 3, Inbound): what the build needs next.
    <NowCard
      label={
        <>
          <span className="font-mono">{build.code}</span> · {fmt(build.qty)} {build.qty === 1 ? "kit" : "kits"}
        </>
      }
      title={
        allIn ? (
          "All parts in: pick the kit box size"
        ) : src ? (
          <>
            Take from <span className="whitespace-nowrap font-mono">{src.code}</span>: how many?
          </>
        ) : next ? (
          <>
            Scan <span className="whitespace-nowrap font-mono">{next.code}</span>
          </>
        ) : (
          "Scan a Retail box (T-M-1, WB-1…)"
        )
      }
    >
      <ul className="divide-y divide-line-secondary">
        {KIT_PARTS.map((p: KitPart) => {
          const done = build.counts[p] >= build.qty;
          const picks = done ? undefined : build.picks?.[p];
          return (
            <li key={p} className="py-2">
              <div className="flex items-center gap-3">
                <span className="w-32 shrink-0 text-16 text-ink">{ITEM_NAME[p]}</span>
                <span className={`flex-1 text-16 tabular-nums ${done ? "font-semibold text-ink" : "text-ink-secondary"}`}>
                  {fmt(build.counts[p])} of {fmt(build.qty)}
                </span>
                {done && <Icon name="check" size={18} />}
              </div>
              {picks && picks.length === 0 && (
                <p className="mt-0.5 text-14 text-on-tint-orange">No Retail {ITEM_NAME[p].toLowerCase()} box put away</p>
              )}
              {picks?.map((x) => (
                <p key={x.code} className="mt-0.5 text-14 text-ink-secondary">
                  {x.take === x.qtyLeft ? `Take all ${fmt(x.take)}` : `Take ${fmt(x.take)} of ${fmt(x.qtyLeft)}`} from{" "}
                  <span className="font-mono font-semibold text-ink">{x.code}</span>
                  {x.open ? " (open)" : ""}
                  {x.location ? ` · ${x.location}` : ""}
                </p>
              ))}
            </li>
          );
        })}
      </ul>

      {!allIn && (
        <div>
          <ScanInput
            big
            label="Scan a Retail box (T-M-1, WB-1…)"
            practice={practice}
            pretend={pretend}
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
              {offPick && (
                <p className="mt-1 text-14 text-on-tint-orange">
                  Not the box to use: take from <span className="font-mono font-semibold">{offPick.code}</span> first (newest
                  in), then scan it.
                </p>
              )}
              <form
                className="mt-3 flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void add(int(qty));
                }}
              >
                <NowField label="How many" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} className="w-28" />
                {weighs && (
                  <NowField
                    label={`Weight (g) · 1 = ${weigh!.unitG} g`}
                    inputMode="decimal"
                    value={grams}
                    onChange={(e) => setGrams(e.target.value)}
                    className="w-40"
                  />
                )}
                <Button type="submit" variant="dark" className="h-11! px-5! text-16!" disabled={busy || int(qty) === null}>
                  Add
                </Button>
                {take > 0 && (
                  <Button type="button" className="h-11! text-16!" disabled={busy} onClick={() => void add(take)}>
                    {take === src.qtyLeft ? `Take all ${fmt(take)}` : `Take ${fmt(take)}`}
                  </Button>
                )}
              </form>
              {weighs && <p className="mt-1 text-14 text-ink-muted">Weigh them too: the scale checks your count.</p>}
            </div>
          )}
        </div>
      )}

      {allIn && (
        <div>
          <p className="mb-1.5 text-14 font-medium text-ink-secondary">Kit box size</p>
          <div className="flex flex-wrap items-center gap-2">
            {presets.map((p) => (
              <Button key={p} variant={l === p ? "dark" : "outline"} onClick={() => setLot(String(p))} className="h-11! min-w-14 text-16!">
                {p}
              </Button>
            ))}
            <input
              aria-label="Kit box size (type a number)"
              inputMode="numeric"
              placeholder={presets.length ? "Other" : "Kits per box"}
              value={presets.includes(l ?? -1) ? "" : lot}
              onChange={(e) => setLot(e.target.value)}
              className="h-11 w-28 rounded-6 border border-line bg-white px-3 text-16 tabular-nums text-ink"
            />
          </div>
          <Button
            variant="dark"
            className={`mt-3 ${NOW_BUTTON}`}
            disabled={busy || (!station && !ensureStation) || boxes === null}
            onClick={async () => {
              const at = station ?? (ensureStation ? await ensureStation() : null);
              if (!at) return;
              const res = await act({ action: "kit-build-finish", buildId: build.id, lot: l, station: at });
              if (res?.ok) {
                setLot("");
                onFinished(res, at);
              }
            }}
          >
            <Icon name="box" size={18} />
            {!station && !ensureStation
              ? "Pick a print station first"
              : busy
                ? "Making…"
                : boxes === null
                  ? "Pick the kit box size"
                  : `Make ${boxes} kit ${boxes === 1 ? "box" : "boxes"}`}
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-line-secondary pt-3">
        <Button className="h-11!" disabled={busy || build.lines.length === 0} onClick={() => void act({ action: "kit-build-undo", buildId: build.id })}>
          <Icon name="undo" size={14} />
          Undo last
        </Button>
        {asking ? (
          <>
            <span className="text-14 text-ink">Put everything from {build.code} back?</span>
            <Button
              className="h-11!"
              variant="red"
              disabled={busy}
              onClick={async () => {
                await act({ action: "kit-build-cancel", buildId: build.id });
                setAsking(false);
              }}
            >
              Yes, cancel
            </Button>
            <Button className="h-11!" disabled={busy} onClick={() => setAsking(false)}>
              Keep it
            </Button>
          </>
        ) : (
          <Button className="h-11!" disabled={busy} onClick={() => setAsking(true)}>
            Cancel build
          </Button>
        )}
      </div>
      {build.lines.length > 0 && (
        <ul className="text-14 text-ink-tertiary">
          {build.lines.slice(0, 5).map((ln, i) => (
            <li key={i}>
              +{fmt(ln.qty)} × {ITEM_NAME[ln.item]} from <span className="font-mono">{ln.stock}</span>
            </li>
          ))}
        </ul>
      )}
    </NowCard>
  );
}
