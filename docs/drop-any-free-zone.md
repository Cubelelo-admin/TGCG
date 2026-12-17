# Drop into any free zone (0073, 17 Dec 2026)

## Why

An order took one zone when its picker tapped **Drop boxes**, and **"ZA-1 is full"** took the next free one while the
old one stayed with the order. On 17 Dec a picker tapped it three times: Health Potli (O-0082) held ZA-1 to ZA-4 with
nothing in them, and the drop then took only ZA-4. The supervisor's rule: the picker puts the boxes in any free zone.

## How it works now

| Step | Picker | System |
| --- | --- | --- |
| 1 | Taps **Drop boxes** (it opens by itself once the item is all packed) | Shows **Any free zone**, and the zones the order's boxes already wait in ("add to it if there's room") |
| 2 | Scans the label of a free zone | `kit_corp_zone_check` answers at once: a free zone or one the order holds is fine; one with another order's boxes, an unknown zone or another label is refused. Nothing is taken yet |
| 3 | Scans each box as it goes down | `kit_corp_drop`: the first box in a free zone takes it for the order (`kit_zones.order_id`, logged `zone-take`) |
| 4 | Zone full? Scans another free zone and goes on | An order can have boxes in several zones |

- **Free** (`kit_corp_zone_free`): no box waits in the zone. A zone an order took and then emptied is free again,
  whatever its order is doing. The floor board shows zones the same way.
- There is no **is full** button and no zone is handed out. `kit_corp_zone` and `kit_corp_zone_full` stay only for a
  phone still on the old page until it reloads: the first takes no zone, the second says to use any free zone.
- Unchanged: a box goes in a zone once it is packed (closed and its manifest checked); a task is done when its item is
  all packed and its boxes are dropped; the handover desk finds each box by the zone it waits in.

## Testing

`supabase/tests/0073_drop_any_free_zone_test.sql`: 18 checks with two test orders, run on a copy of the database
behind a live order (as production has). It rolls itself back with a deliberate error; expected
`TEST REPORT: 0 failed`. The 0072 test passes both before and after 0073.

## 0074: drop by manifest (17 Dec)

At step 3 each box can be scanned by its label (CB-…) **or by its manifest** (MF-…): every manifest is one box's and is
stuck on it, so either code finds the box. `kit_corp_drop` turns a manifest code into its box's code first, and its
answer names the box ("CB-3 dropped in ZA-2"). Only the box's newest manifest counts: an old one (the box was reopened
and closed again, or corrected) is refused as "MF-3 is an old manifest: scan the newest one (MF-5) or the box label
(CB-3)". A manifest of another order's box is refused as that box ("CB-9 isn't a box of this order").

`supabase/tests/0074_drop_by_manifest_test.sql`: 9 checks; the 0073 and 0072 tests pass with 0074 applied.
