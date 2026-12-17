-- 0076 No stock, no task (17 Dec 2026).
--
-- On 17 Dec the Bib clip set ran out. The supervisor took Bib clip off the picker's items, but the picker kept the clip
-- task they had accepted, so their screen offered New box again: CB-46, then CB-48, both empty, both discarded. Now a
-- corporate task is offered to a picker only while there is stock it can be packed from, and a picker whose items
-- change gives back their task of an item they no longer have.
--
--   kit_corp_has_stock       new: can this order's task take from any stock now? A box of the item, put away, in stock
--                            and not empty, that kit_corp_stock_check lets the order take (Corporate; for a sponsor's
--                            order its sponsor's, an unmapped or an expo T-shirt box; for another order no sponsor's box
--                            kept for its sponsor), of a size still due. BIB and SUPERHERO BIB tasks: always (folders).
--   kit_corp_no_stock_tasks  new: the event's queued corporate tasks with no such stock (the Corporate page says why
--                            they wait).
--   kit_dispatch             0065's. Corporate: a task with no stock is offered to no one. It waits in the queue and is
--                            offered at the first dispatch after stock is put away.
--   kit_picker_items_changed 0047's. The picker's current task of an item they no longer have goes back to the queue:
--                            an offer (as before when all items went), and now an accepted corporate task too. The picker
--                            stays on duty and the task keeps its boxes, except a box opened and never labelled with
--                            nothing in it, which is discarded (logged box-cancel).
--
-- Unchanged: a task already accepted is not taken away when its stock runs out (the picker is told the box is empty;
-- a supervisor releases it or takes the item off their items); expo tasks. Safe to re-run.

begin;

-- Can this order's task of this item take from any stock now? (kit_corp_stock_check's rules, for any box.)
create or replace function kit_corp_has_stock(p_order uuid, p_item text) returns boolean as $$
declare
  o kit_orders;
  v_sponsor text;
begin
  if p_item in ('bib', 'superhero') then return true; end if;
  select * into o from kit_orders where id = p_order;
  if not found then return false; end if;
  v_sponsor := case when p_item = 'tshirt' then o.tshirt_sponsor end;
  return exists (
    select 1 from kit_stock_boxes b
    where b.event_id = o.event_id and b.item = p_item
      and b.status = 'stock' and b.qty_left > 0 and b.location_id is not null
      and (not b.for_expo or v_sponsor is not null)
      and (v_sponsor is null or b.sponsor is null or b.sponsor = v_sponsor)
      and kit_corp_due(p_order, p_item, b.size) > kit_corp_packed(p_order, p_item, b.size)
      and (v_sponsor is not null or p_item <> 'tshirt' or b.sponsor is null or kit_corp_sponsor_kept(b.id) is null)
  );
end;
$$ language plpgsql stable;

-- The event's queued corporate tasks that have no stock to take from.
create or replace function kit_corp_no_stock_tasks(p_event_id uuid) returns setof uuid as $$
  select k.id
  from kit_tasks k join kit_orders o on o.id = k.order_id
  where o.event_id = p_event_id and o.kind = 'corporate' and o.status = 'picking' and k.status = 'queued'
    and not kit_corp_has_stock(o.id, k.kind)
$$ language sql stable;

-- 0065's dispatch. 0076: a corporate task with no stock is offered to no one.
create or replace function kit_dispatch(p_event_id uuid)
returns integer as $$
declare
  t record;
  v_picker uuid;
  v_offers int := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('kit_dispatch:' || p_event_id::text)) then
    return 0;
  end if;

  -- Corporate: only a picker who has the item (a SUPERHERO BIB: bib). Pack first orders first.
  for t in
    select k.id, k.kind, k.order_id, k.queued_at, k.declined_by, k.declined_at
    from kit_tasks k join kit_orders o on o.id = k.order_id
    where o.event_id = p_event_id and k.status = 'queued' and o.status = 'picking' and o.kind = 'corporate'
    order by o.pack_first_at nulls last, k.queued_at, k.id
    for update of k skip locked
  loop
    select p.id into v_picker
    from kit_pickers p
    where p.event_id = p_event_id and p.active and p.current_task_id is null
      and not kit_battery_blocked(p_event_id, p.email)  -- 0056: under 10%, not charging
      and (case when t.kind = 'superhero' then 'bib' else t.kind end) = any (p.specialties)
      and (not (p.id = any (t.declined_by)) or t.declined_at is null
           or t.declined_at <= now() - interval '60 seconds')
    order by (p.id = any (t.declined_by)), p.free_since
    limit 1
    for update skip locked;

    -- 0076: no stock the task can take from: it waits, offered to no one.
    if v_picker is not null and not kit_corp_has_stock(t.order_id, t.kind) then
      v_picker := null;
    end if;

    if v_picker is not null then
      update kit_tasks
      set status = 'offered', picker_id = v_picker, offered_at = now(), offer_expires_at = null
      where id = t.id;
      update kit_pickers set current_task_id = t.id where id = v_picker;
      v_offers := v_offers + 1;
    end if;
  end loop;

  -- Expo: as 0038; a SUPERHERO task counts as a BIB task (0065).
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
      and not kit_battery_blocked(p_event_id, p.email)  -- 0056: under 10%, not charging
      and ((case when t.kind = 'superhero' then 'bib' else t.kind end) = any (p.specialties) or t.queued_at < now() - interval '90 seconds')
      and (not (p.id = any (t.declined_by)) or t.declined_at is null
           or t.declined_at <= now() - interval '60 seconds')
    order by (p.id = any (t.declined_by)), ((case when t.kind = 'superhero' then 'bib' else t.kind end) = any (p.specialties)) desc, p.free_since
    limit 1
    for update skip locked;

    if v_picker is not null then
      update kit_tasks
      set status = 'offered', picker_id = v_picker, offered_at = now(), offer_expires_at = null
      where id = t.id;
      update kit_pickers set current_task_id = t.id where id = v_picker;
      v_offers := v_offers + 1;
    end if;
  end loop;

  return v_offers;
end;
$$ language plpgsql;

-- 0047's picker items. 0076: the current task of an item no longer theirs goes back (an accepted corporate one too).
create or replace function kit_picker_items_changed(p_email text, p_items text[])
returns jsonb as $$
declare
  v_email text := lower(trim(p_email));
  v_items text[] := coalesce(p_items, '{}');
  v_picker kit_pickers;
  v_task kit_tasks;
  v_found boolean;
  v_kind text;
  v_order kit_orders;
  v_box record;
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
    if v_picker.current_task_id is not null then
      select * into v_task from kit_tasks where id = v_picker.current_task_id for update;
      v_found := found;
      v_kind := case when v_task.kind = 'superhero' then 'bib' else v_task.kind end;
      if v_found and v_task.picker_id = v_picker.id and not (v_kind = any (v_items))
         and v_task.status = 'offered' then
        -- An offer of an item no longer theirs goes back (like a decline).
        update kit_tasks
        set status = 'queued', declined_by = declined_by || v_picker.id, declined_at = now(),
            picker_id = null, offered_at = null, offer_expires_at = null
        where id = v_task.id;
        update kit_pickers set current_task_id = null, free_since = now() where id = v_picker.id;
        v_handed_back := v_handed_back + 1;
        v_events := v_events || v_picker.event_id;
      elsif v_found and v_task.picker_id = v_picker.id and not (v_kind = any (v_items))
            and v_task.status = 'accepted'
            and exists (select 1 from kit_orders o where o.id = v_task.order_id and o.kind = 'corporate') then
        -- 0076: an accepted corporate task goes back to the queue; a box opened and never labelled, empty, is discarded.
        select * into v_order from kit_orders where id = v_task.order_id;
        for v_box in
          delete from kit_boxes b
          where b.task_id = v_task.id and b.status = 'open' and b.label_checked_at is null
            and not exists (select 1 from kit_box_lines l where l.box_id = b.id)
          returning b.code, b.box_no
        loop
          insert into kit_log (event_id, box_code, action, detail, actor)
          values (v_order.event_id, v_box.code, 'box-cancel',
                  v_order.code || ' box ' || v_box.box_no || ', empty: discarded (the picker''s items changed)', null);
        end loop;
        update kit_tasks
        set status = 'queued', picker_id = null, offered_at = null, offer_expires_at = null, accepted_at = null
        where id = v_task.id;
        update kit_pickers set current_task_id = null, free_since = now() where id = v_picker.id;
        insert into kit_log (event_id, action, detail, actor)
        values (v_order.event_id, 'task',
                'gave back ' || v_task.kind || ' task of ' || v_order.code || ': ' || v_email
                || '''s items no longer include ' || kit_inv_item_name(v_task.kind), null);
        v_handed_back := v_handed_back + 1;
        v_events := v_events || v_picker.event_id;
      elsif cardinality(v_items) = 0
            and not (v_found and v_task.picker_id = v_picker.id and v_task.status in ('offered', 'accepted')) then
        -- Stale pointer (task done, cancelled, or no longer theirs): just clear it (pausing only, as before).
        update kit_pickers set current_task_id = null where id = v_picker.id;
      end if;
    end if;

    if cardinality(v_items) > 0 then
      update kit_pickers set specialties = v_items where id = v_picker.id;
      continue;
    end if;
    update kit_pickers set active = false, specialties = '{}' where id = v_picker.id;
    if v_picker.active then v_paused := v_paused + 1; end if;
  end loop;

  perform kit_dispatch(s.e) from (select distinct unnest(v_events) as e) s;

  return jsonb_build_object('ok', true, 'paused', v_paused, 'handedBack', v_handed_back);
end;
$$ language plpgsql;

-- Rights: service role only, like every kit function.
do $$
declare f text;
begin
  foreach f in array array[
    'kit_corp_has_stock(uuid, text)',
    'kit_corp_no_stock_tasks(uuid)',
    'kit_dispatch(uuid)',
    'kit_picker_items_changed(text, text[])'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
