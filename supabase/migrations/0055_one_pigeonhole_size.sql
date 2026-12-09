-- 0055: One pigeonhole size (9 Dec 2026, the user's change of plan).
--
-- Until now each desk had small pigeonholes (one runner) and one large one (a group): kit_setup_desks made
-- <desk>1..<desk>N small + <desk>(N+1) large, and kit_create_order sent a group only to a large one. The pigeonholes
-- at the expo are all one size and take any order, single or group. So:
--   1. kit_pigeonholes.size stays (old rows, old tests) but means nothing now: every row becomes 'large' (the size that
--      took any order before), and a new row defaults to it.
--   2. kit_setup_desks(event, desks, p_holes, admin): <desk>1..<desk>p_holes, 1 to 30 per desk. Raising the number
--      adds the new ones; lowering it retires the highest (a busy one keeps its order until handover, as before).
--      The parameter was p_small: the function is dropped and made again with the same argument types.
--   3. kit_create_order: 0038's with one change: the first free pigeonhole of the desk by number (A1, A2 … A10),
--      whatever the order's size. "No free pigeonhole at A" for a single or a group alike.
--
-- Frozen tests that assumed small and large fail there by design from 0055 on (checked on PGlite, 9 Dec):
--   0030 and 0035 make TST-S1/S2 + TST-L1 by hand: a single order now takes TST-L1 (first by name), and every check
--     that follows the expected pigeonhole fails with it (7 more in 0030, 13 more in 0035);
--   0037: "4 pigeonholes added" and "TQ1-TQ3 small, TQ4 large" (3 per desk now makes 3);
--   0051: "QR: another pigeonhole (0035)" scans TX5, which 4 per desk no longer makes;
--   0053: stops at "cannot run": it sets up 4 per desk and needs 5 orders at TY.
-- With 5 per desk in place of 4, 0051 and 0053 report 0 failed after 0055. 0055's test checks the single size.
-- 0001-0054 are not edited (functions are replaced here). Safe to re-run.

begin;

-- ---------------------------------------------------------------------------
-- 1. One size
-- ---------------------------------------------------------------------------
update kit_pigeonholes set size = 'large' where size <> 'large';
alter table kit_pigeonholes alter column size set default 'large';
comment on column kit_pigeonholes.size is 'Unused since 0055: every pigeonhole takes any order (always large).';

-- ---------------------------------------------------------------------------
-- 2. Desks: one number of pigeonholes per desk
-- ---------------------------------------------------------------------------
-- Per desk: <desk>1..<desk>p_holes, e.g. A1-A6. Every other pigeonhole of the event is retired (a busy one keeps its
-- order until handover, it just never gets a new one). Then the stock boxes are seeded. Safe to run again.
drop function if exists kit_setup_desks(uuid, text[], int, text);
create function kit_setup_desks(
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
    if s !~ '^[A-Z]{1,3}$' then
      return jsonb_build_object('ok', false, 'message', 'Desk names are 1 to 3 letters: ' || s);
    end if;
    for i in 1..p_holes loop
      insert into kit_pigeonholes (event_id, station, size, label)
      values (p_event_id, s, 'large', s || i)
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

-- ---------------------------------------------------------------------------
-- 3. Orders: any free pigeonhole of the desk
-- ---------------------------------------------------------------------------
-- 0038's kit_create_order; only the pigeonhole pick and its message changed.
create or replace function kit_create_order(
  p_event_id uuid, p_reg_ids uuid[], p_station text, p_admin text, p_items jsonb default null
) returns jsonb as $$
declare
  v_ids uuid[];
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
  order by length(label), label  -- by number: A2 before A10
  limit 1
  for update skip locked;
  if not found then
    return jsonb_build_object('ok', false, 'message',
      'No free pigeonhole at ' || upper(trim(p_station)) || ': wait for one to be handed over');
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
-- 4. Lock the functions down to the service role
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'kit_setup_desks(uuid, text[], int, text)',
    'kit_create_order(uuid, uuid[], text, text, jsonb)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
