# Registration remarks, super-user tasks and Other Registrations

Status: design agreed with the user on 3 Dec 2026, section by section. Not built yet.
Builds on docs/kit-flow-v2-design.md (migration 0037). The next migration is 0038.

## User decisions

1. Every registration gets two admin remarks.
   - **Special remark:** a job for a super-user volunteer, for example "give one extra kit bag". It becomes a
     special task in that runner's kit order. The pigeonhole is ready only once the task is done.
   - **Desk remark:** the desk reads it before creating the order.
2. Wherever there is a remark, the person handling it can **edit the order**. The editor lists each item with a
   quantity and + / − buttons.
   - Items: BIB (0 or 1), T-shirt (any size, any number), kit bag.
   - Extras are not free-text items.
3. **Super user:** a switch on any volunteer, whatever their role (desk, picker, handover, restock). Super users
   see a Special tasks panel on top of their usual screen. Admins see the same list under Kit.
4. **Where extra items come from:**
   - Kit bags always come from the desk's bag box at handover. An extra bag means one more bag-box scan.
   - From the desk, extra T-shirts and BIBs become normal picker tasks.
   - From a super user, the super user fetches them, and the size box counts down when the edit is saved.
5. **Other Registration:** a new button on the admin Registrations page.
   - Every field is optional. One or more people per form, saved as one group with a booking code.
   - Each person gets a BIB from a new series, 70001 upwards.
   - Each person has three ticks (BIB, T-shirt, Kit bag) that decide what goes into their kit order.
6. **Distance:** an Other registrant can optionally pick a race category. With none, they go into a hidden
   "Other" category per event. Either way they draw the 7xxxx BIB series and use no race seat.
7. **Confirmation:** the Other Registration form has a "Send WhatsApp confirmation" checkbox, on by default.
   It is skipped for anyone without a phone.

## 1. Data (migration 0038)

### registrations

| Column | Type | Meaning |
|---|---|---|
| `special_remark` | text | null or empty means none |
| `special_remark_set_by`, `special_remark_set_at` | text, timestamptz | who wrote it, and when |
| `special_remark_done_by`, `special_remark_done_at` | text, timestamptz | set when the special task is done |
| `desk_remark` | text | |
| `desk_remark_set_by`, `desk_remark_set_at` | text, timestamptz | |
| `kit_bib`, `kit_tshirt`, `kit_bag` | boolean not null default true | what this person collects |

- A special remark is **open** when it is not empty and `special_remark_done_at` is null.
- Changing the remark text clears `done_by` and `done_at`, which reopens it.
- Existing rows get all three ticks on and no remarks, so their behaviour does not change.

### Other categories and payments

- `payment_method` check: add `'other'`.
- Each event gets one hidden category, "Other".
  - `price_inr 0`, `is_active false` (never shown publicly), `hidden_from_picker true`, `requires_kyc false`,
    `bib_prefix '7'`, `capacity null`.
  - The admin form lists it as "None (Other)".

### Volunteers and orders

- `admin_allowlist.super_user boolean not null default false`. Admin rows ignore it, because admins always see
  special tasks.
- **`kit_orders.bags_by_runner jsonb not null default '{}'`:** `{registration_id: bag count}`.
  - It is set when the order is created and changed by order edits.
  - The handover bag count is the sum of its values.
  - Backfill for orders open at migration time: 1 for every runner `kit_bag_runners` returns today.
- **`kit_tasks.kind` check:** add `'special'`.
  - New columns `taken_by text` and `taken_at timestamptz`.
  - A special task has no lines and no `picker_id`.
  - Its statuses are queued (not taken), accepted (taken), done and cancelled.
  - `kit_dispatch` must never offer a special task.
- **`kit_order_lines` unique index:** today it is `(registration_id, kind) where status <> 'cancelled'`.
  - It becomes `(registration_id) where kind = 'bib' and status <> 'cancelled'`.
  - So a runner may have several T-shirt lines and several pack lines, but still only one BIB.
  - `kit_order_lines.task_id` must be nullable, if it isn't already. Lines a super user adds belong to the
    special task.

### BIB series 7

- **`set_bib_number()`:** when `payment_method = 'other'`, the pool prefix is `'7'`, whatever the category
  (unless the category has a fixed label such as SUPERHERO).
  - `bib_counters` gets an `(event, '7')` row on first use, so released 7xxxx numbers go back into that pool.
  - An Other registrant with `kit_bib = false` is not given a BIB number.
  - This rule still applies after `admin_change_category`, because `payment_method` stays `'other'`.
- **BIB files:** `kit_bib_bin` and its TS mirror `bibBinCode` take the file from the BIB number itself when it is
  a 7xxxx number. So 70001 goes in BF-70001-70100, not in the category's file.

### Seats and money

- Other registrations are inserted already `paid` with `amount_inr 0`.
  - The sold-count trigger only fires on UPDATE, so no race seat is used.
  - The registration-code and BIB triggers fire on INSERT, so each person still gets a code and a BIB.
- Revenue and "sold" totals on the dashboard leave out `payment_method = 'other'`.
- Registration lists and exports include Other registrations, with an "Other" badge and a method filter.

## 2. Other Registration form

- **Location:** the Registrations page header, next to Bulk upload.
- **Server route:** `POST /api/admin/registrations/other`, admin only.
- **People:** 1 to 20 per form. Each person has:
  - name, phone (with country code), email, gender, T-shirt size;
  - category ("None (Other)" or any of the event's categories);
  - the three ticks (default on);
  - special remark and desk remark.
- **Form-wide:** a "Send WhatsApp confirmation" checkbox, default on.
- **Saving:**
  1. Create one `registration_groups` row: organiser = the first person's name or "Other registration",
     `attendee_count` = n, `amount_total_inr` 0.
  2. Insert each person as `paid`, `payment_method 'other'`, `amount_inr 0`, `kit_channel 'expo'`,
     `accepted_waiver` and `accepted_rules` true. A person with no name is saved as "Guest 1", "Guest 2" and so
     on, by their position in the form.
  3. Call `assign_booking_code`.
  4. If the checkbox is on, send the existing paid-group confirmation (as bulk import does) to everyone with a
     phone.
- **Refusals:** a form with zero people, an invalid phone or email when one is given, and an unknown category.
- **Warning:** the form shows "No size: no T-shirt" when T-shirt is ticked but no size is chosen.

## 3. Edit dialog

The existing registration Edit dialog (`PATCH /api/admin/registrations/[id]`) adds:

- **Both remarks.** Saving one records who set it and when. Changing the special remark text reopens it.
- **The three ticks.** These are editable for every registration. Turning BIB off does not remove an existing
  BIB number.
- **When a special remark is saved,** the dialog runs `kit_special_remark_changed(registration)`:
  - The runner's order is open and has no live special task: a special task is added. If the order was
    `ready`, it goes back to `picking` (ready_at cleared).
  - The remark is cleared and no other runner in the order has an open remark: the live special task is
    cancelled and readiness is checked again.
  - The runner's kit is already handed over: the remark is saved, and the dialog says "Kit already collected:
    this remark won't reach an order".

## 4. Desk remark and editing before an order is created

- **Lookup:** `deskLookup` returns `deskRemark`, `hasSpecialRemark` and the three ticks for each runner.
- **Runner rows:** a desk remark shows in a yellow box on the runner's row.
- **"Nothing to collect":** a new blocker reason in `kit_order_blocker` and `orderBlockers`. It applies when all
  three ticks are off. Such a runner can't be ticked.
- **"Review and create":** if any ticked runner has a desk remark, "Create order" becomes "Review and create".
  It opens the item editor:

  | Item | Default |
  |---|---|
  | BIB | 1 if the runner has a BIB (not SUPERHERO) and `kit_bib` is on, else 0 |
  | T-shirt | `{their size: 1}` if `kit_tshirt` is on and they have a size, else none. "Add size" adds a row. |
  | Bags | 1 if `kit_bag` is on and they are not a SUPERHERO child, else 0 |

  - Runners without a remark are shown but not editable.
  - Limits: BIB 0 or 1 (1 only if they have a BIB number), at most 5 T-shirts per runner, at most 5 bags per
    runner.
- **Create call:** `create-order` sends `items`:
  `{registration_id: {bib: 0|1, tshirt: {size: qty}, bags: n}}`. Only runners with a desk remark may appear in
  it, and the server refuses others.
- **`kit_create_order(..., p_items jsonb default null)`:**
  - The lines come from the ticks, overridden by `p_items` for runners with a desk remark.
  - `bags_by_runner` is filled the same way.
  - An order with no lines, no bags and no special task is refused when the emptiness comes from ticks or
    edits. A child-only order keeps today's behaviour.
- **How long a desk remark shows:** while the runner has no handed-over order. A cancelled and recreated order
  shows it again.

## 5. Special tasks

### Creating them

- **`kit_create_order`** adds one special task when any runner in the order has an open special remark. It is
  also added later by `kit_special_remark_changed` (section 3).

### Who sees them

- **Volunteers:** the volunteer app (`/v`) shows a Special tasks panel above the normal screen for anyone with
  `super_user` on.
  - It lists live special tasks with order code, desk and pigeonhole, the runners' remarks, and how long the
    task has waited.
  - It shows "with <name>" once taken, and chimes when a new task appears.
- **Admins:** the same list is on `/admin/kit/special`.
- **Floor board:** the same list sits next to the stock panel.

### Actions

Actions are in the expo route; RPCs return `{ok, message}`.

- **`kit_special_take(task, email)`:** queued → accepted, `taken_by`. Refused if someone else has it.
- **`kit_special_release(task, email)`:** back to queued. Only the holder or an admin can release.
- **`kit_order_edit(order, items, email)`:** allowed while the order is `picking` and has a special task held by
  the caller (admins always). For each runner:
  - **T-shirt up by k:** insert k lines (size S, bin TS-S) on the special task, `status done`,
    `picked_at now()`. The stock trigger counts the box down. The super user fetches them.
  - **T-shirt down:** cancel lines still pending first, then lines already picked; picked ones go back on the
    box count. If a picker task is left with no live lines, cancel it and free its picker. A picker whose task
    still has lines carries on.
  - **BIB 1 → 0:** the same as T-shirt down.
  - **BIB 0 → 1:** only if the runner has a BIB number. It inserts a done BIB line, which the super user
    fetches.
  - **Bags:** set `bags_by_runner`.
  - **Refused:** an edit that leaves the order with no lines, no bags and nothing else.
- **`kit_special_done(task, email)`:**
  - Only the holder or an admin can finish it.
  - Task → done. Each runner in the order with an open special remark gets `special_remark_done_by` and
    `special_remark_done_at`.
  - Then the order's readiness is checked.

### Readiness

- **`kit_order_check_ready(order)`:** the order becomes `ready` when it is `picking`, has no pending lines and has
  no special task that is queued or accepted.
  - Called by `kit_put_away` (replacing its own ready check), `kit_special_done`, `kit_order_edit`, the remark
    function, and `kit_create_order` when the order has nothing to pick.
- **Desk screen:** an order waiting on a special task shows "Waiting: special task (with <name>)" or
  "(not taken)".
- **`kit_cancel_order`:** cancels the special task too. Remarks stay open.

### Handover

- `kit_handover` checks `p_bags` against the sum of `bags_by_runner`, which replaces the `kit_bag_runners` count.
- It inserts one done pack line per bag against that runner and takes the bags off `BAG-<station>`.

### Volunteers screen

- Configuration → Volunteers gets a "Super user" switch on every volunteer row.
- The volunteers API action `set` accepts `superUser`.

## 6. Refusals, with clear messages

- Editing an order that is not `picking` or has no special task the caller holds ("Take the special task
  first").
- Taking a task someone else holds.
- BIB 1 for a runner with no BIB number.
- An edit or order that would be empty ("Nothing left in the order: cancel it instead").
- An Other Registration with no people.
- Edited quantities for a runner without a desk remark.

## 7. Testing and rollout

### `supabase/tests/0038_remarks_other_test.sql`

It rolls itself back and ends with `TEST REPORT: n failed`, like 0037. It checks:

- **Other registrations:**
  - they get 7xxxx BIBs and a registration code;
  - the category's `sold_count` does not change;
  - `kit_bib = false` gives no BIB;
  - a 7xxxx BIB files under BF-70001-70100.
- **Ticks shape the order lines:**
  - T-shirt off means no T-shirt line;
  - bag off means 0 bags at handover;
  - all three off is blocked as "Nothing to collect".
- **Desk edits:**
  - +1 L T-shirt makes a second T-shirt line;
  - 2 bags means handover needs 2 scans;
  - edits for a runner without a desk remark are refused.
- **Special tasks:**
  - the order is not ready until `kit_special_done`, in either order of picks and done;
  - pickers are never offered the task;
  - take, release, and refusing someone else's task.
- **Super-user edits:**
  - +1 T-shirt counts the box down;
  - removing a picked T-shirt counts it back;
  - removing a pending line cancels an emptied picker task.
- **Remarks:**
  - a remark added to a ready order sends it back to picking;
  - a cancelled order reopens the remark.

### Order of work

1. Run the test locally on PGlite.
2. The user applies 0038 and runs the test in the TGCG Supabase SQL editor.
3. tsc, eslint and next build.
4. Commit and push with the user's go-ahead.

## Not included

- Remarks on the public site.
- The three ticks in bulk import.
- WhatsApp messages to super users.
- Free-text extra items.
