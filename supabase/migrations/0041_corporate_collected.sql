-- Corporate handover marks runners collected (see docs/corporate-collected-and-manifest-design.md, agreed
-- 3 Dec 2026).
--
-- Until now the corporate kit_handover (0025) marked a company's boxes handed_over and recorded the receiver,
-- but never touched the runners: after day 0 a corporate runner still showed as not checked in, and
-- kit_reg_collected (0038) didn't know about group boxes.
--
--   kit_handover (corporate)  replaced: same checks; then every runner with an item in the group's boxes is
--                             checked in (children too). Paid corporate runners of the group in NO box are
--                             refused first ({result: 'unboxed', count}); the volunteer confirms with
--                             p_confirm_unboxed and those runners stay not collected (the admin moves them to
--                             the expo). The 6-argument version is dropped: still one corporate overload.
--   kit_reg_collected         replaced: also true for a runner in a handed-over group box.
--   backfill                  runners in boxes already handed over are checked in (checked_in_at = the box's
--                             handed_over_at). Expected to find nobody before day 0.
--
-- Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. Corporate handover
-- ---------------------------------------------------------------------------
drop function if exists kit_handover(uuid, text, text, text, text[], text);

create or replace function kit_handover(
  p_event_id uuid, p_group text, p_name text, p_mobile text, p_codes text[], p_admin text,
  p_confirm_unboxed boolean default false
) returns jsonb as $$
declare
  v_expected text[];
  v_given text[];
  v_unstaged int;
  v_unboxed int;
  v_runners int;
  v_id uuid;
begin
  perform 1 from kit_boxes
    where event_id = p_event_id and kind = 'group_box' and kit_group = p_group for update;

  select array_agg(code order by code) into v_expected
  from kit_boxes where event_id = p_event_id and kind = 'group_box' and kit_group = p_group;
  if v_expected is null then
    return jsonb_build_object('ok', false, 'message', 'No boxes for this group');
  end if;

  select count(*) into v_unstaged from kit_boxes
  where event_id = p_event_id and kind = 'group_box' and kit_group = p_group and status <> 'staged';
  if v_unstaged > 0 then
    return jsonb_build_object('ok', false, 'message',
      v_unstaged || ' box(es) of this group are not staged (or already handed over)');
  end if;

  select array_agg(distinct upper(trim(c)) order by upper(trim(c))) into v_given from unnest(p_codes) c;
  if v_given is distinct from v_expected then
    return jsonb_build_object('ok', false, 'message',
      'Scanned boxes do not match the group: scan every box of this group out');
  end if;

  -- Paid runners of this group who were never boxed (paid or made corporate after Generate boxes).
  select count(*) into v_unboxed
  from registrations r
  where r.event_id = p_event_id and r.payment_status = 'paid' and r.kit_channel = 'corporate'
    and r.kit_group = p_group
    and not exists (select 1 from kit_items i where i.registration_id = r.id);
  if v_unboxed > 0 and not coalesce(p_confirm_unboxed, false) then
    return jsonb_build_object('ok', false, 'result', 'unboxed', 'count', v_unboxed,
      'message', v_unboxed || ' runner' || case when v_unboxed = 1 then ' of ' || p_group || ' is' else 's of '
        || p_group || ' are' end || ' in no box and will not be marked collected. Hand over anyway?');
  end if;

  insert into kit_handovers (event_id, kit_group, receiver_name, receiver_mobile, box_count, handed_by)
  values (p_event_id, p_group, trim(p_name), trim(p_mobile), array_length(v_expected, 1), p_admin)
  returning id into v_id;

  update kit_boxes set status = 'handed_over', handed_over_at = now(), handover_id = v_id
  where event_id = p_event_id and kind = 'group_box' and kit_group = p_group;

  -- Every runner in those boxes has collected (children have only a T-shirt item). An earlier check-in
  -- keeps its time.
  select count(distinct i.registration_id) into v_runners
  from kit_items i join kit_boxes b on b.id = i.box_id
  where b.handover_id = v_id;

  update registrations set checked_in = true, checked_in_at = now()
  where checked_in is not true
    and id in (select i.registration_id from kit_items i join kit_boxes b on b.id = i.box_id
               where b.handover_id = v_id);

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'handover',
    p_group || ' → ' || trim(p_name) || ' (' || trim(p_mobile) || ') · ' || array_length(v_expected, 1)
      || ' boxes, ' || v_runners || ' runners'
      || case when v_unboxed > 0 then ', ' || v_unboxed || ' in no box' else '' end,
    p_admin);

  return jsonb_build_object('ok', true,
    'message', 'Handed over: ' || array_length(v_expected, 1) || ' box' || case when array_length(v_expected, 1) = 1
      then '' else 'es' end || ', ' || v_runners || ' runner' || case when v_runners = 1 then '' else 's' end,
    'handoverId', v_id, 'boxes', array_length(v_expected, 1), 'runners', v_runners, 'unboxed', v_unboxed);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 2. Has this runner's kit been handed over? (0038, plus corporate group boxes)
-- ---------------------------------------------------------------------------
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
  ) or exists (
    select 1 from kit_items i join kit_boxes b on b.id = i.box_id
    where i.registration_id = p_reg and b.kind = 'group_box' and b.status = 'handed_over'
  )
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 3. Backfill: runners in boxes already handed over
-- ---------------------------------------------------------------------------
update registrations r
set checked_in = true, checked_in_at = coalesce(x.handed_over_at, now())
from (
  select i.registration_id, min(b.handed_over_at) as handed_over_at
  from kit_items i join kit_boxes b on b.id = i.box_id
  where b.kind = 'group_box' and b.status = 'handed_over'
  group by i.registration_id
) x
where r.id = x.registration_id and r.checked_in is not true;

do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_handover(uuid, text, text, text, text[], text, boolean)',
    'kit_reg_collected(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
