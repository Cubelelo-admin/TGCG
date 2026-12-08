-- Stock for 17 Dec (docs/inventory-and-corporate-orders-design.md decisions 34-41; plan: docs/stock-for-17-dec-plan.md).
--
-- On 17 Dec inbound, corporate packing and kit making run in parallel from the same stock. Any item can be Retail (for
-- the expo). The retail need per item and size is the expo runners' kits plus a spare; inbound marks new boxes Retail
-- until it is met. An admin moves an unopened box between Retail and Corporate. Pick suggestions are last in, first
-- out. An admin can mark corporate orders Pack first. The kit prep team makes kits from Retail stock.
--
--   kit_stock_boxes       Retail (for_expo) on any item, a kit box always Retail; supplier_ref; build_id.
--   kit_stock_settings    retail_spare_pct (default 5).
--   kit_orders            pack_first_at.
--   kit_kit_builds, kit_kit_build_lines   new: a kit build (MK-0001) and the stock it took.
--   new                   kit_retail_need, kit_retail_have, kit_retail_board, kit_retail_spare_save, kit_item_key,
--                         kit_inbound_list, kit_stock_box_retail, kit_corp_pack_first, kit_kit_build_start, _source,
--                         _add, _undo, _finish, _cancel, _state (and their helpers).
--   replaced              kit_corp_sources (last in, first out), kit_dispatch (Pack first order).
--   unchanged             0047's kit_stock_box_create (7 inputs) and kit_stock_box_set_expo: the 0047 and 0049 tests
--                         check their T-shirt-only Retail rule; the app stops calling them.
--
-- Choices (plan):
--   A  Retail is for_expo. 0047's refusal "SB-... is set aside for the expo" stays.
--   B  Need = ceil(expo runners who get the item x (100 + spare) / 100), by kit_default_items.
--   C  Retail holds = qty_left of Retail stock boxes + what kit builds took from them (kits: kit boxes' qty_left).
--   D  kit_inbound_list marks each box Retail while Retail holds less than the need, then Corporate. Dry run = same.
--   E  kit_stock_box_retail: an unopened box only (nothing taken, nobody counting from it). Kit boxes never move.
--   F  Labels (app).   G  Packing list file (app); item names by kit_item_key.
--   H  kit_corp_sources: whole unopened boxes newest put away first; the rest from an open box, else the newest.
--   I  kit_dispatch: corporate tasks by pack_first_at (nulls last), then queued_at.
--   J  Kit builds: one open per person; Retail bags, bottles, napkins, bib clip sets; kit boxes are SB- boxes.
--   K  Roles (app).   L  Expo refills, support desk, alerts: 0051 and 0052.
--
-- Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. The data
-- ---------------------------------------------------------------------------
alter table kit_stock_boxes drop constraint if exists kit_stock_boxes_for_expo_check;
alter table kit_stock_boxes add constraint kit_stock_boxes_for_expo_check check (item <> 'kit' or for_expo);
alter table kit_stock_boxes add column if not exists supplier_ref text;
alter table kit_stock_boxes drop constraint if exists kit_stock_boxes_supplier_ref_check;
alter table kit_stock_boxes add constraint kit_stock_boxes_supplier_ref_check
  check (supplier_ref is null or length(supplier_ref) between 1 and 40);

alter table kit_stock_settings add column if not exists retail_spare_pct int not null default 5;
alter table kit_stock_settings drop constraint if exists kit_stock_settings_retail_spare_pct_check;
alter table kit_stock_settings add constraint kit_stock_settings_retail_spare_pct_check
  check (retail_spare_pct between 0 and 50);
alter table kit_orders add column if not exists pack_first_at timestamptz;

create sequence if not exists kit_kit_build_seq;
create table if not exists kit_kit_builds (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  code text not null unique,                                 -- MK-0001
  qty int not null check (qty between 1 and 5000),          -- N kits
  status text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  source_id uuid references kit_stock_boxes (id),            -- the Retail box being counted from
  lot int check (lot between 1 and 10000),                   -- the kit box size, set at finish
  created_by text not null,
  created_at timestamptz not null default clock_timestamp(),
  done_at timestamptz
);
create unique index if not exists kit_kit_builds_open_idx on kit_kit_builds (event_id, created_by)
  where status = 'open';

create table if not exists kit_kit_build_lines (
  id uuid primary key default gen_random_uuid(),
  build_id uuid not null references kit_kit_builds (id) on delete cascade,
  stock_box_id uuid not null references kit_stock_boxes (id),
  item text not null check (item in ('bag', 'bottle', 'napkin', 'clip')),
  qty int not null check (qty between 1 and 10000),
  how text not null check (how in ('typed', 'weighed')),
  grams numeric(12, 2),
  added_by text not null,
  added_at timestamptz not null default clock_timestamp()    -- undo takes the last one, even in one transaction
);
create index if not exists kit_kit_build_lines_build_idx on kit_kit_build_lines (build_id, added_at);
create index if not exists kit_kit_build_lines_box_idx on kit_kit_build_lines (stock_box_id);

alter table kit_stock_boxes add column if not exists build_id uuid references kit_kit_builds (id);

alter table kit_kit_builds enable row level security;
alter table kit_kit_build_lines enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Retail need and holdings (choices B, C)
-- ---------------------------------------------------------------------------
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
    union all
    select 'superhero', null::text, (select coalesce(sum(coalesce((r.i->>'superhero')::int, 0)), 0) from r)::int
  )
  select c.it, c.sz, c.n, ceil(c.n * (100 + s.pct) / 100.0)::int
  from c cross join s
  where c.n > 0
$$ language sql stable;

create or replace function kit_retail_have(p_event_id uuid, p_item text, p_size text) returns int as $$
  select (coalesce((select sum(qty_left) from kit_stock_boxes
                    where event_id = p_event_id and item = p_item and size is not distinct from p_size
                      and for_expo and status = 'stock'), 0)
        + coalesce((select sum(l.qty) from kit_kit_build_lines l join kit_kit_builds b on b.id = l.build_id
                    where b.event_id = p_event_id and l.item = p_item and p_size is null), 0))::int
$$ language sql stable;

create or replace function kit_retail_board(p_event_id uuid) returns jsonb as $$
  with n as (select * from kit_retail_need(p_event_id)),
  b as (
    select sb.item, sb.size,
           count(*) filter (where sb.for_expo)::int rb,
           coalesce(sum(sb.qty_left) filter (where sb.for_expo), 0)::int rl,
           count(*) filter (where not sb.for_expo)::int cb,
           coalesce(sum(sb.qty_left) filter (where not sb.for_expo), 0)::int cl,
           count(*) filter (where sb.location_id is null)::int w
    from kit_stock_boxes sb
    where sb.event_id = p_event_id and sb.status = 'stock'
    group by sb.item, sb.size
  ),
  k as (
    select coalesce(n.item, b.item) item, coalesce(n.size, b.size) size,
           coalesce(n.runners, 0) runners, coalesce(n.need, 0) need,
           coalesce(b.rb, 0) rb, coalesce(b.rl, 0) rl, coalesce(b.cb, 0) cb, coalesce(b.cl, 0) cl, coalesce(b.w, 0) w
    from n full join b on b.item = n.item and coalesce(b.size, '') = coalesce(n.size, '')
  )
  select jsonb_build_object(
    'sparePct', coalesce((select retail_spare_pct from kit_stock_settings where event_id = p_event_id), 5),
    'noSize', (select count(*) from registrations g
               where g.event_id = p_event_id and g.payment_status = 'paid' and g.kit_channel = 'expo'
                 and g.kit_tshirt and g.tshirt_size is null and g.bib_number is distinct from 'SUPERHERO'),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'item', k.item, 'size', k.size, 'runners', k.runners, 'need', k.need,
               'have', kit_retail_have(p_event_id, k.item, k.size),
               'retailBoxes', k.rb, 'retailLeft', k.rl, 'corporateBoxes', k.cb, 'corporateLeft', k.cl,
               'waitingBoxes', k.w)
             order by coalesce(array_position(array['tshirt', 'superhero', 'bag', 'bottle', 'napkin', 'clip', 'kit'],
                                              k.item), 99),
                      kit_size_rank(k.size))
      from k), '[]'::jsonb),
    'openBuilds', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'code', x.code, 'qty', x.qty, 'by', x.created_by)
                       order by x.created_at)
      from kit_kit_builds x where x.event_id = p_event_id and x.status = 'open'), '[]'::jsonb))
$$ language sql stable;

create or replace function kit_retail_spare_save(p_event_id uuid, p_pct int, p_admin text) returns jsonb as $$
begin
  if p_pct is null or p_pct not between 0 and 50 then
    return kit_corp_no('The spare is 0 to 50%');
  end if;
  insert into kit_stock_settings (event_id, retail_spare_pct, updated_by, updated_at)
  values (p_event_id, p_pct, p_admin, now())
  on conflict (event_id) do update
  set retail_spare_pct = excluded.retail_spare_pct, updated_by = excluded.updated_by, updated_at = now();
  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'stock', 'settings: retail spare ' || p_pct || '%', p_admin);
  return jsonb_build_object('ok', true, 'message', 'Saved: retail need = expo runners + ' || p_pct || '%');
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 3. Inbound (choices D, G)
-- ---------------------------------------------------------------------------
create or replace function kit_item_key(p_name text) returns text as $$
  select case regexp_replace(lower(coalesce(p_name, '')), '[^a-z]', '', 'g')
    when 'tshirt' then 'tshirt' when 'tshirts' then 'tshirt' when 'tee' then 'tshirt'
    when 'superhero' then 'superhero' when 'superherobib' then 'superhero' when 'superherobibs' then 'superhero'
    when 'bag' then 'bag' when 'bags' then 'bag' when 'kitbag' then 'bag' when 'kitbags' then 'bag'
    when 'bottle' then 'bottle' when 'bottles' then 'bottle'
    when 'napkin' then 'napkin' when 'napkins' then 'napkin'
    when 'clip' then 'clip' when 'clips' then 'clip' when 'bibclip' then 'clip' when 'bibclips' then 'clip'
    when 'bibclipset' then 'clip' when 'bibclipsets' then 'clip'
    when 'kit' then 'kit' when 'kits' then 'kit'
    when 'bib' then 'bib' when 'bibs' then 'bib'
  end
$$ language sql immutable;

-- "3 Retail, 1 Corporate"; "all Retail" / "Retail" when one side only.
create or replace function kit_retail_split(p_retail int, p_corporate int) returns text as $$
  select case
    when p_corporate = 0 then case when p_retail = 1 then 'Retail' else 'all Retail' end
    when p_retail = 0 then case when p_corporate = 1 then 'Corporate' else 'all Corporate' end
    else p_retail || ' Retail, ' || p_corporate || ' Corporate' end
$$ language sql immutable;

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
        v_n := nextval('kit_stock_box_seq');
        v_code := 'SB-' || lpad(v_n::text, greatest(6, length(v_n::text)), '0');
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

-- ---------------------------------------------------------------------------
-- 4. Moving a box (choice E)
-- ---------------------------------------------------------------------------
create or replace function kit_stock_box_retail(p_event_id uuid, p_box text, p_retail boolean, p_admin text)
returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_box, '')));
  v_to boolean := coalesce(p_retail, false);
  b kit_stock_boxes;
  v_need int;
begin
  select * into b from kit_stock_boxes where event_id = p_event_id and code = v_code for update;
  if not found then return kit_corp_no('Unknown stock box ' || v_code); end if;
  if b.item = 'kit' then return kit_corp_no('Kit boxes are always Retail'); end if;
  if b.status <> 'stock' then return kit_corp_no(b.code || ' isn''t stock any more'); end if;
  if exists (select 1 from kit_box_lines where stock_box_id = b.id)
     or exists (select 1 from kit_kit_build_lines where stock_box_id = b.id)
     or exists (select 1 from kit_boxes where source_id = b.id and status = 'open')
     or exists (select 1 from kit_kit_builds where source_id = b.id and status = 'open') then
    return kit_corp_no(b.code || ' is already open: only an unopened box moves between Retail and Corporate');
  end if;
  if b.for_expo = v_to then
    return jsonb_build_object('ok', true, 'message',
      b.code || ' is already ' || case when v_to then 'Retail' else 'Corporate' end);
  end if;

  update kit_stock_boxes set for_expo = v_to where id = b.id;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, b.code, 'retail',
          case when v_to then 'Corporate → Retail' else 'Retail → Corporate' end, p_admin);
  select n.need into v_need from kit_retail_need(p_event_id) n
  where n.item = b.item and n.size is not distinct from b.size;
  return jsonb_build_object('ok', true, 'retail', v_to, 'message',
    b.code || ' is ' || case when v_to then 'Retail' else 'Corporate' end || ' now: reprint its label. Retail '
    || kit_inv_item_name(b.item) || coalesce(' ' || b.size, '') || ': '
    || kit_n(kit_retail_have(p_event_id, b.item, b.size)) || ' of ' || kit_n(coalesce(v_need, 0)) || ' needed');
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 5. Pick suggestions and Pack first (choices H, I)
-- ---------------------------------------------------------------------------
-- Where to take from: whole unopened Corporate boxes, newest put away first, while each fits what is left; the rest
-- from a box already open (one that covers it first), else the newest unopened box. BIB runs as 0047.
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
             'folder', runs.folder, 'location', l.name) order by runs.lo), '[]')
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
    left join kit_locations l on l.id = f.location_id;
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

create or replace function kit_corp_pack_first(p_order uuid, p_on boolean, p_admin text) returns jsonb as $$
declare
  o kit_orders;
  v_n int;
begin
  select * into o from kit_orders where id = p_order for update;
  if not found or o.kind <> 'corporate' then return kit_corp_no('Not a corporate order'); end if;
  if o.status = 'fulfilled' then return kit_corp_no(o.code || ' is handed over: nothing left to pack'); end if;
  if o.status = 'cancelled' then return kit_corp_no(o.code || ' is cancelled'); end if;

  if coalesce(p_on, false) then
    if o.pack_first_at is not null then
      return jsonb_build_object('ok', true, 'message', o.code || ' is already Pack first');
    end if;
    update kit_orders set pack_first_at = clock_timestamp() where id = o.id;   -- several marks in one go keep order
    insert into kit_log (event_id, box_code, action, detail, actor)
    values (o.event_id, o.code, 'pack-first', 'marked', p_admin);
    select count(*) into v_n from kit_orders
    where event_id = o.event_id and kind = 'corporate' and pack_first_at is not null
      and status not in ('fulfilled', 'cancelled');
    return jsonb_build_object('ok', true, 'message',
      o.code || ' packs first (' || v_n || case when v_n = 1 then ' order marked)' else ' orders marked)' end);
  end if;

  if o.pack_first_at is null then
    return jsonb_build_object('ok', true, 'message', o.code || ' isn''t marked');
  end if;
  update kit_orders set pack_first_at = null where id = o.id;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (o.event_id, o.code, 'pack-first', 'cleared', p_admin);
  return jsonb_build_object('ok', true, 'message', o.code || ' packs in turn again');
end;
$$ language plpgsql;

-- 0049's dispatch; corporate tasks of Pack first orders first, in the order marked (choice I).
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

  with expired as (
    update kit_tasks k
    set status = 'queued',
        declined_by = k.declined_by || k.picker_id,
        declined_at = now(),
        picker_id = null, offered_at = null, offer_expires_at = null
    from kit_orders o
    where o.id = k.order_id and o.event_id = p_event_id
      and k.status = 'offered' and k.offer_expires_at < now()
    returning k.declined_by as declined
  )
  update kit_pickers p
  set current_task_id = null, free_since = now(), active = false
  from expired e
  where p.id = e.declined[array_upper(e.declined, 1)];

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
      and (case when t.kind = 'superhero' then 'bib' else t.kind end) = any (p.specialties)
      and (not (p.id = any (t.declined_by)) or t.declined_at is null
           or t.declined_at <= now() - interval '60 seconds')
    order by (p.id = any (t.declined_by)), p.free_since
    limit 1
    for update skip locked;

    if v_picker is not null then
      update kit_tasks
      set status = 'offered', picker_id = v_picker, offered_at = now(),
          offer_expires_at = now() + interval '60 seconds'
      where id = t.id;
      update kit_pickers set current_task_id = t.id where id = v_picker;
      v_offers := v_offers + 1;
    end if;
  end loop;

  -- Expo: as 0038.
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
      and (t.kind = any (p.specialties) or t.queued_at < now() - interval '90 seconds')
      and (not (p.id = any (t.declined_by)) or t.declined_at is null
           or t.declined_at <= now() - interval '60 seconds')
    order by (p.id = any (t.declined_by)), (t.kind = any (p.specialties)) desc, p.free_since
    limit 1
    for update skip locked;

    if v_picker is not null then
      update kit_tasks
      set status = 'offered', picker_id = v_picker, offered_at = now(),
          offer_expires_at = now() + interval '60 seconds'
      where id = t.id;
      update kit_pickers set current_task_id = t.id where id = v_picker;
      v_offers := v_offers + 1;
    end if;
  end loop;

  return v_offers;
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 6. Kit builds (choice J)
-- ---------------------------------------------------------------------------
-- "Bag" / "Bags"; "Bib clip set" / "Bib clip sets".
create or replace function kit_kit_noun(p_item text, p_n bigint) returns text as $$
  select kit_inv_item_name(p_item) || case when p_n = 1 then '' else 's' end
$$ language sql stable;

-- What a build holds of each item.
create or replace function kit_kit_build_counts(p_build uuid) returns jsonb as $$
  select jsonb_build_object(
    'bag', coalesce(sum(qty) filter (where item = 'bag'), 0),
    'bottle', coalesce(sum(qty) filter (where item = 'bottle'), 0),
    'napkin', coalesce(sum(qty) filter (where item = 'napkin'), 0),
    'clip', coalesce(sum(qty) filter (where item = 'clip'), 0))
  from kit_kit_build_lines where build_id = p_build
$$ language sql stable;

-- The build's common refusals. Null = fine.
create or replace function kit_kit_build_check(p_build uuid, p_actor text, p_is_admin boolean default false)
returns text as $$
declare
  b kit_kit_builds;
begin
  select * into b from kit_kit_builds where id = p_build;
  if not found or (b.created_by <> lower(trim(coalesce(p_actor, ''))) and not coalesce(p_is_admin, false)) then
    return 'This isn''t your kit build';
  end if;
  if b.status = 'done' then return b.code || ' is finished'; end if;
  if b.status = 'cancelled' then return b.code || ' is cancelled'; end if;
  return null;
end;
$$ language plpgsql stable;

create or replace function kit_kit_build_start(p_event_id uuid, p_qty int, p_actor text) returns jsonb as $$
declare
  v_actor text := lower(trim(coalesce(p_actor, '')));
  b kit_kit_builds;
  v_n bigint;
begin
  if p_qty is null or p_qty not between 1 and 5000 then
    return kit_corp_no('Type how many kits: 1 to 5000');
  end if;
  select * into b from kit_kit_builds where event_id = p_event_id and created_by = v_actor and status = 'open';
  if found then
    return kit_corp_no('You have ' || b.code || ' open (' || kit_n(b.qty) || case when b.qty = 1 then ' kit' else ' kits' end
      || '): finish or cancel it');
  end if;
  v_n := nextval('kit_kit_build_seq');
  insert into kit_kit_builds (event_id, code, qty, created_by)
  values (p_event_id, 'MK-' || lpad(v_n::text, greatest(4, length(v_n::text)), '0'), p_qty, v_actor)
  returning * into b;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, b.code, 'kit-build', 'start ' || p_qty, v_actor);
  return jsonb_build_object('ok', true, 'build', jsonb_build_object('id', b.id, 'code', b.code, 'qty', b.qty),
    'message', b.code || ': ' || kit_n(p_qty) || case when p_qty = 1 then ' kit' else ' kits' end
               || '. Scan a Retail box of bags, bottles, napkins or bib clip sets');
end;
$$ language plpgsql;

create or replace function kit_kit_build_source(p_build uuid, p_box text, p_actor text) returns jsonb as $$
declare
  v_msg text;
  b kit_kit_builds;
  sb kit_stock_boxes;
  v_code text := upper(trim(coalesce(p_box, '')));
  v_taken int;
begin
  v_msg := kit_kit_build_check(p_build, p_actor);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into b from kit_kit_builds where id = p_build for update;
  select * into sb from kit_stock_boxes where event_id = b.event_id and code = v_code;
  if not found then return kit_corp_no('Unknown stock box ' || v_code); end if;
  if sb.item not in ('bag', 'bottle', 'napkin', 'clip') then
    return kit_corp_no(sb.code || ' holds ' || kit_inv_item_name(sb.item) || coalesce(' ' || sb.size, '')
      || ': kits take bags, bottles, napkins and bib clip sets');
  end if;
  if not sb.for_expo then
    return kit_corp_no(sb.code || ' is Corporate stock: kits are made from Retail boxes only');
  end if;
  if sb.location_id is null then return kit_corp_no(sb.code || ' isn''t put away yet: put it away first'); end if;
  if sb.status <> 'stock' or sb.qty_left = 0 then return kit_corp_no(sb.code || ' is empty'); end if;
  v_taken := (kit_kit_build_counts(b.id)->>sb.item)::int;
  if v_taken >= b.qty then
    return kit_corp_no(case when b.qty = 1 then 'The ' || kit_inv_item_name(sb.item) || ' is in'
                            else 'All ' || kit_n(b.qty) || ' ' || kit_kit_noun(sb.item, b.qty) || ' are in' end);
  end if;
  update kit_kit_builds set source_id = sb.id where id = b.id;
  return jsonb_build_object('ok', true, 'item', sb.item, 'qtyLeft', sb.qty_left, 'needed', b.qty - v_taken,
    'message', 'Taking from ' || sb.code || ' (' || kit_n(sb.qty_left) || ' left)');
end;
$$ language plpgsql;

create or replace function kit_kit_build_add(p_build uuid, p_qty int, p_grams numeric, p_actor text) returns jsonb as $$
declare
  v_msg text;
  b kit_kit_builds;
  sb kit_stock_boxes;
  v_inv kit_inv_items;
  v_left int;
  v_est numeric;
  v_counts jsonb;
begin
  v_msg := kit_kit_build_check(p_build, p_actor);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into b from kit_kit_builds where id = p_build for update;
  select * into sb from kit_stock_boxes where id = b.source_id for update;
  if not found then return kit_corp_no('Scan the Retail box you take from'); end if;
  if p_qty is null or p_qty < 1 then return kit_corp_no('Type how many'); end if;
  if p_qty > sb.qty_left then return kit_corp_no(sb.code || ' has only ' || kit_n(sb.qty_left) || ' left'); end if;
  v_left := b.qty - (kit_kit_build_counts(b.id)->>sb.item)::int;
  if p_qty > v_left then
    return kit_corp_no('Only ' || kit_n(v_left) || ' more ' || kit_kit_noun(sb.item, v_left)
      || case when v_left = 1 then ' is needed' else ' are needed' end);
  end if;
  if p_grams is not null then
    select * into v_inv from kit_inv_items where event_id = b.event_id and item = sb.item;
    if not found or not v_inv.weigh or v_inv.unit_g is null then
      return kit_corp_no(kit_inv_item_name(sb.item) || ' isn''t set up for weighing');
    end if;
    if p_grams <= 0 then return kit_corp_no('Type the weight in grams'); end if;
    v_est := p_grams / v_inv.unit_g;
    if abs(v_est - p_qty) > p_qty * v_inv.tolerance_pct / 100 then
      return kit_corp_no('The weight says about ' || kit_n(round(v_est)::bigint) || ', you typed ' || kit_n(p_qty)
        || ': count again or weigh again');
    end if;
  end if;

  insert into kit_kit_build_lines (build_id, stock_box_id, item, qty, how, grams, added_by)
  values (b.id, sb.id, sb.item, p_qty, case when p_grams is null then 'typed' else 'weighed' end, p_grams,
          lower(trim(p_actor)));
  update kit_stock_boxes set qty_left = qty_left - p_qty,
    status = case when qty_left - p_qty = 0 then 'empty' else status end
  where id = sb.id;
  if sb.qty_left - p_qty = 0 then update kit_kit_builds set source_id = null where id = b.id; end if;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (b.event_id, b.code, 'kit-build', '+' || kit_corp_what(sb.item, null, p_qty) || ' from ' || sb.code
          || coalesce(' · ' || p_grams || ' g', ''), lower(trim(p_actor)));
  v_counts := kit_kit_build_counts(b.id);
  return jsonb_build_object('ok', true, 'counts', v_counts, 'message',
    '+' || kit_corp_what(sb.item, null, p_qty) || ': ' || kit_n((v_counts->>sb.item)::int) || ' of ' || kit_n(b.qty));
end;
$$ language plpgsql;

create or replace function kit_kit_build_undo(p_build uuid, p_actor text) returns jsonb as $$
declare
  v_msg text;
  b kit_kit_builds;
  l kit_kit_build_lines;
  v_code text;
begin
  v_msg := kit_kit_build_check(p_build, p_actor);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into b from kit_kit_builds where id = p_build for update;
  select * into l from kit_kit_build_lines where build_id = b.id order by added_at desc, id desc limit 1;
  if not found then return kit_corp_no('Nothing to undo'); end if;
  delete from kit_kit_build_lines where id = l.id;
  update kit_stock_boxes set qty_left = qty_left + l.qty, status = 'stock' where id = l.stock_box_id
  returning code into v_code;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (b.event_id, b.code, 'kit-build', 'undo ' || kit_corp_what(l.item, null, l.qty) || ' to ' || v_code,
          lower(trim(p_actor)));
  return jsonb_build_object('ok', true, 'counts', kit_kit_build_counts(b.id), 'message',
    'Undone: ' || kit_corp_what(l.item, null, l.qty) || ' back in ' || v_code);
end;
$$ language plpgsql;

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
    v_n := nextval('kit_stock_box_seq');
    v_code := 'SB-' || lpad(v_n::text, greatest(6, length(v_n::text)), '0');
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

create or replace function kit_kit_build_cancel(p_build uuid, p_actor text, p_is_admin boolean) returns jsonb as $$
declare
  v_msg text;
  b kit_kit_builds;
  l record;
begin
  v_msg := kit_kit_build_check(p_build, p_actor, p_is_admin);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into b from kit_kit_builds where id = p_build for update;
  for l in select stock_box_id, sum(qty)::int qty from kit_kit_build_lines where build_id = b.id group by stock_box_id loop
    update kit_stock_boxes set qty_left = qty_left + l.qty, status = 'stock' where id = l.stock_box_id;
  end loop;
  delete from kit_kit_build_lines where build_id = b.id;
  update kit_kit_builds set status = 'cancelled', source_id = null where id = b.id;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (b.event_id, b.code, 'kit-build', 'cancelled', lower(trim(p_actor)));
  return jsonb_build_object('ok', true, 'message', b.code || ' cancelled: everything is back in its boxes');
end;
$$ language plpgsql;

create or replace function kit_kit_build_state(p_event_id uuid, p_actor text) returns jsonb as $$
  select jsonb_build_object(
    'id', b.id, 'code', b.code, 'qty', b.qty, 'counts', kit_kit_build_counts(b.id),
    'source', (select jsonb_build_object('code', sb.code, 'item', sb.item, 'qtyLeft', sb.qty_left)
               from kit_stock_boxes sb where sb.id = b.source_id),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('stock', x.code, 'item', x.item, 'qty', x.qty)
                                        order by x.added_at desc)
                       from (select sb.code, l.item, l.qty, l.added_at from kit_kit_build_lines l
                             join kit_stock_boxes sb on sb.id = l.stock_box_id
                             where l.build_id = b.id order by l.added_at desc limit 10) x), '[]'::jsonb))
  from kit_kit_builds b
  where b.event_id = p_event_id and b.created_by = lower(trim(coalesce(p_actor, ''))) and b.status = 'open'
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 7. Rights
-- ---------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_retail_need(uuid)',
    'kit_retail_have(uuid, text, text)',
    'kit_retail_board(uuid)',
    'kit_retail_spare_save(uuid, int, text)',
    'kit_item_key(text)',
    'kit_retail_split(int, int)',
    'kit_inbound_list(uuid, jsonb, boolean, text)',
    'kit_stock_box_retail(uuid, text, boolean, text)',
    'kit_corp_sources(uuid)',
    'kit_corp_pack_first(uuid, boolean, text)',
    'kit_dispatch(uuid)',
    'kit_kit_noun(text, bigint)',
    'kit_kit_build_counts(uuid)',
    'kit_kit_build_check(uuid, text, boolean)',
    'kit_kit_build_start(uuid, int, text)',
    'kit_kit_build_source(uuid, text, text)',
    'kit_kit_build_add(uuid, int, numeric, text)',
    'kit_kit_build_undo(uuid, text)',
    'kit_kit_build_finish(uuid, int, text)',
    'kit_kit_build_cancel(uuid, text, boolean)',
    'kit_kit_build_state(uuid, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
