-- Corporate packing, Part 2 of 4 (docs/inventory-and-corporate-orders-design.md; plan: ...-plan-part2.md).
--
-- A company gets one order. The order makes one task for each item. A picker packs each item into labelled order
-- boxes from the stock boxes (or BIB folders), with every label checked by a scan, and drops the boxes into the
-- company's zone. The old group boxes (0025, 0040, 0043-0044) are retired and their test data deleted.
--
--   clean-up        group boxes, their items, handovers and handover codes (test data only), counts as a notice.
--                   Runs only while no order box exists, so a re-run never touches real data.
--   kit_orders      kind (expo / corporate) and kit_group; one corporate order per company; station CORP.
--   kit_tasks       kinds bag, bottle, napkin, clip (a corporate task's kind is its item).
--   picker items    pack becomes bag, bottle, napkin, clip.
--   kit_boxes       kind order_box; status closed; order, task, zone, label check, source, packed and dropped by.
--   kit_zones       assigned_at.
--   kit_stock_boxes for_expo (T-shirts set aside for the expo: corporate packing refuses them).
--   4 tables        kit_order_needs, kit_order_runners, kit_box_lines, kit_manifests.
--   lock trigger    a runner in a corporate order keeps BIB, category, size, kit ticks and channel; no delete.
--   functions       order preview and create, dispatch, packing, manifests, zones and drop, For expo, print.
--
-- Choices (plan): A one corporate order per company, station CORP, no pigeonhole. C locks by trigger, errors start
-- "KIT LOCK: ". D an accepted corporate task can't be declined; release keeps its boxes. F box statuses open,
-- closed, ready (packed), staged (dropped). K a zone is free when no box waits in it and no packing order holds it.
-- M For expo. N expo readiness and cancel leave corporate orders alone.
--
-- Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. Old corporate test data (spec 13). Receivers, kit_log and check-ins stay.
-- ---------------------------------------------------------------------------
do $$
declare
  v_boxes int; v_items int; v_hand int; v_codes int; v_checked int;
begin
  if to_regclass('kit_boxes') is null then return; end if;
  if exists (select 1 from pg_attribute where attrelid = 'kit_boxes'::regclass and attname = 'order_id' and not attisdropped)
     and exists (select 1 from kit_boxes where kind = 'order_box') then
    raise notice '0047: order boxes exist, the clean-up is skipped';
    return;
  end if;
  select count(*) into v_boxes from kit_boxes where kind = 'group_box';
  select count(*) into v_items from kit_items i join kit_boxes b on b.id = i.box_id where b.kind = 'group_box';
  select count(*) into v_hand from kit_handovers;
  select count(*) into v_codes from kit_handover_codes;
  select count(*) into v_checked from registrations where kit_channel = 'corporate' and checked_in;

  update kit_handover_codes set handover_id = null where handover_id is not null;   -- codes and handovers point at each other
  delete from kit_handovers;
  delete from kit_handover_codes;
  delete from kit_items where box_id in (select id from kit_boxes where kind = 'group_box');
  delete from kit_boxes where kind = 'group_box';

  raise notice '0047: deleted % group box%, % item%, % handover%, % code%; % corporate runner% checked in: check them by hand',
    v_boxes, case when v_boxes = 1 then '' else 'es' end, v_items, case when v_items = 1 then '' else 's' end,
    v_hand, case when v_hand = 1 then '' else 's' end, v_codes, case when v_codes = 1 then '' else 's' end,
    v_checked, case when v_checked = 1 then ' is' else 's are' end;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Tables and columns
-- ---------------------------------------------------------------------------
alter table kit_orders add column if not exists kind text not null default 'expo';
alter table kit_orders drop constraint if exists kit_orders_kind_check;
alter table kit_orders add constraint kit_orders_kind_check check (kind in ('expo', 'corporate'));
alter table kit_orders add column if not exists kit_group text;
alter table kit_orders drop constraint if exists kit_orders_corporate_check;
alter table kit_orders add constraint kit_orders_corporate_check check ((kind = 'corporate') = (kit_group is not null));
create unique index if not exists kit_orders_corporate_idx on kit_orders (event_id, kit_group) where kind = 'corporate';

alter table kit_tasks drop constraint if exists kit_tasks_kind_check;
alter table kit_tasks add constraint kit_tasks_kind_check
  check (kind in ('bib', 'tshirt', 'pack', 'special', 'bag', 'bottle', 'napkin', 'clip'));

-- Picker items: the old check first (it allows only bib, tshirt, pack), then the data, then the new check.
alter table admin_allowlist drop constraint if exists admin_allowlist_picker_items_check;
update admin_allowlist
set picker_items = array(select distinct x from unnest(array_remove(picker_items, 'pack')
                         || array['bag', 'bottle', 'napkin', 'clip']) x order by x)
where 'pack' = any (picker_items);
update kit_pickers
set specialties = array(select distinct x from unnest(array_remove(specialties, 'pack')
                        || array['bag', 'bottle', 'napkin', 'clip']) x order by x)
where 'pack' = any (specialties);
alter table admin_allowlist add constraint admin_allowlist_picker_items_check
  check (picker_items <@ array['bib', 'tshirt', 'bag', 'bottle', 'napkin', 'clip']::text[]
         and (role = 'picker' or cardinality(picker_items) = 0));
alter table kit_pickers alter column specialties set default array['bib', 'tshirt'];

alter table kit_boxes drop constraint if exists kit_boxes_kind_check;
alter table kit_boxes add constraint kit_boxes_kind_check check (kind in ('expo_bag', 'group_box', 'order_box'));
alter table kit_boxes drop constraint if exists kit_boxes_status_check;
alter table kit_boxes add constraint kit_boxes_status_check
  check (status in ('open', 'closed', 'ready', 'staged', 'handed_over', 'collected'));
alter table kit_boxes add column if not exists order_id uuid references kit_orders (id);
alter table kit_boxes add column if not exists task_id uuid references kit_tasks (id);
alter table kit_boxes add column if not exists zone_id uuid references kit_zones (id);
alter table kit_boxes add column if not exists label_checked_at timestamptz;
alter table kit_boxes add column if not exists source_id uuid references kit_stock_boxes (id);
alter table kit_boxes add column if not exists packed_by text;
alter table kit_boxes add column if not exists packed_at timestamptz;
alter table kit_boxes add column if not exists staged_by text;
create index if not exists kit_boxes_order_idx on kit_boxes (order_id) where order_id is not null;
create index if not exists kit_boxes_task_idx on kit_boxes (task_id) where task_id is not null;

alter table kit_zones add column if not exists assigned_at timestamptz;

alter table kit_stock_boxes add column if not exists for_expo boolean not null default false;
alter table kit_stock_boxes drop constraint if exists kit_stock_boxes_for_expo_check;
alter table kit_stock_boxes add constraint kit_stock_boxes_for_expo_check check (not for_expo or item = 'tshirt');

create table if not exists kit_order_needs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references kit_orders (id) on delete cascade,
  item text not null check (item in ('bib', 'tshirt', 'bag', 'bottle', 'napkin', 'clip')),
  size text check (size in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL')),
  qty int not null check (qty > 0),
  source text not null default 'order' check (source in ('order', 'topup')),
  created_by text,
  created_at timestamptz not null default now(),
  check ((item = 'tshirt') = (size is not null))
);
create unique index if not exists kit_order_needs_idx on kit_order_needs (order_id, item, coalesce(size, ''))
  where source = 'order';

-- (0038 has a function kit_order_runners(uuid) for expo orders; tables and functions don't clash.)
create table if not exists kit_order_runners (
  order_id uuid not null references kit_orders (id) on delete cascade,
  registration_id uuid not null references registrations (id),
  primary key (order_id, registration_id),
  unique (registration_id)
);

create table if not exists kit_box_lines (
  id bigint generated always as identity primary key,
  box_id uuid not null references kit_boxes (id) on delete cascade,
  stock_box_id uuid references kit_stock_boxes (id),
  item text not null check (item in ('bib', 'tshirt', 'bag', 'bottle', 'napkin', 'clip')),
  size text,
  qty int not null check (qty > 0),
  how text not null check (how in ('whole', 'scan', 'typed', 'weighed', 'bib')),
  grams numeric(12, 2),
  bib_from int,
  bib_to int,
  folder text,
  added_by text,
  added_at timestamptz not null default now(),
  check ((item = 'bib') = (how = 'bib')),
  check (how <> 'bib' or (bib_from is not null and bib_to >= bib_from and folder is not null)),
  check (how <> 'weighed' or grams > 0)
);
create index if not exists kit_box_lines_box_idx on kit_box_lines (box_id);

create table if not exists kit_manifests (
  id uuid primary key default gen_random_uuid(),
  box_id uuid not null references kit_boxes (id) on delete cascade,
  no int not null,
  code text not null unique,                            -- MF-000123-1
  current boolean not null default true,
  created_by text,
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  unique (box_id, no)
);
create unique index if not exists kit_manifests_current_idx on kit_manifests (box_id) where current;

alter table kit_order_needs enable row level security;
alter table kit_order_runners enable row level security;
alter table kit_box_lines enable row level security;
alter table kit_manifests enable row level security;

-- ---------------------------------------------------------------------------
-- 3. The lock (choice C). Named to fire after the other before-triggers, so it sees the final values.
-- ---------------------------------------------------------------------------
create or replace function kit_corp_lock() returns trigger as $$
declare
  v_code text;
  v_group text;
  v_what text;
begin
  select o.code, o.kit_group into v_code, v_group
  from kit_order_runners r join kit_orders o on o.id = r.order_id
  where r.registration_id = old.id;
  if v_code is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'KIT LOCK: % is in order % of %: they can''t be deleted', old.registration_code, v_code, v_group;
  end if;
  v_what := case
    when new.bib_number is distinct from old.bib_number
      or new.ticket_category_id is distinct from old.ticket_category_id then 'BIB and category'
    when new.tshirt_size is distinct from old.tshirt_size then 'T-shirt size'
    when (new.kit_bib, new.kit_tshirt, new.kit_bag) is distinct from (old.kit_bib, old.kit_tshirt, old.kit_bag)
      then 'kit items'
    when (new.kit_channel, new.kit_group) is distinct from (old.kit_channel, old.kit_group) then 'channel'
  end;
  if v_what is not null then
    raise exception 'KIT LOCK: % is in order % of %: % can''t change', old.registration_code, v_code, v_group, v_what;
  end if;
  return new;
end;
$$ language plpgsql;

drop trigger if exists registrations_zz_kit_corp_lock on registrations;
create trigger registrations_zz_kit_corp_lock
before update or delete on registrations
for each row execute function kit_corp_lock();

-- ---------------------------------------------------------------------------
-- 4. Helpers
-- ---------------------------------------------------------------------------
create or replace function kit_corp_no(p_message text) returns jsonb as $$
  select jsonb_build_object('ok', false, 'message', p_message)
$$ language sql immutable;

create or replace function kit_n(p_n bigint) returns text as $$
  select to_char(p_n, 'FM999,999,990')
$$ language sql immutable;

create or replace function kit_corp_what(p_item text, p_size text, p_qty bigint) returns text as $$
  select kit_n(p_qty) || ' × ' || kit_inv_item_name(p_item) || coalesce(' ' || p_size, '')
$$ language sql stable;

create or replace function kit_size_rank(p_size text) returns int as $$
  select coalesce(array_position(array['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'], p_size), 99)
$$ language sql immutable;

-- Due and packed for an item of an order; size null = every size (choice L: open boxes count as packed).
create or replace function kit_corp_due(p_order uuid, p_item text, p_size text) returns int as $$
  select coalesce(sum(qty), 0)::int from kit_order_needs
  where order_id = p_order and item = p_item and (p_size is null or size = p_size)
$$ language sql stable;

create or replace function kit_corp_packed(p_order uuid, p_item text, p_size text) returns int as $$
  select coalesce(sum(l.qty), 0)::int
  from kit_box_lines l join kit_boxes b on b.id = l.box_id
  where b.order_id = p_order and l.item = p_item and (p_size is null or l.size = p_size)
$$ language sql stable;

-- The order's BIBs: runners who get a BIB with a number (kit_default_items' rule), as numbers.
create or replace function kit_corp_bibs(p_order uuid) returns table (registration_id uuid, bib int) as $$
  select r.id, r.bib_number::int
  from kit_order_runners x join registrations r on r.id = x.registration_id
  where x.order_id = p_order and r.kit_bib and r.bib_number ~ '^\d{1,9}$'
$$ language sql stable;

-- The company's runners an order would hold (choice B: paid, corporate, this company; checked-in ones left out).
create or replace function kit_corp_order_regs(p_event_id uuid, p_group text)
returns table (id uuid, checked_in boolean, bib_number text, tshirt_size text, items jsonb) as $$
  select r.id, r.checked_in, r.bib_number, r.tshirt_size, kit_default_items(r.id)
  from registrations r
  where r.event_id = p_event_id and r.payment_status = 'paid' and r.kit_channel = 'corporate'
    and r.kit_group = p_group
$$ language sql stable;

-- Every packing function starts here: the task is locked for the whole call. Null = fine.
create or replace function kit_corp_check(p_task uuid, p_email text) returns text as $$
declare
  v_task kit_tasks;
  v_kind text;
  v_email text;
begin
  select * into v_task from kit_tasks where id = p_task for update;
  if not found then return 'Task not found'; end if;
  select kind into v_kind from kit_orders where id = v_task.order_id;
  if v_kind is distinct from 'corporate' then return 'This isn''t a corporate task'; end if;
  select email into v_email from kit_pickers where id = v_task.picker_id;
  if v_task.status <> 'accepted' or v_email is distinct from lower(trim(coalesce(p_email, ''))) then
    return 'Accept the task first';
  end if;
  return null;
end;
$$ language plpgsql;

-- The stock box checks shared by whole and source. Null = fine.
create or replace function kit_corp_stock_check(p_order uuid, p_item text, p_code text) returns text as $$
declare
  v_event uuid;
  v_code text := upper(trim(coalesce(p_code, '')));
  b kit_stock_boxes;
  v_left int;
begin
  select event_id into v_event from kit_orders where id = p_order;
  select * into b from kit_stock_boxes where event_id = v_event and code = v_code;
  if not found then return 'Unknown stock box ' || v_code; end if;
  if b.item <> p_item then
    return b.code || ' holds ' || kit_inv_item_name(b.item) || ': this task is ' || kit_inv_item_name(p_item);
  end if;
  v_left := kit_corp_due(p_order, p_item, b.size) - kit_corp_packed(p_order, p_item, b.size);
  if v_left <= 0 then
    return case when b.size is not null then 'No more size ' || b.size || ' is due'
                else 'No more ' || kit_inv_item_name(p_item) || ' is due' end;
  end if;
  if b.for_expo then return b.code || ' is set aside for the expo'; end if;
  if b.location_id is null then return b.code || ' isn''t put away yet: put it away first'; end if;
  if b.status = 'whole' then return b.code || ' already went out whole'; end if;
  if b.status = 'empty' or b.qty_left = 0 then return b.code || ' is empty'; end if;
  return null;
end;
$$ language plpgsql stable;

-- The box a fill goes into: open, label checked. Null = fine (the box is read again by the caller).
create or replace function kit_corp_fill_check(p_task uuid) returns text as $$
declare
  v_box kit_boxes;
begin
  select * into v_box from kit_boxes where task_id = p_task and status in ('open', 'closed')
  order by box_no desc limit 1 for update;
  if not found then return 'Make a new box first'; end if;
  if v_box.status = 'closed' then return 'Box ' || v_box.box_no || ' is closed: reopen it to add more'; end if;
  if v_box.label_checked_at is null then return 'Scan the box label first'; end if;
  return null;
end;
$$ language plpgsql;

-- A zone is free when no box waits in it and no packing order holds it (choice K).
create or replace function kit_corp_zone_free(p_zone uuid) returns boolean as $$
  select not exists (select 1 from kit_boxes b where b.zone_id = z.id and b.status = 'staged')
     and (z.order_id is null or not exists (select 1 from kit_orders o where o.id = z.order_id and o.status = 'picking'))
  from kit_zones z where z.id = p_zone
$$ language sql stable;

create or replace function kit_corp_zone_num(p_code text) returns int as $$
  select coalesce(substring(p_code from '^Z-(\d+)$')::int, 2147483647)
$$ language sql immutable;

-- ---------------------------------------------------------------------------
-- 5. Order
-- ---------------------------------------------------------------------------
create or replace function kit_corp_order_preview(p_event_id uuid, p_group text) returns jsonb as $$
declare
  v_group text := trim(coalesce(p_group, ''));
  v_code text;
  v_runners int;
  v_left_out int;
  v_no_bib int;
  v_no_size int;
  v_bibs int;
  v_pack int;
  v_tshirts jsonb;
  v_runs jsonb;
  v_tasks int;
begin
  select count(*) filter (where not g.checked_in), count(*) filter (where g.checked_in)
  into v_runners, v_left_out
  from kit_corp_order_regs(p_event_id, v_group) g;
  if v_runners + v_left_out = 0 then
    return kit_corp_no(v_group || ' has no corporate runners');
  end if;
  select code into v_code from kit_orders where event_id = p_event_id and kind = 'corporate' and kit_group = v_group;
  if v_code is not null then
    return kit_corp_no(v_group || ' already has order ' || v_code);
  end if;

  select
    count(*) filter (where r.kit_bib and g.bib_number is null),
    count(*) filter (where r.kit_tshirt and nullif(trim(coalesce(g.tshirt_size, '')), '') is null),
    count(*) filter (where (g.items->>'bib')::int = 1 and g.bib_number ~ '^\d{1,9}$'),
    count(*) filter (where coalesce((g.items->>'bags')::int, 0) > 0)
  into v_no_bib, v_no_size, v_bibs, v_pack
  from kit_corp_order_regs(p_event_id, v_group) g join registrations r on r.id = g.id
  where not g.checked_in;

  select coalesce(jsonb_object_agg(s, n order by kit_size_rank(s)), '{}') into v_tshirts
  from (select upper(k) s, sum(v::text::int) n
        from kit_corp_order_regs(p_event_id, v_group) g, jsonb_each(g.items->'tshirt') t(k, v)
        where not g.checked_in group by upper(k)) x;

  select coalesce(jsonb_agg(jsonb_build_object('from', lo, 'to', hi, 'count', n) order by lo), '[]') into v_runs
  from (select min(b) lo, max(b) hi, count(*) n
        from (select b, b - row_number() over (order by b) grp
              from (select g.bib_number::int b from kit_corp_order_regs(p_event_id, v_group) g
                    where not g.checked_in and (g.items->>'bib')::int = 1 and g.bib_number ~ '^\d{1,9}$') s) t
        group by grp) runs;

  v_tasks := (case when v_bibs > 0 then 1 else 0 end)
           + (case when v_tshirts <> '{}' then 1 else 0 end)
           + (case when v_pack > 0 then 4 else 0 end);

  return jsonb_build_object('ok', true, 'company', v_group, 'runners', v_runners, 'leftOut', v_left_out,
    'noBib', v_no_bib, 'noSize', v_no_size, 'bibs', v_bibs, 'bibRuns', v_runs, 'tshirts', v_tshirts,
    'pack', v_pack, 'tasks', v_tasks,
    'canCreate', v_no_bib = 0 and v_no_size = 0 and v_tasks > 0);
end;
$$ language plpgsql stable;

create or replace function kit_corp_order_create(p_event_id uuid, p_group text, p_admin text) returns jsonb as $$
declare
  v_group text := trim(coalesce(p_group, ''));
  v_p jsonb;
  v_order uuid;
  v_code text;
  v_n int;
  v_tasks int;
begin
  perform pg_advisory_xact_lock(hashtext('kit_corp_order:' || p_event_id::text || ':' || v_group));
  v_p := kit_corp_order_preview(p_event_id, v_group);
  if not (v_p->>'ok')::boolean then return v_p; end if;
  v_n := (v_p->>'noBib')::int;
  if v_n > 0 then
    return kit_corp_no(v_n || case when v_n = 1 then ' runner of ' || v_group || ' has'
                                   else ' runners of ' || v_group || ' have' end || ' no BIB number yet: fix them first');
  end if;
  v_n := (v_p->>'noSize')::int;
  if v_n > 0 then
    return kit_corp_no(v_n || case when v_n = 1 then ' runner of ' || v_group || ' has'
                                   else ' runners of ' || v_group || ' have' end || ' no T-shirt size yet: fix them first');
  end if;
  v_tasks := (v_p->>'tasks')::int;
  if v_tasks = 0 then return kit_corp_no('Nothing to pack for ' || v_group); end if;

  v_code := 'O-' || lpad(nextval('kit_order_seq')::text, 4, '0');
  insert into kit_orders (event_id, code, station, status, kind, kit_group, created_by)
  values (p_event_id, v_code, 'CORP', 'picking', 'corporate', v_group, p_admin)
  returning id into v_order;

  insert into kit_order_runners (order_id, registration_id)
  select v_order, g.id from kit_corp_order_regs(p_event_id, v_group) g where not g.checked_in;

  if (v_p->>'bibs')::int > 0 then
    insert into kit_order_needs (order_id, item, qty, created_by) values (v_order, 'bib', (v_p->>'bibs')::int, p_admin);
  end if;
  insert into kit_order_needs (order_id, item, size, qty, created_by)
  select v_order, 'tshirt', key, value::text::int, p_admin from jsonb_each(v_p->'tshirts');
  if (v_p->>'pack')::int > 0 then
    insert into kit_order_needs (order_id, item, qty, created_by)
    select v_order, i, (v_p->>'pack')::int, p_admin from unnest(array['bag', 'bottle', 'napkin', 'clip']) i;
  end if;

  insert into kit_tasks (order_id, kind)
  select v_order, item from (select distinct item from kit_order_needs where order_id = v_order) n
  order by array_position(array['tshirt', 'bib', 'bottle', 'bag', 'napkin', 'clip'], item);

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'corp-order', v_code || ' for ' || v_group || ': ' || (v_p->>'runners') || ' runners', p_admin);
  perform kit_dispatch(p_event_id);

  return jsonb_build_object('ok', true, 'orderId', v_order, 'code', v_code, 'message',
    v_code || ' created for ' || v_group || ': ' || v_tasks || case when v_tasks = 1 then ' task' else ' tasks' end);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 6. Dispatch, decline, release, readiness, cancel (replaced)
-- ---------------------------------------------------------------------------
-- 0038's dispatch, plus: corporate tasks first, only to pickers with that item, no 90-second overflow.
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

  -- Corporate: only a picker who has the item.
  for t in
    select k.id, k.kind, k.queued_at, k.declined_by, k.declined_at
    from kit_tasks k join kit_orders o on o.id = k.order_id
    where o.event_id = p_event_id and k.status = 'queued' and o.status = 'picking' and o.kind = 'corporate'
    order by k.queued_at, k.id
    for update of k skip locked
  loop
    select p.id into v_picker
    from kit_pickers p
    where p.event_id = p_event_id and p.active and p.current_task_id is null
      and t.kind = any (p.specialties)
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

-- 0032's decline, plus: an accepted corporate task stays with its picker (choice D).
create or replace function kit_decline_task(p_task uuid, p_email text)
returns jsonb as $$
declare
  v_task kit_tasks;
  v_picker kit_pickers;
  v_event uuid;
begin
  select * into v_task from kit_tasks where id = p_task for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Task not found'); end if;
  select * into v_picker from kit_pickers where id = v_task.picker_id for update;
  if v_picker.email is distinct from lower(trim(p_email)) or v_task.status not in ('offered', 'accepted') then
    return jsonb_build_object('ok', false, 'message', 'This task is not yours');
  end if;
  if v_task.status = 'accepted'
     and exists (select 1 from kit_orders o where o.id = v_task.order_id and o.kind = 'corporate') then
    return jsonb_build_object('ok', false, 'message',
      'This task stays with you until it is done: ask a supervisor to release it');
  end if;

  update kit_order_lines set opened_at = null, picked_at = null where task_id = p_task and status = 'pending';
  update kit_tasks
  set status = 'queued', declined_by = declined_by || v_picker.id, picker_id = null,
      offered_at = null, offer_expires_at = null, accepted_at = null
  where id = p_task;
  update kit_pickers set current_task_id = null, free_since = now() where id = v_picker.id;

  select event_id into v_event from kit_orders where id = v_task.order_id;
  perform kit_dispatch(v_event);
  return jsonb_build_object('ok', true, 'message', 'Declined: sent to another picker');
end;
$$ language plpgsql;

-- 0030's release; a corporate task keeps its boxes (nothing here touches them) and logs its order.
create or replace function kit_release_task(p_task uuid, p_admin text)
returns jsonb as $$
declare
  v_task kit_tasks;
  v_order kit_orders;
begin
  select * into v_task from kit_tasks where id = p_task for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Task not found'); end if;
  if v_task.status not in ('offered', 'accepted') then
    return jsonb_build_object('ok', false, 'message', 'Task is ' || v_task.status || ': nothing to release');
  end if;
  select * into v_order from kit_orders where id = v_task.order_id;

  update kit_order_lines set opened_at = null, picked_at = null where task_id = p_task and status = 'pending';
  update kit_pickers set current_task_id = null, free_since = now(), active = false where id = v_task.picker_id;
  update kit_tasks
  set status = 'queued', declined_by = declined_by || coalesce(v_task.picker_id, '00000000-0000-0000-0000-000000000000'::uuid),
      picker_id = null, offered_at = null, offer_expires_at = null, accepted_at = null
  where id = p_task;

  insert into kit_log (event_id, action, detail, actor)
  values (v_order.event_id, 'task',
    'released ' || v_task.kind || ' task' || case when v_order.kind = 'corporate' then ' of ' || v_order.code else '' end,
    p_admin);
  perform kit_dispatch(v_order.event_id);
  return jsonb_build_object('ok', true, 'message', 'Released');
end;
$$ language plpgsql;

-- 0038's readiness check, for expo orders only (choice N).
create or replace function kit_order_check_ready(p_order uuid, p_actor text default null)
returns boolean as $$
declare
  v_order kit_orders;
  v_label text;
begin
  update kit_orders o set status = 'ready', ready_at = now()
  where o.id = p_order and o.status = 'picking' and o.kind = 'expo'
    and not exists (select 1 from kit_order_lines l where l.order_id = p_order and l.status = 'pending')
    and not exists (select 1 from kit_tasks k where k.order_id = p_order and k.kind = 'special'
                    and k.status in ('queued', 'accepted'))
  returning * into v_order;
  if not found then return false; end if;
  select label into v_label from kit_pigeonholes where id = v_order.pigeonhole_id;
  insert into kit_log (event_id, action, detail, actor)
  values (v_order.event_id, 'order_ready', v_order.code || ' at ' || coalesce(v_label, '?'), p_actor);
  return true;
end;
$$ language plpgsql;

-- 0030's cancel; a corporate order is never cancelled (decision 12).
create or replace function kit_cancel_order(p_order uuid, p_reason text, p_admin text)
returns jsonb as $$
declare
  v_order kit_orders;
begin
  if length(trim(coalesce(p_reason, ''))) < 3 then
    return jsonb_build_object('ok', false, 'message', 'A reason is required');
  end if;
  select * into v_order from kit_orders where id = p_order for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Order not found'); end if;
  if v_order.kind = 'corporate' then
    return jsonb_build_object('ok', false, 'message', 'Corporate orders can''t be cancelled');
  end if;
  if v_order.status not in ('picking', 'ready') then
    return jsonb_build_object('ok', false, 'message', 'Order is already ' || v_order.status);
  end if;

  update kit_pickers set current_task_id = null, free_since = now()
  where current_task_id in (select id from kit_tasks where order_id = p_order);
  update kit_tasks set status = 'cancelled', picker_id = null, offer_expires_at = null
  where order_id = p_order and status <> 'done';
  update kit_order_lines set status = 'cancelled' where order_id = p_order;
  update kit_orders set status = 'cancelled', note = trim(p_reason) where id = p_order;
  update kit_pigeonholes set status = 'free', order_id = null where id = v_order.pigeonhole_id;

  insert into kit_log (event_id, action, detail, actor)
  values (v_order.event_id, 'exception', 'cancel ' || v_order.code || ' (' || trim(p_reason) || ')', p_admin);
  perform kit_dispatch(v_order.event_id);
  return jsonb_build_object('ok', true, 'message', 'Cancelled ' || v_order.code);
end;
$$ language plpgsql;

-- 0033's picker items, with the new item list (choice E).
create or replace function kit_picker_items_changed(p_email text, p_items text[])
returns jsonb as $$
declare
  v_email text := lower(trim(p_email));
  v_items text[] := coalesce(p_items, '{}');
  v_picker kit_pickers;
  v_task kit_tasks;
  v_events uuid[] := '{}';
  v_paused int := 0;
  v_handed_back int := 0;
begin
  if not (v_items <@ array['bib', 'tshirt', 'bag', 'bottle', 'napkin', 'clip']::text[]) then
    return jsonb_build_object('ok', false, 'message', 'Unknown item');
  end if;

  for v_picker in
    select * from kit_pickers where email = v_email order by id for update
  loop
    if cardinality(v_items) > 0 then
      update kit_pickers set specialties = v_items where id = v_picker.id;
      continue;
    end if;

    if v_picker.current_task_id is not null then
      select * into v_task from kit_tasks where id = v_picker.current_task_id for update;
      if found and v_task.picker_id = v_picker.id and v_task.status = 'offered' then
        update kit_tasks
        set status = 'queued', declined_by = declined_by || v_picker.id, declined_at = now(),
            picker_id = null, offered_at = null, offer_expires_at = null
        where id = v_task.id;
        update kit_pickers set current_task_id = null, free_since = now() where id = v_picker.id;
        v_handed_back := v_handed_back + 1;
        v_events := v_events || v_picker.event_id;
      elsif not (found and v_task.picker_id = v_picker.id and v_task.status = 'accepted') then
        update kit_pickers set current_task_id = null where id = v_picker.id;
      end if;
    end if;
    update kit_pickers set active = false, specialties = '{}' where id = v_picker.id;
    if v_picker.active then v_paused := v_paused + 1; end if;
  end loop;

  perform kit_dispatch(s.e) from (select distinct unnest(v_events) as e) s;

  return jsonb_build_object('ok', true, 'paused', v_paused, 'handedBack', v_handed_back);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 7. Packing
-- ---------------------------------------------------------------------------
-- Where to take from (spec 5): whole boxes that fit, then the one box that covers the rest best; BIB runs by folder.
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
        order by sb.qty_left desc, sb.code
      loop
        if v_sum + b.qty_left <= v_left then
          v_whole := v_whole || jsonb_build_object('code', b.code, 'qtyLeft', b.qty_left, 'location', b.name);
          v_sum := v_sum + b.qty_left;
          v_taken := v_taken || b.id;
        end if;
        exit when v_sum = v_left;
      end loop;
      if v_sum < v_left then
        select jsonb_build_object('code', sb.code, 'qtyLeft', sb.qty_left, 'location', l.name) into v_part
        from kit_stock_boxes sb join kit_locations l on l.id = sb.location_id
        where sb.event_id = v_order.event_id and sb.item = v_task.kind and sb.size is not distinct from s.size
          and sb.status = 'stock' and not sb.for_expo and sb.qty_left > 0 and not (sb.id = any (v_taken))
        order by (sb.qty_left >= v_left - v_sum) desc,
                 case when sb.qty_left >= v_left - v_sum then sb.qty_left else -sb.qty_left end, sb.code
        limit 1;
      end if;
    end if;
    v_sizes := v_sizes || jsonb_build_object('size', s.size, 'due', s.due, 'left', greatest(v_left, 0),
      'whole', v_whole, 'part', v_part);
  end loop;
  return jsonb_build_object('sizes', v_sizes, 'bib', v_bib);
end;
$$ language plpgsql stable;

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
  v_code := 'KB-' || lpad(nextval('kit_box_code_seq')::text, 6, '0');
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

create or replace function kit_corp_box_label(p_task uuid, p_code text, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_box kit_boxes;
  v_code text := upper(trim(coalesce(p_code, '')));
begin
  v_msg := kit_corp_check(p_task, p_email);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_box from kit_boxes where task_id = p_task and status = 'open'
  order by box_no desc limit 1 for update;
  if not found then return kit_corp_no('Make a new box first'); end if;
  if v_code <> v_box.code then return kit_corp_no('Wrong label: this box is ' || v_box.code); end if;
  if v_box.label_checked_at is not null then
    return jsonb_build_object('ok', true, 'message', 'Label already checked');
  end if;
  update kit_boxes set label_checked_at = now() where id = v_box.id;
  insert into kit_log (event_id, box_code, action, actor) values (v_box.event_id, v_box.code, 'box-label', p_email);
  return jsonb_build_object('ok', true, 'message', 'Label checked: ' || v_box.code);
end;
$$ language plpgsql;

create or replace function kit_corp_take_whole(p_task uuid, p_stock text, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_task kit_tasks;
  v_box kit_boxes;
  sb kit_stock_boxes;
  v_left int;
begin
  v_msg := coalesce(kit_corp_check(p_task, p_email), kit_corp_fill_check(p_task));
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_task from kit_tasks where id = p_task;
  select * into v_box from kit_boxes where task_id = p_task and status = 'open' order by box_no desc limit 1;
  if exists (select 1 from kit_box_lines where box_id = v_box.id) then
    return kit_corp_no('This box already has items: a whole stock box needs a new box');
  end if;
  v_msg := kit_corp_stock_check(v_task.order_id, v_task.kind, p_stock);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into sb from kit_stock_boxes where event_id = v_box.event_id and code = upper(trim(p_stock)) for update;
  v_left := kit_corp_due(v_task.order_id, v_task.kind, sb.size) - kit_corp_packed(v_task.order_id, v_task.kind, sb.size);
  if sb.qty_left > v_left then
    return kit_corp_no('This box holds ' || kit_n(sb.qty_left) || ', only ' || kit_n(v_left)
      || ' are due: open a new box and take ' || kit_n(v_left));
  end if;

  insert into kit_box_lines (box_id, stock_box_id, item, size, qty, how, added_by)
  values (v_box.id, sb.id, sb.item, sb.size, sb.qty_left, 'whole', p_email);
  update kit_stock_boxes set status = 'whole' where id = sb.id;      -- qty_left kept (choice H)
  update kit_boxes set source_id = null where id = v_box.id;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (v_box.event_id, v_box.code, 'box-whole', sb.code || ' · ' || kit_corp_what(sb.item, sb.size, sb.qty_left), p_email);
  return jsonb_build_object('ok', true, 'message',
    sb.code || ': ' || kit_corp_what(sb.item, sb.size, sb.qty_left) || ' in box ' || v_box.box_no);
end;
$$ language plpgsql;

create or replace function kit_corp_source(p_task uuid, p_stock text, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_task kit_tasks;
  v_box kit_boxes;
  sb kit_stock_boxes;
begin
  v_msg := coalesce(kit_corp_check(p_task, p_email), kit_corp_fill_check(p_task));
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_task from kit_tasks where id = p_task;
  select * into v_box from kit_boxes where task_id = p_task and status = 'open' order by box_no desc limit 1;
  if exists (select 1 from kit_box_lines where box_id = v_box.id and how = 'whole') then
    return kit_corp_no('The box holds a whole stock box: close it');
  end if;
  v_msg := kit_corp_stock_check(v_task.order_id, v_task.kind, p_stock);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into sb from kit_stock_boxes where event_id = v_box.event_id and code = upper(trim(p_stock));
  update kit_boxes set source_id = sb.id where id = v_box.id;
  return jsonb_build_object('ok', true, 'item', sb.item, 'size', sb.size, 'qtyLeft', sb.qty_left,
    'message', 'Taking from ' || sb.code || ' (' || kit_n(sb.qty_left) || ' left)');
end;
$$ language plpgsql;

create or replace function kit_corp_add(p_task uuid, p_qty int, p_grams numeric, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_task kit_tasks;
  v_box kit_boxes;
  sb kit_stock_boxes;
  v_inv kit_inv_items;
  v_left int;
  v_est numeric;
begin
  v_msg := coalesce(kit_corp_check(p_task, p_email), kit_corp_fill_check(p_task));
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_task from kit_tasks where id = p_task;
  select * into v_box from kit_boxes where task_id = p_task and status = 'open' order by box_no desc limit 1;
  if exists (select 1 from kit_box_lines where box_id = v_box.id and how = 'whole') then
    return kit_corp_no('The box holds a whole stock box: close it');
  end if;
  select * into sb from kit_stock_boxes where id = v_box.source_id for update;
  if not found then return kit_corp_no('Scan the stock box you take from'); end if;
  if p_qty is null or p_qty < 1 then return kit_corp_no('Type how many'); end if;
  if p_qty > sb.qty_left then return kit_corp_no(sb.code || ' has only ' || kit_n(sb.qty_left) || ' left'); end if;
  v_left := kit_corp_due(v_task.order_id, sb.item, sb.size) - kit_corp_packed(v_task.order_id, sb.item, sb.size);
  if p_qty > v_left then
    return kit_corp_no(case when v_left <= 0 then
        case when sb.size is not null then 'No more size ' || sb.size || ' is due'
             else 'No more ' || kit_inv_item_name(sb.item) || ' is due' end
      else 'Only ' || kit_n(v_left) || ' more ' || coalesce('size ' || sb.size || ' ', '') || 'are due' end);
  end if;
  if p_grams is not null then
    select * into v_inv from kit_inv_items where event_id = v_box.event_id and item = sb.item;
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

  insert into kit_box_lines (box_id, stock_box_id, item, size, qty, how, grams, added_by)
  values (v_box.id, sb.id, sb.item, sb.size, p_qty, case when p_grams is null then 'typed' else 'weighed' end,
          p_grams, p_email);
  update kit_stock_boxes set qty_left = qty_left - p_qty,
    status = case when qty_left - p_qty = 0 then 'empty' else status end
  where id = sb.id;
  if sb.qty_left - p_qty = 0 then update kit_boxes set source_id = null where id = v_box.id; end if;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (v_box.event_id, v_box.code, 'box-add', sb.code || ' · ' || kit_corp_what(sb.item, sb.size, p_qty)
          || coalesce(' · ' || p_grams || ' g', ''), p_email);
  return jsonb_build_object('ok', true, 'message',
    '+' || kit_n(p_qty) || ' ' || kit_inv_item_name(sb.item) || coalesce(' ' || sb.size, '') || ': '
    || kit_n(kit_corp_packed(v_task.order_id, sb.item, sb.size)) || ' of '
    || kit_n(kit_corp_due(v_task.order_id, sb.item, sb.size)) || ' packed');
end;
$$ language plpgsql;

create or replace function kit_corp_shirt(p_task uuid, p_code text, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_task kit_tasks;
  v_box kit_boxes;
  sb kit_stock_boxes;
  v_size text;
  v_line kit_box_lines;
  v_packed int;
begin
  v_msg := kit_corp_check(p_task, p_email);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_task from kit_tasks where id = p_task;
  if v_task.kind <> 'tshirt' then return kit_corp_no('This task isn''t T-shirts'); end if;
  v_msg := kit_corp_fill_check(p_task);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_box from kit_boxes where task_id = p_task and status = 'open' order by box_no desc limit 1;
  select * into sb from kit_stock_boxes where id = v_box.source_id for update;
  if not found then return kit_corp_no('Scan the stock box you take from'); end if;
  select size into v_size from kit_tshirt_codes
  where event_id = v_box.event_id and code = upper(trim(coalesce(p_code, '')));
  if v_size is null then return kit_corp_no('Unknown T-shirt code: learn it in Stock & desks'); end if;
  if v_size <> sb.size then
    return kit_corp_no('This shirt is size ' || v_size || ', the stock box is ' || sb.size);
  end if;
  if kit_corp_packed(v_task.order_id, 'tshirt', v_size) >= kit_corp_due(v_task.order_id, 'tshirt', v_size) then
    return kit_corp_no('No more size ' || v_size || ' is due');
  end if;
  if sb.qty_left < 1 then return kit_corp_no(sb.code || ' is empty: scan the next stock box'); end if;

  select * into v_line from kit_box_lines where box_id = v_box.id order by id desc limit 1;
  if found and v_line.how = 'scan' and v_line.stock_box_id = sb.id then
    update kit_box_lines set qty = qty + 1 where id = v_line.id;
  else
    insert into kit_box_lines (box_id, stock_box_id, item, size, qty, how, added_by)
    values (v_box.id, sb.id, 'tshirt', v_size, 1, 'scan', p_email);
  end if;
  update kit_stock_boxes set qty_left = qty_left - 1,
    status = case when qty_left = 1 then 'empty' else status end
  where id = sb.id;
  if sb.qty_left = 1 then update kit_boxes set source_id = null where id = v_box.id; end if;
  v_packed := kit_corp_packed(v_task.order_id, 'tshirt', v_size);
  return jsonb_build_object('ok', true, 'result', 'shirt', 'size', v_size, 'message',
    'Size ' || v_size || ': ' || kit_n(v_packed) || ' of ' || kit_n(kit_corp_due(v_task.order_id, 'tshirt', v_size)));
end;
$$ language plpgsql;

-- One BIB lot (choice J). p_count null = check only: answers the count, writes nothing.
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

  if v_folder !~ '^BF-\d{5}-\d{5}$'
     or not exists (select 1 from kit_bib_folder_list(v_order.event_id) f where f.code = v_folder) then
    return kit_corp_no('Unknown BIB folder ' || v_folder);
  end if;
  v_lo := substring(v_folder from '^BF-(\d{5})-')::int;
  v_hi := substring(v_folder from '-(\d{5})$')::int;
  if v_first !~ '^\d{1,9}$' or v_last !~ '^\d{1,9}$' then return kit_corp_no('Scan the BIB barcode'); end if;
  foreach v_n in array array[v_first::int, v_last::int] loop
    if v_n not between v_lo and v_hi then
      return kit_corp_no('BIB ' || v_n || ' isn''t in folder ' || v_folder);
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
         else kit_corp_what(v_line.item, v_line.size, v_line.qty) || ' · ' || v_code end, p_email);
  return jsonb_build_object('ok', true, 'message', case
    when v_line.how = 'bib' then 'Undone: BIB ' || v_line.bib_from || '–' || v_line.bib_to
    else 'Undone: ' || kit_corp_what(v_line.item, v_line.size, v_line.qty) || ' back to ' || v_code end);
end;
$$ language plpgsql;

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
  v_code := 'MF-' || substring(v_box.code from 4) || '-' || v_no;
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

-- The manifest, then the box label (spec 5, step 5).
create or replace function kit_corp_box_check(p_task uuid, p_manifest text, p_box text, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_task kit_tasks;
  v_event uuid;
  m kit_manifests;
  v_mbox kit_boxes;
  v_box kit_boxes;
  v_current text;
  v_mcode text := upper(trim(coalesce(p_manifest, '')));
  v_bcode text := upper(trim(coalesce(p_box, '')));
begin
  v_msg := kit_corp_check(p_task, p_email);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_task from kit_tasks where id = p_task;
  select event_id into v_event from kit_orders where id = v_task.order_id;
  select m2.* into m from kit_manifests m2 join kit_boxes b on b.id = m2.box_id
  where m2.code = v_mcode and b.event_id = v_event;
  if not found then return kit_corp_no('Unknown manifest ' || v_mcode); end if;
  select * into v_mbox from kit_boxes where id = m.box_id for update;
  if v_mbox.code <> v_bcode then return kit_corp_no('Manifest is for ' || v_mbox.code || ', not this box'); end if;
  v_box := v_mbox;
  if v_box.task_id is distinct from p_task then return kit_corp_no(v_box.code || ' isn''t a box of this task'); end if;
  if v_box.status = 'open' then return kit_corp_no('Close the box first'); end if;
  if not m.current then
    select code into v_current from kit_manifests where box_id = m.box_id and current;
    return kit_corp_no('This manifest is old: scan the newest one (' || coalesce(v_current, '?') || ')');
  end if;
  if v_box.status <> 'closed' then return kit_corp_no(v_box.code || ' is already packed'); end if;

  update kit_boxes set status = 'ready', ready_at = now(), packed_by = p_email, packed_at = now() where id = v_box.id;
  update kit_manifests set checked_at = now() where id = m.id;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (v_event, v_box.code, 'box-packed', m.code, p_email);
  return jsonb_build_object('ok', true, 'message', v_box.code || ' packed');
end;
$$ language plpgsql;

create or replace function kit_corp_box_reopen(p_task uuid, p_box text, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_box kit_boxes;
  v_other kit_boxes;
  v_zone text;
  v_code text := upper(trim(coalesce(p_box, '')));
begin
  v_msg := kit_corp_check(p_task, p_email);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_box from kit_boxes where task_id = p_task and code = v_code for update;
  if not found then return kit_corp_no(v_code || ' isn''t a box of this task'); end if;
  if v_box.status = 'open' then return kit_corp_no(v_box.code || ' is already open'); end if;
  if v_box.status not in ('closed', 'ready') then
    select code into v_zone from kit_zones where id = v_box.zone_id;
    return kit_corp_no(v_box.code || ' is in zone ' || coalesce(v_zone, '?') || ': it can''t reopen');
  end if;
  select * into v_other from kit_boxes where task_id = p_task and id <> v_box.id and status in ('open', 'closed')
  order by box_no desc limit 1;
  if found then
    return kit_corp_no('Box ' || v_other.box_no || ' (' || v_other.code || ') isn''t finished: close it first');
  end if;

  update kit_manifests set current = false where box_id = v_box.id and current;
  update kit_boxes set status = 'open', ready_at = null, packed_by = null, packed_at = null where id = v_box.id;
  insert into kit_log (event_id, box_code, action, actor) values (v_box.event_id, v_box.code, 'box-reopen', p_email);
  return jsonb_build_object('ok', true,
    'message', v_box.code || ' is open again: closing it prints a new manifest');
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 8. Zones and drop
-- ---------------------------------------------------------------------------
-- A task is done when all its item is packed and every box of it is dropped; then maybe the order is ready.
create or replace function kit_corp_task_finish(p_task uuid, p_actor text) returns boolean as $$
declare
  v_task kit_tasks;
  v_order kit_orders;
begin
  select * into v_task from kit_tasks where id = p_task;
  if v_task.status <> 'accepted' then return false; end if;
  select * into v_order from kit_orders where id = v_task.order_id;
  if kit_corp_packed(v_order.id, v_task.kind, null) < kit_corp_due(v_order.id, v_task.kind, null) then
    return false;
  end if;
  if exists (select 1 from kit_boxes where task_id = p_task and status in ('open', 'closed', 'ready')) then
    return false;
  end if;

  update kit_tasks set status = 'done', done_at = now() where id = p_task;
  update kit_pickers set current_task_id = null, free_since = now() where current_task_id = p_task;
  insert into kit_log (event_id, action, detail, actor)
  values (v_order.event_id, 'task-done', v_order.code || ' · ' || kit_inv_item_name(v_task.kind), p_actor);

  update kit_orders set status = 'ready', ready_at = now()
  where id = v_order.id and status = 'picking'
    and not exists (select 1 from kit_tasks k where k.order_id = v_order.id and k.status not in ('done', 'cancelled'));
  if found then
    insert into kit_log (event_id, action, detail, actor)
    values (v_order.event_id, 'order_ready', v_order.code || ' for ' || v_order.kit_group, p_actor);
  end if;
  perform kit_dispatch(v_order.event_id);
  return true;
end;
$$ language plpgsql;

-- The order's zone in use, or the first free zone, which then belongs to the order.
-- assigned_at takes clock_timestamp(), not now(): two zones taken in one transaction must not tie.
create or replace function kit_corp_zone(p_task uuid, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_task kit_tasks;
  v_order kit_orders;
  v_zone kit_zones;
begin
  v_msg := kit_corp_check(p_task, p_email);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_task from kit_tasks where id = p_task;
  select * into v_order from kit_orders where id = v_task.order_id for update;
  select * into v_zone from kit_zones where order_id = v_order.id order by assigned_at desc nulls last limit 1;
  if not found then
    select * into v_zone from kit_zones z where z.event_id = v_order.event_id and kit_corp_zone_free(z.id)
    order by kit_corp_zone_num(z.code), z.code limit 1 for update;
    if not found then return kit_corp_no('No free zone: ask an admin to add zones'); end if;
    update kit_zones set order_id = v_order.id, assigned_at = clock_timestamp() where id = v_zone.id;
    insert into kit_log (event_id, box_code, action, detail, actor)
    values (v_order.event_id, v_zone.code, 'zone-take', v_order.code, p_email);
  end if;
  return jsonb_build_object('ok', true, 'zone', v_zone.code, 'message', 'Drop the boxes in ' || v_zone.code);
end;
$$ language plpgsql;

create or replace function kit_corp_zone_full(p_task uuid, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_task kit_tasks;
  v_order kit_orders;
  v_old kit_zones;
  v_zone kit_zones;
begin
  v_msg := kit_corp_check(p_task, p_email);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_task from kit_tasks where id = p_task;
  select * into v_order from kit_orders where id = v_task.order_id for update;
  select * into v_old from kit_zones where order_id = v_order.id order by assigned_at desc nulls last limit 1;
  if not found then return kit_corp_zone(p_task, p_email); end if;
  select * into v_zone from kit_zones z
  where z.event_id = v_order.event_id and z.id <> v_old.id and kit_corp_zone_free(z.id)
  order by kit_corp_zone_num(z.code), z.code limit 1 for update;
  if not found then return kit_corp_no('No free zone: ask an admin to add zones'); end if;
  update kit_zones set order_id = v_order.id, assigned_at = clock_timestamp() where id = v_zone.id;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (v_order.event_id, v_zone.code, 'zone-take', v_order.code || ' (' || v_old.code || ' full)', p_email);
  return jsonb_build_object('ok', true, 'zone', v_zone.code,
    'message', v_old.code || ' is full: use ' || v_zone.code || ' now');
end;
$$ language plpgsql;

create or replace function kit_corp_drop(p_task uuid, p_zone text, p_box text, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_task kit_tasks;
  v_order kit_orders;
  v_zone kit_zones;
  v_box kit_boxes;
  v_zcode text := upper(trim(coalesce(p_zone, '')));
  v_bcode text := upper(trim(coalesce(p_box, '')));
  v_here text;
begin
  v_msg := kit_corp_check(p_task, p_email);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_task from kit_tasks where id = p_task;
  select * into v_order from kit_orders where id = v_task.order_id;
  select * into v_zone from kit_zones where order_id = v_order.id order by assigned_at desc nulls last limit 1;
  if not found then return kit_corp_no('Take a zone first: tap Drop boxes'); end if;
  if v_zcode <> v_zone.code then return kit_corp_no('Wrong zone: this order goes to ' || v_zone.code); end if;
  select * into v_box from kit_boxes where event_id = v_order.event_id and code = v_bcode for update;
  if not found or v_box.order_id is distinct from v_order.id then
    return kit_corp_no(v_bcode || ' isn''t a box of this order');
  end if;
  if v_box.task_id is distinct from p_task then
    return kit_corp_no(v_box.code || ' belongs to the ' || kit_inv_item_name(
      (select kind from kit_tasks where id = v_box.task_id)) || ' task: its picker drops it');
  end if;
  if v_box.status in ('open', 'closed') then
    return kit_corp_no(v_box.code || ' isn''t packed yet: close it and check its manifest');
  end if;
  if v_box.status <> 'ready' then
    select code into v_here from kit_zones where id = v_box.zone_id;
    return jsonb_build_object('ok', true, 'result', 'same', 'message', v_box.code || ' is already in ' || coalesce(v_here, '?'));
  end if;

  update kit_boxes set status = 'staged', zone_id = v_zone.id, staged_at = now(), staged_by = p_email where id = v_box.id;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (v_order.event_id, v_box.code, 'box-drop', v_zone.code, p_email);
  if kit_corp_task_finish(p_task, p_email) then
    return jsonb_build_object('ok', true, 'result', 'task_done', 'message',
      v_box.code || ' dropped in ' || v_zone.code || '. Task done: ' || kit_inv_item_name(v_task.kind)
      || ' for ' || v_order.kit_group);
  end if;
  return jsonb_build_object('ok', true, 'result', 'dropped', 'message', v_box.code || ' dropped in ' || v_zone.code);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 9. For expo (choice M) and printing
-- ---------------------------------------------------------------------------
-- 0046's stock box create, plus p_for_expo. The 6-input version stays (the 0046 test calls it).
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
  if v_item not in ('tshirt', 'bag', 'bottle', 'napkin', 'clip') then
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
    v_n := nextval('kit_stock_box_seq');
    v_code := 'SB-' || lpad(v_n::text, greatest(6, length(v_n::text)), '0');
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

create or replace function kit_stock_box_create(
  p_event_id uuid, p_item text, p_size text, p_lot int, p_count int, p_admin text
) returns jsonb as $$
  select kit_stock_box_create(p_event_id, p_item, p_size, p_lot, p_count, false, p_admin)
$$ language sql;

create or replace function kit_stock_box_set_expo(p_event_id uuid, p_box text, p_for_expo boolean, p_actor text)
returns jsonb as $$
declare
  b kit_stock_boxes;
  v_code text := upper(trim(coalesce(p_box, '')));
begin
  select * into b from kit_stock_boxes where event_id = p_event_id and code = v_code for update;
  if not found then return kit_corp_no('Unknown stock box ' || v_code); end if;
  if b.item <> 'tshirt' then return kit_corp_no('Only T-shirt boxes are set aside for the expo'); end if;
  if b.status <> 'stock' then return kit_corp_no(b.code || ' isn''t stock any more'); end if;
  if b.for_expo is distinct from coalesce(p_for_expo, false) then
    update kit_stock_boxes set for_expo = coalesce(p_for_expo, false) where id = b.id;
    insert into kit_log (event_id, box_code, action, detail, actor)
    values (p_event_id, b.code, 'for-expo', case when p_for_expo then 'set aside for the expo' else 'corporate too' end,
            p_actor);
  end if;
  return jsonb_build_object('ok', true, 'message', case when coalesce(p_for_expo, false)
    then b.code || ' is set aside for the expo' else b.code || ' is stock for corporate too' end);
end;
$$ language plpgsql;

-- 0046's print send, with order boxes and manifests.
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
  if v_kind not in ('stock_box', 'location', 'zone', 'bib_folder', 'order_box', 'manifest') then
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
    when 'manifest' then not exists (select 1 from kit_manifests m join kit_boxes b on b.id = m.box_id
                                     where b.event_id = p_event_id and m.code = r)
    else not (r = any (v_folders)) end
  order by ord limit 1;
  if v_bad is not null then
    return jsonb_build_object('ok', false, 'message', 'Unknown '
      || case v_kind when 'stock_box' then 'stock box' when 'bib_folder' then 'BIB folder'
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

-- ---------------------------------------------------------------------------
-- 10. Lock the functions down to the service role
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'kit_corp_lock()',
    'kit_corp_no(text)',
    'kit_n(bigint)',
    'kit_corp_what(text, text, bigint)',
    'kit_size_rank(text)',
    'kit_corp_due(uuid, text, text)',
    'kit_corp_packed(uuid, text, text)',
    'kit_corp_bibs(uuid)',
    'kit_corp_order_regs(uuid, text)',
    'kit_corp_check(uuid, text)',
    'kit_corp_stock_check(uuid, text, text)',
    'kit_corp_fill_check(uuid)',
    'kit_corp_zone_free(uuid)',
    'kit_corp_zone_num(text)',
    'kit_corp_order_preview(uuid, text)',
    'kit_corp_order_create(uuid, text, text)',
    'kit_dispatch(uuid)',
    'kit_decline_task(uuid, text)',
    'kit_release_task(uuid, text)',
    'kit_order_check_ready(uuid, text)',
    'kit_cancel_order(uuid, text, text)',
    'kit_picker_items_changed(text, text[])',
    'kit_corp_sources(uuid)',
    'kit_corp_box_new(uuid, text, text)',
    'kit_corp_box_label(uuid, text, text)',
    'kit_corp_take_whole(uuid, text, text)',
    'kit_corp_source(uuid, text, text)',
    'kit_corp_add(uuid, int, numeric, text)',
    'kit_corp_shirt(uuid, text, text)',
    'kit_corp_bib(uuid, text, text, text, int, text)',
    'kit_corp_undo(uuid, text)',
    'kit_corp_box_close(uuid, text, text)',
    'kit_corp_box_check(uuid, text, text, text)',
    'kit_corp_box_reopen(uuid, text, text)',
    'kit_corp_task_finish(uuid, text)',
    'kit_corp_zone(uuid, text)',
    'kit_corp_zone_full(uuid, text)',
    'kit_corp_drop(uuid, text, text, text)',
    'kit_stock_box_create(uuid, text, text, int, int, boolean, text)',
    'kit_stock_box_create(uuid, text, text, int, int, text)',
    'kit_stock_box_set_expo(uuid, text, boolean, text)',
    'kit_print_send(uuid, text, text, text[], text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
