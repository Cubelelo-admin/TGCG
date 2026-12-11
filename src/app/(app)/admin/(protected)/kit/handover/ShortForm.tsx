"use client";

import { useId, useState } from "react";
import { Button, FieldLabel, Icon, TextField, inputClass } from "@/components/ds";
import { CORP_ITEM_LABEL, SHORT_ITEMS, type ShortItem } from "@/lib/corporate-shared";
import { TSHIRT_SIZES } from "@/lib/registration-schema";

/**
 * A short the rep counted (0048, choices I and J): item (no BIB; the SUPERHERO BIB since 0049), size for T-shirts, how many, an optional note.
 * The server checks the quantity against what has reached the desk and answers in its own words (`error`).
 * The handover desk and the Corporate page's Orders (choice L) both use it.
 */

export interface ShortInput {
  item: ShortItem;
  size: string | null;
  qty: number;
  note: string | null;
}

export default function ShortForm({
  onSubmit,
  onCancel,
  busy,
  error,
}: {
  onSubmit: (short: ShortInput) => void;
  onCancel?: () => void;
  busy: boolean;
  /** The server's refusal, shown under the form. */
  error?: string | null;
}) {
  const id = useId();
  const [item, setItem] = useState<ShortItem | "">("");
  const [size, setSize] = useState("");
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);

  const n = Number(qty);
  const problem = !item
    ? "Pick the item"
    : item === "tshirt" && !size
      ? "Pick the T-shirt size"
      : !Number.isInteger(n) || n < 1
        ? "Type how many are missing"
        : null;
  const shown = (tried && problem) || error || null;

  function submit() {
    setTried(true);
    if (problem || !item) return;
    onSubmit({ item, size: item === "tshirt" ? size : null, qty: n, note: note.trim() || null });
  }

  return (
    <div className="space-y-3 rounded-8 border border-line p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <FieldLabel label="Item" htmlFor={`${id}-item`} />
          <select
            id={`${id}-item`}
            value={item}
            onChange={(e) => {
              setItem(e.target.value as ShortItem | "");
              setSize("");
            }}
            disabled={busy}
            className={`${inputClass} h-12! text-16!`}
          >
            <option value="">Choose an item</option>
            {SHORT_ITEMS.map((i) => (
              <option key={i} value={i}>
                {CORP_ITEM_LABEL[i]}
              </option>
            ))}
          </select>
        </div>
        {item === "tshirt" && (
          <div>
            <FieldLabel label="Size" htmlFor={`${id}-size`} />
            <select
              id={`${id}-size`}
              value={size}
              onChange={(e) => setSize(e.target.value)}
              disabled={busy}
              className={`${inputClass} h-12! text-16!`}
            >
              <option value="">Choose a size</option>
              {TSHIRT_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        )}
        <TextField
          id={`${id}-qty`}
          label="How many are missing"
          value={qty}
          onChange={(e) => setQty(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          disabled={busy}
        />
      </div>
      <TextField
        id={`${id}-note`}
        label="Note (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value.slice(0, 200))}
        maxLength={200}
        disabled={busy}
      />
      {shown && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-8 bg-tint-orange px-3 py-2 text-14 font-medium text-on-tint-orange"
        >
          <Icon name="warning" size={18} className="mt-px shrink-0" />
          <span className="min-w-0">{shown}</span>
        </p>
      )}
      <div className={`grid gap-2 ${onCancel ? "sm:grid-cols-2" : ""}`}>
        {onCancel && (
          <Button onClick={onCancel} disabled={busy} className="h-12! w-full">
            Cancel
          </Button>
        )}
        <Button variant="dark" onClick={submit} disabled={busy} className="h-12! w-full">
          <Icon name="alert" size={18} />
          {busy ? "Recording..." : "Record short"}
        </Button>
      </div>
    </div>
  );
}
