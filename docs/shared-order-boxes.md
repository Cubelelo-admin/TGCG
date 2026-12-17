# Shared order boxes: one box can carry several items of a corporate order

Status: asked for by the user on 17 Dec 2026, while packing Health Potli (O-0082, 24 runners). Built in migration 0072.

## What was wrong

- A corporate order makes one task per item: T-shirt, BIB, bottle, bag, napkin, bib clips (0047).
- Each task packed into its own order boxes, and there is only one standard box size.
- So a small order closed one half-empty box per item. Health Potli's 24 bags, 24 bottles, 24 napkins and 24 clip sets
  would have gone in 4 boxes where 1 or 2 hold them, plus T-shirts and BIBs.

## The flow now

| Who | What they do |
|---|---|
| The first picker (say bags) | Packs the bags into a new box as before. If the box has room and **all the bags are packed**, taps **Leave open for the next item**. The box stays open with no task, and the bag task is done: the picker gets the next task. |
| The next picker (say napkins) | Sees **Add to box 1 first** instead of New box. Gets the box, scans its label: it becomes their open box, with the bags in it. Counts the napkins in from a stock box as usual. Then leaves it open again, or closes it when it is full. |
| The last item of the order | Can't leave the box open: "Yours is the last item of this order: close the box". Closes it, scans the manifest and the label, drops it in the zone. |

- **New box is refused** while a box of the order is left open: "Box 1 (CB-1) is left open for the next item: add to it
  first". The next picker adds to it, or closes it if it is full, before starting a new box.
- **Add to a box of this order** also works for a box another picker still holds (open, closed or packed) and for a
  box waiting in the zone. A box from the zone leaves it and is dropped again. A closed or packed box loses its manifest
  (take the old sheet out: closing prints a new one that lists everything in the box).
- **The picker it came from:** if that was all they had to do (their item all packed, no other box of theirs
  unfinished), their task finishes, and their screen goes back to waiting for the next task.
- **An empty box** of the picker who takes another box is cancelled: throw its label away. This is the case for Health
  Potli now: the napkin picker opened CB-2 and never filled it.
- **Undo** takes back only the picker's own item, never another item in the box.
- **Not allowed:** a whole stock box (it is sealed, nothing else goes in), a box already handed over, a box of another
  order.

### Safety

- An order is never ready with a box left open: the last unfinished task of the order can't finish while one is left
  open. Its drop says "Box 1 (CB-1) is left open and yours is the last item: take it and close it", and the screen shows
  **Take box 1**.
- Every box still gets a manifest and both scans (manifest, then label) before it is dropped.
- The manifest and the handover desk already list a box line by line, so a mixed box shows every item and quantity.
- The box label prints when the box is made (with the first item). A reprint of a box with several items reads
  `BOX 1 · Mixed`.

## Built

- `supabase/migrations/0072_shared_order_boxes.sql`: `kit_corp_box_take`, `kit_corp_box_leave`, `kit_corp_left_open`
  (new); `kit_corp_undo`, `kit_corp_box_new`, `kit_corp_task_finish`, `kit_corp_drop` (replaced, one change each).
- `/api/admin/kit/corporate`: actions `take` and `leave`.
- Picker screen (`CorporateTask.tsx`): Add to a box of this order (with the order's boxes and what is in each), Leave
  open for the next item, Add to box N first, Take box N for the last item.
- `loadCorpTask`: the order's boxes this task can add to (`shareable`), the other tasks still open (`othersOpen`), and
  the open box is preferred over a packed one.

## Testing

- `supabase/tests/0072_shared_order_boxes_test.sql`: 26 checks on a 4-runner kit-bag order, rolled back, ending with
  `TEST REPORT: n failed`. On PGlite: 0 failed with 0072; without it the test can't run (no `kit_corp_box_leave`).
  The 0047, 0063 and 0068–0070 tests give the same results before and after 0072.
- App: `npx tsc --noEmit`, `npx eslint --max-warnings=0` on the changed files, `npx next build --webpack`.

## Not included

- The Corporate page and the floor board don't list a box left open (it shows in the order's box count).
- Moving items from one box to another.
