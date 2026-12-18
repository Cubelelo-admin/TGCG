-- 0083 BIB tasks only to BIB pickers (18 Dec 2026).
--
-- Expo dispatch (0038) gave any queued task to any free picker once it had waited 90 seconds, so T-shirt pickers got
-- BIB tasks when no BIB picker was free. From now on an expo BIB or SUPERHERO BIB task waits for a picker with the
-- bib item; the 90-second rule stays for the other kinds. Corporate dispatch is unchanged (it already matches the item).
--
-- kit_dispatch is 0078's with that one change. BIB tasks offered (not accepted) to a picker without bib go back in the
-- queue; an accepted one is left with its picker.
--
-- Safe to re-run.

begin;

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

  -- Expo: as 0038; a SUPERHERO task counts as a BIB task (0065). After 90 seconds any free picker, but never a BIB
  -- task to a picker without bib (0083).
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
      and ((case when t.kind = 'superhero' then 'bib' else t.kind end) = any (p.specialties)
           or (t.queued_at < now() - interval '90 seconds' and t.kind not in ('bib', 'superhero')))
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

-- Expo BIB tasks offered to a picker without bib: back in the queue (their queued_at kept, so they stay first in line).
with back as (
  update kit_tasks k
  set status = 'queued', picker_id = null, offered_at = null, offer_expires_at = null
  from kit_orders o, kit_pickers p
  where o.id = k.order_id and p.id = k.picker_id and o.kind = 'expo'
    and k.kind in ('bib', 'superhero') and k.status = 'offered'
    and not ('bib' = any (p.specialties))
  returning k.id, k.picker_id
)
update kit_pickers p set current_task_id = null
where p.current_task_id in (select id from back);

select kit_dispatch(e.id) from events e where exists (select 1 from kit_pickers p where p.event_id = e.id);

commit;
