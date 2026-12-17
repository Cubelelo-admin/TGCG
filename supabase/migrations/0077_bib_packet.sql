-- 0077 Corporate BIB packet (17 Dec 2026).
--
-- Every company's BIBs were grouped by hand before the expo, not filed, so no picker packs them from BIB files. An
-- admin prints a BIB packet label from the order on the Corporate page instead: one order box holding the order's BIBs
-- still to pack (its runners' BIB numbers, as runs) and its SUPERHERO BIBs still to pack. The box goes straight to the
-- handover (staged, in no zone): the desk scans it out with the order's other boxes, and the handover summary lists it.
-- The order's BIB and SUPERHERO BIB tasks are done; the order is ready when nothing else is left.
--
--   kit_corp_bib_packet  new: the packet, its label sent to the print station, the tasks done, logged.
--
-- Refused: an order not open; a picker packing its BIBs now (they finish or release first); nothing left to pack; the
-- BIB numbers not packed don't match the BIBs due (a runner without a BIB number, say). Safe to re-run.

begin;

create or replace function kit_corp_bib_packet(p_order uuid, p_station text, p_admin text) returns jsonb as $$
declare
  v_order kit_orders;
  v_station text := upper(trim(coalesce(p_station, '')));
  v_busy record;
  v_bib_left int;
  v_hero_left int;
  v_bibs int;
  v_no int;
  v_code text;
  v_box uuid;
  v_task uuid;
  v_send jsonb;
  v_what text;
  t record;
begin
  select * into v_order from kit_orders where id = p_order and kind = 'corporate' for update;
  if not found then return kit_corp_no('Order not found'); end if;
  if v_order.status not in ('picking', 'ready') then
    return kit_corp_no(v_order.code || ' is ' || case v_order.status when 'fulfilled' then 'already handed over' else v_order.status end);
  end if;
  if not exists (select 1 from kit_print_stations where event_id = v_order.event_id and name = v_station) then
    return kit_corp_no('Print station ' || v_station || ' isn''t set up: open the print station page on the laptop first');
  end if;

  -- A picker packing the BIBs now finishes or releases the task first.
  select k.kind, p.email into v_busy
  from kit_tasks k left join kit_pickers p on p.id = k.picker_id
  where k.order_id = v_order.id and k.kind in ('bib', 'superhero') and k.status = 'accepted'
  limit 1;
  if found then
    return kit_corp_no(coalesce(v_busy.email, 'A picker') || ' is packing the ' || kit_inv_item_name(v_busy.kind) || 's of '
      || v_order.code || ': release that task first');
  end if;

  v_bib_left := greatest(kit_corp_due(v_order.id, 'bib', null) - kit_corp_packed(v_order.id, 'bib', null), 0);
  v_hero_left := greatest(kit_corp_due(v_order.id, 'superhero', null) - kit_corp_packed(v_order.id, 'superhero', null), 0);
  if v_bib_left = 0 and v_hero_left = 0 then
    return kit_corp_no('Every BIB of ' || v_order.code || ' is packed already');
  end if;

  -- The order's runners' BIB numbers not in a box of the order yet: as many as the BIBs still due.
  select count(distinct b.bib) into v_bibs
  from kit_corp_bibs(v_order.id) b
  where not exists (select 1 from kit_box_lines l join kit_boxes x on x.id = l.box_id
                    where x.order_id = v_order.id and l.item = 'bib' and b.bib between l.bib_from and l.bib_to);
  if v_bibs <> v_bib_left then
    return kit_corp_no(v_order.code || ' has ' || v_bib_left || ' BIBs still due but ' || v_bibs
      || ' BIB numbers of its runners not packed: check the order''s runners');
  end if;

  select coalesce(max(box_no), 0) + 1 into v_no from kit_boxes where order_id = v_order.id;
  lock table kit_boxes in share row exclusive mode;
  select 'CB-' || (coalesce(max(substring(code from '^CB-(\d+)$')::int), 0) + 1) into v_code
  from kit_boxes where code ~ '^CB-[1-9]\d*$';
  select id into v_task from kit_tasks
  where order_id = v_order.id and kind = case when v_bib_left > 0 then 'bib' else 'superhero' end and status <> 'cancelled'
  order by queued_at desc nulls last limit 1;

  insert into kit_boxes (event_id, code, kind, kit_group, box_no, status, order_id, task_id,
                         label_checked_at, ready_at, staged_at, staged_by, packed_by, packed_at)
  values (v_order.event_id, v_code, 'order_box', v_order.kit_group, v_no, 'staged', v_order.id, v_task,
          now(), now(), now(), p_admin, p_admin, now())
  returning id into v_box;

  -- BIB runs (consecutive numbers joined), folder PACKET.
  if v_bib_left > 0 then
    insert into kit_box_lines (box_id, item, size, qty, how, bib_from, bib_to, folder, added_by)
    select v_box, 'bib', null, count(*)::int, 'bib', min(n.bib), max(n.bib), 'PACKET', p_admin
    from (
      select x.bib, x.bib - row_number() over (order by x.bib) as grp
      from (select distinct b.bib from kit_corp_bibs(v_order.id) b
            where not exists (select 1 from kit_box_lines l join kit_boxes bx on bx.id = l.box_id
                              where bx.order_id = v_order.id and bx.id <> v_box and l.item = 'bib'
                                and b.bib between l.bib_from and l.bib_to)) x
    ) n
    group by n.grp;
  end if;
  if v_hero_left > 0 then
    insert into kit_box_lines (box_id, item, size, qty, how, folder, added_by)
    values (v_box, 'superhero', null, v_hero_left, 'file', 'PACKET', p_admin);
  end if;

  v_what := concat_ws(' + ',
    case when v_bib_left > 0 then v_bib_left || ' BIB' || case when v_bib_left = 1 then '' else 's' end end,
    case when v_hero_left > 0 then v_hero_left || ' SUPERHERO BIB' || case when v_hero_left = 1 then '' else 's' end end);
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (v_order.event_id, v_code, 'box-new',
          v_order.code || ' box ' || v_no || ' · BIB packet: ' || v_what || ', straight to the handover', p_admin);

  -- The BIB tasks are done (an offer is taken back from its picker).
  for t in
    select k.id, k.kind from kit_tasks k
    where k.order_id = v_order.id and k.kind in ('bib', 'superhero') and k.status in ('queued', 'offered')
    for update
  loop
    update kit_pickers set current_task_id = null, free_since = now() where current_task_id = t.id;
    update kit_tasks set status = 'done', done_at = now(), picker_id = null, offered_at = null, offer_expires_at = null
    where id = t.id;
    insert into kit_log (event_id, action, detail, actor)
    values (v_order.event_id, 'task-done', v_order.code || ' · ' || kit_inv_item_name(t.kind) || ': BIB packet ' || v_code, p_admin);
  end loop;

  update kit_orders set status = 'ready', ready_at = now()
  where id = v_order.id and status = 'picking'
    and not exists (select 1 from kit_tasks k where k.order_id = v_order.id and k.status not in ('done', 'cancelled'));
  if found then
    insert into kit_log (event_id, action, detail, actor)
    values (v_order.event_id, 'order_ready', v_order.code || ' for ' || v_order.kit_group, p_admin);
  end if;

  v_send := kit_print_send(v_order.event_id, v_station, 'order_box', array[v_code], p_admin);
  if not (v_send->>'ok')::boolean then
    raise exception 'kit_corp_bib_packet: print failed: %', v_send->>'message';
  end if;
  perform kit_dispatch(v_order.event_id);

  return jsonb_build_object('ok', true, 'code', v_code, 'boxNo', v_no, 'bibs', v_bib_left, 'heroes', v_hero_left,
    'message', 'BIB packet ' || v_code || ' (' || v_what || '): label sent to ' || v_station
      || '. It waits for ' || v_order.kit_group || '''s handover');
end;
$$ language plpgsql;

revoke execute on function kit_corp_bib_packet(uuid, text, text) from public, anon, authenticated;
grant execute on function kit_corp_bib_packet(uuid, text, text) to service_role;

commit;
