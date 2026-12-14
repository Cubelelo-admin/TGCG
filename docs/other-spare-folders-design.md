# Spare Other BIB folders: design

Status: agreed design, 13 Dec 2026. The user asked for BIB folders "based on the overall registrations + a few for other registrations", chose **3 spare folders** and **a number admins can change**, and approved the design in chat. Plan: `docs/other-spare-folders-plan.md`.

## 1. Why

BIB folders are not stored anywhere: `kit_bib_folder_list` (0054) works them out from paid registrations, so a folder exists only once a paid BIB falls in its range.

On 13 Dec production had:
- 5,537 paid registrations;
- every numbered BIB in one of **58 folders** of 100;
- room left in the last folder of each series (58 to 65 BIBs), which covers late payments;
- 83 child runners with SUPERHERO BIBs, which are not filed in folders;
- 3 Other Registrations (BIBs 30001–30003), all of them rehearsal test runners that the cleanup removes.

Other Registrations (added by an admin, payment "other") take BIBs from 30001 upward (0054). Most of them will come during the expo, so their folders must be ready before any of them exists. Today:
- a spare folder such as BF-30101-30200 can't be printed;
- put-away refuses it with "not a BIB folder of this event".

## 2. What changes

- **The folder list always holds the first N Other folders**, empty or not: BF-30001-30100, BF-30101-30200 and BF-30201-30300 with N = 3.
  - An empty one comes back with 0 BIBs.
  - Everything that reads the list takes them as real folders: the Labels page (BIB folders), the Inventory folder table and its overview, put-away, the print check and the corporate desk's folder scan.
- **Other folders are always named "Other"**: any folder of the 3 series (BF-3…) reports the category "Other", empty or not. The big label reads "BIB FOLDER / 30001 / to / 30100 / Other" before and after it fills, and the table shows "Other".
- **N is a setting:** `kit_stock_settings.other_spare_folders`, default 3, 0 to 20.
  - It is saved by `kit_other_folders_save(event, count, by)`, which writes one kit log line per change.
  - Admins set it on Inventory → Storage → BIB folders. The card's settings panel gets a second field, **Spare Other folders**, beside "Numbers per folder"; staff need Edit on Inventory, as for the folder size.
- **Lowering N is refused while a folder it would drop is put away.** Example message: "BF-30201-30300 is put away: keep at least 3 spare Other folders". A folder that holds BIBs never drops, whatever N is.
- **The spares follow the folder size.** At 50 per folder, 3 spares are BF-30001-30050 to BF-30101-30150. The 3 series ends at 39999, so a spare starting past it is left out.
- **Past the spares**, a folder appears on its own once a BIB falls in it, as today. With 3 spares, BIB 30301 brings BF-30301-30400.
- **On the Inventory table** an empty folder shows a grey **Spare** tag instead of "0 expo · 0 corporate". The help text and the Labels note say the spare Other folders are included.

## 3. Not changed

- The 58 race folders, BF-MISC, and the folder codes.
- SUPERHERO BIBs: still not filed.
- The A4 sheets, the label layout (from `docs/readable-labels-design.md`) and the folder size rules: the size still can't change once a folder is put away.
- The rehearsal setup and cleanup scripts. After the cleanup, Other BIBs restart at 30001.

## 4. Deploy

- **Migration 0062** adds the column (with its check), `kit_other_spare_folders(event)` (the count, 3 when there is no row), the new `kit_bib_folder_list`, `kit_other_folders_save`, and the rights (service role only).
- **The 0062 test** is written first, run on PGlite to 0 failed, then run on production by the user after they apply 0062.
- **The app is safe to deploy before 0062:**
  - the spare count loader answers 3 when the column is missing (the field shows 3);
  - the list stays as today until 0062;
  - only Save on the new field fails until 0062 ("function not found").
