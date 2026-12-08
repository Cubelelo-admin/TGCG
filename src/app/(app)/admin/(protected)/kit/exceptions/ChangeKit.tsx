"use client";

import { useEffect, useState } from "react";
import { Banner, Button, TextField } from "@/components/ds";
import type { RunnerItems } from "@/lib/expo";
import type { SupportRunner, SupportStock } from "@/lib/support-shared";
import ItemEditor, { cleanItems } from "../ItemEditor";
import { postExpo } from "../expo-client";

/**
 * Change kit (0051, choice I): the support desk sets what one expo runner collects, on the runner (not on an order).
 * The item editor in support mode: BIB, T-shirts per size (up to 5), kits (up to 5), SUPERHERO BIBs (0–5), each with
 * its free count. kit_support_kit_save checks the stock, writes the change into the desk remark's close note and logs
 * it. Back to the usual kit clears the saved kit. A runner in an open order: the order is cancelled first.
 */
export default function ChangeKit({
  eventId,
  runner: r,
  onDone,
  onClose,
}: {
  eventId: string;
  runner: SupportRunner;
  onDone: (ok: boolean, message: string) => void;
  onClose: () => void;
}) {
  const [items, setItems] = useState<Record<string, RunnerItems>>({ [r.registrationId]: r.kit });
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
          The runner is in an open order. Cancel it below (picked items go back to the floor), then change the kit.
        </p>
        <Button size="sm" className="mt-3" onClick={onClose}>
          Back
        </Button>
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
      <p className="text-14 font-semibold text-ink">Change kit</p>
      {stock?.corporateBoxes && (
        <p className="mt-1 text-12 text-ink-tertiary">Free counts include Corporate boxes: every corporate order is packed.</p>
      )}
      <div className="mt-3">
        <ItemEditor
          runners={[{ id: r.registrationId, name: r.name, bib: r.bib, note: r.deskRemark?.open ? r.deskRemark.text : null }]}
          value={items}
          editable={() => true}
          onChange={setItems}
          support
          stock={stock}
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
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="dark" size="sm" disabled={busy} onClick={() => void save(items[r.registrationId])}>
          {busy ? "Saving…" : "Save"}
        </Button>
        {r.savedKit && (
          <Button size="sm" disabled={busy} onClick={() => void save(null)}>
            Back to the usual kit
          </Button>
        )}
        <Button size="sm" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
