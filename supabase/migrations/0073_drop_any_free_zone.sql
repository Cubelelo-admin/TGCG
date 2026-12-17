-- 0073 Drop into any free zone (17 Dec 2026).
--
-- Until now an order took one zone when its picker tapped Drop boxes (kit_corp_zone), and "ZA-1 is full" took the next
-- free one (kit_corp_zone_full) while the old one stayed with the order. On 17 Dec a picker tapped it three times and
-- Health Potli (O-0082) held ZA-1 to ZA-4 with nothing in them, and the drop then took only the last one. Now the picker
-- puts the packed boxes in any free zone, or one their order already has boxes in: they scan its label, then each box.
--
--   kit_corp_zone_free    a zone is free when no box waits in it (was: and no order being picked holds it).
--   kit_corp_zone_refusal new: why this order's boxes can't go in a zone (not a zone, another order's boxes in it), or
--                         null when they can.
--   kit_corp_zone_check   new: the zone label scanned on the drop screen, answered at once (nothing is taken yet).
--   kit_corp_drop         0072's, with the zone scanned instead of the order's zone: the first box dropped in a free
--                         zone takes it for the order (kit_zones.order_id, logged zone-take). An order can have boxes in
--                         several zones.
--   kit_corp_zone         0047's, no longer takes a zone: kept for a phone still on the old page until it reloads.
--   kit_corp_zone_full    0047's, now a refusal that says to use any free zone (the button is gone; the old page).
--
-- Unchanged: a box goes in a zone only once packed (closed and its manifest checked); a task is done when its item is
-- all packed and its boxes are dropped; the handover desk finds the boxes by the zone each one waits in. Safe to re-run.

begin;

-- A zone is free when no box waits in it. (null for an unknown zone, as before.)
create or replace function kit_corp_zone_free(p_zone uuid) returns boolean as $$
  select not exists (select 1 from kit_boxes b where b.zone_id = z.id and b.status = 'staged')
  from kit_zones z where z.id = p_zone
$$ language sql stable;

-- Why the order's boxes can't go in the zone with this code, or null when they can: a free zone, or one the order
-- holds (its boxes wait there, or it took it).
create or replace function kit_corp_zone_refusal(p_order uuid, p_code text) returns text as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_event uuid;
  v_zone kit_zones;
begin
  select event_id into v_event from kit_orders where id = p_order;
  select * into v_zone from kit_zones where event_id = v_event and code = v_code;
  if not found then
    if kit_code_kind(v_code) = 'zone' then return v_code || ' isn''t a zone of this event: scan another zone'; end if;
    return 'Scan the label of a free zone (ZA-…), then each box';
  end if;
  if v_zone.order_id = p_order or kit_corp_zone_free(v_zone.id) then return null; end if;
  return v_zone.code || ' has another order''s boxes: put yours in a free zone';
end;
$$ language plpgsql stable;

-- The zone label scanned on the drop screen: can this order's boxes go there? Answered at once; the first box dropped
-- takes it.
create or replace function kit_corp_zone_check(p_task uuid, p_zone text, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_task kit_tasks;
  v_code text := upper(trim(coalesce(p_zone, '')));
begin
  v_msg := kit_corp_check(p_task, p_email);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  select * into v_task from kit_tasks where id = p_task;
  v_msg := kit_corp_zone_refusal(v_task.order_id, v_code);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  return jsonb_build_object('ok', true, 'zone', v_code, 'message', v_code || ': now scan each box as you put it down');
end;
$$ language plpgsql;

-- 0072's kit_corp_drop. 0073: the zone is the one scanned: one the order holds, or a free one, which the drop takes.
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
  -- The zone first, locked: two orders dropping into the same free zone take turns, and the second is refused.
  select * into v_zone from kit_zones where event_id = v_order.event_id and code = v_zcode for update;
  v_msg := kit_corp_zone_refusal(v_order.id, v_zcode);
  if v_msg is not null then return kit_corp_no(v_msg); end if;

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

  if v_zone.order_id is distinct from v_order.id then
    update kit_zones set order_id = v_order.id, assigned_at = clock_timestamp() where id = v_zone.id;
    insert into kit_log (event_id, box_code, action, detail, actor)
    values (v_order.event_id, v_zone.code, 'zone-take', v_order.code, p_email);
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

-- 0047's kit_corp_zone, taking no zone now (the drop does): the old page calls it on Drop boxes.
create or replace function kit_corp_zone(p_task uuid, p_email text) returns jsonb as $$
declare
  v_msg text;
begin
  v_msg := kit_corp_check(p_task, p_email);
  if v_msg is not null then return kit_corp_no(v_msg); end if;
  return jsonb_build_object('ok', true, 'zone', null,
    'message', 'Put the boxes in any free zone: scan its label, then each box');
end;
$$ language plpgsql;

-- 0047's kit_corp_zone_full: no zone fills up an order now, so the old page's button only says what to do.
create or replace function kit_corp_zone_full(p_task uuid, p_email text) returns jsonb as $$
begin
  return kit_corp_no('Put the boxes in any free zone: scan its label, then each box');
end;
$$ language plpgsql;

-- Rights: service role only, like every kit function. (create or replace keeps the rights of the functions it replaces.)
do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_corp_zone_refusal(uuid, text)',
    'kit_corp_zone_check(uuid, text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
