# Child runners in the kit flow: design

Status: approved 7 Dec 2026. Ships as migration 0049, before Part 4 (expo and kits), which becomes 0050. Plan:
[child-runner-kit-plan.md](child-runner-kit-plan.md). 0049 applied to production 7 Dec (test 0 failed); browser
checks passed 8 Dec.

A child runner is a registration in the category **Child Runner (Below 12)**. Its BIB label is the text `SUPERHERO`,
set by the category's fixed label. Today every kit function treats `SUPERHERO` as "no BIB", so a child's kit is
empty. From now on a child gets one thing: a **SUPERHERO BIB**, a common, untimed BIB with SUPERHERO printed on it.

## Decisions (7 Dec)

| # | Question | Answer |
|---|---|---|
| 1 | What does a child get? | Only a SUPERHERO BIB: no T-shirt, no bag or pack. |
| 2 | The BIB's barcode | The same barcode on every SUPERHERO BIB. A scan proves "a SUPERHERO BIB", not which child. |
| 3 | How a child joins a company | Bulk import only, as today: category `Child Runner (Below 12)` and the company's POC name. |
| 4 | Other registrations | The person's Category list offers Child Runner. |
| 5 | Limit | Online stays one child per booking. Bulk import and Other registrations have no limit. |
| 6 | Corporate packing | Its own item, `superhero`, packed like bottles: stock boxes, a SUPERHERO task, count or whole box. |
| 7 | Expo | Each desk keeps a counted stack of SUPERHERO BIBs. The volunteer scans the common barcode once per child at handover. The count goes down, with a refill alert below 30%. |
| 8 | When | Its own migration, 0049, now. Part 4 becomes 0050. |

## 1. The item

- A new item, `superhero` ("SUPERHERO BIB"), joins the event's item list in **Kit → Stock & desks → Items**, with lot
  sizes like any other item. It is never weighed.
- **Learn SUPERHERO code**: an admin scans one SUPERHERO BIB, and the app stores its barcode, like a T-shirt size code.
  A scan of any other code where a SUPERHERO BIB is expected is refused: "That isn't the SUPERHERO BIB code".
- Inbound makes SUPERHERO stock boxes (`SB-`) and puts them away, like bottles.

## 2. What a runner's kit holds

| Runner | BIB | SUPERHERO BIB | T-shirt | Bag or pack |
|---|---|---|---|---|
| Adult | 1 if BIB is ticked | 0 | 1 if ticked and a size is set | 1 if ticked |
| Child (`SUPERHERO`) | 0 | 1 if BIB is ticked | 0, even if a size is set | 0 |

For a child, the **BIB** tick means the SUPERHERO BIB. A child whose BIB is unticked gets nothing, as today.

## 3. Corporate orders

- **Preview and Create order** count children apart: "3 SUPERHERO BIBs". A child never counts as "no T-shirt size
  yet" or "no BIB number yet" (the bug that blocks Create order today).
- An order with children gets a `superhero` need and a **SUPERHERO BIB task**. Pickers with the BIB specialty are
  offered it; no new specialty.
- The picker packs it like a bottle task: scan the stock box, then type the count or tap Whole box. Label and manifest
  checks are unchanged.
- The manifest, the handover desk's "What to count" and the progress view show `SUPERHERO BIB × 3`.
- **Shorts**: a SUPERHERO BIB short can be recorded at the desk and topped up, like a bottle. It is generic, so
  decision 31 (no BIB shorts at the desk) doesn't apply to it.
- Children are collected with the company, at the last box, like every runner of the order.

## 4. Expo

- **Desk stack**: one counted stack per desk (`KID-A`, `KID-B`, …), next to the desk's kit-bag box. Its full size is a
  setting (default 20), and the alert level is the same 30% as the bags.
- **Handover**: pigeonhole → kit QR once per adult who gets a bag (unchanged) → **the SUPERHERO code once per child** →
  the runner's QR.
  - The scan takes one from that desk's stack.
  - A child's SUPERHERO BIB is never picked: a child-only order is ready at once, as today.
- **Refills**: Part 4 (0050) brings refills from stock boxes, including SUPERHERO boxes to a desk's `KID-` stack.
  Until then an admin sets a desk's count in Stock & desks. The expo starts on 18 Dec, after Part 4.

## 5. Other registrations

- **Child Runner (Below 12)** appears in each person's Category list.
- For a child, the form shows only name, email, remarks and the BIB tick. The T-shirt size and the bag tick are hidden
  and saved as none.
- The BIB is `SUPERHERO` (the category's fixed label wins over the 7xxxx series), at ₹0, like every Other row.

## 6. What doesn't change

- Online registration: one child per booking, ₹600 + GST, its ticket page.
- Bulk import: it already accepts the child category.
- Looking up a runner by BIB at the desk skips `SUPERHERO`, because the label isn't unique. Children are found by their
  QR or registration code.
- Expo pickers: no SUPERHERO line, no BIB folder.
- The exceptions desk shows a child's SUPERHERO BIB as an item of the kit.

## 7. Existing data

- Children already registered online get the SUPERHERO BIB automatically, because BIB is ticked by default.
- No corporate order on production has children (none exists after the 0048 clean-up). No expo order is open
  outside the test runners.

## 8. Not in 0049

- Refilling `KID-` stacks from stock boxes: Part 4 (0050).
- Child T-shirts.
- Adding a child to a company from the Other form (decision 3).
