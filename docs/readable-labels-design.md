# Readable labels: design

Status: agreed design, 13 Dec 2026. The user chose "Big name, smaller QR" and approved the mockup (https://claude.ai/artifact/VBELoWo55bxmcYYz1dJw4R) on 13 Dec. Not built yet. Plan: `docs/readable-labels-plan.md` (next).

## 1. Why

At the 13 Dec rehearsal the printed labels were hard to read. The printer is 4 × 6 inch, the same size the app draws, so nothing is shrunk. The layout is the problem:
- The QR takes 3.2 of the 6 inches.
- The words you look for on a shelf are 26 pt at most. On a zone label the big word is "Zone" and the zone itself (Z-01) is the small code line.

The new labels make the thing a volunteer looks for the biggest thing on the label.

## 2. The labels

Every A6 label, one layout:

- **Top:** a band or a small heading, then the name, very large.
- **Bottom left:** the QR at 1.9 in (was 3.2). It still scans easily from a phone at 20–30 cm.
- **Beside the QR:** the code in Arial bold, then up to two small lines.
- **Fonts and colours:** black on white, Arial throughout. Codes are no longer Courier.

| Label | Band or heading | Name, very large | Under it | Beside the QR |
|---|---|---|---|---|
| Stock box, T-shirt | CORPORATE (solid black) or RETAIL (black outline) | T-SHIRT, then the size (M) | 10 pcs | SB-000142 · Stock box · Supplier box 17 |
| Stock box, other item | as above | BOTTLE, then the count (30) | pcs | SB-000155 · Stock box |
| Kit box | RETAIL (always) | KITS, then the count (50) | ready-made kits | SB-000160 · Kit box · MK-0004 |
| Location | LOCATION | the location's name (A1) | | LOC-0019 |
| Zone | ZONE | the zone code (Z-01) | the size (Medium) | Z-01's QR · Corporate boxes wait here |
| BIB folder | BIB FOLDER | 30001 / to / 30100 | the category (Other) | BF-30001-30100 |
| BIB folder, misc | BIB FOLDER | MISC | BIBs outside the numbered folders | BF-MISC |
| Corporate order box | the company (solid black band) | BOX 5 | the item (T-shirt), then Order O-0072 | KB-001373 |
| Desk kit stack | DESK KIT STACK | BAG-A | Desk A | Scan once per kit at handover |
| Desk SUPERHERO stack | DESK SUPERHERO STACK | KID-A | Desk A | Scan with a SUPERHERO box at restock |
| Pigeonhole | PIGEONHOLE | A1-S | Desk A | Any order |

**Manifest:** the company, **BOX 5** and "O-0072 · Manifest" at the top left, with a 1.3 in QR at the top right.
- The table moves from 12 pt to about 16 pt.
- Up to 7 rows show. With more, 6 rows show, then "+ N more lines".
- Under the table: the total, "Packed by … · time", and the manifest code.

**Long text shrinks to fit and is never cut:**
- names and bands: up to 2 lines;
- a location's name: never shrunk to fit one line; a name too long for one line at full size goes on 2 lines (at a hyphen or space near the middle, else mid-word: BOT / TLE), both at the size the longer half needs (15 Dec);
- the item word, the code and every one-line name: 1 line.

## 3. How it fits

- **The size rule:** a pure function picks each line's font size from its length, the box width and the lines allowed. Nothing is measured on screen, so the print station, the Labels page and the phone practice draw the same label.
  - It assumes a conservative 0.7 em per Arial Bold letter.
  - Text wraps between words; a word too long for the line may break (`overflow-wrap: anywhere`) rather than run off the label.
- **Biggest sizes** (px at 96 per inch):
  - T-shirt size and kit count: 150;
  - other counts: 110;
  - location name: 190 on one line, down to fit 3 lines;
  - zone code: 124;
  - BIB numbers: 96;
  - box number: 120;
  - item word: 50.
- **What a label shows** is worked out in `src/lib/label-face.ts`: one pure "face" builder per kind, imported by the server label builders, the Labels page and the inbound practice. `LabelData` gains an optional `face`. The old `title`, `subtitle` and `lines` stay for the A4 sticker sheets and the print queue lists.
- `A6Label` draws a label with a face in the new layout and a manifest in its new table layout. Anything without a face draws as today.

## 4. Test print

The Labels page gains **Test print**: one label of each kind with made-up codes (SAMPLE-SB-T, SAMPLE-LOC and so on), as A6 labels or an A4 sheet.
- Scanning one at a station answers "Unknown …": they stand for nothing.
- The user prints it on P1 before the event to judge the sizes on paper.
- It is also how the browser checks see every kind, since production has no stock, zones or orders now.

## 5. What does not change

- The 4 × 6 page and the printer setup.
- The QR contents (the codes).
- The print queue (`kit_print_jobs`) and the print station's timing.
- The A4 sticker sheets.
- No migration, and no API change.

## 6. Testing

- A scratch Node check of the size rule and every face builder: the widest real cases fit, and nothing is under 12 px.
- tsc, eslint with 0 warnings, LF line endings, and `next build --webpack`.
- Browser checks: read only, on `http://localhost:3000`. Nothing is sent to the print station.
  - Labels → Test print as A6: every kind, nothing running off a label.
  - The BIB folder A6 labels: real folders.
  - The inbound practice label on `/v` at 390 px.
- The user then prints Test print on P1 and judges it on paper.
