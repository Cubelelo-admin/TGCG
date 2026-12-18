-- 0079 Common kit QR (18 Dec 2026).
--
-- The desks' kit stacks (A-0, B-0, C-0, 0063) go: nobody restocks a desk any more. Each desk keeps its kits loose and
-- a copy of one common kit QR, DESK-KIT. At the handover the desk scans the pigeonhole, then DESK-KIT once for each kit it
-- hands over, then the runner's QR: the same three steps, only the code of the middle one changes, and no stock is counted
-- off. Kits are not counted at all now, so the support desk can always add one.
--
--   kit_kit_qr          'DESK-KIT': the common kit QR (KIT alone is the kit store's location label).
--   kit_expo_handover   0065's, with DESK-KIT for the desk's stack and no kit_stock_adjust.
--   kit_seed_stock      0068's, without the desk stacks: any left is deleted and its open alerts resolved.
--   kit_expo_stock      0065's, with kits not counted: a kit is always free (9999).
--   kit_print_send      0065's, with kind kit_qr (ref DESK-KIT); kit_print_jobs.kind allows it.
--   once, here          every desk stack is deleted and its open alerts resolved.
--
-- For the switch-over, kit_expo_handover also takes the order's own desk stack code (A-0 at desk A): a desk screen
-- loaded before the app update sends it. The new desk screen asks for DESK-KIT only and refuses A-0 itself.
--
-- Unchanged: pigeonholes, picking, the bag count per order (bags_by_runner) and the check that the desk scans DESK-KIT
-- exactly that many times; the runner's QR. Pack lines of a handover now name DESK-KIT as their bin. Safe to re-run.

begin;

create or replace function kit_kit_qr() returns text as $$
  select 'DESK-KIT'::text
$$ language sql immutable;

-- 0065's kit_expo_handover: the common kit QR (DESK-KIT) for the desk's stack; nothing is taken off any stock (0079).
create or replace function kit_expo_handover(
  p_event_id uuid, p_code text, p_bag_code text, p_bags int, p_hero_code text, p_heroes int,
  p_runner_code text, p_admin text
) returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_bag text := upper(trim(coalesce(p_bag_code, '')));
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

  -- The desk's old stack code (A-0) still passes: a desk screen opened before the app update sends it. Nothing is
  -- counted off it. The new screen sends DESK-KIT only.
  if v_bags > 0 and v_bag <> v_kit and v_bag <> kit_desk_stack(v_order.station) then
    return jsonb_build_object('ok', false, 'result', 'wrong-bag',
      'message', case when v_bag = '' then 'Scan the kit QR ' || v_kit else 'That isn''t the kit QR: ' || v_bag end,
      'hint', 'Scan the common kit QR ' || v_kit || ' once for each kit you hand over.');
  end if;
  if coalesce(p_bags, 0) <> v_bags then
    return jsonb_build_object('ok', false, 'result', 'bag-count',
      'message', 'This order needs ' || v_bags || case when v_bags = 1 then ' kit' else ' kits' end
        || ', not ' || coalesce(p_bags, 0),
      'hint', 'Scan the kit QR ' || v_kit || ' once for each kit you hand over.');
  end if;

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

  -- The kits: one done pack line per kit, naming DESK-KIT (0079: not taken off any stock).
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

-- 0068's kit_seed_stock, without the desk stacks (0079): any left is deleted and its open alerts resolved.
create or replace function kit_seed_stock(p_event_id uuid)
returns jsonb as $$
declare
  v_added int := 0;
  v_n int;
  v_code text;
begin
  insert into kit_stock (event_id, code, kind, size)
  select distinct p_event_id, kit_floor_tee(r.tshirt_size), 'tshirt', upper(r.tshirt_size)
  from registrations r
  where r.event_id = p_event_id and r.payment_status = 'paid' and r.kit_tshirt
    and nullif(trim(r.tshirt_size), '') is not null
  on conflict (event_id, code) do nothing;
  get diagnostics v_n = row_count;
  v_added := v_added + v_n;

  -- 0068: no PACK; 0079: no desk stacks. Any left is deleted and its open alerts resolved.
  for v_code in
    delete from kit_stock where event_id = p_event_id and (code = 'PACK' or kind = 'bag') returning code
  loop
    update kit_bin_alerts set status = 'resolved', resolved_by = 'system', resolved_at = now()
    where event_id = p_event_id and bin_code = v_code and status = 'open';
  end loop;

  v_added := v_added + kit_seed_hero_stacks(p_event_id);

  for v_code in select code from kit_stock where event_id = p_event_id loop
    perform kit_stock_check(p_event_id, v_code);
  end loop;

  return jsonb_build_object('ok', true, 'added', v_added);
end;
$$ language plpgsql;

-- 0065's kit_expo_stock, with kits not counted (0079): a kit is always free.
create or replace function kit_expo_stock(p_event_id uuid, p_item text, p_size text)
returns jsonb as $$
  with v as (
    select
      case p_item
        when 'tshirt' then (select coalesce(sum(count), 0) from kit_stock
                            where event_id = p_event_id and code = kit_floor_tee(coalesce(p_size, '')))
        when 'superhero' then kit_hero_on_hand(p_event_id)
        else 0 end::int floor,
      (select coalesce(sum(b.qty_left), 0) from kit_stock_boxes b
       where b.event_id = p_event_id and b.item = p_item
         and b.size is not distinct from case when p_item = 'tshirt' then upper(p_size) end
         and b.status = 'stock' and b.location_id is not null
         and (b.for_expo or not kit_corp_packing(p_event_id)))::int boxes,
      case p_item
        when 'tshirt' then (select count(*) from kit_order_lines l join kit_orders o on o.id = l.order_id
                            where o.event_id = p_event_id and o.kind = 'expo' and o.status in ('picking', 'ready')
                              and l.kind = 'tshirt' and l.size = upper(p_size) and l.status = 'pending'
                              and l.picked_at is null)
        when 'kit' then (select coalesce(sum(e.value::text::int), 0) from kit_orders o, jsonb_each(o.bags_by_runner) e
                         where o.event_id = p_event_id and o.kind = 'expo' and o.status in ('picking', 'ready'))
        when 'superhero' then (select count(*) from kit_order_lines l join kit_orders o on o.id = l.order_id
                               where o.event_id = p_event_id and o.kind = 'expo' and o.status in ('picking', 'ready')
                                 and l.kind = 'superhero' and l.status = 'pending' and l.picked_at is null)
        else 0 end::int open,
      kit_expo_held(p_event_id, p_item, p_size) held
  )
  select jsonb_build_object('floor', floor, 'boxes', boxes, 'open', open, 'held', held,
                            'free', case when p_item = 'kit' then 9999 else greatest(floor + boxes - open - held, 0) end)
  from v
$$ language sql stable;

-- The kit QR prints at the print station: kit_print_jobs.kind kit_qr, ref DESK-KIT (one job per copy).
alter table kit_print_jobs drop constraint if exists kit_print_jobs_kind_check;
alter table kit_print_jobs add constraint kit_print_jobs_kind_check
  check (kind in ('stock_box', 'location', 'zone', 'bib_folder', 'bib_box', 'order_box', 'manifest', 'kit_qr'));

-- 0065's kit_print_send, with kit_qr: every ref must be the kit QR (0079).
create or replace function kit_print_send(p_event_id uuid, p_station text, p_kind text, p_refs text[], p_actor text)
returns jsonb as $$
declare
  v_station text := upper(trim(coalesce(p_station, '')));
  v_kind text := lower(trim(coalesce(p_kind, '')));
  v_refs text[];
  v_bad text;
  v_t timestamptz := clock_timestamp();
  v_jobs jsonb := '[]';
  v_id uuid;
  v_n int := 0;
  v_ref text;
begin
  if not exists (select 1 from kit_print_stations where event_id = p_event_id and name = v_station) then
    return jsonb_build_object('ok', false, 'message',
      'Print station ' || v_station || ' isn''t set up: open the print station page on the laptop first');
  end if;
  if v_kind not in ('stock_box', 'location', 'zone', 'bib_folder', 'bib_box', 'order_box', 'manifest', 'kit_qr') then
    return jsonb_build_object('ok', false, 'message', 'Unknown label kind');
  end if;

  select coalesce(array_agg(r order by ord), '{}') into v_refs
  from (select upper(trim(x)) as r, ord from unnest(coalesce(p_refs, '{}')) with ordinality u(x, ord)) t
  where r <> '';
  if cardinality(v_refs) not between 1 and 200 then
    return jsonb_build_object('ok', false, 'message', 'Send 1 to 200 labels at a time');
  end if;

  select r into v_bad from unnest(v_refs) with ordinality u(r, ord)
  where case v_kind
    when 'stock_box' then not exists (select 1 from kit_stock_boxes b where b.event_id = p_event_id and b.code = r)
    when 'location' then not exists (select 1 from kit_locations l where l.event_id = p_event_id and l.code = r)
    when 'zone' then not exists (select 1 from kit_zones z where z.event_id = p_event_id and z.code = r)
    when 'order_box' then not exists (select 1 from kit_boxes b
                                      where b.event_id = p_event_id and b.code = r and b.kind = 'order_box')
    when 'bib_box' then kit_code_kind(r) is distinct from 'bib_box'
    when 'manifest' then not exists (select 1 from kit_manifests m join kit_boxes b on b.id = m.box_id
                                     where b.event_id = p_event_id and m.code = r)
    when 'kit_qr' then r <> kit_kit_qr()
    else not kit_bib_file_ok(p_event_id, r) end
  order by ord limit 1;
  if v_bad is not null then
    return jsonb_build_object('ok', false, 'message', 'Unknown '
      || case v_kind when 'stock_box' then 'stock box' when 'bib_folder' then 'BIB file' when 'bib_box' then 'BIB box'
                     when 'order_box' then 'order box' when 'kit_qr' then 'kit QR' else v_kind end
      || ' ' || v_bad);
  end if;

  foreach v_ref in array v_refs loop
    insert into kit_print_jobs (event_id, station, kind, ref, sent_by, sent_at)
    values (p_event_id, v_station, v_kind, v_ref, p_actor, v_t + v_n * interval '1 microsecond')
    returning id into v_id;
    v_jobs := v_jobs || jsonb_build_object('id', v_id, 'ref', v_ref);
    v_n := v_n + 1;
  end loop;

  return jsonb_build_object('ok', true, 'jobs', v_jobs, 'message',
    'Sent ' || v_n || case when v_n = 1 then ' label' else ' labels' end || ' to ' || v_station);
end;
$$ language plpgsql;

-- Once: every desk stack goes, with its open alerts.
update kit_bin_alerts a set status = 'resolved', resolved_by = 'system', resolved_at = now()
from kit_stock s
where s.event_id = a.event_id and s.code = a.bin_code and s.kind = 'bag' and a.status = 'open';
delete from kit_stock where kind = 'bag';

revoke all on function kit_kit_qr() from public, anon, authenticated;
grant execute on function kit_kit_qr() to service_role;

commit;
