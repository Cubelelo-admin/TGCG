# 0065 migration: worked-out design (notes for Tasks 2–3)

Written 15 Dec 2026, after reading every latest definition, so the migration can be written straight from this. Plan: `docs/superhero-files-plan.md`. Test: `supabase/tests/0065_superhero_files_test.sql` (every message below matches it).

**How to write it:** use a Python generator in the scratchpad. It copies each function's latest definition (the scratchpad tool `showfn.py` finds it) and applies exact string patches, asserting that each patch matches exactly once. Each copy starts with a comment of the form `-- 0063's kit_x: <change>. (from <file>)`. Write the file LF, wrapped in `begin; … commit;`.

## Order in the file (SQL-language bodies are checked when they are created, so dependencies come first)

1. Table `kit_bib_file_fills`:
   - Columns:
     - `event_id uuid not null references events on delete cascade`
     - `code text not null check (code ~ '^F[A-Z]-[1-9]\d*$')`
     - `race text not null` (the prefix, or 'SUPERHERO')
     - `first_bib int`, `last_bib int`
     - `count int not null check (count >= 0)`
     - `filled_by text`, `filled_at timestamptz not null default now()`
   - Primary key `(event_id, code)`.
   - Checks:
     - `(race = 'SUPERHERO') = (first_bib is null)`
     - `(first_bib is null) = (last_bib is null)`
     - `first_bib is null or last_bib >= first_bib`
   - Turn on RLS; revoke all from anon and authenticated.
2. `alter table kit_stock_settings add column if not exists files_per_series int not null default 10 check (files_per_series between 1 and 99)`.
3. `kit_0065_clean()`, an SQL function over all events. It lists, comma-joined:
   - `'SUPERHERO stock box '||code` for kit_stock_boxes rows with item = 'superhero';
   - superhero kit_stock rows with count > 0;
   - open expo orders (picking/ready) with any heroes_by_runner value > 0;
   - each `'BIB file '||code||' is put away but not filled'` for a kit_bib_folders row with no fill.

   Then add a `do` block: if the guard is not null, `raise exception '0065 stopped, nothing changed: %'`.
4. `kit_box_lines`:
   - Drop the inline how check (`pg_get_constraintdef ~ '^CHECK \(\(how = ANY'`; 0049's loop pattern).
   - Add `kit_box_lines_how_check` with the list `('whole','scan','typed','weighed','bib','file')`.
   - Add `kit_box_lines_file_check check (how <> 'file' or (folder is not null and item = 'superhero' and stock_box_id is null))`.
5. Helpers:
   - `kit_files_per_series(ev)`: `coalesce(settings value, 10)`.
   - `kit_files_per_series_save(ev, n, admin)`:
     - n null or not between 1 and 99 → 'Files per series: 1 to 99'.
     - Insert the settings row if missing, then select it `for update`.
     - If n equals the current value → ok 'Files per series: n'.
     - If any fill exists → 'Files are filled: the files per series can''t change now'.
     - Otherwise update it, log action 'files-per-series', and return 'Files per series: n'.
   - `kit_bib_file_ok(ev, code)`: `coalesce(c ~ '^F[A-Z]-[1-9]\d?$' and number <= kit_files_per_series(ev), false)`.
   - `kit_bib_race(ev, bib text)`:
     - Applies to a paid, numeric (`^\d{1,9}$`) BIB of the event.
     - Returns `case when bib ~ '^[37]\d{4}$' then left(bib,1) else tc.bib_prefix end`.
     - Otherwise null.
   - `kit_bib_race_name(p)`:
     - 42→42K, 21→21K, 10→10K, 6→6K;
     - 3 and 7→Other;
     - SUPERHERO→SUPERHERO;
     - anything else → p.
   - `kit_code_kind`: patch `'^F([A-EM]|\d{1,2})-[1-9]\d*$'` to `'^F[A-Z]-[1-9]\d*$'`.
   - `kit_bib_bin(p_reg)`, an SQL function: the code of the non-SUPERHERO fill whose range holds the runner's numeric BIB, else 'NO-FILE'. Cast safely with `case when bib ~ '^\d{1,9}$' then bib::int end`.
   - `kit_bib_folder_list(ev)`:
     - Same columns as today: `(code, bibs, expo, corporate, categories)`.
     - One row per fill. A SUPERHERO fill gives bibs = count, expo = count, corporate = 0. A race fill gives live counts of the paid BIBs in its range.
     - categories = `array[kit_bib_race_name(race)]`.
     - Order by series letter, then file number.
   - `kit_bib_unfiled(ev)` returns `(race text, n int)`:
     - One row per race name: paid numeric BIBs in no race fill.
     - Plus an always-present 'SUPERHERO' row = `greatest(paid children (bib_number='SUPERHERO') − sum of SUPERHERO fill counts, 0)`.
   - `kit_hero_used(ev, code)`: non-cancelled superhero order lines with that bin_code, plus the qty of `how='file'` corporate box lines with that folder.
   - `kit_hero_file(ev)`: the first SUPERHERO fill (by letter, then number) where count − used > 0, else 'NO-FILE'.
   - `kit_hero_on_hand(ev)`: `greatest(`
     - sum of the SUPERHERO fill counts,
     - − superhero lines that are not cancelled, are `(picked_at is not null or status='done')`, and have a bin that is a SUPERHERO fill or 'NO-FILE',
     - − corporate `how='file'` qty,

     `, 0)`.
6. `kit_bib_file_fill(ev, code, first, last, count, actor)`:
   - Setup: upper/trim the inputs; take `pg_advisory_xact_lock(hashtext('kit_file_fill:'||ev))`; insert the settings row if missing and select it `for share`.
   - Checks, in this order:
     1. Not a bib_file → 'Scan a BIB file label (FA-1, FB-3…)'.
     2. Not `kit_bib_file_ok` → `X isn't a file: files go up to F?-N (N per series)`.
     3. first = the learned hero code:
        - with a last BIB → 'SUPERHERO BIBs need no last BIB: type how many went into X';
        - with no count → `{ok:false, result:'hero-count', message:'SUPERHERO BIBs: type how many went into X'}`;
        - otherwise clear first and carry on.
     4. A count together with any BIB → 'Scan BIBs or type a SUPERHERO count, not both'.
     5. A count alone: it must be 1..kit_bib_folder_size, else 'A file holds 1 to N SUPERHERO BIBs'. Then go to the SUPERHERO save.
     6. Both BIBs empty → 'Scan the first and the last BIB (or the SUPERHERO QR)'.
     7. Any given value not `^\d{1,9}$` → `That isn't a BIB number: X`. This check comes before the one-missing check.
     8. One BIB missing → 'Scan the first and the last BIB'.
     9. Not paid (kit_bib_race null) → `BIB X isn't a paid BIB`. Check the first BIB, then the last.
     10. Races differ → `BIB a is R1 and BIB b is R2: a file holds one race`.
     11. last < first → 'The last BIB comes before the first: scan the first BIB, then the last'.
     12. Span > folder size → `lo–hi is N numbers: a file holds at most S`.
     13. Overlap with another race fill (not the same code) → `BIB greatest(lo, other.first) is already in CODE`.
   - Count = the paid numeric BIBs in the range.
   - Upsert the fill.
   - Log action 'file-fill', box_code = code. The detail is `'<race name> lo–hi · N BIB(s)'` or `'SUPERHERO · N'`, prefixed `'again: '` when the file was already filled.
   - Repoint the bib lines of open expo orders (status picking) that are pending and unpicked, where `bin_code is distinct from kit_bib_bin(reg)`: set bin_code to the new value and opened_at to null.
   - Message: `X filled: lo–hi · N BIB(s)`, `X filled: N SUPERHERO BIB(s)`, or `X filled again: …`. Result 'filled'.
7. Patched copies:
   - `kit_stock_place`: the folder-list check is replaced by two checks:
     - `kit_bib_file_ok` → "X isn't a BIB file of this event (N files per series)";
     - no fill → 'Fill X first: scan its first and last BIB'.
   - `kit_print_send`: drop v_folders; the else branch becomes `not kit_bib_file_ok(p_event_id, r)`.
   - `kit_bib_folder_size_save`: also refused when any fill exists.
   - `kit_build_lines`: add superhero lines in a loop over `(v_items->>'superhero')` with bin `kit_hero_file(r.event_id)` and `picked_at = v_done`; write heroes_by_runner as 0.
   - `kit_order_edit`: superhero handled like T-shirts:
     - adding: insert a done line with picked_at now and bin kit_hero_file, task = the special task;
     - removing: cancel the most-pending line first;
     - heroes_by_runner is 0.
   - `kit_dispatch`, expo loop only: both `t.kind = any (p.specialties)` become `(case when t.kind = 'superhero' then 'bib' else t.kind end) = any (p.specialties)`.
   - `kit_task_scan` (0035):
     - `if v_line.opened_at is null then` becomes `… and v_line.bin_code <> 'NO-FILE' then`;
     - in step 5, `opened_at is not null` becomes `(opened_at is not null or bin_code = 'NO-FILE')`.
   - `kit_expo_scan`, in this order: a pigeonhole label → kit_task_scan; kind superhero → `kit_expo_hero_scan`; not tshirt → kit_task_scan.
   - New `kit_expo_hero_scan(task, code, email)`:
     - Lock the task; check that it is mine; it must be accepted.
     - A bib_file code:
       - a SUPERHERO fill → move the pending unpicked lines to it with opened_at now; 'File X open' (opened);
       - otherwise wrong-file 'Wrong file: X'.
     - A pigeonhole kind → wrong-pigeonhole.
     - Another of our codes or an old code → wrong-file.
     - No learned code → no-hero-code 'The SUPERHERO BIB code isn''t learned: an admin learns it on Inventory → Items'.
     - Not the learned code → wrong-hero 'That isn''t the SUPERHERO BIB'.
     - The learned code: pick one line that is opened or NO-FILE → 'SUPERHERO BIB n of m picked' (hero). With none to pick:
       - lines still unopened → bin-first 'Scan file X first';
       - all picked → 'All SUPERHERO BIBs are picked'.
   - `kit_expo_handover`:
     - v_heroes := 0;
     - drop the SUPERHERO check block, v_stack, and the KID- done lines with their stock adjust;
     - keep the 8 inputs.
   - `kit_expo_stock`:
     - superhero floor = `kit_hero_on_hand`;
     - open = pending, unpicked superhero lines of open expo orders.
   - `kit_corp_sources`: a superhero branch returns `files` (SUPERHERO fills with left > 0, `{code, left, box, location}`), plus due and packed.
   - `kit_corp_bib`:
     - 'NO-FILE' → 'These BIBs aren''t in a file yet: fill their file first';
     - `kit_bib_file_ok`, else 'Unknown BIB file X';
     - the range comes from the fill, else 'X holds no BIBs: fill it first'.
   - New `kit_corp_hero(task, file, code, email)`:
     - Checks, in this order: corp check, kind superhero, fill check, the file is a SUPERHERO fill ('X isn''t a SUPERHERO file: scan the one you take from'), learned code, 'That isn''t the SUPERHERO BIB', 'No more SUPERHERO BIBs are due', file empty.
     - Insert a box line with how 'file', qty 1, folder = the file.
     - Message: 'SUPERHERO BIB from X: n of due packed'.
   - `kit_corp_undo`: in two places, use `coalesce(v_code, v_line.folder)`.
   - Removals:
     - `kit_seed_hero_stacks`: deletes the superhero kit_stock rows, resolves their open alerts, returns 0.
     - `kit_hero_stack_save`: always returns 'SUPERHERO stacks are gone: SUPERHERO BIBs are in files'.
     - `kit_refill_box`:
       - allowed items `('tshirt','kit')`;
       - the refusal reads 'X holds SUPERHERO BIBs: only T-shirt and kit boxes refill the floor';
       - drop the else branch for KID stacks.
     - `kit_stock_box_create`: refuses superhero with 'SUPERHERO BIBs go in files: use Fill a file'.
     - `kit_inbound_list`: refuses superhero with 'Row N: SUPERHERO BIBs go in files: use Fill a file'.
     - `kit_retail_need`: drop the superhero union.
8. Data:
   - Resolve the open kit_bin_alerts on superhero kit_stock (join on event_id and code), then delete those rows.
   - For the event with slug 'tgcg-2026', when `kit_hero_code` is null: `perform kit_hero_code_learn(ev, 'TGCG-SUPERHERO-BIB', 'migration 0065')`.
9. Rights: the 0064 loop pattern, run over the 13 new signatures listed in the test's rights check.

## Test edit made 15 Dec (after the plan)

Section 6 pauses pbib, then turns pbib2 on between the two orders. This matters because tasks queued in one transaction share a queued_at, so the dispatch order would otherwise be arbitrary. Section 8 turns pbib on again and accepts each corporate task with the email of the picker it was offered to (ptc/ptb), plus one added check.
