-- 0081 No kit scan at the desk (18 Dec 2026).
--
-- "Remove the kit scan step: we are manually counting it and giving." The handover is the pigeonhole, then the runner's
-- QR. The desk screen shows how many kits to give; the kit QR (DESK-KIT, 0079) and its count are not checked any more.
--
--   kit_expo_handover   0079's without the kit QR and kit count checks (p_bag_code, p_bags ignored). The pack lines
--                       still record one kit per kit the order holds, naming DESK-KIT.
--
-- Safe to re-run.

begin;

-- 0079's kit_expo_handover, without the kit scan (0081).
create or replace function kit_expo_handover(
  p_event_id uuid, p_code text, p_bag_code text, p_bags int, p_hero_code text, p_heroes int,
  p_runner_code text, p_admin text
) returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_runner text := upper(trim(coalesce(p_runner_code, '')));
  v_order kit_orders;
  v_kit text := kit_kit_qr();
  v_bags int;
  v_heroes int;
  v_all uuid[];
  v_res jsonb;
begin
  select o.* into v_order
  from kit_orders o left join kit_pigeonholes h on h.id = o.pigeonhole_id
  where o.event_id = p_event_id and o.kind = 'expo' and o.status in ('picking', 'ready')
    and (o.code = v_code or upper(h.label) = v_code)
  order by o.created_at desc limit 1
  for update of o;
  if not found then
    return jsonb_build_object('ok', false, 'result', 'no-order', 'message', 'No open order for ' || v_code);
  end if;
  if v_order.status <> 'ready' then
    return jsonb_build_object('ok', false, 'result', 'not-ready',
      'message', 'Order ' || v_order.code || ' is not ready yet: '
        || case when exists (select 1 from kit_tasks where order_id = v_order.id and kind = 'special'
                             and status in ('queued', 'accepted'))
                then 'waiting on the special task' else 'still being picked' end);
  end if;

  select coalesce(sum(value::text::int), 0) into v_bags from jsonb_each(v_order.bags_by_runner);
  v_heroes := 0;   -- 0065: SUPERHERO BIBs are order lines picked from files; p_hero_code and p_heroes are ignored
  select coalesce(array_agg(x), '{}') into v_all from kit_order_runners(v_order.id) x;

  -- 0081: no kit scan; the desk counts the kits by hand. p_bag_code and p_bags are ignored.

  -- The runner's QR: needed whenever the order hands over anything (a child alone included).
  if (v_bags > 0 or v_heroes > 0
      or exists (select 1 from kit_order_lines where order_id = v_order.id and status <> 'cancelled'))
     and (v_runner = '' or not exists (
       select 1 from registrations r left join registration_groups g on g.id = r.group_id
       where r.id = any (v_all) and (upper(r.registration_code) = v_runner or upper(g.booking_code) = v_runner)
     )) then
    return jsonb_build_object('ok', false, 'result', 'wrong-runner',
      'message', case when v_runner = '' then 'Scan the runner''s QR' else 'Not a runner of ' || v_order.code || ': ' || v_runner end,
      'hint', 'Scan the QR on the runner''s ticket (or their booking).');
  end if;

  -- The kits: one done pack line per kit the order holds, naming DESK-KIT (0079: not taken off any stock).
  insert into kit_order_lines (order_id, registration_id, kind, bin_code, status, picked_at, done_at)
  select v_order.id, e.key::uuid, 'pack', v_kit, 'done', now(), now()
  from jsonb_each(v_order.bags_by_runner) e, generate_series(1, e.value::text::int);

  v_res := kit_fulfil_order(p_event_id, v_order.code, null, p_admin);
  if not coalesce((v_res->>'ok')::boolean, false) then
    raise exception 'kit_expo_handover: fulfil refused %: %', v_order.code, v_res->>'message';
  end if;

  return jsonb_build_object('ok', true, 'result', 'done', 'message', 'Handed over ' || v_order.code,
    'code', v_order.code, 'bags', v_bags, 'bagsLeft', null, 'heroes', v_heroes, 'heroesLeft', null,
    'registrationIds', to_jsonb(v_all));
end;
$$ language plpgsql;

commit;
