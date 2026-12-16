-- 0069 Item locations (16 Dec 2026). Every stock box has one location, by what it holds, and put away sends it there:
--
--   T-shirt boxes   TSHIRT-<size>  (TSHIRT-XS … TSHIRT-XXXL, added here for tgcg-2026)
--   bag, bottle, napkin, clip, kit boxes   BAG, BOTTLE, NAPKIN, CLIP, KIT
--   BIB boxes       BIB            (BIB files still go into BIB boxes)
--   SUPERHERO       no rule (SUPERHERO BIBs are in BIB files)
--
--   kit_item_location    an item's location by name, or null (no rule).
--   kit_location_fixed   true for the 13 fixed locations: they can't be renamed.
--   kit_home_refusal     the refusal: "T-M-3 goes to TSHIRT-M, not TSHIRT-S", or "add that location first".
--   kit_stock_place      0065's, refusing any other location for a stock box or a BIB box (put away and move alike).
--   kit_location_rename  0063's, refusing a fixed location.
--
-- And BIB files (section 5): file_series (tgcg-2026: 5, FA–FE) limits the files to the printed ones; the 60 files are
-- recorded in their boxes (FA in BIB-1 … FE in BIB-5); a file goes back into its own box only (the box scan confirms).
--
-- The old TSHIRT location stays (no box is at one on prod: no stock boxes yet); nothing can be put there. The app's
-- copy of kit_item_location is itemHome in src/lib/codes.ts: change both together. Safe to re-run.

begin;

-- ---------------------------------------------------------------------------
-- 1. The T-shirt size locations
-- ---------------------------------------------------------------------------
insert into kit_locations (event_id, code, name, created_by)
select e.id, 'TSHIRT-' || s, 'TSHIRT-' || s, '0069' from events e
cross join unnest(array['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL']) s
where e.slug = 'tgcg-2026'
  and not exists (select 1 from kit_locations l where l.event_id = e.id and l.code = 'TSHIRT-' || s);

-- ---------------------------------------------------------------------------
-- 2. Homes
-- ---------------------------------------------------------------------------
create or replace function kit_item_location(p_item text, p_size text) returns text as $$
  select case lower(coalesce(p_item, ''))
    when 'tshirt' then case when nullif(trim(coalesce(p_size, '')), '') is not null then 'TSHIRT-' || upper(trim(p_size)) end
    when 'bag' then 'BAG'
    when 'bottle' then 'BOTTLE'
    when 'napkin' then 'NAPKIN'
    when 'clip' then 'CLIP'
    when 'kit' then 'KIT'
  end
$$ language sql immutable;

create or replace function kit_location_fixed(p_code text) returns boolean as $$
  select upper(trim(coalesce(p_code, ''))) in ('TSHIRT-XS', 'TSHIRT-S', 'TSHIRT-M', 'TSHIRT-L', 'TSHIRT-XL', 'TSHIRT-XXL',
    'TSHIRT-XXXL', 'BAG', 'BOTTLE', 'NAPKIN', 'CLIP', 'KIT', 'BIB')
$$ language sql immutable;

create or replace function kit_home_refusal(p_event_id uuid, p_box text, p_home text, p_at text) returns jsonb as $$
  select jsonb_build_object('ok', false, 'home', p_home, 'message',
    case when exists (select 1 from kit_locations where event_id = p_event_id and code = p_home)
      then p_box || ' goes to ' || p_home || ', not ' || p_at
      else p_box || ' goes to ' || p_home || ': add that location first (Inventory → Storage)' end)
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 3. Put away
-- ---------------------------------------------------------------------------
-- 0065's kit_stock_place: a stock box or BIB box goes to its own location only (0069). (from 0065_superhero_files.sql)
create or replace function kit_stock_place(p_event_id uuid, p_box text, p_location text, p_actor text)
returns jsonb as $$
declare
  v_box text := upper(trim(coalesce(p_box, '')));
  v_to text := upper(trim(coalesce(p_location, '')));
  v_kind text := kit_code_kind(v_box);
  v_l kit_locations%rowtype;
  v_b kit_stock_boxes%rowtype;
  v_old uuid;
  v_old_box text;
  v_old_name text;
  v_what text;
  v_res jsonb;
  v_home text;
begin
  if v_kind is null or v_kind not in ('stock_box', 'bib_file', 'bib_box') then
    return jsonb_build_object('ok', false, 'message', 'Scan a stock box, BIB file or BIB box label first');
  end if;

  -- A BIB file goes into a BIB box.
  if v_kind = 'bib_file' then
    if kit_code_kind(v_to) is distinct from 'bib_box' then
      return jsonb_build_object('ok', false, 'message', v_box || ' goes into a BIB box: scan its BIB-… label');
    end if;
    -- The folder size can't change under a put away (kit_bib_folder_size_save locks this row for update).
    perform 1 from kit_stock_settings where event_id = p_event_id for share;
    if not kit_bib_file_ok(p_event_id, v_box) then
      return jsonb_build_object('ok', false, 'message',
        v_box || ' isn''t a BIB file of this event: files are ' || kit_file_range(p_event_id));
    end if;
    if not exists (select 1 from kit_bib_file_fills f where f.event_id = p_event_id and f.code = v_box) then
      return jsonb_build_object('ok', false, 'message', 'Fill ' || v_box || ' first: scan its first and last BIB');
    end if;
    select bib_box into v_old_box from kit_bib_folders where event_id = p_event_id and code = v_box for update;
    -- 0069: a file kept in a BIB box goes back into that box only: the box scan after Fill a file confirms it.
    if v_old_box is not null and v_old_box <> v_to then
      return jsonb_build_object('ok', false, 'home', v_old_box, 'message',
        v_box || ' belongs in ' || v_old_box || ', not ' || v_to || ': put it back in ' || v_old_box);
    end if;
    insert into kit_bib_boxes (event_id, code) values (p_event_id, v_to) on conflict (event_id, code) do nothing;
    v_res := jsonb_build_object('code', v_box, 'box', v_to,
      'location', (select l.code from kit_bib_boxes b join kit_locations l on l.id = b.location_id
                   where b.event_id = p_event_id and b.code = v_to));
    if v_old_box = v_to then
      return v_res || jsonb_build_object('ok', true, 'result', 'same', 'message', v_box || ' is already in ' || v_to);
    end if;
    insert into kit_bib_folders (event_id, code, location_id, bib_box, put_away_by, put_away_at)
    values (p_event_id, v_box, null, v_to, p_actor, now())
    on conflict (event_id, code) do update set bib_box = excluded.bib_box, location_id = null;
    if v_old_box is null then
      insert into kit_log (event_id, box_code, action, detail, actor) values (p_event_id, v_box, 'put-away', v_to, p_actor);
      return v_res || jsonb_build_object('ok', true, 'result', 'put_away', 'message', v_box || ' put into ' || v_to);
    end if;
    insert into kit_log (event_id, box_code, action, detail, actor)
    values (p_event_id, v_box, 'move', v_old_box || ' → ' || v_to, p_actor);
    return v_res || jsonb_build_object('ok', true, 'result', 'moved',
      'message', v_box || ' moved from ' || v_old_box || ' to ' || v_to);
  end if;

  -- A stock box or a BIB box goes to a location.
  if kit_code_kind(v_to) is not null then
    return jsonb_build_object('ok', false, 'message',
      v_box || ' goes to a location: scan a location label (TSHIRT, BIB…), not ' || kit_code_word(kit_code_kind(v_to)));
  end if;
  select * into v_l from kit_locations where event_id = p_event_id and code = v_to;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Unknown location ' || v_to);
  end if;

  if v_kind = 'stock_box' then
    select * into v_b from kit_stock_boxes where event_id = p_event_id and code = v_box for update;
    if not found then
      return jsonb_build_object('ok', false, 'message', 'Unknown stock box ' || v_box);
    end if;
    if v_b.status = 'whole' then
      return jsonb_build_object('ok', false, 'message', v_box || ' went out whole in an order: it isn''t stock any more');
    end if;
    if v_b.status = 'empty' then
      return jsonb_build_object('ok', false, 'message', v_box || ' is empty: it can''t be put away');
    end if;
    -- 0069: a stock box goes to its item's own location (TSHIRT-M, BAG…), nowhere else.
    v_home := kit_item_location(v_b.item, v_b.size);
    if v_home is not null and v_l.code <> v_home then
      return kit_home_refusal(p_event_id, v_box, v_home, v_l.code);
    end if;
    v_old := v_b.location_id;
    v_what := v_box;
    v_res := jsonb_build_object('code', v_box, 'item', v_b.item, 'size', v_b.size, 'qtyLeft', v_b.qty_left,
                                'location', v_l.code);
  else
    -- 0069: a BIB box goes to BIB.
    if v_l.code <> 'BIB' then
      return kit_home_refusal(p_event_id, v_box, 'BIB', v_l.code);
    end if;
    insert into kit_bib_boxes (event_id, code) values (p_event_id, v_box) on conflict (event_id, code) do nothing;
    select location_id into v_old from kit_bib_boxes where event_id = p_event_id and code = v_box for update;
    v_what := v_box;
    v_res := jsonb_build_object('code', v_box, 'location', v_l.code);
  end if;

  if v_old = v_l.id then
    return v_res || jsonb_build_object('ok', true, 'result', 'same', 'message', v_what || ' is already at ' || v_l.code);
  end if;

  if v_kind = 'stock_box' then
    update kit_stock_boxes set location_id = v_l.id,
      put_away_at = coalesce(put_away_at, now()), put_away_by = coalesce(put_away_by, p_actor) where id = v_b.id;
  else
    update kit_bib_boxes set location_id = v_l.id,
      put_away_at = coalesce(put_away_at, now()), put_away_by = coalesce(put_away_by, p_actor)
    where event_id = p_event_id and code = v_box;
  end if;

  if v_old is null then
    insert into kit_log (event_id, box_code, action, detail, actor) values (p_event_id, v_box, 'put-away', v_l.code, p_actor);
    return v_res || jsonb_build_object('ok', true, 'result', 'put_away', 'message', v_what || ' put away at ' || v_l.code);
  end if;
  select code into v_old_name from kit_locations where id = v_old;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, v_box, 'move', v_old_name || ' → ' || v_l.code, p_actor);
  return v_res || jsonb_build_object('ok', true, 'result', 'moved',
    'message', v_what || ' moved from ' || v_old_name || ' to ' || v_l.code);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 4. Rename
-- ---------------------------------------------------------------------------
-- 0063's kit_location_rename: the fixed locations keep their names (0069). (from 0063_short_codes.sql)
create or replace function kit_location_rename(p_event_id uuid, p_code text, p_new text, p_admin text)
returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_new text := upper(trim(coalesce(p_new, '')));
  v_l kit_locations%rowtype;
  v_why text;
begin
  select * into v_l from kit_locations where event_id = p_event_id and code = v_code for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Unknown location ' || v_code);
  end if;
  -- 0069: the fixed homes keep their names (put away sends boxes to them by name).
  if kit_location_fixed(v_code) then
    return jsonb_build_object('ok', false, 'message', v_code || ' keeps its name: put away sends boxes there by name');
  end if;
  if v_new = v_code then
    return jsonb_build_object('ok', true, 'code', v_code, 'message', v_code || ' is already called that');
  end if;
  v_why := kit_location_code_check(v_new);
  if v_why is not null then
    return jsonb_build_object('ok', false, 'message', v_why);
  end if;
  if exists (select 1 from kit_locations where event_id = p_event_id and code = v_new) then
    return jsonb_build_object('ok', false, 'message', v_new || ' already exists');
  end if;
  if exists (select 1 from kit_stock_boxes where location_id = v_l.id)
     or exists (select 1 from kit_bib_boxes where location_id = v_l.id)
     or exists (select 1 from kit_bib_folders where location_id = v_l.id) then
    return jsonb_build_object('ok', false, 'message', 'Move what''s at ' || v_code || ' first');
  end if;

  update kit_locations set code = v_new, name = v_new where id = v_l.id;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, v_new, 'location-rename', v_code || ' → ' || v_new, p_admin);
  return jsonb_build_object('ok', true, 'code', v_new, 'message', v_code || ' is now ' || v_new || ': print its new label');
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 5. BIB files and boxes (16 Dec): only the printed series count, and the files are already in their boxes
-- ---------------------------------------------------------------------------
-- tgcg-2026 printed FA-1 … FE-12 (5 series of 12 = 60) and BIB-1 … BIB-5, and stored FA-1…FA-12 in BIB-1 … FE in
-- BIB-5. file_series = how many series (A = 1 … Z = 26, the default: no limit). The 60 files are recorded in their
-- boxes here. A file kept in a box goes back into that box only (kit_stock_place): the BIB box scan after Fill a file
-- confirms it went back into the right one. Recording them locks the folder size, as a stored file always has (0065 kit_bib_folder_size_save).
alter table kit_stock_settings add column if not exists file_series int not null default 26;
alter table kit_stock_settings drop constraint if exists kit_stock_settings_file_series_check;
alter table kit_stock_settings add constraint kit_stock_settings_file_series_check check (file_series between 1 and 26);

insert into kit_stock_settings (event_id) select id from events where slug = 'tgcg-2026' on conflict (event_id) do nothing;
update kit_stock_settings s set file_series = 5
from events e where e.id = s.event_id and e.slug = 'tgcg-2026' and s.file_series = 26;

create or replace function kit_file_series(p_event_id uuid) returns int as $$
  select coalesce((select file_series from kit_stock_settings where event_id = p_event_id), 26)
$$ language sql stable;

-- "FA-1 to FE-12": the event's files, for messages.
create or replace function kit_file_range(p_event_id uuid) returns text as $$
  select 'FA-1 to F' || chr(64 + kit_file_series(p_event_id)) || '-' || kit_files_per_series(p_event_id)
$$ language sql stable;

-- 0065's kit_bib_file_ok: also the series letter within file_series (0069).
create or replace function kit_bib_file_ok(p_event_id uuid, p_code text) returns boolean as $$
  select case when c ~ '^F[A-Z]-[1-9]\d?$'
              then substring(c from '-(\d+)$')::int <= kit_files_per_series(p_event_id)
                   and ascii(substring(c from 2 for 1)) - 64 <= kit_file_series(p_event_id)
              else false end
  from (select upper(trim(coalesce(p_code, ''))) as c) t
$$ language sql stable;

create or replace function kit_file_series_save(p_event_id uuid, p_n int, p_admin text) returns jsonb as $$
declare
  v_cur int;
begin
  if p_n is null or p_n not between 1 and 26 then
    return jsonb_build_object('ok', false, 'message', 'Series: 1 to 26 (A to Z)');
  end if;
  insert into kit_stock_settings (event_id) values (p_event_id) on conflict (event_id) do nothing;
  select file_series into v_cur from kit_stock_settings where event_id = p_event_id for update;
  if p_n = v_cur then
    return jsonb_build_object('ok', true, 'message', 'Series: FA to F' || chr(64 + p_n));
  end if;
  -- Fewer series only while no file of the dropped series is filled or in a box.
  if p_n < v_cur and (
       exists (select 1 from kit_bib_file_fills where event_id = p_event_id and ascii(substring(code from 2 for 1)) - 64 > p_n)
       or exists (select 1 from kit_bib_folders where event_id = p_event_id and code ~ '^F[A-Z]-'
                  and ascii(substring(code from 2 for 1)) - 64 > p_n)) then
    return jsonb_build_object('ok', false, 'message',
      'Files of series F' || chr(65 + p_n) || ' or later are filled or in a box: keep ' || v_cur || ' series');
  end if;
  update kit_stock_settings set file_series = p_n, updated_by = p_admin, updated_at = now() where event_id = p_event_id;
  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'file-series', 'Series FA–F' || chr(64 + v_cur) || ' → FA–F' || chr(64 + p_n), p_admin);
  return jsonb_build_object('ok', true, 'message', 'Series: FA to F' || chr(64 + p_n));
end;
$$ language plpgsql;

-- 0065's kit_files_per_series_save: the files already in their boxes keep their numbers (0069). (from 0065_superhero_files.sql)
create or replace function kit_files_per_series_save(p_event_id uuid, p_n int, p_admin text) returns jsonb as $$
declare
  v_cur int;
begin
  if p_n is null or p_n not between 1 and 99 then
    return jsonb_build_object('ok', false, 'message', 'Files per series: 1 to 99');
  end if;
  -- Lock the settings row (made with today's other values if missing): a fill waits for this.
  insert into kit_stock_settings (event_id) values (p_event_id) on conflict (event_id) do nothing;
  select files_per_series into v_cur from kit_stock_settings where event_id = p_event_id for update;
  if p_n = v_cur then
    return jsonb_build_object('ok', true, 'message', 'Files per series: ' || p_n);
  end if;
  -- 0069: the files already in their boxes keep their numbers.
  if exists (select 1 from kit_bib_folders where event_id = p_event_id and code ~ '^F[A-Z]-\d+$'
             and substring(code from '-(\d+)$')::int > p_n) then
    return jsonb_build_object('ok', false, 'message', 'Files up to ' || v_cur || ' are in their BIB boxes: keep ' || v_cur || ' per series');
  end if;
  if exists (select 1 from kit_bib_file_fills where event_id = p_event_id) then
    return jsonb_build_object('ok', false, 'message', 'Files are filled: the files per series can''t change now');
  end if;
  update kit_stock_settings set files_per_series = p_n, updated_by = p_admin, updated_at = now()
  where event_id = p_event_id;
  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'files-per-series', 'Files per series ' || v_cur || ' → ' || p_n, p_admin);
  return jsonb_build_object('ok', true, 'message', 'Files per series: ' || p_n);
end;
$$ language plpgsql;

-- 0065's kit_bib_file_fill: a file outside the event's files names the range (0069). (from 0065_superhero_files.sql)
create or replace function kit_bib_file_fill(
  p_event_id uuid, p_code text, p_first text, p_last text, p_count int, p_actor text
) returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_first text := upper(trim(coalesce(p_first, '')));
  v_last text := upper(trim(coalesce(p_last, '')));
  v_hero text;
  v_size int;
  v_per int;
  v_lo int;
  v_hi int;
  v_ra text;
  v_rb text;
  v_race text;
  v_other kit_bib_file_fills;
  v_n int;
  v_again boolean;
  v_what text;
  v_moved int;
begin
  -- One fill at a time per event (two phones never put a BIB in two files); the sizes can't change under it.
  perform pg_advisory_xact_lock(hashtext('kit_file_fill:' || p_event_id::text));
  insert into kit_stock_settings (event_id) values (p_event_id) on conflict (event_id) do nothing;
  perform 1 from kit_stock_settings where event_id = p_event_id for share;
  v_size := kit_bib_folder_size(p_event_id);
  v_per := kit_files_per_series(p_event_id);

  if kit_code_kind(v_code) is distinct from 'bib_file' then
    return kit_corp_no('Scan a BIB file label (FA-1, FB-3…)');
  end if;
  if not kit_bib_file_ok(p_event_id, v_code) then
    return kit_corp_no(v_code || ' isn''t a file of this event: files are ' || kit_file_range(p_event_id));
  end if;

  -- The common SUPERHERO QR as the first BIB: this file holds SUPERHERO BIBs, and the count is typed.
  v_hero := kit_hero_code(p_event_id);
  if v_hero is not null and v_first = v_hero then
    if v_last <> '' then
      return kit_corp_no('SUPERHERO BIBs need no last BIB: type how many went into ' || v_code);
    end if;
    if p_count is null then
      return jsonb_build_object('ok', false, 'result', 'hero-count',
        'message', 'SUPERHERO BIBs: type how many went into ' || v_code);
    end if;
    v_first := '';
  end if;
  if p_count is not null and (v_first <> '' or v_last <> '') then
    return kit_corp_no('Scan BIBs or type a SUPERHERO count, not both');
  end if;

  if p_count is not null then
    if p_count not between 1 and v_size then
      return kit_corp_no('A file holds 1 to ' || v_size || ' SUPERHERO BIBs');
    end if;
    v_race := 'SUPERHERO';
    v_n := p_count;
  else
    if v_first = '' and v_last = '' then
      return kit_corp_no('Scan the first and the last BIB (or the SUPERHERO QR)');
    end if;
    if v_first <> '' and v_first !~ '^\d{1,9}$' then return kit_corp_no('That isn''t a BIB number: ' || v_first); end if;
    if v_last <> '' and v_last !~ '^\d{1,9}$' then return kit_corp_no('That isn''t a BIB number: ' || v_last); end if;
    if v_first = '' or v_last = '' then return kit_corp_no('Scan the first and the last BIB'); end if;
    v_ra := kit_bib_race(p_event_id, v_first);
    if v_ra is null then return kit_corp_no('BIB ' || v_first || ' isn''t a paid BIB'); end if;
    v_rb := kit_bib_race(p_event_id, v_last);
    if v_rb is null then return kit_corp_no('BIB ' || v_last || ' isn''t a paid BIB'); end if;
    if v_ra <> v_rb then
      return kit_corp_no('BIB ' || v_first || ' is ' || kit_bib_race_name(v_ra) || ' and BIB ' || v_last || ' is '
        || kit_bib_race_name(v_rb) || ': a file holds one race');
    end if;
    v_lo := v_first::int;
    v_hi := v_last::int;
    if v_hi < v_lo then
      return kit_corp_no('The last BIB comes before the first: scan the first BIB, then the last');
    end if;
    if v_hi - v_lo + 1 > v_size then
      return kit_corp_no(v_lo || '–' || v_hi || ' is ' || (v_hi - v_lo + 1) || ' numbers: a file holds at most ' || v_size);
    end if;
    select * into v_other from kit_bib_file_fills f
    where f.event_id = p_event_id and f.code <> v_code and f.race <> 'SUPERHERO'
      and f.first_bib <= v_hi and f.last_bib >= v_lo
    order by f.first_bib limit 1;
    if found then
      return kit_corp_no('BIB ' || greatest(v_lo, v_other.first_bib) || ' is already in ' || v_other.code);
    end if;
    v_race := v_ra;
    select count(*)::int into v_n
    from registrations r join ticket_categories tc on tc.id = r.ticket_category_id
    where r.event_id = p_event_id and r.payment_status = 'paid' and r.bib_number ~ '^\d{1,9}$'
      and (case when r.bib_number ~ '^\d{1,9}$' then r.bib_number::int end) between v_lo and v_hi
      and (case when r.bib_number ~ '^[37]\d{4}$' then left(r.bib_number, 1) else tc.bib_prefix end) = v_race;
  end if;

  v_again := exists (select 1 from kit_bib_file_fills where event_id = p_event_id and code = v_code);
  insert into kit_bib_file_fills (event_id, code, race, first_bib, last_bib, count, filled_by, filled_at)
  values (p_event_id, v_code, v_race, v_lo, v_hi, v_n, p_actor, now())
  on conflict (event_id, code) do update
  set race = excluded.race, first_bib = excluded.first_bib, last_bib = excluded.last_bib, count = excluded.count,
      filled_by = excluded.filled_by, filled_at = excluded.filled_at;

  v_what := case when v_race = 'SUPERHERO'
                 then v_n || case when v_n = 1 then ' SUPERHERO BIB' else ' SUPERHERO BIBs' end
                 else v_lo || '–' || v_hi || ' · ' || v_n || case when v_n = 1 then ' BIB' else ' BIBs' end end;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, v_code, 'file-fill',
    case when v_again then 'again: ' else '' end
    || case when v_race = 'SUPERHERO' then 'SUPERHERO · ' || v_n
            else kit_bib_race_name(v_race) || ' ' || v_lo || '–' || v_hi || ' · ' || v_n
                 || case when v_n = 1 then ' BIB' else ' BIBs' end end,
    p_actor);

  -- The waiting BIB lines of open expo orders follow the files (choice F).
  update kit_order_lines l set bin_code = kit_bib_bin(l.registration_id), opened_at = null
  from kit_orders o
  where o.id = l.order_id and o.event_id = p_event_id and o.kind = 'expo' and o.status = 'picking'
    and l.kind = 'bib' and l.status = 'pending' and l.picked_at is null
    and l.bin_code is distinct from kit_bib_bin(l.registration_id);
  get diagnostics v_moved = row_count;

  return jsonb_build_object('ok', true, 'result', 'filled', 'code', v_code, 'race', kit_bib_race_name(v_race),
    'first', v_lo, 'last', v_hi, 'count', v_n, 'again', v_again, 'linesMoved', v_moved,
    'message', v_code || ' filled' || case when v_again then ' again' else '' end || ': ' || v_what);
end;
$$ language plpgsql;

-- The boxes, then the files in them: series n's files in BIB-n (FA in BIB-1 … FE in BIB-5).
insert into kit_bib_boxes (event_id, code)
select e.id, 'BIB-' || s from events e
cross join lateral generate_series(1, kit_file_series(e.id)) s
where e.slug = 'tgcg-2026'
on conflict (event_id, code) do nothing;

insert into kit_bib_folders (event_id, code, location_id, bib_box, put_away_by, put_away_at)
select e.id, 'F' || chr(64 + s) || '-' || n, null, 'BIB-' || s, '0069', now() from events e
cross join lateral generate_series(1, kit_file_series(e.id)) s
cross join lateral generate_series(1, kit_files_per_series(e.id)) n
where e.slug = 'tgcg-2026'
on conflict (event_id, code) do nothing;

-- ---------------------------------------------------------------------------
-- 6. Rights: service role only
-- ---------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_item_location(text, text)',
    'kit_location_fixed(text)',
    'kit_home_refusal(uuid, text, text, text)',
    'kit_stock_place(uuid, text, text, text)',
    'kit_location_rename(uuid, text, text, text)',
    'kit_file_series(uuid)',
    'kit_file_range(uuid)',
    'kit_bib_file_ok(uuid, text)',
    'kit_file_series_save(uuid, integer, text)',
    'kit_files_per_series_save(uuid, integer, text)',
    'kit_bib_file_fill(uuid, text, text, text, integer, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
