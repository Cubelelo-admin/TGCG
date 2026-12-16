"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Card, EmptyState, Icon, KpiCard, StatusPill, TextField, buttonClass, type StatusTone } from "@/components/ds";
import type { StockLine } from "@/lib/inventory";
import { ITEM_NAME, fmt, retailState, type RetailBoard, type RetailStateKind } from "@/lib/inventory-shared";
import { ResultBanner } from "../kit/ScanInput";
import { usePoll } from "../kit/expo-client";
import { inventoryHref, type TabKey } from "./tabs";
import { int, useAction } from "./useAction";
import { NEED_0046, NEED_0050, PlainTable, TD } from "./ui";
import { waitingText, type OverviewFigures } from "./overview";

/**
 * Overview (spec 4.1): four figures that open their tab, the expo's Retail need (0050) with Change spare %, and the
 * stock boxes in store. Codes, items and counts only.
 */
export default function OverviewTab({
  eventId,
  ready,
  figures,
  retail,
  stock,
  readOnly = false,
}: {
  eventId: string;
  /** View on Inventory (0058): no Change spare %. */
  readOnly?: boolean;
  /** false until migration 0046 is applied. */
  ready: boolean;
  figures: OverviewFigures;
  /** null until migration 0050 is applied. */
  retail: RetailBoard | null;
  stock: StockLine[];
}) {
  const { kits, low, waiting, learn } = figures;
  // Volunteers make and put away boxes on their phones: the figures reload every 30 s while the tab is in front.
  const router = useRouter();
  usePoll(async () => router.refresh(), 30_000);
  const lowCodes = low.codes.slice(0, 6).join(", ") + (low.codes.length > 6 ? ` +${low.codes.length - 6}` : "");
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Figure
          tab="inbound"
          label="Kits made for Retail"
          value={kits ? fmt(kits.made) : "—"}
          caption={kits ? (kits.need > 0 ? `of ${fmt(kits.need)} needed · ${kits.state}` : "No expo runner needs a kit") : "Run migration 0050 first"}
        />
        <Figure
          tab="desks"
          label="Desk and floor boxes low"
          value={`${low.count} of ${low.total}`}
          caption={low.total === 0 ? "No desks set up yet" : low.count ? lowCodes : "All above their alert level"}
        />
        <Figure tab="inbound" label="Not put away" value={fmt(waiting.boxes + waiting.folders)} caption={waitingText(waiting)} />
        <Figure
          tab="items"
          label="Codes to learn"
          value={learn.length ? String(learn.length) : "All learned"}
          caption={learn.length ? learn.join(", ") : "Every item that is scanned has its code"}
        />
      </div>
      <RetailCard eventId={eventId} retail={retail} readOnly={readOnly} />
      <StockCard ready={ready} stock={stock} />
    </div>
  );
}

/** One figure; clicking it opens its tab. */
function Figure({ tab, label, value, caption }: { tab: TabKey; label: string; value: string; caption: string }) {
  return (
    <Link href={inventoryHref(tab)} className="flex rounded-16 transition-shadow hover:shadow-card">
      <KpiCard tone="bordered" label={label} value={value} caption={caption} />
    </Link>
  );
}

/** Short orange, Met green, over grey; no need is plain text. */
const STATE_TONE: Record<Exclude<RetailStateKind, "none">, StatusTone> = { short: "warning", met: "active", over: "pending" };

/**
 * The expo's need against Retail stock (0050, choices B and C): one row per item and T-shirt size; the kit row's
 * Retail is the kits made. Spare % (0 to 50) saves on its own (retail-spare). Moving a box is on Inbound, Correct.
 */
function RetailCard({ eventId, retail, readOnly }: { eventId: string; retail: RetailBoard | null; readOnly: boolean }) {
  const { busy, alert, setAlert, run } = useAction("inventory");
  const [editing, setEditing] = useState(false);
  const [spare, setSpare] = useState("");

  if (!retail) {
    return (
      <Card title="Retail need for the expo">
        <EmptyState title={NEED_0050} />
      </Card>
    );
  }
  const sparePct = retail.sparePct;
  const pct = int(spare);

  async function save() {
    if (pct === null || pct === sparePct) return;
    const res = await run({ action: "retail-spare", eventId, pct });
    if (res.ok) setEditing(false);
  }

  return (
    <Card
      title="Retail need for the expo"
      actions={
        readOnly ? undefined : editing ? (
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <TextField label="Spare %" inputMode="numeric" value={spare} onChange={(e) => setSpare(e.target.value)} className="w-24" />
            <Button type="button" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="dark" disabled={busy || pct === null || pct === sparePct}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </form>
        ) : (
          <Button
            size="sm"
            onClick={() => {
              setSpare(String(sparePct));
              setAlert(null);
              setEditing(true);
            }}
          >
            <Icon name="pencil" size={14} />
            Change spare %
          </Button>
        )
      }
    >
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
        Expo runners&apos; kits plus {sparePct}% spare. Inbound marks new boxes Retail until the need is met.
      </p>
      <ResultBanner banner={alert} className="mb-3" />
      {retail.rows.length === 0 ? (
        <p className="text-14 text-ink-muted">No expo runners and no stock boxes yet.</p>
      ) : (
        <PlainTable head={["Item", "Expo runners", "Need", "Retail", "Corporate", "State"]} right={[1, 2, 3, 4]} min={560}>
          {retail.rows.map((r) => {
            const st = retailState(r);
            const kit = r.item === "kit";
            return (
              <tr key={`${r.item}-${r.size ?? ""}`}>
                <td className={`${TD} font-medium text-ink`}>
                  {ITEM_NAME[r.item] ?? r.item}
                  {r.size ? ` ${r.size}` : ""}
                </td>
                <td className={`${TD} text-right tabular-nums text-ink-secondary`}>{fmt(r.runners)}</td>
                <td className={`${TD} text-right tabular-nums text-ink`}>{fmt(r.need)}</td>
                <td className={`${TD} text-right tabular-nums text-ink`}>{kit ? `${fmt(r.have)} made` : fmt(r.have)}</td>
                <td className={`${TD} text-right tabular-nums text-ink-secondary`}>{kit ? "" : fmt(r.corporateLeft)}</td>
                <td className={TD}>
                  {st.kind === "none" ? <span className="text-ink-muted">{st.text}</span> : <StatusPill tone={STATE_TONE[st.kind]}>{st.text}</StatusPill>}
                </td>
              </tr>
            );
          })}
        </PlainTable>
      )}
      {retail.noSize > 0 && (
        <p className="mt-3 text-14 font-semibold text-[#B54708]">
          {retail.noSize === 1 ? "1 expo runner has" : `${fmt(retail.noSize)} expo runners have`} no T-shirt size yet
        </p>
      )}
      <p className="mt-3 text-14 text-ink-tertiary">
        Move a box between Retail and Corporate on the{" "}
        <Link href={inventoryHref("inbound")} className="text-link underline decoration-dashed underline-offset-4">
          Inbound tab
        </Link>
        , Correct.
      </p>
    </Card>
  );
}

/** Per item and size: boxes and items in store (what pickers can take), and boxes not put away (orange). */
function StockCard({ ready, stock }: { ready: boolean; stock: StockLine[] }) {
  return (
    <Card
      title="Stock boxes in store"
      actions={
        <Link href={inventoryHref("inbound")} className={buttonClass({ variant: "outline", size: "sm" })}>
          <Icon name="box" size={14} />
          Open Inbound
        </Link>
      }
    >
      {!ready ? (
        <EmptyState title={NEED_0046} />
      ) : (
        <>
          <p className="-mt-2 mb-3 text-14 text-ink-tertiary">What pickers can take. Orange: made, not put away.</p>
          {stock.length === 0 ? (
            <EmptyState title="No stock boxes yet." />
          ) : (
            <PlainTable head={["Item", "Boxes", "Items", "Not put away"]} right={[1, 2, 3]}>
              {stock.map((s) => (
                <tr key={`${s.item}|${s.size ?? ""}`}>
                  <td className={`${TD} font-medium text-ink`}>
                    {s.name}
                    {s.size ? ` ${s.size}` : ""}
                  </td>
                  <td className={`${TD} text-right tabular-nums text-ink-secondary`}>{fmt(s.storeBoxes)}</td>
                  <td className={`${TD} text-right tabular-nums text-ink`}>
                    {fmt(s.storeQty)}
                    {s.retailQty > 0 && <span className="block text-12 text-ink-tertiary">{fmt(s.retailQty)} Retail</span>}
                  </td>
                  <td className={`${TD} text-right`}>
                    {s.waitingBoxes > 0 ? (
                      <StatusPill tone="warning">{s.waitingBoxes === 1 ? "1 box" : `${s.waitingBoxes} boxes`}</StatusPill>
                    ) : (
                      <span className="text-ink-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </PlainTable>
          )}
          <Link
            href="/admin/labels?type=stockboxes&format=qr"
            className="mt-3 inline-block text-14 text-link underline decoration-dashed underline-offset-4"
          >
            Labels of the boxes not put away
          </Link>
        </>
      )}
    </Card>
  );
}
