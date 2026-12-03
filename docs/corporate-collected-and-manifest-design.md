# Corporate handover: runners marked collected, and box manifests

Status: agreed with the user on 3 Dec 2026 (Q1: B, warn and confirm; Q2: A, box sheets and company list).
Built in migration 0041.
Gaps 1 and 3 of the corporate walkthrough (https://claude.ai/artifact/EJ5HU3WRRJhhVTtDm1NsVr). The next migration
is 0041.

## What is missing today

- **Nobody is marked collected.** The corporate `kit_handover(uuid, text, text, text, text[], text)` (0025) marks a
  company's boxes `handed_over` and records the receiver. It never touches the runners.
  - The expo handover sets `checked_in` for every runner in the order. After day 0 a corporate runner still shows
    as not checked in.
  - `kit_reg_collected` (0038) only knows expo orders and old expo bags, not group boxes.
- **No manifest.** Nothing lists who is in which box, so the company rep can't hand the kits out.

## 1. Runners marked collected at handover (migration 0041)

### `kit_handover`, corporate version

- The checks don't change: every box of the group must be staged, and exactly those boxes must be scanned.
- **After the boxes are marked handed over:** every runner with an item in one of those boxes gets
  `checked_in = true` and `checked_in_at = now()`.
  - That includes children, who have only a T-shirt item.
  - A runner already checked in keeps their earlier time.
- **Log:** the `kit_log` detail adds the runner count, for example
  `Pinecrest Steel → Rohan Mehta (9876543210) · 3 boxes, 48 runners`.
- **Return:** adds `runners`. The handover screen then says "Handed over: 3 boxes, 48 runners". It shows no names,
  because the handover volunteer never sees runner details.

### `kit_reg_collected`

- It is also true when the runner has an item in a group box that is `handed_over`.
- So the special-remark dialog says "Kit already collected". At the expo desk a corporate runner is refused as
  corporate first; if an admin later moves them to the expo, the desk refuses them as already collected.
- The exceptions desk treats a handed-over runner as collected: "Kit already collected", and no size swap.

### Backfill

- 0041 marks runners in boxes that are already handed over as checked in, with `checked_in_at` set to the box's
  `handed_over_at`.
- It should find nobody on production before day 0. It is there so the rule holds for every handover.

### Exceptions desk

For a runner who turns up at the expo saying they never got their kit, the runner card shows where it went:

| Box state | Pill |
|---|---|
| Not boxed yet | Corporate: Pinecrest Steel · not in a box |
| Boxed, not handed over | Corporate: Pinecrest Steel · Box 2 (KB-000202), staged |
| Handed over | Handed over to Rohan Mehta · 4 Dec 18:20 · Box 2 (KB-000202) |

- **Data:** `lookupRunner` also reads the runner's group box through `kit_items`, and the `kit_handovers` row
  through the box's `handover_id`.

### Side effects

- **Delete:** `delete_registration` already refuses checked-in runners. So after day 0 a corporate runner can't
  be deleted, the same as an expo runner after pickup.
- **Undoing a check-in:** an admin can still clear Checked in in the registration Edit dialog.

## 2. Box manifests

### Where

- **Page:** `/admin/kit/manifest`, admin only. Handover volunteers never see runner details, so the volunteer
  screen gets no manifest.
- **Links:**
  - The Kit page print menu gets "Print box manifests", for every corporate group with boxes.
  - Each corporate POC row on the Kit page gets a "Manifest" button, which opens `?group=<POC>`.

### What prints

**Box sheet:** one A4 page per box. It goes inside the box when the box is sealed.

- **Header:** company, "Box 2 of 3", box code.
- **Table:** #, BIB, name, category, T-shirt size, in BIB order (the order the box was filled).
- **Footer:** "20 runners · 18 BIBs". A child shows "Child" in the BIB column.

**Company list:** one list per company. It goes in box 1, so the volunteer never handles it separately.

- **Header:** company, "48 runners in 3 boxes".
- **Table:** name, BIB, category, T-shirt size, box number, sorted by name.
- **Footer:** blank lines for Received by, Mobile, Signature and Date.

### Data

- **Who:** one row per runner with any item in the group's boxes, so children are included. Paged, because of
  the 1000-row cap.
- **Not printed:** phone, email and registration code.
- **When to print:** after Generate boxes. A manifest shows today's data, so reprint after a size swap.
- **On screen only, not printed:** "12 paid corporate runners of this group are not in any box yet: run Generate
  boxes again."
- **Printing:** each box sheet and each company list starts on a new page.

## 3. Decisions (3 Dec 2026)

### Q1. At handover, what if the group has paid runners who are in no box?

This happens to a runner who paid, or was made corporate, after Generate boxes. Today nothing checks for it, and
the runner silently gets no kit.

- **A. Refuse:** "12 runners of this group are not in a box yet: ask an admin". The rep waits while an admin
  generates, packs and stages an extra box.
- **B. Warn, and the volunteer confirms:** the screen shows only the count. The boxes go out, and those runners
  stay not collected. The admin then uses Move to expo (it moves only unboxed runners), and they collect at the
  expo.
- **C. As today:** no check.

**Decided: B.**

- The rep isn't kept waiting on day 0.
- Nobody is lost, because the admin sees the count and the Kit page still shows the group's unboxed runners.
- An extra box with a second handover isn't possible today: a company goes out all at once, which is gap 5. So
  under A, the rep would wait for a box packed on the spot.

`kit_handover` gets a `p_confirm_unboxed boolean default false` parameter. The 6-argument version is
dropped so there is still only one corporate overload. Without the confirm, the answer is
`{ok: false, result: 'unboxed', count: 12}`.

### Q2. Which manifests?

- **A. Box sheets and the company list** (decided). The box sheet lets the rep check a box and hand it out,
  and the company list answers "which box am I in?".
- **B. Box sheets only.**
- **C. Company list only.**

## 4. Refusals and messages

- **Handover:**
  - Today's refusals stay.
  - A confirm for unboxed runners: "12 runners of Pinecrest Steel are in
    no box and will not be marked collected. Hand over anyway?"
  - Success: "Handed over: 3 boxes, 48 runners".
- **Manifest page:**
  - A group with no boxes: "No boxes for this group yet: Generate boxes first".
  - No corporate groups at all: "No corporate group boxes yet".

## 5. Testing and rollout

### `supabase/tests/0041_corporate_collected_test.sql`

Built like 0040: it rolls itself back and ends with `TEST REPORT: n failed`. It makes its own test group with
boxes, marks them staged, and hands them over.

It checks:

- every runner in the boxes is checked in after handover, including a child (T-shirt only);
- a runner who was already checked in keeps their time;
- a runner of another group is untouched;
- `kit_reg_collected` is true for them, and the expo desk blocker says "kit already collected";
- the log detail and the `runners` count;
- unboxed runners: refused with `result 'unboxed'` and the count, then accepted with the confirm, and they stay
  not checked in;
- the backfill is idempotent.

### Order of work

1. Write 0041 and its test, then run them on PGlite.
2. The user applies 0041 and runs the test in the TGCG Supabase SQL editor.
3. Change the handover screen, the exceptions desk, the manifest page and the Kit page links. Run tsc, eslint and
   next build.
4. Commit and push with the user's go-ahead.
5. Print one manifest from production and check it in print preview. The page only reads data.

## Not included

- Gap 2: checking the receiver against the POC, OTP or photo.
- Gap 4: counting down T-shirt boxes while packing, and the PACK label.
- Gap 5: handing a company over in parts.
- Gap 6: WhatsApp to the rep or the runners, and a list of past handovers.
- Sending the manifest to the rep digitally.
