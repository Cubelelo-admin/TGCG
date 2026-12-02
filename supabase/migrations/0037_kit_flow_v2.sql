-- Kit flow v2 (docs/kit-flow-v2-design.md, agreed 2 Dec 2026).
--
-- 1. Pickers pick the BIB and the T-shirt only. The kit bag comes from a box at each desk
--    (BAG-A / BAG-B / BAG-C), so kit_build_lines stops making 'pack' lines and no pack task is
--    created. An order is Ready when its BIB and T-shirt tasks are put away (rule unchanged).
-- 2. Handover is 3 scans at the desk: the pigeonhole, the desk's bag box once per runner who gets a
--    bag (child runners, BIB "SUPERHERO", get none), then the runner's QR (registration code, or the
--    booking code). kit_handover checks all three, takes the bags off the bag box, records the
--    pack lines as done and then does what kit_fulfil_order does.
-- 3. Stock counts per box: one per T-shirt size (TS-M, the boxes pickers already scan) and one bag
--    box per desk (BAG-A). kit_stock_settings holds the box sizes (40 T-shirts, 30 bags) and the
--    refill alert level (below 30%), per event. Below the level an alert is raised in kit_bin_alerts
--    (raised_by 'system', no task) for restock; a refill that lifts the count back over resolves it.
--    A picker's "bin empty" flag keeps working and joins the same open alert.
-- 4. T-shirt counts follow the picks through a trigger on kit_order_lines: a T-shirt line picked = -1
--    from its size box; that pick undone (declined / released before put-away) or its order cancelled
--    = +1. kit_task_scan (0035) is not touched.
-- 5. Cartons: an admin creates carton batches (T-shirt size or bags, a preset quantity each) and
--    prints their labels (CT-000123). Restock scans a carton and a box: the box goes up by the
--    carton's quantity and the carton is used up (kit_refill).
-- 6. Pigeonholes per desk A1-A3 (small) + A4 (large), same for B and C. kit_setup_desks retires every
--    other pigeonhole (retired_at; a busy one finishes its order first, it just never gets a new
--    one), un-retires these, and seeds the stock boxes. Admins then reassign desk volunteers.
--
-- Nothing is seeded by this migration: the admin presses "Set up desks A/B/C" on the kit page.
-- 0030-0036 are not edited (kit_build_lines and kit_create_order are replaced here).
-- Safe to re-run. Service role only (RLS on, no policies), like every other kit table.

begin;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table if not exists kit_stock_settings (
  event_id uuid primary key references events (id) on delete cascade,
  tshirt_cap int not null default 40 check (tshirt_cap between 1 and 10000),
  bag_cap int not null default 30 check (bag_cap between 1 and 10000),
  threshold_pct int not null default 30 check (threshold_pct between 1 and 100),
  updated_by text,
  updated_at timestamptz not null default now()
);

create table if not exists kit_stock (
  event_id uuid not null references events (id) on delete cascade,
  code text not null,                                   -- TS-M / BAG-A
  kind text not null check (kind in ('tshirt', 'bag')),
  size text,                                            -- tshirt only, e.g. M
  station text,                                         -- bag only, e.g. A
  count int not null default 0 check (count >= 0),
  updated_at timestamptz not null default now(),
  primary key (event_id, code)
);

create sequence if not exists kit_carton_seq;

create table if not exists kit_cartons (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  code text not null unique,                            -- CT-000123
  kind text not null check (kind in ('tshirt', 'bag')),
  size text,
  qty int not null check (qty between 1 and 1000),
  status text not null default 'new' check (status in ('new', 'used')),
  created_by text,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  used_by text,
  used_into text,                                       -- the box code it went into
  check ((kind = 'tshirt') = (size is not null))
);

create index if not exists kit_cartons_event_idx on kit_cartons (event_id, created_at desc);

alter table kit_pigeonholes add column if not exists retired_at timestamptz;

alter table kit_stock_settings enable row level security;
alter table kit_stock enable row level security;
alter table kit_cartons enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Stock helpers
-- ---------------------------------------------------------------------------

-- The refill level for a kind: count below this = alert. Defaults when the event has no settings row.
create or replace function kit_stock_threshold(p_event_id uuid, p_kind text)
returns int as $$
  select ceil(
    (case when p_kind = 'tshirt' then coalesce(s.tshirt_cap, 40) else coalesce(s.bag_cap, 30) end)
    * coalesce(s.threshold_pct, 30) / 100.0)::int
  from (select 1) one
  left join kit_stock_settings s on s.event_id = p_event_id
$$ language sql stable;

-- Raises or resolves the box's refill alert from its count. Below the level: an open alert
-- (raised_by 'system'; joins a picker's open flag if there is one). At or over it: the system alert
-- is resolved, and with p_any also a picker's flag (a refill or a counted correction).
-- Returns true when an alert is open afterwards, null for an unknown box.
create or replace function kit_stock_check(p_event_id uuid, p_code text, p_actor text default null, p_any boolean default false)
returns boolean as $$
declare
  s kit_stock;
begin
  select * into s from kit_stock where event_id = p_event_id and code = p_code;
  if not found then return null; end if;

  if s.count < kit_stock_threshold(p_event_id, s.kind) then
    insert into kit_bin_alerts (event_id, bin_code, raised_by)
    values (p_event_id, s.code, 'system')
    on conflict (event_id, bin_code) where status = 'open' do nothing;
    return true;
  end if;

  update kit_bin_alerts
  set status = 'resolved', resolved_by = coalesce(lower(trim(p_actor)), 'system'), resolved_at = now()
  where event_id = p_event_id and bin_code = s.code and status = 'open'
    and (p_any or raised_by = 'system');
  return exists (select 1 from kit_bin_alerts where event_id = p_event_id and bin_code = s.code and status = 'open');
end;
$$ language plpgsql;

-- Moves a box's count by p_delta (never below 0) and re-checks its alert. A box that was never
-- seeded is left alone (returns null): counts start when the admin sets the desks up.
create or replace function kit_stock_adjust(p_event_id uuid, p_code text, p_delta int, p_actor text default null, p_any boolean default false)
returns int as $$
declare
  v_count int;
begin
  update kit_stock
  set count = greatest(count + p_delta, 0), updated_at = now()
  where event_id = p_event_id and code = upper(p_code)
  returning count into v_count;
  if not found then return null; end if;
  perform kit_stock_check(p_event_id, upper(p_code), p_actor, p_any);
  return v_count;
end;
$$ language plpgsql;

-- Adds the boxes this event needs and doesn't have yet (all start at 0, so their alerts fire):
-- TS-<size> for every T-shirt size a paid expo runner has, BAG-<desk> for every desk with a
-- current pigeonhole. A bag box of a desk that is gone is removed when it is empty.
create or replace function kit_seed_stock(p_event_id uuid)
returns jsonb as $$
declare
  v_added int := 0;
  v_n int;
  v_code text;
begin
  insert into kit_stock (event_id, code, kind, size)
  select distinct p_event_id, 'TS-' || upper(r.tshirt_size), 'tshirt', upper(r.tshirt_size)
  from registrations r
  where r.event_id = p_event_id and r.payment_status = 'paid' and r.kit_channel = 'expo'
    and nullif(trim(r.tshirt_size), '') is not null
  on conflict (event_id, code) do nothing;
  get diagnostics v_n = row_count;
  v_added := v_added + v_n;

  insert into kit_stock (event_id, code, kind, station)
  select distinct p_event_id, 'BAG-' || h.station, 'bag', h.station
  from kit_pigeonholes h
  where h.event_id = p_event_id and h.retired_at is null
  on conflict (event_id, code) do nothing;
  get diagnostics v_n = row_count;
  v_added := v_added + v_n;

  for v_code in
    delete from kit_stock s
    where s.event_id = p_event_id and s.kind = 'bag' and s.count = 0
      and not exists (select 1 from kit_pigeonholes h
                      where h.event_id = p_event_id and h.retired_at is null and h.station = s.station)
    returning s.code
  loop
    update kit_bin_alerts set status = 'resolved', resolved_by = 'system', resolved_at = now()
    where event_id = p_event_id and bin_code = v_code and status = 'open';
  end loop;

  for v_code in select code from kit_stock where event_id = p_event_id loop
    perform kit_stock_check(p_event_id, v_code);
  end loop;

  return jsonb_build_object('ok', true, 'added', v_added);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 3. T-shirt counts follow the picks
-- ---------------------------------------------------------------------------
-- A T-shirt is out of its box while its line is picked and not cancelled.
create or replace function kit_tshirt_stock_trg()
returns trigger as $$
declare
  v_old boolean := old.picked_at is not null and old.status <> 'cancelled';
  v_new boolean := new.picked_at is not null and new.status <> 'cancelled';
  v_event uuid;
begin
  if new.kind <> 'tshirt' or (v_old = v_new and old.bin_code is not distinct from new.bin_code) then
    return new;
  end if;
  if not v_old and not v_new then return new; end if;
  select event_id into v_event from kit_orders where id = new.order_id;
  if v_old then perform kit_stock_adjust(v_event, old.bin_code, 1); end if;
  if v_new then perform kit_stock_adjust(v_event, new.bin_code, -1); end if;
  return new;
end;
$$ language plpgsql;

drop trigger if exists kit_order_lines_tshirt_stock on kit_order_lines;
create trigger kit_order_lines_tshirt_stock
  after update of picked_at, status, bin_code on kit_order_lines
  for each row execute function kit_tshirt_stock_trg();

-- ---------------------------------------------------------------------------
-- 4. No pack lines; orders only use current pigeonholes
-- ---------------------------------------------------------------------------
-- Which items pickers fetch for a runner: the BIB (not for a child runner, BIB "SUPERHERO") and the
-- T-shirt. The kit bag is added at handover from the desk's bag box (kit_handover).
create or replace function kit_build_lines(p_order uuid, p_reg uuid, p_status text)
returns void as $$
declare
  r registrations;
  v_done timestamptz := case when p_status = 'done' then now() end;
begin
  select * into r from registrations where id = p_reg;
  if r.bib_number is not null and r.bib_number <> 'SUPERHERO' then
    insert into kit_order_lines (order_id, registration_id, kind, bin_code, status, done_at)
    values (p_order, p_reg, 'bib', kit_bib_bin(p_reg), p_status, v_done);
  end if;
  if r.tshirt_size is not null then
    insert into kit_order_lines (order_id, registration_id, kind, size, bin_code, status, done_at)
    values (p_order, p_reg, 'tshirt', upper(r.tshirt_size), 'TS-' || upper(r.tshirt_size), p_status, v_done);
  end if;
end;
$$ language plpgsql;

-- 0030's kit_create_order, with one change: a retired pigeonhole is never given a new order.
create or replace function kit_create_order(
  p_event_id uuid, p_reg_ids uuid[], p_station text, p_admin text
) returns jsonb as $$
declare
  v_ids uuid[];
  v_multi boolean;
  v_block text;
  v_reg uuid;
  v_hole kit_pigeonholes;
  v_order kit_orders;
  v_kind text;
  v_task uuid;
  v_tasks int := 0;
begin
  select array_agg(distinct x order by x) into v_ids from unnest(p_reg_ids) x;
  if v_ids is null or array_length(v_ids, 1) = 0 then
    return jsonb_build_object('ok', false, 'message', 'Select at least one runner');
  end if;
  if array_length(v_ids, 1) > 10 then
    return jsonb_build_object('ok', false, 'message', 'At most 10 runners per order');
  end if;
  if nullif(trim(coalesce(p_station, '')), '') is null then
    return jsonb_build_object('ok', false, 'message', 'Choose your station first');
  end if;
  v_multi := array_length(v_ids, 1) > 1;

  perform 1 from registrations where id = any (v_ids) order by id for update;
  if (select count(*) from registrations where id = any (v_ids) and event_id = p_event_id)
     <> array_length(v_ids, 1) then
    return jsonb_build_object('ok', false, 'message', 'Runner not found in this event');
  end if;
  foreach v_reg in array v_ids loop
    v_block := kit_order_blocker(v_reg);
    if v_block is not null then
      return jsonb_build_object('ok', false, 'message', v_block);
    end if;
  end loop;

  select * into v_hole
  from kit_pigeonholes
  where event_id = p_event_id and station = upper(trim(p_station)) and status = 'free'
    and retired_at is null
    and (not v_multi or size = 'large')
  order by (size = case when v_multi then 'large' else 'small' end) desc, label
  limit 1
  for update skip locked;
  if not found then
    return jsonb_build_object('ok', false, 'message',
      'No free ' || case when v_multi then 'large ' else '' end || 'pigeonhole at ' || upper(trim(p_station))
      || ': wait for one to be handed over');
  end if;

  insert into kit_orders (event_id, code, station, pigeonhole_id, created_by)
  values (p_event_id, 'O-' || lpad(nextval('kit_order_seq')::text, 4, '0'), upper(trim(p_station)), v_hole.id, p_admin)
  returning * into v_order;

  update kit_pigeonholes set status = 'busy', order_id = v_order.id where id = v_hole.id;

  foreach v_reg in array v_ids loop
    perform kit_build_lines(v_order.id, v_reg, 'pending');
  end loop;

  for v_kind in select distinct kind from kit_order_lines where order_id = v_order.id order by 1 loop
    insert into kit_tasks (order_id, kind) values (v_order.id, v_kind) returning id into v_task;
    update kit_order_lines set task_id = v_task where order_id = v_order.id and kind = v_kind;
    v_tasks := v_tasks + 1;
  end loop;

  -- Nothing to pick (a child runner alone has no BIB and no T-shirt): straight to ready.
  if v_tasks = 0 then
    update kit_orders set status = 'ready', ready_at = now() where id = v_order.id;
  end if;

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'order', v_order.code || ' ' || array_length(v_ids, 1) || ' runner(s) → ' || v_hole.label, p_admin);

  perform kit_dispatch(p_event_id);

  return jsonb_build_object('ok', true, 'message', 'Order ' || v_order.code || ' → pigeonhole ' || v_hole.label,
    'orderId', v_order.id, 'code', v_order.code, 'crate', v_hole.label, 'tasks', v_tasks);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 5. Handover: pigeonhole, bag box (once per runner), runner's QR
-- ---------------------------------------------------------------------------
-- Runners of an order who get a kit bag at handover: not a child runner, and no pack line yet
-- (an order created before 0037 had its pack picked into the pigeonhole).
create or replace function kit_bag_runners(p_order uuid)
returns setof uuid as $$
  select distinct l.registration_id
  from kit_order_lines l join registrations r on r.id = l.registration_id
  where l.order_id = p_order and l.status <> 'cancelled'
    and r.bib_number is distinct from 'SUPERHERO'
    and not exists (select 1 from kit_order_lines p
                    where p.registration_id = l.registration_id and p.kind = 'pack' and p.status <> 'cancelled')
$$ language sql stable;

-- p_code: the pigeonhole label or the order code. p_bag_code: the desk's bag box (BAG-A), scanned
-- p_bags times (must equal the runners who get a bag; ignored when nobody does). p_runner_code: the
-- runner's QR (registration code) or the booking code of anyone in the order.
-- Answers {ok, result, message, ...}; result is wrong-bag / bag-count / wrong-runner / not-ready /
-- no-order on a refusal, done on success.
create or replace function kit_handover(
  p_event_id uuid, p_code text, p_bag_code text, p_bags int, p_runner_code text, p_admin text
) returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_bag text := upper(trim(coalesce(p_bag_code, '')));
  v_runner text := upper(trim(coalesce(p_runner_code, '')));
  v_order kit_orders;
  v_box text;
  v_need uuid[];
  v_all uuid[];
  v_left int;
  v_res jsonb;
begin
  select o.* into v_order
  from kit_orders o left join kit_pigeonholes h on h.id = o.pigeonhole_id
  where o.event_id = p_event_id and o.status in ('picking', 'ready')
    and (o.code = v_code or upper(h.label) = v_code)
  order by o.created_at desc limit 1
  for update of o;
  if not found then
    return jsonb_build_object('ok', false, 'result', 'no-order', 'message', 'No open order for ' || v_code);
  end if;
  if v_order.status <> 'ready' then
    return jsonb_build_object('ok', false, 'result', 'not-ready',
      'message', 'Order ' || v_order.code || ' is not ready yet: still being picked');
  end if;

  v_box := 'BAG-' || v_order.station;
  select coalesce(array_agg(x), '{}') into v_need from kit_bag_runners(v_order.id) x;
  select coalesce(array_agg(distinct registration_id), '{}') into v_all
  from kit_order_lines where order_id = v_order.id and status <> 'cancelled';

  if cardinality(v_need) > 0 and v_bag <> v_box then
    return jsonb_build_object('ok', false, 'result', 'wrong-bag',
      'message', case when v_bag = '' then 'Scan the bag box ' || v_box else 'Wrong bag box: ' || v_bag end,
      'hint', 'Bags for this desk come from ' || v_box || '.');
  end if;
  if coalesce(p_bags, 0) <> cardinality(v_need) then
    return jsonb_build_object('ok', false, 'result', 'bag-count',
      'message', 'This order needs ' || cardinality(v_need) || case when cardinality(v_need) = 1 then ' bag' else ' bags' end
        || ', not ' || coalesce(p_bags, 0),
      'hint', 'Scan ' || v_box || ' once for each bag you hand over.');
  end if;
  -- (An order with no lines at all, a child runner alone, has nobody to match: as before 0037.)
  if cardinality(v_all) > 0 and (v_runner = '' or not exists (
    select 1 from registrations r left join registration_groups g on g.id = r.group_id
    where r.id = any (v_all) and (upper(r.registration_code) = v_runner or upper(g.booking_code) = v_runner)
  )) then
    return jsonb_build_object('ok', false, 'result', 'wrong-runner',
      'message', case when v_runner = '' then 'Scan the runner''s QR' else 'Not a runner of ' || v_order.code || ': ' || v_runner end,
      'hint', 'Scan the QR on the runner''s ticket (or their booking).');
  end if;

  -- The bags: recorded as done pack lines, taken off the bag box.
  insert into kit_order_lines (order_id, registration_id, kind, bin_code, status, picked_at, done_at)
  select v_order.id, x, 'pack', v_box, 'done', now(), now() from unnest(v_need) x;
  if cardinality(v_need) > 0 then
    v_left := kit_stock_adjust(p_event_id, v_box, -cardinality(v_need), p_admin);
  end if;

  v_res := kit_fulfil_order(p_event_id, v_order.code, null, p_admin);
  if not coalesce((v_res->>'ok')::boolean, false) then
    raise exception 'kit_handover: fulfil refused %: %', v_order.code, v_res->>'message';
  end if;

  return jsonb_build_object('ok', true, 'result', 'done', 'message', 'Handed over ' || v_order.code,
    'code', v_order.code, 'bags', cardinality(v_need), 'bagsLeft', v_left,
    'registrationIds', to_jsonb(v_all));
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 6. Settings, cartons, refills, corrections
-- ---------------------------------------------------------------------------
create or replace function kit_stock_save_settings(
  p_event_id uuid, p_tshirt_cap int, p_bag_cap int, p_threshold_pct int, p_admin text
) returns jsonb as $$
declare
  v_code text;
begin
  if p_tshirt_cap not between 1 and 10000 or p_bag_cap not between 1 and 10000 then
    return jsonb_build_object('ok', false, 'message', 'Box sizes must be between 1 and 10000');
  end if;
  if p_threshold_pct not between 1 and 100 then
    return jsonb_build_object('ok', false, 'message', 'The alert level must be between 1% and 100%');
  end if;

  insert into kit_stock_settings (event_id, tshirt_cap, bag_cap, threshold_pct, updated_by, updated_at)
  values (p_event_id, p_tshirt_cap, p_bag_cap, p_threshold_pct, p_admin, now())
  on conflict (event_id) do update
  set tshirt_cap = excluded.tshirt_cap, bag_cap = excluded.bag_cap, threshold_pct = excluded.threshold_pct,
      updated_by = excluded.updated_by, updated_at = now();

  for v_code in select code from kit_stock where event_id = p_event_id loop
    perform kit_stock_check(p_event_id, v_code);
  end loop;

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'stock', 'settings: T-shirt box ' || p_tshirt_cap || ', bag box ' || p_bag_cap
    || ', alert below ' || p_threshold_pct || '%', p_admin);
  return jsonb_build_object('ok', true, 'message', 'Saved. Alerts below '
    || kit_stock_threshold(p_event_id, 'tshirt') || ' T-shirts and ' || kit_stock_threshold(p_event_id, 'bag') || ' bags');
end;
$$ language plpgsql;

create or replace function kit_create_cartons(
  p_event_id uuid, p_kind text, p_size text, p_qty int, p_count int, p_admin text
) returns jsonb as $$
declare
  v_size text := case when p_kind = 'tshirt' then upper(trim(coalesce(p_size, ''))) end;
  v_codes text[] := '{}';
  v_code text;
  i int;
begin
  if p_kind not in ('tshirt', 'bag') then
    return jsonb_build_object('ok', false, 'message', 'Choose T-shirts or bags');
  end if;
  if p_kind = 'tshirt' and v_size not in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL') then
    return jsonb_build_object('ok', false, 'message', 'Choose a T-shirt size');
  end if;
  if p_qty is null or p_qty not between 1 and 1000 then
    return jsonb_build_object('ok', false, 'message', 'Quantity per carton must be between 1 and 1000');
  end if;
  if p_count is null or p_count not between 1 and 200 then
    return jsonb_build_object('ok', false, 'message', 'Make between 1 and 200 cartons at a time');
  end if;

  for i in 1..p_count loop
    v_code := 'CT-' || lpad(nextval('kit_carton_seq')::text, 6, '0');
    insert into kit_cartons (event_id, code, kind, size, qty, created_by)
    values (p_event_id, v_code, p_kind, v_size, p_qty, p_admin);
    v_codes := v_codes || v_code;
  end loop;

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'stock', p_count || ' cartons of ' || p_qty || ' '
    || case when p_kind = 'tshirt' then 'T-shirts ' || v_size else 'bags' end
    || ' (' || v_codes[1] || case when p_count > 1 then '…' || v_codes[p_count] else '' end || ')', p_admin);

  return jsonb_build_object('ok', true, 'message', p_count || case when p_count = 1 then ' carton' else ' cartons' end
    || ' made: ' || v_codes[1] || case when p_count > 1 then ' to ' || v_codes[p_count] else '' end,
    'codes', to_jsonb(v_codes));
end;
$$ language plpgsql;

-- Restock empties a carton into a box. The two codes can come in either order (a carton is CT-…).
create or replace function kit_refill(p_event_id uuid, p_carton text, p_box text, p_email text)
returns jsonb as $$
declare
  v_a text := upper(trim(coalesce(p_carton, '')));
  v_b text := upper(trim(coalesce(p_box, '')));
  v_carton_code text;
  v_box_code text;
  c kit_cartons;
  s kit_stock;
  v_count int;
  v_alert boolean;
begin
  if v_a like 'CT-%' then v_carton_code := v_a; v_box_code := v_b;
  else v_carton_code := v_b; v_box_code := v_a; end if;

  select * into c from kit_cartons where event_id = p_event_id and code = v_carton_code for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Unknown carton: ' || v_carton_code);
  end if;
  if c.status = 'used' then
    return jsonb_build_object('ok', false, 'message', 'Carton ' || c.code || ' was already emptied into ' || c.used_into);
  end if;

  select * into s from kit_stock where event_id = p_event_id and code = v_box_code for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Unknown box: ' || v_box_code);
  end if;
  if c.kind <> s.kind or c.size is distinct from s.size then
    return jsonb_build_object('ok', false, 'message',
      'Wrong box: carton ' || c.code || ' holds ' || case when c.kind = 'tshirt' then 'T-shirts size ' || c.size else 'bags' end
      || ', ' || s.code || ' takes ' || case when s.kind = 'tshirt' then 'size ' || s.size else 'bags' end);
  end if;

  update kit_cartons
  set status = 'used', used_at = now(), used_by = lower(trim(p_email)), used_into = s.code
  where id = c.id;
  update kit_stock set count = count + c.qty, updated_at = now()
  where event_id = p_event_id and code = s.code
  returning count into v_count;
  v_alert := kit_stock_check(p_event_id, s.code, p_email, true);

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'stock', 'refill ' || s.code || ' +' || c.qty || ' from ' || c.code || ' = ' || v_count, lower(trim(p_email)));

  return jsonb_build_object('ok', true, 'message', s.code || ' +' || c.qty || ': now ' || v_count,
    'box', s.code, 'count', v_count, 'alertOpen', v_alert);
end;
$$ language plpgsql;

-- An admin's counted correction of a box.
create or replace function kit_stock_set(p_event_id uuid, p_code text, p_count int, p_admin text)
returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_old int;
begin
  if p_count is null or p_count not between 0 and 100000 then
    return jsonb_build_object('ok', false, 'message', 'Enter a count of 0 or more');
  end if;
  select count into v_old from kit_stock where event_id = p_event_id and code = v_code for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Unknown box: ' || v_code);
  end if;
  update kit_stock set count = p_count, updated_at = now() where event_id = p_event_id and code = v_code;
  perform kit_stock_check(p_event_id, v_code, p_admin, true);
  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'stock', 'count ' || v_code || ' ' || v_old || ' -> ' || p_count, p_admin);
  return jsonb_build_object('ok', true, 'message', v_code || ' set to ' || p_count);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 7. Desks A/B/C
-- ---------------------------------------------------------------------------
-- Per desk: <desk>1..<desk>p_small small pigeonholes and <desk>(p_small+1) large, e.g. A1-A3 + A4.
-- Every other pigeonhole of the event is retired (a busy one keeps its order until handover, it
-- just never gets a new one). Then the stock boxes are seeded. Safe to run again.
create or replace function kit_setup_desks(
  p_event_id uuid, p_stations text[] default array['A', 'B', 'C'], p_small int default 3, p_admin text default null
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
  if p_small is null or p_small not between 1 and 20 then
    return jsonb_build_object('ok', false, 'message', 'Small pigeonholes per desk: 1 to 20');
  end if;

  select array_agg(distinct upper(trim(x)) order by upper(trim(x))) into v_stations from unnest(p_stations) x;
  foreach s in array v_stations loop
    if s !~ '^[A-Z]{1,3}$' then
      return jsonb_build_object('ok', false, 'message', 'Desk names are 1 to 3 letters: ' || s);
    end if;
    for i in 1..p_small + 1 loop
      insert into kit_pigeonholes (event_id, station, size, label)
      values (p_event_id, s, case when i <= p_small then 'small' else 'large' end, s || i)
      on conflict (event_id, label) do update set retired_at = null
      where kit_pigeonholes.retired_at is not null;
      get diagnostics v_n = row_count;
      v_added := v_added + v_n;
      v_labels := v_labels || (s || i);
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
  values (p_event_id, 'setup', 'desks ' || array_to_string(v_stations, '/') || ': ' || v_added || ' pigeonholes added, '
    || v_retired || ' retired, ' || (v_stock->>'added') || ' stock boxes added', p_admin);

  return jsonb_build_object('ok', true,
    'message', 'Desks ' || array_to_string(v_stations, ', ') || ' ready: ' || v_added || ' pigeonholes added, '
      || v_retired || ' old ones retired'
      || case when v_busy > 0 then ' (' || v_busy || ' still hold an order until it is handed over)' else '' end
      || ', ' || (v_stock->>'added') || ' stock boxes added',
    'added', v_added, 'retired', v_retired, 'busyRetired', v_busy, 'stockAdded', (v_stock->>'added')::int);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 8. Lock the functions down to the service role
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'kit_stock_threshold(uuid, text)',
    'kit_stock_check(uuid, text, text, boolean)',
    'kit_stock_adjust(uuid, text, int, text, boolean)',
    'kit_seed_stock(uuid)',
    'kit_tshirt_stock_trg()',
    'kit_build_lines(uuid, uuid, text)',
    'kit_create_order(uuid, uuid[], text, text)',
    'kit_bag_runners(uuid)',
    'kit_handover(uuid, text, text, int, text, text)',
    'kit_stock_save_settings(uuid, int, int, int, text)',
    'kit_create_cartons(uuid, text, text, int, int, text)',
    'kit_refill(uuid, text, text, text)',
    'kit_stock_set(uuid, text, int, text)',
    'kit_setup_desks(uuid, text[], int, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
