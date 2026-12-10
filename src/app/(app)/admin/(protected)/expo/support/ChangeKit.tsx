"use client";

import { useEffect, useState } from "react";
import { Banner, Button, TextField } from "@/components/ds";
import type { RunnerItems } from "@/lib/expo";
import type { SupportRunner, SupportStock } from "@/lib/support-shared";
import ItemEditor, { cleanItems } from "../../kit/ItemEditor";
import { postExpo } from "../../kit/expo-client";

/**
 * Change kit (0051, choice I; the rules of docs/expo-page-design.md section 5): the support desk sets what one expo
 * runner collects, on the runner (not on an order). The item editor in support mode: the BIB as it is in the usual kit
 * (set in Edit registration), kits and SUPERHERO BIBs (up to 5 each), T-shirts per size (up to 5 in all), each with
 * what is free as the change stands. kit_support_kit_save checks the stock again under the lock, holds the extras
 * (0057), writes the change into the desk remark's close note and logs it. Back to the usual kit clears the saved kit.
 * A runner in an open order: the order is cancelled first (Cancel order opens the card's cancel panel).
 */
export default function ChangeKit({
  eventId,
  runner: r,
  onDone,
  onClose,
  onCancelOrder,
}: {
  eventId: string;
  runner: SupportRunner;
  onDone: (ok: boolean, message: string) => void;
  onClose: () => void;
  /** The runner is in an open order: the card's Cancel order panel. */
  onCancelOrder: () => void;
}) {
  // The BIB stays as the usual kit has it (a kit saved before 0057 with another BIB is saved back with the usual one).
  const [base] = useState<Record<string, RunnerItems>>(() => ({ [r.registrationId]: { ...r.kit, bib: r.usualBib } }));
  const [items, setItems] = useState<Record<string, RunnerItems>>(base);
  const [stock, setStock] = useState<SupportStock | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void postExpo<{ stock?: SupportStock }>({ action: "support-stock", eventId }).then((res) => {
      if (live && res.ok && res.stock) setStock(res.stock);
    });
    return () => {
      live = false;
    };
  }, [eventId]);

  if (r.openOrder) {
    return (
      <div className="rounded-8 border border-line-secondary p-3">
        <p className="text-14 font-semibold text-ink">Cancel {r.openOrder.code} first</p>
        <p className="mt-1 text-14 text-ink-tertiary">
          The runner is in an open order. Cancel it (picked items go back to the floor), then change the kit.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="dark" size="sm" onClick={onCancelOrder}>
            Cancel order
          </Button>
          <Button size="sm" onClick={onClose}>
            Back
          </Button>
        </div>
      </div>
    );
  }

  async function save(next: RunnerItems | null) {
    setBusy(true);
    setError(null);
    const res = await postExpo({
      action: "support-kit",
      eventId,
      registrationId: r.registrationId,
      items: next ? cleanItems(next) : null,
      reason: reason.trim() || null,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.message ?? "Could not save: try again");
      return;
    }
    onDone(true, res.message ?? `Kit saved for ${r.name}`);
  }

  return (
    <div className="rounded-8 border border-line-secondary p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-14 font-semibold text-ink">Change kit</p>
        <span className="text-12 text-ink-tertiary">Up to 5 T-shirts · 5 kits · 5 SUPERHERO BIBs</span>
      </div>
      {stock?.corporateBoxes && (
        <p className="mt-1 text-12 text-ink-tertiary">Free counts include Corporate boxes: every corporate order is packed.</p>
      )}
      <div className="mt-3">
        <ItemEditor
          runners={[{ id: r.registrationId, name: r.name, bib: r.bib, usualBib: r.usualBib }]}
          value={items}
          editable={() => true}
          onChange={setItems}
          support
          stock={stock}
          base={base}
        />
      </div>
      <TextField
        id={`kit-reason-${r.registrationId}`}
        label="Reason"
        className="mt-3"
        value={reason}
        maxLength={200}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Reason (optional), e.g. bought an extra T-shirt"
      />
      {error && (
        <div className="mt-3">
          <Banner tone="danger">{error}</Banner>
        </div>
      )}
      <p className="mt-3 text-12 text-ink-tertiary">
        Free = floor + boxes held for the expo, less what open orders still have to pick and what saved kits hold. It
        moves as you press + / −: + stops at 0 free, and anything lowered goes back to stock. Save checks again, so if
        another desk took the last one meanwhile, Save says Not enough and nothing changes. The extras are held from the
        moment you save, until the runner&apos;s order is made at a desk.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="dark" size="sm" disabled={busy} onClick={() => void save(items[r.registrationId])}>
          {busy ? "Saving…" : "Save kit"}
        </Button>
        {r.savedKit && (
          <Button size="sm" disabled={busy} onClick={() => void save(null)}>
            Back to the usual kit
          </Button>
        )}
        <Button size="sm" disabled={busy} onClick={onClose}>
          Back
        </Button>
      </div>
    </div>
  );
}
