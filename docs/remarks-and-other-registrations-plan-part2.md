# Remarks, super-user tasks and Other Registrations, Part 2: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put migration 0038 (Part 1) to work in the app:
- the Other Registration form;
- remarks and ticks in the Edit dialog;
- the desk's remarks and "Review and create";
- the special-tasks panel for super users and admins;
- the Super user switch;
- "Other" kept out of the sales totals;
- a "Registration cancelled" card on the ticket page (added by the user on 3 Dec 2026).

**Architecture:**
- Server code reads with `createServiceClient()` and writes only through the 0038 RPCs.
- Screens post to `/api/admin/kit/expo`, plus two new registration routes.
- One shared client component, `ItemEditor`, edits `{bib, tshirt: {SIZE: qty}, bags}` for one or more runners. It is used by:
  - the desk before an order is created;
  - the super user on an open order.

**Tech stack:** Next 16 (App Router route handlers, `after`), React 19, Tailwind v4 + Dock DS (`src/components/ds`), zod 4, Supabase.

**Spec:** `docs/remarks-and-other-registrations-design.md`. **Part 1:** `docs/remarks-and-other-registrations-plan-part1.md` (0038 must be applied first).

## Ground rules

- **The database is production.** Never create orders, press Hand over, or save registrations against it in a test without the user's yes.
- **Checks:**
  - `npx tsc --noEmit -p .`
  - `npx eslint <changed files>`
  - `npx next build`
  - There is no JS test runner; SQL behaviour is covered by `supabase/tests/0038_remarks_other_test.sql`.
- **Commits and pushes:** only with the user's explicit yes. Commit with Part 1 files and both plan docs.
- **Next 16:** read `node_modules/next/dist/docs/` before using an unfamiliar API.

## Shared types (src/lib/expo.ts)

```ts
export type TaskKind = ExpoKind | "special";
/** One runner's items: what the desk / a super user edits (kit_check_items, 0038). */
export interface RunnerItems { bib: 0 | 1; tshirt: Record<string, number>; bags: number }
export const TSHIRT_SIZES_ORDER = ["XS", "S", "M", "L", "XL", "XXL", "XXXL"] as const;
```

`DeskRunner` gains:
- `deskRemark: string | null` and `hasSpecialRemark: boolean`;
- `kit: { bib: boolean; tshirt: boolean; bag: boolean }`;
- `defaultItems: RunnerItems`, mirroring `kit_default_items`.

`DeskOrder` changes:
- it gains `special: { status: "queued" | "accepted"; takenBy: string | null } | null`;
- `bagsNeeded` becomes the sum of `kit_orders.bags_by_runner`;
- `runners` also includes bag-only runners (keys of `bags_by_runner` with no lines). They come from one extra `registrations` query.

`tasks` become `{ kind: TaskKind; status }`.

## File map

| File | Change | Task |
|---|---|---|
| `src/lib/admin-auth.ts` | Session carries `superUser`. The allowlist select adds `super_user`. New cache key `admin-allowlist-entry-v2`. | 1 |
| `src/lib/expo.ts` | Types above. `deskLookup` adds remarks, ticks and default items. `orderBlockers` adds "Nothing to collect" and bag-only open orders. `ORDER_COLS` adds `bags_by_runner`. New `loadSpecialTasks(eventId)`. `loadPickerState` "queued" count leaves out special tasks. Floor tasks typed `TaskKind`. `bibBinCode` handles 7xxxx. | 2 |
| `src/app/api/admin/kit/expo/route.ts` | `create-order` accepts `items`. New actions `special-list`, `special-take`, `special-release`, `special-done`, `order-edit`. Allowed for admins and any role with `superUser`. | 3 |
| `src/app/api/admin/volunteers/route.ts` | `set` and `create` accept `superUser` | 4 |
| `src/app/(app)/admin/(protected)/assets/page.tsx`, `VolunteersCard.tsx` | Load `super_user`; a "Super user" toggle per row | 4 |
| `src/app/(app)/admin/(protected)/kit/ItemEditor.tsx` | Create: the +/− item list | 5 |
| `src/app/(app)/admin/(protected)/kit/desk/DeskStation.tsx` | Remark on runner rows, "Review and create", special-task pill on picking orders, handover runners include bag-only | 6 |
| `src/app/(app)/admin/(protected)/kit/SpecialTasksPanel.tsx` | Create: list, Take / Release, the order's remarks, Edit order (ItemEditor), Mark done | 7 |
| `src/app/(app)/v/VolunteerApp.tsx`, `v/page.tsx` | Panel above the role screen when `superUser` or admin | 7 |
| `src/app/(app)/admin/(protected)/kit/special/page.tsx` + kit `page.tsx` link | Admin page with the panel | 7 |
| `src/app/(app)/admin/(protected)/kit/floor/FloorBoard.tsx` | Special tasks listed with wait time; `TaskKind` labels | 7 |
| `src/app/api/admin/registrations/[id]/route.ts` | GET adds remarks, ticks and method. PATCH accepts `specialRemark`, `deskRemark`, `kitBib`, `kitTshirt`, `kitBag` (remarks through `admin_set_remarks`). Other registrations: all non-child fields optional, no settlement, no BIB reset on a category change. | 8 |
| `EditRegistrationButton.tsx` | Remarks, three ticks, Other-friendly fields | 8 |
| `src/app/api/admin/registrations/other/route.ts` | Create: the Other Registration form's server side | 9 |
| `src/app/(app)/admin/(protected)/registrations/OtherRegistrationButton.tsx` + `page.tsx` | Create the form; button in the header; "Other" in the method filter and badge | 9 |
| `src/lib/admin-data.ts` (dashboard totals) | Sales / sold totals exclude `payment_method = 'other'` | 10 |
| `src/app/(app)/register/success/page.tsx` | Cancelled card for archived and refunded/cancelled registrations | 11 |

---

### Task 1: Session knows super users
- [ ] In `admin-auth.ts`:
  - Add `superUser: boolean` to `AdminSession` and `AllowlistEntry`.
  - Select `"role, desk, picker_items, super_user"`.
  - Set `superUser: role !== "admin" && data.super_user === true`; admins are always allowed in the route.
  - Rename the cache key to `["admin-allowlist-entry-v2"]`; old cached entries lack the field.
- [ ] Run `npx tsc --noEmit -p .`. Expected: errors only where `AdminSession` objects are built, if any. Fix them.

### Task 2: Read side (expo.ts)
- [ ] `RUNNER_COLS` adds `payment_method, kit_bib, kit_tshirt, kit_bag, desk_remark, special_remark, special_remark_done_at`.
- [ ] `defaultItems(r)` mirrors `kit_default_items`:
  - BIB 1 when `kit_bib` is on and the runner has a BIB that isn't SUPERHERO;
  - T-shirt `{SIZE: 1}` when `kit_tshirt` is on and the runner has a size;
  - bags 1 when `kit_bag` is on and the runner isn't SUPERHERO.
- [ ] `orderBlockers`:
  - add "Nothing to collect" when all three ticks are off;
  - also read open and fulfilled orders whose `bags_by_runner` has the runner, to cover bag-only runners. One query: `kit_orders.select("code,status,bags_by_runner").eq("event_id",…).in("status",["picking","ready","fulfilled"])`, filtered in JS on the key. This is fine because orders per event number in the low thousands.
- [ ] `ORDER_COLS` adds `bags_by_runner`. Its `kit_tasks` select adds `id, taken_by`.
- [ ] `toDeskOrder(o, extra)`:
  - `bagsNeeded` = the sum of the values;
  - `special` from the live special task;
  - runners from lines, plus `extra` (a map of registration id to runner row) for bag-only keys.
- [ ] `loadDeskBoard` and `findOpenOrder`: collect the bag keys missing from lines and fetch them in one `registrations` query.
- [ ] `loadSpecialTasks(eventId)`: special tasks of picking orders in this event (queued and accepted). Each returns:
  - `{ id, status, takenBy, takenAt, queuedAt, order: { id, code, station, crate } }`;
  - runners: `{ registrationId, name, bib, category, tshirt, specialRemark, items }`, where `items` is the current live lines and the bag count turned into `RunnerItems`.
  - Only these fields; no phone or email.
- [ ] `loadPickerState`: the queued count adds `.neq("kind","special")`.
- [ ] `bibBinCode(prefix, bib)`: if `/^7\d{4}$/.test(bib)`, use prefix "7".
- [ ] Run `npx tsc --noEmit -p .`.

### Task 3: Expo route
- [ ] Schemas:
  - `itemsSchema = z.object({ bib: z.union([z.literal(0), z.literal(1)]), tshirt: z.record(z.enum(SIZES), z.number().int().min(0).max(5)), bags: z.number().int().min(0).max(5) })`;
  - `create-order` adds `items: z.record(uuid, itemsSchema).optional()`;
  - new actions: `special-list {eventId}`, `special-take {taskId}`, `special-release {taskId}`, `special-done {taskId}`, `order-edit {orderId, items: z.record(uuid, itemsSchema)}`.
- [ ] `SPECIAL_ACTIONS` set. `allowed(role, action, superUser)` returns true for those when the role is admin or `superUser` is true.
- [ ] Calls:
  - `create-order` passes `p_items: body.items ?? null`.
  - `special-list` returns `{ ok, tasks: await loadSpecialTasks(eventId), now }`.
  - `special-take`: `kit_special_take(p_task, p_email)`.
  - `special-release` and `special-done`: pass `p_is_admin: role === "admin"`.
  - `order-edit`: `kit_order_edit(p_order, p_items, p_email, p_is_admin)`.

### Task 4: Super user switch
- [ ] `volunteers/route.ts`:
  - `superUser: z.boolean().optional()` on `create` and `set`;
  - the upsert includes `super_user` only when it was sent, and `false` on create.
- [ ] `assets/page.tsx`: select `super_user`, mapped to `superUser`.
- [ ] `VolunteersCard.tsx`:
  - a "Super user" column with a toggle chip in the `ItemChips` style that posts `set` with `superUser`;
  - the add form gets a "Super user" checkbox.

### Task 5: ItemEditor
- [ ] Props: `{ runners: { id, name, bib, note?: string | null }[]; value: Record<string, RunnerItems>; editable: Set<string>; onChange }`.
- [ ] One block per runner, with rows:
  - **BIB** 0/1: disabled when the runner has no BIB;
  - **T-shirt** per size, with − / + (0–5 total);
  - **"Add size"**: a select of sizes not yet listed;
  - **Kit bag**: − / + (0–5).
- [ ] Non-editable runners show their items read-only.
- [ ] Total line: "N items, M bags".

### Task 6: Desk
- [ ] `RunnerRow`: a yellow box with `r.deskRemark`, and a "Special task" pill when `hasSpecialRemark`.
- [ ] `NewOrderCard`: if any selected runner has a desk remark, the button reads "Review and create". It opens a Modal with `ItemEditor`:
  - editable = the selected runners with a desk remark;
  - each remark is shown above its runner;
  - "Create order" posts `create-order` with `items` for the editable runners only.
- [ ] Picking list and handover modal:
  - task pills use a `TASK_LABEL` that includes `special: "Special task"`;
  - the "not ready" subtitle says "Waiting: special task (with X)" or "(not taken)".
- [ ] Handover modal: runners come from `order.runners`, which now includes bag-only runners. The match rule is unchanged. A child-only order (no runners with items and 0 bags) still skips the QR.

### Task 7: Special-tasks panel
- [ ] `SpecialTasksPanel({ eventId, me })`:
  - polls `special-list` every 4 s and chimes on a new task id;
  - each card shows: order code, desk and pigeonhole, waited mm:ss, "with <user>", and each runner's remark;
  - buttons: Take, Release (holder or admin), Edit order (holder or admin; opens `ItemEditor` with every runner editable and posts `order-edit`), Mark done (posts `special-done`);
  - hidden entirely when there are no tasks and the user isn't an admin.
- [ ] `/v`:
  - `page.tsx` passes `superUser: session.superUser || session.role === "admin"`;
  - `VolunteerApp` renders `<SpecialTasksPanel>` above the role screen when that is true.
- [ ] `/admin/kit/special/page.tsx`: `requireAdmin` plus the panel. Link from the kit page's STATIONS list ("Special tasks", icon "flag" or the nearest that exists).
- [ ] `FloorBoard.tsx`: a "Special tasks" card listing them with wait times (from `loadFloorBoard` tasks of kind special); labels via `TASK_LABEL`.

### Task 8: Edit dialog
- [ ] Route GET adds `payment_method, special_remark, special_remark_set_by, special_remark_done_by, special_remark_done_at, desk_remark, kit_bib, kit_tshirt, kit_bag`.
- [ ] Route PATCH:
  - `isOther = payment_method === 'other'`; `isChildRunner = hidden_from_picker && !isOther`;
  - Other rows use `baseUpdateSchema.extend(nonChildFieldsSchema.partial().shape)`, with phone also allowing `""`;
  - ticks go into `update`;
  - after the update, call `admin_set_remarks(p_reg, p_special, p_desk, p_admin)` when either remark was sent. Return `{ ok, message }` so the dialog can show "Special task added to order O-…" or the "kit already collected" warning;
  - for Other rows a category change never resets the BIB and records no settlement.
- [ ] Dialog:
  - a "Kit and remarks" section with three checkboxes (BIB, T-shirt, Kit bag) and two TextAreas (special remark with "Done by X at T" under it when done; desk remark);
  - Other rows show the optional fields without "required" marks;
  - after saving, show the server message when there is one.

### Task 9: Other Registration
- [ ] Route `POST /api/admin/registrations/other` (admin only):
  - body: `{ people: Person[1..20], sendWhatsApp: boolean }`;
  - Person: `{ fullName?, phone?, email?, gender?, tshirtSize?, ticketCategoryId?: uuid | null, kitBib, kitTshirt, kitBag, specialRemark?, deskRemark? }`.
  - Steps:
    1. `getAdminEvent()`.
    2. `admin_other_category(event)` when no category is given; otherwise check that the category belongs to the event.
    3. Insert the group.
    4. Insert the rows already `paid` with `payment_method 'other'`, `amount_inr 0`, `kit_channel 'expo'`, `accepted_*` true, names defaulting to "Guest N".
    5. `assign_booking_code`.
    6. `admin_set_remarks` per person with remarks.
    7. If `sendWhatsApp`, run `after(() => notifyGroupPaid(group))`, the same call bulk-import uses.
  - Returns `{ ok, bookingCode, people: [{ name, bib, registrationCode }] }`.
- [ ] `OtherRegistrationButton.tsx`:
  - a Drawer with one block per person (add / remove);
  - fields as above, plus category select ("None (Other)" + the event's categories) and the three ticks;
  - a "Send WhatsApp confirmation" checkbox;
  - on success: a summary list with BIBs and the booking code.
- [ ] Registrations `page.tsx`:
  - the button next to Bulk upload, with the categories passed in;
  - add `other` to the payment-method filter options and an "Other" badge where the method is shown.

### Task 10: Dashboard totals
- [ ] In `admin-data.ts` (and any dashboard query summing `amount_inr` or counting paid as "sold"), add `.neq("payment_method", "other")`. Before saving, grep `payment_status", "paid"` in `src/lib/admin-data.ts` and `src/app/(app)/admin/(protected)/page.tsx` to find each one. Registration lists keep Other rows.

### Task 11: Cancelled card on the ticket page
- [ ] In `register/success/page.tsx`, `getGroupSummary` also reads `registrations_deleted` rows with the group's `booking_code`: `full_name, category_name, deleted_at`. If the archive has a `deleted_at` / `created_at` column use it, otherwise leave the date out.
- [ ] Treat `payment_status` `refunded` / `cancelled` attendees as cancelled.
- [ ] Rules:
  - `allPaid` is computed over the live, non-cancelled attendees only;
  - a group with zero live attendees and at least one cancelled one shows only the cancelled cards and the "Registration cancelled" heading.
- [ ] Card: grey, "Registration cancelled", name, category, "cancelled on 3 Dec 2026" when known, and "If you think this is a mistake, contact the LetsRun team."

### Task 12: Verify
- [ ] Run `npx tsc --noEmit -p .`, `npx eslint` on every changed file, and `npx next build`. Expected: clean.
- [ ] Report to the user. Commit and push only on their go-ahead.
