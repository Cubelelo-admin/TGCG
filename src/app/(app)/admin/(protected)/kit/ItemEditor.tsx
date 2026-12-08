"use client";

import { Icon, Select } from "@/components/ds";
import type { RunnerItems } from "@/lib/expo";
import type { SupportStock } from "@/lib/support-shared";

// Same list as TSHIRT_SIZES_ORDER in lib/expo (server-only, so not importable here) and kit_check_items (0038).
const SIZES = ["XS", "S", "M", "L", "XL", "XXL", "XXXL"] as const;
const MAX_TSHIRTS = 5;
const MAX_BAGS = 5;
/** The support desk's SUPERHERO BIBs on one runner (0051, the user's answer 3). */
const MAX_HEROES = 5;

export interface EditorRunner {
  id: string;
  name: string;
  bib: string | null;
  /** The remark that allows the edit (desk or special), shown above the runner's items. */
  note?: string | null;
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

/**
 * The items of an order, runner by runner, with + / − (0038). A super user uses it on an open order (special
 * tasks); the support desk on one runner's kit (support mode, 0051 choice I). Runners that can't be edited are
 * listed read-only. The server checks every limit again (kit_check_items, kit_support_check_items).
 * A child runner (BIB SUPERHERO, 0049 choice N) has one row only: SUPERHERO BIB, 0 or 1.
 * Support mode: every runner gets every row (BIB, T-shirts, kits, SUPERHERO BIBs 0–5), each with its free count.
 */
export default function ItemEditor({
  runners,
  value,
  editable,
  onChange,
  support = false,
  stock = null,
}: {
  runners: EditorRunner[];
  value: Record<string, RunnerItems>;
  editable: (id: string) => boolean;
  onChange: (next: Record<string, RunnerItems>) => void;
  support?: boolean;
  /** Support mode: the free counts (support-stock). */
  stock?: SupportStock | null;
}) {
  function set(id: string, items: RunnerItems) {
    onChange({ ...value, [id]: items });
  }

  return (
    <ul className="flex flex-col gap-4">
      {runners.map((r) => {
        const items: RunnerItems = value[r.id] ?? { bib: 0, tshirt: {}, bags: 0, superhero: 0 };
        const canEdit = editable(r.id);
        const child = r.bib === "SUPERHERO";
        const hasBib = Boolean(r.bib && r.bib !== "SUPERHERO");
        const shirtTotal = Object.values(items.tshirt).reduce((s, n) => s + n, 0);
        const listed = SIZES.filter((s) => s in items.tshirt);
        const addable = SIZES.filter((s) => !(s in items.tshirt));
        return (
          <li key={r.id} className="rounded-8 border border-line-secondary p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-16 font-semibold text-ink">{r.name}</span>
              <span className="font-mono text-14 text-ink-tertiary">{r.bib ?? "No BIB"}</span>
            </div>
            {r.note && (
              <p className="mt-2 rounded-6 border border-[#FEDF89] bg-tint-orange px-3 py-2 text-14 text-on-tint-orange">{r.note}</p>
            )}
            {!canEdit ? (
              <p className="mt-2 text-14 text-ink-tertiary">{itemsSummary(items)}</p>
            ) : child && !support ? (
              <div className="mt-3 flex items-center justify-between gap-3">
                <span className="text-14 text-ink-secondary">SUPERHERO BIB</span>
                <Stepper
                  label="SUPERHERO BIB"
                  value={items.superhero ?? 0}
                  max={1}
                  onChange={(n) => set(r.id, { ...items, superhero: n })}
                />
              </div>
            ) : (
              <div className="mt-3 flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-14 text-ink-secondary">BIB{hasBib ? ` ${r.bib}` : " (none given)"}</span>
                  <Stepper label="BIB" value={items.bib} max={hasBib ? 1 : 0} onChange={(n) => set(r.id, { ...items, bib: n as 0 | 1 })} />
                </div>
                {listed.map((s) => (
                  <div key={s} className="flex items-center justify-between gap-3">
                    <span className="flex items-baseline gap-2 text-14 text-ink-secondary">
                      T-shirt {s}
                      {support && <Free n={stock?.tshirt[s]?.free} />}
                    </span>
                    <Stepper
                      label={`T-shirt ${s}`}
                      value={items.tshirt[s] ?? 0}
                      max={(items.tshirt[s] ?? 0) + (MAX_TSHIRTS - shirtTotal)}
                      onChange={(n) => set(r.id, { ...items, tshirt: { ...items.tshirt, [s]: n } })}
                    />
                  </div>
                ))}
                {shirtTotal < MAX_TSHIRTS && addable.length > 0 && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-14 text-ink-tertiary">Add a T-shirt size</span>
                    <Select
                      ariaLabel={`Add a T-shirt size for ${r.name}`}
                      options={[{ value: "", label: "Size…" }, ...addable.map((s) => ({ value: s, label: s }))]}
                      value=""
                      width={110}
                      onChange={(s) => s && set(r.id, { ...items, tshirt: { ...items.tshirt, [s]: 1 } })}
                    />
                  </div>
                )}
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-baseline gap-2 text-14 text-ink-secondary">
                    {support ? "Kit" : "Kit bag"}
                    {support && <Free n={stock?.kit.free} />}
                  </span>
                  <Stepper label="kit bag" value={items.bags} max={MAX_BAGS} onChange={(n) => set(r.id, { ...items, bags: n })} />
                </div>
                {support && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-baseline gap-2 text-14 text-ink-secondary">
                      SUPERHERO BIB
                      <Free n={stock?.superhero.free} />
                    </span>
                    <Stepper
                      label="SUPERHERO BIB"
                      value={items.superhero ?? 0}
                      max={MAX_HEROES}
                      onChange={(n) => set(r.id, { ...items, superhero: n })}
                    />
                  </div>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
