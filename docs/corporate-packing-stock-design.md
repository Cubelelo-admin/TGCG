# Corporate packing counts the stock boxes down, and the PACK label is back

Status: agreed with the user on 3 Dec 2026 (Q1: same T-shirt size boxes as the expo; Q2: PACK is a counted bag
box). To be built in migration 0044.
Gap 4 of the corporate walkthrough (https://claude.ai/artifact/EJ5HU3WRRJhhVTtDm1NsVr).

## What is missing today

- **Packing a group box moves no stock.** On Pick & pack, a `TS-M` or `PACK` scan into a group box ticks the item
  off (`kit_scan`, 0040), but no `kit_stock` count changes.
  - Expo picks do count down: a picked T-shirt line takes 1 off its size box through the trigger on
    `kit_order_lines` (0037), and the desk handover takes the bags off `BAG-A/B/C` (0038).
  - So after day 0 the T-shirt counts are too high by every shirt packed for the companies, and no refill alert
    fires for them.
- **No PACK label.** Kit flow v2 (0037) dropped the PACK bin: expo kit bags come from each desk's bag box. Group
  boxes still need one `PACK` scan per runner who gets a bag (0043: only if `kit_bag`), and the bin labels page
  skips `PACK` (`labels/page.tsx`).
- **Seeding only sees the expo.** `kit_seed_stock` (0037) adds a `TS-<size>` box only for sizes that paid *expo*
  runners have. A size that only corporate runners have gets no box, so it could never be counted.

## Decisions

| | Question | Answer |
|---|---|---|
| Q1 | Do corporate packers use the same T-shirt size boxes as the expo pickers? | Yes. Group-box T-shirt scans count the `TS-` boxes down, with the same refill alerts. |
| Q2 | What is PACK? | A counted bag box, like `BAG-A`, without a desk. Each PACK scan takes 1 off; bag cartons refill it. |

## 1. Counting (migration 0044)

### `kit_scan`, replaced (0040's version plus the count)

- After an item is marked scanned:
  - a T-shirt item takes 1 off `TS-<size>` of the box's event;
  - a pack item takes 1 off `PACK`.
- It calls `kit_stock_adjust(event, code, -1, admin)`, the same function the expo uses:
  - the count never goes below 0;
  - below the refill level (30% of the box size by default) a system alert opens in `kit_bin_alerts`, which the
    floor board and restock already show;
  - a box that was never seeded is left alone (the function returns null) and the scan still succeeds.
- **The count never blocks packing.** A box that reads 0 still accepts the scan: the shirt is in the packer's hand, so
  the count is what's wrong. Restock corrects it with a counted correction. This is how expo picks work too.
- BIB scans, including range scans (0040), don't touch stock.
- It applies to every box kind `kit_scan` serves. Only group boxes are made today (expo bags stopped with 0037).

### Message and return

- The scan message adds what is left, for example `Added T-shirt M · TS-M: 23 left`.
- Below the refill level it adds `, low: refill alert sent`, for example
  `Added accessory pack · PACK: 8 left, low: refill alert sent`.
- No count part when the box isn't seeded.
- The return adds `stockCode`, `stockLeft` (null when not seeded) and `stockLow` (boolean).

### No "+1" path

- Nothing un-packs an item. `kit_reset_unscanned` (0028) only deletes boxes with no scanned item, and the 0043
  tidy-up only removed unscanned items.
- If an admin deletes a packed box by hand in SQL, its shirts and bags are not returned to stock. Restock fixes the
  count with a counted correction on the stock page.
### `kit_swap_size`, replaced (0030's version, one change)

- Today the exceptions desk allows a size swap for a corporate runner who hasn't collected yet, and it rewrites the
  T-shirt item's size even when the shirt is already packed. The box then lists an L while an M is inside it, and
  `TS-M` was the box counted down.
- 0044 refuses the swap when the runner's group-box T-shirt item is already scanned: `The T-shirt is already packed
  in box KB-000202: the size can't change now`. This is the same rule as the expo
  (refused once the shirt is picked).
- A swap before packing still works: the item's size changes, and the packer then scans the new size.

## 2. The PACK box

### `kit_seed_stock`, replaced (0037's version, three changes)

1. `TS-<size>` boxes for every size a paid runner has, expo **or corporate** (`kit_tshirt` on, size not blank).
2. A `PACK` row (`kind 'bag'`, `size` and `station` null) when the event has a paid corporate runner, or any group box.
3. The tidy-up that deletes empty bag boxes of desks that are gone skips `PACK` (its `station` is null).

- Like every box, PACK starts at 0, so its refill alert opens at once. Restock fills it from bag cartons.
- `kit_setup_desks` ("Set up desks A/B/C") already calls `kit_seed_stock`, so pressing it again later adds whatever
  is missing.

### Seeding at migration time

- 0044 runs `kit_seed_stock` once for every event that already has `kit_stock` rows, which means its desks are set up.
- On production: Raipur gets `PACK` at 0, plus any corporate-only size. Raigarh has no corporate runners, so it gets
  no PACK.

### Refill

- `kit_refill` (0037) needs no change. A bag carton has `kind 'bag'` and `size` null, and so does PACK, so a bag
  carton goes into PACK like it goes into `BAG-A`.

## 3. Screens

| Screen | Change |
|---|---|
| Pick & pack | Nothing new to build: the green banner already shows the scan message, which now carries the count. |
| Labels → Bins | Prints the PACK label from its stock row: title `PACK`, lines "Kit bags for corporate packing" and "Scan once per bag into a group box". |
| Labels → Cartons | A bag carton's line says "Goes into a bag box" (was "Goes into a desk bag box"): it can go into PACK too. |
| Stock page, restock, floor board | They list stock boxes by code, so PACK shows with the bag boxes and uses the bag box size (30) for its level. Built: check that nothing prints "Desk null". |

- The static size labels from `KIT_BIN_CODES` keep skipping `PACK`. The PACK label comes only from the stock row, so it
  prints only for an event that has one.

## 4. Testing

- `supabase/tests/0044_corporate_packing_stock_test.sql`, run after the migration in the SQL editor, reporting as one
  error that starts "TEST REPORT: 0 failed" (everything rolls back), like the earlier tests. It checks:
  - a `TS-M` scan into a group box takes 1 off `TS-M` and the message says what is left;
  - a `PACK` scan takes 1 off `PACK`;
  - a BIB scan leaves stock alone (a range scan is the same BIB branch, and the count code only runs for T-shirt
    and pack items);
  - a scan into a box whose stock reads 0 is still accepted, and the count stays 0;
  - a scan that takes the count below the level opens the refill alert, and the message says so;
  - a size with no stock row: the scan succeeds, with no count in the message;
  - `kit_seed_stock` adds `PACK` and corporate-only sizes for an event with corporate runners, and none for an event
    without; re-seeding keeps an empty `PACK`;
  - a bag carton refills `PACK`;
  - a size swap is refused once the runner's shirt is packed in a group box, and works before.
- Dry run on PGlite first; the 0037–0043 tests must still pass.
- App: `npx tsc --noEmit -p .`, `npx eslint` on the changed files, `npx next build`.

## Not included

- Gap 5: handing a company over in parts.
- Gap 6: WhatsApp to the rep or the runners, and a list of past handovers.
- Returning stock when a packed box is deleted (no screen deletes packed boxes).
- Counting BIBs: there are no BIB stock boxes.
