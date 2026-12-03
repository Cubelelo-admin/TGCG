# Corporate handover: checking who collects the boxes

Status: questions answered by the user on 3 Dec 2026 (Q1: A, pick from list; Q2: A, refuse; Q3: A, photo required;
Q4: A, admin code by phone). Built in migration 0042.
Gap 2 of the corporate walkthrough (https://claude.ai/artifact/EJ5HU3WRRJhhVTtDm1NsVr). The next migration is 0042.

## What is missing today

- **Nobody is checked.** At handover the volunteer types any name and any 10-digit mobile. `kit_handover` (0041)
  stores them in `kit_handovers` and checks them against nothing.
- **No list of who may collect.** `poc_name` is only a text label on registrations. No POC phone is stored
  anywhere, so there is nothing to check a receiver against.
- **No photo.** `kit_orders.photo_path` exists for expo orders, but no app screen fills it, and no handover photo
  is taken.

So on day 0 anyone who knows a company's name could walk off with its boxes, and if the company later says
"we never got box 3", we have a typed name and nothing else.

## 1. Authorised receivers, set by an admin beforehand

### Data

New table `kit_group_receivers`:

| Column | Notes |
|---|---|
| `id` | uuid |
| `event_id` | the event, so Raipur and Raigarh lists stay apart |
| `kit_group` | the corporate group, the same text as `kit_boxes.kit_group` (the POC name) |
| `name` | 2 to 120 characters |
| `mobile` | 10 digits, Indian (+91), the same rule as registration |
| `added_by`, `created_at` | who added it, when |

- Unique on (`event_id`, `kit_group`, `mobile`).
- **At most 3 per group** (a main rep plus two stand-ins). The 4th is refused.
- RLS on, no policies: service role only, like every PII table.

### Where

- **Kit page, corporate POC table:** each corporate row gets a "Receivers" button next to "Manifest". It opens a
  dialog listing the receivers with Add (name, mobile) and Remove.
- **Warning pill:** a corporate row with boxes but no receivers shows "No receiver" in orange, so the admin sees
  before day 0 which companies are not set up.
- **Admin only.** The handover volunteer can't add or remove receivers.
- **Changing the list on day 0:** if the company sends someone new, an admin adds them from their phone on the Kit
  page. The volunteer's screen picks them up on the next refresh.

### Functions

- `kit_receiver_add(p_event_id, p_group, p_name, p_mobile, p_admin)`: refuses a 4th receiver, a duplicate mobile
  and a bad mobile. Logs `receiver_add` in `kit_log`.
- `kit_receiver_remove(p_id, p_admin)`: deletes the row and logs `receiver_remove`. A handover already made keeps
  its own copy of the name and mobile.

## 2. At handover: pick the receiver, then a WhatsApp code

### Screen (HandoverStation, the Day-0 handover tab)

The order of the screen becomes:

1. Pick the group (as today).
2. Scan every box out (as today).
3. **Receiver:** the typed Name and Mobile fields are replaced by a list of the group's receivers, each shown as
   "Rohan Mehta · ••••••3210". The volunteer taps the person standing in front of them.
4. **Send code on WhatsApp:** the code goes to that receiver's mobile. The volunteer asks them to read it out and
   types it in. "Resend" unlocks after 30 seconds.
5. **Photo** (section 3).
6. **Sign off handover.** The 0041 unboxed confirm still appears here if needed.

- **The volunteer never sees a full mobile.** The `groups` action returns each receiver's id, name and last 4
  digits only. The send action takes the receiver id, and the server looks the number up.
- A group with no receivers shows: "No authorised receiver for Pinecrest Steel: ask an admin to add one on the Kit
  page." Sign off stays disabled (Q2).

### Code rules (reused from registration OTP)

- `generateOtpCode`, `hashOtpCode`, `OTP_TTL_MINUTES` (10), `OTP_RESEND_COOLDOWN_SECONDS` (30) and
  `OTP_MAX_ATTEMPTS` (5) from `src/lib/otp.ts`, and `sendWhatsAppTemplate` from `src/lib/aisensy.ts`.
- Only the SHA-256 hash is stored, never the code.
- **A verified code is good for 15 minutes and for one handover.** The handover marks it used.

### Its own table, not `phone_otp_verifications`

The registration table is keyed only by phone: both `/api/otp/send` (cooldown) and `/api/register` (the checkout
gate) read "the latest row for this phone". If handover codes went into it:

- a rep who is also registering would have their registration code replaced by the handover code;
- a verified handover code would let that phone pass the registration gate for 60 minutes.

So handover codes get their own table, `kit_handover_codes`:

| Column | Notes |
|---|---|
| `id` | uuid |
| `event_id`, `kit_group` | the group the code is for |
| `kind` | `otp` or `override` (section 4) |
| `receiver_id` | the receiver it was sent to (`otp` only) |
| `mobile` | copy of the number it was sent to (`otp` only) |
| `code_hash`, `expires_at`, `attempt_count`, `verified_at` | as in `phone_otp_verifications` |
| `reason`, `created_by` | `override` only |
| `handover_id` | set when a handover uses it; a used code can't be used again |
| `created_at` | |

### WhatsApp template: please check

The handover reuses `AISENSY_OTP_CAMPAIGN` (`tgcg_otp_verification_new`, template `app_verification_otp`). It was
set up for registration. Its body is WhatsApp's fixed Authentication text: "123456 is your verification code."
with a Copy Code button.

- **It doesn't say what the code is for** (no TGCG, no company, no box count). In person that is fine: the
  volunteer says "you'll get a code on WhatsApp now".
- **A clearer message isn't really possible:** WhatsApp expects one-time codes in Authentication templates, whose
  wording is fixed, and may reject or re-categorise a Utility template that carries a code.
- **Recommendation:** reuse it as is. The route reads `AISENSY_HANDOVER_OTP_CAMPAIGN` first and falls back to
  `AISENSY_OTP_CAMPAIGN`, so a separate campaign can be switched in later without code changes.

### API (`/api/admin/kit`)

| Action | Who | Does |
|---|---|---|
| `groups` | admin, handover | as today, plus each group's receivers (id, name, last 4 digits) |
| `handover-send-code` | admin, handover | `{eventId, group, receiverId}`: checks the receiver is of the group, the 30 s cooldown per receiver, then sends. Returns `codeId` |
| `handover-verify-code` | admin, handover | `{codeId, code}`: compares the hash, counts attempts, sets `verified_at` |
| `handover` | admin, handover | `{eventId, group, receiverId, codeId, photoPath, boxCodes, confirmUnboxed}` |
| `receivers`, `receiver-add`, `receiver-remove` | admin | the Kit page dialog |
| `override-code` | admin | section 4 |

`HANDOVER_ACTIONS` gains `handover-send-code` and `handover-verify-code`.

### `kit_handover`, corporate version (0042)

New signature, replacing the 0041 one (dropped, so there is still one corporate overload):

```
kit_handover(p_event_id uuid, p_group text, p_receiver_id uuid, p_code_id uuid, p_photo_path text,
             p_codes text[], p_admin text, p_confirm_unboxed boolean default false)
```

- **Name and mobile are no longer parameters:** they are copied from the receiver row.
- **Checks, in this order:**
  1. The box checks from 0041 (no boxes, not staged, scanned set doesn't match).
  2. The receiver exists and belongs to this event and group.
  3. The code row: same event and group; for `otp`, sent to this receiver; verified; verified less than 15 minutes
     ago; not used. It is locked `for update` so two taps can't both use it.
  4. The photo (section 3).
  5. The 0041 unboxed confirm.
- **On success:** the handover row also stores `receiver_id`, `verified_by` (`otp` or `override`), `code_id` and
  `photo_path`; the code row gets `handover_id`.
- **Log:** the `kit_log` detail adds how it was checked, for example
  `Pinecrest Steel → Rohan Mehta (9876543210) · 3 boxes, 48 runners · OTP · photo`, or
  `… · admin override (Priya: rep's phone dead)`.

## 3. Photo of the receiver with the boxes

- **When:** after the code is verified, before Sign off. "Take photo" opens the back camera
  (`<input type="file" accept="image/*" capture="environment">`). The volunteer sees the photo and can retake it.
- **Shrunk on the phone:** the resize from `src/lib/govt-id-upload.ts` moves to a shared helper
  (`src/lib/image-shrink.ts`); the ID upload keeps its 1600 px. Handover photos are 1280 px JPEG at quality 0.8,
  about 200–400 KB. A photo that can't be decoded (HEIC) is refused: "Take the photo again with the camera".
- **Uploaded on its own:** `POST /api/admin/kit/handover-photo` (multipart, admin and handover roles), before Sign
  off, so the handover call stays small JSON. JPEG only, 2 MB cap after shrinking. It returns the storage path.
- **Storage:** new private bucket `kit-handovers` (created in 0042 like `govt-ids` in 0003: no policies, service
  role only). Path `<event_id>/<random uuid>.jpg`.
- **Stored on `kit_handovers.photo_path`.** `kit_handover` refuses a path not under `<event_id>/` or already used
  by another handover.
- **Who sees it:** admins only, through a signed URL valid 10 minutes:
  - the exceptions desk handover pill gets a "Photo" link;
  - the Kit page corporate row, once handed over, gets one too.
  - The volunteer sees only their own preview before Sign off.
- **An abandoned photo** (upload done, handover never signed off) stays in the bucket unlinked. It is small;
  cleaning it up is not included.
- **Required** (Q3). The override does not skip it.

## 4. When the code can't arrive: admin override

The code may not arrive because the number isn't on WhatsApp, AiSensy is down, the env var is missing, or the
rep's phone is dead.

- **First try another receiver:** if the group has a second authorised receiver present, send the code to them.
- **Otherwise an admin issues an override code** (Q4):
  - On the Kit page corporate row: "Override code". The admin types a reason (required, 3 to 200 characters) and
    gets a 6-digit code on screen, shown once.
  - The admin reads it to the volunteer by phone. On the handover screen, "Use an admin code instead" switches the
    code box; the volunteer types it, and it is verified like an OTP.
  - The code is for one group, valid 15 minutes, used once, 5 attempts. Only its hash is stored.
  - **It skips only the WhatsApp step.** The receiver must still be picked from the group's list, and the photo
    rule still applies. A new person is added to the list first (section 1).
- **Logged:** the code row keeps the admin's email and reason; `kit_handovers.verified_by = 'override'`; the
  `kit_log` line shows the reason; the exceptions desk pill says "Admin override".

## 5. Data changes (migration 0042)

- New table `kit_group_receivers` (section 1).
- New table `kit_handover_codes` (section 2).
- `kit_handovers` gains `receiver_id uuid` (references `kit_group_receivers`, on delete set null),
  `verified_by text` (check `otp` or `override`, null for handovers before 0042), `code_id uuid`,
  `photo_path text`. `receiver_name` and `receiver_mobile` stay, as the copy made at handover.
- New private bucket `kit-handovers`.
- Functions: `kit_receiver_add`, `kit_receiver_remove`, `kit_handover` (new signature, old one dropped).
  The code send/verify logic stays in the Node route, like registration OTP; the SQL checks only that a verified,
  fresh, unused row exists.
- RLS on, no policies, on both new tables; every function revoked from public, anon and authenticated and granted
  to service_role.
- **No backfill.** Handovers before 0042 keep `verified_by` null and show as "Not checked".

## 6. Decisions (3 Dec 2026)

### Q1. How does the volunteer say who the receiver is?

- **A. Pick from the list** (name and last 4 digits). Fast, no typing, and the volunteer never sees a full
  number. The WhatsApp code proves the person holds that phone.
- **B. Type the mobile; it must match the list.** One more check (the rep has to know their own number), but
  slower, typo-prone, and it tells the volunteer whether a number is on the list.

**Decided: A.**

### Q2. A group with no authorised receiver on day 0

- **A. Refuse until an admin adds one.** One minute on the Kit page from a phone.
- **B. Allow a typed receiver with an OTP to the typed number,** logged as "not on list". This only proves the
  number is real, not that the company authorised them.

**Decided: A.** The "No receiver" pill on the Kit page makes the gap visible beforehand.

### Q3. Photo of the receiver with the boxes

- **A. Required.** Every handover has evidence. The cost is about 20 seconds per company, and an upload needs
  signal (as the WhatsApp code does anyway).
- **B. Optional.** Faster, but likely skipped when the queue is long, which is when disputes happen.
- **C. No photo.**

**Decided: A.**

### Q4. The override when no code can arrive

- **A. Admin override code read out by phone** (section 4). Works when the admin isn't at the station; the
  volunteer doesn't redo the scans.
- **B. Only an admin signed in at the station can skip the code.** Simpler to build, but the admin has to come to
  the station and scan every box again on their own phone.
- **C. No override:** the company waits until a code can be sent.

**Decided: A.**

### Also confirm

- At most 3 receivers per group.
- Reusing the registration WhatsApp template (section 2), with its generic wording.

## 7. Refusals and messages

- **Receivers (Kit page):**
  - "Pinecrest Steel already has 3 receivers: remove one first"
  - "9876543210 is already a receiver of Pinecrest Steel"
  - "Enter a 10-digit mobile number"
- **Send code:**
  - "No authorised receiver for Pinecrest Steel: ask an admin to add one on the Kit page"
  - "Wait 30 seconds before sending another code"
  - "Could not send the code on WhatsApp. Try another receiver, or ask an admin for a code."
  - Success: "Code sent on WhatsApp to Rohan Mehta (••••••3210)"
- **Verify code:**
  - "That code doesn't match: 3 tries left"
  - "This code has expired: send a new one"
  - "Too many wrong tries: send a new code"
  - Success: "Verified" (green), and the photo step opens.
- **Handover (from `kit_handover`):**
  - The 0041 refusals stay.
  - "Pick an authorised receiver of Pinecrest Steel"
  - "Verify the WhatsApp code first"
  - "The code was verified more than 15 minutes ago: send a new one"
  - "This code was already used for a handover"
  - "Take a photo of the receiver with the boxes"
  - "The photo upload wasn't recognised: take it again"
  - Success: "Handed over: 3 boxes, 48 runners (Pinecrest Steel to Rohan Mehta)"
- **Override code (Kit page):**
  - "Enter a reason (at least 3 characters)"
  - Success: "Read this code to the volunteer: 482913. It works once, for Pinecrest Steel, for 15 minutes."
- **Exceptions desk pill:** "Handed over to Rohan Mehta · OTP · 4 Dec 18:20 · Box 2 (KB-000202) · Photo", or
  "· Admin override ·", or "· Not checked ·" for handovers before 0042.

## 8. Testing and rollout

### `supabase/tests/0042_corporate_receiver_check_test.sql`

Built like 0041: it rolls itself back and ends with `TEST REPORT: n failed`. It makes its own test group with
boxes, stages them, adds receivers, and inserts code rows directly (the hash check lives in Node).

It checks:

- **Receivers:** a 4th is refused; a duplicate mobile is refused; a bad mobile is refused; the same mobile in
  another group is allowed; add and remove are logged.
- **Handover refused:**
  - a receiver of another group;
  - no code row; an unverified code; a code of another group; an OTP sent to a different receiver;
  - a code verified 16 minutes ago; a code already used;
  - no photo; a photo path under another event; a photo path already used.
- **Handover accepted with an OTP:** the row has `receiver_id`, the copied name and mobile, `verified_by 'otp'`,
  `code_id` and `photo_path`; the code row has `handover_id`; runners are checked in as in 0041; the log line
  says "OTP".
- **Handover accepted with an override:** `verified_by 'override'`, and the log line carries the reason.
- **Unboxed confirm:** refused with `result 'unboxed'`, then accepted with the confirm using the same verified
  code (the refusal doesn't use it up).
- **Removing a receiver after handover** keeps the handover's name and mobile, and sets `receiver_id` null.
- **Grants:** both new tables have RLS on and no policies; the functions are service-role only.

The 0041 test calls the old 7-argument `kit_handover`, so after 0042 it can only be re-run on PGlite against
migrations up to 0041.

### By hand (production, with the user's yes per step)

- Add the user as a receiver of a test group, send a real code to their WhatsApp, verify, take a photo, sign off.
- A wrong code, then a resend after 30 s.
- An override code from the Kit page.
- On the volunteer login (`/v`): no full mobile and no runner details appear anywhere on the screen or in the
  network responses.

### Order of work

1. Write 0042 and its test, then run them on PGlite (0037–0040 tests still 0 failed).
2. The user applies 0042 and runs the test in the TGCG Supabase SQL editor.
3. Change the API route, the photo route, the handover screen, the Kit page dialog and override button, and the
   exceptions desk pill. Run tsc, eslint and next build.
4. Commit and push with the user's go-ahead. **0042 must be applied before the push:** the new screen calls the
   new `kit_handover`, and the old one is dropped.
5. Admins add receivers for every corporate group before day 0 (the "No receiver" pill shows who is left).
6. The production check above.

## Not included

- Gap 4: counting down T-shirt boxes while packing, and the PACK label.
- Gap 5: handing a company over in parts.
- Gap 6: WhatsApp to the rep or the runners, and a list of past handovers.
- Importing receivers from a sheet: they are typed in on the Kit page.
- Deleting handover photos after the event, and cleaning up abandoned uploads.
- Checking the receiver's ID card.
