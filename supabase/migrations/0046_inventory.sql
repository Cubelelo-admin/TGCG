-- Inventory, Part 1 of 4 (docs/inventory-and-corporate-orders-design.md; plan: ...-plan-part1.md).
--
-- Stock comes in on 16 Dec. Inbound makes labelled stock boxes, puts them away at locations, moves them and
-- corrects their counts. An admin sets up items and lot sizes, learns the T-shirt codes, makes locations, zones and
-- BIB folder labels. A print station laptop prints every label as soon as a phone sends it.
--
--   roles                     inbound and print join the allowlist.
--   kit_stock_settings        gains bib_folder_size (default 100 keeps today's folder codes).
--   8 tables                  kit_inv_items, kit_tshirt_codes, kit_locations, kit_stock_boxes, kit_bib_folders,
--                             kit_zones, kit_print_stations, kit_print_jobs.
--   kit_bib_bin               replaces 0038's: same rules, the event's folder size, and the last folder of a prefix
--                             is capped at its top number (BF-42901-42999, not BF-42901-42100: lpad cut it).
--   kit_bib_folder_list       the folders that hold a paid runner's BIB, worked out here only (the TypeScript copy
--                             goes).
--   functions                 items, T-shirt codes, locations, zones, folder size, stock boxes (create, put away or
--                             move, correct), print queue (send, take, done). Each answers {ok, message, ...}.
--
-- Choices:
--   D  The BIB folder size can't change once a folder is put away, or while an expo order is open: a picker's BIB
--      line stores its folder code.
--   E  The last folder of a prefix stops at its top number (see kit_bib_bin above).
--   G  The station claims a job (printing) before printing it; one still printing after 60 seconds goes back to
--      waiting, so a laptop that reloads mid-print prints it again instead of losing it.
--
-- Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. Roles and the BIB folder size
-- ---------------------------------------------------------------------------
alter table admin_allowlist drop constraint if exists admin_allowlist_role_check;
alter table admin_allowlist add constraint admin_allowlist_role_check
  check (role in ('admin', 'desk', 'picker', 'handover', 'restock', 'inbound', 'print'));

alter table kit_stock_settings
  add column if not exists bib_folder_size int not null default 100 check (bib_folder_size between 10 and 1000);

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------
create table if not exists kit_inv_items (
  event_id uuid not null references events (id) on delete cascade,
  item text not null check (item in ('tshirt', 'bib', 'bag', 'bottle', 'napkin', 'clip', 'kit')),
  lot_sizes int[] not null default '{}',                 -- presets offered at inbound, e.g. {50,100}
  weigh boolean not null default false,
  unit_g numeric(10, 3) check (unit_g > 0),             -- one item's weight, e.g. a clip set 12.5
  tolerance_pct numeric(5, 2) not null default 2 check (tolerance_pct between 0 and 50),
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (event_id, item),
  check (not weigh or unit_g is not null),
  check (not weigh or item not in ('tshirt', 'bib'))
);

create table if not exists kit_tshirt_codes (
  event_id uuid not null references events (id) on delete cascade,
  code text not null,                                   -- upper(trim(scan))
  size text not null check (size in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL')),
  learned_by text,
  learned_at timestamptz not null default now(),
  primary key (event_id, code),
  unique (event_id, size)                               -- decision 25: one code per size
);

create sequence if not exists kit_location_seq;
create table if not exists kit_locations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  code text not null unique,                            -- LOC-0001
  name text not null check (length(name) between 1 and 60),
  created_by text,
  created_at timestamptz not null default now()
);
create unique index if not exists kit_locations_name_idx on kit_locations (event_id, lower(name));

create sequence if not exists kit_stock_box_seq;
create table if not exists kit_stock_boxes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  code text not null unique,                            -- SB-000123
  item text not null check (item in ('tshirt', 'bag', 'bottle', 'napkin', 'clip', 'kit')),
  size text check (size in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL')),
  qty_in int not null check (qty_in between 1 and 10000),
  qty_left int not null check (qty_left between 0 and 100000),
  location_id uuid references kit_locations (id),       -- null = not put away yet
  status text not null default 'stock' check (status in ('stock', 'whole', 'empty')),
  created_by text,
  created_at timestamptz not null default now(),
  put_away_by text,
  put_away_at timestamptz,
  check ((item = 'tshirt') = (size is not null))
);
create index if not exists kit_stock_boxes_item_idx on kit_stock_boxes (event_id, item, size, status);

create table if not exists kit_bib_folders (
  event_id uuid not null references events (id) on delete cascade,
  code text not null,                                   -- BF-21001-21100 (a row only once put away)
  location_id uuid not null references kit_locations (id),
  put_away_by text,
  put_away_at timestamptz not null default now(),
  primary key (event_id, code)
);

create table if not exists kit_zones (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  code text not null,                                   -- Z-01
  size_tag text not null check (size_tag in ('large', 'medium', 'small')),
  order_id uuid references kit_orders (id),             -- Part 2: the order holding it
  created_by text,
  created_at timestamptz not null default now(),
  unique (event_id, code)
);

create table if not exists kit_print_stations (
  event_id uuid not null references events (id) on delete cascade,
  name text not null check (name ~ '^[A-Z0-9]{1,6}$'),  -- P1
  last_seen_at timestamptz not null default now(),
  last_seen_by text,
  primary key (event_id, name)
);

create table if not exists kit_print_jobs (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  station text not null,
  kind text not null check (kind in ('stock_box', 'location', 'zone', 'bib_folder', 'order_box', 'manifest')),
  ref text not null,                                    -- the code; the station draws the label from it
  status text not null default 'waiting' check (status in ('waiting', 'printing', 'printed')),
  sent_by text,
  sent_at timestamptz not null default now(),
  taken_at timestamptz,
  printed_at timestamptz
);
create index if not exists kit_print_jobs_queue_idx on kit_print_jobs (event_id, station, status, sent_at);

alter table kit_inv_items enable row level security;
alter table kit_tshirt_codes enable row level security;
alter table kit_locations enable row level security;
alter table kit_stock_boxes enable row level security;
alter table kit_bib_folders enable row level security;
alter table kit_zones enable row level security;
alter table kit_print_stations enable row level security;
alter table kit_print_jobs enable row level security;

-- ---------------------------------------------------------------------------
-- 3. Helpers
-- ---------------------------------------------------------------------------
create or replace function kit_inv_item_name(p_item text)
returns text as $$
  select case p_item
    when 'tshirt' then 'T-shirt' when 'bib' then 'BIB' when 'bag' then 'Bag' when 'bottle' then 'Bottle'
    when 'napkin' then 'Napkin' when 'clip' then 'Bib clip set' when 'kit' then 'Kit' end
$$ language sql immutable;

create or replace function kit_bib_folder_size(p_event_id uuid)
returns int as $$
  select coalesce((select bib_folder_size from kit_stock_settings where event_id = p_event_id), 100)
$$ language sql stable;

-- The folder a BIB is filed in: BF-<prefix><from>-<prefix><to>, folders of p_size numbers. The last folder of a
-- prefix stops at its top number (choice E), so the padding never cuts a digit off.
create or replace function kit_bib_folder_code(p_prefix text, p_bib text, p_size int)
returns text as $$
declare
  v_digits int := 5 - length(p_prefix);
  v_size int := coalesce(p_size, 100);
  v_file int;
  v_from int;
  v_to int;
begin
  v_file := (substring(p_bib from length(p_prefix) + 1)::int - 1) / v_size;
  v_from := v_file * v_size + 1;
  v_to := least((v_file + 1) * v_size, (10 ^ v_digits)::int - 1);
  return 'BF-' || p_prefix || lpad(v_from::text, v_digits, '0') || '-' || p_prefix || lpad(v_to::text, v_digits, '0');
end;
$$ language plpgsql immutable;

-- 0038's rules (a 7xxxx BIB is filed by its own number; BF-MISC for no BIB / SUPERHERO / no prefix / not a
-- number), with the event's folder size.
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

  if v_bib ~ '^7\d{4}$' then
    v_prefix := '7';
  end if;
  if v_bib is null or v_bib = 'SUPERHERO' or v_prefix is null or v_bib !~ '^\d+$' then
    return 'BF-MISC';
  end if;
  return kit_bib_folder_code(v_prefix, v_bib, kit_bib_folder_size(v_event));
end;
$$ language plpgsql stable;

-- One row per folder holding a paid runner's BIB (not SUPERHERO): how many BIBs, how many of them expo and
-- corporate, and the categories. Same rules as kit_bib_bin.
create or replace function kit_bib_folder_list(p_event_id uuid)
returns table (code text, bibs int, expo int, corporate int, categories text[]) as $$
  with sz as (select kit_bib_folder_size(p_event_id) as n),
  rr as (
    select r.bib_number as bib, r.kit_channel as channel, tc.name as category,
           case when r.bib_number ~ '^7\d{4}$' then '7' else tc.bib_prefix end as prefix
    from registrations r join ticket_categories tc on tc.id = r.ticket_category_id
    where r.event_id = p_event_id and r.payment_status = 'paid'
      and r.bib_number is not null and r.bib_number <> 'SUPERHERO'
  )
  select case when rr.prefix is null or rr.bib !~ '^\d+$' then 'BF-MISC'
              else kit_bib_folder_code(rr.prefix, rr.bib, sz.n) end as folder,
         count(*)::int,
         (count(*) filter (where rr.channel is distinct from 'corporate'))::int,
         (count(*) filter (where rr.channel = 'corporate'))::int,
         array_agg(distinct rr.category order by rr.category)
  from rr cross join sz
  group by 1
  order by 1
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 4. Admin setup
-- ---------------------------------------------------------------------------
create or replace function kit_inv_item_save(
  p_event_id uuid, p_item text, p_lot_sizes int[], p_weigh boolean, p_unit_g numeric, p_tolerance_pct numeric,
  p_admin text
) returns jsonb as $$
declare
  v_name text := kit_inv_item_name(p_item);
  v_lots int[];
  v_weigh boolean := coalesce(p_weigh, false);
  v_unit numeric := case when p_unit_g > 0 and p_unit_g < 1000000 then p_unit_g end;
  v_tol numeric := coalesce(p_tolerance_pct, 2);
begin
  if v_name is null then
    return jsonb_build_object('ok', false, 'message', 'Unknown item');
  end if;
  if exists (select 1 from unnest(coalesce(p_lot_sizes, '{}')) x where x is null or x not between 1 and 10000) then
    return jsonb_build_object('ok', false, 'message', 'Lot sizes are 1 to 10000, at most 6 of them');
  end if;
  select coalesce(array_agg(distinct x order by x), '{}') into v_lots from unnest(coalesce(p_lot_sizes, '{}')) x;
  if cardinality(v_lots) > 6 then
    return jsonb_build_object('ok', false, 'message', 'Lot sizes are 1 to 10000, at most 6 of them');
  end if;
  if v_weigh and p_item in ('tshirt', 'bib') then
    return jsonb_build_object('ok', false, 'message', 'T-shirts and BIBs carry a code: they are scanned, not weighed');
  end if;
  if v_weigh and v_unit is null then
    return jsonb_build_object('ok', false, 'message', 'Type the weight of one ' || v_name || ' in grams');
  end if;
  if v_tol not between 0 and 50 then
    return jsonb_build_object('ok', false, 'message', 'The tolerance must be between 0% and 50%');
  end if;

  insert into kit_inv_items (event_id, item, lot_sizes, weigh, unit_g, tolerance_pct, updated_by, updated_at)
  values (p_event_id, p_item, v_lots, v_weigh, v_unit, v_tol, p_admin, now())
  on conflict (event_id, item) do update
  set lot_sizes = excluded.lot_sizes, weigh = excluded.weigh, unit_g = excluded.unit_g,
      tolerance_pct = excluded.tolerance_pct, updated_by = excluded.updated_by, updated_at = now();

  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, p_item, 'inv-item',
    v_name || ': lots ' || coalesce(nullif(array_to_string(v_lots, ', '), ''), 'none')
      || case when v_weigh then ' · weigh ' || v_unit || ' g ± ' || v_tol || '%' else '' end,
    p_admin);
  return jsonb_build_object('ok', true, 'message', 'Saved: ' || v_name);
end;
$$ language plpgsql;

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
  if v_code ~ '^(SB|LOC|BF|Z|KB|MF|TS|BAG|CT|O)-' then
    return jsonb_build_object('ok', false, 'message', 'That is one of our labels: scan the QR on the T-shirt');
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

create or replace function kit_location_create(p_event_id uuid, p_names text[], p_admin text)
returns jsonb as $$
declare
  v_names text[];
  v_name text;
  v_n bigint;
  v_code text;
  v_codes text[] := '{}';
begin
  select coalesce(array_agg(n order by ord), '{}') into v_names
  from (select btrim(x, E' \t\r\n') as n, ord from unnest(coalesce(p_names, '{}')) with ordinality u(x, ord)) t
  where n <> '';
  if cardinality(v_names) not between 1 and 100 then
    return jsonb_build_object('ok', false, 'message', 'Type 1 to 100 location names, one per line');
  end if;
  if exists (select 1 from unnest(v_names) n where length(n) > 60) then
    return jsonb_build_object('ok', false, 'message', 'Location names are at most 60 characters');
  end if;

  select n into v_name from unnest(v_names) with ordinality u(n, ord)
  where exists (select 1 from kit_locations l where l.event_id = p_event_id and lower(l.name) = lower(n))
  order by ord limit 1;
  if v_name is null then
    select n into v_name
    from (select n, ord, row_number() over (partition by lower(n) order by ord) as rn
          from unnest(v_names) with ordinality u(n, ord)) t
    where rn > 1 order by ord limit 1;
  end if;
  if v_name is not null then
    return jsonb_build_object('ok', false, 'message', v_name || ' already exists');
  end if;

  foreach v_name in array v_names loop
    v_n := nextval('kit_location_seq');
    v_code := 'LOC-' || lpad(v_n::text, greatest(4, length(v_n::text)), '0');
    insert into kit_locations (event_id, code, name, created_by) values (p_event_id, v_code, v_name, p_admin);
    insert into kit_log (event_id, box_code, action, detail, actor)
    values (p_event_id, v_code, 'location', v_name, p_admin);
    v_codes := v_codes || v_code;
  end loop;

  return jsonb_build_object('ok', true, 'codes', to_jsonb(v_codes), 'message',
    cardinality(v_codes) || case when cardinality(v_codes) = 1 then ' location added' else ' locations added' end);
end;
$$ language plpgsql;

create or replace function kit_zone_create(p_event_id uuid, p_count int, p_size_tag text, p_admin text)
returns jsonb as $$
declare
  v_tag text := lower(trim(coalesce(p_size_tag, '')));
  v_max int;
  v_code text;
  v_codes text[] := '{}';
begin
  if p_count is null or p_count not between 1 and 50 then
    return jsonb_build_object('ok', false, 'message', 'Add 1 to 50 zones at a time');
  end if;
  if v_tag not in ('large', 'medium', 'small') then
    return jsonb_build_object('ok', false, 'message', 'Size is large, medium or small');
  end if;

  -- Numbered on from the event's highest zone: one maker at a time.
  lock table kit_zones in share row exclusive mode;
  select coalesce(max(substring(code from 3)::int), 0) into v_max
  from kit_zones where event_id = p_event_id and code ~ '^Z-\d{1,6}$';

  for i in 1 .. p_count loop
    v_code := 'Z-' || lpad((v_max + i)::text, greatest(2, length((v_max + i)::text)), '0');  -- Z-99, then Z-100
    insert into kit_zones (event_id, code, size_tag, created_by) values (p_event_id, v_code, v_tag, p_admin);
    insert into kit_log (event_id, box_code, action, detail, actor) values (p_event_id, v_code, 'zone', v_tag, p_admin);
    v_codes := v_codes || v_code;
  end loop;

  return jsonb_build_object('ok', true, 'codes', to_jsonb(v_codes), 'message',
    p_count || case when p_count = 1 then ' zone added' else ' zones added' end);
end;
$$ language plpgsql;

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

-- ---------------------------------------------------------------------------
-- 5. Inbound
-- ---------------------------------------------------------------------------
create or replace function kit_stock_box_create(
  p_event_id uuid, p_item text, p_size text, p_lot int, p_count int, p_admin text
) returns jsonb as $$
declare
  v_item text := lower(trim(coalesce(p_item, '')));
  v_size text;
  v_n bigint;
  v_code text;
  v_codes text[] := '{}';
  v_what text;
begin
  if v_item = 'bib' then
    return jsonb_build_object('ok', false, 'message', 'BIBs stay in their folders: no stock boxes');
  end if;
  if v_item = 'kit' then
    return jsonb_build_object('ok', false, 'message', 'Kit boxes are made with Make kits');
  end if;
  if v_item not in ('tshirt', 'bag', 'bottle', 'napkin', 'clip') then
    return jsonb_build_object('ok', false, 'message', 'Unknown item');
  end if;
  if v_item = 'tshirt' then
    v_size := upper(trim(coalesce(p_size, '')));
    if v_size not in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL') then
      return jsonb_build_object('ok', false, 'message', 'Pick the T-shirt size');
    end if;
  end if;
  if p_lot is null or p_lot not between 1 and 10000 then
    return jsonb_build_object('ok', false, 'message', 'A box holds 1 to 10000');
  end if;
  if p_count is null or p_count not between 1 and 200 then
    return jsonb_build_object('ok', false, 'message', 'Make 1 to 200 boxes at a time');
  end if;

  v_what := p_lot || ' × ' || kit_inv_item_name(v_item) || coalesce(' ' || v_size, '');
  for i in 1 .. p_count loop
    v_n := nextval('kit_stock_box_seq');
    v_code := 'SB-' || lpad(v_n::text, greatest(6, length(v_n::text)), '0');
    insert into kit_stock_boxes (event_id, code, item, size, qty_in, qty_left, created_by)
    values (p_event_id, v_code, v_item, v_size, p_lot, p_lot, p_admin);
    insert into kit_log (event_id, box_code, action, detail, actor)
    values (p_event_id, v_code, 'stock-create', v_what, p_admin);
    v_codes := v_codes || v_code;
  end loop;

  return jsonb_build_object('ok', true, 'codes', to_jsonb(v_codes), 'message',
    p_count || case when p_count = 1 then ' box of ' else ' boxes of ' end || v_what || ' made');
end;
$$ language plpgsql;

-- Put away or move (choice B): the box (SB-) or BIB folder (BF-), then the location (LOC-).
create or replace function kit_stock_place(p_event_id uuid, p_box text, p_location text, p_actor text)
returns jsonb as $$
declare
  v_box text := upper(trim(coalesce(p_box, '')));
  v_loc text := upper(trim(coalesce(p_location, '')));
  v_l kit_locations%rowtype;
  v_b kit_stock_boxes%rowtype;
  v_old uuid;
  v_old_name text;
  v_what text;
  v_res jsonb;
begin
  if v_loc !~ '^LOC-' then
    return jsonb_build_object('ok', false, 'message', 'Scan a location label (LOC-…) after the box');
  end if;
  select * into v_l from kit_locations where event_id = p_event_id and code = v_loc;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Unknown location ' || v_loc);
  end if;

  if v_box like 'SB-%' then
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
                                'location', v_l.name);
  elsif v_box like 'BF-%' then
    -- The folder size can't change under a put away (kit_bib_folder_size_save locks this row for update).
    perform 1 from kit_stock_settings where event_id = p_event_id for share;
    if not exists (select 1 from kit_bib_folder_list(p_event_id) f where f.code = v_box) then
      return jsonb_build_object('ok', false, 'message',
        v_box || ' is not a BIB folder of this event (folders of ' || kit_bib_folder_size(p_event_id) || ')');
    end if;
    select location_id into v_old from kit_bib_folders where event_id = p_event_id and code = v_box for update;
    v_what := 'BIB folder ' || v_box;
    v_res := jsonb_build_object('code', v_box, 'location', v_l.name);
  else
    return jsonb_build_object('ok', false, 'message', 'Scan a stock box (SB-…) or BIB folder (BF-…) label');
  end if;

  if v_old = v_l.id then
    return v_res || jsonb_build_object('ok', true, 'result', 'same', 'message', v_what || ' is already at ' || v_l.name);
  end if;

  if v_old is null then
    if v_box like 'SB-%' then
      update kit_stock_boxes set location_id = v_l.id, put_away_at = now(), put_away_by = p_actor where id = v_b.id;
    else
      insert into kit_bib_folders (event_id, code, location_id, put_away_by, put_away_at)
      values (p_event_id, v_box, v_l.id, p_actor, now())
      on conflict (event_id, code) do update set location_id = excluded.location_id;
    end if;
    insert into kit_log (event_id, box_code, action, detail, actor)
    values (p_event_id, v_box, 'put-away', v_l.code || ' ' || v_l.name, p_actor);
    return v_res || jsonb_build_object('ok', true, 'result', 'put_away', 'message', v_what || ' put away at ' || v_l.name);
  end if;

  select name into v_old_name from kit_locations where id = v_old;
  if v_box like 'SB-%' then
    update kit_stock_boxes set location_id = v_l.id where id = v_b.id;
  else
    update kit_bib_folders set location_id = v_l.id where event_id = p_event_id and code = v_box;
  end if;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, v_box, 'move', v_old_name || ' → ' || v_l.name, p_actor);
  return v_res || jsonb_build_object('ok', true, 'result', 'moved',
    'message', v_what || ' moved from ' || v_old_name || ' to ' || v_l.name);
end;
$$ language plpgsql;

create or replace function kit_stock_box_correct(p_event_id uuid, p_box text, p_count int, p_reason text, p_actor text)
returns jsonb as $$
declare
  v_box text := upper(trim(coalesce(p_box, '')));
  v_reason text := trim(coalesce(p_reason, ''));
  v_b kit_stock_boxes%rowtype;
  v_status text;
begin
  if length(v_reason) < 3 then
    return jsonb_build_object('ok', false, 'message', 'A reason is required');
  end if;
  if p_count is null or p_count not between 0 and 100000 then
    return jsonb_build_object('ok', false, 'message', 'Type the counted number');
  end if;
  select * into v_b from kit_stock_boxes where event_id = p_event_id and code = v_box for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Unknown stock box ' || v_box);
  end if;
  if v_b.status = 'whole' then
    return jsonb_build_object('ok', false, 'message', v_box || ' went out whole in an order: correct the order box instead');
  end if;
  if v_b.qty_left = p_count then
    return jsonb_build_object('ok', true, 'message', v_box || ' already holds ' || p_count,
                              'qtyLeft', p_count, 'status', v_b.status);
  end if;

  v_status := case when p_count = 0 then 'empty' else 'stock' end;
  update kit_stock_boxes set qty_left = p_count, status = v_status where id = v_b.id;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, v_box, 'stock-correct', v_b.qty_left || ' → ' || p_count || ' · ' || left(v_reason, 200), p_actor);
  return jsonb_build_object('ok', true, 'message', v_box || ': ' || v_b.qty_left || ' → ' || p_count,
                            'qtyLeft', p_count, 'status', v_status);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 6. Print station
-- ---------------------------------------------------------------------------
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
  if v_kind in ('order_box', 'manifest') then
    return jsonb_build_object('ok', false, 'message', 'This label kind comes with corporate packing');
  end if;
  if v_kind not in ('stock_box', 'location', 'zone', 'bib_folder') then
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
    else not (r = any (v_folders)) end
  order by ord limit 1;
  if v_bad is not null then
    return jsonb_build_object('ok', false, 'message', 'Unknown '
      || case v_kind when 'stock_box' then 'stock box' when 'bib_folder' then 'BIB folder' else v_kind end
      || ' ' || v_bad);
  end if;

  -- One microsecond apart, so the station prints them in the order sent.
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

-- The station's poll, every 2 seconds: says it is alive, puts back a job stuck printing (choice G), claims the
-- oldest waiting job.
create or replace function kit_print_take(p_event_id uuid, p_station text, p_actor text)
returns jsonb as $$
declare
  v_station text := upper(trim(coalesce(p_station, '')));
  v_job kit_print_jobs%rowtype;
begin
  if v_station !~ '^[A-Z0-9]{1,6}$' then
    return jsonb_build_object('ok', false, 'message', 'Station names are 1 to 6 letters or digits');
  end if;

  insert into kit_print_stations (event_id, name, last_seen_at, last_seen_by)
  values (p_event_id, v_station, now(), p_actor)
  on conflict (event_id, name) do update set last_seen_at = now(), last_seen_by = excluded.last_seen_by;

  update kit_print_jobs set status = 'waiting', taken_at = null
  where event_id = p_event_id and station = v_station and status = 'printing'
    and taken_at < now() - interval '60 seconds';

  select * into v_job from kit_print_jobs
  where event_id = p_event_id and station = v_station and status = 'waiting'
  order by sent_at, id limit 1
  for update skip locked;
  if not found then
    return jsonb_build_object('ok', true, 'job', null);
  end if;

  update kit_print_jobs set status = 'printing', taken_at = now() where id = v_job.id;
  return jsonb_build_object('ok', true, 'job', jsonb_build_object('id', v_job.id, 'kind', v_job.kind, 'ref', v_job.ref));
end;
$$ language plpgsql;

create or replace function kit_print_done(p_job uuid, p_station text)
returns jsonb as $$
begin
  update kit_print_jobs set status = 'printed', printed_at = now()
  where id = p_job and station = upper(trim(coalesce(p_station, ''))) and status = 'printing';
  if not found then
    return jsonb_build_object('ok', false, 'message', 'This job isn''t being printed here');
  end if;
  return jsonb_build_object('ok', true, 'message', 'Printed');
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 7. Lock the functions down to the service role
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'kit_inv_item_name(text)',
    'kit_bib_folder_size(uuid)',
    'kit_bib_folder_code(text, text, int)',
    'kit_bib_bin(uuid)',
    'kit_bib_folder_list(uuid)',
    'kit_inv_item_save(uuid, text, int[], boolean, numeric, numeric, text)',
    'kit_tshirt_code_learn(uuid, text, text, text)',
    'kit_location_create(uuid, text[], text)',
    'kit_zone_create(uuid, int, text, text)',
    'kit_bib_folder_size_save(uuid, int, text)',
    'kit_stock_box_create(uuid, text, text, int, int, text)',
    'kit_stock_place(uuid, text, text, text)',
    'kit_stock_box_correct(uuid, text, int, text, text)',
    'kit_print_send(uuid, text, text, text[], text)',
    'kit_print_take(uuid, text, text)',
    'kit_print_done(uuid, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
