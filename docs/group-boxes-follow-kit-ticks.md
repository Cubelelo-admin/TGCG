# Corporate group boxes follow the kit ticks

Status: agreed with the user on 3 Dec 2026 (fix first, option A). Built in migration 0043.
Found during the 0042 production check, while setting up a test group.

## What was wrong

- 0038 gave every registration three ticks: BIB, T-shirt and Kit bag ("Collects at the expo" in the Edit
  dialog). Expo orders follow them through `kit_default_items`.
- Corporate group boxes never did. `kit_add_items` (0025) always packed:
  - a T-shirt, even when the runner has **no size**. Pick & pack shows it as "TS-?", and no scan can fill it,
    so the box never turns Ready, can't be staged, and the **whole company can't be handed over**;
  - a BIB, T-shirt or pack even when that tick is off.
- Seen on production: test runner TGCG-0870 (kit bag only, no size) blocked test box KB-001323.

## The rule now (same as the expo)

| Item | Packed when |
|---|---|
| BIB | BIB ticked, and the runner has a BIB number (not a child) |
| T-shirt | T-shirt ticked, and the runner has a size |
| Accessory pack | Kit bag ticked (not a child) |

- A runner with nothing to collect (all three off) is not boxed, and handover doesn't count them as
  "in no box".
- An Other Registration with BIB unticked has no number; a runner who had a number keeps it, but no BIB goes in
  the box.

## Boxes already generated

0043 tidies every **open** group box: unscanned items the rule no longer gives are removed.

- A box left with no items is removed.
- A box whose remaining items are all scanned turns Ready.
- Scanned items, and boxes already ready, staged or handed over, are not touched.
- Each change is logged in `kit_log` with action `fix_items` (actor `0043`).

## Limits (unchanged)

- A size or tick changed **after** boxing doesn't change the box. Use Reset boxes for the group (unscanned boxes
  only), then Generate boxes again.
- On the Kit page, a corporate runner with nothing to collect still counts as "without a box".

## Testing

`supabase/tests/0043_group_boxes_follow_kit_ticks_test.sql`: 20 checks, rolled back, ends with
`TEST REPORT: n failed`. On PGlite it reports 0 failed with 0043 and 8 failed without it.
