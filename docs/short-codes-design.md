# Short codes, BIB boxes, SUPERHERO files and the Kits role: design

Status: DRAFT for the user's approval, 14 Dec 2026. The codes come from the user's sheet (14 Dec) and their answers in chat. Boxes are first made on **16 Dec evening**; the expo is 18 Dec.

## 1. Why

Volunteers find boxes by eye, then scan them. "SB-000178" or "BF-42001-42100" is hard to spot on a table of boxes; "T-XS-3" or "FA-1" is not. Every label that gets scanned gets a short code, printed huge, with what it holds in small type.

## 2. The codes

| What | Code | Notes |
|---|---|---|
| Desks | DA, DB, DC | Desk names. Colour in the app: A red, B blue, C green |
| Desk kit stack | A-0, B-0, C-0 | Was BAG-A |
| Pigeonholes | A-1, A-2… B-1… C-1… | Was A1 |
| Zones (corporate boxes wait here) | ZA-1, ZB-1, ZC-1… | A, B, C are rows. Was Z-01 |
| Locations | TSHIRT, BOTTLE, BIB, CLIP, NAPKIN, BAG, KIT | The code is the name. Admins add or rename more. Was LOC-0001 |
| T-shirt floor boxes (expo) | T-XS, T-S, T-M, T-L, T-XL, T-XXL, T-XXXL | Was TS-XS |
| T-shirt stock boxes | T-XS-1, T-S-1… T-XXXL-n | Numbered per size |
| Bag / bottle / napkin / bib-clip / kit stock boxes | BG-1, WB-1, NK-1, BC-1, KIT-1 | Numbered per item |
| BIB boxes (new) | BIB-1, BIB-2… | Hold BIB files of any race |
| BIB files | FA-n 42K · FB-n 21K · FC-n 10K · FD-n 6K · FE-n Others · FF-n SUPERHERO | n in BIB order: FA-1 = the first 100 of 42K |
| Corporate order boxes | CB-1, CB-2… | Was KB-000901 |
| Corporate manifests | MF-1, MF-2… | Was MF-000901-1 |
| Corporate packing-bag box | PACK | Unchanged |

Every series is numbered **per event**, from 1, in the order things are made. Labels for things that are worked out rather than made (files, pigeonholes, desk stacks, floor boxes) get the same code every time.

**One rule I'm adding:** the BIB numbers that aren't in any race series (no prefix, not a number) today go to BF-MISC. They become **FM-1** ("Misc"). Production has none today; it is a safety net.

## 3. The big decision: one code per thing

**Recommended: the short code becomes the thing's only code.** The QR on the label holds the same short code that is printed on it. Typing "T-XS-3" or scanning its QR does the same thing, and every screen shows the code that is on the label.

This replaces my earlier suggestion ("QR keeps the system code"). That suggestion meant keeping two codes for every box and translating between them on every screen; with the codes in your sheet being unique, it is extra work and an extra place for mistakes.

It is safe because production holds no real boxes yet (the test data is cleaned up first, section 9). The few set-up rows that exist (desks, pigeonholes, locations, zones, floor stock) are converted by the migration.

## 4. Labels

- The **short code is the big line**: T-XS-3, FA-12, BIB-2, A-0, A-3, ZA-1, CB-4, TSHIRT.
- **What it holds is the small line**: "T-shirt XS · 50 pcs · RETAIL", "BIB 42001–42100 · 42K", "BIB box", "Desk A · kit stack", "Pigeonhole · Desk A", "Zone · row A", "Acme Labs · BOX 4 · Order O-0612".
- The CORPORATE / RETAIL band, the QR bottom left and the manifest table stay as in the readable-labels design.
- A **BIB box** label is new: BIB-2 big, "BIB box" small. The admin prints a run of them (Labels → BIB boxes, "how many").
- Labels gone: desk SUPERHERO stacks (KID-A).
- Labels print in black only, so the desk colours show in the app, not on paper.

## 5. BIB boxes and files

- **Files go into BIB boxes, boxes go to a location.** Inbound → Put away takes either pair:
  - a file, then a BIB box (FA-12 → BIB-2);
  - a BIB box, then a location (BIB-2 → BIB).
- A box holds files of any race, as many as fit.
- **The picker sees the full path**: "BIB → BIB-2 → FA-12 → 42153". The scans stay as today: the file, then each BIB. Corporate pickers see the same path for each run of BIBs.
- Inventory → Storage → BIB folders becomes **BIB files**, with a column for the box and its location, and a new **BIB boxes** list (code, location, files in it).
- The folder size (100 per file) and the spare Other files (0062, now FE-) work as today.

## 6. SUPERHERO BIBs move into files

- SUPERHERO BIBs are filed in **FF files** like the others (FF-1 holds the first 100 children). They are all the same BIB, so a file holds a count, not a range.
- **The picker picks them**: the task lists "FF-1 · 2 SUPERHERO BIBs"; the picker scans FF-1, then the SUPERHERO BIB once per child.
- **The desk no longer handles them**: no kids stack (KID-A) on the desk, no SUPERHERO step at handover, no SUPERHERO restock.
- **Desk handover** becomes: pigeonhole (A-3) → kit bag from the desk stack (A-0), once per kit → runner's QR.
- Removed with it: the KID- stacks and their caps, the floor board's SUPERHERO column, the SUPERHERO restock alert and its label kind. The learned SUPERHERO BIB code stays (the picker scans it).
- Corporate orders with children: the corporate picker takes their SUPERHERO BIBs from the FF file too.

## 7. The Kits role

- A new volunteer role, **Kits**, for the people who make kits.
- **Make kits leaves Inbound**: the Inbound screen keeps Create and Put away; the Kits screen has Make kits, with the same steps and the same "Print labels" button and printer pop-up as Inbound. Kits gets the notification bell.
- The admin Inventory page keeps Make kits for admins and staff with Edit.
- Its practice run is the kit-build part that is in the Inbound practice today; the Inbound practice drops that part.
- On the Volunteers page Kits is a role like the others (choose it for a person, see it on the floor board).

## 8. Desk colours

Desk A is **red**, B **blue**, C **green** (D orange and E purple if more desks are added). The colour shows:
- on the desk's own screen header;
- on the picker's "Put it in A-3" step and the Now card;
- on the floor board's desk rows.

## 9. Before the codes go live: cleanup

A SQL file for the user to run by hand, before 0063, deletes the manual-test distribution data (stock boxes such as SB-000178, their put-aways, print jobs and kit builds). It does not touch registrations, desks or settings. Never the old cleanup_test_data.sql.

## 10. Deploy in three parts

The work is split so the inbound part is ready first:

1. **0063 codes + BIB boxes** (by 16 Dec morning): all codes in section 2, labels, put-away into BIB boxes, the picker's path. Needs the cleanup first.
2. **0064 Kits role** (by 16 Dec evening): the role, its screen, practice.
3. **0065 SUPERHERO in files** (by 17 Dec): FF files, the picker step, the desk handover without SUPERHERO, KID- stacks removed.

Each migration gets its test first, run to 0 failed on PGlite, then on production by the user after they apply it. Each part gets tsc, eslint, `next build --webpack` and a read-only browser check before the commit question. Migrations 0001–0062 and their tests are not edited; old tests that assert old codes (BF-, SB-, LOC-, TS-, KID-) fail by design after 0063.

## 11. Not changed

- Registration codes, BIBs, runner passes, order codes (O-0012), kit build numbers (MK-0007, never scanned).
- The 4 × 6 label size and printer setup; the A4 sheets keep their layout with the new codes.
- How pickers, desks, restock and handover work, apart from sections 5, 6 and 8.
