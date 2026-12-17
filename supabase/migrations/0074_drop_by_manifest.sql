-- 0074 Drop by manifest (17 Dec 2026).
--
-- At the drop the picker scans the zone, then each box as it goes down: until now its label (CB-…). Every manifest is
-- one box's, and it is stuck on that box, so its code (MF-…) now stands for the box too: whichever of the two is easier
-- to reach. Only the box's newest manifest: an old one (the box was reopened and closed again, or corrected, as CB-3 on
-- 17 Dec) is refused, naming the newest and the box label, as the check after closing refuses it.
--
--   kit_corp_drop   0073's, with a manifest code turned into its box's code first. The answer names the box.
--
-- Unchanged: the zone first (any free zone, or one the order holds); a box goes in only once packed (closed and its
-- manifest checked), and only by its own task's picker. Safe to re-run.

begin;

create or replace function kit_corp_drop(p_task uuid, p_zone text, p_box text, p_email text) returns jsonb as $$
declare
  v_msg text;
  v_task kit_tasks;
  v_order kit_orders;
  v_zone kit_zones;
  v_box kit_boxes;
  v_open kit_boxes;
  v_man kit_manifests;
  v_newest text;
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

  -- 0074: a manifest stands for its box: the box's newest manifest only.
  if v_bcode ~ '^MF-[1-9]\d*$' then
    select m.* into v_man from kit_manifests m join kit_boxes b on b.id = m.box_id
    where m.code = v_bcode and b.event_id = v_order.event_id;
    if not found then
      return kit_corp_no(v_bcode || ' isn''t a manifest of this event: scan the box label');
    end if;
    select code into v_bcode from kit_boxes where id = v_man.box_id;
    if not v_man.current then
      select code into v_newest from kit_manifests where box_id = v_man.box_id and current;
      return kit_corp_no(v_man.code || ' is an old manifest: scan the newest one ('
        || coalesce(v_newest, 'none yet') || ') or the box label (' || v_bcode || ')');
    end if;
  end if;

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

-- Rights: service role only, like every kit function (create or replace keeps them; set again to be sure).
revoke execute on function kit_corp_drop(uuid, text, text, text) from public, anon, authenticated;
grant execute on function kit_corp_drop(uuid, text, text, text) to service_role;

commit;
