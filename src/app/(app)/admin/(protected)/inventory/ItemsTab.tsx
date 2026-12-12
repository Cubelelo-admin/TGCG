"use client";

import { Fragment, useState } from "react";
import { Button, Card, Checkbox, Icon, TextField } from "@/components/ds";
import type { InvItemSetup, TshirtCode } from "@/lib/inventory";
import type { Size } from "@/lib/inventory-shared";
import ScanInput, { ResultBanner } from "../kit/ScanInput";
import { int, num, useAction, type Action } from "./useAction";
import { PlainTable, TD } from "./ui";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Items & codes (spec 4.5): lot sizes and weighing per item (item-save); the learned codes (tshirt-learn, hero-learn). */
export default function ItemsTab({
  eventId,
  items,
  codes,
  heroCode,
  readOnly = false,
}: {
  eventId: string;
  /** View on Inventory (0058): no item Edit, no learning a code. */
  readOnly?: boolean;
  items: InvItemSetup[];
  codes: TshirtCode[];
  heroCode: string | null;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 xl:items-start">
      <div className="xl:col-span-7">
        <ItemsCard eventId={eventId} items={items} readOnly={readOnly} />
      </div>
      <div className="xl:col-span-5">
        <CodesCard eventId={eventId} codes={codes} heroCode={heroCode} readOnly={readOnly} />
      </div>
    </div>
  );
}

/** Never weighed: T-shirts and BIBs are scanned, SUPERHERO BIBs counted (0049; kit_inv_item_save refuses it too). */
const neverWeighed = (item: string) => item === "tshirt" || item === "bib" || item === "superhero";

function countedBy(it: InvItemSetup): string {
  if (it.item === "tshirt" || it.item === "bib") return "Scanned";
  if (!neverWeighed(it.item) && it.weigh && it.unitG !== null) return `Weighed · ${it.unitG} g ± ${it.tolerancePct}%`;
  return "Counted";
}

function ItemsCard({ eventId, items, readOnly }: { eventId: string; items: InvItemSetup[]; readOnly: boolean }) {
  const action = useAction("inventory");
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card title="Items">
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
        Lot sizes are the box sizes inbound offers (any other number can still be typed). A weighed item is counted on the scale by
        pickers; T-shirts and BIBs are scanned, SUPERHERO BIBs counted.
      </p>
      <PlainTable head={["Item", "Lot sizes", "Counted by", ""]} right={[3]}>
        {items.map((it) => (
          <Fragment key={it.item}>
            <tr>
              <td className={`${TD} font-medium text-ink`}>{it.name}</td>
              <td className={`${TD} tabular-nums text-ink-secondary`}>{it.lotSizes.length ? it.lotSizes.join(", ") : "—"}</td>
              <td className={`${TD} text-ink-secondary`}>{countedBy(it)}</td>
              <td className={`${TD} text-right`}>
                {!readOnly && open !== it.item && (
                  <Button
                    size="sm"
                    onClick={() => {
                      action.setAlert(null);
                      setOpen(it.item);
                    }}
                  >
                    <Icon name="pencil" size={14} />
                    Edit
                  </Button>
                )}
              </td>
            </tr>
            {!readOnly && open === it.item && (
              <tr>
                <td colSpan={4} className="pb-4">
                  <ItemForm eventId={eventId} item={it} action={action} close={() => setOpen(null)} />
                </td>
              </tr>
            )}
          </Fragment>
        ))}
      </PlainTable>
      <ResultBanner banner={action.alert} className="mt-3" />
    </Card>
  );
}

function ItemForm({ eventId, item, action, close }: { eventId: string; item: InvItemSetup; action: Action; close: () => void }) {
  const [lots, setLots] = useState(item.lotSizes.join(", "));
  const [weigh, setWeigh] = useState(item.weigh);
  const [unit, setUnit] = useState(item.unitG === null ? "" : String(item.unitG));
  const [tol, setTol] = useState(String(item.tolerancePct));
  const coded = neverWeighed(item.item);
  const lotNums = lots.split(/[\s,]+/).filter(Boolean).map(int);
  const t = num(tol);
  const u = num(unit);

  async function save() {
    if (!lotNums.every((n) => n !== null)) {
      action.setAlert({ tone: "error", title: "Lot sizes are whole numbers, separated by commas" });
      return;
    }
    if (t === null) {
      action.setAlert({ tone: "error", title: "Type the tolerance in %" });
      return;
    }
    const res = await action.run({ action: "item-save", eventId, item: item.item, lotSizes: lotNums, weigh, unitG: u, tolerancePct: t });
    if (res.ok) close();
  }

  return (
    <div className="mt-1 flex flex-col gap-3 rounded-8 border border-line-secondary bg-surface-secondary p-4 lg:flex-row lg:flex-wrap lg:items-end">
      <TextField id={`lots-${item.item}`} label="Lot sizes" placeholder="e.g. 50, 100" value={lots} onChange={(e) => setLots(e.target.value)} className="lg:w-44" />
      <div className="lg:pb-2">
        <Checkbox label="Weigh" checked={weigh && !coded} disabled={coded} onChange={(v) => setWeigh(v)} ariaLabel={`Weigh ${item.name}`} />
      </div>
      <TextField
        id={`unit-${item.item}`}
        label="Unit weight (g)"
        inputMode="decimal"
        value={unit}
        onChange={(e) => setUnit(e.target.value)}
        disabled={coded}
        className="lg:w-32"
      />
      <TextField
        id={`tol-${item.item}`}
        label="Tolerance (%)"
        inputMode="decimal"
        value={tol}
        onChange={(e) => setTol(e.target.value)}
        disabled={coded}
        className="lg:w-28"
      />
      <div className="flex gap-2">
        <Button onClick={close}>Cancel</Button>
        <Button variant="dark" onClick={() => void save()} disabled={action.busy}>
          {action.busy ? "Saving…" : "Save"}
        </Button>
      </div>
    </div>
  );
}

type CodeKey = Size | "hero";

/** A tile per T-shirt size and one for the SUPERHERO BIB; the picked tile's scan learns (or replaces) its code. */
function CodesCard({
  eventId,
  codes,
  heroCode,
  readOnly,
}: {
  eventId: string;
  codes: TshirtCode[];
  heroCode: string | null;
  readOnly: boolean;
}) {
  const action = useAction("inventory");
  const [pick, setPick] = useState<CodeKey>(() => (codes.find((c) => !c.code)?.size as Size | undefined) ?? "M");
  const tiles: { key: CodeKey; label: string; code: string | null; at: string | null }[] = [
    ...codes.map((c) => ({ key: c.size as Size, label: c.size, code: c.code, at: c.learnedAt })),
    { key: "hero", label: "SUPERHERO BIB", code: heroCode, at: null },
  ];
  const label = pick === "hero" ? (heroCode ? "Scan a SUPERHERO BIB to replace the code" : "Scan a SUPERHERO BIB") : `Scan a size ${pick} shirt`;

  async function learn(code: string): Promise<boolean> {
    return (await action.run(pick === "hero" ? { action: "hero-learn", eventId, code } : { action: "tshirt-learn", eventId, size: pick, code })).ok;
  }

  return (
    <Card title="Item codes">
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
        Every shirt of a size carries the same QR, and every SUPERHERO BIB the same barcode. Learn each once.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map((t) => {
          const on = t.key === pick;
          return (
            <button
              key={t.key}
              type="button"
              aria-pressed={on}
              onClick={() => setPick(t.key)}
              title={t.code ? `${t.code}${t.at ? ` · learned ${when(t.at)}` : ""}` : undefined}
              className={`flex min-w-0 flex-col items-start rounded-8 border px-3 py-2 text-left ${
                on ? "border-dark bg-surface-secondary" : "border-line bg-white hover:border-ink-muted"
              }`}
            >
              <span className="text-14 font-semibold text-ink">{t.label}</span>
              {t.code ? (
                <span className="w-full truncate font-mono text-12 text-ink-secondary">{t.code}</span>
              ) : (
                <span className="text-12 font-semibold text-[#B54708]">Not learned</span>
              )}
            </button>
          );
        })}
      </div>
      {!readOnly && (
        <>
          <div className="mt-4">
            <ScanInput label={label} onScan={learn} disabled={action.busy} />
          </div>
          <p className="mt-2 text-12 text-ink-muted">
            Pick a tile, then scan one sample (a USB scanner, the camera, or type it). A new scan replaces a learned code.
          </p>
        </>
      )}
      <ResultBanner banner={action.alert} className="mt-3" />
    </Card>
  );
}
