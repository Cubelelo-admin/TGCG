-- 0065: Series BIB files, Fill a file, SUPERHERO BIBs in files (15 Dec 2026; plan docs/superhero-files-plan.md,
-- choices A-T; design docs/short-codes-design.md sections 5-6 with the user's answers of 15 Dec).
--
-- What changes:
--   - BIB files are series of blank files FA-1..FA-N, FB-1..FB-N, ... FZ (N files per series, Inventory -> Storage,
--     1-99, default 10, locked once a file is filled). Any race can go in any series. 0063's codes (the file worked out
--     from the race and BIB number: FA = 42K, F7-, FM-1, the spare Other files of 0062) go.
--   - Fill a file (kit_bib_file_fill) decides what a file holds: its first and last BIB (paid, one race, in order, at
--     most the folder size apart, no BIB in two files), or SUPERHERO BIBs with a typed count (the common SUPERHERO QR
--     scanned as the first BIB asks for it). One row per filled file in kit_bib_file_fills. A file is filled before
--     it is put away.
--   - A runner's file is the filled file whose range holds their BIB, else NO-FILE ("not in a file yet"); a fill points
--     the waiting BIB lines of open expo orders at the new file. A BIB in no file is picked by scanning the BIB itself.
--   - A child's SUPERHERO BIB is an order line (kind superhero) in a SUPERHERO file, picked by a BIB picker
--     (kit_expo_hero_scan). heroes_by_runner is written 0; the desk hands over pigeonhole, kit stack, runner's QR
--     (kit_expo_handover keeps its 8 inputs and ignores the two SUPERHERO ones). Corporate pickers take SUPERHERO BIBs
--     from SUPERHERO files too (kit_corp_hero, box lines with how = 'file').
--   - Removed: KID- stacks (deleted here, their alerts resolved), the SUPERHERO stack size, SUPERHERO stock boxes and
--     Inbound rows, SUPERHERO refills, the SUPERHERO Retail need, the spare Other folders setting.
--   - The SUPERHERO code TGCG-SUPERHERO-BIB is learned for TGCG 2026 when none is learned yet.
--
-- Deploy order (choice S): this migration on production first, then the app push right away.
-- It stops, changing nothing, if a BIB file is already put away (its 0063 meaning would be wrong), an SH- stock box
-- exists, a KID- stack holds BIBs, or an open expo order has SUPERHERO BIBs on heroes_by_runner (choice Q).
-- 0001-0064 are not edited. Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. What a file holds (choices B, C)
-- ---------------------------------------------------------------------------
create table if not exists kit_bib_file_fills (
  event_id uuid not null references events (id) on delete cascade,
  code text not null check (code ~ '^F[A-Z]-[1-9]\d*$'),
  race text not null,                                   -- the BIB prefix (42, 21, 10, 6, 3, 7) or SUPERHERO
  first_bib int,
  last_bib int,
  count int not null check (count >= 0),
  filled_by text,
  filled_at timestamptz not null default now(),
  primary key (event_id, code),
  check ((race = 'SUPERHERO') = (first_bib is null)),
  check ((first_bib is null) = (last_bib is null)),
  check (first_bib is null or last_bib >= first_bib)
);
alter table kit_bib_file_fills enable row level security;
revoke all on table kit_bib_file_fills from anon, authenticated;

alter table kit_stock_settings add column if not exists files_per_series int not null default 10;
alter table kit_stock_settings drop constraint if exists kit_stock_settings_files_per_series_check;
alter table kit_stock_settings add constraint kit_stock_settings_files_per_series_check
  check (files_per_series between 1 and 99);

-- ---------------------------------------------------------------------------
-- 2. The guard (choice Q): stop before changing anything
-- ---------------------------------------------------------------------------
create or replace function kit_0065_clean() returns text as $$
  select string_agg(t.x, ', ' order by t.ord, t.x) from (
    select 1 ord, 'SUPERHERO stock box ' || b.code x from kit_stock_boxes b where b.item = 'superhero'
    union all
    select 2, 'SUPERHERO stack ' || s.code || ' holds ' || s.count from kit_stock s
    where s.kind = 'superhero' and s.count > 0
    union all
    select 3, 'open order ' || o.code || ' has SUPERHERO BIBs for the desk' from kit_orders o
    where o.kind = 'expo' and o.status in ('picking', 'ready')
      and exists (select 1 from jsonb_each(o.heroes_by_runner) e where e.value::text::int > 0)
    union all
    select 4, 'BIB file ' || f.code || ' is put away but not filled' from kit_bib_folders f
    where not exists (select 1 from kit_bib_file_fills x where x.event_id = f.event_id and x.code = f.code)
  ) t
$$ language sql stable;

do $$
declare
  v text := kit_0065_clean();
begin
  if v is not null then
    raise exception '0065 stopped, nothing changed: %', v;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Corporate box lines from a SUPERHERO file (choice N)
-- ---------------------------------------------------------------------------
do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'kit_box_lines'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ '^CHECK \(\(how = ANY'
  loop
    execute format('alter table kit_box_lines drop constraint %I', c.conname);
  end loop;
end $$;
alter table kit_box_lines drop constraint if exists kit_box_lines_how_check;
alter table kit_box_lines add constraint kit_box_lines_how_check
  check (how in ('whole', 'scan', 'typed', 'weighed', 'bib', 'file'));
alter table kit_box_lines drop constraint if exists kit_box_lines_file_check;
alter table kit_box_lines add constraint kit_box_lines_file_check
  check (how <> 'file' or (folder is not null and item = 'superhero' and stock_box_id is null));

-- ---------------------------------------------------------------------------
-- 4. Files, races, the runner's file (choices A, F, G)
-- ---------------------------------------------------------------------------
create or replace function kit_files_per_series(p_event_id uuid) returns int as $$
  select coalesce((select files_per_series from kit_stock_settings where event_id = p_event_id), 10)
$$ language sql stable;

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

-- A file of this event: F + series letter + 1..files per series.
create or replace function kit_bib_file_ok(p_event_id uuid, p_code text) returns boolean as $$
  select case when c ~ '^F[A-Z]-[1-9]\d?$'
              then substring(c from '-(\d+)$')::int <= kit_files_per_series(p_event_id)
              else false end
  from (select upper(trim(coalesce(p_code, ''))) as c) t
$$ language sql stable;

-- The race of a paid numeric BIB of the event (its BIB prefix; Other BIBs 3xxxx and 7xxxx by their first digit),
-- else null. Competitive and Non Competitive share the prefix: one race.
create or replace function kit_bib_race(p_event_id uuid, p_bib text) returns text as $$
  select case when r.bib_number ~ '^[37]\d{4}$' then left(r.bib_number, 1) else tc.bib_prefix end
  from registrations r join ticket_categories tc on tc.id = r.ticket_category_id
  where r.event_id = p_event_id and r.payment_status = 'paid' and r.bib_number = trim(coalesce(p_bib, ''))
    and r.bib_number ~ '^\d{1,9}$'
  limit 1
$$ language sql stable;

create or replace function kit_bib_race_name(p_race text) returns text as $$
  select case p_race
    when '42' then '42K' when '21' then '21K' when '10' then '10K' when '6' then '6K'
    when '3' then 'Other' when '7' then 'Other' when 'SUPERHERO' then 'SUPERHERO' else p_race end
$$ language sql immutable;

-- 0063's kit_code_kind: BIB files are F + series letter + number (FA-1..FZ-n), any race in any series. (from 0063_short_codes.sql)
create or replace function kit_code_kind(p_code text) returns text as $$
  select case
    when c ~ '^(T-(XS|S|M|L|XL|XXL|XXXL)|BG|WB|NK|BC|KIT|SH)-[1-9]\d*$' then 'stock_box'
    when c ~ '^T-(XS|S|M|L|XL|XXL|XXXL)$' then 'floor_box'
    when c ~ '^F[A-Z]-[1-9]\d*$' then 'bib_file'
    when c ~ '^BIB-[1-9]\d{0,2}$' then 'bib_box'
    when c ~ '^Z[A-Z]-[1-9]\d*$' then 'zone'
    when c ~ '^CB-[1-9]\d*$' then 'order_box'
    when c ~ '^MF-[1-9]\d*$' then 'manifest'
    when c = 'PACK' then 'pack'
    when c ~ '^[A-Z]{1,3}-0$' and not kit_desk_name_bad(split_part(c, '-', 1)) then 'desk_stack'
    when c ~ '^[A-Z]{1,3}-[1-9]\d*$' and not kit_desk_name_bad(split_part(c, '-', 1)) then 'pigeonhole'
  end
  from (select upper(trim(coalesce(p_code, ''))) as c) t
$$ language sql immutable;
-- 0065: a runner's file is the filled file whose range holds their BIB; none = NO-FILE. (was 0063's, from the BIB)
create or replace function kit_bib_bin(p_reg uuid) returns text as $$
  select coalesce((
    select f.code
    from registrations r join kit_bib_file_fills f on f.event_id = r.event_id and f.race <> 'SUPERHERO'
    where r.id = p_reg and r.bib_number ~ '^\d{1,9}$'
      and (case when r.bib_number ~ '^\d{1,9}$' then r.bib_number::int end) between f.first_bib and f.last_bib
    limit 1), 'NO-FILE')
$$ language sql stable;

-- 0065: the filled files, same columns as 0063's; a SUPERHERO file counts its typed number. By series, then number.
create or replace function kit_bib_folder_list(p_event_id uuid)
returns table (code text, bibs int, expo int, corporate int, categories text[]) as $$
  select f.code,
         case when f.race = 'SUPERHERO' then f.count else coalesce(n.bibs, 0) end,
         case when f.race = 'SUPERHERO' then f.count else coalesce(n.expo, 0) end,
         case when f.race = 'SUPERHERO' then 0 else coalesce(n.corp, 0) end,
         array[kit_bib_race_name(f.race)]
  from kit_bib_file_fills f
  left join lateral (
    select count(*)::int bibs,
           (count(*) filter (where r.kit_channel is distinct from 'corporate'))::int expo,
           (count(*) filter (where r.kit_channel = 'corporate'))::int corp
    from registrations r
    where r.event_id = p_event_id and r.payment_status = 'paid' and r.bib_number ~ '^\d{1,9}$'
      and (case when r.bib_number ~ '^\d{1,9}$' then r.bib_number::int end) between f.first_bib and f.last_bib
  ) n on f.race <> 'SUPERHERO'
  where f.event_id = p_event_id
  order by substring(f.code from '^F([A-Z])-'), substring(f.code from '-(\d+)$')::int
$$ language sql stable;

-- The BIBs not in a file yet, per race (only races with some), and SUPERHERO always: paid children − filled.
create or replace function kit_bib_unfiled(p_event_id uuid) returns table (race text, n int) as $$
  select x.race, x.n from (
    select kit_bib_race_name(case when r.bib_number ~ '^[37]\d{4}$' then left(r.bib_number, 1)
                                  else tc.bib_prefix end) race,
           count(*)::int n
    from registrations r join ticket_categories tc on tc.id = r.ticket_category_id
    where r.event_id = p_event_id and r.payment_status = 'paid' and r.bib_number ~ '^\d{1,9}$'
      and not exists (select 1 from kit_bib_file_fills f
                      where f.event_id = p_event_id and f.race <> 'SUPERHERO'
                        and (case when r.bib_number ~ '^\d{1,9}$' then r.bib_number::int end)
                            between f.first_bib and f.last_bib)
    group by 1
    union all
    select 'SUPERHERO', greatest(
      (select count(*) from registrations r
       where r.event_id = p_event_id and r.payment_status = 'paid' and r.bib_number = 'SUPERHERO')
      - coalesce((select sum(f.count) from kit_bib_file_fills f where f.event_id = p_event_id and f.race = 'SUPERHERO'), 0),
      0)::int
  ) x
  where x.race is not null
  order by coalesce(array_position(array['42K', '21K', '10K', '6K', 'Other', 'SUPERHERO'], x.race), 99), x.race
$$ language sql stable;

-- SUPERHERO BIBs given out from a file: order lines naming it, and corporate box lines taken from it.
create or replace function kit_hero_used(p_event_id uuid, p_code text) returns int as $$
  select ((select count(*) from kit_order_lines l join kit_orders o on o.id = l.order_id
           where o.event_id = p_event_id and l.kind = 'superhero' and l.status <> 'cancelled'
             and l.bin_code = upper(trim(coalesce(p_code, ''))))
        + (select coalesce(sum(l.qty), 0) from kit_box_lines l join kit_boxes b on b.id = l.box_id
           where b.event_id = p_event_id and l.how = 'file' and l.folder = upper(trim(coalesce(p_code, '')))))::int
$$ language sql stable;

-- The SUPERHERO file a new line names (choice I): the first, by series then number, with BIBs left; else NO-FILE.
create or replace function kit_hero_file(p_event_id uuid) returns text as $$
  select coalesce((
    select f.code from kit_bib_file_fills f
    where f.event_id = p_event_id and f.race = 'SUPERHERO' and f.count - kit_hero_used(p_event_id, f.code) > 0
    order by substring(f.code from '^F([A-Z])-'), substring(f.code from '-(\d+)$')::int
    limit 1), 'NO-FILE')
$$ language sql stable;

-- SUPERHERO BIBs on hand (choice M): filled in SUPERHERO files − picked from them (or with no file) − packed.
create or replace function kit_hero_on_hand(p_event_id uuid) returns int as $$
  select greatest(
    coalesce((select sum(f.count) from kit_bib_file_fills f where f.event_id = p_event_id and f.race = 'SUPERHERO'), 0)
    - (select count(*) from kit_order_lines l join kit_orders o on o.id = l.order_id
       where o.event_id = p_event_id and l.kind = 'superhero' and l.status <> 'cancelled'
         and (l.picked_at is not null or l.status = 'done')
         and (l.bin_code = 'NO-FILE'
              or exists (select 1 from kit_bib_file_fills f
                         where f.event_id = p_event_id and f.code = l.bin_code and f.race = 'SUPERHERO')))
    - (select coalesce(sum(l.qty), 0) from kit_box_lines l join kit_boxes b on b.id = l.box_id
       where b.event_id = p_event_id and l.how = 'file'),
    0)::int
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 5. Fill a file (choices B, C, E)
-- ---------------------------------------------------------------------------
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
    return kit_corp_no(v_code || ' isn''t a file: files go up to ' || split_part(v_code, '-', 1) || '-' || v_per
      || ' (' || v_per || ' per series)');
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

-- ---------------------------------------------------------------------------
-- 6. Put away, print, sizes (choices A, D, H)
-- ---------------------------------------------------------------------------
-- 0063's kit_stock_place: a BIB file is one of the series and filled before it goes into a BIB box (0065 choice D). (from 0063_short_codes.sql)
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
        v_box || ' isn''t a BIB file of this event (' || kit_files_per_series(p_event_id) || ' files per series)');
    end if;
    if not exists (select 1 from kit_bib_file_fills f where f.event_id = p_event_id and f.code = v_box) then
      return jsonb_build_object('ok', false, 'message', 'Fill ' || v_box || ' first: scan its first and last BIB');
    end if;
    insert into kit_bib_boxes (event_id, code) values (p_event_id, v_to) on conflict (event_id, code) do nothing;
    select bib_box into v_old_box from kit_bib_folders where event_id = p_event_id and code = v_box for update;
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
    v_old := v_b.location_id;
    v_what := v_box;
    v_res := jsonb_build_object('code', v_box, 'item', v_b.item, 'size', v_b.size, 'qtyLeft', v_b.qty_left,
                                'location', v_l.code);
  else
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
-- 0063's kit_print_send: blank BIB file labels: any file of the series (0065 choice H). (from 0063_short_codes.sql)
create or replace function kit_print_send(p_event_id uuid, p_station text, p_kind text, p_refs text[], p_actor text)
returns jsonb as $$
declare
  v_station text := upper(trim(coalesce(p_station, '')));
  v_kind text := lower(trim(coalesce(p_kind, '')));
  v_refs text[];
  v_bad text;
  v_t timestamptz := clock_timestamp();
  v_jobs jsonb := '[]';
  v_id uuid;
  v_n int := 0;
  v_ref text;
begin
  if not exists (select 1 from kit_print_stations where event_id = p_event_id and name = v_station) then
    return jsonb_build_object('ok', false, 'message',
      'Print station ' || v_station || ' isn''t set up: open the print station page on the laptop first');
  end if;
  if v_kind not in ('stock_box', 'location', 'zone', 'bib_folder', 'bib_box', 'order_box', 'manifest') then
    return jsonb_build_object('ok', false, 'message', 'Unknown label kind');
  end if;

  select coalesce(array_agg(r order by ord), '{}') into v_refs
  from (select upper(trim(x)) as r, ord from unnest(coalesce(p_refs, '{}')) with ordinality u(x, ord)) t
  where r <> '';
  if cardinality(v_refs) not between 1 and 200 then
    return jsonb_build_object('ok', false, 'message', 'Send 1 to 200 labels at a time');
  end if;

  select r into v_bad from unnest(v_refs) with ordinality u(r, ord)
  where case v_kind
    when 'stock_box' then not exists (select 1 from kit_stock_boxes b where b.event_id = p_event_id and b.code = r)
    when 'location' then not exists (select 1 from kit_locations l where l.event_id = p_event_id and l.code = r)
    when 'zone' then not exists (select 1 from kit_zones z where z.event_id = p_event_id and z.code = r)
    when 'order_box' then not exists (select 1 from kit_boxes b
                                      where b.event_id = p_event_id and b.code = r and b.kind = 'order_box')
    when 'bib_box' then kit_code_kind(r) is distinct from 'bib_box'
    when 'manifest' then not exists (select 1 from kit_manifests m join kit_boxes b on b.id = m.box_id
                                     where b.event_id = p_event_id and m.code = r)
    else not kit_bib_file_ok(p_event_id, r) end
  order by ord limit 1;
  if v_bad is not null then
    return jsonb_build_object('ok', false, 'message', 'Unknown '
      || case v_kind when 'stock_box' then 'stock box' when 'bib_folder' then 'BIB file' when 'bib_box' then 'BIB box'
                     when 'order_box' then 'order box' else v_kind end
      || ' ' || v_bad);
  end if;

  foreach v_ref in array v_refs loop
    insert into kit_print_jobs (event_id, station, kind, ref, sent_by, sent_at)
    values (p_event_id, v_station, v_kind, v_ref, p_actor, v_t + v_n * interval '1 microsecond')
    returning id into v_id;
    v_jobs := v_jobs || jsonb_build_object('id', v_id, 'ref', v_ref);
    v_n := v_n + 1;
  end loop;

  return jsonb_build_object('ok', true, 'jobs', v_jobs, 'message',
    'Sent ' || v_n || case when v_n = 1 then ' label' else ' labels' end || ' to ' || v_station);
end;
$$ language plpgsql;
-- 0046's kit_bib_folder_size_save: also refused once a file is filled (0065). (from 0046_inventory.sql)
create or replace function kit_bib_folder_size_save(p_event_id uuid, p_size int, p_admin text)
returns jsonb as $$
declare
  v_cur int;
begin
  if p_size is null or p_size not between 10 and 1000 then
    return jsonb_build_object('ok', false, 'message', 'The folder size must be between 10 and 1000');
  end if;
  -- Lock the settings row (made with today's other values if missing): a folder put away waits for this.
  insert into kit_stock_settings (event_id) values (p_event_id) on conflict (event_id) do nothing;
  select bib_folder_size into v_cur from kit_stock_settings where event_id = p_event_id for update;
  if p_size = v_cur then
    return jsonb_build_object('ok', true, 'message', 'The folder size is already ' || v_cur);
  end if;
  if exists (select 1 from kit_bib_folders where event_id = p_event_id) then
    return jsonb_build_object('ok', false, 'message',
      'BIB folders are already put away at size ' || v_cur || ': the size can''t change now');
  end if;
  if exists (select 1 from kit_bib_file_fills where event_id = p_event_id) then
    return jsonb_build_object('ok', false, 'message',
      'BIB files are filled at size ' || v_cur || ': the size can''t change now');
  end if;
  if exists (select 1 from kit_orders where event_id = p_event_id and status in ('picking', 'ready')) then
    return jsonb_build_object('ok', false, 'message', 'Expo orders are open: change the folder size when none is');
  end if;

  update kit_stock_settings set bib_folder_size = p_size, updated_by = p_admin, updated_at = now()
  where event_id = p_event_id;
  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'folder-size', 'BIB folder size ' || v_cur || ' → ' || p_size, p_admin);
  return jsonb_build_object('ok', true, 'message', 'BIB folders now hold ' || p_size || ' numbers: print the new folder labels');
end;
$$ language plpgsql;
-- 0065: the spare Other folders (0062) are gone: every file not filled yet is a spare (choice D).
create or replace function kit_other_folders_save(p_event_id uuid, p_count int, p_admin text) returns jsonb as $$
  select jsonb_build_object('ok', false, 'message', 'Spare Other folders are gone: every file not filled yet is a spare')
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 7. Orders, dispatch, the picker (choices F, I, J, O)
-- ---------------------------------------------------------------------------
-- 0063's kit_build_lines: a child's SUPERHERO BIB is a line in a SUPERHERO file; heroes_by_runner 0 (0065 choice I). (from 0063_short_codes.sql)
create or replace function kit_build_lines(p_order uuid, p_reg uuid, p_status text, p_items jsonb default null)
returns void as $$
declare
  r registrations;
  v_items jsonb;
  v_done timestamptz := case when p_status = 'done' then now() end;
  s record;
begin
  select * into r from registrations where id = p_reg;
  v_items := coalesce(p_items, kit_default_items(p_reg));
  if coalesce((v_items->>'bib')::int, 0) = 1 and r.bib_number is not null and r.bib_number <> 'SUPERHERO' then
    insert into kit_order_lines (order_id, registration_id, kind, bin_code, status, done_at)
    values (p_order, p_reg, 'bib', kit_bib_bin(p_reg), p_status, v_done);
  end if;
  for s in select upper(key) as size, value::text::int as qty
           from jsonb_each(coalesce(v_items->'tshirt', '{}'::jsonb)) loop
    insert into kit_order_lines (order_id, registration_id, kind, size, bin_code, status, done_at)
    select p_order, p_reg, 'tshirt', s.size, kit_floor_tee(s.size), p_status, v_done
    from generate_series(1, s.qty);
  end loop;
  -- 0065: one SUPERHERO line per child, in the SUPERHERO file with BIBs left (NO-FILE when none is filled).
  for i in 1 .. coalesce((v_items->>'superhero')::int, 0) loop
    insert into kit_order_lines (order_id, registration_id, kind, bin_code, status, picked_at, done_at)
    values (p_order, p_reg, 'superhero', kit_hero_file(r.event_id), p_status, v_done, v_done);
  end loop;
  update kit_orders
  set bags_by_runner = bags_by_runner || jsonb_build_object(p_reg::text, coalesce((v_items->>'bags')::int, 0)),
      heroes_by_runner = heroes_by_runner || jsonb_build_object(p_reg::text, 0)
  where id = p_order;
end;
$$ language plpgsql;
-- 0063's kit_order_edit: SUPERHERO BIBs edited like T-shirts: a done line from the file of choice I, or one cancelled (0065 choice O). (from 0063_short_codes.sql)
create or replace function kit_order_edit(p_order uuid, p_items jsonb, p_email text, p_is_admin boolean default false)
returns jsonb as $$
declare
  v_order kit_orders;
  v_task kit_tasks;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_runners uuid[];
  v_key text;
  v_reg uuid;
  v_it jsonb;
  v_msg text;
  v_size text;
  v_want int;
  v_have int;
  v_line uuid;
  v_ptask uuid;
begin
  select * into v_order from kit_orders where id = p_order for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Order not found'); end if;
  if v_order.status <> 'picking' then
    return jsonb_build_object('ok', false, 'message', 'Order ' || v_order.code || ' is ' || v_order.status || ': it can''t be edited');
  end if;
  select * into v_task from kit_tasks
  where order_id = p_order and kind = 'special' and status in ('queued', 'accepted') limit 1 for update;
  if not found or (not p_is_admin and (v_task.status <> 'accepted' or v_task.taken_by is distinct from v_email)) then
    return jsonb_build_object('ok', false, 'message', 'Take the special task first');
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'object' then
    return jsonb_build_object('ok', false, 'message', 'Bad item list');
  end if;

  select array_agg(x) into v_runners from kit_order_runners(p_order) x;
  for v_key in select jsonb_object_keys(p_items) loop
    if v_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not (v_key::uuid = any (v_runners)) then
      return jsonb_build_object('ok', false, 'message', 'Edited items for a runner who is not in this order');
    end if;
    v_msg := kit_check_items(v_key::uuid, p_items->v_key);
    if v_msg is not null then return jsonb_build_object('ok', false, 'message', v_msg); end if;
  end loop;

  begin   -- a sub-block = a savepoint: an edit that would empty the order changes nothing
    for v_key in select jsonb_object_keys(p_items) loop
      v_reg := v_key::uuid;
      v_it := p_items->v_key;

      -- BIB
      select count(*) into v_have from kit_order_lines
      where order_id = p_order and registration_id = v_reg and kind = 'bib' and status <> 'cancelled';
      v_want := coalesce((v_it->>'bib')::int, 0);
      if v_want < v_have then
        update kit_order_lines set status = 'cancelled'
        where order_id = p_order and registration_id = v_reg and kind = 'bib' and status <> 'cancelled';
      elsif v_want > v_have then
        insert into kit_order_lines (order_id, task_id, registration_id, kind, bin_code, status, picked_at, done_at)
        values (p_order, v_task.id, v_reg, 'bib', kit_bib_bin(v_reg), 'done', now(), now());
      end if;

      -- T-shirts, size by size
      for v_size in
        select upper(key) from jsonb_each(coalesce(v_it->'tshirt', '{}'::jsonb))
        union
        select size from kit_order_lines
        where order_id = p_order and registration_id = v_reg and kind = 'tshirt' and status <> 'cancelled'
      loop
        v_want := coalesce((select sum(value::text::int) from jsonb_each(coalesce(v_it->'tshirt', '{}'::jsonb))
                            where upper(key) = v_size), 0);
        select count(*) into v_have from kit_order_lines
        where order_id = p_order and registration_id = v_reg and kind = 'tshirt' and size = v_size
          and status <> 'cancelled';
        while v_have < v_want loop
          -- Insert unpicked, then mark picked: the stock trigger fires on UPDATE only.
          insert into kit_order_lines (order_id, task_id, registration_id, kind, size, bin_code, status)
          values (p_order, v_task.id, v_reg, 'tshirt', v_size, kit_floor_tee(v_size), 'pending')
          returning id into v_line;
          update kit_order_lines set picked_at = now(), status = 'done', done_at = now() where id = v_line;
          v_have := v_have + 1;
        end loop;
        while v_have > v_want loop
          select id into v_line from kit_order_lines
          where order_id = p_order and registration_id = v_reg and kind = 'tshirt' and size = v_size
            and status <> 'cancelled'
          order by (picked_at is null) desc, (status = 'pending') desc
          limit 1;
          update kit_order_lines set status = 'cancelled' where id = v_line;
          v_have := v_have - 1;
        end loop;
      end loop;

      -- 0065: the SUPERHERO BIB, a line like a T-shirt (the special-task volunteer hands it over)
      select count(*) into v_have from kit_order_lines
      where order_id = p_order and registration_id = v_reg and kind = 'superhero' and status <> 'cancelled';
      v_want := coalesce((v_it->>'superhero')::int, 0);
      while v_have < v_want loop
        insert into kit_order_lines (order_id, task_id, registration_id, kind, bin_code, status, picked_at, done_at)
        values (p_order, v_task.id, v_reg, 'superhero', kit_hero_file(v_order.event_id), 'done', now(), now());
        v_have := v_have + 1;
      end loop;
      while v_have > v_want loop
        select id into v_line from kit_order_lines
        where order_id = p_order and registration_id = v_reg and kind = 'superhero' and status <> 'cancelled'
        order by (picked_at is null) desc, (status = 'pending') desc
        limit 1;
        update kit_order_lines set status = 'cancelled' where id = v_line;
        v_have := v_have - 1;
      end loop;

      -- Bags
      update kit_orders
      set bags_by_runner = bags_by_runner || jsonb_build_object(v_key, coalesce((v_it->>'bags')::int, 0)),
          heroes_by_runner = heroes_by_runner || jsonb_build_object(v_key, 0)
      where id = p_order;
    end loop;

    if not exists (select 1 from kit_order_lines where order_id = p_order and status <> 'cancelled')
       and (select coalesce(sum(value::text::int), 0) from kit_orders o, jsonb_each(o.bags_by_runner)
            where o.id = p_order) = 0
       and (select coalesce(sum(value::text::int), 0) from kit_orders o, jsonb_each(o.heroes_by_runner)
            where o.id = p_order) = 0 then
      raise exception 'kit_order_edit:empty';
    end if;
  exception when raise_exception then
    if sqlerrm = 'kit_order_edit:empty' then
      return jsonb_build_object('ok', false, 'message', 'Nothing left in the order: cancel it instead');
    end if;
    raise;
  end;

  -- Picker tasks left with nothing to pick: cancelled, their picker freed.
  for v_ptask in
    select k.id from kit_tasks k
    where k.order_id = p_order and k.kind <> 'special' and k.status in ('queued', 'offered', 'accepted')
      and not exists (select 1 from kit_order_lines l where l.task_id = k.id and l.status <> 'cancelled')
  loop
    update kit_pickers set current_task_id = null, free_since = now() where current_task_id = v_ptask;
    update kit_tasks set status = 'cancelled', picker_id = null, offer_expires_at = null where id = v_ptask;
  end loop;

  insert into kit_log (event_id, action, detail, actor)
  values (v_order.event_id, 'order_edit', v_order.code || ' ' || p_items::text, v_email);
  perform kit_dispatch(v_order.event_id);
  return jsonb_build_object('ok', true, 'message', 'Order ' || v_order.code || ' updated');
end;
$$ language plpgsql;
-- 0060's kit_dispatch: an expo SUPERHERO task goes to BIB pickers, anyone after 90 s (0065 choice J). (from 0060_continuous_ring.sql)
create or replace function kit_dispatch(p_event_id uuid)
returns int as $$
declare
  t record;
  v_picker uuid;
  v_offers int := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('kit_dispatch:' || p_event_id::text)) then
    return 0;
  end if;

  -- Corporate: only a picker who has the item (a SUPERHERO BIB: bib). Pack first orders first.
  for t in
    select k.id, k.kind, k.queued_at, k.declined_by, k.declined_at
    from kit_tasks k join kit_orders o on o.id = k.order_id
    where o.event_id = p_event_id and k.status = 'queued' and o.status = 'picking' and o.kind = 'corporate'
    order by o.pack_first_at nulls last, k.queued_at, k.id
    for update of k skip locked
  loop
    select p.id into v_picker
    from kit_pickers p
    where p.event_id = p_event_id and p.active and p.current_task_id is null
      and not kit_battery_blocked(p_event_id, p.email)  -- 0056: under 10%, not charging
      and (case when t.kind = 'superhero' then 'bib' else t.kind end) = any (p.specialties)
      and (not (p.id = any (t.declined_by)) or t.declined_at is null
           or t.declined_at <= now() - interval '60 seconds')
    order by (p.id = any (t.declined_by)), p.free_since
    limit 1
    for update skip locked;

    if v_picker is not null then
      update kit_tasks
      set status = 'offered', picker_id = v_picker, offered_at = now(), offer_expires_at = null
      where id = t.id;
      update kit_pickers set current_task_id = t.id where id = v_picker;
      v_offers := v_offers + 1;
    end if;
  end loop;

  -- Expo: as 0038; a SUPERHERO task counts as a BIB task (0065).
  for t in
    select k.id, k.kind, k.queued_at, k.declined_by, k.declined_at
    from kit_tasks k join kit_orders o on o.id = k.order_id
    where o.event_id = p_event_id and k.status = 'queued' and o.status = 'picking' and o.kind = 'expo'
      and k.kind <> 'special'
    order by k.queued_at
    for update of k skip locked
  loop
    select p.id into v_picker
    from kit_pickers p
    where p.event_id = p_event_id and p.active and p.current_task_id is null
      and not kit_battery_blocked(p_event_id, p.email)  -- 0056: under 10%, not charging
      and ((case when t.kind = 'superhero' then 'bib' else t.kind end) = any (p.specialties) or t.queued_at < now() - interval '90 seconds')
      and (not (p.id = any (t.declined_by)) or t.declined_at is null
           or t.declined_at <= now() - interval '60 seconds')
    order by (p.id = any (t.declined_by)), ((case when t.kind = 'superhero' then 'bib' else t.kind end) = any (p.specialties)) desc, p.free_since
    limit 1
    for update skip locked;

    if v_picker is not null then
      update kit_tasks
      set status = 'offered', picker_id = v_picker, offered_at = now(), offer_expires_at = null
      where id = t.id;
      update kit_pickers set current_task_id = t.id where id = v_picker;
      v_offers := v_offers + 1;
    end if;
  end loop;

  return v_offers;
end;
$$ language plpgsql;
-- 0035's kit_task_scan: a BIB in no file yet (NO-FILE) is picked by scanning the BIB itself (0065 choice F). (from 0035_task_scan.sql)
create or replace function kit_task_scan(p_task uuid, p_code text, p_email text)
returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_task kit_tasks;
  v_mine boolean;
  v_order kit_orders;
  v_label text;           -- this order's pigeonhole
  v_bin text;             -- the scanned bin, when it is one of this task's
  v_left int;
  v_size text;
  v_line kit_order_lines;
  v_res jsonb;
begin
  -- Locked for the whole scan: two scans of one task never interleave.
  select * into v_task from kit_tasks where id = p_task for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Task not found'); end if;
  v_mine := coalesce(
    (select email from kit_pickers where id = v_task.picker_id) = lower(trim(coalesce(p_email, ''))), false);
  select * into v_order from kit_orders where id = v_task.order_id;
  select label into v_label from kit_pigeonholes where id = v_order.pigeonhole_id;

  -- The pigeonhole read again after the task finished (the camera still sees it).
  if v_task.status = 'done' and v_mine and v_code = upper(v_label) then
    return jsonb_build_object('ok', true, 'result', 'done', 'message', 'Task done',
      'hint', 'It is in pigeonhole ' || v_label || '.');
  end if;
  if v_task.status <> 'accepted' or not v_mine then
    return jsonb_build_object('ok', false, 'message', 'Accept the task first');
  end if;

  -- 1. This order's pigeonhole
  if v_code = upper(v_label) then
    select count(*) into v_left from kit_order_lines
    where task_id = p_task and status = 'pending' and picked_at is null;
    if v_left > 0 then
      return jsonb_build_object('ok', false, 'result', 'not-all-picked', 'message', 'Pick everything first',
        'hint', v_left || ' still to pick. Then scan ' || v_label || ' again.');
    end if;
    v_res := kit_put_away(p_task, v_label, p_email);
    if not coalesce((v_res->>'ok')::boolean, false) then
      return jsonb_build_object('ok', false, 'message', v_res->>'message');
    end if;
    return jsonb_build_object('ok', true, 'result', 'done', 'message', 'Task done',
      'hint', 'Dropped in pigeonhole ' || v_label || '. The next task comes to this screen.',
      'orderReady', coalesce((v_res->>'orderReady')::boolean, false));
  end if;

  -- 2. A bin of this task
  select bin_code into v_bin from kit_order_lines
  where task_id = p_task and status = 'pending' and upper(bin_code) = v_code
  limit 1;
  if v_bin is not null then
    select count(*) filter (where picked_at is null), max(size) into v_left, v_size
    from kit_order_lines where task_id = p_task and status = 'pending' and bin_code = v_bin;
    if v_left = 0 then
      return jsonb_build_object('ok', false, 'result', 'already', 'message', 'Bin ' || v_bin || ' is already picked',
        'hint', 'Nothing more to take from it.');
    end if;
    update kit_order_lines set opened_at = coalesce(opened_at, now())
    where task_id = p_task and status = 'pending' and bin_code = v_bin and picked_at is null;
    if v_task.kind = 'bib' then
      return jsonb_build_object('ok', true, 'result', 'opened', 'message', 'Bin ' || v_bin || ' open',
        'hint', 'Now scan each BIB as you take it.');
    end if;
    -- T-shirts and packs: the bin label is the check, so it picks what this task needs from the bin.
    update kit_order_lines set picked_at = now()
    where task_id = p_task and status = 'pending' and bin_code = v_bin and picked_at is null;
    return jsonb_build_object('ok', true, 'result', 'picked', 'message',
      'Picked ' || v_left
        || case when v_task.kind = 'tshirt' then ' × size ' || coalesce(v_size, '?')
                when v_left = 1 then ' pack' else ' packs' end
        || ' from ' || v_bin);
  end if;

  -- 3. A BIB of this task
  if v_task.kind = 'bib' then
    select l.* into v_line
    from kit_order_lines l join registrations r on r.id = l.registration_id
    where l.task_id = p_task and l.kind = 'bib' and l.status = 'pending' and upper(r.bib_number) = v_code
    limit 1;
    if found then
      if v_line.picked_at is not null then
        return jsonb_build_object('ok', false, 'result', 'already', 'message', 'BIB ' || v_code || ' is already picked',
          'hint', 'Carry on with the next step.');
      end if;
      if v_line.opened_at is null and v_line.bin_code <> 'NO-FILE' then
        return jsonb_build_object('ok', false, 'result', 'bin-first', 'message', 'Scan the bin label first',
          'hint', 'Bin ' || v_line.bin_code || ', then BIB ' || v_code || '.');
      end if;
      update kit_order_lines set picked_at = now() where id = v_line.id;
      return jsonb_build_object('ok', true, 'result', 'bib', 'message', 'BIB ' || v_code || ' picked');
    end if;
  end if;

  -- 4. Another pigeonhole of this event
  if exists (select 1 from kit_pigeonholes where event_id = v_order.event_id and upper(label) = v_code) then
    return jsonb_build_object('ok', false, 'result', 'wrong-pigeonhole', 'message', 'Wrong pigeonhole: ' || v_code,
      'hint', 'This task goes in ' || v_label || '.');
  end if;

  -- 5. Anything else
  if v_task.kind = 'bib' and exists (
    select 1 from kit_order_lines where task_id = p_task and status = 'pending'
      and (opened_at is not null or bin_code = 'NO-FILE')
  ) then
    return jsonb_build_object('ok', false, 'result', 'wrong-bib', 'message', 'Wrong BIB: ' || v_code,
      'hint', 'It isn''t in this order. Put it back.');
  end if;
  return jsonb_build_object('ok', false, 'result', 'wrong-bin', 'message', 'Wrong bin: ' || v_code,
    'hint', 'It isn''t in this task. Put back anything you took from it.');
end;
$$ language plpgsql;
-- 0065: the expo SUPERHERO task (choice J): the SUPERHERO file, then the SUPERHERO BIB once per child; any SUPERHERO
-- file is accepted and recorded on the lines; with no file filled (NO-FILE) the BIB is scanned straight away.
-- The pigeonhole is handled by kit_task_scan (kit_expo_scan sends it there).
create or replace function kit_expo_hero_scan(p_task uuid, p_code text, p_email text)
returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_task kit_tasks;
  v_order kit_orders;
  v_label text;
  v_learned text;
  v_line uuid;
  v_bin text;
  v_done int;
  v_all int;
begin
  select * into v_task from kit_tasks where id = p_task for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Task not found'); end if;
  if v_task.status <> 'accepted'
     or not coalesce((select email from kit_pickers where id = v_task.picker_id) = lower(trim(coalesce(p_email, ''))), false) then
    return jsonb_build_object('ok', false, 'message', 'Accept the task first');
  end if;
  select * into v_order from kit_orders where id = v_task.order_id;
  select label into v_label from kit_pigeonholes where id = v_order.pigeonhole_id;

  -- A file: a SUPERHERO file opens (the lines move to it); any other file is the wrong one.
  if kit_code_kind(v_code) = 'bib_file' then
    if exists (select 1 from kit_bib_file_fills f
               where f.event_id = v_order.event_id and f.code = v_code and f.race = 'SUPERHERO') then
      update kit_order_lines set bin_code = v_code, opened_at = now()
      where task_id = p_task and status = 'pending' and picked_at is null;
      return jsonb_build_object('ok', true, 'result', 'opened', 'message', 'File ' || v_code || ' open',
        'hint', 'Now scan the SUPERHERO BIB once for each child.');
    end if;
    return jsonb_build_object('ok', false, 'result', 'wrong-file', 'message', 'Wrong file: ' || v_code,
      'hint', 'SUPERHERO BIBs are in a SUPERHERO file.');
  end if;
  if kit_code_kind(v_code) = 'pigeonhole' then
    return jsonb_build_object('ok', false, 'result', 'wrong-pigeonhole', 'message', 'Wrong pigeonhole: ' || v_code,
      'hint', 'This task goes in ' || v_label || '.');
  end if;
  if kit_code_kind(v_code) is not null or kit_old_code(v_code) then
    return jsonb_build_object('ok', false, 'result', 'wrong-file', 'message', 'Wrong file: ' || v_code,
      'hint', 'Scan the label on the SUPERHERO file.');
  end if;

  -- The SUPERHERO BIB: the event's common code.
  v_learned := kit_hero_code(v_order.event_id);
  if v_learned is null then
    return jsonb_build_object('ok', false, 'result', 'no-hero-code',
      'message', 'The SUPERHERO BIB code isn''t learned: an admin learns it on Inventory → Items',
      'hint', 'Tell the supervisor.');
  end if;
  if v_code <> v_learned then
    return jsonb_build_object('ok', false, 'result', 'wrong-hero', 'message', 'That isn''t the SUPERHERO BIB',
      'hint', 'Put it back.');
  end if;

  select id into v_line from kit_order_lines
  where task_id = p_task and status = 'pending' and picked_at is null
    and (opened_at is not null or bin_code = 'NO-FILE')
  order by id limit 1 for update;
  if v_line is null then
    select bin_code into v_bin from kit_order_lines
    where task_id = p_task and status = 'pending' and picked_at is null
    order by id limit 1;
    if v_bin is not null then
      return jsonb_build_object('ok', false, 'result', 'bin-first', 'message', 'Scan file ' || v_bin || ' first',
        'hint', 'File ' || v_bin || ', then the SUPERHERO BIB.');
    end if;
    return jsonb_build_object('ok', false, 'result', 'already', 'message', 'All SUPERHERO BIBs are picked',
      'hint', 'Scan pigeonhole ' || v_label || '.');
  end if;
  update kit_order_lines set picked_at = now(), opened_at = coalesce(opened_at, now()) where id = v_line;

  select count(*) filter (where picked_at is not null), count(*) into v_done, v_all
  from kit_order_lines where task_id = p_task and status = 'pending';
  return jsonb_build_object('ok', true, 'result', 'hero',
    'message', 'SUPERHERO BIB ' || v_done || ' of ' || v_all || ' picked',
    'hint', case when v_done = v_all then 'All picked: scan pigeonhole ' || v_label || '.'
                 else 'Next: another SUPERHERO BIB' end);
end;
$$ language plpgsql;

-- 0063's kit_expo_scan: a SUPERHERO task goes to kit_expo_hero_scan (0065 choice J). (from 0063_short_codes.sql)
create or replace function kit_expo_scan(p_task uuid, p_code text, p_email text)
returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_task kit_tasks;
  v_mine boolean;
  v_order kit_orders;
  v_label text;
  v_size text;
  v_line uuid;
  v_done int;
  v_all int;
  v_next text;
begin
  select * into v_task from kit_tasks where id = p_task for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Task not found'); end if;
  select * into v_order from kit_orders where id = v_task.order_id;
  if exists (select 1 from kit_pigeonholes where event_id = v_order.event_id and upper(label) = v_code) then
    return kit_task_scan(p_task, p_code, p_email);
  end if;
  if v_task.kind = 'superhero' then
    return kit_expo_hero_scan(p_task, p_code, p_email);
  end if;
  if v_task.kind <> 'tshirt' then
    return kit_task_scan(p_task, p_code, p_email);
  end if;
  v_mine := coalesce(
    (select email from kit_pickers where id = v_task.picker_id) = lower(trim(coalesce(p_email, ''))), false);
  if v_task.status <> 'accepted' or not v_mine then
    return jsonb_build_object('ok', false, 'message', 'Accept the task first');
  end if;
  select label into v_label from kit_pigeonholes where id = v_order.pigeonhole_id;

  if kit_code_kind(v_code) = 'floor_box' then
    return jsonb_build_object('ok', false, 'result', 'bin-label', 'message', 'Scan the shirt''s QR, not the bin label',
      'hint', 'Each shirt has a QR on its tag.');
  end if;

  select size into v_size from kit_tshirt_codes where event_id = v_order.event_id and code = v_code;
  if v_size is null then
    return jsonb_build_object('ok', false, 'result', 'unknown-shirt',
      'message', 'Unknown T-shirt code: learn it in Stock & desks', 'hint', 'Put it back and tell the supervisor.');
  end if;

  select id into v_line from kit_order_lines
  where task_id = p_task and status = 'pending' and picked_at is null and size = v_size
  order by id limit 1 for update;
  if v_line is null then
    return jsonb_build_object('ok', false, 'result', 'not-needed', 'message', 'This order needs no more size ' || v_size,
      'hint', 'Put it back.');
  end if;
  -- The 0037 trigger takes it off TS-<size>.
  update kit_order_lines set picked_at = now(), opened_at = coalesce(opened_at, now()) where id = v_line;

  select count(*) filter (where picked_at is not null), count(*) into v_done, v_all
  from kit_order_lines where task_id = p_task and status = 'pending' and size = v_size;
  select size into v_next from kit_order_lines
  where task_id = p_task and status = 'pending' and picked_at is null
  order by (size = v_size) desc, kit_size_rank(size) limit 1;

  return jsonb_build_object('ok', true, 'result', 'shirt', 'size', v_size,
    'message', 'Size ' || v_size || ': ' || v_done || ' of ' || v_all || ' picked',
    'hint', case when v_next is null then 'All picked: scan pigeonhole ' || v_label || '.'
                 when v_next = v_size then 'Next: another size ' || v_size
                 else 'Next: size ' || v_next end);
end;
$$ language plpgsql;
-- ---------------------------------------------------------------------------
-- 8. The desk and the numbers (choices K, M)
-- ---------------------------------------------------------------------------
-- 0063's kit_expo_handover: pigeonhole, kit stack, runner's QR: the SUPERHERO inputs are ignored and KID- stacks are gone (0065 choice K). (from 0063_short_codes.sql)
create or replace function kit_expo_handover(
  p_event_id uuid, p_code text, p_bag_code text, p_bags int, p_hero_code text, p_heroes int,
  p_runner_code text, p_admin text
) returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_bag text := upper(trim(coalesce(p_bag_code, '')));
  v_hero text := upper(trim(coalesce(p_hero_code, '')));
  v_runner text := upper(trim(coalesce(p_runner_code, '')));
  v_order kit_orders;
  v_box text;
  v_bags int;
  v_heroes int;
  v_all uuid[];
  v_left int;
  v_hleft int;
  v_res jsonb;
begin
  select o.* into v_order
  from kit_orders o left join kit_pigeonholes h on h.id = o.pigeonhole_id
  where o.event_id = p_event_id and o.kind = 'expo' and o.status in ('picking', 'ready')
    and (o.code = v_code or upper(h.label) = v_code)
  order by o.created_at desc limit 1
  for update of o;
  if not found then
    return jsonb_build_object('ok', false, 'result', 'no-order', 'message', 'No open order for ' || v_code);
  end if;
  if v_order.status <> 'ready' then
    return jsonb_build_object('ok', false, 'result', 'not-ready',
      'message', 'Order ' || v_order.code || ' is not ready yet: '
        || case when exists (select 1 from kit_tasks where order_id = v_order.id and kind = 'special'
                             and status in ('queued', 'accepted'))
                then 'waiting on the special task' else 'still being picked' end);
  end if;

  v_box := kit_desk_stack(v_order.station);
  select coalesce(sum(value::text::int), 0) into v_bags from jsonb_each(v_order.bags_by_runner);
  v_heroes := 0;   -- 0065: SUPERHERO BIBs are order lines picked from files; p_hero_code and p_heroes are ignored
  select coalesce(array_agg(x), '{}') into v_all from kit_order_runners(v_order.id) x;

  if v_bags > 0 and v_bag <> v_box then
    return jsonb_build_object('ok', false, 'result', 'wrong-bag',
      'message', case when v_bag = '' then 'Scan the bag box ' || v_box else 'Wrong bag box: ' || v_bag end,
      'hint', 'Bags for this desk come from ' || v_box || '.');
  end if;
  if coalesce(p_bags, 0) <> v_bags then
    return jsonb_build_object('ok', false, 'result', 'bag-count',
      'message', 'This order needs ' || v_bags || case when v_bags = 1 then ' bag' else ' bags' end
        || ', not ' || coalesce(p_bags, 0),
      'hint', 'Scan ' || v_box || ' once for each bag you hand over.');
  end if;

  -- The runner's QR: needed whenever the order hands over anything (a child alone included).
  if (v_bags > 0 or v_heroes > 0
      or exists (select 1 from kit_order_lines where order_id = v_order.id and status <> 'cancelled'))
     and (v_runner = '' or not exists (
       select 1 from registrations r left join registration_groups g on g.id = r.group_id
       where r.id = any (v_all) and (upper(r.registration_code) = v_runner or upper(g.booking_code) = v_runner)
     )) then
    return jsonb_build_object('ok', false, 'result', 'wrong-runner',
      'message', case when v_runner = '' then 'Scan the runner''s QR' else 'Not a runner of ' || v_order.code || ': ' || v_runner end,
      'hint', 'Scan the QR on the runner''s ticket (or their booking).');
  end if;

  -- The bags: one done pack line per bag, taken off the bag box.
  insert into kit_order_lines (order_id, registration_id, kind, bin_code, status, picked_at, done_at)
  select v_order.id, e.key::uuid, 'pack', v_box, 'done', now(), now()
  from jsonb_each(v_order.bags_by_runner) e, generate_series(1, e.value::text::int);
  if v_bags > 0 then
    v_left := kit_stock_adjust(p_event_id, v_box, -v_bags, p_admin);
  end if;

  v_res := kit_fulfil_order(p_event_id, v_order.code, null, p_admin);
  if not coalesce((v_res->>'ok')::boolean, false) then
    raise exception 'kit_expo_handover: fulfil refused %: %', v_order.code, v_res->>'message';
  end if;

  return jsonb_build_object('ok', true, 'result', 'done', 'message', 'Handed over ' || v_order.code,
    'code', v_order.code, 'bags', v_bags, 'bagsLeft', v_left, 'heroes', v_heroes, 'heroesLeft', v_hleft,
    'registrationIds', to_jsonb(v_all));
end;
$$ language plpgsql;
-- 0063's kit_expo_stock: SUPERHERO: on hand from the files, open = SUPERHERO lines not picked yet (0065 choice M). (from 0063_short_codes.sql)
create or replace function kit_expo_stock(p_event_id uuid, p_item text, p_size text)
returns jsonb as $$
  with v as (
    select
      case p_item
        when 'tshirt' then (select coalesce(sum(count), 0) from kit_stock
                            where event_id = p_event_id and code = kit_floor_tee(coalesce(p_size, '')))
        when 'kit' then (select coalesce(sum(count), 0) from kit_stock where event_id = p_event_id and kind = 'bag')
        when 'superhero' then kit_hero_on_hand(p_event_id)
        else 0 end::int floor,
      (select coalesce(sum(b.qty_left), 0) from kit_stock_boxes b
       where b.event_id = p_event_id and b.item = p_item
         and b.size is not distinct from case when p_item = 'tshirt' then upper(p_size) end
         and b.status = 'stock' and b.location_id is not null
         and (b.for_expo or not kit_corp_packing(p_event_id)))::int boxes,
      case p_item
        when 'tshirt' then (select count(*) from kit_order_lines l join kit_orders o on o.id = l.order_id
                            where o.event_id = p_event_id and o.kind = 'expo' and o.status in ('picking', 'ready')
                              and l.kind = 'tshirt' and l.size = upper(p_size) and l.status = 'pending'
                              and l.picked_at is null)
        when 'kit' then (select coalesce(sum(e.value::text::int), 0) from kit_orders o, jsonb_each(o.bags_by_runner) e
                         where o.event_id = p_event_id and o.kind = 'expo' and o.status in ('picking', 'ready'))
        when 'superhero' then (select count(*) from kit_order_lines l join kit_orders o on o.id = l.order_id
                               where o.event_id = p_event_id and o.kind = 'expo' and o.status in ('picking', 'ready')
                                 and l.kind = 'superhero' and l.status = 'pending' and l.picked_at is null)
        else 0 end::int open,
      kit_expo_held(p_event_id, p_item, p_size) held
  )
  select jsonb_build_object('floor', floor, 'boxes', boxes, 'open', open, 'held', held,
                            'free', greatest(floor + boxes - open - held, 0))
  from v
$$ language sql stable;
-- ---------------------------------------------------------------------------
-- 9. Corporate (choice N)
-- ---------------------------------------------------------------------------
-- 0063's kit_corp_sources: a SUPERHERO task lists the SUPERHERO files with BIBs left (0065 choice N). (from 0063_short_codes.sql)
create or replace function kit_corp_sources(p_task uuid) returns jsonb as $$
declare
  v_task kit_tasks;
  v_order kit_orders;
  s record;
  b record;
  v_left int;
  v_sum int;
  v_whole jsonb;
  v_part jsonb;
  v_taken uuid[];
  v_sizes jsonb := '[]';
  v_bib jsonb := '[]';
begin
  select * into v_task from kit_tasks where id = p_task;
  if not found then return jsonb_build_object('sizes', '[]'::jsonb, 'bib', '[]'::jsonb); end if;
  select * into v_order from kit_orders where id = v_task.order_id;

  if v_task.kind = 'bib' then
    select coalesce(jsonb_agg(jsonb_build_object('from', runs.lo, 'to', runs.hi, 'count', runs.n,
             'folder', runs.folder, 'box', f.bib_box, 'location', l.code) order by runs.lo), '[]')
    into v_bib
    from (select folder, min(bib) lo, max(bib) hi, count(*) n
          from (select u.bib, u.folder, u.bib - row_number() over (partition by u.folder order by u.bib) grp
                from (select o.bib, kit_bib_bin(o.registration_id) folder
                      from kit_corp_bibs(v_order.id) o
                      where not exists (select 1 from kit_box_lines x join kit_boxes bx on bx.id = x.box_id
                                        where bx.order_id = v_order.id and x.how = 'bib'
                                          and o.bib between x.bib_from and x.bib_to)) u) g
          group by folder, grp) runs
    left join kit_bib_folders f on f.event_id = v_order.event_id and f.code = runs.folder
    left join kit_bib_boxes bb on bb.event_id = f.event_id and bb.code = f.bib_box
    left join kit_locations l on l.id = coalesce(bb.location_id, f.location_id);
    return jsonb_build_object('sizes', '[]'::jsonb, 'bib', v_bib);
  end if;

  -- 0065: SUPERHERO BIBs come from the SUPERHERO files.
  if v_task.kind = 'superhero' then
    return jsonb_build_object('sizes', '[]'::jsonb, 'bib', '[]'::jsonb,
      'due', kit_corp_due(v_order.id, 'superhero', null), 'packed', kit_corp_packed(v_order.id, 'superhero', null),
      'files', coalesce((
        select jsonb_agg(jsonb_build_object('code', x.code, 'left', x.left_n, 'box', x.bib_box, 'location', x.loc)
                         order by x.letter, x.num)
        from (select f.code, f.count - kit_hero_used(f.event_id, f.code) left_n, bf.bib_box, l.code loc,
                     substring(f.code from '^F([A-Z])-') letter, substring(f.code from '-(\d+)$')::int num
              from kit_bib_file_fills f
              left join kit_bib_folders bf on bf.event_id = f.event_id and bf.code = f.code
              left join kit_bib_boxes bb on bb.event_id = bf.event_id and bb.code = bf.bib_box
              left join kit_locations l on l.id = coalesce(bb.location_id, bf.location_id)
              where f.event_id = v_order.event_id and f.race = 'SUPERHERO') x
        where x.left_n > 0), '[]'::jsonb));
  end if;

  for s in
    select n.size, sum(n.qty)::int due from kit_order_needs n
    where n.order_id = v_order.id and n.item = v_task.kind
    group by n.size order by kit_size_rank(n.size)
  loop
    v_left := s.due - kit_corp_packed(v_order.id, v_task.kind, s.size);
    v_sum := 0; v_whole := '[]'; v_part := null; v_taken := '{}';
    if v_left > 0 then
      for b in
        select sb.id, sb.code, sb.qty_left, l.name
        from kit_stock_boxes sb join kit_locations l on l.id = sb.location_id
        where sb.event_id = v_order.event_id and sb.item = v_task.kind and sb.size is not distinct from s.size
          and sb.status = 'stock' and not sb.for_expo and sb.qty_left between 1 and v_left
          and not exists (select 1 from kit_box_lines x where x.stock_box_id = sb.id)
        order by sb.put_away_at desc nulls last, sb.code desc
      loop
        if v_sum + b.qty_left <= v_left then
          v_whole := v_whole || jsonb_build_object('code', b.code, 'qtyLeft', b.qty_left, 'location', b.name);
          v_sum := v_sum + b.qty_left;
          v_taken := v_taken || b.id;
        end if;
        exit when v_sum = v_left;
      end loop;
      if v_sum < v_left then
        select jsonb_build_object('code', sb.code, 'qtyLeft', sb.qty_left, 'location', l.name, 'open', o.opened)
        into v_part
        from kit_stock_boxes sb join kit_locations l on l.id = sb.location_id
        cross join lateral (select exists (select 1 from kit_box_lines x where x.stock_box_id = sb.id) opened) o
        where sb.event_id = v_order.event_id and sb.item = v_task.kind and sb.size is not distinct from s.size
          and sb.status = 'stock' and not sb.for_expo and sb.qty_left > 0 and not (sb.id = any (v_taken))
        order by o.opened desc, (sb.qty_left >= v_left - v_sum) desc, sb.put_away_at desc nulls last, sb.code desc
        limit 1;
      end if;
    end if;
    v_sizes := v_sizes || jsonb_build_object('size', s.size, 'due', s.due, 'left', greatest(v_left, 0),
      'whole', v_whole, 'part', v_part);
  end loop;
  return jsonb_build_object('sizes', v_sizes, 'bib', v_bib);
end;
$$ language plpgsql stable;
-- 0063's kit_corp_bib: the run comes from a filled file; BIBs in no file can't be packed yet (0065 choice F). (from 0063_short_codes.sql)
create or replace function kit_corp_bib(
  p_task uuid, p_folder text, p_first text, p_last text, p_count int, p_email text
) returns jsonb as $$
declare
  v_msg text;
  v_task kit_tasks;
  v_order kit_orders;
  v_box kit_boxes;
  v_folder text := upper(trim(coalesce(p_folder, '')));
  v_first text := trim(coalesce(p_first, ''));
  v_last text := trim(coalesce(p_last, ''));
  v_lo int; v_hi int;
  v_a int; v_b int;
  v_n int;
  v_gap int;
  v_box_no int;
  v_count int;
begin
  v_msg := kit_corp_check(p_task, p_email);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_task from kit_tasks where id = p_task;
  if v_task.kind <> 'bib' then return kit_corp_no('This task isn''t BIBs'); end if;
  v_msg := kit_corp_fill_check(p_task);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_order from kit_orders where id = v_task.order_id;
  select * into v_box from kit_boxes where task_id = p_task and status = 'open' order by box_no desc limit 1;

  if v_folder = 'NO-FILE' then
    return kit_corp_no('These BIBs aren''t in a file yet: fill their file first');
  end if;
  if not kit_bib_file_ok(v_order.event_id, v_folder) then
    return kit_corp_no('Unknown BIB file ' || v_folder);
  end if;
  select f.first_bib, f.last_bib into v_lo, v_hi from kit_bib_file_fills f
  where f.event_id = v_order.event_id and f.code = v_folder;
  if v_lo is null then return kit_corp_no(v_folder || ' holds no BIBs: fill it first'); end if;
  if v_first !~ '^\d{1,9}$' or v_last !~ '^\d{1,9}$' then return kit_corp_no('Scan the BIB barcode'); end if;
  foreach v_n in array array[v_first::int, v_last::int] loop
    if v_n not between v_lo and v_hi then
      return kit_corp_no('BIB ' || v_n || ' isn''t in file ' || v_folder);
    end if;
  end loop;
  foreach v_n in array array[v_first::int, v_last::int] loop
    if not exists (select 1 from kit_corp_bibs(v_order.id) o where o.bib = v_n) then
      return kit_corp_no('BIB ' || v_n || ' isn''t in this order');
    end if;
  end loop;
  v_a := least(v_first::int, v_last::int);
  v_b := greatest(v_first::int, v_last::int);
  select min(g) into v_gap from generate_series(v_a, v_b) g
  where not exists (select 1 from kit_corp_bibs(v_order.id) o where o.bib = g);
  if v_gap is not null then
    return kit_corp_no(v_a || ' and ' || v_b || ' aren''t one run: BIB ' || v_gap || ' isn''t in this order');
  end if;
  select greatest(v_a, x.bib_from), bx.box_no into v_n, v_box_no
  from kit_box_lines x join kit_boxes bx on bx.id = x.box_id
  where bx.order_id = v_order.id and x.how = 'bib' and x.bib_from <= v_b and x.bib_to >= v_a
  order by 1 limit 1;
  if v_n is not null then
    return kit_corp_no('BIB ' || v_n || ' is already packed (box ' || v_box_no || ')');
  end if;

  v_count := v_b - v_a + 1;
  if p_count is null then
    return jsonb_build_object('ok', true, 'result', 'count', 'count', v_count, 'from', v_a, 'to', v_b,
      'message', 'BIB ' || v_a || '–' || v_b || ': ' || v_count || ' BIBs. Count them and type the number');
  end if;
  if p_count <> v_count then
    return kit_corp_no('That run holds ' || v_count || ' BIBs, you typed ' || p_count || ': count again');
  end if;

  insert into kit_box_lines (box_id, item, qty, how, bib_from, bib_to, folder, added_by)
  values (v_box.id, 'bib', v_count, 'bib', v_a, v_b, v_folder, p_email);
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (v_order.event_id, v_box.code, 'box-bib', v_folder || ' · ' || v_a || '–' || v_b || ' (' || v_count || ')', p_email);
  return jsonb_build_object('ok', true, 'result', 'added', 'message',
    '+' || v_count || ' BIBs (' || v_a || '–' || v_b || '): '
    || kit_n(kit_corp_packed(v_order.id, 'bib', null)) || ' of ' || kit_n(kit_corp_due(v_order.id, 'bib', null)) || ' packed');
end;
$$ language plpgsql;
-- 0065: a corporate SUPERHERO BIB (choice N): scan the SUPERHERO file, then the SUPERHERO BIB, once per child; each
-- scan is one box line (how = 'file', folder = the file). A file's typed count never refuses a pick (choice I).
create or replace function kit_corp_hero(p_task uuid, p_file text, p_code text, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_task kit_tasks;
  v_order kit_orders;
  v_box kit_boxes;
  v_file text := upper(trim(coalesce(p_file, '')));
  v_code text := upper(trim(coalesce(p_code, '')));
  v_learned text;
  v_due int;
  v_packed int;
begin
  v_msg := kit_corp_check(p_task, p_email);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_task from kit_tasks where id = p_task;
  if v_task.kind <> 'superhero' then return kit_corp_no('This task isn''t SUPERHERO BIBs'); end if;
  v_msg := kit_corp_fill_check(p_task);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_order from kit_orders where id = v_task.order_id;
  select * into v_box from kit_boxes where task_id = p_task and status = 'open' order by box_no desc limit 1;

  if not exists (select 1 from kit_bib_file_fills f
                 where f.event_id = v_order.event_id and f.code = v_file and f.race = 'SUPERHERO') then
    return kit_corp_no(v_file || ' isn''t a SUPERHERO file: scan the one you take from');
  end if;
  v_learned := kit_hero_code(v_order.event_id);
  if v_learned is null then
    return kit_corp_no('The SUPERHERO BIB code isn''t learned: an admin learns it on Inventory → Items');
  end if;
  if v_code <> v_learned then return kit_corp_no('That isn''t the SUPERHERO BIB'); end if;
  v_due := kit_corp_due(v_order.id, 'superhero', null);
  v_packed := kit_corp_packed(v_order.id, 'superhero', null);
  if v_packed >= v_due then return kit_corp_no('No more SUPERHERO BIBs are due'); end if;

  insert into kit_box_lines (box_id, item, qty, how, folder, added_by)
  values (v_box.id, 'superhero', 1, 'file', v_file, p_email);
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (v_order.event_id, v_box.code, 'box-hero', v_file || ' · 1 SUPERHERO BIB', p_email);
  return jsonb_build_object('ok', true, 'result', 'added', 'packed', v_packed + 1, 'due', v_due,
    'message', 'SUPERHERO BIB from ' || v_file || ': ' || (v_packed + 1) || ' of ' || v_due || ' packed');
end;
$$ language plpgsql;

-- 0047's kit_corp_undo: a SUPERHERO BIB goes back to its file (0065 choice N). (from 0047_corporate_orders.sql)
create or replace function kit_corp_undo(p_task uuid, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_box kit_boxes;
  v_line kit_box_lines;
  v_code text;
begin
  v_msg := kit_corp_check(p_task, p_email);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_box from kit_boxes where task_id = p_task and status = 'open' order by box_no desc limit 1 for update;
  if found then
    select * into v_line from kit_box_lines where box_id = v_box.id order by id desc limit 1;
  end if;
  if v_line.id is null then return kit_corp_no('Nothing to undo in this box'); end if;

  if v_line.stock_box_id is not null then
    update kit_stock_boxes
    set qty_left = qty_left + case when v_line.how = 'whole' then 0 else v_line.qty end, status = 'stock'
    where id = v_line.stock_box_id
    returning code into v_code;
  end if;
  delete from kit_box_lines where id = v_line.id;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (v_box.event_id, v_box.code, 'box-undo',
    case when v_line.how = 'bib' then v_line.bib_from || '–' || v_line.bib_to
         else kit_corp_what(v_line.item, v_line.size, v_line.qty) || ' · ' || coalesce(v_code, v_line.folder) end, p_email);
  return jsonb_build_object('ok', true, 'message', case
    when v_line.how = 'bib' then 'Undone: BIB ' || v_line.bib_from || '–' || v_line.bib_to
    else 'Undone: ' || kit_corp_what(v_line.item, v_line.size, v_line.qty) || ' back to ' || coalesce(v_code, v_line.folder) end);
end;
$$ language plpgsql;
-- ---------------------------------------------------------------------------
-- 10. Removed (choice L)
-- ---------------------------------------------------------------------------
-- 0065: KID- stacks are gone: any left is deleted and its open alerts resolved; none is made (kit_seed_stock calls this).
create or replace function kit_seed_hero_stacks(p_event_id uuid) returns int as $$
declare
  v_code text;
begin
  for v_code in
    delete from kit_stock where event_id = p_event_id and kind = 'superhero' returning code
  loop
    update kit_bin_alerts set status = 'resolved', resolved_by = 'system', resolved_at = now()
    where event_id = p_event_id and bin_code = v_code and status = 'open';
  end loop;
  return 0;
end;
$$ language plpgsql;

create or replace function kit_hero_stack_save(p_event_id uuid, p_cap int, p_admin text) returns jsonb as $$
  select jsonb_build_object('ok', false, 'message', 'SUPERHERO stacks are gone: SUPERHERO BIBs are in files')
$$ language sql stable;

-- 0063's kit_refill_box: T-shirt and kit boxes only: SUPERHERO BIBs are in files (0065 choice L). (from 0063_short_codes.sql)
create or replace function kit_refill_box(p_event_id uuid, p_box text, p_to text, p_qty int, p_email text)
returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_box, '')));
  v_to text := upper(trim(coalesce(p_to, '')));
  v_email text := lower(trim(coalesce(p_email, '')));
  b kit_stock_boxes;
  v_floor text;
  v_count int;
  v_alert boolean;
begin
  select * into b from kit_stock_boxes where event_id = p_event_id and code = v_code for update;
  if not found then return kit_corp_no('Unknown stock box ' || v_code); end if;
  if b.item not in ('tshirt', 'kit') then
    return kit_corp_no(b.code || ' holds '
      || case when b.item = 'clip' then 'Bib clip sets' else kit_inv_item_name(b.item) || 's' end
      || ': only T-shirt and kit boxes refill the floor');
  end if;
  if b.location_id is null then return kit_corp_no(b.code || ' isn''t put away yet: put it away first'); end if;
  if b.status <> 'stock' or b.qty_left <= 0 then return kit_corp_no(b.code || ' is empty'); end if;
  if not b.for_expo and kit_corp_packing(p_event_id) then
    return kit_corp_no(b.code
      || ' is Corporate stock: refills take Retail boxes until every corporate order is packed');
  end if;

  if b.item = 'tshirt' then
    v_floor := kit_floor_tee(b.size);
    if not exists (select 1 from kit_stock where event_id = p_event_id and code = v_floor) then
      return kit_corp_no('No floor count ' || v_floor || ' yet: an admin sets up the desks in Stock & desks');
    end if;
  elsif b.item = 'kit' then
    if v_to = '' then return kit_corp_no('Scan the desk''s kit stack (A-0)'); end if;
    if not exists (select 1 from kit_stock where event_id = p_event_id and code = v_to and kind = 'bag') then
      return kit_corp_no(v_to || ' isn''t a desk''s kit stack');
    end if;
    v_floor := v_to;
  end if;
  if p_qty is null or p_qty < 1 then return kit_corp_no('Type how many'); end if;
  if p_qty > b.qty_left then return kit_corp_no(b.code || ' has only ' || b.qty_left || ' left'); end if;

  update kit_stock_boxes
  set qty_left = qty_left - p_qty, status = case when qty_left - p_qty = 0 then 'empty' else status end
  where id = b.id;
  update kit_stock set count = count + p_qty, updated_at = now()
  where event_id = p_event_id and code = v_floor
  returning count into v_count;
  v_alert := kit_stock_check(p_event_id, v_floor, v_email, true);
  insert into kit_refills (event_id, stock_box_id, floor_code, qty, refilled_by)
  values (p_event_id, b.id, v_floor, p_qty, v_email);
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, b.code, 'stock', 'refill ' || v_floor || ' +' || p_qty || ' from ' || b.code || ' = ' || v_count,
          v_email);

  return jsonb_build_object('ok', true, 'message', v_floor || ' +' || p_qty || ' from ' || b.code || ': now ' || v_count,
    'floor', v_floor, 'count', v_count, 'alertOpen', coalesce(v_alert, false), 'boxLeft', b.qty_left - p_qty);
end;
$$ language plpgsql;
-- 0063's kit_stock_box_create: no SUPERHERO boxes: SUPERHERO BIBs go in files (0065 choice L). (from 0063_short_codes.sql)
create or replace function kit_stock_box_create(
  p_event_id uuid, p_item text, p_size text, p_lot int, p_count int, p_for_expo boolean, p_admin text
) returns jsonb as $$
declare
  v_item text := lower(trim(coalesce(p_item, '')));
  v_size text;
  v_n bigint;
  v_code text;
  v_codes text[] := '{}';
  v_what text;
  v_expo boolean := coalesce(p_for_expo, false);
begin
  if v_item = 'bib' then
    return jsonb_build_object('ok', false, 'message', 'BIBs stay in their folders: no stock boxes');
  end if;
  if v_item = 'kit' then
    return jsonb_build_object('ok', false, 'message', 'Kit boxes are made with Make kits');
  end if;
  if v_item = 'superhero' then
    return jsonb_build_object('ok', false, 'message', 'SUPERHERO BIBs go in files: use Fill a file');
  end if;
  if v_item not in ('tshirt', 'bag', 'bottle', 'napkin', 'clip', 'superhero') then
    return jsonb_build_object('ok', false, 'message', 'Unknown item');
  end if;
  if v_item = 'tshirt' then
    v_size := upper(trim(coalesce(p_size, '')));
    if v_size not in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL') then
      return jsonb_build_object('ok', false, 'message', 'Pick the T-shirt size');
    end if;
  end if;
  if v_expo and v_item <> 'tshirt' then
    return jsonb_build_object('ok', false, 'message', 'Only T-shirt boxes are set aside for the expo');
  end if;
  if p_lot is null or p_lot not between 1 and 10000 then
    return jsonb_build_object('ok', false, 'message', 'A box holds 1 to 10000');
  end if;
  if p_count is null or p_count not between 1 and 200 then
    return jsonb_build_object('ok', false, 'message', 'Make 1 to 200 boxes at a time');
  end if;

  v_what := p_lot || ' × ' || kit_inv_item_name(v_item) || coalesce(' ' || v_size, '');
  for i in 1 .. p_count loop
    v_code := kit_stock_box_next(p_event_id, v_item, v_size);
    insert into kit_stock_boxes (event_id, code, item, size, qty_in, qty_left, created_by, for_expo)
    values (p_event_id, v_code, v_item, v_size, p_lot, p_lot, p_admin, v_expo);
    insert into kit_log (event_id, box_code, action, detail, actor)
    values (p_event_id, v_code, 'stock-create', v_what || case when v_expo then ' · for expo' else '' end, p_admin);
    v_codes := v_codes || v_code;
  end loop;

  return jsonb_build_object('ok', true, 'codes', to_jsonb(v_codes), 'message',
    p_count || case when p_count = 1 then ' box of ' else ' boxes of ' end || v_what || ' made'
    || case when v_expo then ' for the expo' else '' end);
end;
$$ language plpgsql;
-- 0063's kit_inbound_list: no SUPERHERO rows: SUPERHERO BIBs go in files (0065 choice L). (from 0063_short_codes.sql)
create or replace function kit_inbound_list(p_event_id uuid, p_rows jsonb, p_dry boolean, p_admin text)
returns jsonb as $$
declare
  v_dry boolean := coalesce(p_dry, false);
  r jsonb;
  i int;
  v_no text;
  v_raw text;
  v_item text;
  v_size text;
  v_qty int;
  v_boxes int;
  v_ref text;
  v_rows jsonb := '[]';
  v_total int := 0;
  v_need jsonb;
  v_tally jsonb := '{}';
  v_key text;
  v_have int;
  v_goal int;
  v_retail boolean;
  v_row_retail int;
  v_all_retail int := 0;
  v_out jsonb := '[]';
  v_codes jsonb := '[]';
  v_n bigint;
  v_code text;
  v_what text;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    return kit_corp_no('The list is empty');
  end if;
  if jsonb_array_length(p_rows) > 300 then
    return kit_corp_no('At most 300 rows at a time');
  end if;

  -- Every row first: a refusal makes nothing.
  for i in 0 .. jsonb_array_length(p_rows) - 1 loop
    r := p_rows->i;
    v_no := coalesce(nullif(trim(r->>'row'), ''), (i + 1)::text);
    v_raw := trim(coalesce(r->>'item', ''));
    v_item := kit_item_key(v_raw);
    if v_item is null then
      return kit_corp_no('Row ' || v_no || ': unknown item "' || left(v_raw, 40) || '"');
    end if;
    if v_item = 'bib' then
      return kit_corp_no('Row ' || v_no || ': BIBs stay in their folders: no stock boxes');
    end if;
    if v_item = 'kit' then
      return kit_corp_no('Row ' || v_no || ': kit boxes are made with Make kits');
    end if;
    if v_item = 'superhero' then
      return kit_corp_no('Row ' || v_no || ': SUPERHERO BIBs go in files: use Fill a file');
    end if;
    v_size := upper(regexp_replace(coalesce(r->>'size', ''), '\s', '', 'g'));
    v_size := case v_size when '2XL' then 'XXL' when '3XL' then 'XXXL' else v_size end;
    if v_item = 'tshirt' then
      if v_size not in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL') then
        return kit_corp_no('Row ' || v_no || ': T-shirt size? (XS to XXXL)');
      end if;
    elsif v_size <> '' then
      return kit_corp_no('Row ' || v_no || ': only T-shirts have a size');
    else
      v_size := null;
    end if;
    v_raw := trim(coalesce(r->>'qty', ''));
    if v_raw !~ '^\d{1,5}$' or v_raw::int not between 1 and 10000 then
      return kit_corp_no('Row ' || v_no || ': a box holds 1 to 10000');
    end if;
    v_qty := v_raw::int;
    v_raw := coalesce(nullif(trim(coalesce(r->>'boxes', '')), ''), '1');
    if v_raw !~ '^\d{1,4}$' or v_raw::int not between 1 and 200 then
      return kit_corp_no('Row ' || v_no || ': 1 to 200 boxes');
    end if;
    v_boxes := v_raw::int;
    v_ref := nullif(trim(coalesce(r->>'ref', '')), '');
    if length(v_ref) > 40 then
      return kit_corp_no('Row ' || v_no || ': the supplier box number is over 40 characters');
    end if;
    v_total := v_total + v_boxes;
    v_rows := v_rows || jsonb_build_object('row', v_no, 'item', v_item, 'size', v_size, 'qty', v_qty,
                                           'boxes', v_boxes, 'ref', v_ref);
  end loop;
  if v_total > 500 then
    return kit_corp_no('That list makes ' || v_total || ' boxes: at most 500 at a time');
  end if;

  -- Two phones never fill the same need at once.
  if not v_dry then
    perform pg_advisory_xact_lock(hashtext('kit_inbound:' || p_event_id::text));
  end if;
  select coalesce(jsonb_object_agg(n.item || '|' || coalesce(n.size, ''), n.need), '{}') into v_need
  from kit_retail_need(p_event_id) n;

  for r in select * from jsonb_array_elements(v_rows) loop
    v_item := r->>'item';
    v_size := r->>'size';
    v_qty := (r->>'qty')::int;
    v_ref := r->>'ref';
    v_key := v_item || '|' || coalesce(v_size, '');
    if not v_tally ? v_key then
      v_tally := v_tally || jsonb_build_object(v_key, kit_retail_have(p_event_id, v_item, v_size));
    end if;
    v_goal := coalesce((v_need->>v_key)::int, 0);
    v_what := v_qty || ' × ' || kit_inv_item_name(v_item) || coalesce(' ' || v_size, '');
    v_row_retail := 0;
    for i in 1 .. (r->>'boxes')::int loop
      v_have := (v_tally->>v_key)::int;
      v_retail := v_have < v_goal;
      if v_retail then
        v_row_retail := v_row_retail + 1;
        v_tally := v_tally || jsonb_build_object(v_key, v_have + v_qty);
      end if;
      if not v_dry then
        v_code := kit_stock_box_next(p_event_id, v_item, v_size);
        insert into kit_stock_boxes (event_id, code, item, size, qty_in, qty_left, created_by, for_expo, supplier_ref)
        values (p_event_id, v_code, v_item, v_size, v_qty, v_qty, p_admin, v_retail, v_ref);
        insert into kit_log (event_id, box_code, action, detail, actor)
        values (p_event_id, v_code, 'stock-create',
                v_what || case when v_retail then ' · Retail' else ' · Corporate' end
                || coalesce(' · supplier box ' || v_ref, ''), p_admin);
        v_codes := v_codes || jsonb_build_object('code', v_code, 'retail', v_retail);
      end if;
    end loop;
    v_all_retail := v_all_retail + v_row_retail;
    v_out := v_out || jsonb_build_object('row', r->>'row', 'item', v_item, 'size', v_size, 'qty', v_qty,
                                         'boxes', (r->>'boxes')::int, 'retail', v_row_retail, 'ref', v_ref);
  end loop;

  v_what := case when jsonb_array_length(v_rows) = 1
    then v_total || case when v_total = 1 then ' box of ' else ' boxes of ' end
         || (v_rows->0->>'qty') || ' × ' || kit_inv_item_name(v_rows->0->>'item') || coalesce(' ' || (v_rows->0->>'size'), '')
    else v_total || case when v_total = 1 then ' box' else ' boxes' end end;
  return jsonb_build_object('ok', true, 'rows', v_out, 'retail', v_all_retail, 'corporate', v_total - v_all_retail,
    'message', v_what || case when v_dry then '' else ' made' end || ': '
               || kit_retail_split(v_all_retail, v_total - v_all_retail))
    || case when v_dry then '{}'::jsonb else jsonb_build_object('codes', v_codes) end;
end;
$$ language plpgsql;
-- 0050's kit_retail_need: no SUPERHERO row: SUPERHERO BIBs are in files, not stock boxes (0065 choice L). (from 0050_stock_for_17_dec.sql)
create or replace function kit_retail_need(p_event_id uuid)
returns table (item text, size text, runners int, need int) as $$
  with s as (
    select coalesce((select retail_spare_pct from kit_stock_settings where event_id = p_event_id), 5) pct
  ),
  r as (
    select kit_default_items(g.id) i from registrations g
    where g.event_id = p_event_id and g.payment_status = 'paid' and g.kit_channel = 'expo'
  ),
  c as (
    select 'tshirt'::text it, t.key sz, sum(t.value::int)::int n
    from r cross join lateral jsonb_each_text(coalesce(r.i->'tshirt', '{}'::jsonb)) t
    group by t.key
    union all
    select x.it, null::text, (select coalesce(sum(coalesce((r.i->>'bags')::int, 0)), 0) from r)::int
    from unnest(array['bag', 'bottle', 'napkin', 'clip', 'kit']) x(it)
  )
  select c.it, c.sz, c.n, ceil(c.n * (100 + s.pct) / 100.0)::int
  from c cross join s
  where c.n > 0
$$ language sql stable;
-- ---------------------------------------------------------------------------
-- 11. Data
-- ---------------------------------------------------------------------------
-- KID- stacks go (the guard made sure they are empty); their open alerts are resolved.
do $$
declare
  e uuid;
begin
  for e in select distinct event_id from kit_stock where kind = 'superhero' loop
    perform kit_seed_hero_stacks(e);
  end loop;
end $$;

-- The SUPERHERO code (choice T): TGCG-SUPERHERO-BIB for TGCG 2026 when none is learned yet.
do $$
declare
  ev uuid;
  res jsonb;
begin
  select id into ev from events where slug = 'tgcg-2026';
  if ev is not null and kit_hero_code(ev) is null then
    res := kit_hero_code_learn(ev, 'TGCG-SUPERHERO-BIB', 'migration 0065');
    if not coalesce((res->>'ok')::boolean, false) then
      raise notice '0065: SUPERHERO code not learned: %', res->>'message';
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 12. Lock the new functions down to the service role
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'kit_0065_clean()',
    'kit_bib_file_fill(uuid, text, text, text, integer, text)',
    'kit_bib_file_ok(uuid, text)',
    'kit_files_per_series(uuid)',
    'kit_files_per_series_save(uuid, integer, text)',
    'kit_bib_race(uuid, text)',
    'kit_bib_race_name(text)',
    'kit_bib_unfiled(uuid)',
    'kit_hero_used(uuid, text)',
    'kit_hero_file(uuid)',
    'kit_hero_on_hand(uuid)',
    'kit_expo_hero_scan(uuid, text, text)',
    'kit_corp_hero(uuid, text, text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
