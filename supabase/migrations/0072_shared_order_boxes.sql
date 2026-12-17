-- 0072 Shared order boxes (17 Dec 2026).
--
-- A corporate order makes one task per item (T-shirt, BIB, bottle, bag, napkin, bib clips), and each task packed into
-- its own order boxes. There is one standard box size, so a small order closed one half-empty box per item: Health
-- Potli (O-0082, 24 runners) would take 6 boxes where 2 hold it all. Now a task can put its item into a box of the same
-- order that another task started.
--
--   kit_corp_box_take   new. The picker scans the label of a box of this order: one another picker is filling, a closed
--                       or packed one, or one waiting in the order's zone. Not one handed over, nor a whole stock box.
--                       It becomes this task's open box, label checked, and this item goes in with what is there.
--                       - Its manifest stops counting: closing prints a new one that lists everything in the box.
--                       - A box taken from a zone leaves it, and is dropped again when it is closed.
--                       - This task's own open box, if still empty, is cancelled (its label is thrown away). Any other
--                         unfinished box of this task must be closed first, as for New box.
--                       - The task the box came from is finished if that was all it had to do (kit_corp_task_finish:
--                         its item all packed, no box of its own left unfinished), so its picker gets the next task.
--                       - A box with a task that waits for a picker (released) can't move, unless it is in a zone.
--   kit_corp_undo       0065's, undoing the last line of this task's item only: a box can hold other items now.
--   kit_corp_box_leave  new. A picker whose item is all packed leaves their open box for the next item: the box stays
--                       open with no task, and their task is done (once their packed boxes are dropped). Refused for
--                       the last unfinished task of the order: it closes the box.
--   kit_corp_box_new    0063's, refused while a box of the order is left open: the next picker adds to it first.
--   kit_corp_task_finish 0047's: the last unfinished task of an order doesn't finish while a box of the order is left
--                       open (it takes the box and closes it), so an order is never ready with an open box.
--   kit_corp_drop       0047's: a box left open is refused in words (it named no task), and a drop that can't finish
--                       the task because of a box left open says so.
--
-- A box left open has task_id null and status open; kit_corp_box_take takes it like any other.
--
-- Unchanged: at most one unfinished (open or closed) box per task; nothing packed beyond what is due; a task is done
-- when its item is all packed and every box it holds is dropped; the order is ready when every task is done; the
-- handover desk and the manifests already list each box line by line. Safe to re-run.

begin;

create or replace function kit_corp_box_take(p_task uuid, p_box text, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_task kit_tasks;
  v_order kit_orders;
  v_code text := upper(trim(coalesce(p_box, '')));
  v_box kit_boxes;
  v_mine kit_boxes;
  v_from uuid;
  v_old kit_tasks;
  v_zone text;
  v_manifest boolean;
  v_void text := '';
  v_in text;
  v_done boolean := false;
begin
  v_msg := kit_corp_check(p_task, p_email);                               -- locks this task
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_task from kit_tasks where id = p_task;
  select * into v_order from kit_orders where id = v_task.order_id;

  select * into v_box from kit_boxes where event_id = v_order.event_id and code = v_code and kind = 'order_box';
  if not found or v_box.order_id is distinct from v_order.id then
    return kit_corp_no(v_code || ' isn''t a box of this order');
  end if;

  -- The task the box is with, then the box: the order the packing functions lock them in.
  v_from := v_box.task_id;
  if v_from is not null and v_from <> p_task then
    select * into v_old from kit_tasks where id = v_from for update;
  end if;
  select * into v_box from kit_boxes where id = v_box.id for update;
  if v_box.task_id is distinct from v_from then
    return kit_corp_no(v_box.code || ' just moved to another picker: scan it again');
  end if;

  if v_box.task_id = p_task and v_box.status = 'open' then
    return jsonb_build_object('ok', true, 'box', jsonb_build_object('code', v_box.code, 'no', v_box.box_no),
      'message', v_box.code || ' is already your open box');
  end if;
  if v_box.status in ('handed_over', 'collected') then
    return kit_corp_no(v_box.code || ' is already handed over');
  end if;
  if exists (select 1 from kit_box_lines where box_id = v_box.id and how = 'whole') then
    return kit_corp_no(v_box.code || ' is a whole stock box: nothing more goes in');
  end if;
  if v_old.id is not null and v_old.status not in ('accepted', 'done') and v_box.status <> 'staged' then
    return kit_corp_no(v_box.code || ' is with the ' || kit_inv_item_name(v_old.kind)
      || ' task, which waits for a picker: it can''t move now');
  end if;

  -- This task's own unfinished box: an empty open one is cancelled, anything else must be closed first.
  select * into v_mine from kit_boxes
  where task_id = p_task and status in ('open', 'closed') and id <> v_box.id
  order by box_no desc limit 1 for update;
  if found then
    if v_mine.status <> 'open' or exists (select 1 from kit_box_lines where box_id = v_mine.id) then
      return kit_corp_no('Box ' || v_mine.box_no || ' (' || v_mine.code || ') isn''t finished: close it first');
    end if;
    delete from kit_boxes where id = v_mine.id;
    insert into kit_log (event_id, box_code, action, detail, actor)
    values (v_order.event_id, v_mine.code, 'box-cancel',
      v_order.code || ' box ' || v_mine.box_no || ', empty: ' || v_box.code || ' used instead', p_email);
    v_void := v_mine.code || ' is cancelled: throw its label away. ';
  end if;

  select code into v_zone from kit_zones where id = v_box.zone_id and v_box.status = 'staged';
  v_manifest := exists (select 1 from kit_manifests where box_id = v_box.id and current);
  update kit_manifests set current = false where box_id = v_box.id and current;
  update kit_boxes
  set task_id = p_task, status = 'open', label_checked_at = now(), source_id = null,
      ready_at = null, packed_by = null, packed_at = null, zone_id = null, staged_at = null, staged_by = null
  where id = v_box.id;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (v_order.event_id, v_box.code, 'box-take',
    v_order.code || ' box ' || v_box.box_no || ' to the ' || kit_inv_item_name(v_task.kind) || ' task'
    || case when v_old.id is not null then ' from the ' || kit_inv_item_name(v_old.kind) || ' task' else '' end
    || coalesce(' (taken from ' || v_zone || ')', ''), p_email);

  if v_old.id is not null and v_old.status = 'accepted' then
    v_done := kit_corp_task_finish(v_old.id, p_email);
  end if;

  select string_agg(kit_corp_what(x.item, x.size, x.q), ', '
           order by array_position(array['tshirt', 'bib', 'superhero', 'bottle', 'bag', 'napkin', 'clip'], x.item),
                    kit_size_rank(x.size))
  into v_in
  from (select item, size, sum(qty) as q from kit_box_lines where box_id = v_box.id group by item, size) x;

  return jsonb_build_object('ok', true, 'box', jsonb_build_object('code', v_box.code, 'no', v_box.box_no),
    'taskDone', v_done,
    'message', v_void || 'Box ' || v_box.box_no || ' (' || v_box.code || ') is yours now'
      || coalesce(' with ' || v_in || ' in it', ', empty')
      || case when v_zone is not null then ', taken from ' || v_zone else '' end || '.'
      || case when v_manifest then ' Take its old manifest out: closing prints a new one.' else '' end
      || case when v_done then ' The ' || kit_inv_item_name(v_old.kind) || ' task is done.' else '' end);
end;
$$ language plpgsql;

-- 0065's kit_corp_undo, undoing the last line of this task's item only (0072: a box can hold other items).
create or replace function kit_corp_undo(p_task uuid, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_kind text;
  v_box kit_boxes;
  v_line kit_box_lines;
  v_code text;
begin
  v_msg := kit_corp_check(p_task, p_email);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select kind into v_kind from kit_tasks where id = p_task;
  select * into v_box from kit_boxes where task_id = p_task and status = 'open' order by box_no desc limit 1 for update;
  if found then
    select * into v_line from kit_box_lines where box_id = v_box.id and item = v_kind order by id desc limit 1;
  end if;
  if v_line.id is null then
    if v_box.id is not null and exists (select 1 from kit_box_lines where box_id = v_box.id) then
      return kit_corp_no('No ' || kit_inv_item_name(v_kind) || ' to undo in this box: the rest is other items');
    end if;
    return kit_corp_no('Nothing to undo in this box');
  end if;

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

-- The order's first box left open for the next item (kit_corp_box_leave), if any.
create or replace function kit_corp_left_open(p_order uuid) returns kit_boxes as $$
  select * from kit_boxes where order_id = p_order and task_id is null and status = 'open' order by box_no limit 1
$$ language sql stable;

-- 0072: the picker's item is all packed; the open box stays open for the next item and the task is done.
create or replace function kit_corp_box_leave(p_task uuid, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_task kit_tasks;
  v_order kit_orders;
  v_box kit_boxes;
  v_left int;
  v_done boolean;
begin
  v_msg := kit_corp_check(p_task, p_email);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_task from kit_tasks where id = p_task;
  select * into v_order from kit_orders where id = v_task.order_id;
  select * into v_box from kit_boxes where task_id = p_task and status = 'open' order by box_no desc limit 1 for update;
  if not found then return kit_corp_no('No open box to leave'); end if;
  if v_box.label_checked_at is null then return kit_corp_no('Scan the box label first'); end if;
  if not exists (select 1 from kit_box_lines where box_id = v_box.id) then
    return kit_corp_no('Nothing in this box yet');
  end if;
  if exists (select 1 from kit_box_lines where box_id = v_box.id and how = 'whole') then
    return kit_corp_no('The box holds a whole stock box: close it');
  end if;
  v_left := kit_corp_due(v_order.id, v_task.kind, null) - kit_corp_packed(v_order.id, v_task.kind, null);
  if v_left > 0 then
    return kit_corp_no(kit_corp_what(v_task.kind, null, v_left) || ' still to pack: pack them first, or close the box');
  end if;
  if not exists (select 1 from kit_tasks k where k.order_id = v_order.id and k.id <> p_task
                 and k.status not in ('done', 'cancelled')) then
    return kit_corp_no('Yours is the last item of this order: close the box');
  end if;

  update kit_boxes set task_id = null, source_id = null where id = v_box.id;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (v_order.event_id, v_box.code, 'box-leave',
    v_order.code || ' box ' || v_box.box_no || ' left open by the ' || kit_inv_item_name(v_task.kind) || ' task', p_email);
  v_done := kit_corp_task_finish(p_task, p_email);
  return jsonb_build_object('ok', true, 'result', case when v_done then 'task_done' else 'left' end,
    'box', jsonb_build_object('code', v_box.code, 'no', v_box.box_no),
    'message', 'Box ' || v_box.box_no || ' (' || v_box.code || ') is left open for the next item'
      || case when v_done then '. Task done: ' || kit_inv_item_name(v_task.kind) || ' for ' || v_order.kit_group
              else ': drop your packed boxes to finish' end);
end;
$$ language plpgsql;

-- 0063's kit_corp_box_new, refused while a box of the order is left open (0072): the next picker adds to it first.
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
  v_box := kit_corp_left_open(v_order.id);
  if v_box.id is not null then
    return kit_corp_no('Box ' || v_box.box_no || ' (' || v_box.code
      || ') is left open for the next item: add to it first (Add to a box, then scan its label)');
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

-- 0047's kit_corp_task_finish. 0072: the last unfinished task of the order doesn't finish while a box of the order is
-- left open: nothing else would close it.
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
  if (kit_corp_left_open(v_order.id)).id is not null
     and not exists (select 1 from kit_tasks k where k.order_id = v_order.id and k.id <> p_task
                     and k.status not in ('done', 'cancelled')) then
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

-- 0047's kit_corp_drop. 0072: a box left open is refused in words, and a drop that can't finish the task because a box
-- of the order is left open (this is the last item) says to take that box and close it.
create or replace function kit_corp_drop(p_task uuid, p_zone text, p_box text, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_task kit_tasks;
  v_order kit_orders;
  v_zone kit_zones;
  v_box kit_boxes;
  v_open kit_boxes;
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
  if v_box.task_id is null then
    return kit_corp_no(v_box.code || ' is left open for the next item: it isn''t packed yet');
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
  v_open := kit_corp_left_open(v_order.id);
  if v_open.id is not null
     and kit_corp_packed(v_order.id, v_task.kind, null) >= kit_corp_due(v_order.id, v_task.kind, null)
     and not exists (select 1 from kit_boxes where task_id = p_task and status in ('open', 'closed', 'ready')) then
    return jsonb_build_object('ok', true, 'result', 'take_left', 'message', v_box.code || ' dropped in ' || v_zone.code
      || '. Box ' || v_open.box_no || ' (' || v_open.code || ') is left open and yours is the last item: take it and close it');
  end if;
  return jsonb_build_object('ok', true, 'result', 'dropped', 'message', v_box.code || ' dropped in ' || v_zone.code);
end;
$$ language plpgsql;

-- Rights: service role only, like every kit function. (create or replace keeps the rights of the functions it replaces.)
do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_corp_box_take(uuid, text, text)',
    'kit_corp_box_leave(uuid, text)',
    'kit_corp_left_open(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
