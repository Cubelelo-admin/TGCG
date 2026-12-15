-- 0063: short codes on every scanned label, and BIB boxes.
-- Design: docs/short-codes-design.md (approved 14 Dec 2026). Plan: docs/short-codes-plan.md.
--
-- Every label that gets scanned gets a short code from the user's sheet, printed huge; the QR holds the same code.
--   stock boxes    T-XS-1 … T-XXXL-n (per size), BG-n bag, WB-n bottle, NK-n napkin, BC-n bib clip, KIT-n kit,
--                  SH-n SUPERHERO (until 0065)                                         was SB-000123
--   T-shirt floor  T-XS … T-XXXL                                                       was TS-XS
--   BIB files      FA 42K, FB 21K, FC 10K, FD 6K, FE Other, F<p> any other prefix p,
--                  + n in BIB order (FA-1 = 42001-42100); FM-1 for BIBs in no series    was BF-42001-42100, BF-MISC
--   BIB boxes      BIB-1 … BIB-999 (new): files go into a BIB box, the box goes to a location
--   locations      the name is the code: TSHIRT, BOTTLE, BIB, CLIP, NAPKIN, BAG, KIT     was LOC-0001
--   zones          ZA-1, ZB-1 (A, B, C are rows)                                       was Z-01
--   desks          one letter; pigeonholes A-1, the kit stack A-0                       was A1, BAG-A
--   corporate      order boxes CB-n, manifests MF-n, PACK unchanged                     was KB-000901, MF-000901-1
--
-- Choices (plan): A series per item from 1 (kit_stock_box_next); B stock box and location codes unique per event,
-- CB-/MF- count from the global highest; C code shapes in kit_code_kind; D desk names that would look like another label refused; E location code = name,
-- rename only while empty; F zones per row; G BIB file codes and kit_bib_file_range; H BIB boxes, a file goes into a
-- BIB box only; I T-<size> and <desk>-0 helpers; J our-label check by kind; K print kind bib_box; L stops unless the
-- cleanup ran; N old tests that assert old codes fail by design.
--
-- Deploy: the user runs the cleanup (handoff/cleanup_2026_12_15_*), applies this, runs
-- supabase/tests/0063_short_codes_test.sql, then the app is pushed. Old app code can't read the new codes.

begin;

-- ---------------------------------------------------------------------------
-- 0. Only on a clean start (choice L)
-- ---------------------------------------------------------------------------
create or replace function kit_0063_clean() returns text as $$
  select string_agg(x, ', ') from (
    select 'stock box ' || code as x from kit_stock_boxes
    union all select 'BIB folder ' || code from kit_bib_folders
    union all select 'order box ' || code from kit_boxes where kind = 'order_box'
    union all select 'kit build ' || code from kit_kit_builds
  ) t
$$ language sql stable;

do $$ begin
  if kit_0063_clean() is not null then
    raise exception '0063 stopped, nothing changed: run the cleanup first (%)', left(kit_0063_clean(), 300);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Code shapes and helpers (choices A, C, G, I)
-- ---------------------------------------------------------------------------
-- A desk name that would make its pigeonholes look like another label (BG-1 is a bag box, ZA-1 a zone, FA-1 a BIB
-- file): refused by kit_setup_desks (choice D).
create or replace function kit_desk_name_bad(p_name text) returns boolean as $$
  select upper(trim(coalesce(p_name, ''))) !~ '^[A-Z]{1,3}$'
      or upper(trim(p_name)) in ('BG', 'WB', 'NK', 'BC', 'KIT', 'SH', 'BIB', 'CB', 'MF', 'T')
      or upper(trim(p_name)) ~ '^[ZF][A-Z]$'
$$ language sql immutable;

-- The kind of one of our labels, or null (a location, a runner pass, a BIB, a product barcode). Same rules as
-- codeKind in src/lib/codes.ts. Two-letter and longer prefixes come before the one-letter desk shapes.
create or replace function kit_code_kind(p_code text) returns text as $$
  select case
    when c ~ '^(T-(XS|S|M|L|XL|XXL|XXXL)|BG|WB|NK|BC|KIT|SH)-[1-9]\d*$' then 'stock_box'
    when c ~ '^T-(XS|S|M|L|XL|XXL|XXXL)$' then 'floor_box'
    when c ~ '^F([A-EM]|\d{1,2})-[1-9]\d*$' then 'bib_file'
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

-- "a pigeonhole", "a BIB box": for messages.
create or replace function kit_code_word(p_kind text) returns text as $$
  select case p_kind
    when 'stock_box' then 'a stock box' when 'floor_box' then 'a T-shirt floor box' when 'bib_file' then 'a BIB file'
    when 'bib_box' then 'a BIB box' when 'zone' then 'a zone' when 'order_box' then 'a corporate box'
    when 'manifest' then 'a manifest' when 'pack' then 'the packing-bag box' when 'desk_stack' then 'a desk kit stack'
    when 'pigeonhole' then 'a pigeonhole' end
$$ language sql immutable;

-- A label printed before 0063.
create or replace function kit_old_code(p_code text) returns boolean as $$
  select upper(trim(coalesce(p_code, ''))) ~ '^(SB|LOC|BF|Z|KB|TS|BAG|KID|CT)-'
$$ language sql immutable;

create or replace function kit_floor_tee(p_size text) returns text as $$
  select 'T-' || upper(trim(p_size))
$$ language sql immutable;

create or replace function kit_desk_stack(p_station text) returns text as $$
  select upper(trim(p_station)) || '-0'
$$ language sql immutable;

create or replace function kit_stock_prefix(p_item text, p_size text) returns text as $$
  select case lower(p_item)
    when 'tshirt' then 'T-' || upper(p_size) when 'bag' then 'BG' when 'bottle' then 'WB'
    when 'napkin' then 'NK' when 'clip' then 'BC' when 'kit' then 'KIT' when 'superhero' then 'SH' end
$$ language sql immutable;

-- Next code of the item's series in the event (choice A). The lock keeps two makers off the same number; it is held
-- to the end of the caller's transaction.
create or replace function kit_stock_box_next(p_event_id uuid, p_item text, p_size text) returns text as $$
declare
  v_prefix text := kit_stock_prefix(p_item, p_size);
  v_max int;
begin
  if v_prefix is null then raise exception 'kit_stock_box_next: unknown item %', p_item; end if;
  lock table kit_stock_boxes in share row exclusive mode;
  select coalesce(max(substring(code from '-(\d+)$')::int), 0) into v_max
  from kit_stock_boxes where event_id = p_event_id and code ~ ('^' || v_prefix || '-[1-9]\d*$');
  return v_prefix || '-' || (v_max + 1);
end;
$$ language plpgsql;

create or replace function kit_bib_file_letter(p_prefix text) returns text as $$
  select case p_prefix when '42' then 'A' when '21' then 'B' when '10' then 'C' when '6' then 'D' when '3' then 'E'
                       else p_prefix end
$$ language sql immutable;

create or replace function kit_bib_file_prefix(p_letter text) returns text as $$
  select case p_letter when 'A' then '42' when 'B' then '21' when 'C' then '10' when 'D' then '6' when 'E' then '3'
                       else p_letter end
$$ language sql immutable;

-- 0046's folder code, now the file code: F + race letter + '-' + the folder's number in its series (choice G).
create or replace function kit_bib_folder_code(p_prefix text, p_bib text, p_size int)
returns text as $$
  select 'F' || kit_bib_file_letter(p_prefix) || '-'
         || ((substring(p_bib from length(p_prefix) + 1)::int - 1) / coalesce(p_size, 100) + 1)
$$ language sql immutable;

-- First and last BIB of a file at a folder size; nulls for FM-1 or a bad code. The last file of a prefix stops at its
-- top number, as 0046 did.
create or replace function kit_bib_file_range(p_code text, p_size int, out lo int, out hi int) as $$
declare
  v_m text[] := regexp_match(upper(trim(coalesce(p_code, ''))), '^F([A-E]|\d{1,2})-([1-9]\d*)$');
  v_prefix text;
  v_digits int;
  v_size int := coalesce(p_size, 100);
  v_from int;
begin
  if v_m is null then return; end if;
  v_prefix := kit_bib_file_prefix(v_m[1]);
  v_digits := 5 - length(v_prefix);
  v_from := (v_m[2]::int - 1) * v_size + 1;
  if v_digits < 1 or v_from > (10 ^ v_digits)::int - 1 then return; end if;
  lo := (v_prefix || lpad(v_from::text, v_digits, '0'))::int;
  hi := (v_prefix || lpad(least(v_m[2]::int * v_size, (10 ^ v_digits)::int - 1)::text, v_digits, '0'))::int;
end;
$$ language plpgsql immutable;

-- ---------------------------------------------------------------------------
-- 2. Tables (choices B, H, K)
-- ---------------------------------------------------------------------------
alter table kit_stock_boxes drop constraint if exists kit_stock_boxes_code_key;
alter table kit_stock_boxes add constraint kit_stock_boxes_event_code_key unique (event_id, code);
alter table kit_locations drop constraint if exists kit_locations_code_key;
alter table kit_locations add constraint kit_locations_event_code_key unique (event_id, code);

create table if not exists kit_bib_boxes (
  event_id uuid not null references events (id) on delete cascade,
  code text not null check (code ~ '^BIB-[1-9]\d{0,2}$'),
  location_id uuid references kit_locations (id),
  put_away_by text,
  put_away_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (event_id, code)
);
alter table kit_bib_boxes enable row level security;

alter table kit_bib_folders alter column location_id drop not null;
alter table kit_bib_folders add column if not exists bib_box text;
alter table kit_bib_folders drop constraint if exists kit_bib_folders_box_fk;
alter table kit_bib_folders add constraint kit_bib_folders_box_fk
  foreign key (event_id, bib_box) references kit_bib_boxes (event_id, code);
alter table kit_bib_folders drop constraint if exists kit_bib_folders_one_place;
alter table kit_bib_folders add constraint kit_bib_folders_one_place check ((location_id is null) <> (bib_box is null));

alter table kit_print_jobs drop constraint if exists kit_print_jobs_kind_check;
alter table kit_print_jobs add constraint kit_print_jobs_kind_check
  check (kind in ('stock_box', 'location', 'zone', 'bib_folder', 'bib_box', 'order_box', 'manifest'));

-- ---------------------------------------------------------------------------
-- 3. Locations: the code is the name (choice E)
-- ---------------------------------------------------------------------------
-- Why a location code can't be used, or null when it can.
create or replace function kit_location_code_check(p_code text) returns text as $$
  select case
    when p_code !~ '^[A-Z][A-Z0-9]*(-[A-Z0-9]+)*$' or length(p_code) not between 2 and 16
      then p_code || ': use letters, numbers and dashes, 2 to 16 characters (e.g. TABLE-2)'
    when kit_code_kind(p_code) = 'pack' then p_code || ' is the packing-bag box code: pick another name'
    when kit_code_kind(p_code) is not null
      then p_code || ' is ' || kit_code_word(kit_code_kind(p_code)) || ' code: pick another name'
    when kit_old_code(p_code) then p_code || ' looks like an old label code: pick another name'
  end
$$ language sql immutable;

create or replace function kit_location_create(p_event_id uuid, p_names text[], p_admin text)
returns jsonb as $$
declare
  v_names text[];
  v_name text;
  v_why text;
  v_codes text[] := '{}';
begin
  select coalesce(array_agg(n order by ord), '{}') into v_names
  from (select upper(btrim(x, E' \t\r\n')) as n, ord from unnest(coalesce(p_names, '{}')) with ordinality u(x, ord)) t
  where n <> '';
  if cardinality(v_names) not between 1 and 100 then
    return jsonb_build_object('ok', false, 'message', 'Type 1 to 100 location codes, one per line');
  end if;
  select kit_location_code_check(n) into v_why from unnest(v_names) with ordinality u(n, ord)
  where kit_location_code_check(n) is not null order by ord limit 1;
  if v_why is not null then
    return jsonb_build_object('ok', false, 'message', v_why);
  end if;

  select n into v_name from unnest(v_names) with ordinality u(n, ord)
  where exists (select 1 from kit_locations l where l.event_id = p_event_id and l.code = n)
  order by ord limit 1;
  if v_name is null then
    select n into v_name
    from (select n, ord, row_number() over (partition by n order by ord) as rn
          from unnest(v_names) with ordinality u(n, ord)) t
    where rn > 1 order by ord limit 1;
  end if;
  if v_name is not null then
    return jsonb_build_object('ok', false, 'message', v_name || ' already exists');
  end if;

  foreach v_name in array v_names loop
    insert into kit_locations (event_id, code, name, created_by) values (p_event_id, v_name, v_name, p_admin);
    insert into kit_log (event_id, box_code, action, detail, actor) values (p_event_id, v_name, 'location', v_name, p_admin);
    v_codes := v_codes || v_name;
  end loop;

  return jsonb_build_object('ok', true, 'codes', to_jsonb(v_codes), 'message',
    cardinality(v_codes) || case when cardinality(v_codes) = 1 then ' location added' else ' locations added' end);
end;
$$ language plpgsql;

-- Rename only while nothing is stored there: a printed label must keep scanning.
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

insert into kit_locations (event_id, code, name, created_by)
select e.id, n, n, '0063' from events e
cross join unnest(array['TSHIRT', 'BOTTLE', 'BIB', 'CLIP', 'NAPKIN', 'BAG', 'KIT']) n
where e.slug = 'tgcg-2026'
  and not exists (select 1 from kit_locations l where l.event_id = e.id and (l.code = n or lower(l.name) = lower(n)));

alter table kit_locations drop constraint if exists kit_locations_code_shape;
alter table kit_locations add constraint kit_locations_code_shape
  check (code ~ '^[A-Z][A-Z0-9]*(-[A-Z0-9]+)*$' and length(code) between 2 and 16);

-- ---------------------------------------------------------------------------
-- 4. Zones per row (choice F)
-- ---------------------------------------------------------------------------
create or replace function kit_zone_create(p_event_id uuid, p_row text, p_count int, p_size_tag text, p_admin text)
returns jsonb as $$
declare
  v_row text := upper(trim(coalesce(p_row, '')));
  v_tag text := lower(trim(coalesce(p_size_tag, '')));
  v_max int;
  v_code text;
  v_codes text[] := '{}';
begin
  if v_row !~ '^[A-Z]$' then
    return jsonb_build_object('ok', false, 'message', 'Pick a row: one letter, A to Z');
  end if;
  if p_count is null or p_count not between 1 and 50 then
    return jsonb_build_object('ok', false, 'message', 'Add 1 to 50 zones at a time');
  end if;
  if v_tag not in ('large', 'medium', 'small') then
    return jsonb_build_object('ok', false, 'message', 'Size is large, medium or small');
  end if;

  lock table kit_zones in share row exclusive mode;
  select coalesce(max(substring(code from '-(\d+)$')::int), 0) into v_max
  from kit_zones where event_id = p_event_id and code ~ ('^Z' || v_row || '-[1-9]\d*$');
  for i in 1 .. p_count loop
    v_code := 'Z' || v_row || '-' || (v_max + i);
    insert into kit_zones (event_id, code, size_tag, created_by) values (p_event_id, v_code, v_tag, p_admin);
    insert into kit_log (event_id, box_code, action, detail, actor) values (p_event_id, v_code, 'zone', v_tag, p_admin);
    v_codes := v_codes || v_code;
  end loop;

  return jsonb_build_object('ok', true, 'codes', to_jsonb(v_codes), 'message',
    p_count || case when p_count = 1 then ' zone added in row ' else ' zones added in row ' end || v_row);
end;
$$ language plpgsql;

-- 0046's 4-input create, kept for older callers: zones in row A.
create or replace function kit_zone_create(p_event_id uuid, p_count int, p_size_tag text, p_admin text)
returns jsonb as $$
  select kit_zone_create(p_event_id, 'A', p_count, p_size_tag, p_admin)
$$ language sql;

-- Zones in row order, then number; anything else last.
create or replace function kit_corp_zone_num(p_code text) returns int as $$
  select coalesce((ascii(m[1]) - 64) * 10000 + m[2]::int, 2147483647)
  from (select regexp_match(coalesce(p_code, ''), '^Z([A-Z])-(\d{1,4})$') as m) t
$$ language sql immutable;

-- ---------------------------------------------------------------------------
-- 5. Put away (choice H): stock box -> location, BIB file -> BIB box, BIB box -> location
-- ---------------------------------------------------------------------------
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
    if not exists (select 1 from kit_bib_folder_list(p_event_id) f where f.code = v_box) then
      return jsonb_build_object('ok', false, 'message',
        v_box || ' is not a BIB file of this event (files of ' || kit_bib_folder_size(p_event_id) || ')');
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

-- ---------------------------------------------------------------------------
-- 6. Copied functions with the new codes (each from its latest definition; only the named lines change)
-- ---------------------------------------------------------------------------

-- 0054's kit_bib_bin: BF-MISC is FM-1 (choice G). (from 0054_other_bib_30000.sql:143)
create or replace function kit_bib_bin(p_reg uuid)
returns text as $$
declare
  v_event uuid;
  v_prefix text;
  v_bib text;
begin
  select r.event_id, tc.bib_prefix, r.bib_number into v_event, v_prefix, v_bib
  from registrations r join ticket_categories tc on tc.id = r.ticket_category_id
  where r.id = p_reg;

  if v_bib ~ '^[37]\d{4}$' then
    v_prefix := left(v_bib, 1);
  end if;
  if v_bib is null or v_bib = 'SUPERHERO' or v_prefix is null or v_bib !~ '^\d+$' then
    return 'FM-1';
  end if;
  return kit_bib_folder_code(v_prefix, v_bib, kit_bib_folder_size(v_event));
end;
$$ language plpgsql stable;

-- 0062's list: BF-MISC is FM-1; sorted by race letter, then file number. (from 0062_other_spare_folders.sql:29)
create or replace function kit_bib_folder_list(p_event_id uuid)
returns table (code text, bibs int, expo int, corporate int, categories text[]) as $$
  with sz as (select kit_bib_folder_size(p_event_id) as n),
  rr as (
    select r.bib_number as bib, r.kit_channel as channel, tc.name as category,
           case when r.bib_number ~ '^[37]\d{4}$' then left(r.bib_number, 1) else tc.bib_prefix end as prefix
    from registrations r join ticket_categories tc on tc.id = r.ticket_category_id
    where r.event_id = p_event_id and r.payment_status = 'paid'
      and r.bib_number is not null and r.bib_number <> 'SUPERHERO'
  ),
  used as (
    select case when rr.prefix is null or rr.bib !~ '^\d+$' then 'FM-1'
                else kit_bib_folder_code(rr.prefix, rr.bib, sz.n) end as folder,
           count(*)::int as n_bibs,
           (count(*) filter (where rr.channel is distinct from 'corporate'))::int as n_expo,
           (count(*) filter (where rr.channel = 'corporate'))::int as n_corp,
           array_agg(distinct rr.category order by rr.category) as cats,
           bool_and(rr.prefix = '3' and rr.bib ~ '^\d+$') as other
    from rr cross join sz
    group by 1
  ),
  spare as (
    select kit_bib_folder_code('3', (30000 + (g - 1) * sz.n + 1)::text, sz.n) as folder
    from sz cross join generate_series(1, kit_other_spare_folders(p_event_id)) g
    where (g - 1) * sz.n + 1 <= 9999
  ),
  allf as (
    select u.folder, u.n_bibs, u.n_expo, u.n_corp, u.cats, coalesce(u.other, false) as other from used u
    union all
    select s.folder, 0, 0, 0, null::text[], true from spare s
    where not exists (select 1 from used u where u.folder = s.folder)
  )
  select a.folder, a.n_bibs, a.n_expo, a.n_corp, case when a.other then array['Other'] else a.cats end
  from allf a
  order by substring(a.folder from '^F([^-]+)-'), substring(a.folder from '-(\d+)$')::int
$$ language sql stable;

-- 0062's save: Other files are FE-n, so n is the number of spares to keep. (from 0062_other_spare_folders.sql:66)
create or replace function kit_other_folders_save(p_event_id uuid, p_count int, p_admin text) returns jsonb as $$
declare
  v_old int;
  v_before text[];
  v_after text[];
  v_drop text;
begin
  if p_count is null or p_count not between 0 and 20 then
    return jsonb_build_object('ok', false, 'message', 'Spare Other folders: 0 to 20');
  end if;
  -- Lock the settings row (made with today's other values if missing): a folder put away waits for this.
  insert into kit_stock_settings (event_id) values (p_event_id) on conflict (event_id) do nothing;
  select other_spare_folders into v_old from kit_stock_settings where event_id = p_event_id for update;
  if v_old = p_count then
    return jsonb_build_object('ok', true, 'message', 'Spare Other folders are already ' || p_count);
  end if;

  select coalesce(array_agg(f.code), '{}') into v_before from kit_bib_folder_list(p_event_id) f;
  begin
    update kit_stock_settings set other_spare_folders = p_count, updated_by = p_admin, updated_at = now()
    where event_id = p_event_id;
    select coalesce(array_agg(f.code), '{}') into v_after from kit_bib_folder_list(p_event_id) f;
    select b.code into v_drop from kit_bib_folders b
    where b.event_id = p_event_id and b.code = any (v_before) and not (b.code = any (v_after))
    order by substring(b.code from '-(\d+)$')::int desc limit 1;
    if v_drop is not null then
      raise exception 'drop';   -- undoes the update above; v_drop keeps its value
    end if;
  exception when raise_exception then
    return jsonb_build_object('ok', false, 'message', v_drop || ' is put away: keep at least '
      || substring(v_drop from '^FE-(\d+)$')::int
      || ' spare Other folders');
  end;

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'other-folders', 'spare Other folders ' || v_old || ' → ' || p_count, p_admin);
  return jsonb_build_object('ok', true, 'message',
    case when p_count = 0 then 'No spare Other folders now: a folder appears once an Other BIB is in it'
         else 'Spare Other folders now ' || p_count || ': print the new folder labels' end);
end;
$$ language plpgsql;

-- 0049's stock box create: codes from kit_stock_box_next (choice A). (from 0049_child_runners.sql:1013)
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

-- 0050's Inbound list: codes from kit_stock_box_next. (from 0050_stock_for_17_dec.sql:201)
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

-- 0050's kit build finish: kit boxes are KIT-n. (from 0050_stock_for_17_dec.sql:749)
create or replace function kit_kit_build_finish(p_build uuid, p_lot int, p_actor text) returns jsonb as $$
declare
  v_msg text;
  b kit_kit_builds;
  v_counts jsonb;
  v_missing text;
  v_boxes int;
  v_q int;
  v_n bigint;
  v_code text;
  v_codes text[] := '{}';
begin
  v_msg := kit_kit_build_check(p_build, p_actor);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into b from kit_kit_builds where id = p_build for update;
  v_counts := kit_kit_build_counts(b.id);
  select string_agg(kit_inv_item_name(x.it) || ' ' || kit_n((v_counts->>x.it)::int) || ' of ' || kit_n(b.qty), ', '
                    order by x.ord)
  into v_missing
  from unnest(array['bag', 'bottle', 'napkin', 'clip']) with ordinality x(it, ord)
  where (v_counts->>x.it)::int < b.qty;
  if v_missing is not null then return kit_corp_no('Not all in yet: ' || v_missing); end if;
  if p_lot is null or p_lot not between 1 and 10000 then return kit_corp_no('A kit box holds 1 to 10000'); end if;
  v_boxes := ceil(b.qty / p_lot::numeric)::int;
  if v_boxes > 200 then
    return kit_corp_no('That makes ' || v_boxes || ' kit boxes: pick a bigger box size');
  end if;

  for i in 1 .. v_boxes loop
    v_q := least(p_lot, b.qty - p_lot * (i - 1));
    v_code := kit_stock_box_next(b.event_id, 'kit', null);
    insert into kit_stock_boxes (event_id, code, item, size, qty_in, qty_left, created_by, for_expo, build_id)
    values (b.event_id, v_code, 'kit', null, v_q, v_q, lower(trim(p_actor)), true, b.id);
    insert into kit_log (event_id, box_code, action, detail, actor)
    values (b.event_id, v_code, 'stock-create', v_q || ' × Kit · Retail · ' || b.code, lower(trim(p_actor)));
    v_codes := v_codes || v_code;
  end loop;
  update kit_kit_builds set status = 'done', lot = p_lot, done_at = now(), source_id = null where id = b.id;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (b.event_id, b.code, 'kit-build',
          'done: ' || v_boxes || case when v_boxes = 1 then ' kit box of ' || b.qty else ' kit boxes of ' || p_lot end,
          lower(trim(p_actor)));
  return jsonb_build_object('ok', true, 'codes', to_jsonb(v_codes), 'message',
    kit_n(b.qty) || case when b.qty = 1 then ' kit made: ' else ' kits made: ' end
    || case when v_boxes = 1 then '1 kit box of ' || kit_n(b.qty)
            else v_boxes || ' kit boxes of ' || kit_n(p_lot)
                 || case when b.qty % p_lot <> 0 then ' (the last holds ' || kit_n(b.qty % p_lot) || ')' else '' end end
    || '. Put ' || case when v_boxes = 1 then 'it' else 'them' end || ' away at the Kits location');
end;
$$ language plpgsql;

-- 0047's print send, plus BIB box labels (choice K). (from 0047_corporate_orders.sql:1448)
create or replace function kit_print_send(p_event_id uuid, p_station text, p_kind text, p_refs text[], p_actor text)
returns jsonb as $$
declare
  v_station text := upper(trim(coalesce(p_station, '')));
  v_kind text := lower(trim(coalesce(p_kind, '')));
  v_refs text[];
  v_bad text;
  v_folders text[];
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

  if v_kind = 'bib_folder' then
    select coalesce(array_agg(f.code), '{}') into v_folders from kit_bib_folder_list(p_event_id) f;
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
    else not (r = any (v_folders)) end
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

-- 0049's SUPERHERO code learn: our labels by kit_code_kind (choice J). (from 0049_child_runners.sql:165)
create or replace function kit_hero_code_learn(p_event_id uuid, p_code text, p_admin text)
returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_size text;
  v_old text;
begin
  if v_code = '' or length(v_code) > 200 then
    return jsonb_build_object('ok', false, 'message', 'Scan the barcode on a SUPERHERO BIB');
  end if;
  if kit_code_kind(v_code) is not null or kit_old_code(v_code) or v_code ~ '^O-\d+$'
     or exists (select 1 from kit_locations where event_id = p_event_id and code = v_code) then
    return jsonb_build_object('ok', false, 'message', 'That is one of our labels: scan the barcode on a SUPERHERO BIB');
  end if;
  select size into v_size from kit_tshirt_codes where event_id = p_event_id and code = v_code;
  if v_size is not null then
    return jsonb_build_object('ok', false, 'message', 'That is the T-shirt size ' || v_size || ' code: scan a SUPERHERO BIB');
  end if;
  if v_code ~ '^\d+$' and exists (select 1 from registrations where event_id = p_event_id and bib_number = v_code) then
    return jsonb_build_object('ok', false, 'message', 'That is BIB ' || v_code || ' of a runner: scan a SUPERHERO BIB');
  end if;

  v_old := kit_hero_code(p_event_id);
  if v_old = v_code then
    return jsonb_build_object('ok', true, 'message', 'Already learned');
  end if;

  insert into kit_inv_items (event_id, item, lot_sizes, code, updated_by, updated_at)
  values (p_event_id, 'superhero', '{}', v_code, p_admin, now())
  on conflict (event_id, item) do update set code = excluded.code, updated_by = excluded.updated_by, updated_at = now();

  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, v_code, 'hero-code',
    case when v_old is not null then 'replaced (was ' || v_old || ')' else 'learned' end, p_admin);
  return jsonb_build_object('ok', true, 'message',
    case when v_old is not null then 'SUPERHERO BIB code replaced' else 'SUPERHERO BIB code learned' end);
end;
$$ language plpgsql;

-- 0049's T-shirt code learn: our labels by kit_code_kind (choice J). (from 0049_child_runners.sql:204)
create or replace function kit_tshirt_code_learn(p_event_id uuid, p_size text, p_code text, p_admin text)
returns jsonb as $$
declare
  v_size text := upper(trim(coalesce(p_size, '')));
  v_code text := upper(trim(coalesce(p_code, '')));
  v_other text;
  v_old text;
begin
  if v_size not in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL') then
    return jsonb_build_object('ok', false, 'message', 'Unknown size');
  end if;
  if v_code = '' or length(v_code) > 200 then
    return jsonb_build_object('ok', false, 'message', 'Scan the QR on the T-shirt');
  end if;
  if v_code ~ '^\d+$' then
    return jsonb_build_object('ok', false, 'message', 'That is a number, like a BIB barcode: scan the QR on the T-shirt');
  end if;
  if kit_code_kind(v_code) is not null or kit_old_code(v_code) or v_code ~ '^O-\d+$'
     or exists (select 1 from kit_locations where event_id = p_event_id and code = v_code) then
    return jsonb_build_object('ok', false, 'message', 'That is one of our labels: scan the QR on the T-shirt');
  end if;
  if v_code = kit_hero_code(p_event_id) then
    return jsonb_build_object('ok', false, 'message', 'That is the SUPERHERO BIB code: scan the QR on the T-shirt');
  end if;

  select size into v_other from kit_tshirt_codes where event_id = p_event_id and code = v_code;
  if v_other is not null and v_other <> v_size then
    return jsonb_build_object('ok', false, 'message', 'This code is already size ' || v_other);
  end if;
  if v_other = v_size then
    return jsonb_build_object('ok', true, 'message', 'Already learned: size ' || v_size);
  end if;

  delete from kit_tshirt_codes where event_id = p_event_id and size = v_size returning code into v_old;
  insert into kit_tshirt_codes (event_id, code, size, learned_by, learned_at)
  values (p_event_id, v_code, v_size, p_admin, now());

  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, v_code, 'tshirt-code',
    'size ' || v_size || case when v_old is not null then ' (was ' || v_old || ')' else '' end, p_admin);
  return jsonb_build_object('ok', true, 'message',
    case when v_old is not null then 'Size ' || v_size || ': code replaced' else 'Size ' || v_size || ' learned' end);
end;
$$ language plpgsql;

-- 0047's corporate box: CB-n, counted from the highest (choice B). (from 0047_corporate_orders.sql:778)
create or replace function kit_corp_box_new(p_task uuid, p_station text, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_task kit_tasks;
  v_order kit_orders;
  v_box kit_boxes;
  v_station text := upper(trim(coalesce(p_station, '')));
  v_no int;
  v_code text;
  v_send jsonb;
begin
  v_msg := kit_corp_check(p_task, p_email);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_task from kit_tasks where id = p_task;
  select * into v_order from kit_orders where id = v_task.order_id for update;   -- box numbers stay in order

  if kit_corp_packed(v_order.id, v_task.kind, null) >= kit_corp_due(v_order.id, v_task.kind, null) then
    return kit_corp_no('Everything due is packed: drop the boxes');
  end if;
  select * into v_box from kit_boxes where task_id = p_task and status in ('open', 'closed')
  order by box_no desc limit 1;
  if found then
    return kit_corp_no('Box ' || v_box.box_no || ' (' || v_box.code || ') isn''t finished: close it first');
  end if;
  if not exists (select 1 from kit_print_stations where event_id = v_order.event_id and name = v_station) then
    return kit_corp_no('Print station ' || v_station
      || ' isn''t set up: open the print station page on the laptop first');
  end if;

  select coalesce(max(box_no), 0) + 1 into v_no from kit_boxes where order_id = v_order.id;
  lock table kit_boxes in share row exclusive mode;
  select 'CB-' || (coalesce(max(substring(code from '^CB-(\d+)$')::int), 0) + 1) into v_code
  from kit_boxes where code ~ '^CB-[1-9]\d*$';
  insert into kit_boxes (event_id, code, kind, kit_group, box_no, status, order_id, task_id)
  values (v_order.event_id, v_code, 'order_box', v_order.kit_group, v_no, 'open', v_order.id, p_task);
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (v_order.event_id, v_code, 'box-new', v_order.code || ' box ' || v_no || ' · ' || kit_inv_item_name(v_task.kind),
          p_email);

  v_send := kit_print_send(v_order.event_id, v_station, 'order_box', array[v_code], p_email);
  if not (v_send->>'ok')::boolean then
    raise exception 'kit_corp_box_new: print failed: %', v_send->>'message';
  end if;
  return jsonb_build_object('ok', true, 'box', jsonb_build_object('code', v_code, 'no', v_no),
    'job', v_send->'jobs'->0,
    'message', 'Box ' || v_no || ' (' || v_code || '): label sent to ' || v_station);
end;
$$ language plpgsql;

-- 0047's box close: manifests MF-n, counted from the highest. (from 0047_corporate_orders.sql:1120)
create or replace function kit_corp_box_close(p_task uuid, p_station text, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_box kit_boxes;
  v_station text := upper(trim(coalesce(p_station, '')));
  v_no int;
  v_code text;
  v_send jsonb;
begin
  v_msg := kit_corp_check(p_task, p_email);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_box from kit_boxes where task_id = p_task and status = 'open' order by box_no desc limit 1 for update;
  if not found then return kit_corp_no('No open box to close'); end if;
  if not exists (select 1 from kit_box_lines where box_id = v_box.id) then
    return kit_corp_no('Nothing in this box yet');
  end if;
  if not exists (select 1 from kit_print_stations where event_id = v_box.event_id and name = v_station) then
    return kit_corp_no('Print station ' || v_station
      || ' isn''t set up: open the print station page on the laptop first');
  end if;

  select coalesce(max(no), 0) + 1 into v_no from kit_manifests where box_id = v_box.id;
  lock table kit_manifests in share row exclusive mode;
  select 'MF-' || (coalesce(max(substring(code from '^MF-(\d+)$')::int), 0) + 1) into v_code
  from kit_manifests where code ~ '^MF-[1-9]\d*$';
  update kit_manifests set current = false where box_id = v_box.id and current;
  insert into kit_manifests (box_id, no, code, created_by) values (v_box.id, v_no, v_code, p_email);
  update kit_boxes set status = 'closed', source_id = null where id = v_box.id;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (v_box.event_id, v_box.code, 'box-close', v_code, p_email);

  v_send := kit_print_send(v_box.event_id, v_station, 'manifest', array[v_code], p_email);
  if not (v_send->>'ok')::boolean then
    raise exception 'kit_corp_box_close: print failed: %', v_send->>'message';
  end if;
  return jsonb_build_object('ok', true, 'manifest', jsonb_build_object('code', v_code), 'job', v_send->'jobs'->0,
    'message', 'Box ' || v_box.box_no || ' closed: manifest sent to ' || v_station);
end;
$$ language plpgsql;

-- 0047's corporate BIB run: the file's range from kit_bib_file_range. (from 0047_corporate_orders.sql:1010)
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

  if kit_code_kind(v_folder) is distinct from 'bib_file'
     or not exists (select 1 from kit_bib_folder_list(v_order.event_id) f where f.code = v_folder) then
    return kit_corp_no('Unknown BIB file ' || v_folder);
  end if;
  select r.lo, r.hi into v_lo, v_hi from kit_bib_file_range(v_folder, kit_bib_folder_size(v_order.event_id)) r;
  if v_lo is null then return kit_corp_no('Unknown BIB file ' || v_folder); end if;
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

-- 0050's sources: a BIB run names its BIB box; the location comes through the box. (from 0050_stock_for_17_dec.sql:383)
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

-- 0055's desk setup: desk names that look like another label refused; pigeonholes A-1 (choices D, I). (from 0055_one_pigeonhole_size.sql:38)
create or replace function kit_setup_desks(
  p_event_id uuid, p_stations text[] default array['A', 'B', 'C'], p_holes int default 4, p_admin text default null
) returns jsonb as $$
declare
  s text;
  i int;
  v_stations text[];
  v_labels text[] := '{}';
  v_added int := 0;
  v_n int;
  v_retired int;
  v_busy int;
  v_stock jsonb;
begin
  if p_stations is null or cardinality(p_stations) = 0 or cardinality(p_stations) > 10 then
    return jsonb_build_object('ok', false, 'message', 'Give 1 to 10 desks');
  end if;
  if p_holes is null or p_holes not between 1 and 30 then
    return jsonb_build_object('ok', false, 'message', 'Pigeonholes per desk: 1 to 30');
  end if;

  select array_agg(distinct upper(trim(x)) order by upper(trim(x))) into v_stations from unnest(p_stations) x;
  foreach s in array v_stations loop
    if kit_desk_name_bad(s) then
      return jsonb_build_object('ok', false, 'message', 'Desk names are 1 to 3 letters and can''t look like another label (BG, CB, ZA…): ' || s);
    end if;
    for i in 1..p_holes loop
      insert into kit_pigeonholes (event_id, station, size, label)
      values (p_event_id, s, 'large', s || '-' || i)
      on conflict (event_id, label) do update set retired_at = null
      where kit_pigeonholes.retired_at is not null;
      get diagnostics v_n = row_count;
      v_added := v_added + v_n;
      v_labels := v_labels || (s || '-' || i);
    end loop;
  end loop;

  with r as (
    update kit_pigeonholes set retired_at = now()
    where event_id = p_event_id and retired_at is null and label <> all (v_labels)
    returning status
  )
  select count(*), count(*) filter (where status = 'busy') into v_retired, v_busy from r;

  v_stock := kit_seed_stock(p_event_id);

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'setup', 'desks ' || array_to_string(v_stations, '/') || ' × ' || p_holes || ' pigeonholes: '
    || v_added || ' added, ' || v_retired || ' retired, ' || (v_stock->>'added') || ' stock boxes added', p_admin);

  return jsonb_build_object('ok', true,
    'message', 'Desks ' || array_to_string(v_stations, ', ') || ' ready with ' || p_holes || ' pigeonholes each: '
      || v_added || ' added, ' || v_retired || ' retired'
      || case when v_busy > 0 then ' (' || v_busy || ' still hold an order until it is handed over)' else '' end
      || ', ' || (v_stock->>'added') || ' stock boxes added',
    'added', v_added, 'retired', v_retired, 'busyRetired', v_busy, 'stockAdded', (v_stock->>'added')::int);
end;
$$ language plpgsql;

-- 0049's floor stock seed: T-XS and A-0 (choice I). (from 0049_child_runners.sql:658)
create or replace function kit_seed_stock(p_event_id uuid)
returns jsonb as $$
declare
  v_added int := 0;
  v_n int;
  v_code text;
begin
  insert into kit_stock (event_id, code, kind, size)
  select distinct p_event_id, kit_floor_tee(r.tshirt_size), 'tshirt', upper(r.tshirt_size)
  from registrations r
  where r.event_id = p_event_id and r.payment_status = 'paid' and r.kit_tshirt
    and nullif(trim(r.tshirt_size), '') is not null
  on conflict (event_id, code) do nothing;
  get diagnostics v_n = row_count;
  v_added := v_added + v_n;

  insert into kit_stock (event_id, code, kind, station)
  select distinct p_event_id, kit_desk_stack(h.station), 'bag', h.station
  from kit_pigeonholes h
  where h.event_id = p_event_id and h.retired_at is null
  on conflict (event_id, code) do nothing;
  get diagnostics v_n = row_count;
  v_added := v_added + v_n;

  insert into kit_stock (event_id, code, kind)
  select p_event_id, 'PACK', 'bag'
  where exists (select 1 from registrations r
                where r.event_id = p_event_id and r.payment_status = 'paid' and r.kit_channel = 'corporate')
     or exists (select 1 from kit_boxes b where b.event_id = p_event_id and b.kind = 'group_box')
  on conflict (event_id, code) do nothing;
  get diagnostics v_n = row_count;
  v_added := v_added + v_n;

  for v_code in
    delete from kit_stock s
    where s.event_id = p_event_id and s.kind = 'bag' and s.count = 0 and s.station is not null
      and not exists (select 1 from kit_pigeonholes h
                      where h.event_id = p_event_id and h.retired_at is null and h.station = s.station)
    returning s.code
  loop
    update kit_bin_alerts set status = 'resolved', resolved_by = 'system', resolved_at = now()
    where event_id = p_event_id and bin_code = v_code and status = 'open';
  end loop;

  v_added := v_added + kit_seed_hero_stacks(p_event_id);

  for v_code in select code from kit_stock where event_id = p_event_id loop
    perform kit_stock_check(p_event_id, v_code);
  end loop;

  return jsonb_build_object('ok', true, 'added', v_added);
end;
$$ language plpgsql;

-- 0049's order lines: T-shirt lines from T-<size>. (from 0049_child_runners.sql:332)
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
  update kit_orders
  set bags_by_runner = bags_by_runner || jsonb_build_object(p_reg::text, coalesce((v_items->>'bags')::int, 0)),
      heroes_by_runner = heroes_by_runner || jsonb_build_object(p_reg::text, coalesce((v_items->>'superhero')::int, 0))
  where id = p_order;
end;
$$ language plpgsql;

-- 0049's order edit: T-shirt lines from T-<size>. (from 0049_child_runners.sql:360)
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

      -- Bags and the SUPERHERO BIB
      update kit_orders
      set bags_by_runner = bags_by_runner || jsonb_build_object(v_key, coalesce((v_it->>'bags')::int, 0)),
          heroes_by_runner = heroes_by_runner || jsonb_build_object(v_key, coalesce((v_it->>'superhero')::int, 0))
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

-- 0044's size swap: T-<size>. (from 0044_corporate_packing_stock.sql:223)
create or replace function kit_swap_size(p_reg_id uuid, p_size text, p_reason text, p_admin text)
returns jsonb as $$
declare
  v_old text;
  v_event uuid;
  v_name text;
  v_size text := upper(trim(p_size));
  v_line kit_order_lines;
  v_packed text;
begin
  if v_size not in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL') then
    return jsonb_build_object('ok', false, 'message', 'Invalid size');
  end if;

  select tshirt_size, event_id, full_name into v_old, v_event, v_name
  from registrations where id = p_reg_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Runner not found');
  end if;
  if v_old is null then
    return jsonb_build_object('ok', false, 'message', 'This runner has no T-shirt (child runner)');
  end if;
  if v_old = v_size then
    return jsonb_build_object('ok', false, 'message', 'Already size ' || v_size);
  end if;

  -- 0044: the shirt is in a box already (Pick & pack counted it out of its size box).
  select b.code into v_packed
  from kit_items i join kit_boxes b on b.id = i.box_id
  where i.registration_id = p_reg_id and i.kind = 'tshirt' and i.scanned_at is not null
  limit 1;
  if v_packed is not null then
    return jsonb_build_object('ok', false, 'message',
      'The T-shirt is already packed in box ' || v_packed || ': the size can''t change now');
  end if;

  select * into v_line from kit_order_lines
  where registration_id = p_reg_id and kind = 'tshirt' and status <> 'cancelled' for update;
  if found then
    if v_line.status = 'done' or v_line.picked_at is not null or v_line.opened_at is not null then
      return jsonb_build_object('ok', false, 'message',
        'The T-shirt is already being picked or packed: cancel the order and create it again');
    end if;
    update kit_order_lines set size = v_size, bin_code = kit_floor_tee(v_size) where id = v_line.id;
  end if;

  update registrations set tshirt_size = v_size where id = p_reg_id;
  update kit_items set size = v_size where registration_id = p_reg_id and kind = 'tshirt';

  insert into kit_log (event_id, action, detail, actor)
  values (v_event, 'exception', 'size swap ' || v_name || ': ' || v_old || ' -> ' || v_size
    || coalesce(' (' || nullif(trim(p_reason), '') || ')', ''), p_admin);

  return jsonb_build_object('ok', true, 'message', 'Size changed ' || v_old || ' → ' || v_size);
end;
$$ language plpgsql;

-- 0049's expo handover: the desk's kit stack is A-0 (KID- stays until 0065). (from 0049_child_runners.sql:489)
create or replace function kit_expo_handover(
  p_event_id uuid, p_code text, p_bag_code text, p_bags int, p_hero_code text, p_heroes int,
  p_runner_code text, p_admin text
) returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_bag text := upper(trim(coalesce(p_bag_code, '')));
  v_hero text := upper(trim(coalesce(p_hero_code, '')));
  v_runner text := upper(trim(coalesce(p_runner_code, '')));
  v_hint text := 'Scan the barcode on a SUPERHERO BIB once for each child.';
  v_order kit_orders;
  v_box text;
  v_stack text;
  v_bags int;
  v_heroes int;
  v_learned text;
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
  v_stack := 'KID-' || v_order.station;
  select coalesce(sum(value::text::int), 0) into v_bags from jsonb_each(v_order.bags_by_runner);
  select coalesce(sum(value::text::int), 0) into v_heroes from jsonb_each(v_order.heroes_by_runner);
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

  -- The SUPERHERO BIBs: the event's common code, scanned once per child.
  if v_heroes > 0 then
    v_learned := kit_hero_code(p_event_id);
    if v_learned is null then
      return jsonb_build_object('ok', false, 'result', 'no-hero-code',
        'message', 'The SUPERHERO BIB code isn''t learned yet: an admin learns it in Stock & desks');
    end if;
    if v_hero = '' then
      return jsonb_build_object('ok', false, 'result', 'wrong-hero', 'message', 'Scan the SUPERHERO BIB',
        'hint', v_hint);
    end if;
    if v_hero <> v_learned then
      return jsonb_build_object('ok', false, 'result', 'wrong-hero', 'message', 'That isn''t the SUPERHERO BIB code',
        'hint', v_hint);
    end if;
  end if;
  if coalesce(p_heroes, 0) <> v_heroes then
    return jsonb_build_object('ok', false, 'result', 'hero-count',
      'message', 'This order needs ' || v_heroes || case when v_heroes = 1 then ' SUPERHERO BIB' else ' SUPERHERO BIBs' end
        || ', not ' || coalesce(p_heroes, 0),
      'hint', v_hint);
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

  -- The SUPERHERO BIBs: one done line per child, taken off the KID- stack.
  insert into kit_order_lines (order_id, registration_id, kind, bin_code, status, picked_at, done_at)
  select v_order.id, e.key::uuid, 'superhero', v_stack, 'done', now(), now()
  from jsonb_each(v_order.heroes_by_runner) e, generate_series(1, e.value::text::int);
  if v_heroes > 0 then
    v_hleft := kit_stock_adjust(p_event_id, v_stack, -v_heroes, p_admin);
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

-- 0057's expo stock: the floor box is T-<size>. (from 0057_saved_kit_hold.sql:66)
create or replace function kit_expo_stock(p_event_id uuid, p_item text, p_size text)
returns jsonb as $$
  with v as (
    select
      case p_item
        when 'tshirt' then (select coalesce(sum(count), 0) from kit_stock
                            where event_id = p_event_id and code = kit_floor_tee(coalesce(p_size, '')))
        when 'kit' then (select coalesce(sum(count), 0) from kit_stock where event_id = p_event_id and kind = 'bag')
        when 'superhero' then (select coalesce(sum(count), 0) from kit_stock
                               where event_id = p_event_id and kind = 'superhero')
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
        when 'superhero' then (select coalesce(sum(e.value::text::int), 0)
                               from kit_orders o, jsonb_each(o.heroes_by_runner) e
                               where o.event_id = p_event_id and o.kind = 'expo' and o.status in ('picking', 'ready'))
        else 0 end::int open,
      kit_expo_held(p_event_id, p_item, p_size) held
  )
  select jsonb_build_object('floor', floor, 'boxes', boxes, 'open', open, 'held', held,
                            'free', greatest(floor + boxes - open - held, 0))
  from v
$$ language sql stable;

-- 0051's expo scan: a floor box label is refused by its kind. (from 0051_expo_for_18_dec.sql:566)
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
  if v_task.kind <> 'tshirt'
     or exists (select 1 from kit_pigeonholes where event_id = v_order.event_id and upper(label) = v_code) then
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

-- 0051's refill: the floor box is T-<size>, the desk stack A-0. (from 0051_expo_for_18_dec.sql:659)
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
  if b.item not in ('tshirt', 'kit', 'superhero') then
    return kit_corp_no(b.code || ' holds '
      || case when b.item = 'clip' then 'Bib clip sets' else kit_inv_item_name(b.item) || 's' end
      || ': only T-shirt, kit and SUPERHERO BIB boxes refill the floor');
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
  else
    if v_to = '' then return kit_corp_no('Scan the desk''s SUPERHERO stack (KID-A)'); end if;
    if not exists (select 1 from kit_stock where event_id = p_event_id and code = v_to and kind = 'superhero') then
      return kit_corp_no(v_to || ' isn''t a desk''s SUPERHERO stack');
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

-- ---------------------------------------------------------------------------
-- 7. The rows that exist: pigeonholes, floor stock and the codes that point at it (choice I)
-- ---------------------------------------------------------------------------
update kit_pigeonholes set label = regexp_replace(label, '^([A-Z]{1,3})(\d+)$', '\1-\2') where label ~ '^[A-Z]{1,3}\d+$';
update kit_order_lines set bin_code = kit_floor_tee(substring(bin_code from 4)) where bin_code ~ '^TS-';
update kit_order_lines set bin_code = kit_desk_stack(substring(bin_code from 5)) where bin_code ~ '^BAG-';
update kit_bin_alerts set bin_code = kit_floor_tee(substring(bin_code from 4)) where bin_code ~ '^TS-';
update kit_bin_alerts set bin_code = kit_desk_stack(substring(bin_code from 5)) where bin_code ~ '^BAG-';
update kit_refills set floor_code = kit_floor_tee(substring(floor_code from 4)) where floor_code ~ '^TS-';
update kit_refills set floor_code = kit_desk_stack(substring(floor_code from 5)) where floor_code ~ '^BAG-';
update kit_stock set code = kit_floor_tee(size) where code ~ '^TS-' and size is not null;
update kit_stock set code = kit_desk_stack(station) where code ~ '^BAG-' and station is not null;

-- ---------------------------------------------------------------------------
-- 8. Rights: service role only
-- ---------------------------------------------------------------------------
revoke all on kit_bib_boxes from anon, authenticated;
do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_0063_clean()', 'kit_code_kind(text)', 'kit_code_word(text)', 'kit_old_code(text)', 'kit_floor_tee(text)',
    'kit_desk_stack(text)', 'kit_stock_prefix(text, text)', 'kit_stock_box_next(uuid, text, text)',
    'kit_bib_file_letter(text)', 'kit_bib_file_prefix(text)', 'kit_bib_file_range(text, integer)',
    'kit_location_code_check(text)', 'kit_location_rename(uuid, text, text, text)',
    'kit_zone_create(uuid, text, integer, text, text)', 'kit_zone_create(uuid, integer, text, text)',
    'kit_desk_name_bad(text)', 'kit_location_create(uuid, text[], text)',
    'kit_stock_place(uuid, text, text, text)', 'kit_corp_zone_num(text)', 'kit_bib_folder_code(text, text, integer)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
