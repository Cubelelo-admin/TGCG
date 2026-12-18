"use client";

import { Icon } from "@/components/ds";
import type { RunnerItems } from "@/lib/expo";
import type { SupportStock } from "@/lib/support-shared";

// Same list as TSHIRT_SIZES_ORDER in lib/expo (server-only, so not importable here) and kit_check_items (0038).
const SIZES = ["XS", "S", "M", "L", "XL", "XXL", "XXXL"] as const;
const MAX_TSHIRTS = 5;
const MAX_BAGS = 5;
/** The support desk's SUPERHERO BIBs on one runner (0051, the user's answer 3). */
const MAX_HEROES = 5;

const EMPTY: RunnerItems = { bib: 0, tshirt: {}, bags: 0, superhero: 0 };

export interface EditorRunner {
  id: string;
  name: string;
  bib: string | null;
  /** The remark that allows the edit (desk or special), shown above the runner's items (order mode). */
  note?: string | null;
  /** Support mode: the usual kit's BIB (0057, spec 5.2), a fixed line, never a stepper. */
  usualBib?: 0 | 1;
}

/** "BIB · T-shirt M ×2, L · 2 kit bags", "SUPERHERO BIB" (a child, 0049), or "Nothing". */
export function itemsSummary(items: RunnerItems): string {
  const shirts = Object.entries(items.tshirt)
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => SIZES.indexOf(a as (typeof SIZES)[number]) - SIZES.indexOf(b as (typeof SIZES)[number]))
    .map(([s, n]) => (n > 1 ? `${s} ×${n}` : s));
  const parts = [
    items.bib ? "BIB" : null,
    shirts.length ? `T-shirt ${shirts.join(", ")}` : null,
    items.bags ? `${items.bags} kit bag${items.bags === 1 ? "" : "s"}` : null,
    items.superhero ? (items.superhero > 1 ? `${items.superhero} SUPERHERO BIBs` : "SUPERHERO BIB") : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Nothing";
}

/** Items left after an edit: zero rows dropped, so the request only carries what is given. */
export function cleanItems(items: RunnerItems): RunnerItems {
  return {
    bib: items.bib,
    tshirt: Object.fromEntries(Object.entries(items.tshirt).filter(([, n]) => n > 0)),
    bags: items.bags,
    superhero: items.superhero ?? 0,
  };
}

export const itemCount = (i: RunnerItems) =>
  i.bib + Object.values(i.tshirt).reduce((s, n) => s + n, 0) + i.bags + (i.superhero ?? 0);

const shirtsOf = (i: RunnerItems) => Object.values(i.tshirt).reduce((s, n) => s + n, 0);

/**
 * What is free as the change stands (choice M): the server's free, less what this change adds over the kit the editor
 * opened with (or plus what it gives back). undefined while the counts load (no limit then: the server checks).
 */
function liveFree(free: number | undefined, now: number, before: number | undefined): number | undefined {
  if (free === undefined) return undefined;
  return free - (now - (before ?? now));
}

function Stepper({
  value,
  min = 0,
  max,
  onChange,
  label,
}: {
  value: number;
  min?: number;
  max: number;
  onChange: (n: number) => void;
  label: string;
}) {
  const btn =
    "flex h-9 w-9 items-center justify-center rounded-6 border border-line bg-white text-ink hover:bg-surface-tertiary disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className={btn} aria-label={`One less ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
        <Icon name="minus" size={16} />
      </button>
      <span className="w-6 text-center text-16 font-semibold tabular-nums text-ink">{value}</span>
      <button type="button" className={btn} aria-label={`One more ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>
        <Icon name="plus" size={16} />
      </button>
    </span>
  );
}

/** "12 free" beside a row in support mode; red when none are free. */
function Free({ n }: { n: number | undefined }) {
  if (n === undefined) return null;
  return <span className={`text-12 tabular-nums ${n > 0 ? "text-ink-tertiary" : "font-semibold text-[#B42318]"}`}>{n} free</span>;
}

/** One item: its label (and free count), its stepper. */
function ItemRow({
  label,
  free,
  value,
  max,
  onChange,
}: {
  label: string;
  free?: number;
  value: number;
  max: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex items-baseline gap-2 text-14 text-ink-secondary">
        {label}
        <Free n={free} />
      </span>
      <Stepper label={label} value={value} max={max} onChange={onChange} />
    </div>
  );
}

interface Chip {
  key: string;
  text: string;
  /** Out of stock: struck through, does nothing (spec 5.5). */
  out?: boolean;
  title?: string;
  onAdd: () => void;
}

/** "Add an item" / "Add a T-shirt size": one chip each; a chip brings the item or size in at 1. */
function Chips({ label, ariaLabel, chips }: { label: string; ariaLabel: string; chips: Chip[] }) {
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-14 text-ink-tertiary">{label}</span>
      <div role="group" aria-label={ariaLabel} className="inline-flex flex-wrap gap-0.5 rounded-8 bg-surface-tertiary p-0.5">
        {chips.map((c) => (
          <button
            key={c.key}
            type="button"
            aria-disabled={c.out || undefined}
            title={c.title}
            onClick={() => {
              if (!c.out) c.onAdd();
            }}
            className={`h-[30px] rounded-6 px-2.5 text-14 ${
              c.out ? "cursor-not-allowed text-[#B42318] line-through" : "text-ink-secondary hover:bg-white hover:text-ink"
            }`}
          >
            {c.text}
          </button>
        ))}
      </div>
    </div>
  );
}

const chipTitle = (free: number | undefined, out: boolean) => (out ? "Out of stock" : free === undefined ? undefined : `${free} free`);

/**
 * The items of an order, runner by runner, with + / − (0038). A super user uses it on an open order (special
 * tasks' Edit order, order mode); the support desk on one runner's kit (Change kit, support mode, 0051 choice I).
 * Runners that can't be edited are listed read-only. The server checks every limit again (kit_check_items,
 * kit_support_check_items).
 *
 * Support mode (docs/expo-page-design.md section 5): a fixed BIB line (the BIB is set in Edit registration), then Kit
 * and SUPERHERO BIB, "Add an item", one row per T-shirt size, "Add a T-shirt size". An item at 0 loses its row; a chip
 * brings it back at 1. Each row shows what is free as the change stands; + stops at 0 free and at 5 T-shirts in all,
 * 5 kits, 5 SUPERHERO BIBs. A chip with nothing free is struck through. A child runner (BIB SUPERHERO, 0049 choice N):
 * SUPERHERO BIB only.
 *
 * Order mode (choice L): the same row look; BIB and Kit bag keep their steppers, T-shirt sizes at 0 lose their row and
 * come back from the size chips; no free counts. A child runner: SUPERHERO BIB, 0 or 1.
 */
export default function ItemEditor({
  runners,
  value,
  editable,
  onChange,
  support = false,
  stock = null,
  base,
}: {
  runners: EditorRunner[];
  value: Record<string, RunnerItems>;
  editable: (id: string) => boolean;
  onChange: (next: Record<string, RunnerItems>) => void;
  support?: boolean;
  /** Support mode: the free counts (support-stock). */
  stock?: SupportStock | null;
  /** Support mode: the kit when the editor opened, for the live free counts (choice M). */
  base?: Record<string, RunnerItems>;
}) {
  function set(id: string, items: RunnerItems) {
    onChange({ ...value, [id]: items });
  }

  function supportRows(r: EditorRunner, items: RunnerItems, child: boolean) {
    const was = base?.[r.id];
    const total = shirtsOf(items);
    const put = (next: Partial<RunnerItems>) => set(r.id, { ...items, ...next });
    const tsFree = (s: string) =>
      liveFree(stock ? (stock.tshirt[s]?.free ?? 0) : undefined, items.tshirt[s] ?? 0, was ? (was.tshirt[s] ?? 0) : undefined);
    const others = [
      // 0079: kits are not counted (no desk stacks), so no "free" count for them.
      ...(child ? [] : [{ key: "bags" as const, label: "Kit", max: MAX_BAGS, free: undefined }]),
      { key: "superhero" as const, label: "SUPERHERO BIB", max: MAX_HEROES, free: stock?.superhero.free },
    ].map((o) => ({ ...o, left: liveFree(o.free, items[o.key] ?? 0, was ? (was[o.key] ?? 0) : undefined) }));
    const showBib = !child && (r.usualBib ?? items.bib) === 1;

    return (
      <div className="flex flex-col gap-2.5">
        {showBib && (
          <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
            <span className="text-14 text-ink-secondary">BIB {r.bib}</span>
            <span className="text-12 text-ink-tertiary">Always included · on/off in Edit registration</span>
          </div>
        )}
        {others
          .filter((o) => (items[o.key] ?? 0) > 0)
          .map((o) => {
            const n = items[o.key] ?? 0;
            return (
              <ItemRow
                key={o.key}
                label={o.label}
                free={o.left}
                value={n}
                max={Math.min(o.max, n + Math.max(0, o.left ?? o.max))}
                onChange={(v) => put({ [o.key]: v })}
              />
            );
          })}
        <Chips
          label="Add an item"
          ariaLabel={`Add an item for ${r.name}`}
          chips={others
            .filter((o) => (items[o.key] ?? 0) === 0)
            .map((o) => {
              const out = o.left !== undefined && o.left <= 0;
              return { key: o.key, text: o.label, out, title: chipTitle(o.left, out), onAdd: () => put({ [o.key]: 1 }) };
            })}
        />
        {!child &&
          SIZES.filter((s) => (items.tshirt[s] ?? 0) > 0).map((s) => {
            const n = items.tshirt[s] ?? 0;
            const left = tsFree(s);
            return (
              <ItemRow
                key={s}
                label={`T-shirt ${s}`}
                free={left}
                value={n}
                max={n + Math.max(0, Math.min(MAX_TSHIRTS - total, left ?? MAX_TSHIRTS))}
                onChange={(v) => put({ tshirt: { ...items.tshirt, [s]: v } })}
              />
            );
          })}
        {!child && total < MAX_TSHIRTS && (
          <Chips
            label="Add a T-shirt size"
            ariaLabel={`Add a T-shirt size for ${r.name}`}
            chips={SIZES.filter((s) => (items.tshirt[s] ?? 0) === 0).map((s) => {
              const left = tsFree(s);
              const out = left !== undefined && left <= 0;
              return { key: s, text: s, out, title: chipTitle(left, out), onAdd: () => put({ tshirt: { ...items.tshirt, [s]: 1 } }) };
            })}
          />
        )}
      </div>
    );
  }

  function orderRows(r: EditorRunner, items: RunnerItems, child: boolean) {
    const put = (next: Partial<RunnerItems>) => set(r.id, { ...items, ...next });
    if (child) {
      return (
        <ItemRow label="SUPERHERO BIB" value={items.superhero ?? 0} max={1} onChange={(n) => put({ superhero: n })} />
      );
    }
    const hasBib = Boolean(r.bib && r.bib !== "SUPERHERO");
    const total = shirtsOf(items);
    return (
      <div className="flex flex-col gap-2.5">
        <ItemRow
          label={hasBib ? `BIB ${r.bib}` : "BIB (none given)"}
          value={items.bib}
          max={hasBib ? 1 : 0}
          onChange={(n) => put({ bib: n as 0 | 1 })}
        />
        {SIZES.filter((s) => (items.tshirt[s] ?? 0) > 0).map((s) => {
          const n = items.tshirt[s] ?? 0;
          return (
            <ItemRow
              key={s}
              label={`T-shirt ${s}`}
              value={n}
              max={n + (MAX_TSHIRTS - total)}
              onChange={(v) => put({ tshirt: { ...items.tshirt, [s]: v } })}
            />
          );
        })}
        <ItemRow label="Kit bag" value={items.bags} max={MAX_BAGS} onChange={(n) => put({ bags: n })} />
        {total < MAX_TSHIRTS && (
          <Chips
            label="Add a T-shirt size"
            ariaLabel={`Add a T-shirt size for ${r.name}`}
            chips={SIZES.filter((s) => (items.tshirt[s] ?? 0) === 0).map((s) => ({
              key: s,
              text: s,
              onAdd: () => put({ tshirt: { ...items.tshirt, [s]: 1 } }),
            }))}
          />
        )}
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-4">
      {runners.map((r) => {
        const items: RunnerItems = value[r.id] ?? EMPTY;
        const canEdit = editable(r.id);
        const child = r.bib === "SUPERHERO";
        // Support mode edits one runner inside their card: no name, remark or frame again.
        if (support && canEdit) return <li key={r.id}>{supportRows(r, items, child)}</li>;
        return (
          <li key={r.id} className="rounded-8 border border-line-secondary p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-16 font-semibold text-ink">{r.name}</span>
              <span className="text-14 text-ink-tertiary">{r.bib ? (child ? "child runner, no BIB" : `BIB ${r.bib}`) : "No BIB"}</span>
            </div>
            {r.note && (
              <p className="mt-2 rounded-6 border border-[#FEDF89] bg-tint-orange px-3 py-2 text-14 text-on-tint-orange">{r.note}</p>
            )}
            {!canEdit ? (
              <p className="mt-2 text-14 text-ink-tertiary">{itemsSummary(items)}</p>
            ) : (
              <div className="mt-3">{support ? supportRows(r, items, child) : orderRows(r, items, child)}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
