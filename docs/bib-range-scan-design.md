# Corporate BIB range scan

Status: agreed with the user on 3 Dec 2026 (Q1: whole box, Q2: yes). Built in migration 0040.
Changes `kit_scan` (migration 0025) and `kit_generate_boxes` (latest in 0030).

## User decisions (3 Dec 2026)

1. A group box with **10 BIBs or fewer**: every BIB is scanned, as today.
2. A **bigger box whose BIBs are an unbroken series**: the packer scans the first and the last BIB only, and that
   adds the whole run.
3. **The app decides** which way a box is packed. The packer gets no choice and no switch.
4. **The whole box must be one run** (Q1, reading A). A box with 11 or more BIBs is packed by first and last BIB
   only if all its BIBs form one run. Any other box is packed one BIB at a time.
5. **Boxes are filled in true number order** (Q2). See section 6.

Only corporate group boxes (`kit_boxes.kind = 'group_box'`) are affected. Expo orders use `kit_task_scan` and do
not change. T-shirt (`TS-M`) and `PACK` scans do not change.

## 1. What a run is

- A **run** is a set of BIBs in one box whose numbers are consecutive, where every number from the first to the
  last is a BIB item in **this** box. 21043–21057 is a run of 15 only if all 15 numbers are in the box.
- Only **numeric BIBs** can be part of a run: digits only, no leading zero, at most 9 digits
  (`^[1-9][0-9]{0,8}$`). Any other BIB (typed in by hand, such as `A12`) is a run of 1 by itself.
- **Child runners (SUPERHERO) have no BIB item** (`kit_add_items` skips them). They don't break a run and don't
  count towards the 10.
- **"10 BIBs or fewer" counts the box's BIB items,** scanned or not, not its runners. A box of 12 runners with
  2 children holds 10 BIBs, so every BIB is scanned.
- **Runs are worked out at scan time** from the runners' current `bib_number`, over all of the box's BIB items,
  scanned or not:
  - Runs don't change as the packer works through the box, so the app's choice for a box doesn't change half way.
  - If an admin changes a runner's BIB after the boxes are generated (category change or a hand edit), that
    runner's BIB item stays in the box with the new number, and the runs follow it. A run with a hole in it is
    split in two, so its box goes back to one scan per BIB.
- **Range mode:** a box is in range mode when it holds 11 or more BIB items and they all form one run. The
  packer then scans that run's first and last BIB. In any other box every BIB is scanned on its own, as today.
  A BIB item whose runner has no BIB number any more counts as a run of its own, so it keeps its box out of
  range mode.

### How to find the runs (sketch)

Gaps and islands over the box's numeric BIBs: `n - row_number() over (order by n)` is the same for every BIB in a
run.

```sql
select min(n) as first_bib, max(n) as last_bib, count(*) as bibs, count(scanned_at) as scanned
from (
  select i.scanned_at, r.bib_number::bigint as n,
         r.bib_number::bigint - row_number() over (order by r.bib_number::bigint) as island
  from kit_items i join registrations r on r.id = i.registration_id
  where i.box_id = p_box and i.kind = 'bib' and r.bib_number ~ '^[1-9][0-9]{0,8}$'
) x
group by island
```

One SQL function, `kit_box_bib_runs(p_box uuid)`, returns the runs, and both `kit_scan` and the Pick & pack
screen read them from it. So the screen and the scan rule can never disagree.

| Column | Meaning |
|---|---|
| `first_bib`, `last_bib` | text, as printed on the BIB |
| `bib_count` | BIBs in the run |
| `scanned_count` | of those, already scanned |
| `range_mode` | true when the run is packed by first and last BIB |

Non-numeric BIBs come back as runs of 1 with `range_mode` false. `range_mode` is true only on the one run of a
box that holds a single run of 11 or more.

## 2. Decisions on the open questions (3 Dec 2026)

- **Q1. Whole box or each run?** The user chose **A, the whole box**: range mode only when a box with 11 or more
  BIBs holds a single run. The alternative (each run of 11+ inside any box) was not taken.
  - A box that mixes two series (for example 10xxx then 21xxx) is packed one BIB at a time.
  - One stray BIB (hand-typed, moved to another category, or a deleted runner's gap) does the same.
- **Q2. Fill boxes in true number order?** **Yes.** See section 6.

## 3. Scan rule in `kit_scan`

Only the BIB branch changes. The box lookup, the "box is already ready" check, T-shirts, PACK and the ready check
stay as they are.

1. **Find the BIB item:** as today. Unknown BIB, wrong box and already scanned keep today's messages.
2. **Mark that one item scanned:** as today.
3. **Find its run** with `kit_box_bib_runs`. Then:
   - **The run is not in range mode, or the BIB is in the middle of a run:** nothing more. The message is
     "Added BIB 21050", as today.
   - **The BIB is one end of a range-mode run and the other end is not scanned yet:** nothing more. The message
     tells the packer what to scan next: "Added BIB 21043. Now scan 21057 to add 21043–21057 (15 BIBs)".
   - **The BIB is one end of a range-mode run and the other end is already scanned:** fill the run. Every BIB
     item in this box whose number is between the two ends and is still unscanned gets `scanned_at = now()` and
     `scanned_by = <packer>`. The message names the whole run: "Added 21043–21057: all 15 BIBs are in". The
     `added` field says how many this scan marked (14 when only the first end was in).
4. **Ready check:** as today. If the fill was the last thing missing, the box turns Ready.

More detail:

- **Either order works.** Last then first fills the run just as first then last does.
- **BIBs already scanned one by one in the run are fine.** The fill only adds the ones still missing, and the
  `added` counts only what this scan marked.
- **No race between packers:** `kit_scan` already locks the box row (`for update`), and the fill is one UPDATE in
  the same transaction.
- **New return fields:** `added` (how many BIB items this scan marked) and `nextBib` (the other end to scan,
  when the packer has just scanned one end). `scanned`, `total`, `status` and `shelf` stay.
- **Risk the user accepted:** the fill trusts that the packer is holding the whole stack. If a BIB is missing from
  the stack, it is still recorded as packed. The screen asks the packer to count the stack before the second end
  (section 4). There is no un-scan today, and this spec doesn't add one.

## 4. Pick & pack screen

`PickStation.tsx`, the "BIBs to go" card.

- **Data:** `loadBox` also selects the box `id` and calls `kit_box_bib_runs`. `KitBoxSummary` gets
  `bibRun: { first, last, count, toGo, nextBib } | null`. It is set while a range-mode box still has BIBs to go
  and its two ends are not both in. Then `missingBibs` is empty. Otherwise `bibRun` is null and `missingBibs` lists
  every BIB to go, as today.
- **A range-mode box shows one row** for its run:

  | State | Row |
  |---|---|
  | Nothing or only middle BIBs scanned | **Scan 21043 then 21057** · 15 BIBs. Under it: "Count 15 BIBs in the stack". |
  | One end scanned (amber) | **21043 is in. Now scan 21057** · 14 to go |

  When a run has BIBs already scanned one by one, "15 BIBs" becomes "13 to go".
- **Any other box** lists its BIBs with runner names, as today.
- **Card title:** "BIBs to go (n)" still counts BIBs, not rows.
- **Scan box label:** stays "2. Scan BIB, T-shirt bin (TS-M) or PACK".
- **The green banner** shows the scan's message: "Added 21043–21057: all 15 BIBs are in".
- No other screen changes. The handover volunteer's screen never shows BIBs.

Sketch:

```
BIBs to go (15)
+---------------------------------------------+
| Scan 21043 then 21057              15 BIBs  |
|   Count 15 BIBs in the stack                |
+---------------------------------------------+
```

## 5. Logging

- **Today:** a good single scan writes no `kit_log` row. The record is `kit_items.scanned_at` and `scanned_by`.
  Refused scans (`ok = false`) and Ready are logged.
- **A fill writes one `kit_log` row:**

  | Column | Value |
  |---|---|
  | `action` | `scan_range` |
  | `ok` | true |
  | `box_code` | the box |
  | `detail` | `21043–21057: 12 added, 3 already in` (counts before this scan) |
  | `actor` | the packer |

- **Every item the fill adds** gets the same `scanned_at` and `scanned_by`. So "which BIBs came in by range" can be
  answered from `kit_items` too.
- **The first-end scan** is an ordinary single scan and writes no row.
- **The Exceptions log** (`getRecentExceptions`) shows only exceptions and refusals, so `scan_range` rows don't
  appear there. They are kept for audit only.

## 6. Box fill order: BIBs are sorted as text

- **The issue:** `kit_generate_boxes` orders a group's runners by `bib_number, created_at`. `bib_number` is text,
  so the order is alphabetical, not numeric.
- **BIBs from the pool are fine.** `set_bib_number` always makes 5 digits (prefix plus zero-padded number, and it
  stops when a pool is full). For 5-digit numbers, text order and number order are the same. So 10xxx, 21xxx,
  42xxx, 6xxxx and 7xxxx all fill in true number order.
- **Hand-typed BIBs of other lengths land in the wrong place:**
  - `9999` sorts after `21057` ("9" comes after "2"), so it goes in the group's last box.
  - `210100` sorts between `21010` and `21011`. It takes a slot in the middle of that run's box and pushes the
    run's last BIB into the next box.
  - That one BIB also takes its box out of range mode.
- **SUPERHERO and missing BIBs:** `SUPERHERO` sorts after every number, and a missing BIB sorts last. So children
  end up in the group's last box. That is harmless, because they have no BIB item.
- **Boxes cut runs:** boxes are 20 runners each, so a run is often split across two boxes. Each box then has its
  own run (box 1: 21043–21062, box 2: 21063 onwards). That is expected and needs no change.
- **The fix (Q2, agreed):** in `kit_generate_boxes`, sort pool-style numbers first by value, then other labels, then
  SUPERHERO, then no BIB:

  ```sql
  order by (reg.bib_number ~ '^[1-9][0-9]{0,8}$') desc,
           case when reg.bib_number ~ '^[1-9][0-9]{0,8}$' then reg.bib_number::bigint end,
           reg.bib_number, reg.created_at
  ```

  Boxes that already exist are not regenerated. Generation only boxes runners who have no items yet.

## 7. Refusals and messages

**No new refusals.** Every refusal `kit_scan` gives today stays, with the same text:

| Case | Message |
|---|---|
| Unknown box | Unknown box label |
| Box not open | This box is already ready / staged / handed over |
| BIB already in | BIB 21050 is already scanned into this box |
| BIB of another box | WRONG BOX: BIB 21077 belongs in KB-000202 |
| Unknown BIB | Unknown BIB 99999 |

The messages for a good scan:

| Case | Message |
|---|---|
| Single BIB, or a middle BIB of a range-mode run | Added BIB 21050 |
| First end of a range-mode run | Added BIB 21043. Now scan 21057 to add 21043–21057 (15 BIBs) |
| Second end: the run is filled | Added 21043–21057: all 15 BIBs are in |
| The fill completes the box | the screen's existing READY banner |

- **Scanning an end again** after the run is filled: "already scanned", as today. It never fills twice.
- **A range-mode box has both ends in but middle BIBs still missing:** this can only happen if a BIB changed
  while the box was being packed. The screen then lists the missing BIBs one by one and they are scanned singly.

## 8. Migration 0040 and testing

### `supabase/migrations/0040_bib_range_scan.sql`

- New function `kit_box_bib_runs(uuid)`, holding the whole-box rule and the 11-BIB threshold in one place.
- Replaced function `kit_scan(text, text, text)`, with the same signature.
- Replaced function `kit_generate_boxes(uuid, int)`, the same as 0030 apart from the sort.
- Grants as usual: revoked from public, anon and authenticated; granted to service_role.
- No new tables and no data changes. Safe to re-run.

### `supabase/tests/0040_bib_range_scan_test.sql`

Built like 0039: it runs in the SQL editor after the migration, raises an error on purpose, and the error message
is the report: `TEST REPORT: n failed (everything rolled back)`.

- **Setup:**
  - Test runners go into the live event, paid, `kit_channel 'corporate'`, in a test kit group. Each is inserted
    with its BIB number already set, so no pool number is drawn. The numbers come from a block the test first
    checks is free (for example 79901 upwards), or it stops with "cannot run".
  - The test makes its own boxes with `kit_boxes` and `kit_add_items`. It does not call `kit_generate_boxes`
    for this part, so no real group is touched.

The checks:

- **Small box:** 10 BIBs in a row are all single. Scanning the first and then the last adds 1 each.
- **Range box:** 15 BIBs in a row.
  - The first end adds 1, and `nextBib` is the last end.
  - The last end adds 14, writes one `scan_range` log row, and the box is 15 of 15 BIBs.
  - A middle BIB after that gets "already scanned".
- **Reverse order:** last end, then first end, fills the run.
- **Middle BIBs first:** 2 middle BIBs scanned singly, then the first end, then the last. The last end adds 12,
  and the log says "12 added, 3 already in".
- **Mixed box:** 20 BIBs as a run of 12 plus a run of 8 are all scanned one by one.
- **Gap:** 15 BIBs with one number missing in the middle are two runs (7 and 8), so every BIB is single.
- **Children:** a box of 11 BIBs in a row plus 3 SUPERHERO children is range mode. The children don't count and
  don't break the run.
- **Non-numeric BIB:** 11 BIBs in a row plus `A12` are all scanned one by one.
- **BIB changed after generation:** setting a middle runner's BIB to a free number splits the run. Scanning both
  old ends no longer fills across the hole.
- **Ready:** a fill that completes the box (T-shirts and PACK scanned first) turns it Ready and logs `ready`.
- **Refusals unchanged:** wrong box, unknown BIB and a box that is not open.
- **`kit_box_bib_runs` output:** matches each case above (`bib_count`, `scanned_count`, `range_mode`).
- **Box order:** a group of 21 runners with BIB `9999` and 20 five-digit BIBs is boxed in number order, so
  `9999` is in box 1 and the highest five-digit BIB in box 2.
  - This part calls `kit_generate_boxes` on the live event. Inside the rolled-back transaction, every unboxed
    corporate group gets boxes for a moment.
  - Box codes (`kit_box_code_seq`) skip numbers, as BIBs and registration codes do in 0039.

### Order of work

1. Write 0040 and the test, then run the test locally on PGlite.
2. The user applies 0040 and runs the test in the TGCG Supabase SQL editor.
3. Change `loadBox`, `KitBoxSummary` and `PickStation.tsx`. Run tsc, eslint and next build.
4. Try one range box on the real Pick & pack screen.
5. Commit and push with the user's go-ahead.

## Not included

- Range scan for expo orders, T-shirts or PACK.
- A switch for the packer or admin to turn range mode on or off.
- Un-scanning, or taking BIBs back out of a box.
- Changing the box size (20) or regenerating existing boxes.
- Showing `scan_range` rows in the Exceptions log.
