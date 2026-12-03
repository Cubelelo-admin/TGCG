-- Registration remarks, super-user tasks and Other Registrations
-- (docs/remarks-and-other-registrations-design.md, agreed 3 Dec 2026).
--
-- 1. Every registration gets two admin remarks.
--    - special_remark: a job for a super-user volunteer. It becomes a 'special' task in the runner's
--      kit order, and the order is ready only once that task is done.
--    - desk_remark: shown to the desk before it creates the order.
--    It also gets three ticks: kit_bib, kit_tshirt, kit_bag (default on). They decide what goes into
--    the kit order.
-- 2. Orders keep the kit bags per runner in kit_orders.bags_by_runner ({registration id: count}).
--    Every runner of the order is a key (0 = no bag). The handover bag count is the sum.
-- 3. The desk may edit quantities (BIB 0/1, T-shirts per size, bags) for runners with a desk remark
--    (kit_create_order's p_items). A super user holding the order's special task may edit the open
--    order (kit_order_edit): T-shirts and BIBs they add are fetched by them and recorded as done.
-- 4. Other Registrations (payment_method 'other') draw BIBs from the 7 series (70001+), whatever their
--    category. With no category they go into a hidden ₹0 "Other" category per event
--    (admin_other_category). One with kit_bib off gets no BIB number.
-- 5. admin_allowlist.super_user: special tasks are never offered to pickers (kit_dispatch skips
--    them). Super users and admins take them from a list.
--
-- 0001-0037 are not edited (functions are replaced here). Safe to re-run. Service role only.

begin;

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------
alter table registrations
  add column if not exists special_remark text,
  add column if not exists special_remark_set_by text,
  add column if not exists special_remark_set_at timestamptz,
  add column if not exists special_remark_done_by text,
  add column if not exists special_remark_done_at timestamptz,
  add column if not exists desk_remark text,
  add column if not exists desk_remark_set_by text,
  add column if not exists desk_remark_set_at timestamptz,
  add column if not exists kit_bib boolean not null default true,
  add column if not exists kit_tshirt boolean not null default true,
  add column if not exists kit_bag boolean not null default true;

alter table registrations drop constraint if exists registrations_payment_method_check;
alter table registrations add constraint registrations_payment_method_check
  check (payment_method in ('razorpay', 'manual', 'bulk_import', 'other'));

alter table admin_allowlist add column if not exists super_user boolean not null default false;

alter table kit_orders add column if not exists bags_by_runner jsonb not null default '{}'::jsonb;

alter table kit_tasks drop constraint if exists kit_tasks_kind_check;
alter table kit_tasks add constraint kit_tasks_kind_check check (kind in ('bib', 'tshirt', 'pack', 'special'));
alter table kit_tasks
  add column if not exists taken_by text,
  add column if not exists taken_at timestamptz;

-- A runner may now have several T-shirt and pack lines (extra T-shirts, extra bags), still one BIB.
drop index if exists kit_order_lines_reg_kind_idx;
create unique index if not exists kit_order_lines_reg_bib_idx
  on kit_order_lines (registration_id) where kind = 'bib' and status <> 'cancelled';

-- Open orders made before 0038: 1 bag for each runner kit_bag_runners (0037) gives one, else 0.
update kit_orders o
set bags_by_runner = coalesce((
  select jsonb_object_agg(x.reg::text,
           case when x.reg in (select kit_bag_runners(o.id)) then 1 else 0 end)
  from (select distinct registration_id as reg from kit_order_lines
        where order_id = o.id and status <> 'cancelled') x
), '{}'::jsonb)
where o.status in ('picking', 'ready') and o.bags_by_runner = '{}'::jsonb;

-- ---------------------------------------------------------------------------
-- 2. The hidden "Other" category, BIB series 7
-- ---------------------------------------------------------------------------
create or replace function admin_other_category(p_event_id uuid)
returns uuid as $$
declare
  v_id uuid;
begin
  select id into v_id from ticket_categories where event_id = p_event_id and name = 'Other';
  if v_id is null then
    insert into ticket_categories
      (event_id, "group", name, description, price_inr, requires_kyc, is_active, hidden_from_picker,
       capacity, sort_order, bib_prefix)
    values
      (p_event_id, 'non_competitive', 'Other',
       'Registered by an admin (guests, crew, pacers). Not sold, not shown on the site.',
       0, false, false, true, null, 999, '7')
    on conflict (event_id, name) do nothing
    returning id into v_id;
    if v_id is null then
      select id into v_id from ticket_categories where event_id = p_event_id and name = 'Other';
    end if;
  end if;
  return v_id;
end;
$$ language plpgsql;

select admin_other_category(id) from events;

-- 0021's set_bib_number with two changes:
--   - payment_method 'other' draws from prefix 7 (unless the category has a fixed label);
--   - an 'other' registration with kit_bib off is not given a number.
create or replace function set_bib_number()
returns trigger as $$
declare
  v_prefix text;
  v_fixed text;
  v_seq int;
  v_digits int;
  v_bib text;
  v_old_prefix text;
begin
  -- 1. Release: this row is giving up a pooled number — put it back.
  if tg_op = 'UPDATE'
     and old.bib_number is not null
     and new.bib_number is distinct from old.bib_number then
    v_old_prefix := bib_pool_prefix(old.event_id, old.bib_number);
    if v_old_prefix is not null then
      insert into bib_released (event_id, bib_number, prefix)
      values (old.event_id, old.bib_number, v_old_prefix)
      on conflict (event_id, bib_number) do nothing;
    end if;
  end if;

  -- 2. A number an admin typed in by hand is no longer free.
  if new.bib_number is not null
     and (tg_op = 'INSERT' or new.bib_number is distinct from old.bib_number) then
    delete from bib_released where event_id = new.event_id and bib_number = new.bib_number;
  end if;

  -- 3. Assign on payment.
  if new.payment_status = 'paid' and new.bib_number is null
     and not (new.payment_method = 'other' and not new.kit_bib) then
    select bib_prefix, bib_fixed_label into v_prefix, v_fixed
    from ticket_categories where id = new.ticket_category_id;
    if new.payment_method = 'other' and v_fixed is null then
      v_prefix := '7';
    end if;

    if v_fixed is not null then
      new.bib_number := v_fixed;
    elsif v_prefix is not null then
      insert into bib_counters (event_id, prefix) values (new.event_id, v_prefix)
      on conflict (event_id, prefix) do nothing;

      select b.bib_number into v_bib
      from bib_released b
      where b.event_id = new.event_id
        and b.prefix = v_prefix
        and not exists (
          select 1 from registrations r
          where r.event_id = new.event_id and r.bib_number = b.bib_number
        )
      order by b.bib_number
      limit 1
      for update skip locked;

      if v_bib is not null then
        delete from bib_released where event_id = new.event_id and bib_number = v_bib;
      else
        v_digits := 5 - length(v_prefix);
        loop
          update bib_counters set last_value = last_value + 1
          where event_id = new.event_id and prefix = v_prefix
          returning last_value into v_seq;

          if length(v_seq::text) > v_digits then
            raise exception 'BIB pool exhausted for prefix % in event %', v_prefix, new.event_id;
          end if;

          v_bib := v_prefix || lpad(v_seq::text, v_digits, '0');
          exit when not exists (
            select 1 from registrations
            where event_id = new.event_id and bib_number = v_bib
          );
        end loop;
      end if;

      new.bib_number := v_bib;
    end if;
  end if;
  return new;
end;
$$ language plpgsql;

-- 0030's kit_bib_bin: a 7xxxx BIB is filed by its own number (BF-70001-70100), not its category's.
create or replace function kit_bib_bin(p_reg uuid)
returns text as $$
declare
  v_prefix text;
  v_bib text;
  v_seq int;
  v_digits int;
  v_file int;
begin
  select tc.bib_prefix, r.bib_number into v_prefix, v_bib
  from registrations r join ticket_categories tc on tc.id = r.ticket_category_id
  where r.id = p_reg;

  if v_bib ~ '^7\d{4}$' then
    v_prefix := '7';
  end if;
  if v_bib is null or v_bib = 'SUPERHERO' or v_prefix is null or v_bib !~ '^\d+$' then
    return 'BF-MISC';
  end if;

  v_digits := 5 - length(v_prefix);
  v_seq := substring(v_bib from length(v_prefix) + 1)::int;
  v_file := (v_seq - 1) / 100;
  return 'BF-' || v_prefix || lpad((v_file * 100 + 1)::text, v_digits, '0')
    || '-' || v_prefix || lpad(((v_file + 1) * 100)::text, v_digits, '0');
end;
$$ language plpgsql stable;

-- ---------------------------------------------------------------------------
-- 3. Items: defaults, checks, counts; runners of an order; collected
-- ---------------------------------------------------------------------------
-- What a runner collects by default: {bib: 0|1, tshirt: {SIZE: 1}, bags: 0|1}.
create or replace function kit_default_items(p_reg uuid)
returns jsonb as $$
  select jsonb_build_object(
    'bib', case when r.kit_bib and r.bib_number is not null and r.bib_number <> 'SUPERHERO' then 1 else 0 end,
    'tshirt', case when r.kit_tshirt and r.tshirt_size is not null
                   then jsonb_build_object(upper(r.tshirt_size), 1) else '{}'::jsonb end,
    'bags', case when r.kit_bag and r.bib_number is distinct from 'SUPERHERO' then 1 else 0 end)
  from registrations r where r.id = p_reg
$$ language sql stable;

-- Why an edited item list for this runner is refused (null = fine). Shape:
-- {bib: 0|1, tshirt: {SIZE: qty}, bags: n}; at most 5 T-shirts and 5 bags.
create or replace function kit_check_items(p_reg uuid, p_items jsonb)
returns text as $$
declare
  r registrations;
  k text;
  v jsonb;
  n int := 0;
begin
  select * into r from registrations where id = p_reg;
  if not found then return 'Runner not found'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'object' then
    return r.full_name || ': bad item list';
  end if;
  for k in select jsonb_object_keys(p_items) loop
    if k not in ('bib', 'tshirt', 'bags') then return 'Unknown item ' || k; end if;
  end loop;
  if coalesce(p_items->>'bib', '0') !~ '^[01]$' then
    return r.full_name || ': BIB is 0 or 1';
  end if;
  if p_items->>'bib' = '1' and (r.bib_number is null or r.bib_number = 'SUPERHERO') then
    return r.full_name || ' has no BIB number';
  end if;
  if p_items ? 'tshirt' then
    if jsonb_typeof(p_items->'tshirt') <> 'object' then return r.full_name || ': bad T-shirt list'; end if;
    for k, v in select key, value from jsonb_each(p_items->'tshirt') loop
      if upper(k) not in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL') then
        return 'Unknown T-shirt size ' || k;
      end if;
      if v::text !~ '^\d+$' then return r.full_name || ': bad T-shirt quantity'; end if;
      n := n + v::text::int;
    end loop;
    if n > 5 then return r.full_name || ': at most 5 T-shirts'; end if;
  end if;
  if coalesce(p_items->>'bags', '0') !~ '^\d+$' or coalesce((p_items->>'bags')::int, 0) > 5 then
    return r.full_name || ': 0 to 5 bags';
  end if;
  return null;
end;
$$ language plpgsql stable;

create or replace function kit_items_count(p_items jsonb)
returns int as $$
  select coalesce((p_items->>'bib')::int, 0)
    + coalesce((select sum(value::text::int) from jsonb_each(coalesce(p_items->'tshirt', '{}'::jsonb)))::int, 0)
    + coalesce((p_items->>'bags')::int, 0)
$$ language sql immutable;

-- Every runner of an order: the bag map's keys plus anyone with a live line.
create or replace function kit_order_runners(p_order uuid)
returns setof uuid as $$
  select (jsonb_object_keys(bags_by_runner))::uuid from kit_orders where id = p_order
  union
  select registration_id from kit_order_lines where order_id = p_order and status <> 'cancelled'
$$ language sql stable;

-- Has this runner's kit been handed over already (expo order or old expo bag)?
create or replace function kit_reg_collected(p_reg uuid)
returns boolean as $$
  select exists (
    select 1 from kit_order_lines l join kit_orders o on o.id = l.order_id
    where l.registration_id = p_reg and l.status <> 'cancelled' and o.status = 'fulfilled'
  ) or exists (
    select 1 from kit_orders o where o.status = 'fulfilled' and o.bags_by_runner ? p_reg::text
  ) or exists (
    select 1 from kit_boxes b
    where b.registration_id = p_reg and b.kind = 'expo_bag' and b.status = 'collected'
  )
$$ language sql stable;

-- 0030's blocker, plus "nothing to collect" and bag-only orders.
create or replace function kit_order_blocker(p_reg uuid)
returns text as $$
declare
  r registrations;
  v_code text;
begin
  select * into r from registrations where id = p_reg;
  if not found then return 'Runner not found'; end if;
  if r.payment_status <> 'paid' then return r.full_name || ': not paid'; end if;
  if r.kit_channel = 'corporate' then
    return r.full_name || ': corporate runner, the kit goes via the company rep';
  end if;
  if not (r.kit_bib or r.kit_tshirt or r.kit_bag) then
    return r.full_name || ': nothing to collect (BIB, T-shirt and kit bag are all off)';
  end if;
  if kit_reg_collected(p_reg) then
    return r.full_name || ': kit already collected';
  end if;

  select o.code into v_code
  from kit_orders o
  where o.event_id = r.event_id and o.status in ('picking', 'ready')
    and (o.bags_by_runner ? p_reg::text
         or exists (select 1 from kit_order_lines l
                    where l.order_id = o.id and l.registration_id = p_reg and l.status <> 'cancelled'))
  limit 1;
  if v_code is not null then
    return r.full_name || ': already in open order ' || v_code;
  end if;
  return null;
end;
$$ language plpgsql stable;

-- ---------------------------------------------------------------------------
-- 4. Building and creating orders
-- ---------------------------------------------------------------------------
drop function if exists kit_build_lines(uuid, uuid, text);
-- The lines pickers fetch for one runner, from p_items (default: kit_default_items), and the
-- runner's bag count on the order.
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
    select p_order, p_reg, 'tshirt', s.size, 'TS-' || s.size, p_status, v_done
    from generate_series(1, s.qty);
  end loop;
  update kit_orders
  set bags_by_runner = bags_by_runner || jsonb_build_object(p_reg::text, coalesce((v_items->>'bags')::int, 0))
  where id = p_order;
end;
$$ language plpgsql;

-- One readiness rule: picking, nothing pending, no live special task. Answers whether it turned ready.
create or replace function kit_order_check_ready(p_order uuid, p_actor text default null)
returns boolean as $$
declare
  v_order kit_orders;
  v_label text;
begin
  update kit_orders o set status = 'ready', ready_at = now()
  where o.id = p_order and o.status = 'picking'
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

drop function if exists kit_create_order(uuid, uuid[], text, text);
-- 0037's kit_create_order, plus:
--   - p_items {registration id: items}: edited quantities, only for runners with a desk remark;
--   - bags_by_runner filled for every runner;
--   - a special task when a runner has an open special remark;
--   - "Nothing to collect" when ticks or edits leave nothing (a child-only order is still allowed);
--   - readiness through kit_order_check_ready.
create or replace function kit_create_order(
  p_event_id uuid, p_reg_ids uuid[], p_station text, p_admin text, p_items jsonb default null
) returns jsonb as $$
declare
  v_ids uuid[];
  v_multi boolean;
  v_block text;
  v_reg uuid;
  v_key text;
  v_hole kit_pigeonholes;
  v_order kit_orders;
  v_kind text;
  v_task uuid;
  v_tasks int := 0;
  v_items jsonb := '{}'::jsonb;
  v_it jsonb;
  v_count int := 0;
  v_special boolean;
  v_msg text;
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

  -- Edited quantities: only for runners of this order who have a desk remark.
  if p_items is not null then
    if jsonb_typeof(p_items) <> 'object' then
      return jsonb_build_object('ok', false, 'message', 'Bad item list');
    end if;
    for v_key in select jsonb_object_keys(p_items) loop
      if v_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         or not (v_key::uuid = any (v_ids)) then
        return jsonb_build_object('ok', false, 'message', 'Edited items for a runner who is not in this order');
      end if;
      if not exists (select 1 from registrations
                     where id = v_key::uuid and nullif(trim(coalesce(desk_remark, '')), '') is not null) then
        return jsonb_build_object('ok', false, 'message',
          (select full_name from registrations where id = v_key::uuid) || ' has no desk remark: the order can''t be edited');
      end if;
      v_msg := kit_check_items(v_key::uuid, p_items->v_key);
      if v_msg is not null then
        return jsonb_build_object('ok', false, 'message', v_msg);
      end if;
    end loop;
  end if;

  foreach v_reg in array v_ids loop
    v_it := coalesce(p_items->(v_reg::text), kit_default_items(v_reg));
    v_items := v_items || jsonb_build_object(v_reg::text, v_it);
    v_count := v_count + kit_items_count(v_it);
  end loop;
  v_special := exists (select 1 from registrations where id = any (v_ids)
                       and nullif(trim(coalesce(special_remark, '')), '') is not null
                       and special_remark_done_at is null);
  if v_count = 0 and not v_special
     and (p_items is not null
          or exists (select 1 from registrations where id = any (v_ids) and not (kit_bib and kit_tshirt and kit_bag))) then
    return jsonb_build_object('ok', false, 'message', 'Nothing to collect in this order');
  end if;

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
    perform kit_build_lines(v_order.id, v_reg, 'pending', v_items->(v_reg::text));
  end loop;

  for v_kind in select distinct kind from kit_order_lines where order_id = v_order.id order by 1 loop
    insert into kit_tasks (order_id, kind) values (v_order.id, v_kind) returning id into v_task;
    update kit_order_lines set task_id = v_task where order_id = v_order.id and kind = v_kind;
    v_tasks := v_tasks + 1;
  end loop;
  if v_special then
    insert into kit_tasks (order_id, kind) values (v_order.id, 'special');
    v_tasks := v_tasks + 1;
  end if;

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'order', v_order.code || ' ' || array_length(v_ids, 1) || ' runner(s) → ' || v_hole.label
    || case when p_items is not null then ' (edited)' else '' end
    || case when v_special then ' (special task)' else '' end, p_admin);

  -- Nothing to pick and no special task (a child runner alone, a bag-only runner): ready now.
  perform kit_order_check_ready(v_order.id, p_admin);
  perform kit_dispatch(p_event_id);

  return jsonb_build_object('ok', true, 'message', 'Order ' || v_order.code || ' → pigeonhole ' || v_hole.label,
    'orderId', v_order.id, 'code', v_order.code, 'crate', v_hole.label, 'tasks', v_tasks, 'special', v_special);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 5. Pickers: put away through the shared readiness rule; never offer a special task
-- ---------------------------------------------------------------------------
create or replace function kit_put_away(p_task uuid, p_crate text, p_email text)
returns jsonb as $$
declare
  v_task kit_tasks;
  v_order kit_orders;
  v_label text;
  v_ready boolean;
  v_special boolean;
begin
  select * into v_task from kit_tasks where id = p_task for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Task not found'); end if;
  if v_task.status = 'done' then
    return jsonb_build_object('ok', true, 'message', 'Already put away');
  end if;
  if v_task.status <> 'accepted'
     or (select email from kit_pickers where id = v_task.picker_id) is distinct from lower(trim(p_email)) then
    return jsonb_build_object('ok', false, 'message', 'Accept the task first');
  end if;

  select * into v_order from kit_orders where id = v_task.order_id for update;
  if v_order.status <> 'picking' then
    return jsonb_build_object('ok', false, 'message', 'Order is ' || v_order.status || ': stop');
  end if;
  select label into v_label from kit_pigeonholes where id = v_order.pigeonhole_id;
  if upper(trim(coalesce(p_crate, ''))) is distinct from upper(v_label) then
    return jsonb_build_object('ok', false, 'message', 'WRONG CRATE: this order goes in ' || v_label);
  end if;

  if exists (select 1 from kit_order_lines where task_id = p_task and status = 'pending' and picked_at is null) then
    return jsonb_build_object('ok', false, 'message', 'Pick every item first');
  end if;

  update kit_order_lines set status = 'done', done_at = now() where task_id = p_task and status = 'pending';
  update kit_tasks set status = 'done', done_at = now() where id = p_task;
  update kit_pickers set current_task_id = null, free_since = now() where id = v_task.picker_id;

  v_ready := kit_order_check_ready(v_order.id, p_email);
  v_special := exists (select 1 from kit_tasks where order_id = v_order.id and kind = 'special'
                       and status in ('queued', 'accepted'));

  perform kit_dispatch(v_order.event_id);
  return jsonb_build_object('ok', true,
    'message', case when v_ready then 'Put away: order READY'
                    when v_special then 'Put away: waiting on the special task'
                    else 'Put away' end,
    'orderReady', v_ready);
end;
$$ language plpgsql;

-- 0032's kit_dispatch with one change: special tasks are never offered.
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

  for t in
    select k.id, k.kind, k.queued_at, k.declined_by, k.declined_at
    from kit_tasks k join kit_orders o on o.id = k.order_id
    where o.event_id = p_event_id and k.status = 'queued' and o.status = 'picking'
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
-- 6. Handover: bags from bags_by_runner
-- ---------------------------------------------------------------------------
create or replace function kit_handover(
  p_event_id uuid, p_code text, p_bag_code text, p_bags int, p_runner_code text, p_admin text
) returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_bag text := upper(trim(coalesce(p_bag_code, '')));
  v_runner text := upper(trim(coalesce(p_runner_code, '')));
  v_order kit_orders;
  v_box text;
  v_bags int;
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
      'message', 'Order ' || v_order.code || ' is not ready yet: '
        || case when exists (select 1 from kit_tasks where order_id = v_order.id and kind = 'special'
                             and status in ('queued', 'accepted'))
                then 'waiting on the special task' else 'still being picked' end);
  end if;

  v_box := 'BAG-' || v_order.station;
  select coalesce(sum(value::text::int), 0) into v_bags from jsonb_each(v_order.bags_by_runner);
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
  -- An order with no lines and no bags (a child runner alone) has nobody to match: as before.
  if (v_bags > 0 or exists (select 1 from kit_order_lines where order_id = v_order.id and status <> 'cancelled'))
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
    raise exception 'kit_handover: fulfil refused %: %', v_order.code, v_res->>'message';
  end if;

  return jsonb_build_object('ok', true, 'result', 'done', 'message', 'Handed over ' || v_order.code,
    'code', v_order.code, 'bags', v_bags, 'bagsLeft', v_left,
    'registrationIds', to_jsonb(v_all));
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 7. Remarks
-- ---------------------------------------------------------------------------
-- After a special remark changed: add a special task to the runner's open order (a ready order goes
-- back to picking), or cancel one nobody needs any more.
create or replace function kit_special_remark_changed(p_reg uuid, p_admin text)
returns jsonb as $$
declare
  r registrations;
  v_order kit_orders;
  v_open boolean;
  v_live uuid;
  v_was_ready boolean;
begin
  select * into r from registrations where id = p_reg;
  select o.* into v_order
  from kit_orders o
  where o.event_id = r.event_id and o.status in ('picking', 'ready')
    and (o.bags_by_runner ? p_reg::text
         or exists (select 1 from kit_order_lines l
                    where l.order_id = o.id and l.registration_id = p_reg and l.status <> 'cancelled'))
  order by o.created_at desc limit 1
  for update of o;

  if not found then
    if nullif(trim(coalesce(r.special_remark, '')), '') is not null and kit_reg_collected(p_reg) then
      return jsonb_build_object('ok', true, 'message', 'Saved. Kit already collected: this remark won''t reach an order');
    end if;
    return jsonb_build_object('ok', true, 'message', 'Remarks saved');
  end if;

  v_open := exists (select 1 from registrations x
                    where x.id in (select kit_order_runners(v_order.id))
                      and nullif(trim(coalesce(x.special_remark, '')), '') is not null
                      and x.special_remark_done_at is null);
  select id into v_live from kit_tasks
  where order_id = v_order.id and kind = 'special' and status in ('queued', 'accepted') limit 1;

  if v_open and v_live is null then
    insert into kit_tasks (order_id, kind) values (v_order.id, 'special');
    v_was_ready := v_order.status = 'ready';
    if v_was_ready then
      update kit_orders set status = 'picking', ready_at = null where id = v_order.id;
    end if;
    insert into kit_log (event_id, action, detail, actor)
    values (v_order.event_id, 'special', 'added to ' || v_order.code, p_admin);
    return jsonb_build_object('ok', true, 'message', 'Saved. Special task added to order ' || v_order.code
      || case when v_was_ready then ' (it waits for the task again)' else '' end);
  elsif not v_open and v_live is not null then
    update kit_tasks set status = 'cancelled', taken_by = null, taken_at = null where id = v_live;
    perform kit_order_check_ready(v_order.id, p_admin);
    insert into kit_log (event_id, action, detail, actor)
    values (v_order.event_id, 'special', 'cancelled on ' || v_order.code, p_admin);
    return jsonb_build_object('ok', true, 'message', 'Saved. Special task on order ' || v_order.code || ' cancelled');
  end if;
  return jsonb_build_object('ok', true, 'message', 'Remarks saved');
end;
$$ language plpgsql;

-- Saves both remarks (empty = none). A changed special remark is reopened and reaches the open order.
create or replace function admin_set_remarks(p_reg uuid, p_special text, p_desk text, p_admin text)
returns jsonb as $$
declare
  r registrations;
  v_sp text := nullif(trim(coalesce(p_special, '')), '');
  v_dk text := nullif(trim(coalesce(p_desk, '')), '');
  v_sp_changed boolean;
  v_dk_changed boolean;
begin
  select * into r from registrations where id = p_reg for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Registration not found'); end if;
  if length(coalesce(v_sp, '')) > 500 or length(coalesce(v_dk, '')) > 500 then
    return jsonb_build_object('ok', false, 'message', 'A remark is at most 500 characters');
  end if;
  v_sp_changed := v_sp is distinct from r.special_remark;
  v_dk_changed := v_dk is distinct from r.desk_remark;
  if not v_sp_changed and not v_dk_changed then
    return jsonb_build_object('ok', true, 'message', 'No change');
  end if;

  update registrations set
    special_remark = v_sp,
    special_remark_set_by = case when v_sp_changed then p_admin else special_remark_set_by end,
    special_remark_set_at = case when v_sp_changed then now() else special_remark_set_at end,
    special_remark_done_by = case when v_sp_changed then null else special_remark_done_by end,
    special_remark_done_at = case when v_sp_changed then null else special_remark_done_at end,
    desk_remark = v_dk,
    desk_remark_set_by = case when v_dk_changed then p_admin else desk_remark_set_by end,
    desk_remark_set_at = case when v_dk_changed then now() else desk_remark_set_at end
  where id = p_reg;

  if v_sp_changed then
    return kit_special_remark_changed(p_reg, p_admin);
  end if;
  return jsonb_build_object('ok', true, 'message', 'Remarks saved');
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 8. Special tasks: take, release, done
-- ---------------------------------------------------------------------------
create or replace function kit_special_take(p_task uuid, p_email text)
returns jsonb as $$
declare
  v kit_tasks;
  v_email text := lower(trim(coalesce(p_email, '')));
begin
  select * into v from kit_tasks where id = p_task and kind = 'special' for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Special task not found'); end if;
  if v.status = 'accepted' and v.taken_by = v_email then
    return jsonb_build_object('ok', true, 'message', 'This task is yours');
  end if;
  if v.status = 'accepted' then
    return jsonb_build_object('ok', false, 'message', 'Already with ' || split_part(v.taken_by, '@', 1));
  end if;
  if v.status <> 'queued' then
    return jsonb_build_object('ok', false, 'message', 'This task is ' || v.status);
  end if;
  update kit_tasks set status = 'accepted', taken_by = v_email, taken_at = now(), accepted_at = now()
  where id = p_task;
  insert into kit_log (event_id, action, detail, actor)
  select o.event_id, 'special', 'taken on ' || o.code, v_email from kit_orders o where o.id = v.order_id;
  return jsonb_build_object('ok', true, 'message', 'This task is yours');
end;
$$ language plpgsql;

create or replace function kit_special_release(p_task uuid, p_email text, p_is_admin boolean default false)
returns jsonb as $$
declare
  v kit_tasks;
  v_email text := lower(trim(coalesce(p_email, '')));
begin
  select * into v from kit_tasks where id = p_task and kind = 'special' for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Special task not found'); end if;
  if v.status <> 'accepted' then
    return jsonb_build_object('ok', false, 'message', 'Nobody has this task');
  end if;
  if v.taken_by is distinct from v_email and not p_is_admin then
    return jsonb_build_object('ok', false, 'message', 'Only ' || split_part(v.taken_by, '@', 1) || ' or an admin can release it');
  end if;
  update kit_tasks set status = 'queued', taken_by = null, taken_at = null, accepted_at = null where id = p_task;
  insert into kit_log (event_id, action, detail, actor)
  select o.event_id, 'special', 'released on ' || o.code, v_email from kit_orders o where o.id = v.order_id;
  return jsonb_build_object('ok', true, 'message', 'Released');
end;
$$ language plpgsql;

create or replace function kit_special_done(p_task uuid, p_email text, p_is_admin boolean default false)
returns jsonb as $$
declare
  v kit_tasks;
  v_order kit_orders;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_ready boolean;
begin
  select * into v from kit_tasks where id = p_task and kind = 'special' for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Special task not found'); end if;
  if v.status = 'done' then return jsonb_build_object('ok', true, 'message', 'Already done'); end if;
  if v.status = 'cancelled' then return jsonb_build_object('ok', false, 'message', 'This task was cancelled'); end if;
  if not p_is_admin and (v.status <> 'accepted' or v.taken_by is distinct from v_email) then
    return jsonb_build_object('ok', false, 'message', 'Take the task first');
  end if;
  select * into v_order from kit_orders where id = v.order_id for update;

  update kit_tasks set status = 'done', done_at = now(), taken_by = coalesce(taken_by, v_email),
    taken_at = coalesce(taken_at, now())
  where id = p_task;
  update registrations set special_remark_done_by = v_email, special_remark_done_at = now()
  where id in (select kit_order_runners(v_order.id))
    and nullif(trim(coalesce(special_remark, '')), '') is not null and special_remark_done_at is null;

  v_ready := kit_order_check_ready(v_order.id, v_email);
  insert into kit_log (event_id, action, detail, actor)
  values (v_order.event_id, 'special', 'done on ' || v_order.code, v_email);
  return jsonb_build_object('ok', true, 'orderReady', v_ready,
    'message', 'Done' || case when v_ready then ': order ' || v_order.code || ' READY' else '' end);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 9. Editing an open order (super user holding its special task, or an admin)
-- ---------------------------------------------------------------------------
-- p_items {registration id: {bib, tshirt: {SIZE: qty}, bags}} for the runners to change. Added
-- T-shirts / BIB are fetched by the super user: recorded as picked and done on the special task (a
-- T-shirt counts its size box down). Removed ones: lines not yet picked are cancelled first, then
-- picked ones (the super user takes them out; a T-shirt goes back on the box count). A picker task
-- left with no lines is cancelled and its picker freed.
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
          values (p_order, v_task.id, v_reg, 'tshirt', v_size, 'TS-' || v_size, 'pending')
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

      -- Bags
      update kit_orders
      set bags_by_runner = bags_by_runner || jsonb_build_object(v_key, coalesce((v_it->>'bags')::int, 0))
      where id = p_order;
    end loop;

    if not exists (select 1 from kit_order_lines where order_id = p_order and status <> 'cancelled')
       and (select coalesce(sum(value::text::int), 0) from kit_orders o, jsonb_each(o.bags_by_runner)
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

-- ---------------------------------------------------------------------------
-- 10. Lock the functions down to the service role
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'admin_other_category(uuid)',
    'set_bib_number()',
    'kit_bib_bin(uuid)',
    'kit_default_items(uuid)',
    'kit_check_items(uuid, jsonb)',
    'kit_items_count(jsonb)',
    'kit_order_runners(uuid)',
    'kit_reg_collected(uuid)',
    'kit_order_blocker(uuid)',
    'kit_build_lines(uuid, uuid, text, jsonb)',
    'kit_order_check_ready(uuid, text)',
    'kit_create_order(uuid, uuid[], text, text, jsonb)',
    'kit_put_away(uuid, text, text)',
    'kit_dispatch(uuid)',
    'kit_handover(uuid, text, text, int, text, text)',
    'kit_special_remark_changed(uuid, text)',
    'admin_set_remarks(uuid, text, text, text)',
    'kit_special_take(uuid, text)',
    'kit_special_release(uuid, text, boolean)',
    'kit_special_done(uuid, text, boolean)',
    'kit_order_edit(uuid, jsonb, text, boolean)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
