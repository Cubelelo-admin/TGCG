# Inventory, corporate orders and zones

Status: questions and open points answered by the user on 5 Dec 2026. Every part is live: Parts 1–3, child runners,
Part 4a (Stock for 17 Dec), Part 4b (Expo for 18 Dec) and Part 4c, Alerts and screens (0046–0051 and 0053; 0052 went
to the registration form's category switch). The user's flow update of 8 Dec added decisions 34–47 and split Part 4
(section 16). 0053 was applied to the database and checked end to end on production data on 9 Dec, with real pushes.
Replaces the corporate packing in 0025, 0040 and 0043–0044 (group boxes of 20 runners, packed one runner at a time).
The "box overflow" design from 4 Dec is withdrawn. The handover desk from 0042 and 0045 stays.

## What changes and why

Corporate runners get the same items as expo runners, but **loose and in bulk**: a company gets 1,000 bottles,
not 1,000 kits. The items come in boxes (lots) of different sizes, so a picker often hands over whole boxes as they
came. Today's flow packs each runner's BIB, T-shirt and PACK into a group box of 20 and scans each item against
the runner. That is too slow for bulk, and a runner can't be matched to a bottle anyway.

So:

- **Stock is kept in boxes.** Each stock box gets an ID and a location when it comes in (inbound), and is scanned
  when it is put away and when it is picked.
- **A company gets one order.** The order makes one task for each item. A picker packs each item into labelled
  order boxes and drops them in the company's zone.
- **The handover desk** hands a company's boxes over from its zones, as it does today (receivers, code, photo,
  handover in parts).
- **The expo also changes.** Pickers scan the T-shirt's own QR, not a size bin, and refills come from stock boxes
  instead of cartons.
- **Kits are made on the morning of 17 Dec,** from Retail stock, while the corporate orders are packed (decision 41).

## Decisions (5 Dec 2026)

| | Question | Answer |
|---|---|---|
| 1 | What does a runner get? | One BIB, one T-shirt and one PACK. A PACK is a bag, a bottle, a napkin and a set of 4 bib clips (1 set = 1). Every runner gets the same. Corporate gets them loose; the expo gets them as a kit. |
| 2 | How are BIBs picked? | In number order. The picker scans the first and last BIB and confirms how many were packed. |
| 3 | A runner list for the company? | Not needed. The company already has it, and its HR hands the items out. |
| 4 | Where do an order's boxes go? | The first box goes to the first empty zone. The order's other boxes go to the same zone. If the zone is full, the picker can open the next empty zone. Zone sizes are decided later. |
| 5 | Mixed boxes? | Yes for T-shirt sizes: a part-filled box can take another size. One item per box otherwise. |
| 6 | Printing? | A print station (a laptop with a printer) near the pickers. A picker sends a print from their phone, and the station prints it. |
| 7 | Counting? | A whole lot isn't counted. Loose items are scanned one by one, or a stock box is scanned and the quantity typed, or they are weighed. The company counts before it accepts. |
| 8 | Changes after an order? | None. A runner in an order can't move to the expo. |
| 9 | Collected? | Per company, only when its last box goes out. |
| 10 | Expo T-shirts | Expo T-shirt stock is set aside first, then the corporate orders are made. |
| 11 | Stock boxes | Each has a count, a status and a location. Counts can be corrected. |
| 12 | Cancelling an order? | Not allowed once created. |
| 13 | Roles | A new inbound role. |
| 14 | Progress view | Yes, per order and item. |
| 15 | Label controls | The picker scans the box label and the stock box ID before sticking the label on a stock box. A new empty box can be labelled straight away. The manifest is scanned together with the box label. No label may end up on the wrong box. |
| 16 | Short at handover | The desk records it, and an admin makes a top-up task. |
| 17 | Weighing | The app does the maths from a unit weight. Bib clips and napkins can both be set to weigh. |
| 18 | What carries a code? | T-shirts carry a QR and BIBs a barcode, both printed by the supplier. Bags, bottles, napkins and bib clips carry none. |
| 19 | Making kits | Part of this build. |
| 20 | Old corporate boxes | Only test data. Delete it. |
| 21 | Printer | A6 (4×6 inch) label printer, the one used for procurement and returns. |
| 22 | Kit QR | One per desk kit stack, like `BAG-A` today. One scan = one kit. |
| 23 | Expo T-shirt bins and cartons | Expo pickers scan the shirt's own QR. Refills come from stock boxes. Cartons go. |
| 24 | Locations | Racks and shelves get QR labels, scanned at put-away. |
| 25 | T-shirt QR | The same code on every shirt of one size. |
| 26 | Dates | Updated 8 Dec: stock reaches Raipur on the night of 16 Dec and the distribution venue on the morning of 17 Dec. Inbound, corporate packing and kit making run in parallel on 17 Dec, and the corporate handover is on 17 Dec. The expo runs on 18 and 19 Dec. The race is on 20 Dec. |
| 27 | Pigeonholes | Kept, for the expo only. Corporate never uses them. |
| 28 | Large T-shirt tasks | One task covering every size, as written. Mostly whole stock boxes, so it is quick, and mixed-size boxes stay. |
| 29 | Print station login | A volunteer with the new `print` role. An admin can open it too. |
| 30 | Expo T-shirt stock | Expo T-shirt boxes are marked For expo at inbound; corporate packing refuses them. Widened to every item by decision 37. |
| 31 | BIB shorts | Not at the desk. A missing BIB is sorted at the exceptions desk at the expo. |
| 32 | Closing a short | An admin can close a short without a top-up, with a reason. |
| 33 | Short from the Kit page | An admin can record a short from the Kit page too. |

## Decisions (8 Dec 2026, the user's flow update)

| | Question | Answer |
|---|---|---|
| 34 | Days | Stock reaches the venue on the morning of 17 Dec. Inbound, corporate packing and kit making run in parallel that day from the same stock. The corporate handover is on 17 Dec. The expo desks open on 18 Dec. |
| 35 | Inbound places | Inbound and kit storage are named locations, such as `Inbound 1 · Rack A` and `Kits`. Finished corporate boxes go to the zones, as before. No new zone type. |
| 36 | Packing list | Each received box comes with a packing list (items and quantities). Inbound types the boxes in, or uploads the packing list as a CSV. A mixed-size T-shirt box is split into one stock box per size: never two sizes in one box. |
| 37 | Retail stock | Any item can be Retail (for the expo), not only T-shirts. The app shows the retail need for each item and size: the expo runners' kits plus 5% spare. Inbound marks new boxes Retail until the need is met. Corporate packing never takes from a Retail box. |
| 38 | Moving stock | An admin can move an unopened box from Retail to Corporate, or back. |
| 39 | Pick order | Inbound is first in, first out. Pick suggestions are last in, first out: the newest box put away, as long as what is left to pack is at least its lot size; the rest comes from boxes already open. |
| 40 | Pack first | An admin can mark a corporate order **Pack first**. Several orders can be marked; they go in the order they were marked. |
| 41 | Making kits | A kit is a bag, a bottle, a napkin and a bib clip set. Kits are made on the morning of 17 Dec from Retail stock only, and are ready before 18 Dec. Made kits are put away as kit stock boxes at the Kits location, and their items leave stock. |
| 42 | Support desk | The exceptions desk grows into the support desk. The expo desk refuses a runner with an open desk remark: "Send to support desk". The support desk changes the kit, only if there is stock for it (the desk's floor count plus the Retail boxes of that item, less what open expo orders need), and closes the remark. The special remark flow stays as it is. |
| 43 | SUPERHERO BIBs | An admin or a super user can add or remove SUPERHERO BIBs on any order. |
| 44 | Task alerts | A picker's phone rings and vibrates on an offer until it is accepted or declined; after 60 seconds the offer moves on to the next picker. The desk and admins are alerted when a task is declined, or not done 60 seconds (configurable) after it was accepted. Corporate tasks: only the decline alert. Android and iPhone; a popup asks to install the app until it is installed. |
| 45 | TV screen | One TV for the floor shows BIB numbers only: being picked, ready, done. |
| 46 | Floor board | Redesigned with figures per desk and for the floor, who is doing what, and alerts. A mockup in the Dock design system comes first, for approval. |
| 47 | Group collection | Stays as built: one order for the ticked runners of one booking (up to 10). No adding runners from another booking, no merging into an existing order. |

## 1. Items, lot sizes and weighing

One list of items per event: `tshirt`, `bib`, `bag`, `bottle`, `napkin`, `clip` (a set of 4), and `kit` (a made-up
kit). An admin sets each one up in **Kit → Stock & desks → Items**:

| Setting | Example | Used by |
|---|---|---|
| Lot sizes (presets) | T-shirt 50, 100; bottle 20, 100 | Inbound offers these when it creates stock boxes. Any other number can still be typed. |
| Weigh | on/off | The picker can pack this item by weight. |
| Unit weight (g) | bib clip set 12.5 | weight ÷ unit weight = count |
| Tolerance (%) | 2 | How far the weighed count may be from the typed count |

- Weighing can be switched on for any item without a code. Bib clips and napkins are the expected ones.
- **T-shirt codes.** An admin scans one sample shirt of each size (**Learn size code**), and the app stores
  code → size. Every shirt of a size has the same code. A shirt code the app doesn't know is refused with "Unknown
  T-shirt code: learn it in Stock & desks".
- **BIBs** need no setup. The barcode is the BIB number.

## 2. Inbound: locations, stock boxes and BIB folders

### Locations

- An admin creates locations, for example `Rack A · Shelf 2`. Each gets a code (`LOC-0001`) and a printed QR label.
- Zones (section 6) are separate. Locations are where stock is kept; zones are where finished order boxes wait.

### Stock boxes

A stock box is a box of one item (and one size for T-shirts) as it is kept in the store.

| Field | Notes |
|---|---|
| code | `SB-000123`, on its printed label |
| item, size | size for T-shirts only |
| qty_in | how many it came with (the lot) |
| qty_left | how many are in it now |
| location | set by the put-away scan |
| status | `stock` (in the store), `whole` (became an order box as it was), `empty` |

**Inbound screen** (new role `inbound`):

1. **Create:** pick the item, the size, a lot size (preset or typed) and how many boxes. The labels print at the
   print station.
2. **Put away:** scan the box label, then the location QR. A box only counts as stock once it is put away. Until
   then pickers aren't told about it, and it can't be picked.
3. **Move:** scan the box, then the new location.
4. **Correct the count:** scan the box, type the real count and a reason. The change is logged. This is for
   inbound and admins only.

### BIB folders

- BIBs stay in folders of a number range, as `kit_bib_bin` makes them today (`BF-21001-21100`).
- The folder size becomes a setting (default 100, so today's codes don't change).
- Each folder gets a printed QR and a location, scanned at put-away like a stock box.
- A folder has no count. It holds both expo and corporate BIBs.

## 3. Corporate order

### Creating it

- Kit page, corporate company table: **Create order** for each company (admins only).
- A preview shows what the order will hold, worked out from the company's paid runners. It uses each runner's kit
  ticks, the same rule as `kit_default_items` (0038):
  - BIBs: the count and the runs, for example `21043–21057 (15) · 21102–21180 (79)`.
  - T-shirts: the count for each size.
  - Bags, bottles, napkins, bib clips: one each per runner who gets a PACK. Children (SUPERHERO) get none, as today.
- **It refuses** to create the order if any runner has no BIB number yet (they would get a BIB) or no T-shirt size
  yet (they would get a T-shirt). Because the order can't change later, these must be fixed first.
- **Confirm** saves the order with:
  - **needs:** item, size and quantity due;
  - **runners:** the list of who the order is for, used to lock them and to mark them collected;
  - **tasks:** one task for each item that has something due, with T-shirts as one task covering every size.
- A company has at most one order. An order is never cancelled or edited. Only a top-up can add to it (section 8).

### Locks once a company has an order

- Changing the channel for that company is refused: "<company> has an order: its runners can't change channel".
- A runner in the order can't be deleted, can't change BIB, T-shirt size or kit ticks, and can't swap sizes at
  the exceptions desk. Each refusal names the order.
- Someone who registers later under the same company name isn't added. They stay expo (the default), and the Kit
  page notes "2 runners of <company> registered after its order: they collect at the expo".

## 4. Tasks and pickers

- Tasks reuse the expo machinery: one offer at a time, 60 seconds to accept, decline, pause, and a supervisor can
  release a task.
- A corporate task is offered only to pickers who have that item. The expo's 90-second overflow to any picker
  doesn't apply.
- **Picker items** in Configuration → Volunteers become: BIB, T-shirt, Bag, Bottle, Napkin, Bib clips.
- A task stays with the picker who accepted it until it is done.
- Corporate packing finishes before the expo opens, so expo and corporate tasks don't compete for pickers.

## 5. Packing (picker screen)

The task screen shows:

- the company name, the order code and the item;
- due, packed and left, per size for T-shirts;
- **where to take from:** Corporate stock boxes of that item and size, each with its location;
  - whole boxes first, newest put away first, as long as a whole box isn't more than what is left (decision 39);
  - then a box already open for the rest (an unopened one if none is open);
- for BIBs, each run with its folder and location.

The picker sees no runner names or mobiles.

### A box, step by step

1. **New box.** The app creates the order box (`KB-000…`, box 1, 2, … of the order) and sends its label to the
   print station.
   - The label shows: company name (large), box code with QR, order code, item, box number.
2. **Check the label.** The picker scans the printed label. It must be this box's label, or it is refused as
   "Wrong label". This proves the right sheet came off the printer.
3. **Fill it.** There are two ways:
   - **Use a whole stock box.** Scan the stock box. The app checks:
     - it is the right item and size;
     - it is put away and still `stock`;
     - its `qty_left` isn't more than what is still due ("This box holds 100, only 80 are due: open a new box
       and take 80").

     Then the picker sticks the label on the stock box. The whole box counts, and the stock box becomes `whole`.
   - **Use an empty box.** Stick the label on the empty box. Then, for each lot of items:
     - **Scan the stock box** they are taken from (it must be the right item and size, and put away).
     - **Then count them in:**
       - **T-shirts:** scan each shirt's QR (+1 of its size, which must match the stock box's size), or type a
         quantity.
       - **Bags, bottles:** type the quantity.
       - **Weighable items:** type the quantity and the weight shown on the tared scale. The app accepts it if
         weight ÷ unit weight is within the tolerance of the quantity. Otherwise: "The weight says about 978, you
         typed 1,000: count again or weigh again".
     - **BIBs:** scan the BIB folder, then the first and last BIB. They must be the start and end of one run (or
       part of one), entirely this order's BIBs that aren't packed yet. The app shows the count, and the picker
       confirms it by typing it.
     - The stock box's `qty_left` goes down by what was taken. A box that reaches 0 becomes `empty`.
     - A box can take more than one T-shirt size.
     - **Undo last** removes the last lot added while the box is still open, and puts it back on its stock box.
4. **Close the box.** A manifest goes to the print station: company, box code, the manifest's own QR
   (`MF-000123-1`), contents (item, size, quantity), total, who packed it, and the time.
5. **Check the manifest.** The picker scans the manifest QR and then the box label. They must be the same box and
   the box's latest manifest, otherwise "Manifest is for KB-000124, not this box". Only then is the box **packed**.
   - **Reopen** (before the box is dropped) lets more be added. The old manifest stops counting, and closing again
     prints a new one (`-2`).
   - **Reprint** is offered for any label.

Nothing can be packed beyond what is due for its size and item.

## 6. Zones and drop

- An admin sets up zones in Stock & desks: a code (`Z-01`), a size tag (large, medium or small; for information
  only) and a printed QR.
- **Drop boxes** on the picker screen:
  - If the order already has a zone in use, it shows that zone. Otherwise it shows the first free zone by code,
    which then belongs to the order.
  - The picker scans the zone QR. A different zone is refused, with the right zone named.
  - Then the picker scans each packed box to drop it there. Each box becomes **dropped** (the `staged` status
    today) and records its zone.
  - **Zone full** gives the order the next free zone. The order can then hold several zones.
- A task is **done** when everything due is packed and every one of its boxes is dropped.
- The order is **ready** when every task is done. The handover desk sees it straight away (section 7).
- A zone becomes free again when none of its boxes is waiting for handover.

## 7. Handover desk

- **The list of companies:**
  - **Ready** orders come first, with their zones (`Z-03, Z-04`). A newly ready order flashes and plays a sound.
  - **In progress** orders follow, showing how many of their items are ready (for example 4 of 6).
- **One company's handover:** the same steps as 0042–0045 (receiver from the list, admin code, photo, scan the
  boxes out, handover in parts with the orange confirm).
- **New: what to count.** The box list shows each box's code, item, quantity and zone, and the total due per item
  next to the total in boxes. The rep counts against this before accepting.
- **Report short:** the item, the size (T-shirts), how many are missing, and a note. It is recorded against the
  order, and the admin is alerted on the Kit page. The handover can go on as a part, or wait.
- No runner details are shown, as today.

## 8. Shorts and top-ups

- The Kit page shows open shorts for each order. **Make top-up** adds a task for that item and quantity to the
  same order, and the order goes back to **in progress**.
- The top-up box is packed and dropped like any other. It goes out in the next part of the handover.
- Stock is taken from stock boxes as usual.

## 9. Collected

- When a handover leaves the order with no box still to go out and no task open, every runner in the order is
  marked `checked_in`. A runner already checked in keeps their earlier time. The order becomes `fulfilled`.
- An earlier part marks nobody.
- If a short is topped up after that, the runners are already collected, and nothing changes for them.
- `kit_reg_collected` counts a corporate runner as collected when their order is fulfilled.
- The exceptions desk card shows where the company is:
  - "Corporate: Pinecrest Steel · order O-0012 · packing";
  - "… ready in Z-03";
  - "… 3 of 5 boxes handed over";
  - "Handed over to Rohan Mehta · 18 Dec 18:20".

## 10. Expo changes

### T-shirt picking

- A T-shirt task no longer scans the size bin label. The picker scans **each shirt's QR**: one scan picks one
  shirt of the size that code stands for.
  - A size the order doesn't need, or doesn't need any more, is refused: "This order needs no more size M".
- The floor's size counts (`TS-<size>`) still go down on each pick, and the refill alerts still fire. The bins
  just carry no label any more.

### Refills

- The restock screen scans a **stock box**, which tells it the item and size. The restocker then types how many
  they moved to the floor, or taps **Whole box**.
  - The floor count goes up, and the stock box goes down.
  - A T-shirt box refills `TS-<size>`.
  - A kit box refills a desk. They scan the desk's kit QR (`BAG-A`), because a kit box doesn't say which desk.
  - A SUPERHERO BIB box refills a desk's `KID-` stack the same way.
- Refills take Retail boxes until every corporate order is packed; then Corporate boxes count too. The screen
  suggests the open box first, then the newest put away (last in, first out).
- A restocker can undo their own last refill within 15 minutes, while the floor still holds what was moved.
- Each refill is a `kit_refills` row. What Retail holds doesn't change: the stock only moves to the floor.
- Cartons (`CT-…`) are retired: no new ones can be made, and the refill screen no longer takes them.
- The desk handover is unchanged: pigeonhole → kit QR (`BAG-A`, once per kit) → runner's QR.

### Support desk

The exceptions desk becomes the **Support desk** (0051). It has two tabs, **Remarks** and **Search**. It also handles
lost passes, unpaid runners and kits handed over without a scan, as before. Every change is logged with who made it.

- **Desk remarks.** A runner with an open desk remark can't be put in an order at a desk. The desk shows the remark
  and **Send to support desk**. The support desk closes the remark, with an optional note, or changes the kit, which
  closes it with the change as the note. If the remark's text changes later, it opens again.
- **Change kit.** BIB, T-shirts per size (up to 5), kits (0–5) and SUPERHERO BIBs (0–5); a child gets no T-shirt.
  The editor shows how many of each are free: floor + Retail boxes put away − open orders. Corporate boxes count
  only once every corporate order is packed. A kit that needs more than is free is refused, with the numbers.
  - If the only change is the T-shirt size, the runner's T-shirt size changes.
  - Any other change is saved on the runner (`registrations.kit_items`), and the desk orders that kit instead of
    the ticks. **Back to the usual kit** clears it.
  - A runner in an open order: the order is cancelled first. A corporate runner's kit goes with the company order.
- **Remarks list.** Open, closed or all desk remarks, with each runner's kit and any open order, so that remarks can
  be dealt with before the runner arrives. Special remarks show read-only. The list shows no mobile numbers.
- **SUPERHERO BIBs on a corporate order.** The support desk (by company or order code) and the Kit page's corporate
  orders set the number on any corporate order. A rise is a new need (source `edit`) and a SUPERHERO BIB task. The
  number can't go below what is already packed. A handed-over order goes back to packing; its runners stay
  collected.
- **Volunteer app.** A super user gets a **Support desk** tab beside their role's screen, with mobiles masked.

### Making kits (17 Dec morning)

The kit prep team makes kits on the morning of 17 Dec, in parallel with corporate packing, so that they are ready
before the desks open on 18 Dec (decision 41). On the inbound screen, **Make kits**:

1. Type how many kits were made (N).
2. Take N bags, bottles, napkins and bib clip sets out of **Retail** stock, the same way packing does: scan each
   stock box used, then type the quantity or tap **Whole box** (weighing is allowed). The screen counts each item up
   to N. A Corporate box is refused.
3. Create kit stock boxes: pick a lot size. They print, and are put away at the Kits location like any stock box.
4. N is accepted only when all four items add up to N.

The kit boxes then refill the desks (above). The 0050 plan gives the rules and wording.

## 11. Labels

All labels are set up and printed from the admin side.

| Label | Printed | Where |
|---|---|---|
| Stock box (`SB-`) | When inbound creates boxes; reprint any time | Print station |
| Location (`LOC-`) | When an admin creates locations | Print station or Labels page |
| BIB folder (`BF-`) | From Stock & desks, for the folder size | Print station or Labels page |
| Zone (`Z-`) | When an admin creates zones | Print station or Labels page |
| Desk kit QR (`BAG-A`) | With the desks | Labels page |
| Pigeonholes (A1–C4) | As today | Labels page |
| Order box (`KB-`) and manifest (`MF-`) | During packing | Print station |

- **Removed from the Labels page:** the per-runner expo bag labels, the group box labels, the T-shirt size bin
  labels and carton labels.
- **Layout:** every label is laid out for the A6 (4×6 inch) printer, one label per page. The Labels page keeps
  its A4 sheets for the few labels printed in bulk (locations, folders, zones, pigeonholes).

## 12. Print station

- A laptop with the A6 printer, near the pickers, runs the **print station** page (new role `print`, or an
  admin). It is given a name such as `P1`.
- It checks for print jobs every 2 seconds, prints each one, and marks it printed.
- Chrome is started with `--kiosk-printing`, so it prints straight to the default printer with no dialog. The
  spec of the plan gives the exact shortcut.
- Pickers and inbound pick their print station once on the phone, and it is remembered.
- The phone shows each job as "Printing…" and then "Printed". A job that is still waiting after 30 seconds shows
  "Print station not answering: check the laptop".
- A job holds only a reference (a box, manifest, stock box, location or zone). The station draws the label from
  that. Labels carry no runner details.

## 13. Removing the old corporate flow

- **Removed from the app:** Generate boxes, group boxes on Pick & pack, the per-box runner manifest, and group box
  labels.
- **The database functions** (`kit_generate_boxes`, the group-box part of `kit_scan`, `kit_box_bib_runs`) stay in
  the database unused. The 0040–0045 tests check them by name, and dropping them would stop those tests running,
  as happened with the 0041 test.
- **Test data is deleted:** every `group_box` row, its `kit_items`, and the `kit_handovers` and handover codes of
  group boxes. The migration first reports the counts it deletes. Receivers (`kit_group_receivers`) are kept:
  they are the approved list for the real handover.
- **Runners already marked checked in** by a test handover aren't changed. The migration reports how many
  corporate runners are checked in, so you can check them by hand.

## 14. Roles and privacy

- New roles:
  - `inbound`: inbound screen, make kits, count corrections;
  - `print`: print station only;
  - `tv` (0053): the TV screen only, BIB numbers and no names.
- Every role now in use stays.
- **Pickers** see company names, quantities, BIB numbers and stock locations. **The handover desk** sees box
  codes, items, quantities and zones. Neither sees runner names or mobiles.
- Every new table has RLS on and no policies (service role only), like every kit table.

## 15. Data (summary)

| New table | Holds |
|---|---|
| `kit_inv_items` | Item settings for each event: lot sizes, weigh, unit weight, tolerance |
| `kit_tshirt_codes` | Shirt QR code → size, for each event |
| `kit_locations` | Store locations, with a code and a name |
| `kit_stock_boxes` | Stock boxes, as in section 2 |
| `kit_bib_folders` | BIB folder code → location |
| `kit_zones` | Zones: code, size tag, the order holding it |
| `kit_order_needs` | Order × item × size → quantity due (top-ups add rows) |
| `kit_order_runners` | Order × runner |
| `kit_box_lines` | Order box × stock box × item × size → quantity, with how it was counted (whole, scan, typed, weighed) and the grams |
| `kit_manifests` | Box × manifest number, with whether it is current |
| `kit_print_jobs` | Station, kind, reference, status, who sent it, when |
| `kit_order_shorts` | Order × item × size → quantity missing, note, who recorded it, the top-up task |
| `kit_kit_builds` | Made kits (0050): code `MK-…`, N, who, open / done / cancelled, the box being counted from |
| `kit_kit_build_lines` | Kit build × Retail stock box × item → quantity, with how it was counted and the grams (like `kit_box_lines`) |
| `kit_refills` | Refills (0051): stock box → floor code (`TS-M`, `BAG-A`, `KID-A`), quantity, who and when, and who undid it and when |
| `kit_push_subs` | Web push subscriptions (0053): endpoint and keys, the email, the app (`v` / `admin`), the device, last success and failures |
| `kit_alerts` | Alerts (0053): declined and over-60 s, with the task, order and picker, when it rang, Seen by whom, and how it ended |
| `kit_push_state` | The push sweep's throttle (0053): when each event was last swept |

| Changed | How |
|---|---|
| `kit_orders` | adds `kind` (`expo` / `corporate`) and `kit_group`. Corporate orders use station `CORP`, which no desk lists. |
| `kit_tasks.kind` | adds `bag`, `bottle`, `napkin`, `clip` |
| `admin_allowlist` | roles `inbound` and `print`; `picker_items` takes the new items |
| `kit_boxes` | adds `order_id`, `task_id` and `zone_id` for corporate order boxes |
| `kit_stock` | gains `kit` stock boxes as a refill source; `kind` stays `tshirt` / `bag` |
| `kit_stock_settings` | adds the BIB folder size; 0050 adds `retail_spare_pct` (default 5) |
| `kit_stock_boxes` (0050) | `for_expo` now means Retail on any item (a kit box is always Retail); adds `supplier_ref` and `build_id` (the kit build a kit box came from) |
| `kit_orders` (0050) | adds `pack_first_at`: marked orders are offered first, in the order marked |
| `registrations` (0051) | adds `kit_items` (the kit saved by the support desk; null = the usual kit from the ticks) and `desk_remark_done_by`, `desk_remark_done_at`, `desk_remark_done_note` (a closed desk remark; a changed remark clears them) |
| `kit_order_needs` (0051) | `source` adds `edit`: a SUPERHERO BIB change on a corporate order |
| `admin_allowlist` (0053) | role `tv` |
| `kit_stock_settings` (0053) | adds `alert_after_s` (default 60, 20–600) |
| `kit_tasks` (0053) | adds `offer_rung_at`, `offer_rung_to`, `offer_rung_until` (the last ring of the current offer) |
| `kit_cartons` | kept for history; no new rows |

Every expo screen, list and count that reads `kit_orders` (desk, floor board, counter, status counts) is limited
to expo orders. The plan lists each one.

## 16. Building it in parts

Each part works on its own and ships separately. The race is on 20 Dec.

| Part | Migration | Delivers |
|---|---|---|
| 1. Inventory | 0046 | Items and lot sizes, T-shirt codes, locations, stock boxes, BIB folder size and locations, zones, roles `inbound` and `print`, print station, inbound screen (create, put away, move, correct), new Labels page |
| 2. Corporate packing | 0047 | Create order with locks, tasks and dispatch, picker packing with every label check, manifests, drop into zones, order ready, progress view; old corporate flow removed and test data deleted |
| 3. Corporate handover | 0048 | Handover from zones with item totals, report short, top-ups, collected at the last box, exceptions desk card |
| Child runners | 0049 | A child gets a SUPERHERO BIB only: corporate SUPERHERO task packed like bottles, a counted `KID-` stack per expo desk scanned once per child, the child category in Other registrations. Its own spec: [child-runner-kit-design.md](child-runner-kit-design.md) |
| 4a. Stock for 17 Dec | 0050 | Retail for every item, with the retail need per item and size; inbound marks boxes Retail until the need is met; an admin moves an unopened box between Retail and Corporate; last in, first out pick suggestions; Pack first; Make kits from Retail into the Kits location; packing list CSV upload. Plan: [stock-for-17-dec-plan.md](stock-for-17-dec-plan.md) |
| 4b. Expo for 18 Dec | 0051 | T-shirt QR picking, refills from stock boxes (kit boxes and `KID-` stacks too), cartons retired, the support desk (the exceptions desk extended), SUPERHERO BIBs on any order. Plan: [expo-for-18-dec-plan.md](expo-for-18-dec-plan.md) |
| 4c. Alerts and screens | 0053 | Push notifications with ringing and vibration, the install popup, decline and 60-second alerts, the TV screen (BIB numbers only), the floor board (mockup first). Plan: [kit-alerts-and-screens-plan.md](kit-alerts-and-screens-plan.md) |

Child runners (0049) were added on 7 Dec, between Parts 3 and 4, so Part 4 moved from 0049 to 0050. On 8 Dec the
user's flow update (decisions 34–47) split Part 4 into 0050, 0051 and 0052, in the order the days need them. Later
on 8 Dec the user asked for a switch to make a race category not available on the public registration form; that
took 0052, so Alerts and screens became 0053.

Stock reaches the venue on the morning of 17 Dec, and inbound, corporate packing, kit making and the corporate
handover all happen that day. So 0050 goes live first, with time to rehearse. The desks open on 18 Dec, so 0051
follows. Alerts and screens help on both days but nothing waits on them, so 0053 is last.

| Part | Target live | Why |
|---|---|---|
| 1. Inventory | 8 Dec (live 5 Dec) | Locations, zones and folder labels can be printed and stuck before stock arrives |
| 2. Corporate packing | 11 Dec (live 5 Dec) | |
| 3. Corporate handover | 13 Dec (live 7 Dec) | |
| Child runners | live 8 Dec | |
| 4a. Stock for 17 Dec | 11 Dec (live 8 Dec) | Inbound, Retail, kit making and packing order are all used on 17 Dec |
| 4b. Expo for 18 Dec | 13 Dec (live 8 Dec) | The desks, refills and the support desk open on 18 Dec |
| 4c. Alerts and screens | 15 Dec (live 9 Dec) | |
| Rehearsal | 15–16 Dec | The whole flow end to end with test stock: inbound with a packing list, Retail marking, Pack first, packing, handover, make kits, expo pick, refill and the support desk, then alerts and the TV |

Before 16 Dec, an admin sets up items, lot sizes, locations (Inbound and Kits among them), zones and BIB folder
labels. T-shirt codes are learned from the first shirt of each size on 17 Dec, unless sample shirts arrive earlier.

## 17. Testing

- One migration test per part in `supabase/tests/`, in the usual pattern: build test data, check, then raise
  `TEST REPORT: n failed` so everything rolls back.
- A dry run on PGlite (`run2.mjs`) before the user applies each migration by hand.
- Browser checks for each part, with the print station printing to PDF.

## Open points

None. The four open points are answered in decisions 26–29.
