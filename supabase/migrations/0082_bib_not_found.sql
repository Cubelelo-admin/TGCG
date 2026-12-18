-- 0082 BIB not found (18 Dec 2026).
--
-- A picker who can't find a runner's BIB says so on the task (BIB not found) instead of giving the task back (it would
-- only go to the next picker) or flagging the file empty (restock would refill the whole file). The BIB's line is set
-- aside as missing; the picker carries on with the task's other BIBs, or is free when there are none. The order is held:
-- it doesn't turn Ready, and the desk shows "BIB … not found: send the runner to the support desk". The desk then
-- cancels the order (the support desk sorts the BIB out), or, when the BIB turns up, taps Pick again: a new BIB task.
--
--   kit_order_lines.missing_at / missing_by   set = this BIB wasn't found (the line is cancelled).
--   kit_bib_missing(task, line, email)        the picker's report.
--   kit_bib_retry(order, admin)               Pick again: the missing BIBs go back to pending, in a new queued task.
--   kit_order_check_ready                     0037's, and not while a BIB is missing.
--
-- Safe to re-run.

begin;

alter table kit_order_lines add column if not exists missing_at timestamptz;
alter table kit_order_lines add column if not exists missing_by text;

-- 0037's kit_order_check_ready: not Ready while a BIB of the order is missing (0082).
create or replace function kit_order_check_ready(p_order uuid, p_actor text default null)
returns boolean as $$
declare
  v_order kit_orders;
  v_label text;
begin
  update kit_orders o set status = 'ready', ready_at = now()
  where o.id = p_order and o.status = 'picking' and o.kind = 'expo'
    and not exists (select 1 from kit_order_lines l where l.order_id = p_order and l.status = 'pending')
    and not exists (select 1 from kit_order_lines l where l.order_id = p_order and l.missing_at is not null)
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

create or replace function kit_bib_missing(p_task uuid, p_line uuid, p_email text)
returns jsonb as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_task kit_tasks;
  v_order kit_orders;
  v_line kit_order_lines;
  v_bib text;
  v_done boolean := false;
begin
  select * into v_task from kit_tasks where id = p_task for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Task not found'); end if;
  if v_task.status <> 'accepted'
     or (select email from kit_pickers where id = v_task.picker_id) is distinct from v_email then
    return jsonb_build_object('ok', false, 'message', 'Accept the task first');
  end if;
  if v_task.kind not in ('bib', 'superhero') then
    return jsonb_build_object('ok', false, 'message', 'Only a BIB task can report a BIB not found');
  end if;
  select * into v_order from kit_orders where id = v_task.order_id for update;
  if v_order.kind <> 'expo' or v_order.status <> 'picking' then
    return jsonb_build_object('ok', false, 'message', 'Order is ' || v_order.status || ': stop');
  end if;
  select * into v_line from kit_order_lines
  where id = p_line and task_id = p_task and kind in ('bib', 'superhero') and status = 'pending' and picked_at is null
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'That BIB isn''t waiting in this task: it may be picked already');
  end if;
  select case when v_line.kind = 'superhero' then 'SUPERHERO BIB' else 'BIB ' || coalesce(r.bib_number, '?') end
  into v_bib from registrations r where r.id = v_line.registration_id;

  update kit_order_lines set status = 'cancelled', missing_at = now(), missing_by = v_email where id = v_line.id;

  -- Nothing left to pick or drop: the task is over and the picker is free.
  if not exists (select 1 from kit_order_lines where task_id = p_task and status = 'pending') then
    update kit_tasks set status = 'done', done_at = now() where id = p_task;
    update kit_pickers set current_task_id = null, free_since = now() where id = v_task.picker_id;
    v_done := true;
  end if;

  insert into kit_log (event_id, action, detail, actor)
  values (v_order.event_id, 'exception',
          'BIB not found: ' || v_bib || ' for ' || v_order.code || ' (' || coalesce(v_line.bin_code, '?') || ')', v_email);
  if v_done then perform kit_dispatch(v_order.event_id); end if;

  return jsonb_build_object('ok', true, 'taskDone', v_done,
    'message', v_bib || ' reported not found: the desk will send the runner to the support desk'
      || case when v_done then '' else '. Carry on with the rest' end);
end;
$$ language plpgsql;

create or replace function kit_bib_retry(p_order uuid, p_admin text)
returns jsonb as $$
declare
  v_order kit_orders;
  v_kind text;
  v_task uuid;
  v_n int := 0;
  v_k int;
begin
  select * into v_order from kit_orders where id = p_order for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Order not found'); end if;
  if v_order.kind <> 'expo' or v_order.status <> 'picking' then
    return jsonb_build_object('ok', false, 'message', 'Order is ' || v_order.status);
  end if;
  for v_kind in
    select distinct kind from kit_order_lines where order_id = p_order and missing_at is not null and status = 'cancelled'
  loop
    insert into kit_tasks (order_id, kind) values (p_order, v_kind) returning id into v_task;
    update kit_order_lines set status = 'pending', missing_at = null, missing_by = null, task_id = v_task
    where order_id = p_order and kind = v_kind and missing_at is not null and status = 'cancelled';
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end loop;
  if v_n = 0 then return jsonb_build_object('ok', false, 'message', 'No BIB of ' || v_order.code || ' is missing'); end if;

  insert into kit_log (event_id, action, detail, actor)
  values (v_order.event_id, 'exception', 'BIB pick again: ' || v_order.code || ' (' || v_n || ')', p_admin);
  perform kit_dispatch(v_order.event_id);
  return jsonb_build_object('ok', true, 'message',
    'Pick again: ' || v_n || case when v_n = 1 then ' BIB' else ' BIBs' end || ' of ' || v_order.code || ' back in the queue');
end;
$$ language plpgsql;

revoke all on function kit_bib_missing(uuid, uuid, text) from public, anon, authenticated;
revoke all on function kit_bib_retry(uuid, text) from public, anon, authenticated;
grant execute on function kit_bib_missing(uuid, uuid, text) to service_role;
grant execute on function kit_bib_retry(uuid, text) to service_role;

commit;
