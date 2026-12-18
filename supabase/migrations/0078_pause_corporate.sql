-- 0078 Pause corporate picking (18 Dec 2026).
--
-- "Don't assign any tasks for corporate orders to volunteers now." An event's corporate picking can be paused: while it
-- is, kit_dispatch offers no corporate task to anyone; expo tasks go on as before. Nothing is cancelled: the tasks stay
-- queued and the orders stay picking, so the Retail / Corporate stock rules (kit_corp_packing) are unchanged. A task a
-- volunteer has already accepted is theirs to finish; one only offered goes back to the queue.
--
--   kit_stock_settings.corp_paused_at / corp_paused_by   set = paused (null = running).
--   kit_corp_paused(event)                               true while paused.
--   kit_dispatch                                         0076's; the corporate loop runs only while not paused.
--   once, here                                           tgcg-2026's corporate picking is paused; offers handed back.
--
-- Resume: update kit_stock_settings set corp_paused_at = null, corp_paused_by = null where event_id = …; then
-- select kit_dispatch(…). Safe to re-run (it pauses again).

begin;

alter table kit_stock_settings add column if not exists corp_paused_at timestamptz;
alter table kit_stock_settings add column if not exists corp_paused_by text;

create or replace function kit_corp_paused(p_event_id uuid) returns boolean as $$
  select exists (select 1 from kit_stock_settings where event_id = p_event_id and corp_paused_at is not null)
$$ language sql stable;

-- 0076's kit_dispatch; the corporate loop is skipped while corporate picking is paused (0078).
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

  -- Corporate: only a picker who has the item (a SUPERHERO BIB: bib). Pack first orders first. Not while paused (0078).
  if not kit_corp_paused(p_event_id) then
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
  end if;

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

-- Once: pause tgcg-2026's corporate picking.
update kit_stock_settings set corp_paused_at = now(), corp_paused_by = 'admin'
where event_id = '9c02a91b-363b-4503-912b-b7695a474b73';

-- A corporate task only offered (not accepted) goes back to the queue; its picker is free.
update kit_pickers p set current_task_id = null
from kit_tasks k join kit_orders o on o.id = k.order_id
where p.current_task_id = k.id and k.status = 'offered' and o.kind = 'corporate'
  and o.event_id = '9c02a91b-363b-4503-912b-b7695a474b73';
update kit_tasks k set status = 'queued', picker_id = null, offered_at = null, offer_expires_at = null
from kit_orders o
where o.id = k.order_id and k.status = 'offered' and o.kind = 'corporate'
  and o.event_id = '9c02a91b-363b-4503-912b-b7695a474b73';

revoke all on function kit_corp_paused(uuid) from public, anon, authenticated;
grant execute on function kit_corp_paused(uuid) to service_role;

commit;
