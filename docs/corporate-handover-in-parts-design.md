# Corporate handover in parts

Status: agreed with the user on 4 Dec 2026 (Q1: a part is every box of the group that is staged right now; Q2: the
volunteer confirms a part in an orange box on the page, with no admin approval). To be built in migration 0045.
Gap 5 of the corporate walkthrough (https://claude.ai/artifact/EJ5HU3WRRJhhVTtDm1NsVr).

## What is missing today

- **A company is handed over all at once or not at all.** `kit_handover` (0043) refuses while any box of the group
  is not staged: `2 box(es) of this group are not staged (or already handed over)`.
  - If a company's rep comes on day 0 while 2 of its 5 boxes are still being packed, the volunteer can't give them
    the 3 that are ready.
  - After a handover, a box added later (a late runner, `kit_generate_boxes` adds it after the highest box number)
    can never go out: every handover now refuses because the earlier boxes are `handed_over`.
- **The handover screen blocks the same way.** It shows "N box(es) not staged yet … Finish and stage them before
  handover" and hides the scan-out step.
- **The Kit page shows one handover per group.** `loadGroupHandoverInfo` keeps only the last row of
  `kit_handovers` for each group, so an earlier handover's pill and photo don't show.

## Decisions

| | Question | Answer |
|---|---|---|
| Q1 | What is a part? | Every box of the group that is staged right now. The volunteer can't pick some of the staged boxes. |
| Q2 | Who agrees to a part handover? | The volunteer, in an orange box on the handover screen ("Hand over these 3" / Cancel). No admin approval, never a browser pop-up. |

## 1. Handover (migration 0045)

### `kit_handover`, replaced (0043's version plus parts)

- A new 9-input version with last input `p_confirm_part boolean` (no default) holds the logic below.
- The 8-input version stays, as a one-line wrapper that calls the 9-input one with `p_confirm_part = false`.
  - Why not drop it: the 0042 and 0043 tests check its rights with `has_function_privilege('…boolean)')` on the
    exact 8-input signature, which throws if the function is gone, so both tests would stop running (like 0041).
  - Why no default instead: an 8-input call would then match both versions and Postgres refuses it as ambiguous.
  - It also keeps the live app working between applying 0045 by hand and the push: the old screen calls with 8
    inputs.
- Both versions are service role only.
- The group's boxes stay locked `for update` first, as today.

**Which boxes**

- The boxes of a part are the group's boxes with status `staged`. Open and ready boxes are "to come". Handed-over
  boxes are left alone.
- Refusals, in this order:
  1. The group has no boxes: `No boxes for this group` (as today).
  2. Every box is handed over: `<group> is already handed over`.
  3. No box is staged: `No box of <group> is staged yet: stage the ready boxes first`.
  4. The scanned codes are not exactly the staged boxes: `Scanned boxes do not match: scan every staged box of this
     group out`.
- **Part check.** If boxes are still to come and `p_confirm_part` is off, it changes nothing and returns:
  `{ ok: false, result: 'part', staged: 3, toCome: [{ boxNo: 4, status: 'open' }, { boxNo: 5, status: 'ready' }],
  message: '2 boxes of <group> are not staged yet (#4 open, #5 ready). Hand over these 3 now?' }`.
  - The box numbers and states are not runner details, so the volunteer may see them.
- The part check comes after the box checks and before the receiver, code and photo checks. A refusal changes
  nothing, so the verified code and the photo stay usable for the confirmed send (within the code's 15 minutes).

**Unchanged**

- Receiver, code and photo checks are the same as 0043. A code and a photo can each be used once, so every part needs
  its own code and its own photo.
- The admin override code (`kit_override_code`, 0042) is already allowed while any box of the group is not handed
  over, so it works for every part with no change.
- The "in no box" check (0041, 0043) runs on every part, after the part check. A runner in no box is still not
  covered by the part, so the volunteer confirms that too, every time it applies.

**What changes on success**

- One `kit_handovers` row for the part, `box_count` = the number of boxes in the part.
- Only the part's boxes become `handed_over` with this `handover_id`. Today every box of the group does.
- Only the runners in those boxes are marked collected (the 0041 rule, through `handover_id`). Runners in boxes still
  to come stay not collected until their own part.
- The log line adds `· part: N boxes to come` when boxes are still to come, after the box and runner counts.
- The return adds `boxesLeft` (open + ready boxes still to come; 0 for the last part). Only when boxes are still to
  come, the message adds `· N boxes to come`, for example `Handed over: 3 boxes, 41 runners · 2 boxes to come`. A
  last or whole handover keeps today's message (`Handed over: 1 box, 2 runners`, which the 0042 test expects).

### Late boxes

- A runner boxed after a part gets a new box from `kit_generate_boxes`. Once it's packed and staged, it goes out as
  the next part. Nothing in 0045 is needed for this: `kit_stage` (0025) doesn't look at the other boxes of the group.

## 2. Handover screen (`kit/handover/HandoverStation.tsx`)

| Where | Change |
|---|---|
| Group list | `Acme (5 boxes, 3 handed over)` when some are out, `Acme (5 boxes, handed over)` and disabled when all are. As today when none are. |
| Not-staged block | Removed. In its place, only when the group has no staged box: "No box of Acme is staged yet: stage the ready boxes first." |
| Scan out | Expects only the staged boxes. The counter reads `2 of 3` (staged boxes). A box that is open or ready is refused: `Box #4 is not staged`; a handed-over one: `Box #1 is already handed over`. |
| Box list | Every box of the group, with its state: Scanned / To scan for staged boxes, and Open, Ready or Handed over (no action) for the rest. |
| Part confirm | When the result is `part`: an orange box like the "in no box" one, with the server's message, and buttons **Hand over these 3** and Cancel. Hand over sends again with `confirmPart: true`. |
| After a part | The success banner shows the server message (it says how many boxes are to come). The group stays in the list for the next part. |

- If both apply, the volunteer sees the part box first and the "in no box" box second. The second send keeps
  `confirmPart: true`.
- Cancel on either orange box keeps the scans, receiver, code and photo, as today.
- The API (`api/admin/kit/route.ts`, action `handover`) takes an optional `confirmPart` and passes `p_confirm_part`.

## 3. Kit page (`kit/KitControls.tsx`, `lib/kit.ts`)

- `KitGroupHandoverInfo.handover` (one) becomes `handovers` (a list, oldest first), each with `id`, `receiverName`,
  `verifiedBy`, `hasPhoto` and `boxCount`. It also gets `totalBoxes`.
- The group's row shows one pill and one Photo button per handover: `Handed to Ravi · OTP · 3 boxes`.
- While boxes are still to go and at least one is out, it adds `3 of 5 boxes handed over`.
- The override code button keeps showing while any box is not handed over (unchanged).
- The runner lookup (`groupBoxesFor` in `lib/kit.ts`, used by the exceptions desk) already reads the handover per
  box, so it needs no change.

## 4. Testing

- `supabase/tests/0045_corporate_handover_in_parts_test.sql`, run after the migration in the SQL editor, reporting as
  one error that starts "TEST REPORT: 0 failed" (everything rolls back), like the earlier tests. One test group with
  5 boxes (3 staged, 1 ready, 1 open). It checks:
  - no box staged: refused with the "stage the ready boxes first" message;
  - scanning a non-staged box, or leaving out a staged one: refused;
  - 3 staged, no confirm: `result 'part'`, the 2 boxes to come with their numbers and states, nothing changed, the
    code still unused;
  - confirmed: the 3 boxes handed over, only their runners collected, the 2 others' runners not, `boxesLeft` 2, the
    log says `part: 2 boxes to come`, `box_count` 3;
  - the same code or photo again for the next part: refused;
  - the last 2 staged with a new code and photo: no part question, `boxesLeft` 0, two `kit_handovers` rows;
  - then: `<group> is already handed over`;
  - a late box added and staged after that goes out as a third part;
  - the "in no box" confirm still applies on a part;
  - both versions are service role only, and the 8-input one behaves as `p_confirm_part = false`.
- Old tests after 0045:
  - None of their checks expect the old "not staged" refusal. The 0042 check `override for a group already handed
    over: refused` is about the override code and still holds. Only the 0041 test expects the old message, and it has
    been unrunnable since 0042.
  - The 0043 test should still report 0 failed.
  - The 0042 test will report **1 failed**, as expected: `one corporate kit_handover; the 0041 version is gone`
    counts `kit_handover` functions and expects 2; the wrapper makes it 3. Its other checks still pass. (Not edited:
    the earlier tests are frozen.)
- Dry run on PGlite first.
- App: `npx tsc --noEmit -p .`, `npx eslint` on the changed files, `npx next build`.

## Not included

- Gap 6: WhatsApp to the rep or the runners, and a list of past handovers.
- Picking some of the staged boxes (Q1 says all staged boxes).
- Admin approval of a part (Q2).
- Undoing a handover.
